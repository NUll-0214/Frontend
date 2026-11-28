import { LIMITS, errorsByField, fieldMessage, limitMessage, type FieldError } from "@/domain/limits";
import type { RecordingSetting } from "@/domain/types";
import { LEVELS } from "./rubric";

/** 과목·과제 이름은 서버(60·120자)보다 짧게 막아 둔 기존 값을 그대로 쓴다. */
export const COURSE_MAX = 40;
export const TITLE_MAX = 60;
/** "가지고 계신 루브릭" 칸은 저장이 아니라 초안 요청(`POST /api/assignments/rubric-draft`의 `rubric_text`)으로 간다. */
export const RUBRIC_TEXT_MAX = LIMITS.rubricText;

/** 출제 틀 칸의 화면 이름(BlueprintCard에 보이는 그대로). */
export const BLUEPRINT_LABELS = {
  ask: "무엇을 물을까요",
  fixed_question: "모든 학생에게 나갈 질문",
  avoid: "묻지 말아야 할 것",
} as const;

/** 편집기에서 서버로 가는 글 칸들. 저장 실패 때 값이 그대로인지 비교하는 데 쓴다. */
export interface EditorForm {
  course: string;
  title: string;
  instructions: string;
  criteria: ReadonlyArray<{
    title: string;
    levels: Record<(typeof LEVELS)[number]["key"], string>;
    blueprint: { ask: string; avoid: string; fixed_question: string | null };
  }>;
  /** 저장할 때 보낸 기록 방식. 글 칸만 비교하는 곳(테스트 등)에서는 없어도 된다. */
  recording?: RecordingSetting;
}

/** 칸 경로 하나가 화면 어디인지: 몇 번째 단계, 사람에게 짚어 줄 이름, 그 칸의 글자 한도(글 칸이 아니면 없음). */
export interface FieldSpec {
  step: number;
  place: string;
  limit?: number;
}

/** 기록 방식 묶음 안에서 서버가 막은 곳. 화면의 묶음 이름과 같다. */
export const RECORDING_LABELS = {
  mode: "기록 방식",
  sources: "녹화할 것",
  retention_days: "보관 기간",
} as const;
export type RecordingPart = keyof typeof RECORDING_LABELS;

/** `recording.*` 경로가 기록 방식 묶음의 어느 부분인지. 기록 방식 경로가 아니면 null. */
export function recordingPart(path: string): RecordingPart | null {
  if (path === "recording" || path === "recording.mode") return "mode";
  if (path === "recording.retention_days") return "retention_days";
  if (path === "recording.sources" || path.startsWith("recording.sources.")) return "sources";
  return null;
}

/** 서버 칸 경로(`"criteria.1.levels.partial"`) → 화면 칸. 화면에 없는 경로면 null. */
export function fieldSpec(path: string): FieldSpec | null {
  if (path === "course") return { step: 0, place: "'과목' 칸", limit: COURSE_MAX };
  if (path === "title") return { step: 0, place: "'과제 이름' 칸", limit: TITLE_MAX };
  if (path === "instructions") return { step: 0, place: "'학생에게 준 안내문' 칸", limit: LIMITS.instructions };
  const part = recordingPart(path);
  if (part) return { step: 3, place: `'${RECORDING_LABELS[part]}'` };
  const m = /^criteria\.(\d+)\.(.+)$/.exec(path);
  if (!m) return null;
  const n = Number(m[1]) + 1;
  const rest = m[2];
  if (rest === "title") return { step: 1, place: `기준 ${n}의 이름 칸`, limit: LIMITS.criterionTitle };
  const level = LEVELS.find((l) => rest === `levels.${l.key}`);
  if (level) return { step: 1, place: `기준 ${n}의 '${level.label}' 칸`, limit: LIMITS.level };
  if (rest === "blueprint.ask") return { step: 2, place: `기준 ${n}의 '${BLUEPRINT_LABELS.ask}' 칸`, limit: LIMITS.ask };
  if (rest === "blueprint.fixed_question") return { step: 2, place: `기준 ${n}의 '${BLUEPRINT_LABELS.fixed_question}' 칸`, limit: LIMITS.fixedQuestion };
  if (rest === "blueprint.avoid") return { step: 2, place: `기준 ${n}의 '${BLUEPRINT_LABELS.avoid}' 칸`, limit: LIMITS.avoid };
  return null;
}

/** 경로를 따라 값을 꺼낸다(`"criteria.0.title"`). 없으면 undefined. */
export function valueAt(root: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((v, k) => (v !== null && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined), root);
}

/** 같은 값인지. 목록·묶음(`recording.sources` 등)은 내용으로 비교한다. */
function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * 아직 보여 줄 서버 오류: 저장할 때(`sent`)와 지금(`now`) 값이 같은 칸만 남긴다.
 * 사용자가 그 칸을 고치면 그 칸 오류는 사라진다.
 */
export function liveFieldErrors(errors: readonly FieldError[], sent: EditorForm | undefined, now: EditorForm): Map<string, FieldError> {
  const out = new Map<string, FieldError>();
  if (!sent) return out;
  for (const [path, e] of errorsByField(errors)) {
    if (sameValue(valueAt(sent, path), valueAt(now, path))) out.set(path, e);
  }
  return out;
}

/** 칸 아래 한 문장: 서버 오류가 있으면 그것, 없으면 한도에 닿았을 때 한도 안내. */
export function fieldNote(path: string, value: string, errors: ReadonlyMap<string, FieldError>): string | null {
  const spec = fieldSpec(path);
  const e = errors.get(path);
  if (e) return fieldMessage(e, spec?.limit);
  if (spec?.limit !== undefined && value.length >= spec.limit) return limitMessage(spec.limit);
  return null;
}

/** 한도에 닿았으면 한도 안내(서버로 저장하지 않는 칸용). */
export function limitNote(value: string, limit: number): string | null {
  return value.length >= limit ? limitMessage(limit) : null;
}

/** 기록 방식 묶음의 한 부분 아래에 보여 줄 문장. 서버가 그 부분을 막지 않았으면 null. */
export function recordingNote(part: RecordingPart, errors: ReadonlyMap<string, FieldError>): string | null {
  for (const [path, e] of errors) if (recordingPart(path) === part) return fieldMessage(e);
  return null;
}

/** 저장 버튼 옆 문장: 화면에서 짚을 수 있는 첫 문제 칸. 예: "기준 2의 '부분 이해' 칸: 300자까지 쓸 수 있어요." */
export function firstProblem(errors: ReadonlyMap<string, FieldError>): { step: number; text: string } | null {
  for (const [path, e] of errors) {
    const spec = fieldSpec(path);
    if (spec) return { step: spec.step, text: `${spec.place}: ${fieldMessage(e, spec.limit)}` };
  }
  return null;
}
