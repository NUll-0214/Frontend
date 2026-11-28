import type { Assignment, RecordingSetting, Report, Session } from "./types";

/** 서버가 `recording`을 주지 않는 옛 응답에 채우는 값: 지금처럼 근거 사진만. */
export const DEFAULT_RECORDING: RecordingSetting = { mode: "evidence", sources: [], retention_days: 30 };

/** 아직 녹화 필드를 모르는 서버가 준 응답. 녹화 필드가 빠져 있을 수 있다. */
export type WithoutRecording<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;
export type RawAssignment = WithoutRecording<Assignment, "recording">;
export type RawSession = WithoutRecording<Session, "recording" | "recording_consent_at">;
export type RawReport = WithoutRecording<Report, "recordings_available">;

/** `recording`이 없거나 null이면 기본값을 채운다. 있으면 그대로 둔다. 과제 응답에 쓴다. */
export function withRecordingDefaults<T extends object>(
  raw: T & { recording?: RecordingSetting | null },
): Omit<T, "recording"> & { recording: RecordingSetting } {
  return { ...raw, recording: raw.recording ?? { ...DEFAULT_RECORDING, sources: [] } };
}

/** 세션 응답: `recording`은 기본값, `recording_consent_at`은 null로 채운다. */
export function withSessionRecordingDefaults(raw: RawSession): Session {
  return { ...withRecordingDefaults(raw), recording_consent_at: raw.recording_consent_at ?? null };
}

/** 리포트 응답: `recordings_available`이 없으면 false. */
export function withReportRecordingDefaults(raw: RawReport): Report {
  return { ...raw, recordings_available: raw.recordings_available ?? false };
}
