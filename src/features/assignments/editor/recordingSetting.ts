import { DEFAULT_RECORDING } from "@/domain/recording";
import type { ExamMode, RecordingMode, RecordingSetting, RecordingSource } from "@/domain/types";

/** 보관 기간으로 고를 수 있는 날짜(일). 기본은 30일. */
export const RETENTION_DAYS = [7, 30, 90] as const;

/** 화면 녹화는 "PC + 측면 휴대폰"에서만 된다. */
export function screenAllowed(examMode: ExamMode): boolean {
  return examMode === "pc_side_camera";
}

/** 편집기를 열 때의 값: 고치기면 과제의 값, 새로 만들면 근거 사진만. 원본 배열을 같이 쓰지 않는다. */
export function initialRecording(saved?: RecordingSetting | null): RecordingSetting {
  const from = saved ?? DEFAULT_RECORDING;
  return { mode: from.mode, sources: [...from.sources], retention_days: from.retention_days };
}

/** 응시 방식이 바뀌었을 때: 화면 녹화가 안 되는 방식이면 `screen`을 뺀다. 바뀔 게 없으면 같은 객체를 돌려준다. */
export function recordingForExamMode(recording: RecordingSetting, examMode: ExamMode): RecordingSetting {
  if (screenAllowed(examMode) || !recording.sources.includes("screen")) return recording;
  return { ...recording, sources: recording.sources.filter((x) => x !== "screen") };
}

/** 기록 방식을 고른다. 고른 화면·보관 기간은 그대로 둔다(되돌렸을 때 다시 보이게). */
export function withRecordingMode(recording: RecordingSetting, mode: RecordingMode): RecordingSetting {
  return recording.mode === mode ? recording : { ...recording, mode };
}

/** "화면" 체크를 켜거나 끈다. 화면 녹화가 안 되는 응시 방식에서는 켜지지 않는다. */
export function withScreen(recording: RecordingSetting, on: boolean, examMode: ExamMode): RecordingSetting {
  const rest = recording.sources.filter((x) => x !== "screen");
  return { ...recording, sources: on && screenAllowed(examMode) ? [...rest, "screen"] : rest };
}

export function withRetention(recording: RecordingSetting, days: number): RecordingSetting {
  return { ...recording, retention_days: days };
}

/** 지금 "화면"이 켜져 있는지(전체 녹화이고, 되는 응시 방식이고, 골랐을 때). */
export function screenOn(recording: RecordingSetting, examMode: ExamMode): boolean {
  return recording.mode === "full" && screenAllowed(examMode) && recording.sources.includes("screen");
}

/**
 * 저장할 때 서버로 보내는 값.
 * 근거 사진만이면 `sources`는 비우고, 전체 녹화면 `camera`는 항상 넣고 `screen`은 되는 응시 방식에서 골랐을 때만 넣는다.
 */
export function recordingInput(recording: RecordingSetting, examMode: ExamMode): RecordingSetting {
  if (recording.mode !== "full") return { mode: "evidence", sources: [], retention_days: recording.retention_days };
  const sources: RecordingSource[] = screenOn(recording, examMode) ? ["camera", "screen"] : ["camera"];
  return { mode: "full", sources, retention_days: recording.retention_days };
}

/** 보관 기간 선택지. 과제에 이미 다른 날짜가 저장돼 있으면 그 값도 고를 수 있게 끼워 넣는다(열기만 해도 바뀌지 않게). */
export function retentionChoices(current: number): number[] {
  const base: number[] = [...RETENTION_DAYS];
  return base.includes(current) ? base : [...base, current].sort((a, b) => a - b);
}
