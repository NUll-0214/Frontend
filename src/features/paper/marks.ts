import type { Anchor, SubmissionBody, Verdict } from "@/domain/types";

/** 종이 위의 표시 하나. 질문이 짚은 곳과 그 곳의 상태(묻는 중·끝남·판단)를 뜻한다. */
export type MarkTone = "ask" | "plain" | Verdict;

export interface PaperMark {
  id: string;
  order: number;
  anchor: Anchor;
  tone: MarkTone;
}

/** 긴 코드 파일은 표시 앞뒤만 보여 준다. 이 줄 수 이하면 전부 보여 준다. */
export const FULL_FILE_MAX_LINES = 140;
export const CONTEXT_LINES = 12;

export function markForParagraph(marks: PaperMark[], page: number, paragraph: number): PaperMark | undefined {
  return marks.find((m) => m.anchor.kind === "document" && m.anchor.page === page && m.anchor.paragraph === paragraph);
}

export function markForLine(marks: PaperMark[], path: string, line: number): PaperMark | undefined {
  return marks.find((m) => m.anchor.kind === "code" && m.anchor.path === path && m.anchor.line_start <= line && line <= m.anchor.line_end);
}

/** 화면에 그릴 줄 번호들. 파일이 길면 표시와 `keep` 줄의 앞뒤 CONTEXT_LINES 줄만 남긴다. */
export function visibleLines(file: SubmissionBody["files"][number], marks: PaperMark[], keep: number[] = []): number[] {
  const first = file.first_line;
  const last = first + file.lines.length - 1;
  const all = Array.from({ length: file.lines.length }, (_, i) => first + i);
  if (file.lines.length <= FULL_FILE_MAX_LINES) return all;
  const around = (a: number, b: number) => [Math.max(first, a - CONTEXT_LINES), Math.min(last, b + CONTEXT_LINES)] as const;
  const ranges = [
    ...marks.flatMap((m) => (m.anchor.kind === "code" && m.anchor.path === file.path ? [around(m.anchor.line_start, m.anchor.line_end)] : [])),
    ...keep.filter((n) => first <= n && n <= last).map((n) => around(n, n)),
  ];
  if (ranges.length === 0) return all.slice(0, FULL_FILE_MAX_LINES);
  return all.filter((n) => ranges.some(([a, b]) => a <= n && n <= b));
}

/** 글 전체에서 문단이 차지하는 비율(0~1 구간). 작은 종이 그림에서 표시 위치를 잡을 때 쓴다. */
export function outlineOf(body: SubmissionBody): Array<{ key: string; page: number; weight: number }> {
  if (body.material === "document")
    return body.pages.flatMap((p) => p.paragraphs.map((x) => ({ key: `${p.page}:${x.paragraph}`, page: p.page, weight: Math.max(1, Math.ceil(x.text.length / 34)) })));
  return body.files.flatMap((f) => f.lines.map((_, i) => ({ key: `${f.path}:${f.first_line + i}`, page: 1, weight: 1 })));
}
