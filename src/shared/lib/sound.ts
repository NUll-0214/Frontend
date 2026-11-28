/**
 * 응시 화면 효과음. 파일 없이 Web Audio로 짧은 음을 만든다(가볍고, 어느 기기에서나 같은 소리).
 * 브라우저는 사용자가 한 번 누른 뒤에야 소리를 내므로, 마이크 켜기 버튼에서 unlock()을 부른다.
 */
export type Cue = "question" | "rec" | "stop" | "warn" | "pop" | "select" | "complete";

const KEY = "seolmyeong.sound";
let ctx: AudioContext | null = null;

export function soundEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundEnabled(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* 저장할 수 없으면 이번 화면에서만 */
  }
  window.dispatchEvent(new Event("seolmyeong-sound"));
}

export function unlockSound() {
  const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!C) return;
  ctx ??= new C();
  if (ctx.state === "suspended") void ctx.resume();
}

/** 음 하나: 주파수(Hz), 시작(초), 길이(초), 크기 */
function tone(freq: number, at: number, dur: number, gain = 0.16, type: OscillatorType = "sine") {
  if (!ctx) return;
  const t0 = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

const CUES: Record<Cue, () => void> = {
  // 질문이 떴다: 맑게 올라가는 두 음("띠링")
  question: () => (tone(880, 0, 0.18, 0.14), tone(1318.5, 0.11, 0.32, 0.14)),
  // 녹음 시작: 짧고 낮은 확인음
  rec: () => tone(660, 0, 0.12, 0.12, "triangle"),
  // 다 말했다: 내려가는 두 음
  stop: () => (tone(987.8, 0, 0.14, 0.12), tone(659.3, 0.1, 0.26, 0.12)),
  // 남은 시간이 적다: 부드러운 똑
  warn: () => tone(523.3, 0, 0.09, 0.1, "triangle"),
  // 끼어들기: 톡
  pop: () => (tone(1174.7, 0, 0.08, 0.12), tone(1568, 0.06, 0.14, 0.1)),
  // 손으로 골랐다
  select: () => tone(1046.5, 0, 0.12, 0.12),
  // 다 끝났다: 세 음 아르페지오
  complete: () => (tone(784, 0, 0.18, 0.12), tone(987.8, 0.12, 0.18, 0.12), tone(1318.5, 0.24, 0.42, 0.13)),
};

export function play(cue: Cue) {
  if (!soundEnabled() || !ctx || ctx.state !== "running") return;
  try {
    CUES[cue]();
  } catch {
    /* 소리는 없어도 시험은 계속된다 */
  }
}
