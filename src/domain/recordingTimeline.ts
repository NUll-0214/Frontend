import type { RecordingItem, RecordingMarker, RecordingSource } from "./types";

/**
 * 녹화 재생기(이슈 #11)의 시간 계산. 영상마다 시작 시각이 달라서
 * 지점의 위치는 늘 `source_offset_ms[그 영상]`으로 읽는다(밀리초).
 */

/** 영상 위치를 `0:12` 형태로. 한 시간이 넘으면 `1:02:03`. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/**
 * 영상 끝을 이만큼까지 넘는 지점은 영상 끝으로 본다. 서버는 영상이 끝난 뒤의 순간("응시 완료" 등)을 영상 끝에 맞추는데,
 * 지점의 위치와 영상 길이를 따로 반올림해서 몇 ms 어긋난다(예: 위치 408400, 길이 408390).
 */
export const END_SLACK_MS = 1000;

/**
 * 이 지점이 그 영상 안에 있으면 위치(ms), 없으면 null. 음수이거나 영상 길이를 1초 넘게 넘으면 녹화가 그 시점에 없었던 것이다.
 * 영상 끝을 조금(1초 이내) 넘는 값은 영상 끝으로 맞춘다.
 */
export function markerOffsetMs(marker: RecordingMarker, source: RecordingSource, durationMs: number | null): number | null {
  const at = marker.source_offset_ms[source];
  if (at === undefined || !Number.isFinite(at) || at < 0) return null;
  if (durationMs === null || at <= durationMs) return at;
  return at - durationMs <= END_SLACK_MS ? durationMs : null;
}

export interface TimelineRow {
  /** 목록 안에서 바뀌지 않는 이름(React key). */
  key: string;
  marker: RecordingMarker;
  /** 지금 영상에서의 위치. null이면 영상에 없는 지점(목록에는 흐리게, 눈금에서는 뺀다). */
  offsetMs: number | null;
}

/** 지점 목록: 시간순(`at_ms`), 같은 시각이면 서버가 준 순서. */
export function timelineRows(markers: RecordingMarker[], source: RecordingSource, durationMs: number | null): TimelineRow[] {
  return markers
    .map((marker, i) => ({ marker, i }))
    .sort((a, b) => a.marker.at_ms - b.marker.at_ms || a.i - b.i)
    .map(({ marker, i }) => ({ key: `${i}-${marker.kind}-${marker.at_ms}`, marker, offsetMs: markerOffsetMs(marker, source, durationMs) }));
}

/** 눈금의 가로 위치(0~100). 영상 길이를 모르면 눈금을 그리지 않는다(null). */
export function tickPercent(offsetMs: number, durationMs: number | null): number | null {
  if (durationMs === null || !(durationMs > 0)) return null;
  return Math.min(100, Math.max(0, (offsetMs / durationMs) * 100));
}

/** 지금 위치에 해당하는 줄: 이미 지나온 지점 가운데 가장 뒤의 것. 첫 지점 전이면 -1. */
export function activeRowIndex(rows: TimelineRow[], currentMs: number): number {
  let best = -1;
  let bestAt = -1;
  rows.forEach((r, i) => {
    if (r.offsetMs === null || r.offsetMs > currentMs) return;
    if (r.offsetMs >= bestAt) {
      best = i;
      bestAt = r.offsetMs;
    }
  });
  return best;
}

/** 앞 지점으로 갈 때, 지금 지점에서 이만큼 지났으면 그 지점의 처음으로 돌아간다(음악 재생기의 "이전 곡"과 같다). */
const BACK_GRACE_MS = 1500;

/** `[` / `]`: 앞·뒤 지점의 위치. 갈 곳이 없으면 null. */
export function adjacentOffsetMs(rows: TimelineRow[], currentMs: number, direction: -1 | 1): number | null {
  const offsets = rows.flatMap((r) => (r.offsetMs === null ? [] : [r.offsetMs])).sort((a, b) => a - b);
  if (direction === 1) return offsets.find((o) => o > currentMs + 250) ?? null;
  const before = offsets.filter((o) => o < currentMs - BACK_GRACE_MS);
  if (before.length > 0) return before[before.length - 1]!;
  // 첫 지점 바로 뒤라면 그 지점의 처음으로
  const here = offsets.filter((o) => o <= currentMs);
  return here.length > 0 ? here[here.length - 1]! : null;
}

/** 그 질문이 뜬 순간(첫 `question` 지점)의 위치. 이 영상에 없으면 null. */
export function questionOffsetMs(markers: RecordingMarker[], source: RecordingSource, questionId: string, durationMs: number | null): number | null {
  for (const r of timelineRows(markers, source, durationMs)) {
    if (r.marker.kind === "question" && r.marker.question_id === questionId && r.offsetMs !== null) return r.offsetMs;
  }
  return null;
}

/**
 * 탭(카메라 ↔ 화면)을 바꿀 때 같은 시각으로 맞춘다.
 * 가장 가까운 앞 지점의 `source_offset_ms[새 영상]` + 그 지점에서 흐른 시간.
 * 앞 지점이 없으면 두 영상에 모두 있는 첫 지점, 그것도 없으면 녹화를 시작한 시각의 차이로 맞춘다.
 */
export function switchSourceMs(
  markers: RecordingMarker[],
  items: RecordingItem[],
  from: RecordingSource,
  to: RecordingSource,
  currentMs: number,
): number {
  const target = items.find((i) => i.source === to);
  const clamp = (ms: number) => {
    const max = target?.duration_ms ?? null;
    return Math.max(0, max === null ? ms : Math.min(ms, max));
  };
  if (from === to) return clamp(currentMs);

  const both = markers
    .flatMap((m) => {
      const a = m.source_offset_ms[from];
      const b = m.source_offset_ms[to];
      return a === undefined || b === undefined ? [] : [{ a, b }];
    })
    .sort((x, y) => x.a - y.a);
  const passed = both.filter((p) => p.a <= currentMs);
  const base = passed.length > 0 ? passed[passed.length - 1]! : both[0];
  if (base) return clamp(base.b + (currentMs - base.a));

  const origin = items.find((i) => i.source === from);
  const startedFrom = origin ? Date.parse(origin.started_at) : NaN;
  const startedTo = target ? Date.parse(target.started_at) : NaN;
  if (Number.isFinite(startedFrom) && Number.isFinite(startedTo)) return clamp(currentMs + (startedFrom - startedTo));
  return clamp(currentMs);
}

/** 재생할 수 있는 영상이 하나도 없는 응답(근거 사진 방식이거나 영상이 없음). 이때는 버튼도 패널도 보이지 않는다. */
export function hasRecordings(mode: "evidence" | "full", items: RecordingItem[]): boolean {
  return mode === "full" && items.length > 0;
}
