import { vi } from "vitest";
import type { RecordingSource } from "@/domain/types";
import { ApiError } from "@/services/api/ExplainApi";
import type { ChunkRecorder, ChunkRecorderKind } from "@/services/media/ports";
import type { Services } from "@/services/ServicesContext";

/** 테스트용 가짜 녹화기. 실제 MediaRecorder처럼 `stop()` 뒤에 마지막 조각을 주고 끝났다고 알린다. */
export class FakeChunkRecorder implements ChunkRecorder {
  started = false;
  stopCalls = 0;
  ended = false;
  private onChunk: (chunk: Blob) => void = () => undefined;
  private onEnd: () => void = () => undefined;

  constructor(
    readonly stream: MediaStream,
    readonly kind: ChunkRecorderKind,
  ) {}

  start(onChunk: (chunk: Blob) => void, onEnd: () => void) {
    this.started = true;
    this.onChunk = onChunk;
    this.onEnd = onEnd;
  }

  /** 4초가 지나 조각 하나가 나왔다. */
  emit(name: string) {
    const chunk = new Blob([name], { type: "video/webm" });
    this.onChunk(chunk);
    return chunk;
  }

  stop() {
    this.stopCalls += 1;
    if (!this.started || this.ended || this.stopCalls > 1) return;
    setTimeout(() => {
      this.onChunk(new Blob(["last"], { type: "video/webm" }));
      this.ended = true;
      this.onEnd();
    }, 0);
  }
}

/** 가짜 트랙. `stop()`은 실제처럼 끊긴 상태로만 바꾸고(이벤트 없음), `end()`는 기기가 끊었을 때처럼 `ended`를 알린다. */
export class FakeTrack extends EventTarget {
  readyState: MediaStreamTrackState = "live";
  constructor(readonly kind: "audio" | "video") {
    super();
  }
  stop = vi.fn(() => {
    this.readyState = "ended";
  });
  /** 전화가 오거나 다른 앱이 카메라를 가져가 트랙이 끊겼다. */
  end() {
    this.readyState = "ended";
    this.dispatchEvent(new Event("ended"));
  }
}

/** 카메라+마이크 스트림처럼 영상 트랙 하나와 소리 트랙 하나를 가진 가짜 스트림. */
export function fakeStream() {
  const track = new FakeTrack("video");
  const audio = new FakeTrack("audio");
  const stream = { getTracks: () => [track, audio], getVideoTracks: () => [track], getAudioTracks: () => [audio] } as unknown as MediaStream;
  return { stream, track, audio };
}

/** jsdom에는 MediaStream이 없다: 넘겨받은 트랙만 들고 있는 가짜(`vi.stubGlobal("MediaStream", FakeMediaStream)`). */
export class FakeMediaStream {
  constructor(readonly tracks: MediaStreamTrack[] = []) {}
  getTracks() {
    return [...this.tracks];
  }
  getAudioTracks() {
    return this.tracks.filter((t) => t.kind === "audio");
  }
  getVideoTracks() {
    return this.tracks.filter((t) => t.kind === "video");
  }
}

export interface UploadCall {
  source: RecordingSource;
  seq: number;
  chunk: Blob;
  startedAtMs: number | undefined;
}

/** 가짜 서비스: 녹화에 쓰는 API 세 개와 미디어 세 개만 있다. 무엇을 몇 번 불렀는지 테스트가 본다. */
export function fakeRecordingServices(opts: { supported?: boolean } = {}) {
  const uploads: UploadCall[] = [];
  const recorders: FakeChunkRecorder[] = [];
  const camera = fakeStream();
  /** 조각 올리기의 답을 테스트가 차례대로 정한다. 비어 있으면 성공. */
  const uploadScript: Array<"ok" | ApiError> = [];
  const api = {
    consentRecording: vi.fn(async () => ({ recording_consent_at: "2026-11-26T10:01:12Z" })),
    uploadRecordingChunk: vi.fn(async (_id: string, source: RecordingSource, seq: number, chunk: Blob, startedAtMs?: number) => {
      uploads.push({ source, seq, chunk, startedAtMs });
      const next = uploadScript.shift() ?? "ok";
      if (next !== "ok") throw next;
      return { source, next_seq: seq + 1, received_bytes: chunk.size };
    }),
    finishRecording: vi.fn(async (_id: string, source: RecordingSource) => ({ source, status: "processing" as const })),
  };
  const media = {
    canRecordVideo: vi.fn(() => opts.supported ?? true),
    openRecordingCamera: vi.fn(async () => camera.stream),
    createChunkRecorder: vi.fn((stream: MediaStream, kind: ChunkRecorderKind) => {
      const r = new FakeChunkRecorder(stream, kind);
      recorders.push(r);
      return r;
    }),
  };
  const services = { api, media } as unknown as Services;
  /** 녹화와 관련해 서버로 나간 요청 수. */
  const requestCount = () => api.consentRecording.mock.calls.length + api.uploadRecordingChunk.mock.calls.length + api.finishRecording.mock.calls.length;
  return { services, api, media, uploads, recorders, camera, uploadScript, requestCount };
}

export const networkError = () => new ApiError(0, "network", "연결 끊김");
export const outOfOrder = (expected: number) => new ApiError(409, "RECORDING_OUT_OF_ORDER", "순서 어긋남", [], { expected_seq: expected });
