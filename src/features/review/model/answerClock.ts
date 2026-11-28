import type { RecordingMarker, RecordingSource, ReportAttempt, ReportItem, ReportTurn, Signal } from "@/domain/types";
import { markerOffsetMs } from "@/domain/recordingTimeline";

/**
 * "학생의 답" 재생기의 시계(프론트 #26). 한 질문의 턴(본 답·꼬리 답)을 한 줄 시간 위에 놓는다.
 *
 * - 녹화(camera·screen): 시계 = 그 영상의 위치(ms). 턴이 시작한 곳은 녹화 지점(markers)의 위치로 읽는다.
 * - 소리만(audio): 시계 = 이 질문 안의 시간. 턴의 녹음을 차례로 이어 붙인 것처럼 센다(턴 사이 틈 없음).
 *
 * 턴의 `timeline`은 질문이 뜬 순간(`shown_at_ms`)부터의 ms다. 문장 단위 시각은 없으므로,
 * 인용의 자리는 받아쓴 글에서의 위치를 말한 구간에 비례해 어림한다(못 찾으면 그 턴의 말 시작).
 */

export type PlayMode = RecordingSource | "audio";

export interface ClockTurn {
  turn: ReportTurn;
  /** 점수에 들어간 녹음(없으면 마지막 녹음). 답하지 않았으면 null. */
  attempt: ReportAttempt | null;
  /** "본 답" · "꼬리 답" · "꼬리 답 2". */
  name: string;
  /** 질문(꼬리질문)이 뜬 순간. */
  startMs: number;
  /** 녹음이 시작된 순간(녹음 파일의 0초). */
  answerMs: number;
  /** 첫 말 시작(없으면 녹음 시작). */
  speechMs: number;
  endMs: number;
  /** 말한 구간. */
  speech: Array<[number, number]>;
  /** 면접관이 끼어든 순간. */
  interjections: Array<{ id: string; atMs: number }>;
}

export interface AnswerClock {
  mode: PlayMode;
  originMs: number;
  endMs: number;
  turns: ClockTurn[];
  /** 손으로 답하기 지점(녹화에만). */
  tapMs: number | null;
}

/** 턴 하나의 길이를 재는 데 쓰는 녹음. */
function countedAttempt(turn: ReportTurn): ReportAttempt | null {
  return turn.attempts.find((a) => a.is_counted) ?? turn.attempts.at(-1) ?? null;
}

/** 질문이 뜬 순간부터의 상대 시간으로 맞춘 턴 하나(시작 0). */
function relativeTurn(turn: ReportTurn) {
  const a = countedAttempt(turn);
  const t = a?.timeline;
  const base = t?.shown_at_ms ?? 0;
  const rel = (ms: number) => Math.max(0, ms - base);
  const answer = t?.record_started_ms != null ? rel(t.record_started_ms) : 0;
  const speech = (t?.speech_segments ?? []).map(([s, e]) => [rel(s), rel(e)] as [number, number]);
  const end = Math.max(t?.end_ms != null ? rel(t.end_ms) : 0, a ? answer + a.duration_sec * 1000 : 0, speech.at(-1)?.[1] ?? 0, 1000);
  const onset = t?.speech_onset_ms != null ? rel(t.speech_onset_ms) : (speech[0]?.[0] ?? answer);
  return {
    attempt: a,
    answer,
    onset: Math.max(answer, onset),
    end,
    speech,
    interjections: (t?.interjections_shown ?? []).map((x) => ({ id: x.id, atMs: rel(x.at_ms) })),
  };
}

function turnNames(turns: readonly ReportTurn[]): string[] {
  const follows = turns.filter((t) => t.kind === "follow_up").length;
  let k = 0;
  return turns.map((t) => {
    if (t.kind === "main") return "본 답";
    k += 1;
    return follows > 1 ? `꼬리 답 ${k}` : "꼬리 답";
  });
}

/**
 * 한 질문의 시계. 녹화 모드인데 이 질문이 영상에 없으면(지점이 없음) null.
 * `durationMs`는 그 영상의 길이(모르면 null).
 */
export function buildClock(
  item: Pick<ReportItem, "question_id" | "turns">,
  mode: PlayMode,
  markers: readonly RecordingMarker[] = [],
  durationMs: number | null = null,
): AnswerClock | null {
  const names = turnNames(item.turns);
  const rel = item.turns.map(relativeTurn);

  let starts: number[];
  let tapMs: number | null = null;
  if (mode === "audio") {
    let at = 0;
    starts = rel.map((r) => {
      const s = at;
      at += r.end;
      return s;
    });
  } else {
    const mine = markers
      .map((m) => ({ m, at: markerOffsetMs(m, mode, durationMs) }))
      .filter((x): x is { m: RecordingMarker; at: number } => x.at !== null && x.m.question_id === item.question_id)
      .sort((a, b) => a.at - b.at);
    const main = mine.find((x) => x.m.kind === "question")?.at ?? null;
    if (main === null) return null;
    const follows = mine.filter((x) => x.m.kind === "follow_up");
    tapMs = mine.find((x) => x.m.kind === "tap")?.at ?? null;
    let k = 0;
    let prevEnd = main;
    starts = item.turns.map((t, i) => {
      const byId = mine.find((x) => x.m.turn_id === t.id && (x.m.kind === "question" || x.m.kind === "follow_up"))?.at;
      let s: number;
      if (byId !== undefined) s = byId;
      else if (t.kind === "main") s = main;
      else s = follows[k]?.at ?? prevEnd;
      if (t.kind === "follow_up") k += 1;
      prevEnd = s + rel[i]!.end;
      return s;
    });
  }

  const turns: ClockTurn[] = item.turns.map((turn, i) => {
    const r = rel[i]!;
    const s = starts[i]!;
    return {
      turn,
      attempt: r.attempt,
      name: names[i]!,
      startMs: s,
      answerMs: s + r.answer,
      speechMs: s + r.onset,
      endMs: s + r.end,
      speech: r.speech.map(([a, b]) => [s + a, s + b] as [number, number]),
      interjections: r.interjections.map((x) => ({ id: x.id, atMs: s + x.atMs })),
    };
  });
  const originMs = turns[0]?.startMs ?? 0;
  const endMs = Math.max(originMs + 1000, ...turns.map((t) => t.endMs), tapMs !== null ? tapMs + 2000 : 0);
  return { mode, originMs, endMs, turns, tapMs };
}

/** 시계 위 위치를 줄의 가로 자리(0~100)로. */
export function clockPercent(clock: AnswerClock, ms: number): number {
  const span = clock.endMs - clock.originMs;
  return span > 0 ? Math.min(100, Math.max(0, ((ms - clock.originMs) / span) * 100)) : 0;
}

/** 그 턴의 말 시작. */
export function turnAt(clock: AnswerClock, turnId: string | null): number | null {
  if (!turnId) return null;
  return clock.turns.find((t) => t.turn.id === turnId)?.speechMs ?? null;
}

/** 그 턴의 질문이 뜬 순간("물은 곳"). */
export function promptAt(clock: AnswerClock, turnId: string | null): number | null {
  if (!turnId) return null;
  return clock.turns.find((t) => t.turn.id === turnId)?.startMs ?? null;
}

/** 거슬러 올라갈 여유: 인용의 어림 자리보다 조금 앞에서 시작한다. */
const LEAD_MS = 800;

/**
 * 그 턴의 답 안에서 인용이 나온 자리(어림). 받아쓴 글에서의 위치를 말한 구간의 길이에 비례해 옮긴다.
 * 인용을 찾지 못하거나 말한 구간이 없으면 그 턴의 말 시작.
 */
export function quoteAt(clock: AnswerClock, turnId: string | null, quote: string | null): number | null {
  const t = clock.turns.find((x) => x.turn.id === turnId);
  if (!t) return null;
  const text = t.attempt?.transcript ?? "";
  const bare = (quote ?? "").replace(/^["“”']|["“”']$/g, "").trim();
  const idx = bare ? text.indexOf(bare) : -1;
  const total = t.speech.reduce((sum, [a, b]) => sum + Math.max(0, b - a), 0);
  if (idx <= 0 || total <= 0 || text.length === 0) return t.speechMs;
  let left = (idx / text.length) * total;
  for (const [a, b] of t.speech) {
    const len = Math.max(0, b - a);
    if (left <= len) return Math.max(t.speechMs, a + left - LEAD_MS);
    left -= len;
  }
  return t.speechMs;
}

/**
 * 확인 신호가 난 순간. 녹화면 같은 신호 지점(같은 턴·같은 문구)을 먼저 본다.
 * 아니면 끼어들기 뒤 멈춤은 끼어든 순간, 그 밖의 턴 신호는 그 턴의 말 시작, 손으로 답하기 신호는 그 지점(녹화에만).
 */
export function signalAt(clock: AnswerClock, signal: Signal, markers: readonly RecordingMarker[] = [], durationMs: number | null = null): number | null {
  if (clock.mode !== "audio") {
    const m = markers.find((x) => x.kind === "signal" && x.turn_id === signal.turn_id && x.label === signal.label_ko);
    const at = m ? markerOffsetMs(m, clock.mode, durationMs) : null;
    if (at !== null && at >= clock.originMs && at <= clock.endMs) return at;
  }
  if (signal.turn_id) {
    const t = clock.turns.find((x) => x.turn.id === signal.turn_id);
    if (!t) return null;
    if (signal.code.includes("interjection") && t.interjections[0]) return t.interjections[0].atMs;
    return t.speechMs;
  }
  if (signal.code.startsWith("tap")) return clock.tapMs;
  return null;
}

/** 소리만 모드에서 시계 위치를 녹음 하나와 그 안의 초로 바꾼다. 녹음이 없으면 null. */
export function audioTarget(clock: AnswerClock, ms: number): { url: string; turnId: string; sec: number } | null {
  const turns = clock.turns.filter((t) => t.attempt?.audio_url);
  if (turns.length === 0) return null;
  const t = [...turns].reverse().find((x) => x.startMs <= ms) ?? turns[0]!;
  return { url: t.attempt!.audio_url!, turnId: t.turn.id, sec: Math.max(0, ms - t.answerMs) / 1000 };
}

/** 소리만 모드에서 지금 녹음의 재생 위치를 시계 위치로. */
export function audioClockMs(clock: AnswerClock, turnId: string, sec: number): number | null {
  const t = clock.turns.find((x) => x.turn.id === turnId);
  return t ? t.answerMs + sec * 1000 : null;
}
