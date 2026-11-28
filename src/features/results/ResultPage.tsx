import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { useApi } from "@/services/ServicesContext";
import { LoadError, Loading } from "@/shared/ui";
import { ResultView } from "./ResultView";
import s from "./results.module.css";

/**
 * 학생 · 결과 화면(`/s/:sessionId/result`). 응시했던 링크 그대로 연다(새 링크·가입 없음).
 * 공개 전·판단 전이면 쫑이와 한 문장만 보인다. 판정·한마디·녹음은 교수가 공개하고 켠 것만 온다.
 */
export function ResultPage() {
  const { sessionId = "" } = useParams();
  const api = useApi();
  const result = useQuery({
    queryKey: ["result", sessionId],
    queryFn: () => api.getSessionResult(sessionId),
    retry: false,
  });

  return (
    <main className={s.page}>
      <div className={s.pageInner}>
        {result.data ? (
          <ResultView result={result.data} audioSrc={(path) => api.studentAssetUrl(path)} />
        ) : result.isError ? (
          <LoadError error={result.error} viewer="student" onRetry={() => void result.refetch()} />
        ) : (
          <Loading label="결과를 불러오는 중이에요" />
        )}
      </div>
    </main>
  );
}
