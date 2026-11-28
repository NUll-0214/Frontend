import { describe, expect, it } from "vitest";
import { ApiError } from "@/services/api/ExplainApi";
import { loadErrorView } from "./loadError";

describe("loadErrorView", () => {
  it("없는 주소는 다시 시도 대신 갈 곳을 말한다(교수는 현황, 학생은 받은 링크)", () => {
    const nf = new ApiError(404, "ASSIGNMENT_NOT_FOUND", "과제를 찾을 수 없어요.");
    const prof = loadErrorView(nf, "professor");
    expect(prof.kind).toBe("missing");
    expect(prof.message).toContain("현황");
    const stu = loadErrorView(nf, "student");
    expect(stu.kind).toBe("missing");
    expect(stu.message).toContain("교수님께 받은 링크를 다시 열어 주세요");
  });
  it("연결 끊김·늦은 응답·서버 오류는 다시 시도하게 한다", () => {
    for (const e of [new ApiError(0, "network", "x"), new ApiError(0, "timeout", "x"), new ApiError(503, "http_error", "x"), new TypeError("Failed to fetch")]) {
      expect(loadErrorView(e, "professor").kind).toBe("retry");
    }
    expect(loadErrorView(new ApiError(0, "network", "x"), "student").message).toContain("인터넷 연결");
  });
  it("그 밖의 거절은 서버가 말한 이유에 할 일을 붙인다", () => {
    const v = loadErrorView(new ApiError(409, "CONFLICT", "이미 시작된 응시예요."), "professor");
    expect(v.kind).toBe("retry");
    expect(v.message).toBe("이미 시작된 응시예요. 잠시 뒤 다시 시도해 주세요.");
  });
});
