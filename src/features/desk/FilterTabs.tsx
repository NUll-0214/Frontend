import { useEffect, useRef } from "react";
import { DESK_TABS, type DeskTab, type TabCounts } from "@/domain/desk";
import { cx } from "@/shared/lib/cx";
import s from "./filterTabs.module.css";

/**
 * 과제 화면의 거르기: 전체 · 판단 남음 · 대면 확인 권장 · 응시 중 · 검수 대기(숫자 포함).
 * 고른 칸 뒤의 흰 판이 미끄러져 옮겨 간다. 0명인 칸은 가늘게 두되 누를 수는 있다(무엇이 없는지 알 수 있게).
 * 좁은 화면에서 칸이 옆으로 넘치면 넘친 쪽 끝이 흐려진다(옆으로 밀면 더 있다는 표시). 고른 칸은 늘 보이는 자리로 온다.
 */
export function FilterTabs({ counts, total, selected, onSelect }: { counts: TabCounts; total: number; selected: DeskTab; onSelect: (tab: DeskTab) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    const on = root?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (!root || !on) return;
    root.style.setProperty("--thumb-x", `${on.offsetLeft}px`);
    root.style.setProperty("--thumb-w", `${on.offsetWidth}px`);
    // 고른 칸이 잘려 있으면 옆으로만 밀어 보이게 한다(페이지는 움직이지 않는다).
    if (on.offsetLeft < root.scrollLeft) root.scrollLeft = on.offsetLeft - 3;
    else if (on.offsetLeft + on.offsetWidth > root.scrollLeft + root.clientWidth) root.scrollLeft = on.offsetLeft + on.offsetWidth - root.clientWidth + 3;
  }, [selected, counts, total]);

  // 어느 쪽으로 더 있는지: 밀 때와 폭이 바뀔 때 다시 잰다.
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const mark = () => {
      const start = root.scrollLeft > 1;
      const end = root.scrollLeft + root.clientWidth < root.scrollWidth - 1;
      root.dataset.more = start && end ? "both" : start ? "start" : end ? "end" : "none";
    };
    mark();
    root.addEventListener("scroll", mark, { passive: true });
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(mark);
    ro?.observe(root);
    return () => {
      root.removeEventListener("scroll", mark);
      ro?.disconnect();
    };
  }, [counts, total]);

  return (
    <div ref={ref} className={s.tabs} role="radiogroup" aria-label="학생 거르기">
      <span className={s.thumb} aria-hidden />
      {DESK_TABS.map(({ tab, label }) => {
        const n = tab === "all" ? total : counts[tab];
        const on = selected === tab;
        return (
          <button key={tab} type="button" role="radio" aria-checked={on} className={cx(s.tab, on && s.on, n === 0 && s.zero)} onClick={() => onSelect(tab)}>
            {label}
            <span className={s.n}>{n}</span>
          </button>
        );
      })}
    </div>
  );
}
