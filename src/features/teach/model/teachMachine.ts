import { normalizeForMatch } from "@/services/speech/keywordSpotter";
import { AGREE_WORDS, GIVE_UP_WORDS, type CheckStep, type ExplainStep, type TeachPlan, type TeachStep } from "./plan";

/**
 * 가르치기 한 판의 상태 머신(순수 함수).
 * 화면·마이크·음성 합성과 분리되어 있어서, 대본으로 돌리든 실제 목소리로 돌리든 같은 규칙을 탄다.
 *
 *   idle ─START→ speaking ─SPOKEN→ listening ─(PAUSE|TIMEOUT)→ speaking(다음 단계) … → done
 */
export type Phase = "idle" | "speaking" | "listening" | "done";

/** 되묻기 결과. 판정이 아니라 일어난 일을 그대로 적는다. */
export type CheckStatus =
  | "asked" // 쫑이가 되묻는 중
  | "corrected" // 틀린 되묻기를 학생이 바로잡음
  | "accepted" // 틀린 되묻기에 학생이 그렇다고 함
  | "confirmed" // 맞는 되묻기에 학생이 그렇다고 함
  | "disputed" // 맞는 되묻기에 학생이 아니라고 함
  | "unanswered";

export interface Note {
  id: string;
  stepId: string;
  row: string;
  kind: "taught" | "check" | "blank";
  text: string;
  status?: CheckStatus;
  fixedText?: string;
}

export interface TeachState {
  plan: TeachPlan;
  phase: Phase;
  stepIndex: number;
  notes: Note[];
  /** 말로 설명되어 잉크가 진해진 문장 */
  lit: string[];
  /** 과제에는 적혀 있지만 설명하지 못한 문장 */
  gaps: string[];
  anchor: string | null;
  /** 지금까지 질문이 짚었던 문장들(형광펜은 지나간 뒤에도 남는다) */
  marked: string[];
  /** 이번 단계에서 학생이 "모르겠다"고 했는가 */
  gaveUp: boolean;
}

export type TeachEvent =
  | { type: "START" }
  | { type: "SPOKEN" }
  | { type: "HEARD"; text: string }
  | { type: "PAUSE" }
  | { type: "TIMEOUT" }
  | { type: "RESET" };

export function createTeachState(plan: TeachPlan): TeachState {
  return { plan, phase: "idle", stepIndex: 0, notes: [], lit: [], gaps: [], anchor: null, marked: [], gaveUp: false };
}

export function currentStep(state: TeachState): TeachStep | null {
  return state.plan.steps[state.stepIndex] ?? null;
}

const includesAny = (text: string, terms: string[]) => {
  const n = normalizeForMatch(text);
  return terms.some((t) => n.includes(normalizeForMatch(t)));
};

/** "네", "맞아요"처럼 말머리에서 동의했는가. ("거네요" 같은 말끝과 헷갈리지 않게 첫 두 낱말만 본다) */
export function startsWithAgreement(text: string): boolean {
  const heads = text.trim().split(/\s+/).slice(0, 2).map(normalizeForMatch);
  return heads.some((h) => AGREE_WORDS.some((w) => h.startsWith(w)));
}

const uniq = (xs: string[]) => [...new Set(xs)];

function enter(state: TeachState, index: number): TeachState {
  const step = state.plan.steps[index];
  if (!step) return { ...state, phase: "done", stepIndex: index, anchor: null, gaveUp: false };
  const base: TeachState = { ...state, phase: "speaking", stepIndex: index, gaveUp: false };
  if (step.kind === "explain") return { ...base, anchor: step.anchor, marked: uniq([...state.marked, step.anchor]) };
  // 되묻기는 쫑이가 말을 꺼내는 순간 여백에 적힌다
  return { ...base, notes: [...state.notes, { id: step.id, stepId: step.id, row: step.row, kind: "check", text: step.note, status: "asked" }] };
}

function heardExplain(state: TeachState, step: ExplainStep, text: string): TeachState {
  const fresh = step.concepts.filter((c) => !state.notes.some((n) => n.id === c.id) && includesAny(text, c.triggers));
  const gaveUp = state.gaveUp || includesAny(text, GIVE_UP_WORDS);
  if (fresh.length === 0) return gaveUp === state.gaveUp ? state : { ...state, gaveUp };
  return {
    ...state,
    gaveUp,
    notes: [...state.notes, ...fresh.map((c): Note => ({ id: c.id, stepId: step.id, row: step.row, kind: "taught", text: c.note }))],
    lit: uniq([...state.lit, ...fresh.flatMap((c) => c.lights)]),
  };
}

function heardCheck(state: TeachState, step: CheckStep, text: string): TeachState {
  const denied = includesAny(text, step.denyTriggers);
  const agreed = !denied && startsWithAgreement(text);
  if (!denied && !agreed) return state;
  // "네… 아니 그게 아니라"처럼 말을 고치면 나중 것이 이긴다(부정이 동의보다 우선)
  const status: CheckStatus = step.isWrong ? (denied ? "corrected" : "accepted") : denied ? "disputed" : "confirmed";
  const prev = state.notes.find((n) => n.id === step.id);
  if (!prev || prev.status === status) return state;
  if (prev.status === "corrected" || prev.status === "disputed") return state;
  const good = status === "corrected" || status === "confirmed";
  return {
    ...state,
    notes: state.notes.map((n) => (n.id === step.id ? { ...n, status, fixedText: status === "corrected" ? step.fixedNote : undefined } : n)),
    lit: good ? uniq([...state.lit, ...step.lights]) : state.lit,
  };
}

function settled(state: TeachState, step: TeachStep): boolean {
  if (step.kind === "check") return state.notes.find((n) => n.id === step.id)?.status !== "asked";
  return step.concepts.every((c) => state.notes.some((n) => n.id === c.id));
}

/** 듣지 못한 채로 단계를 닫는다: 빈칸을 남기고 다음으로. */
function closeUnanswered(state: TeachState, step: TeachStep): TeachState {
  if (step.kind === "check") {
    return { ...state, notes: state.notes.map((n) => (n.id === step.id && n.status === "asked" ? { ...n, status: "unanswered" as const } : n)) };
  }
  const missing = step.concepts.filter((c) => !state.notes.some((n) => n.id === c.id));
  return {
    ...state,
    notes: [...state.notes, ...missing.map((c): Note => ({ id: c.id, stepId: step.id, row: step.row, kind: "blank", text: c.blankNote }))],
    gaps: uniq([...state.gaps, ...missing.flatMap((c) => c.lights)]),
  };
}

export function teachReducer(state: TeachState, event: TeachEvent): TeachState {
  if (event.type === "RESET") return createTeachState(state.plan);
  if (event.type === "START") return state.phase === "idle" ? enter(state, 0) : state;
  const step = currentStep(state);
  if (!step) return state;
  switch (event.type) {
    case "SPOKEN":
      return state.phase === "speaking" ? { ...state, phase: "listening" } : state;
    case "HEARD":
      if (state.phase !== "listening") return state;
      return step.kind === "explain" ? heardExplain(state, step, event.text) : heardCheck(state, step, event.text);
    case "PAUSE":
      if (state.phase !== "listening") return state;
      if (settled(state, step)) return enter(state, state.stepIndex + 1);
      if (state.gaveUp) return enter(closeUnanswered(state, step), state.stepIndex + 1);
      return state;
    case "TIMEOUT":
      if (state.phase !== "listening") return state;
      return enter(settled(state, step) ? state : closeUnanswered(state, step), state.stepIndex + 1);
  }
}

export interface TeachCounts {
  taught: number;
  corrected: number;
  blanks: number;
}

export function countsOf(state: TeachState): TeachCounts {
  const taught = state.notes.filter((n) => n.kind === "taught" || n.status === "corrected" || n.status === "confirmed").length;
  return {
    taught,
    corrected: state.notes.filter((n) => n.status === "corrected").length,
    blanks: state.notes.filter((n) => n.kind === "blank").length,
  };
}
