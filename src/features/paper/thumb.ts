import type { PaperOutline } from "@/domain/types";
import type { MarkTone } from "./marks";

/** 작은 종이 그림 한 쪽에 그릴 막대들. 좌표는 종이 안쪽(0~1) 기준이 아니라 px 이다. */
export interface ThumbBar {
  x: number;
  y: number;
  w: number;
  h: number;
  tone: MarkTone | null;
}
export interface ThumbPage {
  bars: ThumbBar[];
  /** 종이 오른쪽 밖으로 나오는 깃발: 세로 위치와 높이. */
  flags: Array<{ y: number; h: number; tone: MarkTone }>;
}

export const THUMB = { w: 46, h: 60, padX: 6, padY: 7 } as const;
const CHARS_PER_LINE = 30;
const MAX_LINE_H = 2.4;

/** 윤곽(길이)만으로 종이를 그린다. 문단은 줄 여러 개로, 코드는 줄마다 들여쓰기를 살려서. */
export function layoutThumb(outline: PaperOutline, toneOf: (questionId: string) => MarkTone): ThumbPage[] {
  const innerW = THUMB.w - THUMB.padX * 2;
  const innerH = THUMB.h - THUMB.padY * 2;
  return outline.pages.map((blocks, pageIndex) => {
    const marks = outline.marks.filter((m) => m.page === pageIndex);
    const toneAt = (block: number) => {
      const mark = marks.find((m) => m.start <= block && block < m.start + m.span);
      return mark ? toneOf(mark.question_id) : null;
    };
    const bars: ThumbBar[] = [];
    const flags: ThumbPage["flags"] = [];
    const pushFlag = (y: number, h: number, tone: MarkTone | null) => {
      if (!tone) return;
      const last = flags[flags.length - 1];
      if (last && last.tone === tone && Math.abs(last.y + last.h - y) < 1.5) last.h = y + h - last.y;
      else flags.push({ y, h, tone });
    };

    if (outline.material === "document") {
      const lineCounts = blocks.map((chars) => Math.max(1, Math.ceil(chars / CHARS_PER_LINE)));
      const gaps = Math.max(0, blocks.length - 1);
      const units = lineCounts.reduce((a, b) => a + b, 0) + gaps * 0.8;
      const pitch = Math.min(MAX_LINE_H * 1.6, innerH / Math.max(1, units));
      const h = pitch * 0.58;
      let y = THUMB.padY;
      blocks.forEach((chars, block) => {
        const tone = toneAt(block);
        const lines = lineCounts[block]!;
        const top = y;
        for (let i = 0; i < lines; i++) {
          const isLast = i === lines - 1;
          const fill = isLast ? Math.max(0.3, (chars % CHARS_PER_LINE) / CHARS_PER_LINE || 1) : 1;
          bars.push({ x: THUMB.padX + (i === 0 ? 2 : 0), y, w: innerW * fill - (i === 0 ? 2 : 0), h, tone });
          y += pitch;
        }
        pushFlag(top - 0.5, y - top - pitch + h + 1, tone);
        y += pitch * 0.8;
      });
    } else {
      const indents = outline.indents[pageIndex] ?? [];
      const pitch = Math.min(MAX_LINE_H * 1.5, innerH / Math.max(1, blocks.length));
      const h = Math.max(0.5, pitch * 0.6);
      const widest = Math.max(40, ...blocks.map((len, i) => len + (indents[i] ?? 0)));
      blocks.forEach((len, block) => {
        const tone = toneAt(block);
        const y = THUMB.padY + block * pitch;
        if (len > 0) bars.push({ x: THUMB.padX + ((indents[block] ?? 0) / widest) * innerW, y, w: Math.max(1.5, (len / widest) * innerW), h, tone });
        pushFlag(y - 0.5, Math.max(h + 1, 2.4), tone);
      });
    }
    return { bars, flags };
  });
}
