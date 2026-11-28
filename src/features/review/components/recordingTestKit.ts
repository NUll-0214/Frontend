import { vi } from "vitest";
import type { RecordingItem, RecordingMarker, SessionRecordings } from "@/domain/types";

/** 테스트 전용: 녹화 응답 픽스처와, jsdom에 없는 `<video>` 동작(currentTime·play·pause·load) 흉내. */

export const recItem = (source: "camera" | "screen", over: Partial<RecordingItem> = {}): RecordingItem => ({
  source,
  status: "ready",
  mime: "video/webm",
  duration_ms: 60_000,
  size_bytes: 1000,
  started_at: "2026-11-26T10:01:20Z",
  url: `/api/sessions/s1/recordings/${source}/media?v=1`,
  ...over,
});

export const recMarker = (at_ms: number, over: Partial<RecordingMarker> = {}): RecordingMarker => ({
  at_ms,
  source_offset_ms: { camera: at_ms },
  kind: "question",
  question_id: null,
  turn_id: null,
  label: `지점 ${at_ms}`,
  detail: null,
  ...over,
});

export const recordings = (over: Partial<SessionRecordings> = {}): SessionRecordings => ({
  session_id: "s1",
  mode: "full",
  consent_at: "2026-11-26T10:01:12Z",
  retention_until: "2026-12-26T10:12:40Z",
  items: [recItem("camera")],
  markers: [
    recMarker(12_000, { question_id: "q1", label: "질문 1" }),
    recMarker(25_000, { kind: "follow_up", question_id: "q1", label: "꼬리질문", detail: "꼬리질문의 속 설명" }),
    recMarker(31_000, { kind: "signal", question_id: "q1", label: "화면을 벗어남", detail: "답하는 동안 4초 동안 다른 창을 봤어요." }),
    recMarker(40_000, { question_id: "q2", label: "질문 2" }),
    recMarker(50_000, { kind: "tap", question_id: "q2", label: "손으로 답하기" }),
  ],
  ...over,
});

const state = new WeakMap<HTMLMediaElement, { time: number; paused: boolean; rate: number }>();
const of = (el: HTMLMediaElement) => {
  let s = state.get(el);
  if (!s) {
    s = { time: 0, paused: true, rate: 1 };
    state.set(el, s);
  }
  return s;
};

/** `<video>`를 흉내 낸다. 돌려주는 가짜 함수로 재생·멈춤·다시 불러오기가 불렸는지 본다. */
export function mockVideo() {
  const proto = HTMLMediaElement.prototype;
  const play = vi.fn(function (this: HTMLMediaElement) {
    of(this).paused = false;
    this.dispatchEvent(new Event("play"));
    return Promise.resolve();
  });
  const pause = vi.fn(function (this: HTMLMediaElement) {
    of(this).paused = true;
    this.dispatchEvent(new Event("pause"));
  });
  const load = vi.fn();
  Object.defineProperty(proto, "currentTime", {
    configurable: true,
    get(this: HTMLMediaElement) {
      return of(this).time;
    },
    set(this: HTMLMediaElement, v: number) {
      of(this).time = v;
    },
  });
  Object.defineProperty(proto, "paused", {
    configurable: true,
    get(this: HTMLMediaElement) {
      return of(this).paused;
    },
  });
  Object.defineProperty(proto, "playbackRate", {
    configurable: true,
    get(this: HTMLMediaElement) {
      return of(this).rate;
    },
    set(this: HTMLMediaElement, v: number) {
      of(this).rate = v;
    },
  });
  Object.defineProperty(proto, "play", { configurable: true, writable: true, value: play });
  Object.defineProperty(proto, "pause", { configurable: true, writable: true, value: pause });
  Object.defineProperty(proto, "load", { configurable: true, writable: true, value: load });
  return { play, pause, load };
}
