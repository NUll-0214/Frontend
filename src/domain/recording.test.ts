import { describe, expect, it } from "vitest";
import { session } from "@/test/fixtures";
import { DEFAULT_RECORDING, withRecordingDefaults, withReportRecordingDefaults, withSessionRecordingDefaults, type RawReport, type RawSession } from "./recording";
import type { RecordingSetting } from "./types";

const full: RecordingSetting = { mode: "full", sources: ["camera", "screen"], retention_days: 90 };

function oldSession(): RawSession {
  const { recording: _recording, recording_consent_at: _consent, ...rest } = session();
  return rest;
}

describe("녹화 기본값 채우기", () => {
  it("기본값은 근거 사진만·소스 없음·30일이다", () => {
    expect(DEFAULT_RECORDING).toEqual({ mode: "evidence", sources: [], retention_days: 30 });
  });

  it("recording이 없으면 기본값을 채운다", () => {
    expect(withRecordingDefaults({ id: "a1" })).toEqual({ id: "a1", recording: DEFAULT_RECORDING });
  });

  it("recording이 null이어도 기본값을 채운다", () => {
    expect(withRecordingDefaults({ id: "a1", recording: null }).recording).toEqual(DEFAULT_RECORDING);
  });

  it("recording이 있으면 그대로 둔다", () => {
    expect(withRecordingDefaults({ id: "a1", recording: full }).recording).toBe(full);
  });

  it("채운 기본값을 고쳐도 DEFAULT_RECORDING은 바뀌지 않는다", () => {
    withRecordingDefaults({ id: "a1" }).recording.sources.push("camera");
    expect(DEFAULT_RECORDING.sources).toEqual([]);
  });

  it("옛 세션 응답에는 recording 기본값과 recording_consent_at null을 채운다", () => {
    const filled = withSessionRecordingDefaults(oldSession());
    expect(filled.recording).toEqual(DEFAULT_RECORDING);
    expect(filled.recording_consent_at).toBeNull();
    expect(filled.id).toBe("s1");
  });

  it("세션 응답에 녹화 설정과 동의 시각이 있으면 그대로 둔다", () => {
    const filled = withSessionRecordingDefaults({ ...oldSession(), recording: full, recording_consent_at: "2026-11-26T10:01:12Z" });
    expect(filled.recording).toBe(full);
    expect(filled.recording_consent_at).toBe("2026-11-26T10:01:12Z");
  });

  it("옛 리포트 응답에는 recordings_available false를 채우고, 있으면 그대로 둔다", () => {
    const raw = { session_id: "s1" } as RawReport;
    expect(withReportRecordingDefaults(raw).recordings_available).toBe(false);
    expect(withReportRecordingDefaults({ ...raw, recordings_available: true }).recordings_available).toBe(true);
  });
});
