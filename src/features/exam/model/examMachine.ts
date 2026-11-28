import type { ExamMode, Question, Session, Turn, TurnAnswerResult } from "@/domain/types";

/**
 * 학생 응시 흐름(순수 상태 머신). 화면·녹음·네트워크를 모른다.
 *
 *   intro → setup(PC 모드만) → practice(첫 응시만) → [turn → (turn…) → tap → review] × 질문 수 → completing → done
 *
 * turn 단계에 들어가면 질문이 뜨고 면접관이 읽어 준다. 녹음은 읽기가 끝난 순간(읽을 소리가 없으면 뜨는 순간) 시작한다 — `useTurnCapture`.
 */
export type Phase =
  | { name: "intro" }
  | { name: "setup" }
  | { name: "practice" }
  | { name: "turn"; questionId: string; turnId: string; rerecord: boolean }
  | { name: "uploading"; questionId: string; turnId: string; rerecord: boolean }
  | { name: "tap"; questionId: string }
  | { name: "review"; questionId: string }
  | { name: "completing" }
  | { name: "done" }
  | { name: "error"; title: string; message: string; retry: Phase; canResend: boolean }
  /** 서버에 이 응시가 없다(되돌릴 수 없음). 과제 링크에서 다시 시작해야 한다. */
  | { name: "lost" };

export interface ExamState {
  session: Session;
  examMode: ExamMode;
  phase: Phase;
  /** 이 기기에서 연습 질문을 이미 했는지 */
  practiced: boolean;
}

export type ExamEvent =
  | { type: "INTRO_DONE" }
  | { type: "SETUP_DONE" }
  | { type: "PRACTICE_DONE" }
  | { type: "TURN_STOPPED" }
  | { type: "TURN_RESULT"; result: TurnAnswerResult }
  | { type: "TAP_DONE" }
  | { type: "RERECORD" }
  | { type: "NEXT" }
  | { type: "COMPLETED" }
  | { type: "FAIL"; message: string; title?: string; canResend?: boolean }
  | { type: "LOST" }
  | { type: "RETRY" }
  /** 이미 녹음한 답을 그대로 다시 보낸다(네트워크 실패 뒤) */
  | { type: "RESEND" }
  /** 서버 상태가 기준이다: 받아 온 세션으로 다음 단계를 다시 정한다 */
  | { type: "RESYNC"; session: Session };

export function examModeOf(session: Session): ExamMode {
  return session.exam_mode;
}

export function createExamState(session: Session): ExamState {
  const examMode = examModeOf(session);
  if (session.status === "completed") return { session, examMode, phase: { name: "done" }, practiced: true };
  return { session, examMode, phase: { name: "intro" }, practiced: hasStarted(session) };
}

export function hasStarted(session: Session): boolean {
  return session.questions.some((q) => q.turns.some((t) => t.status === "answered") || q.tap_task.done);
}

/** 서버 상태에서 다음에 할 일을 고른다(새로고침 뒤 이어 하기에도 쓴다). */
export function nextStep(session: Session): Phase {
  const ordered = [...session.questions].sort((a, b) => a.order - b.order);
  for (const q of ordered) {
    const pending = pendingTurn(q);
    if (pending) return { name: "turn", questionId: q.id, turnId: pending.id, rerecord: false };
    if (!q.tap_task.done && q.tap_task.choices.length > 0) return { name: "tap", questionId: q.id };
  }
  return { name: "completing" };
}

function pendingTurn(q: Question): Turn | undefined {
  if (q.current_turn_id) {
    const t = q.turns.find((x) => x.id === q.current_turn_id);
    if (t && t.status === "pending") return t;
  }
  return q.turns.find((t) => t.status === "pending");
}

export function examReducer(state: ExamState, event: ExamEvent): ExamState {
  const { phase } = state;
  switch (event.type) {
    case "INTRO_DONE":
      if (phase.name !== "intro") return state;
      return go(state, state.examMode === "pc_side_camera" ? { name: "setup" } : afterSetup(state));
    case "SETUP_DONE":
      if (phase.name !== "setup") return state;
      return go(state, afterSetup(state));
    case "PRACTICE_DONE":
      if (phase.name !== "practice") return state;
      return { ...state, practiced: true, phase: nextStep(state.session) };
    case "TURN_STOPPED":
      if (phase.name !== "turn") return state;
      return go(state, { name: "uploading", questionId: phase.questionId, turnId: phase.turnId, rerecord: phase.rerecord });
    case "TURN_RESULT": {
      if (phase.name !== "uploading") return state;
      const session = applyTurnResult(state.session, event.result);
      const q = findQuestion(session, phase.questionId);
      let next: Phase;
      if (event.result.next_turn) {
        next = { name: "turn", questionId: phase.questionId, turnId: event.result.next_turn.id, rerecord: false };
      } else if (!q.tap_task.done && q.tap_task.choices.length > 0) {
        next = { name: "tap", questionId: q.id };
      } else {
        next = { name: "review", questionId: q.id };
      }
      return { ...state, session, phase: next };
    }
    case "TAP_DONE": {
      if (phase.name !== "tap") return state;
      const session = updateQuestion(state.session, phase.questionId, (q) => ({
        ...q,
        tap_task: { ...q.tap_task, done: true },
      }));
      return { ...state, session, phase: { name: "review", questionId: phase.questionId } };
    }
    case "RERECORD": {
      if (phase.name !== "review") return state;
      const q = findQuestion(state.session, phase.questionId);
      if (q.rerecords_left <= 0 || !q.rerecordable_turn_id) return state;
      return go(state, { name: "turn", questionId: q.id, turnId: q.rerecordable_turn_id, rerecord: true });
    }
    case "NEXT":
      if (phase.name !== "review") return state;
      return go(state, nextStep(state.session));
    case "COMPLETED":
      if (phase.name !== "completing") return state;
      return {
        ...state,
        session: { ...state.session, status: "completed" },
        phase: { name: "done" },
      };
    case "FAIL":
      if (phase.name === "error" || phase.name === "lost") return state;
      return go(state, {
        name: "error",
        title: event.title ?? "잠깐 문제가 생겼어요",
        message: event.message,
        retry: retryTarget(phase),
        canResend: Boolean(event.canResend) && phase.name === "uploading",
      });
    case "LOST":
      return go(state, { name: "lost" });
    case "RETRY":
      if (phase.name !== "error") return state;
      return go(state, phase.retry);
    case "RESEND":
      if (phase.name !== "error" || !phase.canResend || phase.retry.name !== "turn") return state;
      return go(state, { name: "uploading", questionId: phase.retry.questionId, turnId: phase.retry.turnId, rerecord: phase.retry.rerecord });
    case "RESYNC":
      return { ...state, session: event.session, practiced: true, phase: event.session.status === "completed" ? { name: "done" } : nextStep(event.session) };
  }
}

function afterSetup(state: ExamState): Phase {
  return state.practiced ? nextStep(state.session) : { name: "practice" };
}

/** 업로드가 실패하면 같은 턴을 다시 녹음한다(녹음은 이미 끝났으므로). */
function retryTarget(phase: Phase): Phase {
  if (phase.name === "uploading") {
    return { name: "turn", questionId: phase.questionId, turnId: phase.turnId, rerecord: phase.rerecord };
  }
  return phase;
}

function go(state: ExamState, phase: Phase): ExamState {
  return { ...state, phase };
}

export function findQuestion(session: Session, id: string): Question {
  const q = session.questions.find((x) => x.id === id);
  if (!q) throw new Error(`question ${id} not found`);
  return q;
}

export function findTurn(session: Session, questionId: string, turnId: string): Turn {
  const t = findQuestion(session, questionId).turns.find((x) => x.id === turnId);
  if (!t) throw new Error(`turn ${turnId} not found`);
  return t;
}

function updateQuestion(session: Session, id: string, fn: (q: Question) => Question): Session {
  return { ...session, questions: session.questions.map((q) => (q.id === id ? fn(q) : q)) };
}

/** 답변 결과를 로컬 세션에 반영한다(서버를 다시 부르지 않고 다음 화면을 정한다). */
export function applyTurnResult(session: Session, r: TurnAnswerResult): Session {
  const updated = updateQuestion(session, r.question_id, (q) => {
    const turns = q.turns.map((t) =>
      t.id === r.turn_id ? { ...t, status: "answered" as const, attempts_used: r.attempt, transcript: r.transcript } : t,
    );
    if (r.next_turn && !turns.some((t) => t.id === r.next_turn!.id)) turns.push(r.next_turn);
    return {
      ...q,
      turns,
      status: r.question_done ? "done" : "in_progress",
      current_turn_id: r.next_turn?.id ?? null,
      rerecords_left: r.rerecords_left,
      // 서버 규칙: 다시 녹음은 가장 최근에 답한 턴만, 남은 횟수가 있을 때.
      rerecordable_turn_id: r.rerecords_left > 0 ? r.turn_id : null,
    };
  });
  const done = updated.questions.filter((q) => q.status === "done").length;
  return { ...updated, progress: { ...updated.progress, done }, current_question_id: r.next_question_id ?? r.question_id };
}
