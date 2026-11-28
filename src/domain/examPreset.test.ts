import { describe, expect, it } from "vitest";
import type { RecordingSetting } from "./types";
import { EXAM_PRESET_LABEL, applyExamPreset, examPresetOf } from "./examPreset";

const evidence: RecordingSetting = { mode: "evidence", sources: [], retention_days: 30 };
const full = (sources: RecordingSetting["sources"] = ["camera"], retention_days = 30): RecordingSetting => ({ mode: "full", sources, retention_days });

describe("examPresetOf: 저장 값으로 어느 카드인지", () => {
  it("음성만 + 전체 녹화는 '휴대폰 하나로'", () => {
    expect(examPresetOf("voice_only", full())).toBe("phone_camera");
    // 예전에 만든 과제(음성만 + 전체 녹화)도 같은 값이라 같은 카드로 보인다.
    expect(examPresetOf("voice_only", full(["camera"], 90))).toBe("phone_camera");
  });

  it("음성만 + 근거 사진만은 '음성만'", () => {
    expect(examPresetOf("voice_only", evidence)).toBe("voice_only");
  });

  it("다른 응시 방식은 녹화 설정과 상관없이 그 방식 그대로", () => {
    expect(examPresetOf("pc_side_camera", full(["camera", "screen"]))).toBe("pc_side_camera");
    expect(examPresetOf("pc_side_camera", evidence)).toBe("pc_side_camera");
    expect(examPresetOf("classroom", full())).toBe("classroom");
    expect(examPresetOf("classroom", evidence)).toBe("classroom");
  });
});

describe("applyExamPreset: 카드를 골랐을 때 저장할 값", () => {
  it("'휴대폰 하나로'는 음성만 + 전체 녹화(카메라만)이고 보관 기간은 그대로 둔다", () => {
    expect(applyExamPreset("phone_camera", { ...evidence, retention_days: 7 })).toEqual({ examMode: "voice_only", recording: full(["camera"], 7) });
    // 화면 녹화가 켜져 있던 설정에서 와도 카메라만 남는다(음성만에서는 화면을 녹화할 수 없다).
    expect(applyExamPreset("phone_camera", full(["camera", "screen"], 90))).toEqual({ examMode: "voice_only", recording: full(["camera"], 90) });
  });

  it("'음성만'은 근거 사진만으로 되돌린다. 보관 기간은 남겨 둔다", () => {
    expect(applyExamPreset("voice_only", full(["camera"], 90))).toEqual({ examMode: "voice_only", recording: { mode: "evidence", sources: ["camera"], retention_days: 90 } });
    expect(examPresetOf("voice_only", applyExamPreset("voice_only", full()).recording)).toBe("voice_only");
  });

  it("'음성만'이 이미 근거 사진만이면 같은 객체를 돌려준다", () => {
    expect(applyExamPreset("voice_only", evidence).recording).toBe(evidence);
  });

  it("강의실·PC + 측면 휴대폰은 녹화 설정을 그대로 둔다", () => {
    const r = full(["camera", "screen"], 7);
    expect(applyExamPreset("pc_side_camera", r)).toEqual({ examMode: "pc_side_camera", recording: r });
    expect(applyExamPreset("classroom", r).recording).toBe(r);
    expect(applyExamPreset("classroom", evidence)).toEqual({ examMode: "classroom", recording: evidence });
  });

  it("고른 카드는 그 값으로 다시 보면 같은 카드다", () => {
    for (const preset of ["voice_only", "classroom", "pc_side_camera", "phone_camera"] as const) {
      const next = applyExamPreset(preset, preset === "classroom" || preset === "pc_side_camera" ? evidence : full());
      expect(examPresetOf(next.examMode, next.recording)).toBe(preset);
    }
  });
});

describe("EXAM_PRESET_LABEL", () => {
  it("카드 네 개의 이름", () => {
    expect(EXAM_PRESET_LABEL).toEqual({ voice_only: "음성만", classroom: "강의실에서 함께", pc_side_camera: "PC + 측면 휴대폰", phone_camera: "휴대폰 하나로" });
  });
});
