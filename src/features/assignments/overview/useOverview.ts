import { useQuery } from "@tanstack/react-query";
import { useApi } from "@/services/ServicesContext";

/** 과제 한눈에 쿼리 키. 분포 카드·이해도 지도·학생 표가 같은 요청 하나를 나눠 쓴다. */
export const overviewKey = (assignmentId: string) => ["overview", assignmentId] as const;

/**
 * `GET /api/assignments/{id}/overview`. 구버전 서버(404)나 오류면 다시 묻지 않고 실패로 둔다.
 * 쓰는 쪽은 `data`가 있을 때만 새 카드·새 열을 그리고, 없으면 지금 화면 그대로 둔다.
 */
export function useAssignmentOverview(assignmentId: string | null | undefined, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: overviewKey(assignmentId ?? ""),
    queryFn: () => api.getAssignmentOverview(assignmentId ?? ""),
    enabled: Boolean(assignmentId) && enabled,
    retry: false,
    refetchInterval: (query) => (query.state.status === "error" ? false : 5000),
  });
}
