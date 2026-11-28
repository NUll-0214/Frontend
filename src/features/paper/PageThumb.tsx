import type { CSSProperties } from "react";
import type { Box, SheetThumb } from "@/domain/types";
import { useApi } from "@/services/ServicesContext";
import { cx } from "@/shared/lib/cx";
import type { MarkTone } from "./marks";
import s from "./paper.module.css";

export interface ThumbMark {
  key: string;
  /** 1부터 세는 쪽 번호 */
  page: number;
  box: Box;
  tone: MarkTone | "pending";
  /** 흐리게: 지금 보는 것과 상관없는 표시 */
  faint?: boolean;
}

/** 쪽 그림 썸네일 한 장 위에 질문이 짚은 상자를 판단 색으로 얹는다. */
export function PageThumb({ sheet, marks, width, className, style }: { sheet: SheetThumb; marks: ThumbMark[]; width: number; className?: string; style?: CSSProperties }) {
  const api = useApi();
  return (
    <span className={cx(s.pthumb, className)} style={{ width, aspectRatio: `1 / ${sheet.aspect}`, ...style }}>
      <img src={api.assetUrl(sheet.thumb_url)} alt="" loading="lazy" draggable={false} />
      {marks
        .filter((m) => m.page === sheet.page)
        .map((m, i) => (
          <i
            key={m.key}
            data-tone={m.tone === "pending" ? "plain" : m.tone}
            className={cx(m.faint && s.pthumbFaint)}
            style={{
              left: `${m.box[0] * 100}%`,
              top: `${m.box[1] * 100}%`,
              width: `${(m.box[2] - m.box[0]) * 100}%`,
              height: `${(m.box[3] - m.box[1]) * 100}%`,
              ["--n" as string]: i,
            }}
          />
        ))}
    </span>
  );
}

/** 여러 쪽을 겹쳐 쌓은 썸네일(첫 쪽이 맨 앞). 표에서 과제 하나를 작게 보여 줄 때. */
export function PageStack({ sheets, marks, width = 48, max = 3 }: { sheets: SheetThumb[]; marks: ThumbMark[]; width?: number; max?: number }) {
  const shown = sheets.slice(0, max);
  return (
    <span className={s.pstack} role="img" aria-label={`제출물 ${sheets.length}쪽`}>
      {shown.map((sh) => (
        <PageThumb key={sh.page} sheet={sh} marks={marks} width={width} />
      ))}
      {sheets.length > max && <span className={s.thumbMore}>+{sheets.length - max}</span>}
    </span>
  );
}
