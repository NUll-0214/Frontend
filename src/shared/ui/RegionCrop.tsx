import { useState, type CSSProperties } from "react";
import type { Box } from "@/domain/types";
import { useApi } from "@/services/ServicesContext";
import { cx } from "@/shared/lib/cx";
import s from "./ui.module.css";

/** 쪽 그림 주소(서버 기준 경로). 서버가 너비(w)에 맞춰 줄여 준다. 화면에 넣을 때는 `assetUrl`을 거친다. */
export function pageImageUrl(sessionId: string, page: number, w = 1600) {
  return `/api/sessions/${encodeURIComponent(sessionId)}/pages/${page}.png?w=${w}`;
}

/**
 * 쪽 그림에서 상자 둘레만 잘라 보여 준다. 좁은 화면에서 질문 아래에 붙이거나, 손으로 고를 보기로 쓴다.
 * 쪽 비율은 그림을 받은 뒤에 알 수 있어서, 그 전에는 A4 세로 비율로 잡는다.
 */
export function RegionCrop({
  src,
  box,
  pad = 0.035,
  tone = "ask",
  className,
  label,
  showBox = true,
}: {
  src: string;
  box: Box;
  pad?: number;
  tone?: string;
  className?: string;
  label?: string;
  showBox?: boolean;
}) {
  const api = useApi();
  const [aspect, setAspect] = useState(595 / 842); // 너비 / 높이
  const [x0, y0, x1, y1] = box;
  // 세로 여백은 쪽 비율을 고려해 가로 여백과 같은 길이가 되게 한다.
  const padY = pad * aspect;
  const cx0 = Math.max(0, x0 - pad);
  const cy0 = Math.max(0, y0 - padY);
  const cx1 = Math.min(1, x1 + pad);
  const cy1 = Math.min(1, y1 + padY);
  const cw = cx1 - cx0;
  const ch = cy1 - cy0;
  const frame: CSSProperties = { aspectRatio: `${cw * aspect} / ${ch}` };
  const img: CSSProperties = { width: `${100 / cw}%`, left: `${(-cx0 / cw) * 100}%`, top: `${(-cy0 / ch) * 100}%` };
  const hl: CSSProperties = {
    left: `${((x0 - cx0) / cw) * 100}%`,
    top: `${((y0 - cy0) / ch) * 100}%`,
    width: `${((x1 - x0) / cw) * 100}%`,
    height: `${((y1 - y0) / ch) * 100}%`,
  };
  return (
    <div className={cx(s.crop, "no-copy", className)} style={frame} role={label ? "img" : undefined} aria-label={label}>
      <img
        src={api.assetUrl(src)}
        alt=""
        draggable={false}
        style={img}
        onLoad={(e) => {
          const el = e.currentTarget;
          if (el.naturalWidth && el.naturalHeight) setAspect(el.naturalWidth / el.naturalHeight);
        }}
      />
      {showBox && <span className={s.cropBox} data-tone={tone} style={hl} />}
    </div>
  );
}
