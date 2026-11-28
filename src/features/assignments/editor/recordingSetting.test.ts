import { describe, expect, it } from "vitest";
import { DEFAULT_RECORDING } from "@/domain/recording";
import type { RecordingSetting } from "@/domain/types";
import { initialRecording, recordingForExamMode, recordingInput, retentionChoices, screenAllowed, screenOn, withRecordingMode, withRetention, withScreen } from "./recordingSetting";

const full = (over: Partial<RecordingSetting> = {}): RecordingSetting => ({ mode: "full", sources: ["camera"], retention_days: 30, ...over });

describe("편집기를 열 때의 기록 방식", () => {
  it("새 과제는 근거 사진만, 보관 30일", () => {
    expect(initialRecording()).toEqual({ mode: "evidence", sources: [], retention_days: 30 });
    expect(initialRecording(null)).toEqual({ mode: "evidence", sources: [], retention_days: 30 });
  });

  it("고치기로 열면 과제의 값이 그대로 보이고, 원본 배열을 같이 쓰지 않는다", () => {
    const saved = full({ sources: ["camera", "screen"], retention_days: 90 });
    const opened = initialRecording(saved);
    expect(opened).toEqual(saved);
    expect(opened.sources).not.toBe(saved.sources);
    expect(initialRecording().sources).not.toBe(DEFAULT_RECORDING.sources);
  });
});

describe("응시 방식이 바뀔 때", () => {
  it("화면 녹화는 'PC + 측면 휴대폰'에서만 된다", () => {
    expect(screenAllowed("pc_side_camera")).toBe(true);
    expect(screenAllowed("voice_only")).toBe(false);
    expect(screenAllowed("classroom")).toBe(false);
  });

  it("'PC + 측면 휴대폰'에서 다른 방식으로 바꾸면 sources에서 screen을 뺀다", () => {
    const r = full({ sources: ["camera", "screen"], retention_days: 7 });
    expect(recordingForExamMode(r, "voice_only")).toEqual({ mode: "full", sources: ["camera"], retention_days: 7 });
    expect(recordingForExamMode(r, "classroom").sources).toEqual(["camera"]);
  });

  it("'PC + 측면 휴대폰'으로 바꾸거나 뺄 screen이 없으면 그대로 둔다", () => {
    const withScreenOn = full({ sources: ["camera", "screen"] });
    expect(recordingForExamMode(withScreenOn, "pc_side_camera")).toBe(withScreenOn);
    const cameraOnly = full();
    expect(recordingForExamMode(cameraOnly, "voice_only")).toBe(cameraOnly);
  });
});

describe("기록 방식 고르기", () => {
  it("전체 녹화로 바꿨다가 되돌려도 보관 기간은 남는다", () => {
    const on = withRecordingMode(withRetention(initialRecording(), 90), "full");
    expect(on).toMatchObject({ mode: "full", retention_days: 90 });
    expect(withRecordingMode(on, "evidence")).toMatchObject({ mode: "evidence", retention_days: 90 });
  });

  it("'화면' 체크는 'PC + 측면 휴대폰'에서만 켜지고, 두 번 켜도 한 번만 들어간다", () => {
    const on = withScreen(full(), true, "pc_side_camera");
    expect(on.sources).toEqual(["camera", "screen"]);
    expect(withScreen(on, true, "pc_side_camera").sources).toEqual(["camera", "screen"]);
    expect(withScreen(on, false, "pc_side_camera").sources).toEqual(["camera"]);
    expect(withScreen(full(), true, "voice_only").sources).toEqual(["camera"]);
  });

  it("'화면'이 켜져 보이는 것은 전체 녹화 + 되는 응시 방식 + 골랐을 때뿐", () => {
    const r = full({ sources: ["camera", "screen"] });
    expect(screenOn(r, "pc_side_camera")).toBe(true);
    expect(screenOn(r, "voice_only")).toBe(false);
    expect(screenOn({ ...r, mode: "evidence" }, "pc_side_camera")).toBe(false);
    expect(screenOn(full(), "pc_side_camera")).toBe(false);
  });
});

describe("저장할 때 보내는 값", () => {
  it("근거 사진만이면 sources를 비우고 보관 기간은 그대로 보낸다", () => {
    expect(recordingInput(initialRecording(), "voice_only")).toEqual({ mode: "evidence", sources: [], retention_days: 30 });
    expect(recordingInput({ mode: "evidence", sources: ["camera", "screen"], retention_days: 7 }, "pc_side_camera")).toEqual({ mode: "evidence", sources: [], retention_days: 7 });
  });

  it("전체 녹화면 camera는 항상 들어간다(화면에서 고르지 않아도)", () => {
    expect(recordingInput({ mode: "full", sources: [], retention_days: 30 }, "voice_only")).toEqual({ mode: "full", sources: ["camera"], retention_days: 30 });
  });

  it("screen은 'PC + 측면 휴대폰'에서 골랐을 때만, camera 다음에 들어간다", () => {
    expect(recordingInput(full({ sources: ["screen", "camera"], retention_days: 90 }), "pc_side_camera")).toEqual({ mode: "full", sources: ["camera", "screen"], retention_days: 90 });
    expect(recordingInput(full({ sources: ["camera", "screen"] }), "classroom").sources).toEqual(["camera"]);
  });
});

describe("보관 기간 선택지", () => {
  it("7일·30일·90일", () => {
    expect(retentionChoices(30)).toEqual([7, 30, 90]);
  });

  it("과제에 다른 날짜가 저장돼 있으면 그 값도 순서에 맞게 보여 준다", () => {
    expect(retentionChoices(14)).toEqual([7, 14, 30, 90]);
    expect(retentionChoices(180)).toEqual([7, 30, 90, 180]);
  });
});
