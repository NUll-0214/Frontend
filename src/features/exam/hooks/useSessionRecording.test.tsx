import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { Session } from "@/domain/types";
import { ApiError } from "@/services/api/ExplainApi";
import { ServicesProvider } from "@/services/ServicesContext";
import { session as makeSession } from "@/test/fixtures";
import type { Phase } from "../model/examMachine";
import { MAX_BACKLOG } from "../model/recordingQueue";
import { CAMERA_DENIED_MESSAGE, CLOSING_TIMEOUT_MS, RECORDING_UNSUPPORTED_MESSAGE, useSessionRecording } from "./useSessionRecording";
import { fakeRecordingServices, fakeStream, networkError, outOfOrder } from "./recordingTestKit";

type Kit = ReturnType<typeof fakeRecordingServices>;
interface Props {
  session: Session;
  phase: Phase["name"];
  screenStream: MediaStream | null;
}

const fullSession = (over: Partial<Session> = {}) =>
  makeSession({ recording: { mode: "full", sources: ["camera"], retention_days: 30 }, recording_consent_at: null, ...over });

function setup(kit: Kit, initial: Props) {
  const wrapper = ({ children }: { children: ReactNode }) => <ServicesProvider services={kit.services}>{children}</ServicesProvider>;
  const view = renderHook((p: Props) => useSessionRecording(p), { initialProps: initial, wrapper });
  let props = initial;
  /** 응시 단계를 옮긴다. */
  const go = async (phase: Phase["name"], more: Partial<Props> = {}) => {
    props = { ...props, ...more, phase };
    view.rerender(props);
    await flush();
  };
  return { ...view, go };
}

/** 렌더마다 화면이 받은 값(단계·끝 처리·녹화 표시)을 모으면서, 동의하고 첫 질문에 들어선 상태로 만든다. */
async function startWatched(kit: Kit) {
  const wrapper = ({ children }: { children: ReactNode }) => <ServicesProvider services={kit.services}>{children}</ServicesProvider>;
  const seen: { phase: Phase["name"]; closing: string; indicator: string }[] = [];
  const session = fullSession();
  const view = renderHook(
    (p: Props) => {
      const r = useSessionRecording(p);
      seen.push({ phase: p.phase, closing: r.closing, indicator: r.indicator });
      return r;
    },
    { initialProps: { session, phase: "intro", screenStream: null } as Props, wrapper },
  );
  const go = async (phase: Phase["name"]) => {
    view.rerender({ session, phase, screenStream: null });
    await flush();
  };
  await act(() => view.result.current.agree());
  await go("practice");
  await go("turn");
  return { ...view, go, seen };
}

/** 약속과 0초 타이머(가짜 녹화기의 마지막 조각)를 끝낸다. */
const flush = () => act(async () => void (await vi.advanceTimersByTimeAsync(1)));
const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
/** 녹화기가 조각 하나를 내놓는다. */
function emit(kit: Kit, name: string, index = 0): Blob {
  let chunk!: Blob;
  act(() => void (chunk = kit.recorders[index]!.emit(name)));
  return chunk;
}

/** 동의하고 카메라까지 받은 뒤 첫 질문에 들어선 상태로 만든다. */
async function startRecording(kit: Kit, session = fullSession()) {
  const h = setup(kit, { session, phase: "intro", screenStream: null });
  await act(() => h.result.current.agree());
  await h.go("practice");
  await h.go("turn");
  return h;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-26T10:00:00Z"));
});
afterEach(() => void vi.useRealTimers());

describe("전체 녹화: 근거 사진만 남기는 과제", () => {
  it("응시를 처음부터 끝까지 해도 녹화 요청이 하나도 나가지 않고 카메라도 열지 않는다", async () => {
    const kit = fakeRecordingServices();
    const h = setup(kit, { session: makeSession(), phase: "intro", screenStream: fakeStream().stream });
    expect(h.result.current).toMatchObject({ required: false, canStart: true, indicator: "off" });

    await act(() => h.result.current.agree());
    await act(() => h.result.current.requestCamera());
    for (const phase of ["setup", "practice", "turn", "uploading", "tap", "review", "completing", "done"] as const) await h.go(phase);
    await advance(10_000);

    expect(kit.requestCount()).toBe(0);
    expect(kit.media.canRecordVideo).not.toHaveBeenCalled();
    expect(kit.media.openRecordingCamera).not.toHaveBeenCalled();
    expect(kit.media.createChunkRecorder).not.toHaveBeenCalled();
    expect(h.result.current.indicator).toBe("off");
    // 보낼 영상이 없으니 완료 화면에서 기다리게 하지 않는다.
    expect(h.result.current.closing).toBe("idle");
  });
});

describe("전체 녹화: 동의와 카메라", () => {
  it("동의 전에는 시작할 수 없고 카메라도 열지 않는다", async () => {
    const kit = fakeRecordingServices();
    const h = setup(kit, { session: fullSession(), phase: "intro", screenStream: null });
    expect(h.result.current).toMatchObject({ required: true, consented: false, canStart: false });
    await act(() => h.result.current.requestCamera());
    expect(kit.media.openRecordingCamera).not.toHaveBeenCalled();
    await h.go("turn");
    expect(kit.media.createChunkRecorder).not.toHaveBeenCalled();
    expect(kit.api.uploadRecordingChunk).not.toHaveBeenCalled();
  });

  it("동의하면 서버에 동의를 남기고 카메라 권한을 받은 뒤에야 시작할 수 있다", async () => {
    const kit = fakeRecordingServices();
    const h = setup(kit, { session: fullSession(), phase: "intro", screenStream: null });
    await act(() => h.result.current.agree());
    expect(kit.api.consentRecording).toHaveBeenCalledTimes(1);
    expect(kit.api.consentRecording).toHaveBeenCalledWith("s1");
    expect(kit.media.openRecordingCamera).toHaveBeenCalledTimes(1);
    expect(h.result.current).toMatchObject({ consented: true, canStart: true, camera: { status: "ready" } });
  });

  it("동의를 저장하지 못하면 카메라를 열지 않고, 다시 누르면 다시 보낸다", async () => {
    const kit = fakeRecordingServices();
    kit.api.consentRecording.mockRejectedValueOnce(networkError());
    const h = setup(kit, { session: fullSession(), phase: "intro", screenStream: null });
    await act(() => h.result.current.agree());
    expect(h.result.current).toMatchObject({ consented: false, canStart: false, agreeError: "동의를 저장하지 못했어요. 연결을 확인한 뒤 다시 눌러 주세요." });
    expect(kit.media.openRecordingCamera).not.toHaveBeenCalled();

    await act(() => h.result.current.agree());
    expect(h.result.current).toMatchObject({ consented: true, canStart: true, agreeError: null });
  });

  it("카메라 권한을 거부하면 시작할 수 없고, 다시 시도해서 허용하면 시작할 수 있다", async () => {
    const kit = fakeRecordingServices();
    kit.media.openRecordingCamera.mockRejectedValueOnce(new DOMException("거부", "NotAllowedError"));
    const h = setup(kit, { session: fullSession(), phase: "intro", screenStream: null });
    await act(() => h.result.current.agree());
    expect(h.result.current.camera).toEqual({ status: "denied", message: CAMERA_DENIED_MESSAGE });
    expect(h.result.current.canStart).toBe(false);

    await act(() => h.result.current.requestCamera());
    expect(h.result.current).toMatchObject({ canStart: true, camera: { status: "ready" } });
    expect(kit.api.consentRecording).toHaveBeenCalledTimes(1);
  });

  it("MediaRecorder가 없는 브라우저에서는 동의도 카메라 요청도 보내지 않고 안내만 한다", async () => {
    const kit = fakeRecordingServices({ supported: false });
    const h = setup(kit, { session: fullSession(), phase: "intro", screenStream: null });
    expect(h.result.current.camera).toEqual({ status: "unsupported", message: RECORDING_UNSUPPORTED_MESSAGE });
    await act(() => h.result.current.agree());
    expect(kit.requestCount()).toBe(0);
    expect(kit.media.openRecordingCamera).not.toHaveBeenCalled();
    expect(h.result.current.canStart).toBe(false);
  });
});

describe("전체 녹화: 시작과 올리기", () => {
  it("연습 질문 동안에는 녹화하지 않고, 첫 질문에 들어설 때 카메라 녹화를 시작한다", async () => {
    const kit = fakeRecordingServices();
    const h = setup(kit, { session: fullSession(), phase: "intro", screenStream: null });
    await act(() => h.result.current.agree());
    await h.go("practice");
    expect(kit.recorders).toHaveLength(0);
    expect(h.result.current.indicator).toBe("off");

    await h.go("turn");
    expect(kit.recorders).toHaveLength(1);
    expect(kit.recorders[0]).toMatchObject({ kind: "camera", started: true, stream: kit.camera.stream });
    expect(h.result.current.indicator).toBe("recording");

    // 단계가 바뀌어도 녹화기는 하나다.
    for (const phase of ["uploading", "tap", "review", "turn"] as const) await h.go(phase);
    expect(kit.recorders).toHaveLength(1);
  });

  it("조각을 seq 0부터 순서대로 올리고, 녹화기를 시작한 시각은 그 녹화기의 첫 조각에만 넣는다(둘째 조각부터는 없다)", async () => {
    const kit = fakeRecordingServices();
    await startRecording(kit);
    const opened = new Date("2026-11-26T10:00:00Z").getTime();
    const a = emit(kit, "a");
    await advance(4000);
    const b = emit(kit, "b");
    await flush();
    expect(kit.uploads).toEqual([
      { source: "camera", seq: 0, chunk: a, startedAtMs: expect.any(Number) },
      { source: "camera", seq: 1, chunk: b, startedAtMs: undefined },
    ]);
    emit(kit, "c");
    await flush();
    expect(kit.uploads[2]).toMatchObject({ seq: 2, startedAtMs: undefined });
    // 조각을 올린 시각이 아니라 녹화기를 시작한 시각이다.
    expect(kit.uploads[0]!.startedAtMs).toBeGreaterThanOrEqual(opened);
    expect(kit.uploads[0]!.startedAtMs).toBeLessThan(opened + 100);
  });

  it("새로 고침 뒤에는 동의를 다시 묻지 않고, seq 0으로 보냈다가 409가 오면 expected_seq부터 이어 간다", async () => {
    const kit = fakeRecordingServices();
    kit.uploadScript.push(outOfOrder(17));
    const h = setup(kit, { session: fullSession({ recording_consent_at: "2026-11-26T10:01:12Z" }), phase: "intro", screenStream: null });
    expect(h.result.current).toMatchObject({ consented: true, canStart: false });
    await act(() => h.result.current.requestCamera());
    expect(h.result.current.canStart).toBe(true);
    // 이미 연습을 했으므로 안내에서 바로 질문으로 간다.
    await h.go("turn");
    emit(kit, "a");
    emit(kit, "b");
    await flush();
    expect(kit.api.consentRecording).not.toHaveBeenCalled();
    expect(kit.uploads.map((u) => u.seq)).toEqual([0, 17, 18]);
  });

  it("409 뒤 고친 번호로 다시 보낼 때도 같은 시작 시각을 붙이고, 그다음 조각에는 붙이지 않는다", async () => {
    const kit = fakeRecordingServices();
    kit.uploadScript.push(outOfOrder(17));
    const h = setup(kit, { session: fullSession({ recording_consent_at: "2026-11-26T10:01:12Z" }), phase: "intro", screenStream: null });
    await act(() => h.result.current.requestCamera());
    await h.go("turn");
    const a = emit(kit, "a");
    await advance(4000);
    emit(kit, "b");
    await flush();
    const started = kit.uploads[0]!.startedAtMs;
    expect(started).toEqual(expect.any(Number));
    expect(kit.uploads).toMatchObject([
      { seq: 0, chunk: a, startedAtMs: started },
      { seq: 17, chunk: a, startedAtMs: started },
      { seq: 18, startedAtMs: undefined },
    ]);
  });

  it("연결 오류로 다시 보낼 때도 첫 조각의 시작 시각이 그대로 붙는다", async () => {
    const kit = fakeRecordingServices();
    kit.uploadScript.push(networkError(), networkError());
    await startRecording(kit);
    emit(kit, "a");
    emit(kit, "b");
    await advance(2000);
    await advance(4000);
    const started = kit.uploads[0]!.startedAtMs;
    expect(started).toEqual(expect.any(Number));
    expect(kit.uploads.map((u) => [u.seq, u.startedAtMs])).toEqual([
      [0, started],
      [0, started],
      [0, started],
      [1, undefined],
    ]);
  });

  it("응답의 next_seq를 다음 조각의 번호로 쓴다", async () => {
    const kit = fakeRecordingServices();
    kit.api.uploadRecordingChunk.mockResolvedValueOnce({ source: "camera", next_seq: 9, received_bytes: 1 });
    await startRecording(kit);
    emit(kit, "a");
    emit(kit, "b");
    emit(kit, "c");
    await flush();
    expect(kit.api.uploadRecordingChunk.mock.calls.map((c) => c[2])).toEqual([0, 9, 10]);
  });

  it("응시 중 화면 공유를 다시 잡으면 새 녹화기의 첫 조각(seq ≠ 0)에 새 시작 시각을 붙인다", async () => {
    const kit = fakeRecordingServices();
    const session = fullSession({ exam_mode: "pc_side_camera", recording: { mode: "full", sources: ["camera", "screen"], retention_days: 30 } });
    const h = setup(kit, { session, phase: "intro", screenStream: fakeStream().stream });
    await act(() => h.result.current.agree());
    await h.go("turn");
    const first = kit.recorders.find((r) => r.kind === "screen")!;
    act(() => void first.emit("s0"));
    await advance(4000);
    act(() => void first.emit("s1"));
    await advance(4000);

    // 화면 공유가 끊겨 다시 잡았다: 앞 녹화기는 마지막 조각을 주고 끝나고, 새 녹화기가 같은 큐에 이어 붙는다.
    const regrabbed = fakeStream().stream;
    await h.go("turn", { screenStream: regrabbed });
    const second = kit.recorders.at(-1)!;
    expect(second).toMatchObject({ kind: "screen", stream: regrabbed });
    expect(second).not.toBe(first);
    expect(first.stopCalls).toBe(1);
    act(() => void second.emit("t0"));
    await advance(4000);
    act(() => void second.emit("t1"));
    await flush();

    const screen = kit.uploads.filter((u) => u.source === "screen");
    expect(screen.map((u) => u.seq)).toEqual([0, 1, 2, 3, 4]);
    const [s0, s1, last, t0, t1] = screen.map((u) => u.startedAtMs);
    expect(s0).toEqual(expect.any(Number));
    // 앞 녹화기의 둘째 조각과 멈추며 나온 마지막 조각에는 없다.
    expect([s1, last, t1]).toEqual([undefined, undefined, undefined]);
    // 새 녹화기의 첫 조각은 3번이지만, 새 녹화기를 시작한 시각(8초쯤 뒤)이 붙는다.
    expect(t0).toBeGreaterThanOrEqual(s0! + 8000);
    expect(t0).toBeLessThan(s0! + 8100);
  });

  it("화면도 녹화하는 과제면 이미 받은 화면 공유 스트림으로 녹화기를 하나 더 돌리고, 소스마다 따로 번호를 센다", async () => {
    const kit = fakeRecordingServices();
    const screen = fakeStream();
    const session = fullSession({ exam_mode: "pc_side_camera", recording: { mode: "full", sources: ["camera", "screen"], retention_days: 30 } });
    const h = setup(kit, { session, phase: "intro", screenStream: null });
    expect(h.result.current.withScreen).toBe(true);
    await act(() => h.result.current.agree());
    await h.go("setup", { screenStream: screen.stream });
    await h.go("practice");
    expect(kit.recorders).toHaveLength(0);
    await h.go("turn");
    expect(kit.recorders.map((r) => r.kind).sort()).toEqual(["camera", "screen"]);
    expect(kit.recorders.find((r) => r.kind === "screen")?.stream).toBe(screen.stream);

    act(() => kit.recorders.forEach((r) => void r.emit(`${r.kind}-0`)));
    await flush();
    expect(kit.uploads.map((u) => [u.source, u.seq]).sort()).toEqual([
      ["camera", 0],
      ["screen", 0],
    ]);
  });

  it("화면 소스가 없는 과제에서는 화면 공유 스트림이 있어도 화면을 녹화하지 않는다", async () => {
    const kit = fakeRecordingServices();
    const h = setup(kit, { session: fullSession({ exam_mode: "pc_side_camera" }), phase: "intro", screenStream: fakeStream().stream });
    await act(() => h.result.current.agree());
    await h.go("turn");
    expect(kit.recorders.map((r) => r.kind)).toEqual(["camera"]);
  });
});

describe("전체 녹화: 올리기가 밀리거나 실패할 때", () => {
  it("올리기가 밀리면 늦어지고 있다고 알리고, 다 올라가면 다시 녹화 중으로 돌아온다", async () => {
    const kit = fakeRecordingServices();
    kit.uploadScript.push(networkError());
    const h = await startRecording(kit);
    for (const name of ["a", "b", "c"]) emit(kit, name);
    await flush();
    expect(h.result.current.indicator).toBe("delayed");
    await advance(2000);
    expect(h.result.current.indicator).toBe("recording");
    expect(kit.uploads.map((u) => u.seq)).toEqual([0, 0, 1, 2]);
  });

  it("조각이 30개 넘게 쌓이면 녹화기를 멈추고, 쌓인 조각은 버리지 않고 연결이 돌아오면 올린다", async () => {
    const kit = fakeRecordingServices();
    kit.uploadScript.push(networkError());
    const h = await startRecording(kit);
    const rec = kit.recorders[0]!;
    act(() => {
      for (let i = 0; i < MAX_BACKLOG; i++) rec.emit(`c${i}`);
    });
    expect(rec.stopCalls).toBe(0);
    emit(kit, "넘침");
    expect(rec.stopCalls).toBe(1);

    await advance(2000);
    // 30개 + 넘친 1개 + 멈추며 나온 마지막 조각
    expect(kit.uploads.slice(1).map((u) => u.seq)).toEqual(Array.from({ length: MAX_BACKLOG + 2 }, (_, i) => i));
    expect(h.result.current.indicator).toBe("off");
    // 다음 질문으로 넘어가도 다시 시작하지 않는다(중간이 빈 영상을 만들지 않는다).
    await h.go("review");
    await h.go("turn");
    expect(kit.recorders).toHaveLength(1);
  });

  it("서버가 녹화를 받지 않아도(닫힘) 훅은 조용히 그만두고 시작 가능 상태는 그대로다", async () => {
    const kit = fakeRecordingServices();
    kit.uploadScript.push(new ApiError(409, "RECORDING_CLOSED", "닫힘"));
    const h = await startRecording(kit);
    emit(kit, "a");
    await flush();
    emit(kit, "b");
    await advance(60_000);
    expect(kit.uploads).toHaveLength(1);
    expect(kit.recorders[0]!.stopCalls).toBe(1);
    expect(h.result.current).toMatchObject({ canStart: true, indicator: "off" });
  });
});

describe("전체 녹화: 끝", () => {
  it("완료 화면에 들어서면 녹화기를 멈추고, 마지막 조각까지 올린 뒤 닫는 요청을 한 번 보낸다", async () => {
    const kit = fakeRecordingServices();
    const h = await startRecording(kit);
    emit(kit, "a");
    await h.go("completing");
    expect(kit.recorders[0]!.stopCalls).toBe(0);
    expect(kit.api.finishRecording).not.toHaveBeenCalled();

    await h.go("done");
    await advance(10_000);
    expect(kit.recorders[0]!.stopCalls).toBe(1);
    expect(kit.uploads.map((u) => u.seq)).toEqual([0, 1]);
    expect(kit.api.finishRecording).toHaveBeenCalledTimes(1);
    expect(kit.api.finishRecording).toHaveBeenCalledWith("s1", "camera");
    // 닫는 요청은 마지막 조각 뒤에 나간다.
    const lastUpload = kit.api.uploadRecordingChunk.mock.invocationCallOrder.at(-1)!;
    expect(kit.api.finishRecording.mock.invocationCallOrder[0]!).toBeGreaterThan(lastUpload);
    expect(kit.camera.track.stop).toHaveBeenCalled();
    expect(h.result.current.indicator).toBe("off");

    // 완료 화면이 다시 그려져도 한 번뿐이다.
    await h.go("done");
    await advance(10_000);
    expect(kit.api.finishRecording).toHaveBeenCalledTimes(1);
  });

  it("끝날 때 연결이 끊겨 있었다면 다시 이어진 뒤 남은 조각을 올리고 닫는다", async () => {
    const kit = fakeRecordingServices();
    kit.uploadScript.push(networkError());
    const h = await startRecording(kit);
    emit(kit, "a");
    await h.go("done");
    expect(kit.api.finishRecording).not.toHaveBeenCalled();
    await advance(2000);
    expect(kit.uploads.map((u) => u.seq)).toEqual([0, 0, 1]);
    expect(kit.api.finishRecording).toHaveBeenCalledTimes(1);
  });

  it("화면도 녹화했다면 소스마다 한 번씩 닫는다", async () => {
    const kit = fakeRecordingServices();
    const session = fullSession({ exam_mode: "pc_side_camera", recording: { mode: "full", sources: ["camera", "screen"], retention_days: 30 } });
    const h = setup(kit, { session, phase: "intro", screenStream: fakeStream().stream });
    await act(() => h.result.current.agree());
    await h.go("turn");
    await h.go("done");
    await advance(10_000);
    expect(kit.api.finishRecording.mock.calls.map((c) => c[1]).sort()).toEqual(["camera", "screen"]);
  });

  it("이미 끝난 응시를 다시 열면 아무 요청도 보내지 않는다", async () => {
    const kit = fakeRecordingServices();
    const session = fullSession({ status: "completed", recording_consent_at: "2026-11-26T10:01:12Z" });
    const h = setup(kit, { session, phase: "done", screenStream: null });
    await advance(10_000);
    expect(kit.requestCount()).toBe(0);
    expect(h.result.current.closing).toBe("idle");
  });

  it("완료 화면에 들어서면 끝 처리가 보내는 중이 되고, 닫는 요청의 답이 와야 끝남이 된다", async () => {
    const kit = fakeRecordingServices();
    let answerFinish!: () => void;
    kit.api.finishRecording.mockImplementationOnce((_id, source) => new Promise((resolve) => (answerFinish = () => resolve({ source, status: "processing" }))));
    const h = await startRecording(kit);
    emit(kit, "a");
    await h.go("completing");
    expect(h.result.current.closing).toBe("idle");

    await h.go("done");
    await advance(5000);
    // 마지막 조각까지 올라갔고 닫는 요청이 나갔지만 아직 답이 없다.
    expect(kit.uploads.map((u) => u.seq)).toEqual([0, 1]);
    expect(kit.api.finishRecording).toHaveBeenCalledTimes(1);
    expect(h.result.current.closing).toBe("sending");

    await act(async () => answerFinish());
    expect(h.result.current.closing).toBe("done");
  });

  it("완료 화면에 들어선 첫 렌더부터 끝 처리가 보내는 중이고 녹화 중 표시는 꺼져 있다(닫아도 된다는 말이 먼저 비치지 않는다)", async () => {
    const kit = fakeRecordingServices();
    const h = await startWatched(kit);
    emit(kit, "a");
    expect(h.result.current.indicator).toBe("recording");

    await h.go("done");
    const atDone = h.seen.filter((s) => s.phase === "done");
    expect(atDone[0]).toEqual({ phase: "done", closing: "sending", indicator: "off" });
    // 완료 단계의 어느 렌더에서도 idle(닫아도 돼요)이나 녹화 중이 나오지 않는다
    expect(atDone.every((s) => s.closing !== "idle" && s.indicator === "off")).toBe(true);
    expect(h.result.current.closing).toBe("done");
  });

  it("응시가 사라진 단계에서는 첫 렌더부터 녹화 중 표시가 꺼져 있고 끝 처리는 idle 그대로다", async () => {
    const kit = fakeRecordingServices();
    const h = await startWatched(kit);
    expect(h.result.current.indicator).toBe("recording");

    await h.go("lost");
    const atLost = h.seen.filter((s) => s.phase === "lost");
    expect(atLost.length).toBeGreaterThan(0);
    expect(atLost.every((s) => s.closing === "idle" && s.indicator === "off")).toBe(true);
  });

  it("이미 끝난 응시를 다시 열면 첫 렌더부터 끝까지 idle이다", async () => {
    const kit = fakeRecordingServices();
    const session = fullSession({ status: "completed", recording_consent_at: "2026-11-26T10:01:12Z" });
    const wrapper = ({ children }: { children: ReactNode }) => <ServicesProvider services={kit.services}>{children}</ServicesProvider>;
    const seen: string[] = [];
    renderHook(
      () => {
        const r = useSessionRecording({ session, phase: "done", screenStream: null });
        seen.push(r.closing);
        return r;
      },
      { wrapper },
    );
    await advance(CLOSING_TIMEOUT_MS);
    expect(new Set(seen)).toEqual(new Set(["idle"]));
  });

  it("화면도 녹화했다면 두 소스가 모두 닫혀야 끝남이 된다", async () => {
    const kit = fakeRecordingServices();
    const answers: Array<() => void> = [];
    kit.api.finishRecording.mockImplementation((_id, source) => new Promise((resolve) => answers.push(() => resolve({ source, status: "processing" }))));
    const session = fullSession({ exam_mode: "pc_side_camera", recording: { mode: "full", sources: ["camera", "screen"], retention_days: 30 } });
    const h = setup(kit, { session, phase: "intro", screenStream: fakeStream().stream });
    await act(() => h.result.current.agree());
    await h.go("turn");
    await h.go("done");
    await advance(5000);
    expect(answers).toHaveLength(2);

    await act(async () => answers[0]!());
    expect(h.result.current.closing).toBe("sending");
    await act(async () => answers[1]!());
    expect(h.result.current.closing).toBe("done");
  });

  it("연결이 끊겨 끝이 나지 않아도 완료 진입 20초 뒤에는 끝남으로 보고, 올리기 재시도는 계속한다", async () => {
    const kit = fakeRecordingServices();
    kit.api.uploadRecordingChunk.mockRejectedValue(networkError());
    const h = await startRecording(kit);
    emit(kit, "a");
    await h.go("done");
    await advance(CLOSING_TIMEOUT_MS - 1000);
    expect(h.result.current.closing).toBe("sending");

    await advance(1000);
    expect(h.result.current.closing).toBe("done");
    expect(kit.api.finishRecording).not.toHaveBeenCalled();

    // 연결이 돌아오면 남은 조각을 올리고 닫는다.
    const tried = kit.api.uploadRecordingChunk.mock.calls.length;
    kit.api.uploadRecordingChunk.mockResolvedValue({ source: "camera", next_seq: 0, received_bytes: 0 });
    await advance(60_000);
    expect(kit.api.uploadRecordingChunk.mock.calls.length).toBeGreaterThan(tried);
    expect(kit.api.finishRecording).toHaveBeenCalledTimes(1);
    expect(h.result.current.closing).toBe("done");
  });

  it("서버가 녹화를 받지 않아 그만둔 소스는 닫는 요청 없이 바로 끝남으로 본다", async () => {
    const kit = fakeRecordingServices();
    kit.uploadScript.push(new ApiError(409, "RECORDING_CLOSED", "닫힘"));
    const h = await startRecording(kit);
    emit(kit, "a");
    await flush();
    await h.go("done");
    await advance(5000);
    expect(kit.api.finishRecording).not.toHaveBeenCalled();
    expect(h.result.current.closing).toBe("done");
  });

  it("응시가 사라져 끝난 경우에는 끝 처리를 기다리게 하지 않는다", async () => {
    const kit = fakeRecordingServices();
    const h = await startRecording(kit);
    await h.go("lost");
    await advance(CLOSING_TIMEOUT_MS);
    expect(kit.api.finishRecording).not.toHaveBeenCalled();
    expect(h.result.current.closing).toBe("idle");
  });

  it("응시 도중 화면을 떠나면 녹화기와 카메라를 끄고, 닫는 요청은 보내지 않는다", async () => {
    const kit = fakeRecordingServices();
    kit.uploadScript.push(networkError());
    const h = await startRecording(kit);
    emit(kit, "a");
    await flush();
    h.unmount();
    await advance(60_000);
    expect(kit.recorders[0]!.stopCalls).toBe(1);
    expect(kit.camera.track.stop).toHaveBeenCalled();
    expect(kit.uploads).toHaveLength(1);
    expect(kit.api.finishRecording).not.toHaveBeenCalled();
  });
});

describe("전체 녹화: 카메라 스트림을 답변 녹음과 나눠 쓰기", () => {
  it("근거 사진만 남기는 과제는 내줄 스트림이 없다", async () => {
    const kit = fakeRecordingServices();
    const h = setup(kit, { session: makeSession(), phase: "intro", screenStream: null });
    await flush();
    expect(h.result.current.cameraStream).toBeNull();
  });

  it("동의 전에는 null이고, 동의해서 카메라가 열리면 그 스트림(카메라+마이크 한 번)을 내준다", async () => {
    const kit = fakeRecordingServices();
    const h = setup(kit, { session: fullSession(), phase: "intro", screenStream: null });
    expect(h.result.current.cameraStream).toBeNull();
    await act(() => h.result.current.agree());
    expect(kit.media.openRecordingCamera).toHaveBeenCalledTimes(1);
    expect(h.result.current.cameraStream).toBe(kit.camera.stream);
  });
});

describe("전체 녹화: 끊겼을 때 다시 잇기", () => {
  /** 탭을 가리거나 다시 보이게 한다. */
  function setVisibility(state: "hidden" | "visible") {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
  }
  beforeEach(() => Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" }));
  afterEach(() => void Reflect.deleteProperty(document, "visibilityState"));

  it("카메라 트랙이 끊긴 뒤 탭이 다시 보이면 카메라를 다시 열고, 새 녹화기의 첫 조각에 새 시작 시각을 붙여 이어 올린다", async () => {
    const kit = fakeRecordingServices();
    const h = await startRecording(kit);
    emit(kit, "a");
    await flush();
    const next = fakeStream();
    kit.media.openRecordingCamera.mockResolvedValueOnce(next.stream);

    setVisibility("hidden");
    kit.camera.track.stop(); // 전화가 와서 카메라가 끊겼다(직접 멈춘 트랙은 ended를 알리지 않는다)
    await flush();
    expect(kit.media.openRecordingCamera).toHaveBeenCalledTimes(1);
    setVisibility("visible");
    await flush();

    expect(kit.media.openRecordingCamera).toHaveBeenCalledTimes(2);
    expect(h.result.current.cameraStream).toBe(next.stream);
    // 남아 있던 소리 트랙도 닫고, 소리를 나눠 쓰는 쪽이 알도록 끊겼다고 알린다.
    expect(kit.camera.audio.stop).toHaveBeenCalled();
    expect(kit.recorders).toHaveLength(2);
    expect(kit.recorders[0]!.stopCalls).toBeGreaterThanOrEqual(1);
    expect(kit.recorders[1]).toMatchObject({ kind: "camera", started: true });
    expect(kit.recorders[1]!.stream).toBe(next.stream);
    expect(h.result.current.indicator).toBe("recording");

    vi.setSystemTime(new Date("2026-11-26T10:05:00Z"));
    emit(kit, "b", 1);
    await flush();
    const last = kit.uploads.at(-1)!;
    expect(last.source).toBe("camera");
    expect(last.startedAtMs).toBeDefined();
    // 번호는 이어진다(0: a, 1: 앞 녹화기의 마지막 조각, 2: 새 녹화기의 첫 조각).
    expect(kit.uploads.map((u) => u.seq)).toEqual([0, 1, 2]);
  });

  it("보이는 동안 트랙이 끊겼다는 알림이 오면 바로 다시 연다", async () => {
    const kit = fakeRecordingServices();
    await startRecording(kit);
    kit.media.openRecordingCamera.mockResolvedValueOnce(fakeStream().stream);
    act(() => kit.camera.track.end());
    await flush();
    expect(kit.media.openRecordingCamera).toHaveBeenCalledTimes(2);
  });

  it("트랙이 살아 있으면 탭이 다시 보여도 카메라를 다시 열지 않는다", async () => {
    const kit = fakeRecordingServices();
    await startRecording(kit);
    setVisibility("hidden");
    setVisibility("visible");
    await flush();
    expect(kit.media.openRecordingCamera).toHaveBeenCalledTimes(1);
    expect(kit.recorders).toHaveLength(1);
  });

  it("다시 열지 못하면 응시는 막지 않고 '녹화 중' 표시만 끄고, 다음에 탭이 보일 때 다시 해 본다", async () => {
    const kit = fakeRecordingServices();
    const h = await startRecording(kit);
    expect(h.result.current.indicator).toBe("recording");
    kit.media.openRecordingCamera.mockRejectedValueOnce(new DOMException("사용 중", "NotReadableError"));
    kit.camera.track.stop();
    setVisibility("visible");
    await flush();

    expect(kit.media.openRecordingCamera).toHaveBeenCalledTimes(2);
    expect(h.result.current.indicator).toBe("off");
    expect(h.result.current.cameraStream).toBeNull();

    const next = fakeStream();
    kit.media.openRecordingCamera.mockResolvedValueOnce(next.stream);
    setVisibility("visible");
    await flush();
    expect(kit.media.openRecordingCamera).toHaveBeenCalledTimes(3);
    expect(h.result.current.cameraStream).toBe(next.stream);
    expect(h.result.current.indicator).toBe("recording");
  });

  it("완료 화면에 들어선 뒤에는 탭이 다시 보여도 카메라를 다시 열지 않는다", async () => {
    const kit = fakeRecordingServices();
    const h = await startRecording(kit);
    await h.go("done");
    await advance(5000);
    setVisibility("visible");
    await flush();
    expect(kit.media.openRecordingCamera).toHaveBeenCalledTimes(1);
  });

  it("근거 사진만 남기는 과제는 탭이 다시 보여도 아무것도 열지 않는다", async () => {
    const kit = fakeRecordingServices();
    const h = setup(kit, { session: makeSession(), phase: "intro", screenStream: null });
    await h.go("turn");
    setVisibility("hidden");
    setVisibility("visible");
    await flush();
    expect(kit.media.openRecordingCamera).not.toHaveBeenCalled();
    expect(kit.requestCount()).toBe(0);
  });

  it("새로 고침 뒤 아직 카메라를 켜지 않은 응시는 저절로 열지 않는다(지금처럼 '카메라 켜기'를 누른다)", async () => {
    const kit = fakeRecordingServices();
    setup(kit, { session: fullSession({ recording_consent_at: "2026-11-26T10:01:12Z" }), phase: "intro", screenStream: null });
    setVisibility("visible");
    await flush();
    expect(kit.media.openRecordingCamera).not.toHaveBeenCalled();
  });
});

describe("전체 녹화: 화면 켜 두기", () => {
  function installWakeLock() {
    const release = vi.fn(async () => undefined);
    const request = vi.fn(async (_type: "screen") => ({ release }));
    Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request } });
    return { request, release };
  }
  afterEach(() => void Reflect.deleteProperty(navigator, "wakeLock"));

  it("동의한 뒤 응시가 끝날 때까지 화면을 켜 두고, 완료 화면에서 놓는다", async () => {
    const lock = installWakeLock();
    const kit = fakeRecordingServices();
    const h = await startRecording(kit);
    expect(lock.request).toHaveBeenCalledWith("screen");
    expect(lock.release).not.toHaveBeenCalled();
    await h.go("done");
    expect(lock.release).toHaveBeenCalled();
  });

  it("근거 사진만 남기는 과제는 화면 켜 두기를 요청하지 않는다(지금과 같다)", async () => {
    const lock = installWakeLock();
    const kit = fakeRecordingServices();
    const h = setup(kit, { session: makeSession(), phase: "intro", screenStream: null });
    await h.go("turn");
    expect(lock.request).not.toHaveBeenCalled();
  });

  it("화면 켜 두기를 지원하지 않는 브라우저에서도 녹화는 그대로 된다", async () => {
    const kit = fakeRecordingServices();
    const h = await startRecording(kit);
    expect(h.result.current.indicator).toBe("recording");
  });
});
