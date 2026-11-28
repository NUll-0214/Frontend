import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import { FakeMediaStream, FakeTrack, fakeStream } from "./recordingTestKit";
import { useExamMedia } from "./useExamMedia";

function setup() {
  const micTrack = new FakeTrack("audio");
  const mic = new FakeMediaStream([micTrack as unknown as MediaStreamTrack]) as unknown as MediaStream;
  const media = {
    openMicrophone: vi.fn(async () => mic),
    createRecorder: vi.fn((_s: MediaStream) => ({ start: vi.fn(), stop: vi.fn(), abort: vi.fn(), isRecording: false })),
    createVoiceTracker: vi.fn((_s: MediaStream) => ({ begin: vi.fn(), end: vi.fn(() => []), level: () => 0, dispose: vi.fn() })),
  };
  const services = { media } as unknown as Services;
  const wrapper = ({ children }: { children: ReactNode }) => <ServicesProvider services={services}>{children}</ServicesProvider>;
  const view = renderHook(() => useExamMedia(), { wrapper });
  return { ...view, media, mic, micTrack };
}

beforeEach(() => void vi.stubGlobal("MediaStream", FakeMediaStream));
afterEach(() => void vi.unstubAllGlobals());

describe("마이크: 직접 여는 길(근거 사진만 남기는 과제, 지금과 같다)", () => {
  it("한 번 열고, 두 번 눌러도 다시 열지 않으며, 화면을 떠나면 그 마이크를 끈다", async () => {
    const h = setup();
    await act(() => h.result.current.requestMic());
    await act(() => h.result.current.requestMic());
    expect(h.media.openMicrophone).toHaveBeenCalledTimes(1);
    expect(h.result.current.mic).toEqual({ status: "ready" });
    expect(h.media.createRecorder).toHaveBeenCalledWith(h.mic);
    h.unmount();
    expect(h.micTrack.stop).toHaveBeenCalled();
  });
});

describe("마이크: 넘겨받은 카메라+마이크 스트림의 소리를 쓰는 길(전체 녹화 과제)", () => {
  it("마이크를 새로 열지 않고, 소리 트랙만 담은 스트림으로 녹음기와 목소리 추적기를 만든다", async () => {
    const h = setup();
    const cam = fakeStream();
    await act(() => h.result.current.requestMic(cam.stream));

    expect(h.media.openMicrophone).not.toHaveBeenCalled();
    expect(h.result.current.mic).toEqual({ status: "ready" });
    expect(h.media.createRecorder.mock.calls[0]![0].getTracks()).toEqual([cam.audio]);
    expect(h.media.createVoiceTracker.mock.calls[0]![0].getTracks()).toEqual([cam.audio]);
  });

  it("같은 스트림을 다시 주면 아무것도 새로 만들지 않는다", async () => {
    const h = setup();
    const cam = fakeStream();
    await act(() => h.result.current.requestMic(cam.stream));
    await act(() => h.result.current.requestMic(cam.stream));
    expect(h.media.createRecorder).toHaveBeenCalledTimes(1);
  });

  it("넘겨받은 트랙은 화면을 떠나도 멈추지 않는다(주인은 녹화 훅)", async () => {
    const h = setup();
    const cam = fakeStream();
    await act(() => h.result.current.requestMic(cam.stream));
    h.unmount();
    expect(cam.audio.stop).not.toHaveBeenCalled();
    expect(cam.track.stop).not.toHaveBeenCalled();
  });

  it("소리 트랙이 끊기면 마이크가 꺼진 것으로 보이고, 새 스트림을 주면 그 소리로 다시 붙는다", async () => {
    const h = setup();
    const first = fakeStream();
    await act(() => h.result.current.requestMic(first.stream));
    act(() => first.audio.end());
    expect(h.result.current.mic).toEqual({ status: "idle" });

    const second = fakeStream();
    await act(() => h.result.current.requestMic(second.stream));
    expect(h.result.current.mic).toEqual({ status: "ready" });
    expect(h.media.createRecorder).toHaveBeenCalledTimes(2);
    expect(h.media.createRecorder.mock.calls[1]![0].getTracks()).toEqual([second.audio]);
    expect(h.media.openMicrophone).not.toHaveBeenCalled();
  });

  it("끊긴 뒤 직접 켠 마이크는 새 스트림이 붙으면 끈다(캡처가 둘이 되지 않게)", async () => {
    const h = setup();
    const first = fakeStream();
    await act(() => h.result.current.requestMic(first.stream));
    act(() => first.audio.end());
    await act(() => h.result.current.requestMic());
    expect(h.media.openMicrophone).toHaveBeenCalledTimes(1);

    await act(() => h.result.current.requestMic(fakeStream().stream));
    expect(h.micTrack.stop).toHaveBeenCalled();
  });

  it("소리 트랙이 없는 스트림이면 마이크를 켜지 못했다고 알린다", async () => {
    const h = setup();
    const silent = { getAudioTracks: () => [], getTracks: () => [] } as unknown as MediaStream;
    await act(() => h.result.current.requestMic(silent));
    expect(h.result.current.mic.status).toBe("denied");
    expect(h.media.createRecorder).not.toHaveBeenCalled();
  });
});
