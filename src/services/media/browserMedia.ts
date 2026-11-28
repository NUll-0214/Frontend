import type { AudioRecorder, ChunkRecorder, ChunkRecorderKind, FrameSource, Recording, VoiceActivityTracker } from "./ports";
import { SegmentAccumulator } from "./segments";

const AUDIO_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

export function pickAudioMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  return AUDIO_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
}

/** 마이크 권한은 시작 화면에서 한 번만 받는다. 시험 중에는 권한 팝업이 뜨지 않는다. */
export async function openMicrophone(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
}

/** 녹음 한 번 = MediaRecorder 하나 + 자기만의 버퍼. 이전 녹음의 조각이 섞이지 않는다. */
export class MediaRecorderAudioRecorder implements AudioRecorder {
  private current: { rec: MediaRecorder; chunks: Blob[]; startedAt: number } | null = null;

  constructor(private readonly stream: MediaStream) {}

  get isRecording() {
    return this.current?.rec.state === "recording";
  }

  start() {
    this.abort(); // 끝나지 않은 녹음이 있으면 버린다
    const mimeType = pickAudioMimeType();
    const rec = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    this.current = { rec, chunks, startedAt: performance.now() };
    rec.start(250);
  }

  stop(): Promise<Recording> {
    const cur = this.current;
    this.current = null;
    if (!cur || cur.rec.state === "inactive") return Promise.resolve({ blob: new Blob([]), durationSec: 0 });
    return new Promise((resolve) => {
      cur.rec.onstop = () => {
        const durationSec = (performance.now() - cur.startedAt) / 1000;
        resolve({ blob: new Blob(cur.chunks, { type: cur.rec.mimeType || "audio/webm" }), durationSec });
      };
      cur.rec.stop();
    });
  }

  abort() {
    const cur = this.current;
    this.current = null;
    if (cur && cur.rec.state !== "inactive") {
      cur.rec.ondataavailable = null;
      cur.rec.stop();
    }
  }
}

/**
 * Web Audio 로 소리 크기(RMS)를 재서 말한 구간을 기록한다.
 * 생각하며 "음…" 하는 짧은 소리도 말로 친다(침묵만 침묵으로 남긴다).
 */
export class WebAudioVoiceTracker implements VoiceActivityTracker {
  private readonly ctx: AudioContext;
  private readonly analyser: AnalyserNode;
  private readonly buf: Float32Array<ArrayBuffer>;
  private readonly acc = new SegmentAccumulator({ threshold: 0.035, hangoverMs: 450, minSegmentMs: 180 });
  private timer: number | null = null;
  private origin = 0;
  private current = 0;

  constructor(stream: MediaStream) {
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaStreamSource(stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    src.connect(this.analyser);
    this.buf = new Float32Array(this.analyser.fftSize);
    // 측정은 녹음과 별개로 항상 돌린다(마이크 확인 막대에도 쓴다).
    this.timer = window.setInterval(() => this.tick(), 50);
  }

  private tick() {
    this.analyser.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (const v of this.buf) sum += v * v;
    const rms = Math.sqrt(sum / this.buf.length);
    this.current = Math.min(1, rms * 6);
    if (this.acc.active) this.acc.push(performance.now() - this.origin, rms);
  }

  begin(originMs: number) {
    if (this.ctx.state === "suspended") void this.ctx.resume();
    this.origin = originMs;
    this.acc.reset();
    this.acc.active = true;
  }

  end() {
    return this.acc.finish(performance.now() - this.origin);
  }

  level() {
    return this.current;
  }

  dispose() {
    if (this.timer !== null) window.clearInterval(this.timer);
    void this.ctx.close();
  }
}

/** video 엘리먼트로 스트림을 재생해 두고, 필요할 때 한 장을 JPEG로 찍는다. */
export class VideoFrameSource implements FrameSource {
  private readonly video: HTMLVideoElement;
  private readonly canvas = document.createElement("canvas");

  constructor(readonly stream: MediaStream) {
    this.video = document.createElement("video");
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.srcObject = stream;
    void this.video.play().catch(() => undefined);
  }

  async capture(quality = 0.6, maxWidth = 960): Promise<Blob | null> {
    const { videoWidth: w, videoHeight: h } = this.video;
    if (!w || !h) return null;
    const scale = Math.min(1, maxWidth / w);
    this.canvas.width = Math.round(w * scale);
    this.canvas.height = Math.round(h * scale);
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(this.video, 0, 0, this.canvas.width, this.canvas.height);
    return new Promise((resolve) => this.canvas.toBlob((b) => resolve(b), "image/jpeg", quality));
  }

  stop() {
    this.stream.getTracks().forEach((t) => t.stop());
  }

  onEnded(cb: () => void) {
    this.stream.getVideoTracks().forEach((t) => t.addEventListener("ended", cb));
  }
}

/** 전체 화면 공유를 받는다. 창 하나만 고르면 surface 가 "window" 로 나온다. */
export async function openScreenShare(): Promise<{ source: VideoFrameSource; surface: string }> {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { displaySurface: "monitor", frameRate: 5 },
    audio: false,
  } as DisplayMediaStreamOptions);
  const track = stream.getVideoTracks()[0];
  const surface = (track?.getSettings() as MediaTrackSettings & { displaySurface?: string }).displaySurface ?? "unknown";
  return { source: new VideoFrameSource(stream), surface };
}

export async function openCamera(facing: "user" | "environment"): Promise<VideoFrameSource> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  });
  return new VideoFrameSource(stream);
}

// ── 전체 녹화(이슈 #10) ──────────────────────────────────

/** 앞에서부터 처음 되는 형식을 쓴다. 마지막 `video/mp4`는 Safari용. */
const VIDEO_TYPES = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
/** 조각 하나의 길이. */
export const RECORDING_TIMESLICE_MS = 4000;
/** 30명이 동시에 올린다: 이 값보다 올리지 않는다(카메라 기준 10분에 약 25MB). */
const CAMERA_VIDEO_BPS = 300_000;
const CAMERA_AUDIO_BPS = 32_000;
const SCREEN_VIDEO_BPS = 400_000;

export function pickVideoMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  return VIDEO_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
}

/** 이 브라우저가 카메라를 열고 조각 녹화를 할 수 있는지. */
export function canRecordVideo(): boolean {
  return typeof MediaRecorder !== "undefined" && typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function";
}

/**
 * 전체 녹화용 전면 카메라와 목소리. 해상도·프레임 수를 낮게 고정한다.
 * 답변 녹음도 이 스트림의 소리 트랙을 쓴다(`useExamMedia.requestMic(shared)`): 휴대폰에서 캡처를 두 번 열면
 * 아이폰 Safari가 앞의 트랙을 끊는 경우가 있어(WebKit 179363) 한 번만 연다. 그래서 소리 설정은 `openMicrophone`과 같다.
 */
export async function openRecordingCamera(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: "user" }, width: 640, height: 360, frameRate: 15 },
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
}

/** MediaRecorder 하나로 4초마다 조각을 내준다. 카메라는 목소리와 함께, 화면은 영상만 담는다. */
export class MediaRecorderChunkRecorder implements ChunkRecorder {
  private rec: MediaRecorder | null = null;

  constructor(
    private readonly stream: MediaStream,
    private readonly kind: ChunkRecorderKind,
  ) {}

  start(onChunk: (chunk: Blob) => void, onEnd: () => void) {
    if (this.rec) return;
    const mimeType = pickVideoMimeType();
    const bitrate: MediaRecorderOptions =
      this.kind === "camera" ? { videoBitsPerSecond: CAMERA_VIDEO_BPS, audioBitsPerSecond: CAMERA_AUDIO_BPS } : { videoBitsPerSecond: SCREEN_VIDEO_BPS };
    // 화면은 소리 없이: 화면 공유에 소리가 딸려 와도 영상 트랙만 넘긴다.
    const input = this.kind === "screen" ? new MediaStream(this.stream.getVideoTracks()) : this.stream;
    const rec = new MediaRecorder(input, mimeType ? { mimeType, ...bitrate } : bitrate);
    const fallbackType = (mimeType ?? "video/webm").split(";")[0] ?? "video/webm";
    rec.ondataavailable = (e) => {
      if (e.data.size === 0) return;
      // 형식이 비어 오는 브라우저가 있다: 올릴 때 Content-Type으로 쓰이므로 채워 둔다.
      onChunk(e.data.type ? e.data : new Blob([e.data], { type: rec.mimeType || fallbackType }));
    };
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      onEnd();
    };
    rec.onstop = end;
    rec.onerror = () => {
      if (rec.state !== "inactive") rec.stop();
      else end();
    };
    this.rec = rec;
    rec.start(RECORDING_TIMESLICE_MS);
  }

  stop() {
    const rec = this.rec;
    if (rec && rec.state !== "inactive") rec.stop();
  }
}
