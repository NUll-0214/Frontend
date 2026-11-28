import type { ReportAttempt, ReportItem, SessionListItem, Verdict } from "./types";

// 과제 화면 "학생" 탭의 학생 목록(프론트 이슈 #36): 한 줄 표의 칸과 줄을 펼친 미리 보기에 쓰는 계산.

/** 표의 짧은 판정 글자. 막대 모양과 함께 쓰고, 화면 읽기 프로그램에는 전체 이름을 읽힌다. */
export const SHORT_VERDICT: Record<Verdict, string> = {
  understood: "이해",
  partial: "부분",
  not_explained: "못함",
};

/** 판단 점: 질문마다 하나, 교수가 판단한 질문만 채운다(질문 순서대로). */
export function judgedMarks(row: SessionListItem): boolean[] {
  return [...row.questions].sort((a, b) => a.order - b.order).map((q) => q.professor_verdict !== null);
}

/** 표에 적는 점수: 정수로. */
export function wholeScore(score: number): number {
  return Math.round(score);
}

/** 줄을 펼친 미리 보기의 기준 카드 하나: AI 한 줄 요약 · 학생 인용 · 본 답 녹음. */
export interface PreviewCard {
  summary: string;
  /** 학생이 한 말. 근거 구절(원문 그대로)이 없으면 본 답 받아쓴 글의 첫 문장. 둘 다 없으면 null. */
  quote: string | null;
  /** 본 답의 평가에 쓰인 시도의 녹음. 없으면 null(재생 버튼을 숨긴다). */
  audioUrl: string | null;
}

/** 글의 첫 문장(마침표·물음표·느낌표·줄바꿈까지). 빈 글이면 null. */
export function firstSentence(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const end = trimmed.search(/[.?!。…](\s|$)|\n/);
  const sentence = end === -1 ? trimmed : trimmed.slice(0, trimmed[end] === "\n" ? end : end + 1);
  return sentence.trim() || null;
}

/** 본 답(main turn)의 평가에 쓰인 시도: 센 시도, 없으면 마지막 시도. 리포트 화면과 같은 규칙. */
function mainAttempt(item: ReportItem): ReportAttempt | null {
  const main = item.turns.find((t) => t.kind === "main");
  if (!main) return null;
  return main.attempts.find((a) => a.is_counted) ?? main.attempts.at(-1) ?? null;
}

export function previewOf(item: ReportItem): PreviewCard {
  const attempt = mainAttempt(item);
  const quote = item.evidence_quotes[0]?.trim() || firstSentence(attempt?.transcript ?? item.transcript);
  return {
    summary: item.summary.trim(),
    quote: quote || null,
    audioUrl: attempt ? attempt.audio_url : item.answer_audio_url,
  };
}
