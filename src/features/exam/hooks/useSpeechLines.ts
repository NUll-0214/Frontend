import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { SpeechLine } from "@/domain/types";
import { useApi } from "@/services/ServicesContext";

/**
 * 학생이 듣는 고정 문장(연습 질문, 꼬리질문 앞의 "이어서 물을게요.")과 그 소리.
 * 응시 화면이 열릴 때 한 번 받아 둔다. 못 받으면 글로만 진행한다(다시 묻지 않는다).
 */
export function useSpeechLines(): { practice: SpeechLine | null; followUpLead: SpeechLine | null } {
  const api = useApi();
  const q = useQuery({ queryKey: ["speech-lines"], queryFn: async () => api.getSpeechLines(), staleTime: Infinity, retry: false });
  return useMemo(() => {
    const find = (id: string) => q.data?.find((line) => line.id === id) ?? null;
    return { practice: find("practice"), followUpLead: find("follow_up_lead") };
  }, [q.data]);
}
