import { describe, expect, it } from "vitest";
import type { PaperOutline } from "@/domain/types";
import { THUMB, layoutThumb } from "./thumb";

const doc: PaperOutline = {
  material: "document",
  pages: [[120, 90, 150], [200, 60]],
  indents: [],
  sheets: [],
  marks: [
    { question_id: "q1", page: 0, start: 1, span: 1, box: null },
    { question_id: "q2", page: 1, start: 0, span: 1, box: null },
  ],
};

describe("작은 종이 그림", () => {
  it("쪽마다 한 장을 그리고, 짚은 문단에만 색과 깃발이 붙는다", () => {
    const pages = layoutThumb(doc, (id) => (id === "q1" ? "understood" : "not_explained"));
    expect(pages).toHaveLength(2);
    expect(pages[0]!.flags).toEqual([expect.objectContaining({ tone: "understood" })]);
    expect(pages[1]!.flags).toEqual([expect.objectContaining({ tone: "not_explained" })]);
    expect(new Set(pages[0]!.bars.filter((b) => b.tone).map((b) => b.tone))).toEqual(new Set(["understood"]));
  });
  it("글이 아무리 길어도 종이 밖으로 나가지 않는다", () => {
    const long: PaperOutline = { material: "document", pages: [Array.from({ length: 40 }, () => 600)], indents: [], sheets: [], marks: [] };
    const [page] = layoutThumb(long, () => "plain");
    expect(Math.max(...page!.bars.map((b) => b.y + b.h))).toBeLessThanOrEqual(THUMB.h - THUMB.padY + 0.5);
    expect(Math.max(...page!.bars.map((b) => b.x + b.w))).toBeLessThanOrEqual(THUMB.w - THUMB.padX + 0.01);
  });
  it("코드는 들여쓰기를 살리고, 이어진 줄의 깃발은 하나로 합친다", () => {
    const code: PaperOutline = {
      material: "code",
      pages: [[10, 20, 20, 0, 8]],
      indents: [[0, 4, 4, 0, 0]],
      sheets: [],
      marks: [{ question_id: "q", page: 0, start: 1, span: 2, box: null }],
    };
    const [page] = layoutThumb(code, () => "partial");
    expect(page!.flags).toHaveLength(1);
    expect(page!.bars).toHaveLength(4); // 빈 줄은 그리지 않는다
    expect(page!.bars[1]!.x).toBeGreaterThan(page!.bars[0]!.x);
  });
});
