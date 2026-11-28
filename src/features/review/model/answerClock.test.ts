import { describe, expect, it } from "vitest";
import type { RecordingMarker, ReportAttempt, ReportTurn, Signal } from "@/domain/types";
import { audioClockMs, audioTarget, buildClock, clockPercent, promptAt, quoteAt, signalAt, turnAt } from "./answerClock";

const attempt = (over: Omit<Partial<ReportAttempt>, "timeline"> & { timeline?: Partial<ReportAttempt["timeline"]> } = {}): ReportAttempt => {
  const { timeline, ...rest } = over;
  return {
    number: 1,
    transcript: "",
    duration_sec: 10,
    channel: "voice",
    recorded_at: "2026-11-26T10:00:00Z",
    audio_url: null,
    label: null,
    is_counted: true,
    ...rest,
    timeline: { shown_at_ms: 0, record_started_ms: 0, speech_onset_ms: null, speech_segments: [], end_ms: null, visibility_events: [], interjections_shown: [], ...timeline },
  };
};
const turn = (id: string, kind: ReportTurn["kind"], attempts: ReportAttempt[]): ReportTurn => ({ id, kind, prompt: "", reason: null, time_limit_sec: 90, attempts });

// 본 답 30초(6초부터 말함, 12초에 끼어들기), 꼬리 답 12초(3.4초부터 말함)
const MAIN_TEXT = "첫 문장입니다. 둘째 문장입니다.";
const turns = [
  turn("t1", "main", [
    attempt({
      transcript: MAIN_TEXT,
      audio_url: "/a/t1",
      timeline: { record_started_ms: 40, speech_onset_ms: 6000, speech_segments: [[6000, 10000], [20000, 30000]], end_ms: 30040, interjections_shown: [{ id: "i1", at_ms: 12000 }] },
    }),
  ]),
  turn("t2", "follow_up", [attempt({ transcript: "모르겠어요.", audio_url: "/a/t2", timeline: { record_started_ms: 50, speech_onset_ms: 3400, speech_segments: [[3400, 4700]], end_ms: 12050 } })]),
];
const item = { question_id: "q1", turns };

const marker = (kind: RecordingMarker["kind"], at: number, over: Partial<RecordingMarker> = {}): RecordingMarker => ({
  at_ms: at,
  source_offset_ms: { camera: at, screen: at - 2000 },
  kind,
  question_id: "q1",
  turn_id: null,
  label: kind,
  detail: null,
  ...over,
});

describe("소리만: 턴의 녹음을 이어 붙인 시계", () => {
  const clock = buildClock(item, "audio")!;
  it("턴이 차례로 놓이고 이름이 붙는다", () => {
    expect(clock.turns.map((t) => [t.name, t.startMs, t.answerMs, t.speechMs, t.endMs])).toEqual([
      ["본 답", 0, 40, 6000, 30040],
      ["꼬리 답", 30040, 30090, 33440, 42090],
    ]);
    expect(clock.originMs).toBe(0);
    expect(clock.endMs).toBe(42090);
    expect(clock.turns[0]!.interjections).toEqual([{ id: "i1", atMs: 12000 }]);
  });
  it("위치를 녹음 하나와 그 안의 초로, 그리고 되돌린다", () => {
    expect(audioTarget(clock, 33440)).toEqual({ url: "/a/t2", turnId: "t2", sec: 3.35 });
    expect(audioTarget(clock, 0)).toEqual({ url: "/a/t1", turnId: "t1", sec: 0 });
    expect(audioClockMs(clock, "t2", 3.35)).toBe(33440);
  });
  it("녹음이 하나도 없으면 null", () => {
    const silent = buildClock({ question_id: "q1", turns: [turn("t1", "main", [attempt()])] }, "audio")!;
    expect(audioTarget(silent, 0)).toBeNull();
  });
  it("가로 자리(0~100)", () => {
    expect(clockPercent(clock, 0)).toBe(0);
    expect(clockPercent(clock, clock.endMs)).toBe(100);
    expect(clockPercent(clock, -5)).toBe(0);
  });
});

describe("녹화: 지점의 위치로 놓는 시계", () => {
  const markers = [
    marker("question", 12_000),
    marker("follow_up", 52_000),
    marker("tap", 70_000),
    marker("question", 90_000, { question_id: "q2" }),
    marker("signal", 24_500, { turn_id: "t1", label: "끼어들기 질문 뒤 긴 멈춤" }),
  ];
  it("본 질문·꼬리질문 지점에 턴을 놓고, 손으로 답하기 지점을 둔다", () => {
    const clock = buildClock(item, "camera", markers)!;
    expect(clock.turns.map((t) => t.startMs)).toEqual([12_000, 52_000]);
    expect(clock.turns[1]!.speechMs).toBe(55_400);
    expect(clock.tapMs).toBe(70_000);
    expect(clock.originMs).toBe(12_000);
    expect(clock.endMs).toBe(72_000);
  });
  it("영상마다 다른 위치(source_offset_ms)를 쓴다", () => {
    expect(buildClock(item, "screen", markers)!.turns[0]!.startMs).toBe(10_000);
  });
  it("턴 id가 맞는 지점이 있으면 그것을 먼저 쓴다", () => {
    const clock = buildClock(item, "camera", [marker("question", 12_000), marker("follow_up", 48_000, { turn_id: "x" }), marker("follow_up", 50_000, { turn_id: "t2" })])!;
    expect(clock.turns[1]!.startMs).toBe(50_000);
  });
  it("꼬리질문 지점이 없으면 앞 턴이 끝난 곳에 잇는다", () => {
    expect(buildClock(item, "camera", [marker("question", 12_000)])!.turns[1]!.startMs).toBe(42_040);
  });
  it("이 질문이 영상에 없으면 null", () => {
    expect(buildClock(item, "camera", [marker("question", 5_000, { question_id: "q2" })])).toBeNull();
  });
});

describe("인용·신호·물은 곳의 자리", () => {
  const audio = buildClock(item, "audio")!;
  it("인용은 받아쓴 글 안 위치를 말한 구간에 비례해 어림하고, 조금 앞에서 시작한다", () => {
    // "둘째 문장입니다."는 글의 절반쯤 → 말한 14초 가운데 7초쯤 → 첫 구간(4초)을 지나 둘째 구간 20초 + 3초쯤
    const at = quoteAt(audio, "t1", "둘째 문장입니다.")!;
    expect(at).toBeGreaterThan(20_000);
    expect(at).toBeLessThan(26_000);
  });
  it("맨 앞 인용·찾지 못한 인용·인용 없음은 그 턴의 말 시작", () => {
    expect(quoteAt(audio, "t1", "첫 문장입니다.")).toBe(6000);
    expect(quoteAt(audio, "t1", "없는 말")).toBe(6000);
    expect(quoteAt(audio, "t1", null)).toBe(6000);
    expect(quoteAt(audio, "zz", "첫")).toBeNull();
  });
  it("물은 곳은 그 턴의 질문이 뜬 순간, 턴 자리는 말 시작", () => {
    expect(promptAt(audio, "t2")).toBe(30_040);
    expect(turnAt(audio, "t2")).toBe(33_440);
    expect(promptAt(audio, null)).toBeNull();
  });

  const sig = (over: Partial<Signal>): Signal => ({ code: "x", label_ko: "신호", detail_ko: "", weight: 1, turn_id: null, at_ms: null, ...over });
  it("끼어들기 뒤 멈춤은 끼어든 순간, 그 밖 턴 신호는 말 시작, 턴 없는 신호는 자리 없음(손으로 답하기는 녹화에서만)", () => {
    expect(signalAt(audio, sig({ code: "stall_after_interjection", turn_id: "t1" }))).toBe(12_000);
    expect(signalAt(audio, sig({ code: "followup_drop", turn_id: "t2" }))).toBe(33_440);
    expect(signalAt(audio, sig({ code: "tap_miss" }))).toBeNull();
    const video = buildClock(item, "camera", [marker("question", 12_000), marker("tap", 70_000)])!;
    expect(signalAt(video, sig({ code: "tap_miss" }))).toBe(70_000);
  });
  it("녹화에서는 같은 턴·같은 문구의 신호 지점을 먼저 쓴다", () => {
    const markers = [marker("question", 12_000), marker("signal", 24_500, { turn_id: "t1", label: "끼어들기 질문 뒤 긴 멈춤" })];
    const video = buildClock(item, "camera", markers)!;
    expect(signalAt(video, sig({ code: "stall_after_interjection", turn_id: "t1", label_ko: "끼어들기 질문 뒤 긴 멈춤" }), markers)).toBe(24_500);
  });
});
