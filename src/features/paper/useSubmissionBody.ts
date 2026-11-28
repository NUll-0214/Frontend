import { useQuery } from "@tanstack/react-query";
import { useApi } from "@/services/ServicesContext";

/** 제출물 본문은 응시 중에 바뀌지 않으므로 한 번만 받아 둔다. 못 받으면 화면은 발췌만으로 동작한다. */
export function useSubmissionBody(sessionId: string) {
  const api = useApi();
  return useQuery({
    queryKey: ["submission", sessionId],
    queryFn: () => api.getSubmission(sessionId),
    staleTime: Infinity,
    retry: 1,
    enabled: sessionId.length > 0,
  });
}
