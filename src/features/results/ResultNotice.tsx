import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { resultNotice } from "@/domain/results";
import { useApi } from "@/services/ServicesContext";
import s from "./results.module.css";

/**
 * 응시 끝 화면의 "결과 보기" 안내. 결과가 나왔으면 결과 화면으로 가는 단추, 아니면 "나중에 이 링크를 다시 열어 주세요".
 * 결과 조회가 없거나(옛 서버 404) 실패하면 아무것도 그리지 않는다. 판정은 여기에 그리지 않는다.
 */
export function ResultNotice({ sessionId }: { sessionId: string }) {
  const api = useApi();
  const result = useQuery({
    queryKey: ["result", sessionId],
    queryFn: () => api.getSessionResult(sessionId),
    retry: false,
  });
  if (!result.data) return null;
  const n = resultNotice(result.data.status);
  return (
    <div className={s.notice} role="status">
      <p className={s.noticeText}>
        <b>{n.title}</b>
        {n.body}
      </p>
      {n.ready && (
        <Link to={`/s/${encodeURIComponent(sessionId)}/result`} className={s.noticeGo}>
          결과 보기
        </Link>
      )}
    </div>
  );
}
