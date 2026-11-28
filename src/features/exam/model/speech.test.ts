import { describe, expect, it } from "vitest";
import { SPEECH_END_SLACK_MS, SPEECH_UNKNOWN_LENGTH_MS, afterClip, canReplay, speechEndGuardMs, speechNotice, speechQueue } from "./speech";

const main = { kind: "main" as const, speech_url: "/api/sessions/s1/questions/q1/turns/q1-t1/speech?v=aa", speech_duration_ms: 6264 };
const followUp = { kind: "follow_up" as const, speech_url: "/api/sessions/s1/questions/q1/turns/q1-t2/speech?v=bb", speech_duration_ms: null };
const lead = { speech_url: "/api/speech/lines/follow_up_lead?v=cc", speech_duration_ms: 1320 };

describe("speechQueue: 이 턴에서 무엇을 읽어 줄지", () => {
  it("본 질문은 받은 주소 그대로 그 소리 하나를 읽는다", () => {
    expect(speechQueue({ turn: main, rerecord: false, lead })).toEqual([{ url: main.speech_url, durationMs: 6264 }]);
  });

  it("꼬리질문은 고정 문장을 먼저, 그다음 질문을 읽는다", () => {
    expect(speechQueue({ turn: followUp, rerecord: false, lead })).toEqual([
      { url: lead.speech_url, durationMs: 1320 },
      { url: followUp.speech_url, durationMs: null },
    ]);
  });

  it("고정 문장의 소리가 없으면 꼬리질문만 읽는다", () => {
    expect(speechQueue({ turn: followUp, rerecord: false, lead: null })).toHaveLength(1);
    expect(speechQueue({ turn: followUp, rerecord: false, lead: { speech_url: null, speech_duration_ms: null } })).toHaveLength(1);
  });

  it("주소가 없으면(읽어 주기 꺼짐·예전 서버) 읽지 않는다", () => {
    expect(speechQueue({ turn: { kind: "main", speech_url: null }, rerecord: false, lead })).toEqual([]);
    expect(speechQueue({ turn: { kind: "follow_up" }, rerecord: false, lead })).toEqual([]);
  });

  it("다시 녹음은 이미 들은 질문이라 읽지 않는다", () => {
    expect(speechQueue({ turn: main, rerecord: true, lead })).toEqual([]);
  });
});

describe("speechEndGuardMs: 끝났다는 신호를 기다리는 상한", () => {
  it("소리 파일이 말해 주는 길이가 기준이다", () => {
    expect(speechEndGuardMs(8.16, 6000)).toBe(8160 + SPEECH_END_SLACK_MS);
  });

  it("파일 길이를 모르면 서버가 알려 준 길이를 쓴다", () => {
    expect(speechEndGuardMs(Number.NaN, 6264)).toBe(6264 + SPEECH_END_SLACK_MS);
    expect(speechEndGuardMs(Number.POSITIVE_INFINITY, 6264)).toBe(6264 + SPEECH_END_SLACK_MS);
  });

  it("둘 다 모르면(아직 만들지 않은 소리) 한 문장 상한으로 본다", () => {
    expect(speechEndGuardMs(Number.NaN, null)).toBe(SPEECH_UNKNOWN_LENGTH_MS + SPEECH_END_SLACK_MS);
    expect(speechEndGuardMs(0, undefined)).toBe(SPEECH_UNKNOWN_LENGTH_MS + SPEECH_END_SLACK_MS);
  });
});

describe("afterClip: 한 토막이 끝난 뒤", () => {
  it("끝까지 읽었으면 다음 토막으로 간다", () => {
    expect(afterClip("ended", false)).toBe("next");
    expect(afterClip("overrun", false)).toBe("next");
  });

  it("그 소리만 못 받았으면 남은 질문은 읽어 본다", () => {
    expect(afterClip("failed", false)).toBe("next");
  });

  it("막혔거나 시작이 늦거나 멈추게 했으면 더 기다리지 않고 녹음한다", () => {
    expect(afterClip("blocked", false)).toBe("record");
    expect(afterClip("no_start", false)).toBe("record");
    expect(afterClip("stopped", false)).toBe("record");
  });

  it("마지막 토막 뒤에는 어떻게 끝났든 녹음한다", () => {
    for (const outcome of ["ended", "overrun", "failed", "blocked", "no_start", "stopped"] as const) expect(afterClip(outcome, true)).toBe("record");
  });
});

describe("speechNotice: 학생에게 알릴 것", () => {
  it("자동 재생이 막혔을 때만 알린다", () => {
    expect(speechNotice("blocked")).toBe("소리가 꺼져 있어 글로 진행해요");
    for (const outcome of ["ended", "overrun", "failed", "no_start", "stopped"] as const) expect(speechNotice(outcome)).toBeNull();
  });
});

describe("canReplay: 다시 듣기", () => {
  const clips = [{ url: "/x", durationMs: null }];
  it("녹음이 시작된 뒤 한 번만 된다", () => {
    expect(canReplay({ clips, soundOn: true, recording: true, used: false })).toBe(true);
    expect(canReplay({ clips, soundOn: true, recording: false, used: false })).toBe(false);
    expect(canReplay({ clips, soundOn: true, recording: true, used: true })).toBe(false);
  });

  it("읽을 소리가 없거나 소리를 껐으면 없다", () => {
    expect(canReplay({ clips: [], soundOn: true, recording: true, used: false })).toBe(false);
    expect(canReplay({ clips, soundOn: false, recording: true, used: false })).toBe(false);
  });
});
