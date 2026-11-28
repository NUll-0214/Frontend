import type { Services } from "@/services/ServicesContext";
import type { VoiceActivityTracker } from "@/services/media/ports";
import type { LiveTranscriber, Speaker } from "@/services/speech/liveSpeech";

/**
 * 가르치기 화면이 "말하고 듣는" 수단에 바라는 것.
 * 대본 재생, 브라우저 음성, (나중에) 실시간 음성 모델이 모두 이 모양으로 꽂힌다.
 */
export interface TeachDriver {
  readonly kind: "script" | "live";
  prepare(): Promise<void>;
  /** 쫑이가 말한다. 다 말하면 끝난다. */
  speak(text: string): Promise<void>;
  /** 학생의 말을 듣는다. onText에는 이번 단계에서 지금까지 한 말 전체가 온다. */
  listen(stepId: string, onText: (text: string) => void): void;
  stopListening(): void;
  /** 지금 말하는 쪽의 소리 크기(0~1). 띠와 쫑이의 귀가 이 값을 따른다. */
  level(): number;
  dispose(): void;
}

/** 말하는 것처럼 오르내리는 값(대본 재생, 그리고 쫑이 목소리처럼 마이크로 잴 수 없는 소리에 쓴다). */
function voiceLike(ms: number) {
  const wave = (period: number, shift: number) => 0.5 + 0.5 * Math.sin(ms / period + shift);
  // 음절(빠름)·어절(중간)·숨(느림) 세 겹으로 오르내린다
  return 0.14 + 0.8 * (0.4 * wave(230, 0) + 0.35 * wave(530, 1.7) + 0.25 * wave(97, 0.4)) * (0.55 + 0.45 * wave(1700, 2.1));
}

const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/** 정해 둔 대본을 사람이 말하는 속도로 흘려보낸다. 마이크 없이 흐름과 화면을 확인할 때 쓴다. */
export class ScriptDriver implements TeachDriver {
  readonly kind = "script" as const;
  private talkingUntil = 0;
  private quietFrom = 0;
  private quietUntil = 0;
  private token = 0;
  private timer: number | null = null;

  constructor(private readonly lines: Record<string, string>) {}

  async prepare() {}

  async speak(text: string) {
    const ms = 500 + text.length * 70;
    this.talkingUntil = performance.now() + ms;
    await wait(ms + 350);
  }

  listen(stepId: string, onText: (text: string) => void) {
    this.stopListening();
    const line = this.lines[stepId];
    if (!line) return;
    const mine = ++this.token;
    let i = 0;
    const tick = () => {
      if (mine !== this.token) return;
      i++;
      onText(line.slice(0, i));
      if (i >= line.length) return;
      // "…"에서는 머뭇거린다
      const pause = line[i - 1] === "…" ? 650 : line[i - 1] === "," || line[i - 1] === "." ? 260 : 0;
      const now = performance.now();
      if (pause) {
        this.quietFrom = now;
        this.quietUntil = now + pause;
      }
      this.talkingUntil = now + pause + 180;
      this.timer = window.setTimeout(tick, 62 + pause);
    };
    this.timer = window.setTimeout(tick, 650);
  }

  stopListening() {
    this.token++;
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
    this.talkingUntil = 0;
  }

  level() {
    const now = performance.now();
    if (now > this.talkingUntil) return 0;
    if (now >= this.quietFrom && now < this.quietUntil) return 0.02;
    return voiceLike(now);
  }

  dispose() {
    this.stopListening();
  }
}

/** 실제 마이크 + 브라우저 음성 인식·합성. 키 없이 돌아간다. */
export class LiveDriver implements TeachDriver {
  readonly kind = "live" as const;
  private stream: MediaStream | null = null;
  private tracker: VoiceActivityTracker | null = null;
  private readonly transcriber: LiveTranscriber;
  private readonly speaker: Speaker;
  private speaking = false;

  constructor(private readonly services: Services) {
    this.transcriber = services.createTranscriber();
    this.speaker = services.createSpeaker();
  }

  get supported() {
    return this.transcriber.supported;
  }

  async prepare() {
    this.stream = await this.services.media.openMicrophone();
    this.tracker = this.services.media.createVoiceTracker(this.stream);
    this.tracker.begin(performance.now());
  }

  async speak(text: string) {
    // 쫑이 목소리를 학생 말로 알아듣지 않도록, 말하는 동안에는 듣지 않는다
    this.transcriber.stop();
    this.speaking = true;
    try {
      await this.speaker.speak(text);
    } finally {
      this.speaking = false;
    }
  }

  listen(_stepId: string, onText: (text: string) => void) {
    this.transcriber.start(onText);
  }

  stopListening() {
    this.transcriber.stop();
  }

  level() {
    if (this.speaking) return voiceLike(performance.now());
    return this.tracker?.level() ?? 0;
  }

  dispose() {
    this.transcriber.stop();
    this.speaker.cancel();
    this.tracker?.dispose();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.tracker = null;
  }
}
