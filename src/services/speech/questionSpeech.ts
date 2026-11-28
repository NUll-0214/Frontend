/**
 * 면접관이 질문을 소리 내어 읽는다(서버가 만든 MP3). 화면은 이 포트만 알고, 브라우저 오디오는 어댑터에만 있다.
 * 브라우저 `speechSynthesis`로 대신 읽지 않는다(목소리·발음이 기기마다 다르다). 소리가 없으면 글로만 간다.
 */

/**
 * 재생이 끝난 이유.
 * - `ended`: 끝까지 읽었다.
 * - `overrun`: 읽기 시작했지만 끝났다는 신호가 제때 오지 않아 멈췄다(읽은 것으로 친다).
 * - `failed`: 소리를 받지 못했다(404 `SPEECH_NOT_AVAILABLE`, 네트워크·디코딩 오류).
 * - `blocked`: 브라우저가 자동 재생을 막았다.
 * - `no_start`: 정한 시간 안에 소리가 나오기 시작하지 않았다.
 * - `stopped`: 화면이 멈추게 했다(건너뛰기, 소리 끄기, 화면을 떠남).
 */
export type SpeechOutcome = "ended" | "overrun" | "failed" | "blocked" | "no_start" | "stopped";

export interface SpeechPlayback {
  /** 딱 한 번, 위 이유 가운데 하나로 끝난다. 실패해도 거절하지 않는다(읽기 실패는 시험을 막지 않는다). */
  readonly done: Promise<SpeechOutcome>;
  stop(): void;
  /** 지금 나오는 소리의 크기(0~1). 알 수 없으면 0. 쫑이의 입이 움직이는 데 쓴다. */
  level(): number;
}

export interface SpeechPlayOptions {
  /** 이 안에 소리가 나오기 시작하지 않으면 `no_start`. */
  startTimeoutMs: number;
  /** 소리가 나오기 시작한 뒤 `ended`를 기다리는 상한(ms). 인자는 소리 파일이 말해 주는 길이(초, 모르면 NaN). */
  endGuardMs: (elementDurationSec: number) => number;
  /** 소리가 실제로 나오기 시작한 순간. */
  onStart?: () => void;
}

export interface QuestionSpeaker {
  /** 사용자가 누른 동작 안에서 한 번 부른다(iOS는 누른 뒤에야 소리를 낸다). 여러 번 불러도 된다. */
  unlock(): void;
  /** 곧 읽을 소리를 미리 받아 둔다. 실패해도 조용히 넘어간다. */
  preload(url: string): void;
  /** 한 번에 하나만 읽는다. 읽는 중에 다시 부르면 앞의 것은 `stopped`로 끝난다. */
  play(url: string, opts: SpeechPlayOptions): SpeechPlayback;
}

/** 소리를 내지 않는 읽어 주기. 읽으라고 하면 곧바로 못 읽었다고 답해, 화면이 글로만 진행하게 한다. */
export const SILENT_QUESTION_SPEAKER: QuestionSpeaker = {
  unlock: () => undefined,
  preload: () => undefined,
  play: () => ({ done: Promise.resolve<SpeechOutcome>("failed"), stop: () => undefined, level: () => 0 }),
};

/** 0.05초짜리 무음(WAV). 누른 동작 안에서 이것을 한 번 틀어 두면 그 뒤로는 누르지 않아도 소리가 난다. */
const SILENCE =
  "data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA";

/** 소리 크기 표본 간격(ms). */
const ENVELOPE_STEP_MS = 50;

/**
 * `<audio>` 하나로 읽는다. 엘리먼트를 하나만 두고 계속 다시 쓰는 까닭: iOS는 누른 동작 안에서 `play()`를 한 번
 * 불러 본 엘리먼트만 그 뒤로 스스로 소리를 낼 수 있다.
 */
export class HtmlAudioQuestionSpeaker implements QuestionSpeaker {
  private el: HTMLAudioElement | null = null;
  private current: { stop(): void } | null = null;
  private unlocked = false;
  private readonly warm = new Map<string, HTMLAudioElement>();
  private readonly envelopes = new Map<string, Promise<Float32Array | null>>();

  /** @param resolve 서버가 준 주소를 실제로 열 주소로 바꾼다(`api.assetUrl`). 개발 프록시·토큰 처리가 한 곳에 모인다. */
  constructor(private readonly resolve: (url: string) => string = (url) => url) {}

  private element(): HTMLAudioElement {
    if (!this.el) {
      this.el = new Audio();
      this.el.preload = "auto";
    }
    return this.el;
  }

  unlock() {
    if (this.unlocked || this.current || typeof Audio === "undefined") return;
    const el = this.element();
    try {
      el.src = SILENCE;
      void el
        .play()
        .then(() => {
          this.unlocked = true;
          if (!this.current) el.pause();
        })
        .catch(() => undefined); // 아직 못 풀었다: 다음 누름에서 다시 해 본다
    } catch {
      /* 소리는 없어도 시험은 계속된다 */
    }
  }

  preload(url: string) {
    const src = this.resolve(url);
    if (this.warm.has(src) || typeof Audio === "undefined") return;
    try {
      const a = new Audio();
      a.preload = "auto";
      a.src = src;
      a.load();
      this.warm.set(src, a); // 다 받을 때까지 붙잡아 둔다(브라우저 캐시에 남는다)
    } catch {
      /* 미리 받기는 덤이다 */
    }
  }

  play(url: string, opts: SpeechPlayOptions): SpeechPlayback {
    this.current?.stop();
    const src = this.resolve(url);
    let settled = false;
    let started = false;
    let envelope: Float32Array | null = null;
    let endGuard: number | null = null;
    let finish: (outcome: SpeechOutcome) => void = () => undefined;
    if (typeof Audio === "undefined") return { done: Promise.resolve<SpeechOutcome>("failed"), stop: () => undefined, level: () => 0 };
    const el = this.element();

    const done = new Promise<SpeechOutcome>((resolveDone) => {
      const startGuard = window.setTimeout(() => finish("no_start"), opts.startTimeoutMs);
      const onPlaying = () => {
        if (settled || started) return; // 버퍼가 비었다가 다시 이어질 때도 온다
        started = true;
        window.clearTimeout(startGuard);
        endGuard = window.setTimeout(() => finish("overrun"), opts.endGuardMs(el.duration));
        opts.onStart?.();
        void this.envelope(src).then((e) => (envelope = e));
      };
      const onEnded = () => finish("ended");
      const onError = () => finish("failed");
      finish = (outcome) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(startGuard);
        if (endGuard !== null) window.clearTimeout(endGuard);
        el.removeEventListener("playing", onPlaying);
        el.removeEventListener("ended", onEnded);
        el.removeEventListener("error", onError);
        if (outcome !== "ended") el.pause();
        if (this.current === handle) this.current = null;
        this.warm.delete(src);
        resolveDone(outcome);
      };
      el.addEventListener("playing", onPlaying);
      el.addEventListener("ended", onEnded);
      el.addEventListener("error", onError);
    });

    const handle = { stop: () => finish("stopped") };
    this.current = handle;
    try {
      el.src = src; // 같은 주소여도 처음부터 다시 받는다
      el.play().catch((e: unknown) => {
        const name = e instanceof DOMException ? e.name : "";
        if (name === "AbortError") return; // 우리가 멈췄거나 다른 소리로 바꿨다: 이미 끝난 재생이다
        finish(name === "NotAllowedError" ? "blocked" : "failed");
      });
    } catch {
      finish("failed");
    }

    return {
      done,
      stop: handle.stop,
      level: () => {
        if (settled || !started || !envelope) return 0;
        return envelope[Math.floor((el.currentTime * 1000) / ENVELOPE_STEP_MS)] ?? 0;
      },
    };
  }

  /**
   * 같은 소리를 한 번 더 받아(브라우저 캐시) 구간별 크기를 재 둔다. 재생 경로와 따로라서 실패해도 소리에는 영향이 없다.
   */
  private envelope(src: string): Promise<Float32Array | null> {
    let cached = this.envelopes.get(src);
    if (!cached) {
      cached = measureEnvelope(src).catch(() => null);
      this.envelopes.set(src, cached);
    }
    return cached;
  }
}

async function measureEnvelope(src: string): Promise<Float32Array | null> {
  const Offline =
    window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  if (!Offline) return null;
  const res = await fetch(src);
  if (!res.ok) return null;
  const audio = await new Offline(1, 1, 22050).decodeAudioData(await res.arrayBuffer());
  const data = audio.getChannelData(0);
  const step = Math.max(1, Math.round((audio.sampleRate * ENVELOPE_STEP_MS) / 1000));
  const out = new Float32Array(Math.ceil(data.length / step));
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    const end = Math.min(data.length, (i + 1) * step);
    for (let j = i * step; j < end; j++) sum += data[j]! * data[j]!;
    // 마이크 소리 크기(`WebAudioVoiceTracker.level`)와 같은 눈금: RMS × 6, 1에서 자른다.
    out[i] = Math.min(1, Math.sqrt(sum / Math.max(1, end - i * step)) * 6);
  }
  return out;
}
