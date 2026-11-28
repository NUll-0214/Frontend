import { describe, expect, it } from "vitest";
import type { ReportAttempt, Signal, Timeline } from "./types";
import { attemptSpanMs, awaySpans, countedAttempt, factsByTurn, flowScaleMs, percent, reasonPlaces, spokenMs } from "./reviewEvidence";

const sig = (label: string, turn: string | null): Signal => ({ code: label, label_ko: label, detail_ko: `${label} 상세`, weight: 1, turn_id: turn, at_ms: null });

const timeline = (over: Partial<Timeline> = {}): Timeline => ({
  shown_at_ms: 0,
  record_started_ms: 40,
  speech_onset_ms: null,
  speech_segments: [],
  end_ms: null,
  visibility_events: [],
  interjections_shown: [],
  ...over,
});

const attempt = (over: Partial<ReportAttempt> = {}): ReportAttempt => ({
  number: 1,
  transcript: "",
  duration_sec: 0,
  channel: "voice",
  recorded_at: "2026-11-26T10:00:00Z",
  audio_url: null,
  label: null,
  is_counted: true,
  timeline: timeline(),
  ...over,
});

const turn = (id: string, attempts: ReportAttempt[] = []) => ({ id, kind: "main" as const, prompt: "", reason: null, time_limit_sec: 90, attempts });

describe("factsByTurn", () => {
  it("사실을 일어난 답별로 나누고, 답에 붙지 않는 것은 rest로 둔다(순서 그대로)", () => {
    const signals = [sig("긴 침묵", "t1"), sig("화면 이탈", "t2"), sig("문어체", "t1"), sig("짚지 못함", null)];
    const got = factsByTurn({ turns: [turn("t1"), turn("t2")], signals });
    expect(got.byTurn.get("t1")?.map((x) => x.label_ko)).toEqual(["긴 침묵", "문어체"]);
    expect(got.byTurn.get("t2")?.map((x) => x.label_ko)).toEqual(["화면 이탈"]);
    expect(got.rest.map((x) => x.label_ko)).toEqual(["짚지 못함"]);
  });

  it("이 질문에 없는 답을 가리키는 사실도 버리지 않고 rest에 둔다", () => {
    const got = factsByTurn({ turns: [turn("t1")], signals: [sig("다시 녹음 전 답", "지워진-턴")] });
    expect(got.byTurn.size).toBe(0);
    expect(got.rest).toHaveLength(1);
  });
});

describe("reasonPlaces", () => {
  const items = [
    { question_id: "q2", order: 2, signals: [sig("문어체", "b"), sig("화면 이탈", "b")] },
    { question_id: "q1", order: 1, signals: [sig("문어체", "a")] },
  ];

  it("사실마다 관찰된 질문 번호를 오름차순으로, 첫 질문을 갈 곳으로", () => {
    expect(reasonPlaces(["문어체", "화면 이탈"], items)).toEqual([
      { label: "문어체", orders: [1, 2], questionId: "q1" },
      { label: "화면 이탈", orders: [2], questionId: "q2" },
    ]);
  });

  it("어느 질문에도 없는 사실은 번호 없이 그대로 둔다", () => {
    expect(reasonPlaces(["응시 전체에서 관찰"], items)).toEqual([{ label: "응시 전체에서 관찰", orders: [], questionId: null }]);
  });
});

describe("녹음 길이와 눈금", () => {
  it("countedAttempt: 평가에 쓰인 녹음, 없으면 마지막 녹음", () => {
    const first = attempt({ number: 1, is_counted: false });
    const second = attempt({ number: 2, is_counted: true });
    expect(countedAttempt({ attempts: [first, second] })).toBe(second);
    expect(countedAttempt({ attempts: [first] })).toBe(first);
    expect(countedAttempt({ attempts: [] })).toBeUndefined();
  });

  it("attemptSpanMs: 끝 시각 · 녹음 길이 · 마지막 말 가운데 가장 긴 것", () => {
    expect(attemptSpanMs(attempt({ duration_sec: 30, timeline: timeline({ end_ms: 30040 }) }))).toBe(30040);
    expect(attemptSpanMs(attempt({ duration_sec: 12, timeline: timeline() }))).toBe(12000);
    expect(attemptSpanMs(attempt({ timeline: timeline({ speech_segments: [[1000, 4000]] }) }))).toBe(4000);
  });

  it("flowScaleMs: 그 질문에서 가장 긴 녹음. 녹음이 없어도 0이 되지 않는다", () => {
    const item = { turns: [turn("t1", [attempt({ duration_sec: 30 })]), turn("t2", [attempt({ duration_sec: 12 })])] };
    expect(flowScaleMs(item)).toBe(30000);
    expect(flowScaleMs({ turns: [turn("t1")] })).toBe(1);
  });

  it("spokenMs: 말한 구간의 합", () => {
    expect(spokenMs({ speech_segments: [[1000, 3000], [5000, 5500]] })).toBe(2500);
    expect(spokenMs({ speech_segments: [] })).toBe(0);
  });
});

describe("awaySpans", () => {
  it("벗어난 순간부터 돌아온 순간까지를 구간으로", () => {
    const t = { visibility_events: [{ type: "hidden", at_ms: 900 }, { type: "visible", at_ms: 2600 }] };
    expect(awaySpans(t, 12000)).toEqual([[900, 2600]]);
  });

  it("돌아온 기록이 없으면 답이 끝날 때까지", () => {
    expect(awaySpans({ visibility_events: [{ type: "hidden", at_ms: 4000 }] }, 12000)).toEqual([[4000, 12000]]);
  });

  it("벗어난 기록 없이 돌아온 기록만 있으면 구간이 없다", () => {
    expect(awaySpans({ visibility_events: [{ type: "visible", at_ms: 100 }] }, 12000)).toEqual([]);
  });
});

describe("percent", () => {
  it("0~1을 0~100 정수로, 범위 밖은 잘라 낸다", () => {
    expect(percent(0.67)).toBe(67);
    expect(percent(1.4)).toBe(100);
    expect(percent(-0.2)).toBe(0);
  });
});
