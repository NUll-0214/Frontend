/**
 * 넘겨줘 — 문서 쪽 그림 위에 앵커 상자 그리기 (이슈 #2).
 * HandoverAnchor.box(0~1 비율, 왼쪽 위 원점)로 상자 위치를 계산해 쪽 그림 위에 얹는다.
 * 그림이 로드되면 상자 위치로 스크롤·확대해 짚은 곳을 한눈에 보여 준다.
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { HandoverAnchor } from "@/domain/types";
import { useHandoverApi } from "@/services/ServicesContext";
import s from "./anchorHighlight.module.css";
import { cx } from "@/shared/lib/cx";

interface Props {
  handoverId: string;
  anchor: HandoverAnchor;
  token: string;
  /** 상자 톤(CSS --tone에 대입). 기본 "ask". */
  tone?: string;
  className?: string;
}

/**
 * 쪽 그림 한 쪽을 보여 주고 anchor.box 자리에 하이라이트 상자를 그린다.
 * 그림 로드 후 상자가 뷰포트에 들어오도록 컨테이너를 스크롤한다.
 */
export function AnchorHighlight({ handoverId, anchor, token, tone = "ask", className }: Props) {
  const api = useHandoverApi();
  const src = api.documentPageUrl(handoverId, anchor.document_id, anchor.page, token);

  const containerRef = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState(false);

  const [x0, y0, x1, y1] = anchor.box;

  // 그림이 로드되면 상자 중심이 컨테이너 중앙에 오도록 스크롤한다.
  useEffect(() => {
    if (!loaded) return;
    const el = containerRef.current;
    if (!el) return;
    const cy = (y0 + y1) / 2;
    const targetTop = cy * el.scrollHeight - el.clientHeight / 2;
    el.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
  }, [loaded, y0, y1]);

  const boxStyle: CSSProperties = {
    left: `${x0 * 100}%`,
    top: `${y0 * 100}%`,
    width: `${(x1 - x0) * 100}%`,
    height: `${(y1 - y0) * 100}%`,
  };

  return (
    <div ref={containerRef} className={cx(s.container, className)} aria-label={anchor.label}>
      <div className={s.page}>
        <img src={src} alt={`${anchor.page}쪽`} draggable={false} className={s.img} onLoad={() => setLoaded(true)} />
        {loaded && <span className={s.box} data-tone={tone} style={boxStyle} aria-hidden />}
      </div>
      {anchor.excerpt && <p className={s.excerpt}>{anchor.excerpt}</p>}
    </div>
  );
}
