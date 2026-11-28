import { describe, expect, it } from "vitest";
import { ApiError } from "@/services/api/ExplainApi";
import { classifyExamError } from "./examErrors";

describe("classifyExamError", () => {
  it("응시가 서버에 없으면 이어 갈 수 없다(다시 보내기 없음)", () => {
    expect(classifyExamError(new ApiError(404, "SESSION_NOT_FOUND", "확인 세션을 찾을 수 없어요.")).kind).toBe("lost");
  });
  it("연결 끊김·시간 초과·서버 오류는 녹음한 답을 다시 보낼 수 있다", () => {
    expect(classifyExamError(new ApiError(0, "network", "x")).kind).toBe("transient");
    expect(classifyExamError(new ApiError(0, "timeout", "x")).kind).toBe("transient");
    expect(classifyExamError(new ApiError(503, "http_error", "x")).kind).toBe("transient");
    expect(classifyExamError(new TypeError("Failed to fetch")).kind).toBe("transient");
  });
  it("녹음 자체가 문제면 새로 녹음하게 하고, 무엇을 하면 되는지 말한다", () => {
    const v = classifyExamError(new ApiError(422, "EMPTY_ANSWER", "목소리가 들리지 않았어요."));
    expect(v.kind).toBe("rerecord");
    expect(v.message).toContain("한 번 더 말해 주세요");
  });
  it("서버가 실제로 내는 녹음 문제 코드는 모두 새로 녹음이다", () => {
    for (const [status, code] of [
      [422, "EMPTY_ANSWER"],
      [422, "ANSWER_TOO_LONG"],
      [422, "INVALID_ANSWER_INPUT"],
      [413, "PAYLOAD_TOO_LARGE"],
    ] as const) {
      expect(classifyExamError(new ApiError(status, code, "x")).kind).toBe("rerecord");
    }
  });
  it("받아쓰기 실패(503)는 시도 횟수를 쓰지 않으니 같은 녹음을 다시 보낸다", () => {
    const v = classifyExamError(new ApiError(503, "TRANSCRIPTION_FAILED", "음성 인식에 실패했어요. 다시 녹음해 주세요."));
    expect(v.kind).toBe("transient");
    expect(v.message).toContain("다시 보내 주세요");
  });
  it("그 밖은 멈춘 곳부터 이어서 한다", () => {
    const v = classifyExamError(new ApiError(400, "DOMAIN_ERROR", "요청을 처리할 수 없어요."));
    expect(v.kind).toBe("other");
    expect(v.message).toContain("이어서 하기");
  });
});
