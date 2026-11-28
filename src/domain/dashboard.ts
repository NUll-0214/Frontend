import type { Assignment, ClassMap, SessionListItem } from "@/domain/types";

/**
 * 교수 첫 화면(대시보드)의 집계. 화면과 떼어 둔 순수 함수라 서버 응답 몇 개(과제 목록·응시 목록·반 지도)만으로
 * "오늘 할 일", 과목별 묶음, 반 전체가 어려워한 곳, 최근 제출을 만든다.
 */

/** 할 일 한 칸이 가리키는 곳. 한 과제에만 몰려 있으면 그 과제로, 여럿이면 목록으로 보낸다. */
export interface TodoTile {
  count: number;
  to: string;
}

export interface TodayTodo {
  /** 질문 검수를 기다리는 학생 수 */
  awaiting: TodoTile & { assignments: Assignment[] };
  /** 대면 확인을 권하는 학생 수(대면 확인을 아직 끝내지 않은) */
  needsCheck: TodoTile;
  /** AI가 '부분'·'설명 못함'으로 봤는데 교수가 아직 판단하지 않은 답 */
  unjudged: TodoTile;
  /** 지금 응시 중인 학생 */
  inProgress: TodoTile;
}

const isStruggle = (v: string | null) => v === "partial" || v === "not_explained";

/** 한 과제에 몰려 있으면 그 과제 화면, 아니면 `fallback`. */
function placeFor(sessions: SessionListItem[], fallback: string, sub = ""): string {
  const ids = new Set(sessions.map((x) => x.assignment_id ?? ""));
  if (ids.size === 1) {
    const only = [...ids][0];
    if (only) return `/assignments/${only}${sub}`;
  }
  return fallback;
}

export function todayTodo(assignments: Assignment[], sessions: SessionListItem[]): TodayTodo {
  const awaitingAssignments = assignments.filter((a) => a.stats.awaiting_review > 0);
  const awaitingCount = awaitingAssignments.reduce((n, a) => n + a.stats.awaiting_review, 0);
  const onlyAwaiting = awaitingAssignments.length === 1 ? awaitingAssignments[0] : undefined;
  const awaitingTo = onlyAwaiting ? `/assignments/${onlyAwaiting.id}/review` : awaitingAssignments.length > 1 ? "#review-list" : "/";

  const checks = sessions.filter((x) => x.needs_check === true && x.face_check_status !== "done");
  const onlyCheck = checks.length === 1 ? checks[0] : undefined;
  const checkTo = onlyCheck ? `/review/${onlyCheck.id}` : placeFor(checks, "/sessions");

  const unjudged: Array<{ session: SessionListItem; questionId: string }> = [];
  for (const x of sessions) {
    if (x.status !== "completed") continue;
    for (const q of x.questions) if (isStruggle(q.ai_verdict) && q.professor_verdict === null) unjudged.push({ session: x, questionId: q.id });
  }
  const firstUnjudged = unjudged[0];
  const unjudgedTo = firstUnjudged ? `/review/${firstUnjudged.session.id}?q=${firstUnjudged.questionId}` : "/sessions";

  const live = sessions.filter((x) => x.status === "in_progress");
  return {
    awaiting: { count: awaitingCount, to: awaitingTo, assignments: awaitingAssignments },
    needsCheck: { count: checks.length, to: checkTo },
    unjudged: { count: unjudged.length, to: unjudgedTo },
    inProgress: { count: live.length, to: placeFor(live, "/sessions") },
  };
}

export interface CourseGroup {
  course: string;
  /** 이 과목 과제에 응시한 학생 수(과제가 여럿이면 가장 많은 과제 기준) */
  students: number;
  assignments: Assignment[];
}

/** 과목별로 묶는다. 학생이 많은 과목이 먼저, 과목 안에서는 최근 과제가 먼저. */
export function groupByCourse(assignments: Assignment[]): CourseGroup[] {
  const groups = new Map<string, Assignment[]>();
  for (const a of assignments) {
    const key = a.course.trim() || "과목 없음";
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }
  return [...groups.entries()]
    .map(([course, list]) => ({
      course,
      students: Math.max(0, ...list.map((a) => a.stats.students)),
      assignments: [...list].sort((x, y) => y.created_at.localeCompare(x.created_at)),
    }))
    .sort((x, y) => y.students - x.students || x.course.localeCompare(y.course, "ko"));
}

export type CardStatus = "awaiting" | "in_progress" | "all_done" | "empty";

export const CARD_STATUS_LABEL: Record<CardStatus, string> = {
  awaiting: "검수 대기 있음",
  in_progress: "응시 진행 중",
  all_done: "모두 제출",
  empty: "아직 제출 없음",
};

export function cardStatus(a: Assignment): CardStatus {
  if (a.stats.awaiting_review > 0) return "awaiting";
  if (a.stats.students === 0) return "empty";
  if (a.stats.completed < a.stats.students) return "in_progress";
  return "all_done";
}

/** 설명하지 못한 정도(설명 못함 1, 부분 0.5). 판단된 답이 3개 미만이면 셈하지 않는다. */
export function struggleRatio(counts: { understood: number; partial: number; not_explained: number }): number | null {
  const judged = counts.understood + counts.partial + counts.not_explained;
  if (judged < 3) return null;
  return (counts.not_explained + counts.partial * 0.5) / judged;
}

export interface WeakSpot {
  assignmentId: string;
  course: string;
  assignmentTitle: string;
  goalIndex: number;
  goalText: string;
  /** '부분'·'설명 못함' 학생 수 */
  struggled: number;
  judged: number;
  ratio: number;
}

/** 반 전체에서 가장 어려워한 기준들(과목을 가로질러). 너무 가벼운 것(비율 0.35 미만)은 뺀다. */
export function weakSpots(assignments: Assignment[], maps: Array<ClassMap | undefined>, limit = 4): WeakSpot[] {
  const byId = new Map(assignments.map((a) => [a.id, a]));
  const spots: WeakSpot[] = [];
  for (const map of maps) {
    const a = map && byId.get(map.assignment_id);
    if (!map || !a) continue;
    for (const g of map.goals) {
      const ratio = struggleRatio(g.counts);
      if (ratio === null || ratio < 0.35) continue;
      spots.push({
        assignmentId: a.id,
        course: a.course,
        assignmentTitle: a.title,
        goalIndex: g.index,
        goalText: g.text,
        struggled: g.counts.partial + g.counts.not_explained,
        judged: g.counts.understood + g.counts.partial + g.counts.not_explained,
        ratio,
      });
    }
  }
  return spots.sort((x, y) => y.ratio - x.ratio || y.struggled - x.struggled).slice(0, limit);
}

export type ActivityKind = SessionListItem["status"];

export interface Activity {
  sessionId: string;
  student: string;
  assignmentId: string | null;
  assignmentTitle: string;
  at: string;
  kind: ActivityKind;
  needsCheck: boolean;
}

export const ACTIVITY_LABEL: Record<ActivityKind, string> = {
  completed: "제출함",
  in_progress: "응시 중",
  awaiting_review: "검수 대기",
  generating: "질문 준비 중",
  generation_failed: "질문 만들기 실패",
};

/** 최근 제출·응시. 끝낸 응시는 끝낸 시각, 아니면 시작한 시각 기준. */
export function recentActivity(sessions: SessionListItem[], assignments: Assignment[], limit = 6): Activity[] {
  const titles = new Map(assignments.map((a) => [a.id, a.title]));
  return sessions
    .map((x) => ({
      sessionId: x.id,
      student: x.student_name,
      assignmentId: x.assignment_id,
      assignmentTitle: (x.assignment_id && titles.get(x.assignment_id)) || x.title,
      at: x.completed_at ?? x.created_at,
      kind: x.status,
      needsCheck: x.needs_check === true,
    }))
    .sort((x, y) => Date.parse(y.at) - Date.parse(x.at))
    .slice(0, limit);
}

/** "방금", "12분 전", "3시간 전", "어제", "4일 전". */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const diffMin = Math.floor((now.getTime() - Date.parse(iso)) / 60_000);
  if (!Number.isFinite(diffMin) || diffMin < 1) return "방금";
  if (diffMin < 60) return `${diffMin}분 전`;
  const hours = Math.floor(diffMin / 60);
  if (hours < 24) return `${hours}시간 전`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "어제" : `${days}일 전`;
}

/** 머리띠의 오늘 날짜: "11월 26일 목요일". */
export function formatToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", weekday: "long" }).format(now);
}

/** 학교 이름의 첫 글자(학교 표시 네모 안). */
export function schoolInitial(school: string): string {
  const s = school.trim();
  return Array.from(s)[0] ?? "설";
}
