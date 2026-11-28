import type { ReportItem, ReportTurn, Verdict } from "./types";

/**
 * 심사 화면의 "AI 제안과 이유"(프론트 #26, 백엔드 #27·#23).
 * 리포트 항목의 `basis`가 있으면 그대로, 없으면(구버전 서버·예전 리포트) 지금 있는 필드로 같은 모양을 만든다.
 * 인용은 모두 학생 답 또는 `evidence_quotes`의 글자 그대로만 쓴다. 고르지 못하면 null(지어내지 않음).
 */

/** 말한 개념과 그 개념을 말한 학생의 문장. */
export interface BasisSaid {
  concept: string;
  quote: string | null;
  turn_id: string | null;
}

/** 물었지만 말하지 않은 개념과 그것을 물은 질문 구절. */
export interface BasisMissing {
  concept: string;
  asked_quote: string | null;
  asked_turn_id: string | null;
}

/** `GET /api/sessions/{id}/report`의 `items[].basis`. */
export interface Basis {
  level: Verdict;
  /** AI 제안 수준에 해당하는 교수의 수준 문장. 없으면 null. */
  level_sentence: string | null;
  said: BasisSaid[];
  missing: BasisMissing[];
  /** 묻지 않은 내용(참고일 뿐 흠이 아님). */
  unasked: string[];
}

/** 같은 수준 안에서 조금 덜(-1) · 그대로(0) · 조금 더(+1). */
export type Adjust = -1 | 0 | 1;

/** `PUT …/judgment` 본문(#23). 조정·한마디는 선택이고, `verdict: null`이면 서버가 둘 다 지운다. */
export interface JudgmentNote {
  verdict: Verdict | null;
  adjust?: Adjust;
  comment?: string | null;
}

/** 한마디 최대 글자 수(#23). */
export const COMMENT_MAX = 300;

/** basis를 만드는 데 쓰는 리포트 항목의 부분. `concepts_unasked`는 서버가 주지만 타입에 없어서 선택으로 읽는다. */
export type BasisSource = Pick<
  ReportItem,
  "verdict" | "criterion" | "concepts_explained" | "concepts_missing" | "evidence_quotes" | "turns" | "basis"
> & { concepts_unasked?: string[] };

/** 리포트 항목의 판단 근거. `basis`가 있으면 그것을, 없으면 지금 필드로 만든 대체를 돌려준다. */
export function basisOf(item: BasisSource): Basis {
  const levelSentence = item.criterion?.levels[item.verdict]?.trim() || null;
  const b = item.basis;
  if (b) {
    return {
      level: b.level ?? item.verdict,
      level_sentence: b.level_sentence?.trim() || null,
      said: b.said ?? [],
      missing: b.missing ?? [],
      unasked: b.unasked ?? [],
    };
  }
  const answers = answerSentences(item.turns);
  return {
    level: item.verdict,
    level_sentence: levelSentence,
    said: item.concepts_explained.map((concept) => {
      const quote = bestQuote(concept, item.evidence_quotes);
      return { concept, quote, turn_id: quote ? turnOfQuote(quote, answers) : null };
    }),
    missing: item.concepts_missing.map((concept) => ({ concept, asked_quote: null, asked_turn_id: null })),
    unasked: Array.isArray(item.concepts_unasked) ? item.concepts_unasked : [],
  };
}

/** 낱말 끝에 붙는 조사(겹치는 낱말을 셀 때 뗀다). 긴 것부터. */
const PARTICLES = ["으로", "에서", "에게", "까지", "부터", "처럼", "보다", "이나", "과", "와", "을", "를", "이", "가", "은", "는", "의", "에", "로", "도", "만"];

/** 개념·문장을 견줄 낱말로 나눈다(두 글자 이상, 조사를 뗀 줄기). */
export function stems(text: string): string[] {
  return text
    .split(/[\s·,.?!…()[\]"“”'‘’/:;~-]+/)
    .map((w) => {
      for (const p of PARTICLES) if (w.length - p.length >= 2 && w.endsWith(p)) return w.slice(0, -p.length);
      return w;
    })
    .filter((w) => w.length >= 2);
}

/**
 * 개념의 낱말이 가장 많이 겹치는 인용(글자 그대로). 겹치는 낱말이 없으면 null. 같으면 앞의 것.
 * 긴 낱말일수록 그 개념을 잘 가리키므로 겹친 낱말의 글자 수를 더해 견준다("체위배액" > "중재").
 */
export function bestQuote(concept: string, quotes: readonly string[]): string | null {
  const words = stems(concept);
  let best: string | null = null;
  let bestScore = 0;
  for (const q of quotes) {
    const text = q.trim();
    if (!text) continue;
    const score = words.reduce((sum, w) => (text.includes(w) ? sum + w.length : sum), 0);
    if (score > bestScore) {
      best = text;
      bestScore = score;
    }
  }
  return best;
}

interface AnswerText {
  turnId: string;
  text: string;
}

function answerSentences(turns: readonly ReportTurn[]): AnswerText[] {
  return turns.flatMap((t) => t.attempts.map((a) => ({ turnId: t.id, text: a.transcript })));
}

/** 그 인용이 글자 그대로 들어 있는 답의 턴. 없으면 null. */
function turnOfQuote(quote: string, answers: readonly AnswerText[]): string | null {
  const bare = quote.replace(/^["“”']|["“”']$/g, "").trim();
  return answers.find((a) => a.text.includes(bare))?.turnId ?? null;
}

/** 첫 문장(문장 끝 부호 . ? ! 뒤에 빈칸이나 끝이 오는 곳까지). 말줄임표(…)에서는 끊지 않는다. */
export function firstSentence(text: string): string {
  const t = text.trim();
  const m = /^.*?[.?!](?=\s|$)/s.exec(t);
  return (m ? m[0] : t).trim();
}

/** 꼬리질문에 답하지 못함: 꼬리 답 포함률이 0이고 실제로 꼬리 답이 있을 때, 그 턴과 답의 첫 문장. */
export function followUpMiss(item: Pick<ReportItem, "follow_up_coverage" | "turns">): { turnId: string; quote: string } | null {
  if (item.follow_up_coverage !== 0) return null;
  for (const t of item.turns) {
    if (t.kind !== "follow_up") continue;
    const a = t.attempts.find((x) => x.is_counted) ?? t.attempts.at(-1);
    const text = a?.transcript.trim();
    if (text) return { turnId: t.id, quote: firstSentence(text) };
  }
  return null;
}

/** "물은 내용 N개 가운데 본 답 a개 · 꼬리 답 b개". 꼬리 답이 없으면 follow는 null. 물은 내용이 없으면 null. */
export interface Coverage {
  asked: number;
  main: number;
  follow: number | null;
}

export function coverageOf(item: Pick<ReportItem, "main_coverage" | "follow_up_coverage" | "turns">, basis: Pick<Basis, "said" | "missing">): Coverage | null {
  const asked = basis.said.length + basis.missing.length;
  if (asked === 0) return null;
  const count = (ratio: number) => Math.max(0, Math.min(asked, Math.round(ratio * asked)));
  const answeredFollow = item.turns.some((t) => t.kind === "follow_up" && t.attempts.length > 0);
  return {
    asked,
    main: count(item.main_coverage),
    follow: answeredFollow && item.follow_up_coverage !== null ? count(item.follow_up_coverage) : null,
  };
}
