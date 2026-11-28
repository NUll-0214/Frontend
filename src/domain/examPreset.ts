import type { ExamMode, RecordingSetting } from "./types";

/**
 * 교수님이 고르는 응시 방식 카드. 저장 값(`exam_mode` + `recording`)의 조합에 화면에서만 붙인 이름이다.
 * "휴대폰 하나로"(`phone_camera`)는 서버에 따로 있는 값이 아니라 음성만 + 전체 녹화(카메라만)다.
 */
export type ExamPreset = ExamMode | "phone_camera";

export const EXAM_PRESET_LABEL: Record<ExamPreset, string> = {
  voice_only: "음성만",
  classroom: "강의실에서 함께",
  pc_side_camera: "PC + 측면 휴대폰",
  phone_camera: "휴대폰 하나로",
};

/** 음성만 + 전체 녹화(카메라만)면 "휴대폰 하나로"로 보여 준다. 음성만에서는 화면을 녹화할 수 없어 카메라만 남는다. */
export function examPresetOf(examMode: ExamMode, recording: RecordingSetting): ExamPreset {
  return examMode === "voice_only" && recording.mode === "full" ? "phone_camera" : examMode;
}

/**
 * 카드를 골랐을 때 저장할 값.
 * - 휴대폰 하나로 → 음성만 + 전체 녹화(카메라만). 보관 기간은 그대로 둔다.
 * - 음성만 → 녹화를 근거 사진만으로 되돌린다(전체 녹화로 두면 같은 값이 "휴대폰 하나로"로 보인다).
 * - 나머지는 녹화 설정을 그대로 둔다(화면 녹화를 빼는 규칙은 `recordingForExamMode`가 맡는다).
 */
export function applyExamPreset(preset: ExamPreset, recording: RecordingSetting): { examMode: ExamMode; recording: RecordingSetting } {
  if (preset === "phone_camera") return { examMode: "voice_only", recording: { mode: "full", sources: ["camera"], retention_days: recording.retention_days } };
  if (preset === "voice_only") return { examMode: "voice_only", recording: recording.mode === "evidence" ? recording : { ...recording, mode: "evidence" } };
  return { examMode: preset, recording };
}
