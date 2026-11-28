import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ExplainApi } from "@/services/api/ExplainApi";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import type { QuestionSpeaker, SpeechOutcome } from "@/services/speech/questionSpeech";
import { question, turn } from "@/test/fixtures";
import type { ExamMedia } from "../hooks/useExamMedia";
import { NO_VOICE_HINT } from "../model/practice";
import { PracticeScreen } from "./StepScreens";
import { TurnScreen } from "./TurnScreen";

/** 가짜 읽어 주기: 테스트가 재생을 원하는 이유로 끝낸다. */
function fakeSpeaker() {
  const plays: Array<{ url: string; finish: (o: SpeechOutcome) => void; sound: () => void }> = [];
  const speaker: QuestionSpeaker = {
    unlock: vi.fn(),
    preload: vi.fn(),
    play(url, opts) {
      let resolve: (o: SpeechOutcome) => void = () => undefined;
      const done = new Promise<SpeechOutcome>((r) => (resolve = r));
      plays.push({ url, finish: resolve, sound: () => opts.onStart?.() });
      return { done, stop: () => resolve("stopped"), level: () => 0.4 };
    },
  };
  return { speaker, plays };
}

function fakeMedia() {
  const recorder = { start: vi.fn(), stop: vi.fn(async () => ({ blob: new Blob(), durationSec: 1 })), abort: vi.fn() };
  const tracker = { begin: vi.fn(), end: vi.fn(() => [] as Array<[number, number]>), level: () => 0, dispose: vi.fn() };
  const level = vi.fn(() => 0);
  const media = { mic: { status: "ready" }, requestMic: vi.fn(), recorder, tracker, level } as unknown as ExamMedia;
  return { media, recorder, level };
}

function services(speaker: QuestionSpeaker): Services {
  return {
    api: { assetUrl: (p: string) => p } as unknown as ExplainApi,
    createTranscriber: () => ({ supported: false, start: vi.fn(), stop: vi.fn() }),
    questionSpeaker: speaker,
  } as unknown as Services;
}

const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const end = (play: { finish: (o: SpeechOutcome) => void }, outcome: SpeechOutcome = "ended") =>
  act(async () => {
    play.finish(outcome);
    await vi.advanceTimersByTimeAsync(0);
  });

const SPEECH = "/api/sessions/s1/questions/q1/turns/q1-t1/speech?v=aa";
const LEAD = { id: "follow_up_lead", text: "이어서 물을게요.", speech_url: "/api/speech/lines/follow_up_lead?v=cc", speech_duration_ms: 1320 };

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  // jsdom에는 캔버스도 scrollIntoView도 없다. 이 테스트가 보는 것이 아니다.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
});

/** 탭을 가리거나 다시 보이게 한다. */
function setVisibility(state: "hidden" | "visible") {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
}
const LEFT_APP = "답하는 중에 화면을 벗어났어요. 이 기록은 교수님께 함께 전달돼요.";

describe("본 질문: 읽어 주는 동안과 녹음이 시작된 뒤의 화면", () => {
  function renderTurn(over: { speech_url?: string | null; rerecord?: boolean } = {}) {
    const { speaker, plays } = fakeSpeaker();
    const { media, recorder, level } = fakeMedia();
    const main = turn("q1-t1", { speech_url: "speech_url" in over ? over.speech_url : SPEECH, speech_duration_ms: null });
    const q = question("q1", 1, { prompt: "표시한 표에서 가장 중요한 변화는 무엇인가요?", turns: [main] });
    const onRecording = vi.fn();
    render(
      <ServicesProvider services={services(speaker)}>
        <TurnScreen sessionId="s1" question={q} turn={main} rerecord={over.rerecord ?? false} staged media={media} recording onCaptured={vi.fn()} onRecording={onRecording} lead={LEAD} />
      </ServicesProvider>,
    );
    return { plays, recorder, onRecording, level };
  }

  it("질문 글은 바로 보이고, 읽는 동안에는 녹음 막대 대신 읽는 중 안내와 멈춘 시간이 보인다", async () => {
    const t = renderTurn();
    expect(screen.getByText("표시한 표에서 가장 중요한 변화는 무엇인가요?")).toBeInTheDocument();
    expect(screen.getByText("질문을 읽어 드릴게요")).toBeInTheDocument();
    expect(screen.getByText("쫑이가 질문을 읽고 있어요")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "다 말했어요" })).not.toBeInTheDocument();
    expect(t.onRecording).toHaveBeenLastCalledWith(false);

    await advance(7000);
    expect(screen.getByText("1:30")).toBeInTheDocument();
    expect(t.recorder.start).not.toHaveBeenCalled();
  });

  it("다 읽으면 녹음 막대로 바뀌고 남은 시간은 처음 그대로다", async () => {
    const t = renderTurn();
    await advance(7000);
    await end(t.plays[0]!);
    expect(screen.getByRole("button", { name: "다 말했어요" })).toBeInTheDocument();
    expect(screen.getByText("듣고 있어요. 말씀해 주세요")).toBeInTheDocument();
    expect(screen.getByText("1:30")).toBeInTheDocument();
    expect(screen.queryByText("쫑이가 질문을 읽고 있어요")).not.toBeInTheDocument();
    expect(t.recorder.start).toHaveBeenCalledTimes(1);
    expect(t.onRecording).toHaveBeenLastCalledWith(true);
  });

  it("건너뛰고 바로 답하기를 누르면 곧바로 녹음한다", async () => {
    const t = renderTurn();
    fireEvent.click(screen.getByRole("button", { name: "건너뛰고 바로 답하기" }));
    await advance(0);
    expect(screen.getByRole("button", { name: "다 말했어요" })).toBeInTheDocument();
    expect(t.recorder.start).toHaveBeenCalledTimes(1);
  });

  it("목소리가 안 잡힌다는 안내는 녹음이 시작된 뒤 6초부터 센다(읽는 시간은 세지 않는다)", async () => {
    const t = renderTurn();
    await advance(9000); // 읽는 데 9초
    expect(screen.queryByText(NO_VOICE_HINT)).not.toBeInTheDocument();
    await end(t.plays[0]!);
    await advance(5000);
    expect(screen.queryByText(NO_VOICE_HINT)).not.toBeInTheDocument();
    await advance(1200);
    expect(screen.getByText(NO_VOICE_HINT)).toBeInTheDocument();
  });

  it("다시 듣기는 녹음이 시작된 뒤 한 번만 되고, 시간은 계속 간다고 알려 준다", async () => {
    const t = renderTurn();
    expect(screen.queryByRole("button", { name: "다시 듣기" })).not.toBeInTheDocument();
    await end(t.plays[0]!);
    expect(screen.getByText("다시 들어도 시간은 계속 가요")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "다시 듣기" }));
    expect(t.plays).toHaveLength(2);
    act(() => t.plays[1]!.sound()); // 소리가 실제로 나기 시작했다
    expect(screen.queryByRole("button", { name: "다시 듣기" })).not.toBeInTheDocument();
    expect(screen.getByText("질문을 한 번 다시 들었어요")).toBeInTheDocument();
  });

  it("다시 듣기 소리를 틀지 못하면 버튼이 그대로 남고 들었다고 하지 않는다", async () => {
    const t = renderTurn();
    await end(t.plays[0]!);
    fireEvent.click(screen.getByRole("button", { name: "다시 듣기" }));
    await end(t.plays[1]!, "failed");
    expect(screen.getByRole("button", { name: "다시 듣기" })).toBeInTheDocument();
    expect(screen.getByText("다시 들어도 시간은 계속 가요")).toBeInTheDocument();
    expect(screen.queryByText("질문을 한 번 다시 들었어요")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "다시 듣기" }));
    expect(t.plays).toHaveLength(3);
    act(() => t.plays[2]!.sound());
    expect(screen.queryByRole("button", { name: "다시 듣기" })).not.toBeInTheDocument();
    expect(screen.getByText("질문을 한 번 다시 들었어요")).toBeInTheDocument();
  });

  it("읽어 주는 동안 화면을 벗어나도 이탈 안내가 뜨고, 녹음이 시작된 뒤에도 남아 있다", async () => {
    const t = renderTurn();
    await advance(3000);
    expect(screen.queryByText(LEFT_APP)).not.toBeInTheDocument();
    setVisibility("hidden");
    setVisibility("visible");
    expect(screen.getByText("쫑이가 질문을 읽고 있어요")).toBeInTheDocument();
    expect(screen.getByText(LEFT_APP)).toBeInTheDocument();

    await end(t.plays[0]!);
    expect(screen.getByRole("button", { name: "다 말했어요" })).toBeInTheDocument();
    expect(screen.getByText(LEFT_APP)).toBeInTheDocument();
  });

  it("읽기가 끝나 녹음 막대로 바뀐 첫 그림부터 목소리 안내가 비치지 않는다(읽는 동안에는 소리 크기를 재지 않는다)", async () => {
    const hints: boolean[] = [];
    const watch = new MutationObserver(() => hints.push(screen.queryByText(NO_VOICE_HINT) !== null));
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    const t = renderTurn();
    await advance(9000); // 읽는 데 9초: 예전에는 이 동안 6초 타이머가 돌아 안내가 켜진 채 녹음 막대로 넘어갔다
    expect(t.level).not.toHaveBeenCalled();
    await end(t.plays[0]!);
    await advance(0);
    watch.disconnect();
    expect(screen.getByRole("button", { name: "다 말했어요" })).toBeInTheDocument();
    expect(hints).not.toContain(true);
  });

  it("자동 재생이 막히면 글로 진행한다고 알리고 바로 녹음한다", async () => {
    const t = renderTurn();
    await end(t.plays[0]!, "blocked");
    expect(screen.getByText("소리가 꺼져 있어 글로 진행해요")).toBeInTheDocument();
    expect(t.recorder.start).toHaveBeenCalledTimes(1);
  });

  it("소리 주소가 없으면 예전처럼 뜨는 순간 녹음하고 다시 듣기도 없다", () => {
    const t = renderTurn({ speech_url: null });
    expect(t.plays).toHaveLength(0);
    expect(screen.getByRole("button", { name: "다 말했어요" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "다시 듣기" })).not.toBeInTheDocument();
    expect(t.recorder.start).toHaveBeenCalledTimes(1);
  });

  it("다시 녹음은 이미 들은 질문이라 읽지 않고 바로 녹음한다", () => {
    const t = renderTurn({ rerecord: true });
    expect(t.plays).toHaveLength(0);
    expect(t.recorder.start).toHaveBeenCalledTimes(1);
  });
});

describe("꼬리질문: 고정 문장을 먼저 읽는다", () => {
  it('화면에도 서버 문장 그대로 "이어서 물을게요."가 보이고, 그 소리 다음에 질문을 읽는다', async () => {
    const { speaker, plays } = fakeSpeaker();
    const { media, recorder } = fakeMedia();
    const main = turn("q1-t1", { status: "answered", transcript: "객담 때문에요." });
    const follow = turn("q1-t2", { kind: "follow_up", prompt: "방금 말한 것을 표에서 짚어 주세요.", time_limit_sec: 60, speech_url: "/api/sessions/s1/questions/q1/turns/q1-t2/speech?v=bb", speech_duration_ms: null });
    const q = question("q1", 1, { turns: [main, follow], current_turn_id: follow.id });
    render(
      <ServicesProvider services={services(speaker)}>
        <TurnScreen sessionId="s1" question={q} turn={follow} rerecord={false} staged media={media} recording onCaptured={vi.fn()} lead={LEAD} />
      </ServicesProvider>,
    );
    expect(screen.getByText("이어서 물을게요.")).toBeInTheDocument();
    expect(screen.getByText("1:00")).toBeInTheDocument();
    expect(plays.map((p) => p.url)).toEqual([LEAD.speech_url]);
    await end(plays[0]!);
    expect(plays.map((p) => p.url)).toEqual([LEAD.speech_url, follow.speech_url]);
    expect(recorder.start).not.toHaveBeenCalled();
    await end(plays[1]!);
    expect(recorder.start).toHaveBeenCalledTimes(1);
  });
});

describe("연습 질문: 서버의 연습 문장을 읽어 준다", () => {
  const LINE = { id: "practice", text: "오늘 아침에 무엇을 먹었는지, 생각나는 대로 말해 주세요.", speech_url: "/api/speech/lines/practice?v=dd", speech_duration_ms: 4296 };

  function renderPractice() {
    const { speaker, plays } = fakeSpeaker();
    const { media, recorder } = fakeMedia();
    render(
      <ServicesProvider services={services(speaker)}>
        <PracticeScreen media={media} onDone={vi.fn()} staged={false} line={LINE} />
      </ServicesProvider>,
    );
    return { plays, recorder };
  }

  it("읽는 동안에는 녹음하지 않고, 목소리가 안 잡힌다는 안내는 녹음이 시작된 뒤 4초부터 센다", async () => {
    const t = renderPractice();
    expect(screen.getByText("연습 질문을 읽어 드릴게요")).toBeInTheDocument();
    expect(t.plays.map((p) => p.url)).toEqual([LINE.speech_url]);
    await advance(5000);
    expect(t.recorder.start).not.toHaveBeenCalled();
    expect(screen.queryByText(NO_VOICE_HINT)).not.toBeInTheDocument();

    await end(t.plays[0]!);
    expect(t.recorder.start).toHaveBeenCalledTimes(1);
    expect(screen.getByText("연습이에요. 편하게 말해 보세요")).toBeInTheDocument();
    await advance(3000);
    expect(screen.queryByText(NO_VOICE_HINT)).not.toBeInTheDocument();
    await advance(1200);
    expect(screen.getByText(NO_VOICE_HINT)).toBeInTheDocument();
  });

  it("연습을 다시 할 때는 이미 들은 질문이라 읽지 않고 바로 녹음한다", async () => {
    const t = renderPractice();
    await end(t.plays[0]!);
    fireEvent.click(screen.getByRole("button", { name: "다 말했어요" }));
    await advance(1000);
    fireEvent.click(screen.getByRole("button", { name: "연습 다시 하기" }));
    await advance(0);
    expect(t.plays).toHaveLength(1);
    expect(t.recorder.start).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: "다 말했어요" })).toBeInTheDocument();
  });
});
