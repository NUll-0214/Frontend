import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { SubmissionBody } from "@/domain/types";
import { Paper, type PaperPick } from "@/features/paper/Paper";
import type { PaperMark } from "@/features/paper/marks";
import s from "./exam.module.css";

/** 카드가 화면 가장자리에서 떨어지는 거리, 짚은 줄에서 카드 윗변까지의 거리. */
const MARGIN = 24;
const HEAD_OFFSET = 36;

interface Aim {
  /** 짚은 곳 첫 줄의 가운데 높이(레일 기준). */
  y: number;
  /** 종이 오른쪽 가장자리(레일 기준, 음수). */
  x: number;
}

/**
 * 넓은 화면의 응시 무대. 학생이 낸 종이가 책상에 놓이고, 면접관의 질문 카드가 짚은 곳 옆에 붙는다.
 * 질문이 바뀌면 종이가 그 자리로 움직이고 카드가 따라간다. 시작부터 정리까지 이 무대 하나에서 진행한다.
 */
export function Stage({
  body,
  marks,
  activeId,
  pick,
  children,
}: {
  body: SubmissionBody;
  marks: PaperMark[];
  activeId: string | null;
  pick: PaperPick | null;
  children: ReactNode;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(MARGIN);
  const [aim, setAim] = useState<Aim | null>(null);

  const measure = useCallback(() => {
    const st = stage.current;
    const rl = rail.current;
    const cd = card.current;
    if (!st || !rl || !cd) return;
    const railBox = rl.getBoundingClientRect();
    const lowest = Math.max(MARGIN, railBox.height - cd.offsetHeight - MARGIN);
    const el = activeId ? st.querySelector<HTMLElement>(`[data-mark-id="${CSS.escape(activeId)}"]`) : null;
    if (!el) {
      // 짚은 곳이 없는 단계(안내·손으로 답하기)에서는 카드를 있던 자리에 둔다.
      setAim(null);
      setTop((t) => Math.min(t, lowest));
      return;
    }
    const box = el.getBoundingClientRect();
    const sheet = (el.closest("article") ?? el).getBoundingClientRect();
    const y = box.top - railBox.top + Math.min(box.height / 2, 16);
    const nextTop = Math.round(Math.min(lowest, Math.max(MARGIN, y - HEAD_OFFSET)));
    const x = sheet.right - railBox.left;
    setTop((t) => (Math.abs(t - nextTop) < 1 ? t : nextTop));
    // 선은 짚은 곳이 화면 안에 있고 카드 옆면에 닿을 때만 긋는다.
    const reaches = y > nextTop + 18 && y < nextTop + cd.offsetHeight - 18 && y > 8 && y < railBox.height - 8 && x < -6;
    setAim((a) => (reaches ? (a && Math.abs(a.y - y) < 0.5 && Math.abs(a.x - x) < 0.5 ? a : { y, x }) : null));
  }, [activeId]);

  useLayoutEffect(measure);

  useEffect(() => {
    const st = stage.current;
    const cd = card.current;
    if (!st || !cd) return;
    let raf = 0;
    const queue = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    };
    st.addEventListener("scroll", queue, true);
    window.addEventListener("resize", queue);
    const ro = new ResizeObserver(queue);
    ro.observe(cd);
    ro.observe(st);
    return () => {
      cancelAnimationFrame(raf);
      st.removeEventListener("scroll", queue, true);
      window.removeEventListener("resize", queue);
      ro.disconnect();
    };
  }, [measure]);

  return (
    <div ref={stage} className={s.stage}>
      <Paper className={s.stagePaper} body={body} marks={marks} activeId={activeId} pick={pick} spotlight />
      <div ref={rail} className={s.rail}>
        {aim && <span className={s.pin} style={{ top: aim.y, left: aim.x, width: -aim.x }} aria-hidden />}
        <section ref={card} className={s.card} style={{ transform: `translateY(${top}px)` }} aria-live="polite">
          {children}
        </section>
      </div>
    </div>
  );
}
