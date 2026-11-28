// 질문·요약이 제출물에 기대고 있는지 교수에게 보여 주는 말. 서버가 붙이는 표시 문자열은 고정값이다
// (design/질문_품질_근거_설계.md §C). 화면은 이 모듈만 보고 이름과 한 줄 설명을 정한다.

export interface FlagNote {
  /** 원래 표시 문자열 */
  flag: string;
  /** 화면에 굵게 보일 이름 */
  label: string;
  /** 이름 아래 한 줄 설명. 모르는 표시는 없다. */
  explain: string | null;
}

export const GROUNDING_FLAGS = {
  needsEvidence: "근거 확인 필요",
  mayBeTrivial: "지엽적일 수 있음",
  summaryNeedsEvidence: "요약 근거 확인 필요",
} as const;

const KNOWN: Record<string, { label: string; explain: string }> = {
  [GROUNDING_FLAGS.needsEvidence]: { label: "근거 확인 필요", explain: "질문이 과제에 없는 내용을 말했을 수 있어요" },
  [GROUNDING_FLAGS.mayBeTrivial]: { label: "지엽적일 수 있음", explain: "과제의 핵심이 아닌 곳을 물었을 수 있어요" },
  [GROUNDING_FLAGS.summaryNeedsEvidence]: { label: "요약 확인 필요", explain: "이 요약은 확인이 필요해요" },
};

/** 표시 하나를 이름·설명으로 푼다. "틀에서 벗어남: …"처럼 콜론으로 붙은 세부 내용은 설명으로 옮긴다. */
export function describeFlag(raw: string): FlagNote {
  const flag = raw.trim();
  const known = KNOWN[flag];
  if (known) return { flag, ...known };
  const colon = flag.indexOf(": ");
  if (colon > 0 && colon < flag.length - 2) {
    return { flag, label: flag.slice(0, colon).trim(), explain: flag.slice(colon + 2).trim() };
  }
  return { flag, label: flag, explain: null };
}

/** 여러 표시를 중복 없이, 빈 값을 빼고 푼다. */
export function describeFlags(flags: readonly string[] | null | undefined): FlagNote[] {
  const seen = new Set<string>();
  const out: FlagNote[] = [];
  for (const f of flags ?? []) {
    const key = f.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(describeFlag(key));
  }
  return out;
}

/** 근거 인용을 화면에 쓸 모양으로: 앞뒤 공백·감싼 따옴표를 걷고, 빈 값·중복을 뺀다. */
export function cleanQuotes(quotes: readonly string[] | null | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of quotes ?? []) {
    const q = raw.trim().replace(/^["“”'‘’]+|["“”'‘’]+$/g, "").trim();
    if (!q || seen.has(q)) continue;
    seen.add(q);
    out.push(q);
  }
  return out;
}

/** 표의 한 행을 옮긴 인용("1 | 비효과적 기도청결 | …")은 칸으로 나눠 보인다. 표가 아니면 한 덩어리. */
export function quoteCells(quote: string): string[] {
  if (!quote.includes(" | ")) return [quote];
  const cells = quote
    .split(" | ")
    .map((c) => c.trim())
    .filter(Boolean);
  return cells.length > 0 ? cells : [quote];
}
