import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import type { Session, TurnAnswerResult } from "@/domain/types";
import { ApiError } from "@/services/api/ExplainApi";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import { question, session as makeSession, turn } from "@/test/fixtures";
import { FakeMediaStream, fakeRecordingServices, fakeStream } from "./hooks/recordingTestKit";
import { ExamPage } from "./ExamPage";

/**
 * 응시 화면 전체를 실제 상태 기계와 함께 돌린다(이어 하는 응시: 질문 1은 끝났고 질문 2가 남았다).
 * 근거 사진만: 안내 → 마이크 → 질문 2 → 들린 내용 확인 → 제출 → 완료.
 * 전체 녹화: 안내 → 동의(카메라·마이크를 한 번에) → 질문 2 → … (마이크를 따로 켜는 단계가 없다).
 */
function examSession(over: Partial<Session> = {}): Session {
  const done = question("q1", 1, {
    status: "done",
    turns: [turn("q1-t1", { status: "answered", attempts_used: 1, transcript: "첫 답" })],
    current_turn_id: null,
    tap_task: { ...question("q1", 1).tap_task, done: true },
  });
  const left = question("q2", 2, { tap_task: { ...question("q2", 2).tap_task, choices: [] } });
  return makeSession({ questions: [done, left], progress: { done: 1, total: 2 }, current_question_id: "q2", current_turn_id: "q2-t1", ...over });
}

function setup(session: Session) {
  const kit = fakeRecordingServices();
  const answer: TurnAnswerResult = {
    question_id: "q2",
    turn_id: "q2-t1",
    transcript: "둘째 답",
    attempt: 1,
    rerecords_left: 0,
    next_turn: null,
    question_done: true,
    next_question_id: null,
  };
  const api = {
    ...kit.api,
    getSession: vi.fn(async () => session),
    // 제출물 본문을 못 받으면 종이 없이 가운데 한 줄 배치로 진행한다.
    getSubmission: vi.fn(async () => {
      throw new ApiError(404, "NOT_FOUND", "없음");
    }),
    answerTurn: vi.fn(async () => answer),
    complete: vi.fn(async () => undefined),
  };
  const mic = { getTracks: () => [{ stop: vi.fn() }] } as unknown as MediaStream;
  const media = {
    ...kit.media,
    openMicrophone: vi.fn(async () => mic),
    createRecorder: vi.fn((_stream: MediaStream) => ({ start: vi.fn(), stop: vi.fn(async () => ({ blob: new Blob(["답"]), durationSec: 3 })), abort: vi.fn(), isRecording: false })),
    createVoiceTracker: vi.fn((_stream: MediaStream) => ({ begin: vi.fn(), end: vi.fn(() => []), level: () => 0, dispose: vi.fn() })),
  };
  const services = {
    api,
    media,
    createTranscriber: () => ({ supported: false, start: vi.fn(), stop: vi.fn() }),
  } as unknown as Services;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={services}>
        <MemoryRouter initialEntries={["/exam/s1"]}>
          <Routes>
            <Route path="/exam/:sessionId" element={<ExamPage />} />
          </Routes>
        </MemoryRouter>
      </ServicesProvider>
    </QueryClientProvider>,
  );
  return { kit, api, media, mic };
}

/** 응시와 제출물 본문 조회(실패 뒤 한 번 다시 묻는다)가 끝나 안내 화면이 뜰 때까지 기다린다. */
const opened = () => advance(3000);
const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
async function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
  await advance(50);
}

/** 마이크를 켜고 질문 2에 답한 뒤 들린 내용 확인 화면까지 간다. */
async function answerLastQuestion() {
  await click("마이크 켜기");
  await click("이어서 하기");
  expect(screen.getByRole("button", { name: "다 말했어요" })).toBeInTheDocument();
}

/** 전체 녹화 과제: 동의하면 카메라와 마이크가 한 번에 켜진다. 마이크를 따로 켜는 단계 없이 질문 2로 간다. */
async function answerLastQuestionWithCamera() {
  expect(screen.queryByRole("button", { name: "마이크 켜기" })).not.toBeInTheDocument();
  await click("이어서 하기");
  expect(screen.getByRole("button", { name: "다 말했어요" })).toBeInTheDocument();
}

beforeEach(() => {
  vi.useFakeTimers();
  // jsdom에는 MediaStream이 없다. 답변 녹음은 카메라 스트림의 소리 트랙만 담은 새 스트림을 쓴다.
  vi.stubGlobal("MediaStream", FakeMediaStream);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  // jsdom에는 scrollIntoView가 없다.
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("응시 화면: 전체 녹화 과제", () => {
  const full = () => examSession({ recording: { mode: "full", sources: ["camera"], retention_days: 30 }, recording_consent_at: null });

  it("동의 → 첫 질문에서 녹화 시작과 녹화 중 표시 → 완료 화면에서 닫는 요청 한 번, 전달된 것에 응시 영상", async () => {
    const { kit, api } = setup(full());
    await opened();
    expect(screen.getByRole("heading", { name: "이 응시는 영상으로 기록돼요" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "마이크 켜기" })).not.toBeInTheDocument();

    await click("동의하고 계속하기");
    expect(api.consentRecording).toHaveBeenCalledTimes(1);
    // 안내 화면에서는 아직 녹화하지 않는다.
    expect(kit.recorders).toHaveLength(0);
    expect(screen.queryByText("녹화 중")).not.toBeInTheDocument();

    await answerLastQuestionWithCamera();
    expect(kit.recorders).toHaveLength(1);
    expect(kit.recorders[0]).toMatchObject({ kind: "camera", started: true });
    expect(screen.getByText("녹화 중")).toBeInTheDocument();
    act(() => void kit.recorders[0]!.emit("a"));
    await advance(50);
    expect(kit.uploads.map((u) => u.seq)).toEqual([0]);

    await click("다 말했어요");
    await advance(1500);
    expect(api.answerTurn).toHaveBeenCalledTimes(1);
    expect(screen.getByText("녹화 중")).toBeInTheDocument();
    expect(api.finishRecording).not.toHaveBeenCalled();

    await click("답변 제출하기");
    await advance(5000);
    expect(api.complete).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: "교수님께 전달했어요" })).toBeInTheDocument();
    expect(kit.recorders[0]!.stopCalls).toBe(1);
    expect(kit.uploads.map((u) => u.seq)).toEqual([0, 1]);
    expect(api.finishRecording).toHaveBeenCalledTimes(1);
    expect(api.finishRecording).toHaveBeenCalledWith("s1", "camera");
    expect(screen.getByText("응시 영상(카메라·목소리)")).toBeInTheDocument();
    expect(screen.queryByText("녹화 중")).not.toBeInTheDocument();
  });

  it("카메라와 마이크를 한 번에 열고(캡처 1번), 답변 녹음도 그 소리 트랙으로 한다. 마이크를 따로 열지 않는다", async () => {
    const { kit, api, media } = setup(full());
    await opened();
    expect(kit.media.openRecordingCamera).not.toHaveBeenCalled();

    await click("동의하고 계속하기");
    expect(kit.media.openRecordingCamera).toHaveBeenCalledTimes(1);
    expect(media.openMicrophone).not.toHaveBeenCalled();
    // 녹음기와 목소리 추적기는 카메라 스트림의 소리 트랙만 담은 스트림으로 만든다(영상은 녹화기만 쓴다).
    expect(media.createRecorder).toHaveBeenCalledTimes(1);
    expect(media.createRecorder.mock.calls[0]![0].getTracks()).toEqual([kit.camera.audio]);
    expect(media.createVoiceTracker.mock.calls[0]![0].getTracks()).toEqual([kit.camera.audio]);

    // 안내 화면에는 내 얼굴 미리 보기가 있고, 질문 화면에는 없다("녹화 중" 표시만).
    expect(screen.getByLabelText("내 얼굴 미리 보기")).toBeInTheDocument();
    await answerLastQuestionWithCamera();
    expect(screen.queryByLabelText("내 얼굴 미리 보기")).not.toBeInTheDocument();
    expect(document.querySelector("video")).toBeNull();
    await click("다 말했어요");
    await advance(1500);
    expect(api.answerTurn).toHaveBeenCalledTimes(1);
    expect(kit.recorders).toHaveLength(1);
    expect(kit.recorders[0]!.stream).toBe(kit.camera.stream);
    await click("답변 제출하기");
    await advance(5000);
    expect(screen.getByRole("heading", { name: "교수님께 전달했어요" })).toBeInTheDocument();
    // 응시 내내 캡처는 처음 한 번뿐이다.
    expect(kit.media.openRecordingCamera).toHaveBeenCalledTimes(1);
    expect(media.openMicrophone).not.toHaveBeenCalled();
  });

  it("응시 도중 카메라가 끊겼다가 탭이 다시 보이면 카메라·마이크를 다시 한 번에 열고, 답변 녹음도 새 소리 트랙으로 잇는다", async () => {
    const { kit, api, media } = setup(full());
    await opened();
    await click("동의하고 계속하기");
    await answerLastQuestionWithCamera();
    expect(screen.getByText("녹화 중")).toBeInTheDocument();
    const next = fakeStream();
    kit.media.openRecordingCamera.mockResolvedValueOnce(next.stream);

    kit.camera.track.stop(); // 다른 앱이 카메라를 가져갔다
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await advance(50);

    expect(kit.media.openRecordingCamera).toHaveBeenCalledTimes(2);
    expect(media.openMicrophone).not.toHaveBeenCalled();
    expect(media.createRecorder).toHaveBeenCalledTimes(2);
    expect(media.createRecorder.mock.calls[1]![0].getTracks()).toEqual([next.audio]);
    expect(kit.recorders).toHaveLength(2);
    expect(kit.recorders[1]!.stream).toBe(next.stream);
    expect(screen.getByText("녹화 중")).toBeInTheDocument();

    // 응시는 그대로 이어진다.
    await click("다 말했어요");
    await advance(1500);
    expect(api.answerTurn).toHaveBeenCalledTimes(1);
    Reflect.deleteProperty(document, "visibilityState");
  });

  it("카메라 권한을 거부하면 지금처럼 이유를 보여 주고 시작하지 못한다. 마이크도 따로 묻지 않는다", async () => {
    const { kit, media } = setup(full());
    kit.media.openRecordingCamera.mockRejectedValueOnce(new DOMException("거부", "NotAllowedError"));
    await opened();
    await click("동의하고 계속하기");
    expect(screen.getByRole("alert")).toHaveTextContent("카메라를 켤 수 없어요. 브라우저 설정에서 허용한 뒤 다시 시도해 주세요.");
    expect(screen.queryByRole("button", { name: "이어서 하기" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "마이크 켜기" })).not.toBeInTheDocument();
    expect(media.openMicrophone).not.toHaveBeenCalled();
    expect(media.createRecorder).not.toHaveBeenCalled();
  });

  it("완료 화면: 영상을 보내는 동안에는 창을 열어 두라고 하고, 닫는 요청이 끝나면 닫아도 된다고 한다", async () => {
    const { kit, api } = setup(full());
    await opened();
    let answerFinish!: () => void;
    api.finishRecording.mockImplementationOnce((_id, source) => new Promise((resolve) => (answerFinish = () => resolve({ source, status: "processing" }))));
    await click("동의하고 계속하기");
    await answerLastQuestionWithCamera();
    act(() => void kit.recorders[0]!.emit("a"));
    await click("다 말했어요");
    await advance(1500);
    await click("답변 제출하기");
    await advance(5000);

    expect(screen.getByRole("heading", { name: "교수님께 전달했어요" })).toBeInTheDocument();
    expect(api.finishRecording).toHaveBeenCalledTimes(1);
    expect(screen.getByText("질문 2개에 모두 답했어요. 영상을 마저 보내고 있어요. 잠깐만 이 창을 열어 두세요.")).toBeInTheDocument();
    expect(screen.queryByText(/닫아도 돼요/)).not.toBeInTheDocument();

    await act(async () => answerFinish());
    expect(screen.getByText("질문 2개에 모두 답했어요. 이 창은 닫아도 돼요.")).toBeInTheDocument();
    expect(screen.queryByText(/열어 두세요/)).not.toBeInTheDocument();
  });

  it("완료 화면: 연결이 끊겨 영상을 다 보내지 못해도 20초 뒤에는 닫아도 된다고 한다", async () => {
    const { kit, api } = setup(full());
    await opened();
    api.uploadRecordingChunk.mockRejectedValue(new ApiError(0, "network", "연결 끊김"));
    await click("동의하고 계속하기");
    await answerLastQuestionWithCamera();
    act(() => void kit.recorders[0]!.emit("a"));
    await click("다 말했어요");
    await advance(1500);
    await click("답변 제출하기");
    await advance(5000);

    expect(screen.getByRole("heading", { name: "교수님께 전달했어요" })).toBeInTheDocument();
    expect(screen.getByText(/잠깐만 이 창을 열어 두세요/)).toBeInTheDocument();
    expect(screen.queryByText(/닫아도 돼요/)).not.toBeInTheDocument();

    await advance(20_000);
    expect(api.finishRecording).not.toHaveBeenCalled();
    expect(screen.getByText("질문 2개에 모두 답했어요. 이 창은 닫아도 돼요.")).toBeInTheDocument();
    expect(screen.queryByText(/열어 두세요/)).not.toBeInTheDocument();
  });

  it("녹화 조각 올리기가 끝내 실패해도 답은 제출되고 완료 화면까지 간다", async () => {
    const { kit, api } = setup(full());
    await opened();
    api.uploadRecordingChunk.mockRejectedValue(new ApiError(0, "network", "연결 끊김"));
    await click("동의하고 계속하기");
    await answerLastQuestionWithCamera();
    act(() => {
      for (const name of ["a", "b", "c"]) kit.recorders[0]!.emit(name);
    });
    await advance(50);
    expect(screen.getByText("녹화 전송이 늦어지고 있어요")).toBeInTheDocument();

    await click("다 말했어요");
    await advance(1500);
    expect(api.answerTurn).toHaveBeenCalledTimes(1);
    await click("답변 제출하기");
    await advance(5000);
    expect(api.complete).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: "교수님께 전달했어요" })).toBeInTheDocument();
    // 조각이 남아 있는 동안에는 닫지 않는다.
    expect(api.finishRecording).not.toHaveBeenCalled();
  });
});

describe("응시 화면: 근거 사진만 남기는 과제", () => {
  it("요청·권한 순서가 지금과 같다: 안내 화면에 마이크 켜기부터 → 마이크만 한 번 연다(카메라 요청 없음)", async () => {
    const { kit, media, mic } = setup(examSession());
    await opened();
    expect(screen.getByRole("button", { name: "마이크 켜기" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "동의하고 계속하기" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "카메라 켜기" })).not.toBeInTheDocument();
    expect(media.openMicrophone).not.toHaveBeenCalled();

    await click("마이크 켜기");
    expect(media.openMicrophone).toHaveBeenCalledTimes(1);
    expect(media.openMicrophone).toHaveBeenCalledWith();
    expect(media.createRecorder).toHaveBeenCalledWith(mic);
    expect(media.createVoiceTracker).toHaveBeenCalledWith(mic);
    expect(screen.getByRole("button", { name: "이어서 하기" })).toBeInTheDocument();

    await click("이어서 하기");
    await click("다 말했어요");
    await advance(1500);
    await click("답변 제출하기");
    await advance(5000);
    expect(screen.getByRole("heading", { name: "교수님께 전달했어요" })).toBeInTheDocument();
    expect(media.openMicrophone).toHaveBeenCalledTimes(1);
    expect(kit.media.openRecordingCamera).not.toHaveBeenCalled();
    expect(kit.media.canRecordVideo).not.toHaveBeenCalled();
    expect(document.querySelector("video")).toBeNull();
  });

  it("안내 카드도 녹화 표시도 없고, 끝까지 응시해도 녹화 요청이 하나도 나가지 않는다", async () => {
    const { kit, api } = setup(examSession());
    await opened();
    expect(screen.queryByRole("heading", { name: "이 응시는 영상으로 기록돼요" })).not.toBeInTheDocument();

    await answerLastQuestion();
    expect(screen.queryByText("녹화 중")).not.toBeInTheDocument();
    await click("다 말했어요");
    await advance(1500);
    await click("답변 제출하기");
    await advance(5000);

    expect(api.complete).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: "교수님께 전달했어요" })).toBeInTheDocument();
    expect(screen.queryByText("응시 영상(카메라·목소리)")).not.toBeInTheDocument();
    // 완료 화면은 처음부터 닫아도 된다고 한다.
    expect(screen.getByText("질문 2개에 모두 답했어요. 이 창은 닫아도 돼요.")).toBeInTheDocument();
    expect(screen.queryByText(/열어 두세요/)).not.toBeInTheDocument();
    expect(kit.requestCount()).toBe(0);
    expect(kit.media.openRecordingCamera).not.toHaveBeenCalled();
    expect(kit.media.createChunkRecorder).not.toHaveBeenCalled();
  });
});
