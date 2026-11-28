/** 넘겨줘 오류 코드 → 화면 문구. API.md §8-8 기준. */
export const HANDOVER_ERROR_MESSAGES: Record<string, string> = {
  HANDOVER_UNAUTHORIZED: "링크가 맞지 않아요.",
  HANDOVER_FORBIDDEN: "링크가 맞지 않아요.",
  NOT_APPROVED_YET: "전임자가 아직 승인하지 않았어요.",
  ALREADY_STARTED: "이미 시작한 인수인계는 업무 목록을 바꿀 수 없어요.",
  GAPS_REMAIN: "빈 항목이 있어요. 확인 후 다시 승인해 주세요.",
  TODAY_NOT_DONE: "오늘 몫을 먼저 끝내야 더 가져올 수 있어요.",
  NOTHING_TO_PULL: "더 가져올 질문이 없어요.",
  DEPARTURE_TOO_SOON: "발령일은 오늘부터 4일 뒤 이후로 골라 주세요.",
  NO_TASKS: "업무가 하나 이상 있어야 시작할 수 있어요.",
  DEMO_ONLY: "시연용 인수인계에서만 사용할 수 있어요.",
};

export function handoverErrorMessage(code: string, fallback: string): string {
  return HANDOVER_ERROR_MESSAGES[code] ?? fallback;
}
