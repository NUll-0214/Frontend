import { Link } from "react-router";
import type { SessionListItem } from "@/domain/types";
import type { AssignmentOverview, OverviewStudent } from "@/domain/overview";
import type { DeskOrder, DeskTab } from "@/domain/desk";
import { byRank, cutMarks, todoBuckets, type TodoBucketKey } from "@/domain/distribution";
import type { TableGroup } from "@/features/desk/GradeTable";
import { criteriaHref } from "./OverviewCard";

/** 과제 화면 학생 표의 정렬. 지금 정렬(`DeskOrder`)에 과제 한눈에가 있을 때만 쓰는 점수순이 더해진다. URL은 `sort=score`. */
export type AssignmentOrder = DeskOrder | "score";

export const SCORE_ORDER = { order: "score", label: "점수순" } as const;

const BUCKET: Record<TodoBucketKey, { label: string; note?: string; collapsed?: boolean }> = {
  look: { label: "직접 볼 답이 있어요", note: "수준 사이에 걸쳤거나 확인 신호가 있어요. 직접 들어 보세요." },
  brief: { label: "한 줄 근거로 확인하면 돼요", note: "AI 제안이 분명해요. 묶어서 확정할 수 있어요." },
  review: { label: "질문 검수 대기" },
  done: { label: "판단 끝" },
  live: { label: "응시 중", collapsed: true },
  preparing: { label: "질문 준비", collapsed: true },
};

/**
 * 과제 한눈에가 있을 때 학생 표의 묶음. 없으면(null) 지금 묶음을 그대로 쓴다.
 * - 할 일 순(전체 보기): 직접 볼 답이 있어요 → 한 줄 근거로 확인하면 돼요(기준별로 나란히 보기 ›) → 검수 대기 → 판단 끝 → 응시 중(접힘).
 * - 점수순: 등수대로 한 묶음, 등급이 바뀌는 자리에 "여기까지 A · 80점 이상 6명". 점수가 없는 학생은 아래에 상태별로(응시 중은 접힘).
 */
export function overviewGroups({
  rows,
  students,
  overview,
  order,
  tab,
  assignmentId,
}: {
  rows: readonly SessionListItem[];
  students: ReadonlyMap<string, OverviewStudent>;
  overview: AssignmentOverview;
  order: AssignmentOrder;
  tab: DeskTab;
  assignmentId: string;
}): TableGroup[] | null {
  const firstCriterion = overview.criteria[0]?.index ?? 0;
  const toGroup = (key: TodoBucketKey, list: SessionListItem[]): TableGroup => ({
    key,
    rows: list,
    ...BUCKET[key],
    action:
      key === "brief" && overview.criteria.length > 0 ? (
        <Link to={criteriaHref(assignmentId, firstCriterion)}>기준별로 나란히 보기 ›</Link>
      ) : undefined,
  });

  if (order === "score") {
    const ranked = byRank(rows, students);
    const scored = ranked.filter((r) => (students.get(r.id)?.score ?? null) !== null);
    const rest = ranked.filter((r) => (students.get(r.id)?.score ?? null) === null);
    const { cuts, max_score } = overview.grading;
    const dividers = new Map(cutMarks(scored, students, cuts, max_score).map((m) => [m.afterId, `여기까지 ${m.grade} · ${m.score}점 이상 ${m.count}명`]));
    const out: TableGroup[] = scored.length ? [{ key: "score", label: "점수순", rows: scored, dividers }] : [];
    // 점수가 없는 학생(판단 끝·남음이 아닌 상태)은 상태별로 아래에.
    for (const b of todoBuckets(rest, students)) out.push(toGroup(b.key, b.rows));
    return out;
  }

  if (tab === "all" && order === "todo") return todoBuckets(rows, students).map((b) => toGroup(b.key, b.rows));
  return null;
}
