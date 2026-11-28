import { describe, expect, it } from "vitest";
import type { AiStatus, Health } from "@/domain/types";
import { defaultAiMode, serverAiIsLive } from "./health";

const health = (ai: Partial<AiStatus> = {}): Health => ({
  status: "ok",
  ai: { question_generator: "live", follow_up: "live", evaluator: "live", transcriber: "live", style_detector: "llm", ...ai },
  auth: { professor_token_required: false, session_token_required: false },
  typed_answers_allowed: { live: false, demo: true },
});

describe("serverAiIsLive", () => {
  it("Claude 키가 있는 기본 설정(문체 판별은 규칙)은 실제 AI다", () => {
    expect(serverAiIsLive(health({ style_detector: "rules" }))).toBe(true);
  });

  it("음성 인식 키만 없어도(브라우저 받아쓰기) 실제 AI다", () => {
    expect(serverAiIsLive(health({ transcriber: "fake", style_detector: "rules" }))).toBe(true);
  });

  it("질문 생성기가 시연용이면 실제 AI가 아니다", () => {
    expect(serverAiIsLive(health({ question_generator: "fake", follow_up: "fake", evaluator: "fake", transcriber: "fake", style_detector: "rules" }))).toBe(false);
  });

  it("서버 상태를 모르면 실제 AI로 단정하지 않는다", () => {
    expect(serverAiIsLive(undefined)).toBe(false);
  });
});

describe("defaultAiMode", () => {
  it("실제 AI 서버에서는 live로 저장한다", () => {
    expect(defaultAiMode(health({ transcriber: "fake", style_detector: "rules" }))).toBe("live");
  });

  it("키가 없는 서버에서는 demo로 저장한다", () => {
    expect(defaultAiMode(health({ question_generator: "fake" }))).toBe("demo");
  });

  it("서버 상태를 아직 모르면 live로 둔다", () => {
    expect(defaultAiMode(undefined)).toBe("live");
  });
});
