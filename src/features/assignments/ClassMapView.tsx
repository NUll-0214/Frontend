import type { CSSProperties } from "react";
import { Link } from "react-router";
import type { ClassMap, MapGoal, Verdict } from "@/domain/types";
import type { OverviewCriterion } from "@/domain/overview";
import { verdictMeta } from "@/domain/verdict";
import { cx } from "@/shared/lib/cx";
import s from "./assign.module.css";

const ORDER: Array<Verdict | "pending"> = ["understood", "partial", "not_explained", "pending"];

/** 가장 많이 설명하지 못한 "확인하고 싶은 것". 다음 수업에서 다시 다룰 곳으로 짚는다. */
export function weakestGoal(map: ClassMap): number | null {
  let best: { index: number; ratio: number } | null = null;
  for (const g of map.goals) {
    const judged = g.counts.understood + g.counts.partial + g.counts.not_explained;
    if (judged < 3) continue;
    const ratio = (g.counts.not_explained + g.counts.partial * 0.5) / judged;
    if (!best || ratio > best.ratio) best = { index: g.index, ratio };
  }
  return best && best.ratio >= 0.35 ? best.index : null;
}

/**
 * 반 전체 이해도 지도. "확인하고 싶은 것"마다 학생 한 명이 한 칸이고, 칸의 색은 그 학생의 판단(교수 판단이 있으면 그것)이다.
 * 줄을 누르면 아래 학생들의 과제에서 그 자리가 켜진다.
 */
export function ClassMapView({
  map,
  selected,
  onSelect,
  criteria,
  criteriaHref,
}: {
  map: ClassMap;
  selected: number | null;
  onSelect: (index: number | null) => void;
  /** 과제 한눈에(overview)의 기준별 배점·자주 막힌 곳. 없으면(불러오는 중·구버전 서버) 지금 모양 그대로. */
  criteria?: readonly OverviewCriterion[];
  /** "나란히 보기 ›"가 가는 주소(기준 번호 0부터). */
  criteriaHref?: (index: number) => string;
}) {
  const weak = weakestGoal(map);
  return (
    <ol className={s.map} aria-label="확인하고 싶은 것별 반 전체 결과">
      {map.goals.map((g) => (
        <GoalRow
          key={g.index}
          goal={g}
          weak={weak === g.index}
          on={selected === g.index}
          onClick={() => onSelect(selected === g.index ? null : g.index)}
          extra={criteria?.find((c) => c.index === g.index)}
          href={criteriaHref?.(g.index)}
        />
      ))}
    </ol>
  );
}

function GoalRow({
  goal,
  weak,
  on,
  onClick,
  extra,
  href,
}: {
  goal: MapGoal;
  weak: boolean;
  on: boolean;
  onClick: () => void;
  extra?: OverviewCriterion;
  href?: string;
}) {
  const entries = [...goal.entries].sort((a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict));
  const judged = goal.counts.understood + goal.counts.partial + goal.counts.not_explained;
  return (
    <li className={cx(s.goal, on && s.goalOn, weak && s.goalWeak)}>
      <button type="button" className={s.goalHead} aria-pressed={on} onClick={onClick}>
        <span className={s.goalNo}>{goal.index + 1}</span>
        <span className={s.goalText}>
          {goal.text}
          {weak && <em>다음 수업에서 다시 다룰 곳</em>}
          {extra && <small className={s.goalWeight}>배점 {extra.weight}점</small>}
        </span>
        <span className={s.goalCounts}>
          <b data-tone="understood">{goal.counts.understood}</b>
          <b data-tone="partial">{goal.counts.partial}</b>
          <b data-tone="not_explained">{goal.counts.not_explained}</b>
          <small>/ {judged}명</small>
        </span>
      </button>
      <div className={s.cells} role="list">
        {entries.map((e, i) => {
          const m = e.verdict === "pending" ? null : verdictMeta(e.verdict);
          return (
            <Link
              key={e.question_id}
              role="listitem"
              to={`/review/${e.session_id}?q=${e.question_id}`}
              className={cx(s.cell, e.by_professor && s.cellMine)}
              data-tone={e.verdict === "pending" ? "plain" : e.verdict}
              style={{ "--n": i } as CSSProperties}
              title={`${e.student_name} · ${m ? m.label : "응시 중"}${e.by_professor ? " (교수 판단)" : ""} · ${e.label}`}
            >
              <span className="visually-hidden">
                {e.student_name} {m ? m.label : "응시 중"}
              </span>
            </Link>
          );
        })}
      </div>
      {extra && (extra.stuck.length > 0 || href) && <GoalExtra criterion={extra} href={href} />}
    </li>
  );
}

/** 지도 한 줄의 덧붙임: 자주 막힌 곳(가장 많은 하나, 나머지는 펼치기) + "나란히 보기 ›". */
function GoalExtra({ criterion, href }: { criterion: OverviewCriterion; href?: string }) {
  const [top, ...more] = criterion.stuck;
  return (
    <div className={s.goalExtra}>
      {top ? (
        <div className={s.stuck}>
          <span className={s.stuckLabel}>자주 막힌 곳</span>
          <span className={s.stuckItem}>
            <b>{top.count}명</b> {top.concept}
          </span>
          {more.length > 0 && (
            <details className={s.stuckMore}>
              <summary>외 {more.length}곳</summary>
              <ul>
                {more.map((x) => (
                  <li key={x.concept}>
                    <b>{x.count}명</b> {x.concept}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      ) : (
        <span />
      )}
      {href && (
        <Link to={href} className={s.sideBySide}>
          나란히 보기 ›
        </Link>
      )}
    </div>
  );
}
