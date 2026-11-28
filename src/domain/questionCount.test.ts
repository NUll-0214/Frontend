import { describe, expect, it } from "vitest";
import { placesLabel, questionColumns } from "./questionCount";

const rows = (...counts: number[]) => counts.map((n) => ({ questions: Array.from({ length: n }, () => ({}) as never) }));

describe("questionColumns", () => {
  it("질문이 가장 많은 응시에 맞춘다(넷째 질문도 칸이 생긴다)", () => {
    expect(questionColumns(rows(3, 4, 2))).toBe(4);
  });

  it("기준이 하나뿐인 과제만 보이면 한 칸", () => {
    expect(questionColumns(rows(1, 1))).toBe(1);
  });

  it("응시가 없으면 빠른 시연 기준 3칸", () => {
    expect(questionColumns([])).toBe(3);
  });

  it("질문이 아직 없는 응시만 있어도 한 칸은 둔다", () => {
    expect(questionColumns(rows(0))).toBe(1);
  });
});

describe("placesLabel", () => {
  it("1~4는 우리말 수", () => {
    expect([1, 2, 3, 4].map(placesLabel)).toEqual(["한 곳", "두 곳", "세 곳", "네 곳"]);
  });
});
