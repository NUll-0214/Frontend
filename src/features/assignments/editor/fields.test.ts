import { describe, expect, it } from "vitest";
import type { FieldError } from "@/domain/limits";
import { type EditorForm, fieldNote, fieldSpec, firstProblem, limitNote, liveFieldErrors, recordingNote, recordingPart } from "./fields";
import { emptyCriterion } from "./rubric";

const tooLong = (...loc: Array<string | number>): FieldError => ({ loc: ["body", ...loc], msg: "String should have at most 300 characters", type: "string_too_long" });

function form(): EditorForm {
  const c = emptyCriterion("근거를 설명할 수 있다");
  c.levels.partial = "근거를 하나만 댄다";
  return { course: "성인간호학", title: "사례 보고서", instructions: "안내문", criteria: [c, emptyCriterion("두 번째 기준")] };
}

describe("칸 경로 → 화면 칸", () => {
  it("과제 칸은 첫 단계, 과목·과제 이름은 기존 입력 한도(40·60)를 쓴다", () => {
    expect(fieldSpec("course")).toEqual({ step: 0, place: "'과목' 칸", limit: 40 });
    expect(fieldSpec("title")).toEqual({ step: 0, place: "'과제 이름' 칸", limit: 60 });
    expect(fieldSpec("instructions")).toEqual({ step: 0, place: "'학생에게 준 안내문' 칸", limit: 8000 });
  });

  it("기준 이름·수준 문장은 루브릭 단계, 번호는 1부터", () => {
    expect(fieldSpec("criteria.0.title")).toEqual({ step: 1, place: "기준 1의 이름 칸", limit: 120 });
    expect(fieldSpec("criteria.1.levels.partial")).toEqual({ step: 1, place: "기준 2의 '부분 이해' 칸", limit: 300 });
    expect(fieldSpec("criteria.0.levels.not_explained")?.place).toBe("기준 1의 '설명 못함' 칸");
  });

  it("출제 틀 칸은 묻는 방식 단계", () => {
    expect(fieldSpec("criteria.2.blueprint.ask")).toEqual({ step: 2, place: "기준 3의 '무엇을 물을까요' 칸", limit: 300 });
    expect(fieldSpec("criteria.0.blueprint.fixed_question")?.place).toBe("기준 1의 '모든 학생에게 나갈 질문' 칸");
    expect(fieldSpec("criteria.0.blueprint.avoid")?.place).toBe("기준 1의 '묻지 말아야 할 것' 칸");
  });

  it("화면에 없는 경로는 짚지 않는다", () => {
    expect(fieldSpec("criteria")).toBeNull();
    expect(fieldSpec("exam_mode")).toBeNull();
    expect(fieldSpec("criteria.0.blueprint.focus")).toBeNull();
  });
});

describe("칸 아래 문장", () => {
  it("한도에 닿으면 한도 안내, 모자라면 아무것도 없음", () => {
    const none = new Map<string, FieldError>();
    expect(fieldNote("criteria.0.levels.partial", "가".repeat(300), none)).toBe("300자까지 쓸 수 있어요.");
    expect(fieldNote("criteria.0.levels.partial", "가".repeat(299), none)).toBeNull();
    expect(fieldNote("instructions", "가".repeat(8000), none)).toBe("8,000자까지 쓸 수 있어요.");
  });

  it("서버가 막은 칸은 글자 수와 상관없이 서버 문장을 먼저 보여 준다", () => {
    const errors = new Map([["criteria.0.levels.partial", tooLong("criteria", 0, "levels", "partial")]]);
    expect(fieldNote("criteria.0.levels.partial", "짧은 글", errors)).toBe("300자까지 쓸 수 있어요.");
    expect(fieldNote("criteria.0.levels.understood", "짧은 글", errors)).toBeNull();
  });

  it("저장하지 않는 루브릭 붙여 넣기 칸은 한도만 본다", () => {
    expect(limitNote("가".repeat(8000), 8000)).toBe("8,000자까지 쓸 수 있어요.");
    expect(limitNote("가", 8000)).toBeNull();
  });
});

describe("저장이 막힌 칸", () => {
  it("보낸 값과 지금 값이 같은 칸만 오류가 남고, 고친 칸은 빠진다", () => {
    const sent = form();
    const errors = [tooLong("criteria", 0, "levels", "partial"), tooLong("criteria", 1, "title")];
    expect([...liveFieldErrors(errors, sent, sent).keys()]).toEqual(["criteria.0.levels.partial", "criteria.1.title"]);

    const first = sent.criteria[0]!;
    const now: EditorForm = { ...sent, criteria: [{ ...first, levels: { ...first.levels, partial: "고친 문장" } }, sent.criteria[1]!] };
    expect([...liveFieldErrors(errors, sent, now).keys()]).toEqual(["criteria.1.title"]);
  });

  it("보낸 값이 없으면(저장 전) 오류도 없다", () => {
    expect(liveFieldErrors([tooLong("title")], undefined, form()).size).toBe(0);
  });

  it("버튼 옆 문장은 화면에서 짚을 수 있는 첫 칸을 사람 말로 짚는다", () => {
    const errors = new Map<string, FieldError>([
      ["criteria", { loc: ["body", "criteria"], msg: "", type: "too_long" }],
      ["criteria.1.levels.partial", tooLong("criteria", 1, "levels", "partial")],
    ]);
    expect(firstProblem(errors)).toEqual({ step: 1, text: "기준 2의 '부분 이해' 칸: 300자까지 쓸 수 있어요." });
    expect(firstProblem(new Map([["exam_mode", tooLong("exam_mode")]]))).toBeNull();
  });

  it("비어 있다고 막히면 채워 달라고 말한다", () => {
    const errors = new Map<string, FieldError>([["title", { loc: ["body", "title"], msg: "", type: "string_too_short" }]]);
    expect(firstProblem(errors)?.text).toBe("'과제 이름' 칸: 이 칸을 채워 주세요.");
  });
});

describe("기록 방식 칸", () => {
  const bad = (...loc: Array<string | number>): FieldError => ({ loc: ["body", "recording", ...loc], msg: "", type: "value_error" });
  const recording = () => ({ mode: "full" as const, sources: ["camera" as const, "screen" as const], retention_days: 30 });

  it("recording.* 경로는 응시 방식 단계의 기록 방식 묶음으로 짚는다", () => {
    expect(fieldSpec("recording")).toEqual({ step: 3, place: "'기록 방식'" });
    expect(fieldSpec("recording.mode")).toEqual({ step: 3, place: "'기록 방식'" });
    expect(fieldSpec("recording.sources")).toEqual({ step: 3, place: "'녹화할 것'" });
    expect(fieldSpec("recording.sources.1")).toEqual({ step: 3, place: "'녹화할 것'" });
    expect(fieldSpec("recording.retention_days")).toEqual({ step: 3, place: "'보관 기간'" });
    expect(recordingPart("recording.other")).toBeNull();
    expect(recordingPart("title")).toBeNull();
  });

  it("묶음 아래 문장과 버튼 옆 문장을 만든다", () => {
    const errors = new Map<string, FieldError>([["recording.sources.1", bad("sources", 1)]]);
    expect(recordingNote("sources", errors)).toBe("이 칸을 다시 확인해 주세요.");
    expect(recordingNote("mode", errors)).toBeNull();
    expect(recordingNote("retention_days", errors)).toBeNull();
    expect(firstProblem(errors)).toEqual({ step: 3, text: "'녹화할 것': 이 칸을 다시 확인해 주세요." });
  });

  it("목록은 내용으로 비교해서, 같은 값을 새로 만든 것이면 오류가 남고 바꾸면 빠진다", () => {
    const sent = { ...form(), recording: recording() };
    const errors = [bad("sources"), bad("retention_days")];
    expect([...liveFieldErrors(errors, sent, { ...form(), recording: recording() }).keys()]).toEqual(["recording.sources", "recording.retention_days"]);
    const changed = { ...form(), recording: { ...recording(), sources: ["camera" as const] } };
    expect([...liveFieldErrors(errors, sent, changed).keys()]).toEqual(["recording.retention_days"]);
  });
});
