import type { SessionListItem } from "./types";

/** 과제 없이 연 응시(빠른 시연)의 질문 수. 백엔드 `QUESTIONS_PER_SESSION`과 같다. */
export const QUESTIONS_WITHOUT_ASSIGNMENT = 3;
/** 과제 응시의 질문 수는 루브릭 기준 수(1~4). 백엔드 `MAX_QUESTIONS_PER_SESSION`과 같다. */
export const MAX_QUESTIONS = 4;

/**
 * 모든 응시 표의 질문 칸 수: 보이는 응시 중 질문이 가장 많은 것에 맞춘다(1~4).
 * 응시가 없으면 빠른 시연 기준(3)으로 둔다.
 */
export function questionColumns(rows: Pick<SessionListItem, "questions">[]): number {
  if (rows.length === 0) return QUESTIONS_WITHOUT_ASSIGNMENT;
  const most = Math.max(...rows.map((r) => r.questions.length));
  return Math.min(MAX_QUESTIONS, Math.max(1, most));
}

const PLACES = ["한", "두", "세", "네"] as const;

/** "세 곳"처럼 질문 수를 우리말 수로. 1~4 밖이면 숫자로. */
export function placesLabel(n: number): string {
  const word = PLACES[n - 1];
  return word ? `${word} 곳` : `${n}곳`;
}
