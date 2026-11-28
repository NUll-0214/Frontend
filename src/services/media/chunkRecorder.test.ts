import { afterEach, describe, expect, it, vi } from "vitest";
import { MediaRecorderChunkRecorder, canRecordVideo, openRecordingCamera, pickVideoMimeType } from "./browserMedia";

/** 가짜 MediaRecorder: 어떤 설정으로 만들어졌고 몇 초 간격으로 시작했는지 남긴다. */
class FakeMediaRecorder {
  static supported = new Set<string>();
  static made: FakeMediaRecorder[] = [];
  static isTypeSupported(type: string) {
    return FakeMediaRecorder.supported.has(type);
  }
  state: "inactive" | "recording" = "inactive";
  timeslice: number | undefined;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readonly mimeType: string;
  constructor(
    readonly stream: unknown,
    readonly options: MediaRecorderOptions = {},
  ) {
    this.mimeType = options.mimeType ?? "";
    FakeMediaRecorder.made.push(this);
  }
  start(timeslice?: number) {
    this.state = "recording";
    this.timeslice = timeslice;
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["last"], { type: this.mimeType }) });
    this.onstop?.();
  }
}

/** 가짜 MediaStream: 받은 트랙을 그대로 들고 있다. */
class FakeMediaStream {
  constructor(readonly tracks: unknown[] = []) {}
  getVideoTracks() {
    return this.tracks;
  }
}

function install(supported: string[]) {
  FakeMediaRecorder.supported = new Set(supported);
  FakeMediaRecorder.made = [];
  vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
  vi.stubGlobal("MediaStream", FakeMediaStream);
}

const camera = () => ({ getVideoTracks: () => ["v"] }) as unknown as MediaStream;

afterEach(() => void vi.unstubAllGlobals());

describe("녹화 형식 고르기", () => {
  it("vp9 → vp8 → webm → mp4 순서로 처음 되는 것을 고른다", () => {
    install(["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"]);
    expect(pickVideoMimeType()).toBe("video/webm;codecs=vp9,opus");
    install(["video/webm;codecs=vp8,opus", "video/webm", "video/mp4"]);
    expect(pickVideoMimeType()).toBe("video/webm;codecs=vp8,opus");
    install(["video/webm", "video/mp4"]);
    expect(pickVideoMimeType()).toBe("video/webm");
  });

  it("Safari처럼 mp4만 되면 video/mp4를 고른다", () => {
    install(["video/mp4"]);
    expect(pickVideoMimeType()).toBe("video/mp4");
  });

  it("MediaRecorder가 없는 브라우저에서는 녹화할 수 없다고 답한다", () => {
    vi.stubGlobal("MediaRecorder", undefined);
    expect(pickVideoMimeType()).toBeUndefined();
    expect(canRecordVideo()).toBe(false);
  });
});

describe("녹화용 카메라", () => {
  it("640×360, 15프레임 전면 카메라 영상과 목소리를 한 번의 요청으로 함께 받는다(소리 설정은 답변 녹음 마이크와 같다)", async () => {
    const getUserMedia = vi.fn(async () => "stream");
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    await openRecordingCamera();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(getUserMedia).toHaveBeenCalledWith({
      video: { facingMode: { ideal: "user" }, width: 640, height: 360, frameRate: 15 },
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  });
});

describe("조각 녹화기", () => {
  it("카메라는 영상 300kbps·소리 32kbps로, 4초마다 조각을 받도록 시작한다", () => {
    install(["video/webm;codecs=vp9,opus"]);
    const stream = camera();
    new MediaRecorderChunkRecorder(stream, "camera").start(vi.fn(), vi.fn());
    const rec = FakeMediaRecorder.made[0]!;
    expect(rec.stream).toBe(stream);
    expect(rec.options).toEqual({ mimeType: "video/webm;codecs=vp9,opus", videoBitsPerSecond: 300_000, audioBitsPerSecond: 32_000 });
    expect(rec.timeslice).toBe(4000);
  });

  it("화면은 영상 400kbps로, 소리 없이(영상 트랙만) 녹화한다", () => {
    install(["video/webm"]);
    new MediaRecorderChunkRecorder(camera(), "screen").start(vi.fn(), vi.fn());
    const rec = FakeMediaRecorder.made[0]!;
    expect(rec.options).toEqual({ mimeType: "video/webm", videoBitsPerSecond: 400_000 });
    expect(rec.stream).toBeInstanceOf(FakeMediaStream);
    expect((rec.stream as FakeMediaStream).tracks).toEqual(["v"]);
  });

  it("조각이 나올 때마다 넘겨주고, 빈 조각은 넘기지 않는다", () => {
    install(["video/mp4"]);
    const onChunk = vi.fn();
    new MediaRecorderChunkRecorder(camera(), "camera").start(onChunk, vi.fn());
    const rec = FakeMediaRecorder.made[0]!;
    const chunk = new Blob(["abc"], { type: "video/mp4" });
    rec.ondataavailable?.({ data: chunk });
    rec.ondataavailable?.({ data: new Blob([], { type: "video/mp4" }) });
    expect(onChunk).toHaveBeenCalledTimes(1);
    expect(onChunk).toHaveBeenCalledWith(chunk);
  });

  it("조각의 형식이 비어 오면 고른 형식을 채워서 넘긴다(올릴 때 Content-Type으로 쓴다)", () => {
    install(["video/mp4"]);
    const onChunk = vi.fn();
    new MediaRecorderChunkRecorder(camera(), "camera").start(onChunk, vi.fn());
    FakeMediaRecorder.made[0]!.ondataavailable?.({ data: new Blob(["abc"]) });
    expect((onChunk.mock.calls[0]![0] as Blob).type).toBe("video/mp4");
  });

  it("멈추면 마지막 조각을 준 뒤 끝났다고 한 번 알린다. 두 번 멈춰도 한 번이다", () => {
    install(["video/webm"]);
    const order: string[] = [];
    const recorder = new MediaRecorderChunkRecorder(camera(), "camera");
    recorder.start(
      () => order.push("chunk"),
      () => order.push("end"),
    );
    recorder.stop();
    recorder.stop();
    expect(order).toEqual(["chunk", "end"]);
  });
});
