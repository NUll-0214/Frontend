import { describe, expect, it } from "vitest";
import type { SubmissionBody } from "@/domain/types";
import { CONTEXT_LINES, markForLine, markForParagraph, visibleLines, type PaperMark } from "./marks";

const codeMark = (id: string, start: number, end = start): PaperMark => ({
  id,
  order: 1,
  tone: "ask",
  anchor: { kind: "code", path: "a.py", line_start: start, line_end: end, highlight_line: start, label: `${start}행`, snippet_lines: [] },
});
const docMark: PaperMark = { id: "d", order: 1, tone: "plain", anchor: { kind: "document", page: 2, paragraph: 1, label: "2쪽 1문단", excerpt: "…" } };
const file = (count: number): SubmissionBody["files"][number] => ({ path: "a.py", first_line: 1, lines: Array.from({ length: count }, (_, i) => `l${i + 1}`) });

describe("종이 위 표시 찾기", () => {
  it("쪽과 문단이 모두 맞아야 그 문단의 표시다", () => {
    expect(markForParagraph([docMark], 2, 1)?.id).toBe("d");
    expect(markForParagraph([docMark], 1, 1)).toBeUndefined();
  });
  it("줄 범위 안의 모든 줄이 같은 표시에 속한다", () => {
    const marks = [codeMark("m", 10, 12)];
    expect(markForLine(marks, "a.py", 11)?.id).toBe("m");
    expect(markForLine(marks, "a.py", 13)).toBeUndefined();
    expect(markForLine(marks, "b.py", 11)).toBeUndefined();
  });
});

describe("긴 코드 파일 줄이기", () => {
  it("짧은 파일은 전부 보여 준다", () => {
    expect(visibleLines(file(50), [codeMark("m", 10)])).toHaveLength(50);
  });
  it("긴 파일은 표시 앞뒤만 남긴다", () => {
    const lines = visibleLines(file(400), [codeMark("a", 100), codeMark("b", 300, 302)]);
    expect(lines[0]).toBe(100 - CONTEXT_LINES);
    expect(lines).toContain(300 + 2 + CONTEXT_LINES);
    expect(lines).not.toContain(200);
  });
});
