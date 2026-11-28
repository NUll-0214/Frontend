import type { PaperOutline } from "@/domain/types";
import type { MarkTone } from "./marks";
import { THUMB, layoutThumb } from "./thumb";
import s from "./paper.module.css";

const MAX_PAGES = 3;
const FLAG_OUT = 4;

/** 학생이 낸 과제의 작은 그림. 글자는 없고, 질문이 짚은 자리에 판단 색 깃발이 붙는다. */
export function PaperThumb({ outline, toneOf, label }: { outline: PaperOutline; toneOf: (questionId: string) => MarkTone; label?: string }) {
  const pages = layoutThumb(outline, toneOf);
  const shown = pages.slice(0, MAX_PAGES);
  const code = outline.material === "code";
  return (
    <span className={s.thumbs} role="img" aria-label={label ?? "과제 그림"}>
      {shown.map((page, i) => (
        <svg key={i} className={s.thumb} width={THUMB.w + FLAG_OUT} height={THUMB.h} viewBox={`0 0 ${THUMB.w + FLAG_OUT} ${THUMB.h}`} data-code={code ? "" : undefined}>
          <rect className={s.thumbSheet} x="0.5" y="0.5" width={THUMB.w - 1} height={THUMB.h - 1} rx={code ? 4 : 1.5} />
          {page.bars.map((b, k) => (
            <rect key={k} className={s.thumbBar} data-tone={b.tone ?? undefined} x={b.x} y={b.y} width={b.w} height={b.h} rx={Math.min(1, b.h / 2)} />
          ))}
          {page.flags.map((f, k) => (
            <rect key={`f${k}`} className={s.thumbFlag} data-tone={f.tone} x={THUMB.w - 3} y={f.y} width={FLAG_OUT + 3} height={Math.max(3, f.h)} rx="1.2" />
          ))}
        </svg>
      ))}
      {pages.length > MAX_PAGES && <span className={s.thumbMore}>+{pages.length - MAX_PAGES}</span>}
    </span>
  );
}
