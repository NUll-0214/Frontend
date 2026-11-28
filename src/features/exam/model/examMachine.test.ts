import { describe, expect, it } from "vitest";
import { session, question, turn } from "@/test/fixtures";
import { createExamState, examReducer, nextStep, type ExamEvent, type ExamState } from "./examMachine";

function run(state: ExamState, ...events: ExamEvent[]) {
  return events.reduce(examReducer, state);
}

const followUp = turn("q1-t2", { kind: "follow_up", time_limit_sec: 60 });

describe("examMachine", () => {
  it("처음 응시하면 안내 → 연습 → 첫 질문 녹음으로 간다 (음성 모드는 점검을 건너뜀)", () => {
    const s = run(createExamState(session()), { type: "INTRO_DONE" });
    expect(s.phase).toEqual({ name: "practice" });
    const s2 = examReducer(s, { type: "PRACTICE_DONE" });
    expect(s2.phase).toEqual({ name: "turn", questionId: "q1", turnId: "q1-t1", rerecord: false });
  });

  it("PC 모드는 안내 뒤 채널 점검을 거친다", () => {
    const s = run(createExamState(session({ exam_mode: "pc_side_camera" })), { type: "INTRO_DONE" });
    expect(s.phase.name).toBe("setup");
    expect(examReducer(s, { type: "SETUP_DONE" }).phase.name).toBe("practice");
  });

  it("본 답 → 꼬리질문 → 탭 → 정리 → 다음 질문", () => {
    let s = run(createExamState(session()), { type: "INTRO_DONE" }, { type: "PRACTICE_DONE" }, { type: "TURN_STOPPED" });
    expect(s.phase.name).toBe("uploading");
    s = examReducer(s, {
      type: "TURN_RESULT",
      result: { question_id: "q1", turn_id: "q1-t1", transcript: "딕셔너리가 빨라서요", attempt: 1, rerecords_left: 1, next_turn: followUp, question_done: false, next_question_id: null },
    });
    expect(s.phase).toEqual({ name: "turn", questionId: "q1", turnId: "q1-t2", rerecord: false });
    expect(s.session.questions[0]!.turns).toHaveLength(2);

    s = run(s, { type: "TURN_STOPPED" }, {
      type: "TURN_RESULT",
      result: { question_id: "q1", turn_id: "q1-t2", transcript: "키로 바로 찾아요", attempt: 1, rerecords_left: 1, next_turn: null, question_done: true, next_question_id: "q2" },
    });
    expect(s.phase).toEqual({ name: "tap", questionId: "q1" });
    s = examReducer(s, { type: "TAP_DONE" });
    expect(s.phase).toEqual({ name: "review", questionId: "q1" });
    expect(s.session.questions[0]!.rerecordable_turn_id).toBe("q1-t2");
    s = examReducer(s, { type: "NEXT" });
    expect(s.phase).toEqual({ name: "turn", questionId: "q2", turnId: "q2-t1", rerecord: false });
  });

  it("다시 녹음은 질문당 남은 횟수가 있을 때만 된다", () => {
    const base = session({
      questions: [question("q1", 1, { status: "done", turns: [turn("q1-t1", { status: "answered" })], current_turn_id: null, rerecordable_turn_id: "q1-t1", tap_task: { ...question("q1", 1).tap_task, done: true } })],
    });
    const s: ExamState = { ...createExamState(base), phase: { name: "review", questionId: "q1" } };
    expect(examReducer(s, { type: "RERECORD" }).phase).toEqual({ name: "turn", questionId: "q1", turnId: "q1-t1", rerecord: true });

    const none: ExamState = { ...s, session: { ...base, questions: [{ ...base.questions[0]!, rerecords_left: 0 }] } };
    expect(examReducer(none, { type: "RERECORD" })).toBe(none);
  });

  it("업로드 실패 뒤 다시 시도하면 같은 턴을 다시 녹음한다", () => {
    let s = run(createExamState(session()), { type: "INTRO_DONE" }, { type: "PRACTICE_DONE" }, { type: "TURN_STOPPED" });
    s = examReducer(s, { type: "FAIL", message: "네트워크" });
    expect(s.phase.name).toBe("error");
    expect(examReducer(s, { type: "RETRY" }).phase).toEqual({ name: "turn", questionId: "q1", turnId: "q1-t1", rerecord: false });
  });

  it("네트워크 실패 뒤에는 이미 녹음한 답을 다시 보낼 수 있다", () => {
    let s = run(createExamState(session()), { type: "INTRO_DONE" }, { type: "PRACTICE_DONE" }, { type: "TURN_STOPPED" });
    s = examReducer(s, { type: "FAIL", message: "네트워크", canResend: true });
    expect(s.phase).toMatchObject({ name: "error", canResend: true });
    expect(examReducer(s, { type: "RESEND" }).phase).toEqual({ name: "uploading", questionId: "q1", turnId: "q1-t1", rerecord: false });
  });

  it("응시가 서버에 없으면 끝 화면으로 가고, 그 뒤 실패·다시 시도는 무시한다", () => {
    let s = run(createExamState(session()), { type: "INTRO_DONE" }, { type: "PRACTICE_DONE" }, { type: "TURN_STOPPED" });
    s = examReducer(s, { type: "LOST" });
    expect(s.phase).toEqual({ name: "lost" });
    expect(examReducer(s, { type: "FAIL", message: "x" })).toBe(s);
    expect(examReducer(s, { type: "RETRY" })).toBe(s);
  });

  it("서버와 어긋나면 서버 상태로 다시 맞춘다(이미 저장된 답을 다시 보내지 않는다)", () => {
    let s = run(createExamState(session()), { type: "INTRO_DONE" }, { type: "PRACTICE_DONE" }, { type: "TURN_STOPPED" });
    const saved = session({
      questions: [
        question("q1", 1, { status: "in_progress", turns: [turn("q1-t1", { status: "answered" }), turn("q1-t2", { kind: "follow_up" })], current_turn_id: "q1-t2" }),
        question("q2", 2),
      ],
    });
    s = examReducer(s, { type: "RESYNC", session: saved });
    expect(s.phase).toEqual({ name: "turn", questionId: "q1", turnId: "q1-t2", rerecord: false });
  });

  it("새로고침 뒤에는 연습 없이 남은 단계부터 이어간다", () => {
    const resumed = session({
      questions: [
        question("q1", 1, { status: "done", turns: [turn("q1-t1", { status: "answered" })], current_turn_id: null, tap_task: { ...question("q1", 1).tap_task, done: false } }),
        question("q2", 2),
      ],
    });
    const s = createExamState(resumed);
    expect(s.practiced).toBe(true);
    expect(examReducer(s, { type: "INTRO_DONE" }).phase).toEqual({ name: "tap", questionId: "q1" });
  });

  it("모든 질문이 끝나면 완료 단계로 간다", () => {
    const allDone = session({
      questions: [question("q1", 1, { status: "done", turns: [turn("q1-t1", { status: "answered" })], current_turn_id: null, tap_task: { ...question("q1", 1).tap_task, done: true } })],
    });
    expect(nextStep(allDone)).toEqual({ name: "completing" });
  });

  it("완료된 세션은 바로 완료 화면", () => {
    expect(createExamState(session({ status: "completed" })).phase).toEqual({ name: "done" });
  });
});

describe("질문 준비(generating·generation_failed)는 상태 머신 밖", () => {
  // 비동기 접수(이슈 #5) 뒤 질문을 만드는 동안·실패한 뒤의 응시는 질문이 비어 있다.
  // 상태 머신에 넣으면 할 질문이 없어 바로 제출(completing)로 가 버리므로, ExamPage가 대기·실패 화면에서 막고
  // createExamState는 in_progress·completed에서만 부른다(Generating.test.tsx가 화면 쪽을 확인한다).
  const empty = { questions: [], current_question_id: null, current_turn_id: null, progress: { done: 0, total: 2 } };

  it.each(["generating", "generation_failed"] as const)("%s 응시를 상태 머신에 넣으면 질문 없이 제출로 가 버린다(그래서 넣지 않는다)", (status) => {
    const s = session({ status, ...empty });
    expect(nextStep(s)).toEqual({ name: "completing" });
  });

  it("서버가 in_progress로 바꾼 뒤에야 안내부터 시작하고, completed면 끝 화면이다", () => {
    expect(createExamState(session({ status: "in_progress" })).phase).toEqual({ name: "intro" });
    expect(createExamState(session({ status: "completed" })).phase).toEqual({ name: "done" });
  });
});
