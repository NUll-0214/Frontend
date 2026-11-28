import type { BlueprintFocus, Criterion, Lens } from "@/domain/types";

export const LENSES: Array<{ value: Lens | null; label: string; hint: string }> = [
  { value: "근거", label: "근거", hint: "왜 그렇게 판단했나" },
  { value: "과정", label: "과정", hint: "어떻게 거기에 이르렀나" },
  { value: "바꿔 보기", label: "바꿔 보기", hint: "조건이 바뀌면 어떻게 되나" },
  { value: "연결", label: "연결", hint: "다른 부분과 어떻게 이어지나" },
  { value: "대안", label: "대안", hint: "다른 방법과 비교하면" },
  { value: null, label: "AI가 고름", hint: "학생 과제에 맞는 각도를 고른다" },
];

export const FOCUSES: Array<{ value: BlueprintFocus; label: string }> = [
  { value: "any", label: "아무 곳" },
  { value: "table", label: "표" },
  { value: "figure", label: "그래프·그림" },
  { value: "text", label: "글 문단" },
  { value: "handwriting", label: "손풀이 줄" },
  { value: "code", label: "코드 줄" },
];

/** 루브릭 표의 세 수준(칸 이름은 화면에 보이는 그대로). */
export const LEVELS = [
  { key: "understood", label: "이해함", hint: "이렇게 말하면 이해한 것" },
  { key: "partial", label: "부분 이해", hint: "여기까지면 일부만" },
  { key: "not_explained", label: "설명 못함", hint: "이러면 설명하지 못한 것" },
] as const;

export const MAX_CRITERIA = 4;

export function emptyCriterion(title = ""): Criterion {
  return {
    title,
    levels: { understood: "", partial: "", not_explained: "" },
    blueprint: { ask: "", lens: null, focus: "any", avoid: "", fixed_question: null },
  };
}

/** 저장 전에 고칠 곳. 빈 배열이면 저장할 수 있다. */
export function criteriaProblems(criteria: Criterion[]): string[] {
  const out: string[] = [];
  if (criteria.length === 0) out.push("루브릭 기준을 하나 이상 넣어 주세요.");
  criteria.forEach((c, i) => {
    const n = i + 1;
    if (!c.title.trim()) out.push(`기준 ${n}의 이름을 적어 주세요.`);
    if (!c.levels.understood.trim()) out.push(`기준 ${n}에서 '이해함'이 어떤 모습인지 적어 주세요.`);
    if (!c.blueprint.fixed_question?.trim() && !c.blueprint.ask.trim()) out.push(`기준 ${n}에서 무엇을 물을지 적어 주세요.`);
  });
  out.push(...weightProblems(criteria));
  return out;
}

// ── 배점(백엔드 #23 `criteria[].weight`) ──

export const WEIGHT_MIN = 1;
export const WEIGHT_MAX = 100;

/** 100을 기준 수로 고르게 나눈다. 나머지는 앞 기준부터 1씩(3개 → 34·33·33). 서버가 배점을 비운 과제에 채우는 값과 같다. */
export function evenWeights(n: number): number[] {
  if (n <= 0) return [];
  const base = Math.floor(100 / n);
  const extra = 100 - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
}

/** 모든 기준에 고르게 나눈 배점을 채운다. */
export function spreadWeights(criteria: Criterion[]): Criterion[] {
  const even = evenWeights(criteria.length);
  return criteria.map((c, i) => ({ ...c, weight: even[i] }));
}

/** 배점이 모두 적혀 있고 고르게 나눈 값과 같다(= 비워 둔 것과 같은 결과). */
export function isEvenSplit(criteria: readonly Criterion[]): boolean {
  const even = evenWeights(criteria.length);
  return criteria.length > 0 && criteria.every((c, i) => c.weight === even[i]);
}

/** 적힌 배점의 합(빈 칸은 0). */
export function weightTotal(criteria: readonly Criterion[]): number {
  return criteria.reduce((sum, c) => sum + (c.weight ?? 0), 0);
}

/**
 * 과제를 열 때 교수가 배점을 직접 정해 둔 것으로 볼지. 고르게 나눈 값이거나 배점이 없으면(예전 서버) 아니다:
 * 그때는 기준을 더하고 빼면 배점을 다시 고르게 나눈다.
 */
export function weightsChosen(criteria: readonly Criterion[]): boolean {
  if (criteria.every((c) => c.weight === undefined)) return false;
  return !isEvenSplit(criteria);
}

/** 배점에서 고칠 곳. 모두 비우거나 모두 적어야 하고(서버 422와 같은 문장), 적은 값은 1~100 정수. */
export function weightProblems(criteria: readonly Criterion[]): string[] {
  const filled = criteria.filter((c) => c.weight !== undefined).length;
  if (filled === 0) return [];
  if (filled < criteria.length) return ["배점은 모든 기준에 적거나 모두 비워 주세요."];
  const out: string[] = [];
  criteria.forEach((c, i) => {
    const w = c.weight;
    if (w === undefined || !Number.isInteger(w) || w < WEIGHT_MIN || w > WEIGHT_MAX) out.push(`기준 ${i + 1}의 배점은 ${WEIGHT_MIN}~${WEIGHT_MAX} 사이 정수로 적어 주세요.`);
  });
  return out;
}

/**
 * 서버로 보낼 모양: 앞뒤 공백을 정리하고 빈 고정 질문은 없앤다.
 * 배점은 모두 적혀 있고 고르게 나눈 값과 다를 때만 `weight`로 보낸다(고르게 나눈 값·모두 비움은 보내지 않아도 서버가 같게 나눈다).
 */
export function cleanCriteria(criteria: Criterion[]): Criterion[] {
  const sendWeights = criteria.length > 0 && criteria.every((c) => c.weight !== undefined) && !isEvenSplit(criteria);
  return criteria.map((c, index) => ({
    index,
    title: c.title.trim(),
    levels: { understood: c.levels.understood.trim(), partial: c.levels.partial.trim(), not_explained: c.levels.not_explained.trim() },
    blueprint: {
      ask: c.blueprint.ask.trim(),
      lens: c.blueprint.lens,
      focus: c.blueprint.focus,
      avoid: c.blueprint.avoid.trim(),
      fixed_question: c.blueprint.fixed_question?.trim() ? c.blueprint.fixed_question.trim() : null,
    },
    ...(sendWeights && c.weight !== undefined ? { weight: c.weight } : {}),
  }));
}
