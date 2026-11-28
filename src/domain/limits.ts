/**
 * 서버가 막는 글자 수(seolmyeong-backend `app/api/schemas.py`). 입력 칸의 maxLength와 안내에 같은 값을 쓴다.
 * 서버 값을 바꾸면 여기도 같이 바꾼다.
 */
export const LIMITS = {
  course: 60,
  title: 120,
  instructions: 8_000,
  /** 루브릭 초안 요청(`rubric-draft`)의 붙여 넣은 글 */
  rubricText: 8_000,
  criterionTitle: 120,
  level: 300,
  ask: 300,
  avoid: 300,
  fixedQuestion: 300,
  questionPrompt: 200,
  regenerateInstruction: 200,
} as const;

/** 서버 검증 오류(`VALIDATION_ERROR`) 본문의 `errors[]` 한 줄. */
export interface FieldError {
  loc: Array<string | number>;
  msg: string;
  type: string;
}

export function limitMessage(limit: number) {
  return `${limit.toLocaleString("ko-KR")}자까지 쓸 수 있어요.`;
}

/** 서버 오류 위치를 칸 경로로: `["body", "criteria", 0, "title"]` → `"criteria.0.title"`. */
export function fieldPath(loc: ReadonlyArray<string | number>): string {
  return (loc[0] === "body" ? loc.slice(1) : loc).join(".");
}

/** 칸 경로마다 첫 오류 하나만 남긴다. */
export function errorsByField(errors: readonly FieldError[]): Map<string, FieldError> {
  const out = new Map<string, FieldError>();
  for (const e of errors) {
    const key = fieldPath(e.loc);
    if (!out.has(key)) out.set(key, e);
  }
  return out;
}

/** 칸 아래에 보여 줄 한 문장. 글자 수를 넘겼으면 그 칸의 한도를 알려 준다. */
export function fieldMessage(e: FieldError, limit?: number): string {
  if (e.type === "string_too_long" && limit !== undefined) return limitMessage(limit);
  if (e.type === "string_too_short" || e.type === "missing") return "이 칸을 채워 주세요.";
  return "이 칸을 다시 확인해 주세요.";
}
