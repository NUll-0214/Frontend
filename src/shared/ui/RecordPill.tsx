import { useEffect, useRef } from "react";
import { usePrefersReducedMotion } from "@/shared/lib/hooks";
import { formatSeconds } from "@/shared/lib/time";
import { cx } from "@/shared/lib/cx";
import s from "./ui.module.css";

/**
 * 녹음 중 막대: 남은 시간 · 실시간 파형 · "다 말했어요".
 * level() 은 0~1 의 현재 소리 크기. 목소리가 들어가고 있다는 걸 계속 보여주는 게 목적이다.
 */
export function RecordPill({
  secondsLeft,
  totalSeconds,
  level,
  onStop,
  stopLabel = "다 말했어요",
  disabled,
  autoFocus = true,
}: {
  secondsLeft: number;
  totalSeconds: number;
  level: () => number;
  onStop: () => void;
  stopLabel?: string;
  disabled?: boolean;
  /** 녹음이 시작되면 키보드 사용자가 바로 멈출 수 있게 버튼에 포커스 */
  autoFocus?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduced = usePrefersReducedMotion();
  const warn = secondsLeft <= Math.min(10, totalSeconds * 0.25);

  useEffect(() => {
    const el = canvas.current;
    if (!el || reduced) return;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const bars: number[] = [];
    let raf = 0;
    let last = 0;
    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      if (t - last < 70) return;
      last = t;
      const w = el.clientWidth;
      const h = el.clientHeight;
      // 화면 배율이 정수가 아니면(예: 1.33) w * dpr가 소수라 캔버스 크기(정수)와 늘 달라진다: 반올림해서 견준다.
      const pw = Math.round(w * dpr);
      if (el.width !== pw) {
        el.width = pw;
        el.height = Math.round(h * dpr);
      }
      const max = Math.floor(w / 6);
      bars.push(level());
      while (bars.length > max) bars.shift();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const color = getComputedStyle(el).getPropertyValue("--wave").trim() || "#2E5BFF";
      bars.forEach((v, i) => {
        const bh = Math.max(4, Math.min(h, v * h * 1.4));
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.35 + 0.65 * ((i + 1) / bars.length);
        ctx.beginPath();
        ctx.roundRect(i * 6, (h - bh) / 2, 3, bh, 2);
        ctx.fill();
      });
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [level, reduced]);

  const pct = Math.max(0, Math.min(100, (secondsLeft / totalSeconds) * 100));
  return (
    <div>
      <div className={cx(s.pill, warn && s.pillWarn)}>
        <span className={s.pillTime} aria-live="off">
          {formatSeconds(secondsLeft)}
        </span>
        <canvas
          ref={canvas}
          className={s.wave}
          aria-hidden
          style={{ ["--wave" as string]: warn ? "#C46A00" : "#2E5BFF" }}
        />
        <button type="button" className={s.stopBtn} onClick={onStop} disabled={disabled} autoFocus={autoFocus}>
          <i aria-hidden />
          {stopLabel}
        </button>
      </div>
      <div className={s.timebar} aria-hidden>
        <b style={{ width: `${pct}%` }} />
      </div>
      <span className="visually-hidden" aria-live="polite">
        {warn ? `남은 시간 ${Math.ceil(secondsLeft)}초` : ""}
      </span>
    </div>
  );
}
