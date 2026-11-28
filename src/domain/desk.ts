import type { SessionListItem } from "@/domain/types";

/**
 * 교수 첫 화면(`/`)의 학생 목록 계산. 화면과 떼어 둔 순수 함수라 `listSessions()` 응답만으로
 * 상태 분류, 탭 숫자, 과제·탭·이름 거르기, 정렬, 행 상태 글자, 사이드바 숫자를 만든다.
 * 과제마다 반 지도를 부르지 않고 모두 여기서 계산한다(설계 쪽지 D1).
 */

/**
 * 응시 한 건의 상태. review = 질문 검수 대기, live = 응시 중, todo = 판단 남음, done = 판단 끝,
 * generating = 질문 준비 중, failed = 질문 만들기 실패(둘 다 비동기 접수 뒤, 이슈 #5).
 * generating·failed는 교수가 판단할 것도 열 것도 없어서 탭 "전체"에만 나온다(DeskTab에 없다).
 */
export type DeskStatus = "review" | "live" | "todo" | "done" | "generating" | "failed";

/** 목록 탭. check(대면 확인 권장)는 상태와 겹칠 수 있는 따로 된 표시라 DeskStatus에 없다. */
export type DeskTab = "all" | "todo" | "check" | "live" | "review";

/** 정렬. todo = 할 일 순(기본), recent = 최근 제출 순, name = 이름 순. */
export type DeskOrder = "todo" | "recent" | "name";

/** 탭 순서와 글자(화면의 분절 버튼 순서 그대로). */
export const DESK_TABS: ReadonlyArray<{ tab: DeskTab; label: string }> = [
  { tab: "all", label: "전체" },
  { tab: "todo", label: "판단 남음" },
  { tab: "check", label: "대면 확인 권장" },
  { tab: "live", label: "응시 중" },
  { tab: "review", label: "질문 검수 대기" },
];

/** 정렬 순서와 글자(select 순서 그대로). */
export const DESK_ORDERS: ReadonlyArray<{ order: DeskOrder; label: string }> = [
  { order: "todo", label: "할 일 순" },
  { order: "recent", label: "최근 응시 순" },
  { order: "name", label: "이름 순" },
];

/** URL의 `?f=` 값을 탭으로. 모르는 값이면 전체. */
export function parseDeskTab(value: string | null | undefined): DeskTab {
  return DESK_TABS.some((t) => t.tab === value) ? (value as DeskTab) : "all";
}

/** URL의 `?sort=` 값을 정렬로. 모르는 값이면 할 일 순. */
export function parseDeskOrder(value: string | null | undefined): DeskOrder {
  return DESK_ORDERS.some((o) => o.order === value) ? (value as DeskOrder) : "todo";
}

/** 교수가 판단한 질문 수. 목록 응답의 `reviewed_count`를 그대로 쓴다(서버가 늘 보낸다). */
export function judgedCount(row: SessionListItem): number {
  return row.reviewed_count;
}

/**
 * 상태 분류. 서버 상태값은 `generating`·`generation_failed`·`awaiting_review`·`in_progress`·`completed`다.
 * completed 가운데 판단한 수가 질문 수보다 적으면 판단 남음, 아니면 판단 끝(질문 0개도 판단 끝).
 */
export function deskStatus(row: SessionListItem): DeskStatus {
  if (row.status === "generating") return "generating";
  if (row.status === "generation_failed") return "failed";
  if (row.status === "awaiting_review") return "review";
  if (row.status === "in_progress") return "live";
  return judgedCount(row) < row.questions.length ? "todo" : "done";
}

/** 대면 확인 권장: 권장 표시가 있고 대면 확인을 아직 끝내지 않은 응시. `todayTodo`의 needsCheck와 같은 규칙. */
export function needsCheck(row: SessionListItem): boolean {
  return row.needs_check === true && row.face_check_status !== "done";
}

/** 그 탭에 들어가는 응시인지. */
export function inTab(row: SessionListItem, tab: DeskTab): boolean {
  switch (tab) {
    case "all":
      return true;
    case "check":
      return needsCheck(row);
    default:
      return deskStatus(row) === tab;
  }
}

export type TabCounts = Record<DeskTab, number>;

/** 탭별 학생 응시 수. 과제·검색으로 먼저 거른 행을 넘기면 그 맥락의 숫자가 된다. */
export function tabCounts(rows: readonly SessionListItem[]): TabCounts {
  const counts: TabCounts = { all: 0, todo: 0, check: 0, live: 0, review: 0 };
  for (const row of rows) {
    for (const { tab } of DESK_TABS) if (inTab(row, tab)) counts[tab] += 1;
  }
  return counts;
}

export interface DeskFilter {
  /** 과제 id. 없으면(빈 문자열·null 포함) 전체. 과제가 있으면 `assignment_id`가 null인 빠른 시연 응시는 빠진다. */
  a?: string | null;
  /** 탭. 없으면 전체. */
  f?: DeskTab | null;
  /** 이름 검색어. 공백·대소문자를 무시한 부분 일치. */
  q?: string | null;
}

/** 검색 비교용: 유니코드 정규화(NFC) 뒤 모든 공백을 지우고 소문자로. */
function searchKey(text: string): string {
  return text.normalize("NFC").replace(/\s+/g, "").toLowerCase();
}

export function filterRows(rows: readonly SessionListItem[], { a, f, q }: DeskFilter = {}): SessionListItem[] {
  const needle = searchKey(q ?? "");
  const tab = f ?? "all";
  return rows.filter((row) => {
    if (a && row.assignment_id !== a) return false;
    if (!inTab(row, tab)) return false;
    return needle === "" || searchKey(row.student_name).includes(needle);
  });
}

/** 최근 순 기준 시각: 끝낸 시각, 없으면 시작한 시각. 읽을 수 없는 값은 가장 오래된 것으로. */
export function rowTime(row: SessionListItem): number {
  const t = Date.parse(row.completed_at ?? row.created_at);
  return Number.isFinite(t) ? t : Number.NEGATIVE_INFINITY;
}

/** 할 일 순 묶음 순서: 대면 확인 권장 → 판단 남음 → 검수 대기 → 응시 중 → 질문 준비 중 → 질문 만들기 실패 → 판단 끝. */
function todoRank(row: SessionListItem): number {
  if (needsCheck(row)) return 0;
  const rank: Record<DeskStatus, number> = { todo: 1, review: 2, live: 3, generating: 4, failed: 5, done: 6 };
  return rank[deskStatus(row)];
}

const byRecent = (x: SessionListItem, y: SessionListItem) => {
  const dx = rowTime(x);
  const dy = rowTime(y);
  return dx === dy ? 0 : dy > dx ? 1 : -1;
};

/** 정렬한 새 배열을 돌려준다(입력 배열은 그대로). 같은 값끼리는 원래 순서를 지킨다. */
export function sortRows(rows: readonly SessionListItem[], order: DeskOrder = "todo"): SessionListItem[] {
  const out = [...rows];
  switch (order) {
    case "todo":
      return out.sort((x, y) => todoRank(x) - todoRank(y) || byRecent(x, y));
    case "recent":
      return out.sort(byRecent);
    case "name":
      return out.sort((x, y) => x.student_name.localeCompare(y.student_name, "ko"));
  }
}

/** 행 둘째 줄의 상태 글자. "응시 중 2/3"의 2/3은 응시 진행(`progress.done`/`progress.total`, 끝낸 질문 수). */
export function rowStatusLabel(row: SessionListItem): string {
  switch (deskStatus(row)) {
    case "live":
      return `응시 중 ${row.progress.done}/${row.progress.total}`;
    case "review":
      return "질문 검수 대기";
    case "todo":
      return `판단 ${judgedCount(row)}/${row.questions.length}`;
    case "done":
      return "판단 끝";
    case "generating":
      return "질문 준비 중";
    case "failed":
      return "질문 만들기 실패";
  }
}

export interface SidebarBadge {
  kind: "검수" | "판단";
  n: number;
}

/**
 * 사이드바 과제 옆 숫자. 그 과제에 검수 대기 학생이 있으면 "검수 n", 없으면 판단 남은 학생 "판단 n", 둘 다 0이면 null(숨김).
 * `assignmentId`가 null(= "전체")이면 모든 응시의 판단 남은 학생 수만 센다.
 */
export function sidebarBadge(rows: readonly SessionListItem[], assignmentId: string | null): SidebarBadge | null {
  const scoped = assignmentId === null ? rows : rows.filter((row) => row.assignment_id === assignmentId);
  const counts = tabCounts(scoped);
  if (assignmentId !== null && counts.review > 0) return { kind: "검수", n: counts.review };
  if (counts.todo > 0) return { kind: "판단", n: counts.todo };
  return null;
}

// ── 학기 ─────────────────────────────────────────────────

/**
 * 날짜가 속한 학기 이름. 프로필의 `semester` 표기("2026학년도 2학기")와 같은 꼴이다.
 * 3~8월은 그해 1학기, 9~12월은 그해 2학기, 1~2월은 앞 해의 2학기(겨울 방학까지 2학기로 본다).
 * 읽을 수 없는 날짜면 빈 문자열.
 */
export function termOf(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const month = d.getMonth() + 1;
  const year = d.getFullYear();
  if (month <= 2) return `${year - 1}학년도 2학기`;
  return month <= 8 ? `${year}학년도 1학기` : `${year}학년도 2학기`;
}

/** 과제가 만들어진 학기 목록. 중복 없이 최신 학기가 먼저다. 날짜를 읽을 수 없는 과제는 뺀다. */
export function termsOf(assignments: ReadonlyArray<{ created_at: string }>): string[] {
  const terms = new Set<string>();
  for (const a of assignments) {
    const term = termOf(a.created_at);
    if (term) terms.add(term);
  }
  // "YYYY학년도 N학기"는 글자 순서가 곧 시간 순서다.
  return [...terms].sort((x, y) => y.localeCompare(x));
}

// ── 과제 한 장의 숫자 ────────────────────────────────────

export interface AssignmentProgress {
  /** 그 과제의 응시 수(들어온 학생 수). */
  students: number;
  /** 응시를 끝낸 학생 수. */
  completed: number;
  /** 끝낸 학생 가운데 교수가 판단을 다 끝낸 학생 수. */
  judged: number;
  /** 대면 확인 권장(아직 끝내지 않음). */
  check: number;
  /** 응시 중. */
  live: number;
  /** 질문 검수 대기. */
  review: number;
}

/** 과제 카드의 숫자. 응시 목록에서 그 과제 것만 센다(과제마다 따로 부르지 않는다). */
export function assignmentProgress(rows: readonly SessionListItem[], assignment: { id: string }): AssignmentProgress {
  const out: AssignmentProgress = { students: 0, completed: 0, judged: 0, check: 0, live: 0, review: 0 };
  for (const row of rows) {
    if (row.assignment_id !== assignment.id) continue;
    out.students += 1;
    const status = deskStatus(row);
    if (status === "todo" || status === "done") out.completed += 1;
    if (status === "done") out.judged += 1;
    if (status === "live") out.live += 1;
    if (status === "review") out.review += 1;
    if (needsCheck(row)) out.check += 1;
  }
  return out;
}

// ── 학생 카드가 가는 곳 ──────────────────────────────────

/**
 * 학생을 누르면 열리는 주소. 끝난 응시는 리포트(판단이 남았으면 판단 안 한 첫 질문부터),
 * 검수 대기는 그 과제의 질문 검수. 응시 중·질문 준비 중처럼 아직 열 것이 없으면 null(누를 수 없다).
 */
export function studentHref(row: SessionListItem): string | null {
  switch (deskStatus(row)) {
    case "todo": {
      const first = [...row.questions].sort((x, y) => x.order - y.order).find((q) => q.professor_verdict === null);
      const base = `/review/${encodeURIComponent(row.id)}`;
      return first ? `${base}?q=${encodeURIComponent(first.id)}` : base;
    }
    case "done":
      return `/review/${encodeURIComponent(row.id)}`;
    case "review":
      return row.assignment_id === null ? null : `/assignments/${encodeURIComponent(row.assignment_id)}/review`;
    default:
      return null;
  }
}

/** "이어서 판단하기"가 여는 응시: 할 일 순으로 판단이 남은 첫 학생. 없으면 null. */
export function nextToJudge(rows: readonly SessionListItem[]): SessionListItem | null {
  return sortRows(rows.filter((row) => deskStatus(row) === "todo"), "todo")[0] ?? null;
}

/** 학생 격자의 묶음. 할 일 순서 그대로다. */
export type DeskGroupKey = "todo" | "review" | "live" | "preparing" | "done";

export interface DeskGroup {
  /** 상태 묶음의 키. 거르기 하나만 볼 때는 그 탭 이름(예: "check")이 온다. */
  key: DeskGroupKey | DeskTab;
  label: string;
  rows: SessionListItem[];
}

const GROUP_LABEL: Record<DeskGroupKey, string> = {
  todo: "판단 남음",
  review: "질문 검수 대기",
  live: "응시 중",
  preparing: "질문 준비",
  done: "판단 끝",
};

function groupKeyOf(row: SessionListItem): DeskGroupKey {
  const status = deskStatus(row);
  return status === "generating" || status === "failed" ? "preparing" : status;
}

/**
 * 학생을 묶음으로 나눈다(판단 남음 → 질문 검수 대기 → 응시 중 → 질문 준비 → 판단 끝). 빈 묶음은 뺀다.
 * 묶음 숫자가 거르기 탭 숫자와 같도록 상태로만 나눈다: 대면 확인 권장인 학생은 자기 상태 묶음 안에 있고(할 일 순 정렬이 맨 위에 놓는다) 이름 옆 표시로 구분한다.
 * 묶음 안 순서는 넘겨받은 순서 그대로.
 */
export function groupRows(rows: readonly SessionListItem[]): DeskGroup[] {
  const order: DeskGroupKey[] = ["todo", "review", "live", "preparing", "done"];
  const buckets = new Map<DeskGroupKey, SessionListItem[]>(order.map((key) => [key, []]));
  for (const row of rows) buckets.get(groupKeyOf(row))?.push(row);
  return order.flatMap((key) => {
    const list = buckets.get(key) ?? [];
    return list.length ? [{ key, label: GROUP_LABEL[key], rows: list }] : [];
  });
}

// ── 표(성적부)의 열: 루브릭 기준 ─────────────────────────

/** 학기 고르기. 주소에 없으면 가장 최근 학기, "all"이면 전체 학기(null). 다른 학기의 과제를 보고 있으면 그 과제의 학기를 따른다. */
export function resolveTerm(raw: string | null | undefined, terms: readonly string[], current?: { created_at: string } | null): string | null {
  const term = raw === "all" ? null : raw && terms.includes(raw) ? raw : (terms[0] ?? null);
  if (!current || term === null) return term;
  const own = termOf(current.created_at);
  return own === term ? term : own || null;
}

export interface DeskColumn {
  /** 기준 번호(0부터, `SessionListQuestion.goal_index`와 같다). 기준이 없는 과제면 질문 순서. */
  index: number;
  /** 열 머리글: 기준 제목, 기준이 없으면 "질문 n". */
  title: string;
  /** 루브릭 기준 열인지(아니면 질문 순서 열). */
  byCriterion: boolean;
}

/** 표의 열. 과제에 루브릭 기준이 있으면 기준마다 한 열, 없으면 질문 순서대로 "질문 1…n"(가장 긴 응시 기준). */
export function deskColumns(assignment: { criteria?: ReadonlyArray<{ title: string }> | null } | null | undefined, rows: readonly SessionListItem[]): DeskColumn[] {
  const criteria = assignment?.criteria ?? [];
  if (criteria.length > 0) return criteria.map((c, index) => ({ index, title: c.title.trim() || `기준 ${index + 1}`, byCriterion: true }));
  const n = Math.max(0, ...rows.map((row) => row.questions.length));
  return Array.from({ length: n }, (_, index) => ({ index, title: `질문 ${index + 1}`, byCriterion: false }));
}

/**
 * 그 열에 놓일 질문. 기준 열이면 그 기준을 물은 질문(`goal_index`), 질문 순서 열이면 그 순서의 질문.
 * 기준 번호가 하나도 없는 응시(기준을 달기 전에 만든 질문)는 기준 열에서도 순서로 맞춘다. 없으면 null.
 */
export function questionFor(row: SessionListItem, column: DeskColumn): SessionListItem["questions"][number] | null {
  const qs = [...row.questions].sort((x, y) => x.order - y.order);
  if (column.byCriterion && qs.some((q) => q.goal_index !== null)) return qs.find((q) => q.goal_index === column.index) ?? null;
  return qs[column.index] ?? null;
}

export interface ColumnCounts {
  understood: number;
  partial: number;
  not_explained: number;
  /** 아직 판정이 없는 학생(응시 중·검수 대기 포함). */
  pending: number;
}

/** 그 열의 반 전체 분포. 판정은 교수 판단이 있으면 그것, 없으면 AI 제안(반 지도와 같은 규칙). */
export function columnCounts(rows: readonly SessionListItem[], column: DeskColumn): ColumnCounts {
  const out: ColumnCounts = { understood: 0, partial: 0, not_explained: 0, pending: 0 };
  for (const row of rows) {
    const q = questionFor(row, column);
    const verdict = q ? (q.professor_verdict ?? q.ai_verdict) : null;
    out[verdict ?? "pending"] += 1;
  }
  return out;
}

/**
 * 반이 가장 어려워한 기준 하나. 옛 대시보드의 `weakSpots`와 같은 규칙: 설명 못함 1 · 부분 이해 0.5로 센 비율이
 * 0.35 이상인 기준 가운데 가장 높은 것, 판정된 답이 3개 미만이면 셈하지 않는다. 없으면 null.
 */
export function weakestColumn(rows: readonly SessionListItem[], columns: readonly DeskColumn[]): DeskColumn | null {
  let best: { column: DeskColumn; ratio: number; struggled: number } | null = null;
  for (const column of columns) {
    if (!column.byCriterion) continue;
    const c = columnCounts(rows, column);
    const judged = c.understood + c.partial + c.not_explained;
    if (judged < 3) continue;
    const ratio = (c.not_explained + c.partial * 0.5) / judged;
    const struggled = c.partial + c.not_explained;
    if (ratio < 0.35) continue;
    if (!best || ratio > best.ratio || (ratio === best.ratio && struggled > best.struggled)) best = { column, ratio, struggled };
  }
  return best?.column ?? null;
}

// ── 현황: 반이 어려워한 기준 ─────────────────────────────

export interface WeakCriterion {
  assignmentId: string;
  assignmentTitle: string;
  course: string;
  column: DeskColumn;
  counts: ColumnCounts;
  /** 그 기준에 판정(교수 판단 또는 AI 제안)이 붙은 답 수. */
  judged: number;
  /** 그 가운데 교수가 판단한 답 수. */
  professorJudged: number;
}

/**
 * 과제를 가로질러 반이 어려워한 루브릭 기준을 limit개(이슈 #29).
 * 판정된 답 가운데 부분 이해나 설명 못함이 하나라도 있는 기준만 넣고,
 * '설명 못함' 비율이 높은 순, 비율이 같으면 판정된 답(응답)이 많은 순으로 놓는다.
 * 비율은 화면에서 `percent`로 계산한다(돌려주는 값에는 사람 수만 담는다).
 */
export function weakCriteria(
  assignments: ReadonlyArray<{ id: string; title: string; course: string; criteria?: ReadonlyArray<{ title: string }> | null }>,
  rows: readonly SessionListItem[],
  limit = 5,
): WeakCriterion[] {
  const found: WeakCriterion[] = [];
  for (const a of assignments) {
    const own = rows.filter((row) => row.assignment_id === a.id);
    if (own.length === 0) continue;
    for (const column of deskColumns(a, own)) {
      if (!column.byCriterion) continue;
      const counts = columnCounts(own, column);
      const judged = counts.understood + counts.partial + counts.not_explained;
      if (counts.partial + counts.not_explained === 0) continue;
      const professorJudged = own.filter((row) => questionFor(row, column)?.professor_verdict != null).length;
      found.push({ assignmentId: a.id, assignmentTitle: a.title, course: a.course.trim(), column, counts, judged, professorJudged });
    }
  }
  // 비율을 나눗셈 없이 견준다(x.ne / x.judged 와 y.ne / y.judged). 여기 든 기준은 judged가 늘 1 이상이다.
  found.sort((x, y) => y.counts.not_explained * x.judged - x.counts.not_explained * y.judged || y.judged - x.judged);
  return found.slice(0, limit);
}

// ── 심사 화면: 이전·다음 학생 ────────────────────────────

export interface ReviewNeighbors {
  prev: SessionListItem | null;
  next: SessionListItem | null;
  remaining: number;
  /** 그 순서에서 지금 학생의 자리(1부터). 모르는 응시면 0. */
  position: number;
  /** 그 순서에 놓인 학생 수(같은 과제의 끝난 응시). 모르는 응시면 0. */
  total: number;
}

/**
 * 심사 화면의 이전·다음 학생. 학생 표와 같은 할 일 순서(`sortRows(…, "todo")`)로 같은 과제의 끝난 응시를 놓는다.
 * next = 지금 학생 뒤의 첫 "판단 남음" 학생(뒤에 없으면 앞쪽의 첫 판단 남음, 그것도 없으면 null). prev = 그 순서의 바로 앞 학생.
 * remaining = 지금 학생을 빼고 판단이 남은 학생 수. position·total = 헤더의 "3 / 22"(같은 순서로 한 번만 센다).
 */
export function reviewNeighbors(rows: readonly SessionListItem[], currentId: string): ReviewNeighbors {
  const current = rows.find((row) => row.id === currentId);
  if (!current) return { prev: null, next: null, remaining: 0, position: 0, total: 0 };
  const same = sortRows(
    rows.filter((row) => row.assignment_id === current.assignment_id && row.status === "completed"),
    "todo",
  );
  const at = same.findIndex((row) => row.id === currentId);
  const todo = (row: SessionListItem) => row.id !== currentId && deskStatus(row) === "todo";
  const next = same.slice(at + 1).find(todo) ?? same.slice(0, Math.max(0, at)).find(todo) ?? null;
  return { prev: at > 0 ? (same[at - 1] ?? null) : null, next, remaining: same.filter(todo).length, position: at + 1, total: same.length };
}

// ── 현황: 숫자 카드 넷(이슈 #29) ─────────────────────────

/** 비율(0~100, 반올림). 나눌 수가 없으면 null(화면에는 "—"). */
export function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

export interface OverviewStats {
  /** 응시를 시작한 학생(응시 중 + 응시 끝). 질문 검수 대기·질문 준비 중은 아직 시작 전이다. */
  started: number;
  /** 응시를 끝낸 학생. */
  completed: number;
  /** 지금 응시 중인 학생. */
  live: number;
  /** 응시를 끝낸 학생 가운데 질문을 모두 교수가 확정한 학생(`deskStatus`가 done). */
  confirmed: number;
  /** 응시를 끝낸 학생의 답: 교수 확정이 있으면 그것, 없으면 AI 제안으로 센다. 판정이 없는 답은 세지 않는다. */
  answers: { understood: number; partial: number; not_explained: number; total: number; fromAi: number };
  /** 대면 확인 권장(아직 끝내지 않음) 가운데 예정으로 잡은 학생과 그렇지 않은 학생. */
  check: { total: number; scheduled: number; recommended: number };
}

/** 현황 숫자 카드 넷의 숫자. 응시 목록 하나에서 센다. */
export function overviewStats(rows: readonly SessionListItem[]): OverviewStats {
  const out: OverviewStats = {
    started: 0,
    completed: 0,
    live: 0,
    confirmed: 0,
    answers: { understood: 0, partial: 0, not_explained: 0, total: 0, fromAi: 0 },
    check: { total: 0, scheduled: 0, recommended: 0 },
  };
  for (const row of rows) {
    const status = deskStatus(row);
    if (status === "live") out.live += 1;
    if (status === "todo" || status === "done") {
      out.completed += 1;
      if (status === "done") out.confirmed += 1;
      for (const q of row.questions) {
        const verdict = q.professor_verdict ?? q.ai_verdict;
        if (!verdict) continue;
        out.answers[verdict] += 1;
        out.answers.total += 1;
        if (q.professor_verdict == null) out.answers.fromAi += 1;
      }
    }
    if (needsCheck(row)) {
      out.check.total += 1;
      if (row.face_check_status === "scheduled") out.check.scheduled += 1;
      else out.check.recommended += 1;
    }
  }
  out.started = out.live + out.completed;
  return out;
}
