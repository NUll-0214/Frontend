import { errorsByField, fieldMessage, fieldPath, limitMessage, LIMITS } from "./limits";

describe("서버 글자 수 제한과 칸별 오류", () => {
  it("오류 위치에서 body를 떼고 칸 경로로 잇는다", () => {
    expect(fieldPath(["body", "criteria", 0, "levels", "partial"])).toBe("criteria.0.levels.partial");
    expect(fieldPath(["body", "prompt"])).toBe("prompt");
    expect(fieldPath(["query", "w"])).toBe("query.w");
  });

  it("칸마다 첫 오류만 남긴다", () => {
    const m = errorsByField([
      { loc: ["body", "title"], msg: "a", type: "string_too_long" },
      { loc: ["body", "title"], msg: "b", type: "string_too_short" },
      { loc: ["body", "criteria", 1, "title"], msg: "c", type: "string_too_long" },
    ]);
    expect([...m.keys()]).toEqual(["title", "criteria.1.title"]);
    expect(m.get("title")?.msg).toBe("a");
  });

  it("글자 수를 넘기면 그 칸의 한도를 알려 준다", () => {
    expect(fieldMessage({ loc: ["body", "instructions"], msg: "", type: "string_too_long" }, LIMITS.instructions)).toBe("8,000자까지 쓸 수 있어요.");
    expect(limitMessage(LIMITS.questionPrompt)).toBe("200자까지 쓸 수 있어요.");
  });

  it("비었거나 그 밖의 오류는 칸을 다시 보라고 한다", () => {
    expect(fieldMessage({ loc: ["body", "title"], msg: "", type: "string_too_short" })).toBe("이 칸을 채워 주세요.");
    expect(fieldMessage({ loc: ["body", "lens"], msg: "", type: "enum" })).toBe("이 칸을 다시 확인해 주세요.");
    expect(fieldMessage({ loc: ["body", "title"], msg: "", type: "string_too_long" })).toBe("이 칸을 다시 확인해 주세요.");
  });
});
