import { useEffect, useRef } from "react";
import { cx } from "@/shared/lib/cx";
import type { ZzongMood } from "@/shared/ui/Zzong";
import s from "./zzongLegacy.module.css";

export type { ZzongMood };

/**
 * 예전 쫑이(인라인 SVG). 가르치기 실험(features/teach)에서만 쓴다. 응시 화면의 쫑이는 shared/ui/Zzong(그림).
 * 꾸밈이 아니라 지금 일어나는 일을 보여 준다:
 * 말할 때는 소리 크기만큼 입이, 들을 때는 학생 목소리 크기만큼 귀가 움직인다.
 */
export function ZzongLegacy({ mood, pen, writing, getLevel, className }: { mood: ZzongMood; pen?: boolean; writing?: boolean; getLevel?: () => number; className?: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!getLevel || (mood !== "ask" && mood !== "listen")) {
      ref.current?.style.setProperty("--lv", "0");
      return;
    }
    let raf = 0;
    let smooth = 0;
    const tick = () => {
      smooth += (Math.min(1, getLevel()) - smooth) * 0.35;
      ref.current?.style.setProperty("--lv", smooth.toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [mood, getLevel]);

  return (
    <svg ref={ref} className={cx(s.zz, s[`zz_${mood}`], writing && s.zzWriting, className)} viewBox="0 0 200 214" aria-hidden>
      <ellipse className={s.zzShadow} cx="100" cy="203" rx="54" ry="7" />
      <g className={s.zzBody}>
        <g className={cx(s.zzEar, s.zzEarL)}>
          <rect className={s.zzFur} x="52" y="6" width="38" height="100" rx="19" />
          <rect className={s.zzInner} x="63" y="20" width="16" height="58" rx="8" />
        </g>
        <g className={cx(s.zzEar, s.zzEarR)}>
          <rect className={s.zzFur} x="110" y="6" width="38" height="100" rx="19" />
          <rect className={s.zzInner} x="121" y="20" width="16" height="58" rx="8" />
        </g>
        <rect className={s.zzFur} x="20" y="124" width="24" height="46" rx="12" />
        <rect className={s.zzFur} x="156" y="124" width="24" height="46" rx="12" />
        <rect className={s.zzFur} x="30" y="70" width="140" height="130" rx="62" />
        <ellipse className={s.zzCheek} cx="56" cy="146" rx="10" ry="6.5" />
        <ellipse className={s.zzCheek} cx="144" cy="146" rx="10" ry="6.5" />
        <g className={s.zzEyes}>
          <circle fill="#fff" cx="76" cy="124" r="14" />
          <circle fill="#fff" cx="124" cy="124" r="14" />
          <circle className={s.zzPupil} cx="77" cy="125" r="7" />
          <circle className={s.zzPupil} cx="123" cy="125" r="7" />
          <circle fill="#fff" cx="80" cy="121" r="2.4" />
          <circle fill="#fff" cx="126" cy="121" r="2.4" />
        </g>
        <ellipse className={s.zzTalk} cx="100" cy="153" rx="9" ry="8" />
        <path className={s.zzSmile} d="M88 149q12 12 24 0" />
        <path className={s.zzFlat} d="M90 153q5-4 10 0t10 0" />
        <g className={s.zzDots}>
          <circle cx="160" cy="40" r="5" />
          <circle cx="176" cy="40" r="5" />
          <circle cx="192" cy="40" r="5" />
        </g>
        {pen && (
          <g transform="translate(6,190) rotate(-47)">
            <g className={s.zzPen}>
              <path d="M0 0L-10 5 0 10z" fill="#101B3D" />
              <rect width="50" height="10" rx="3" fill="#FFE066" />
              <rect x="41" width="9" height="10" rx="3" fill="#FF9DB1" />
            </g>
          </g>
        )}
      </g>
    </svg>
  );
}
