import { describe, expect, it } from "vitest";
import { recordsPhotos } from "./examMode";

describe("recordsPhotos", () => {
  it("PC + 측면 휴대폰은 사진을 남긴다", () => {
    expect(recordsPhotos("pc_side_camera")).toBe(true);
  });

  it("음성만·강의실에서 함께는 사진이 없다", () => {
    expect(recordsPhotos("voice_only")).toBe(false);
    expect(recordsPhotos("classroom")).toBe(false);
  });
});
