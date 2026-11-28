import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { Interjection } from "@/domain/types";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import type { QuestionSpeaker, SpeechOutcome, SpeechPlayOptions } from "@/services/speech/questionSpeech";
import { setSoundEnabled } from "@/shared/lib/sound";
import type { SpeechClip } from "../model/speech";
import type { ExamMedia } from "./useExamMedia";
import { useTurnCapture, withoutReplay, type CapturedAnswer } from "./useTurnCapture";

/** 가짜 읽어 주기: 테스트가 재생 하나하나를 원하는 이유로 끝낸다. */
function fakeSpeaker() {
  const plays: Array<{ url: string; opts: SpeechPlayOptions; finish: (o: SpeechOutcome) => void; outcome: SpeechOutcome | null }> = [];
  const speaker: QuestionSpeaker = {
    unlock: vi.fn(),
    preload: vi.fn(),
    play(url, opts) {
      let resolve: (o: SpeechOutcome) => void = () => undefined;
      const done = new Promise<SpeechOutcome>((r) => (resolve = r));
      const entry = {
        url,
        opts,
        outcome: null as SpeechOutcome | null,
        finish(o: SpeechOutcome) {
          if (entry.outcome) return;
          entry.outcome = o;
          resolve(o);
        },
      };
      plays.push(entry);
      return { done, stop: () => entry.finish("stopped"), level: () => 0.5 };
    },
  };
  return { speaker, plays };
}

function fakeMedia() {
  const recorder = {
    start: vi.fn(),
    stop: vi.fn(async () => ({ blob: new Blob(), durationSec: 2 })),
    abort: vi.fn(),
  };
  const tracker = { begin: vi.fn(), end: vi.fn(() => [[500, 1700]] as Array<[number, number]>), level: () => 0, dispose: vi.fn() };
  const media = { mic: { status: "ready" }, requestMic: vi.fn(), recorder, tracker, level: () => 0 } as unknown as ExamMedia;
  return { media, recorder, tracker };
}

const MAIN: SpeechClip = { url: "/api/sessions/s1/questions/q1/turns/q1-t1/speech?v=aa", durationMs: 6000 };
const LEAD: SpeechClip = { url: "/api/speech/lines/follow_up_lead?v=cc", durationMs: 1320 };

/** 가짜 받아쓰기: 켜고 끈 횟수를 세고, 테스트가 "들린 글"을 직접 넣는다(꺼져 있을 때 늦게 온 글도 넣어 볼 수 있다). */
function fakeTranscriber() {
  let onText: ((text: string) => void) | null = null;
  const start = vi.fn((cb: (text: string) => void) => {
    onText = cb;
  });
  const stop = vi.fn();
  return { transcriber: { supported: true, start, stop }, start, stop, say: (text: string) => act(() => onText?.(text)) };
}

function setup(speech: SpeechClip[] | undefined, timeLimitSec = 90, interjections?: Interjection[]) {
  const { speaker, plays } = fakeSpeaker();
  const { media, recorder, tracker } = fakeMedia();
  const ear = fakeTranscriber();
  const onFinished = vi.fn<(a: CapturedAnswer) => void>();
  const services = {
    createTranscriber: () => ear.transcriber,
    questionSpeaker: speaker,
  } as unknown as Services;
  const wrapper = ({ children }: { children: ReactNode }) => <ServicesProvider services={services}>{children}</ServicesProvider>;
  const hook = renderHook(() => useTurnCapture({ media, timeLimitSec, onFinished, turnKey: "q1-t1-f", speech, interjections }), { wrapper });
  return { ...hook, plays, speaker, recorder, tracker, onFinished, ear };
}

/** 다시 듣기 소리가 실제로 나기 시작했다고 알린다(`playing`). */
const sound = (play: { opts: SpeechPlayOptions }) => act(() => play.opts.onStart?.());

/** 탭을 가리거나 다시 보이게 한다. */
function setVisibility(state: "hidden" | "visible") {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
}
/** 답을 끝내고 서버로 갈 관찰값을 꺼낸다. */
async function finishAndRead(t: ReturnType<typeof setup>) {
  await act(async () => {
    t.result.current.stop();
    await vi.advanceTimersByTimeAsync(1000);
  });
  return t.onFinished.mock.calls[0]![0];
}

/** 가짜 시계를 돌리고 그 사이의 약속·다시 그리기를 끝낸다. */
const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
/** 재생 하나를 끝내고 뒤따르는 일을 모두 처리한다. */
const end = (play: { finish: (o: SpeechOutcome) => void }, outcome: SpeechOutcome) =>
  act(async () => {
    play.finish(outcome);
    await vi.advanceTimersByTimeAsync(0);
  });

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
});

describe("질문 읽어 주기: 읽기가 끝난 순간 녹음과 타이머가 시작된다", () => {
  it("읽는 동안에는 녹음도 측정도 시작하지 않고 남은 시간은 그대로 멈춰 있다", async () => {
    const t = setup([MAIN]);
    expect(t.result.current.speaking).toBe(true);
    expect(t.plays.map((p) => p.url)).toEqual([MAIN.url]);

    await advance(8000);
    expect(t.recorder.start).not.toHaveBeenCalled();
    expect(t.tracker.begin).not.toHaveBeenCalled();
    expect(t.result.current.speaking).toBe(true);
    expect(t.result.current.secondsLeft).toBe(90);
  });

  it("끝까지 읽으면 그 순간 녹음을 시작하고, 읽은 시간은 답하는 시간에서 빠지지 않는다", async () => {
    const t = setup([MAIN]);
    await advance(8000);
    await end(t.plays[0]!, "ended");

    expect(t.result.current.speaking).toBe(false);
    expect(t.recorder.start).toHaveBeenCalledTimes(1);
    expect(t.tracker.begin).toHaveBeenCalledTimes(1);
    expect(t.result.current.secondsLeft).toBe(90);

    await advance(2000);
    expect(t.result.current.secondsLeft).toBeCloseTo(88, 0);
  });

  it("서버로 가는 시각은 읽기가 끝난 순간이 기준이다(말 시작까지의 시간에 읽는 시간이 들어가지 않는다)", async () => {
    const t = setup([MAIN]);
    const shownAt = Date.now();
    await advance(8000);
    await end(t.plays[0]!, "ended");
    const recordAt = Date.now();
    expect(recordAt - shownAt).toBeGreaterThanOrEqual(8000);

    await advance(2000);
    await act(async () => {
      t.result.current.stop();
      await vi.advanceTimersByTimeAsync(1000);
    });
    const { telemetry } = t.onFinished.mock.calls[0]![0];
    expect(telemetry.shown_at_ms).toBe(recordAt);
    expect(telemetry.record_started_ms).toBe(recordAt);
    // 말한 구간(녹음 시작 뒤 0.5초~1.7초)도 같은 기준점에서 잰다.
    expect(telemetry.speech_onset_ms).toBe(recordAt + 500);
  });

  it("제한 시간은 녹음이 시작된 뒤부터 센다", async () => {
    const t = setup([MAIN], 12);
    await advance(20_000); // 읽는 데 오래 걸려도 끝내지 않는다
    expect(t.recorder.stop).not.toHaveBeenCalled();
    await end(t.plays[0]!, "ended");
    await advance(11_000);
    expect(t.recorder.stop).not.toHaveBeenCalled();
    await advance(2000);
    expect(t.recorder.stop).toHaveBeenCalledTimes(1);
  });

  it("꼬리질문은 고정 문장을 읽는 동안 질문 소리를 미리 받고, 이어서 질문을 읽은 뒤 녹음한다", async () => {
    const t = setup([LEAD, MAIN]);
    expect(t.plays.map((p) => p.url)).toEqual([LEAD.url]);
    expect(t.speaker.preload).toHaveBeenCalledWith(MAIN.url);

    await end(t.plays[0]!, "ended");
    expect(t.plays.map((p) => p.url)).toEqual([LEAD.url, MAIN.url]);
    expect(t.recorder.start).not.toHaveBeenCalled();

    await end(t.plays[1]!, "ended");
    expect(t.recorder.start).toHaveBeenCalledTimes(1);
  });

  it("고정 문장의 소리만 못 받았으면 질문은 읽는다", async () => {
    const t = setup([LEAD, MAIN]);
    await end(t.plays[0]!, "failed");
    expect(t.plays).toHaveLength(2);
    expect(t.recorder.start).not.toHaveBeenCalled();
  });

  it("끝났다는 신호를 기다리는 상한은 소리 길이로 정한다", () => {
    const t = setup([MAIN]);
    const { opts } = t.plays[0]!;
    expect(opts.startTimeoutMs).toBe(6000);
    expect(opts.endGuardMs(8.16)).toBe(11_160);
    expect(opts.endGuardMs(Number.NaN)).toBe(9000);
  });
});

describe("질문 읽어 주기: 읽지 못하면 곧바로 녹음한다", () => {
  it.each(["failed", "no_start", "overrun"] as const)("%s → 오류를 보이지 않고 녹음을 시작한다", async (outcome) => {
    const t = setup([MAIN]);
    await end(t.plays[0]!, outcome);
    expect(t.recorder.start).toHaveBeenCalledTimes(1);
    expect(t.result.current.speaking).toBe(false);
    expect(t.result.current.speechNotice).toBeNull();
  });

  it("자동 재생이 막히면 남은 소리를 틀지 않고 녹음을 시작하며, 글로 진행한다고 알린다", async () => {
    const t = setup([LEAD, MAIN]);
    await end(t.plays[0]!, "blocked");
    expect(t.plays).toHaveLength(1);
    expect(t.recorder.start).toHaveBeenCalledTimes(1);
    expect(t.result.current.speechNotice).toBe("소리가 꺼져 있어 글로 진행해요");
  });

  it("건너뛰면 읽던 소리를 멈추고 바로 녹음한다", async () => {
    const t = setup([LEAD, MAIN]);
    await act(async () => {
      t.result.current.skipSpeech();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(t.plays[0]!.outcome).toBe("stopped");
    expect(t.plays).toHaveLength(1);
    expect(t.recorder.start).toHaveBeenCalledTimes(1);
  });

  it("소리를 꺼 두었으면 읽지 않고 질문이 뜬 순간 녹음한다", () => {
    setSoundEnabled(false);
    const t = setup([MAIN]);
    expect(t.plays).toHaveLength(0);
    expect(t.result.current.speaking).toBe(false);
    expect(t.recorder.start).toHaveBeenCalledTimes(1);
  });

  it("읽는 중에 소리를 끄면 멈추고 바로 녹음한다", async () => {
    const t = setup([MAIN]);
    await act(async () => {
      setSoundEnabled(false);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(t.plays[0]!.outcome).toBe("stopped");
    expect(t.recorder.start).toHaveBeenCalledTimes(1);
  });

  it("읽을 소리가 없으면(주소 null) 지금까지처럼 뜨는 순간 녹음한다", () => {
    const t = setup(undefined);
    expect(t.plays).toHaveLength(0);
    expect(t.result.current.speaking).toBe(false);
    expect(t.recorder.start).toHaveBeenCalledTimes(1);
  });

  it("읽는 중에 화면이 사라지면 소리를 멈추고 녹음은 시작하지 않는다", async () => {
    const t = setup([MAIN]);
    t.unmount();
    await advance(100);
    expect(t.plays[0]!.outcome).toBe("stopped");
    expect(t.recorder.start).not.toHaveBeenCalled();
    expect(t.onFinished).not.toHaveBeenCalled();
  });
});

describe("다시 듣기: 한 턴에 한 번, 녹음과 타이머는 계속 간다", () => {
  it("읽는 중에는 없고, 녹음이 시작되면 한 번 쓸 수 있다", async () => {
    const t = setup([LEAD, MAIN]);
    expect(t.result.current.canReplay).toBe(false);
    await end(t.plays[0]!, "ended");
    await end(t.plays[1]!, "ended");
    expect(t.result.current.canReplay).toBe(true);

    await advance(3000);
    act(() => t.result.current.replay());
    // 앞의 "이어서 물을게요."는 빼고 질문만 다시 읽는다.
    expect(t.plays.map((p) => p.url)).toEqual([LEAD.url, MAIN.url, MAIN.url]);
    sound(t.plays[2]!);
    expect(t.result.current.canReplay).toBe(false);
    expect(t.result.current.replayUsed).toBe(true);

    // 녹음은 새로 시작하지 않고, 시간도 멈추지 않는다.
    await advance(2000);
    expect(t.recorder.start).toHaveBeenCalledTimes(1);
    expect(t.result.current.secondsLeft).toBeCloseTo(85, 0);

    act(() => t.result.current.replay());
    expect(t.plays).toHaveLength(3);
  });

  it("다시 듣는 중에 답을 끝내면 소리를 멈춘다", async () => {
    const t = setup([MAIN]);
    await end(t.plays[0]!, "ended");
    act(() => t.result.current.replay());
    await act(async () => {
      t.result.current.stop();
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(t.plays[1]!.outcome).toBe("stopped");
    expect(t.onFinished).toHaveBeenCalledTimes(1);
  });
});

describe("화면 이탈: 질문 글이 보이는 순간(턴 진입)부터 기록한다", () => {
  it("읽어 주는 동안 화면을 벗어나면 바로 알리고, 그 기록은 녹음 시작 시각에 맞춰 남는다(음수가 되지 않는다)", async () => {
    const t = setup([MAIN]);
    await advance(3000);
    setVisibility("hidden");
    expect(t.result.current.speaking).toBe(true);
    expect(t.result.current.leftApp).toBe(true);
    await advance(2000);
    setVisibility("visible");
    await advance(3000);
    await end(t.plays[0]!, "ended");
    const recordAt = Date.now();

    await advance(2000);
    setVisibility("hidden"); // 녹음 중의 이탈은 지금까지처럼 그 시각 그대로
    const { telemetry } = await finishAndRead(t);
    expect(telemetry.shown_at_ms).toBe(recordAt);
    expect(telemetry.visibility_events).toEqual([
      { type: "hidden", at_ms: recordAt },
      { type: "visible", at_ms: recordAt },
      { type: "hidden", at_ms: recordAt + 2000 },
    ]);
    expect(telemetry.visibility_events.every((v) => v.at_ms >= telemetry.shown_at_ms)).toBe(true);
  });

  it("읽는 동안 벗어나 녹음이 시작된 뒤에 돌아오면, 녹음 시작부터 돌아온 시각까지 벗어나 있던 것으로 남는다", async () => {
    const t = setup([MAIN]);
    await advance(4000);
    setVisibility("hidden");
    await end(t.plays[0]!, "ended");
    const recordAt = Date.now();
    await advance(1500);
    setVisibility("visible");
    const { telemetry } = await finishAndRead(t);
    expect(telemetry.visibility_events).toEqual([
      { type: "hidden", at_ms: recordAt },
      { type: "visible", at_ms: recordAt + 1500 },
    ]);
  });

  it("읽을 소리가 없는 턴은 지금까지처럼 질문이 뜬 순간부터 기록한다", async () => {
    const t = setup(undefined);
    const recordAt = Date.now();
    await advance(1200);
    setVisibility("hidden");
    expect(t.result.current.leftApp).toBe(true);
    const { telemetry } = await finishAndRead(t);
    expect(telemetry.visibility_events).toEqual([{ type: "hidden", at_ms: recordAt + 1200 }]);
  });

  it("읽는 중에 화면이 사라지면 더는 기록하지 않는다", async () => {
    const remove = vi.spyOn(document, "removeEventListener");
    const t = setup([MAIN]);
    t.unmount();
    expect(remove.mock.calls.filter(([type]) => type === "visibilitychange")).toHaveLength(1);
    remove.mockRestore();
  });
});

describe("다시 듣기: 소리가 실제로 났을 때만 기회를 쓴다", () => {
  it.each(["failed", "no_start", "blocked"] as const)("%s → 기회가 그대로 남고, 다시 눌러 소리가 나면 그때 쓴다", async (outcome) => {
    const t = setup([MAIN]);
    await end(t.plays[0]!, "ended");
    act(() => t.result.current.replay());
    expect(t.plays).toHaveLength(2);
    // 아직 소리가 나지 않았다: 쓴 것으로 치지 않는다.
    expect(t.result.current.replayUsed).toBe(false);
    expect(t.result.current.canReplay).toBe(true);

    await end(t.plays[1]!, outcome);
    expect(t.result.current.replayUsed).toBe(false);
    expect(t.result.current.canReplay).toBe(true);

    act(() => t.result.current.replay());
    expect(t.plays).toHaveLength(3);
    sound(t.plays[2]!);
    expect(t.result.current.replayUsed).toBe(true);
    expect(t.result.current.canReplay).toBe(false);
    await end(t.plays[2]!, "ended");
    act(() => t.result.current.replay());
    expect(t.plays).toHaveLength(3);
  });

  it("소리가 나오기를 기다리는 동안 또 눌러도 한 번만 튼다", async () => {
    const t = setup([MAIN]);
    await end(t.plays[0]!, "ended");
    act(() => t.result.current.replay());
    act(() => t.result.current.replay());
    expect(t.plays).toHaveLength(2);
    expect(t.plays[1]!.outcome).toBeNull();
  });

  it("못 튼 다시 듣기는 받아쓰기를 멈추지 않고 녹음도 그대로 간다", async () => {
    const t = setup([MAIN]);
    await end(t.plays[0]!, "ended");
    act(() => t.result.current.replay());
    await end(t.plays[1]!, "failed");
    expect(t.ear.stop).not.toHaveBeenCalled();
    expect(t.ear.start).toHaveBeenCalledTimes(1);
    expect(t.recorder.start).toHaveBeenCalledTimes(1);
    expect(t.recorder.abort).not.toHaveBeenCalled();
  });
});

describe("다시 듣기 소리가 나는 동안: 질문 문장을 학생의 말로 세지 않는다", () => {
  const CUT_IN: Interjection[] = [{ id: "i1", trigger_terms: ["객담"], prompt: "객담이 무엇인지 한 문장으로 말해 주세요." }];

  it("끼어들기 판단과 받아쓰기 누적을 멈췄다가, 소리가 끝나면 앞의 말에 이어 붙인다", async () => {
    const t = setup([MAIN], 90, CUT_IN);
    await end(t.plays[0]!, "ended");
    await advance(6000); // 끼어들기를 띄울 수 있는 시점(5초)을 넘긴다
    t.ear.say("호흡음이 거칠어서요");
    expect(t.result.current.heard).toBe("호흡음이 거칠어서요");

    act(() => t.result.current.replay());
    expect(t.ear.stop).not.toHaveBeenCalled(); // 소리가 나기 전에는 멈추지 않는다
    sound(t.plays[1]!);
    expect(t.ear.stop).toHaveBeenCalledTimes(1);

    // 스피커에서 나온 질문 문장이 늦게 글로 들어와도 쌓지 않고, 끼어들지도 않는다.
    t.ear.say("표시한 표에서 객담 양상이 어떻게 달라졌나요");
    expect(t.result.current.heard).toBe("호흡음이 거칠어서요");
    expect(t.result.current.interjection).toBeNull();

    await advance(4000);
    await end(t.plays[1]!, "ended");
    expect(t.ear.start).toHaveBeenCalledTimes(2); // 받아쓰기를 다시 켠다

    // 다시 켠 받아쓰기는 빈 글에서 시작한다: 앞의 말 뒤에 이어 붙는다.
    t.ear.say("그래서 흡인을 했습니다");
    expect(t.result.current.heard).toBe("호흡음이 거칠어서요 그래서 흡인을 했습니다");
    expect(t.result.current.interjection).toBeNull();

    // 학생이 직접 그 용어를 말하면 지금까지처럼 끼어든다.
    t.ear.say("그래서 흡인을 했습니다 객담이 많아서요");
    expect(t.result.current.interjection?.id).toBe("i1");

    const { deviceTranscript, telemetry } = await finishAndRead(t);
    expect(deviceTranscript).toBe("호흡음이 거칠어서요 그래서 흡인을 했습니다 객담이 많아서요");
    expect(telemetry.interjections_shown).toHaveLength(1);
  });

  it("소리가 난 구간은 말한 구간에서 빠지고, 첫 발화 시각도 그 뒤의 말로 잡힌다", async () => {
    const t = setup([MAIN]);
    await end(t.plays[0]!, "ended");
    const recordAt = Date.now();
    await advance(3000);
    act(() => t.result.current.replay());
    sound(t.plays[1]!); // 녹음 시작 뒤 3초에 소리가 나기 시작
    await advance(4000);
    await end(t.plays[1]!, "ended"); // 7초에 끝
    await advance(3000);

    // 마이크가 잡은 것: 다시 듣기 소리(3.2~6.9초)와 그 뒤 학생의 말(7.0~9.0초, 앞머리는 소리의 꼬리와 겹친다).
    t.tracker.end.mockReturnValue([
      [3200, 6900],
      [7000, 9000],
    ]);
    const { telemetry } = await finishAndRead(t);
    expect(telemetry.speech_segments).toEqual([[recordAt + 7300, recordAt + 9000]]);
    expect(telemetry.speech_onset_ms).toBe(recordAt + 7300);
  });

  it("다시 듣는 중에 답을 끝내면 그때까지를 소리 구간으로 닫는다(그 사이 잡힌 소리는 말로 세지 않는다)", async () => {
    const t = setup([MAIN]);
    await end(t.plays[0]!, "ended");
    await advance(3000);
    act(() => t.result.current.replay());
    sound(t.plays[1]!);
    await advance(2000);
    t.tracker.end.mockReturnValue([[3100, 5000]]);
    const { telemetry } = await finishAndRead(t);
    expect(t.plays[1]!.outcome).toBe("stopped");
    expect(telemetry.speech_segments).toEqual([]);
    expect(telemetry.speech_onset_ms).toBeNull();
    // 끝낸 뒤에는 받아쓰기를 다시 켜지 않는다.
    expect(t.ear.start).toHaveBeenCalledTimes(1);
  });

  it("다시 듣기를 쓰지 않은 턴의 말한 구간은 그대로다", async () => {
    const t = setup([MAIN]);
    await end(t.plays[0]!, "ended");
    const recordAt = Date.now();
    await advance(2000);
    const { telemetry } = await finishAndRead(t);
    expect(telemetry.speech_segments).toEqual([[recordAt + 500, recordAt + 1700]]);
  });
});

describe("withoutReplay: 말한 구간에서 다시 듣기 소리 구간 빼기", () => {
  it("소리 구간이 없으면 받은 그대로 돌려준다", () => {
    const segments: Array<[number, number]> = [[500, 1700]];
    expect(withoutReplay(segments, [])).toBe(segments);
  });
  it("소리 구간(끝 + 0.3초 꼬리) 안에 든 구간은 통째로 뺀다", () => {
    expect(withoutReplay([[3200, 6900], [7100, 7250]], [[3000, 7000]])).toEqual([]);
  });
  it("걸친 구간은 앞뒤 조각으로 나누고, 겹치지 않는 구간은 손대지 않는다", () => {
    expect(
      withoutReplay(
        [
          [500, 1700],
          [2000, 9000],
          [9500, 9600],
        ],
        [[3000, 7000]],
      ),
    ).toEqual([
      [500, 1700],
      [2000, 3000],
      [7300, 9000],
      [9500, 9600],
    ]);
  });
  it("잘려서 남은 0.18초 미만 조각은 버린다", () => {
    expect(withoutReplay([[2900, 7400]], [[3000, 7000]])).toEqual([]);
    expect(withoutReplay([[2800, 7500]], [[3000, 7000]])).toEqual([
      [2800, 3000],
      [7300, 7500],
    ]);
  });
});
