import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import type { ExamMedia, MicState } from "../hooks/useExamMedia";
import { PracticeScreen } from "./StepScreens";

/** 가짜 마이크: 녹음이 끝나면 돌려줄 말한 구간(segments)과 지금 소리 크기(level)를 테스트가 정한다. */
function fakeMedia(mic: MicState = { status: "ready" }) {
  const state = { segments: [] as Array<[number, number]>, level: 0 };
  const recorder = {
    start: vi.fn(),
    stop: vi.fn(async () => ({ blob: new Blob(), mimeType: "audio/webm", durationSec: 1 })),
    abort: vi.fn(),
  };
  const tracker = { begin: vi.fn(), end: vi.fn(() => state.segments), level: () => state.level, dispose: vi.fn() };
  const media = {
    mic,
    requestMic: vi.fn(async () => undefined),
    recorder,
    tracker,
    level: () => state.level,
  } as unknown as ExamMedia;
  return { media, state, recorder };
}

const services = {
  createTranscriber: () => ({ supported: false, start: vi.fn(), stop: vi.fn() }),
} as unknown as Services;

function renderPractice(media: ExamMedia, onDone = vi.fn()) {
  render(
    <ServicesProvider services={services}>
      <PracticeScreen media={media} onDone={onDone} staged={false} />
    </ServicesProvider>,
  );
  return onDone;
}

/** 가짜 시계를 돌리고 그 사이의 약속·다시 그리기를 끝낸다. */
const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

/** "다 말했어요"를 누르고, 마지막 말이 확정되기를 기다리는 시간까지 보낸다. */
async function stopRecording() {
  fireEvent.click(screen.getByRole("button", { name: "다 말했어요" }));
  await advance(1000);
}

beforeEach(() => {
  vi.useFakeTimers();
  // jsdom에는 캔버스가 없다. 파형은 이 테스트가 보는 것이 아니므로 그리지 않게 둔다.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("연습 질문: 목소리가 실제로 잡혔을 때만 잘 들렸다고 한다", () => {
  it("소리가 안 잡힌 채 끝내면 안 들렸다고 알리고 다시 하기와 그래도 시작하기를 준다", async () => {
    const { media } = fakeMedia();
    const onDone = renderPractice(media);
    await stopRecording();

    expect(screen.getByText("목소리가 안 들렸어요")).toBeInTheDocument();
    expect(
      screen.getByText(
        "마이크에 소리가 잡히지 않았어요. 마이크가 음소거돼 있지 않은지, 다른 마이크가 선택돼 있지 않은지 확인하고 다시 해 보세요.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "연습 다시 하기" })).toBeInTheDocument();
    expect(screen.queryByText(/잘 들렸어요/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "첫 질문 시작하기" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "그래도 시작하기" }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("짧은 잡음(0.2초)만 잡혔으면 안 들린 것으로 본다", async () => {
    const { media, state } = fakeMedia();
    state.segments = [[1000, 1200]];
    renderPractice(media);
    await stopRecording();

    expect(screen.getByText("목소리가 안 들렸어요")).toBeInTheDocument();
    expect(screen.queryByText(/잘 들렸어요/)).not.toBeInTheDocument();
  });

  it("한 문장 말하고 끝내면 지금처럼 잘 들렸다고 하고 첫 질문으로 간다", async () => {
    const { media, state } = fakeMedia();
    state.segments = [[500, 2500]];
    const onDone = renderPractice(media);
    await stopRecording();

    expect(screen.getByText("잘 들렸어요! 이제 진짜 질문이에요")).toBeInTheDocument();
    expect(screen.getByText("잘 들렸어요.")).toBeInTheDocument();
    expect(screen.queryByText("목소리가 안 들렸어요")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "연습 다시 하기" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "첫 질문 시작하기" }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("시간(12초)이 다 되어 끝나도 같은 판단을 쓴다", async () => {
    const { media } = fakeMedia();
    renderPractice(media);
    await advance(13000);

    expect(screen.getByText("목소리가 안 들렸어요")).toBeInTheDocument();
    expect(screen.queryByText(/잘 들렸어요/)).not.toBeInTheDocument();
  });

  it("연습 다시 하기를 누르면 녹음이 처음부터 다시 시작된다", async () => {
    const { media, state, recorder } = fakeMedia();
    renderPractice(media);
    expect(recorder.start).toHaveBeenCalledTimes(1);
    await stopRecording();

    fireEvent.click(screen.getByRole("button", { name: "연습 다시 하기" }));
    await advance(0);
    expect(recorder.start).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: "다 말했어요" })).toBeInTheDocument();
    expect(screen.getByText("연습이에요. 편하게 말해 보세요")).toBeInTheDocument();
    expect(screen.queryByText("목소리가 안 들렸어요")).not.toBeInTheDocument();

    // 두 번째에는 말을 했다
    state.segments = [[300, 1800]];
    await stopRecording();
    expect(screen.getByText("잘 들렸어요.")).toBeInTheDocument();
  });

  it("녹음 중 4초 동안 소리가 한 번도 안 잡히면 마이크를 확인하라고 알린다", async () => {
    const { media } = fakeMedia();
    renderPractice(media);
    const hint = "목소리가 안 잡히고 있어요. 마이크를 확인해 주세요.";

    await advance(3900);
    expect(screen.queryByText(hint)).not.toBeInTheDocument();
    expect(screen.getByText('지금 녹음 중이에요. "음…"으로 시작해도 괜찮아요')).toBeInTheDocument();

    await advance(200);
    expect(screen.getByText(hint)).toBeInTheDocument();
    expect(screen.queryByText(/지금 녹음 중이에요/)).not.toBeInTheDocument();
  });

  it("4초 안에 목소리가 한 번이라도 잡히면 그 안내를 띄우지 않는다", async () => {
    const { media, state } = fakeMedia();
    renderPractice(media);

    await advance(1000);
    state.level = 0.3;
    await advance(200);
    state.level = 0;
    await advance(6000);

    expect(screen.queryByText("목소리가 안 잡히고 있어요. 마이크를 확인해 주세요.")).not.toBeInTheDocument();
    expect(screen.getByText('지금 녹음 중이에요. "음…"으로 시작해도 괜찮아요')).toBeInTheDocument();
  });

  it("마이크가 꺼져 있으면 녹음하지 않고 마이크 켜기를 보여 준다", () => {
    const { media, recorder } = fakeMedia({ status: "denied", message: "" });
    renderPractice(media);

    expect(screen.getByText("마이크가 꺼졌어요. 다시 켜 주세요.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "다 말했어요" })).not.toBeInTheDocument();
    expect(recorder.start).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "마이크 켜기" }));
    expect(media.requestMic).toHaveBeenCalledTimes(1);
  });
});
