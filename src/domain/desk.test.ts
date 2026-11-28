import { describe, expect, it } from "vitest";
import type { SessionListItem, SessionListQuestion, Verdict } from "@/domain/types";
import { todayTodo } from "./dashboard";
import {
  assignmentProgress,
  deskStatus,
  filterRows,
  groupRows,
  needsCheck,
  nextToJudge,
  parseDeskOrder,
  parseDeskTab,
  reviewNeighbors,
  rowStatusLabel,
  sidebarBadge,
  sortRows,
  studentHref,
  tabCounts,
  termOf,
  termsOf,
  overviewStats,
  percent,
  weakCriteria,
} from "./desk";

const q = (id: string, professor: Verdict | null = null): SessionListQuestion => ({
  id,
  order: 1,
  topic: "",
  anchor_label: "",
  ai_verdict: "partial",
  professor_verdict: professor,
  goal_index: null,
  lens: null,
});

/** 질문 n개짜리 목록(앞의 judged개는 교수 판단이 있음). reviewed_count도 같이 맞춘다. */
const qs = (n: number, judged = 0): Pick<SessionListItem, "questions" | "reviewed_count"> => ({
  questions: Array.from({ length: n }, (_, i) => q(`q${i + 1}`, i < judged ? "understood" : null)),
  reviewed_count: judged,
});

const row = (id: string, over: Partial<SessionListItem> = {}): SessionListItem => ({
  id,
  assignment_id: "a1",
  student_name: `학생 ${id}`,
  title: "제출물",
  source_kind: "sample",
  status: "completed",
  mode: "demo",
  exam_mode: "voice_only",
  created_at: "2026-11-26T05:00:00Z",
  completed_at: "2026-11-26T05:08:00Z",
  progress: { done: 3, total: 3 },
  verdict_counts: null,
  needs_check: false,
  face_check_status: null,
  paper: { material: "document", pages: [], indents: [], marks: [], sheets: [] },
  ...qs(3, 0),
  ...over,
});

const live = (id: string, over: Partial<SessionListItem> = {}) =>
  row(id, { status: "in_progress", completed_at: null, progress: { done: 2, total: 3 }, ...over });
const awaiting = (id: string, over: Partial<SessionListItem> = {}) =>
  row(id, { status: "awaiting_review", completed_at: null, progress: { done: 0, total: 3 }, ...over });

const ids = (rows: SessionListItem[]) => rows.map((r) => r.id);

describe("deskStatus — 상태 분류(시나리오 1·4)", () => {
  it("시나리오 4: 서버 상태 awaiting_review는 검수 대기(review)", () => {
    expect(deskStatus(awaiting("s1"))).toBe("review");
  });

  it("응시 중(in_progress)은 live", () => {
    expect(deskStatus(live("s1"))).toBe("live");
  });

  it("시나리오 1: 끝난 응시에서 판단한 수가 질문 수보다 적으면 판단 남음(todo)", () => {
    expect(deskStatus(row("s1", qs(3, 0)))).toBe("todo");
    expect(deskStatus(row("s2", qs(3, 2)))).toBe("todo");
  });

  it("시나리오 1 경계: 판단한 수 = 질문 수면 판단 끝(done)", () => {
    expect(deskStatus(row("s1", qs(3, 3)))).toBe("done");
  });

  it("시나리오 1 경계: 질문이 0개인 끝난 응시는 판단할 것이 없으므로 판단 끝(done)", () => {
    expect(deskStatus(row("s1", qs(0, 0)))).toBe("done");
  });

  it("판단한 수는 reviewed_count를 따른다(질문의 professor_verdict가 아니라 서버 집계)", () => {
    const r = row("s1", { questions: [q("q1", "understood"), q("q2")], reviewed_count: 2 });
    expect(deskStatus(r)).toBe("done");
  });
});

describe("needsCheck — 대면 확인 권장(시나리오 2)", () => {
  it("시나리오 2: needs_check가 true이고 대면 확인을 끝내지 않았으면 권장", () => {
    expect(needsCheck(row("s1", { needs_check: true }))).toBe(true);
    expect(needsCheck(row("s2", { needs_check: true, face_check_status: "scheduled" }))).toBe(true);
  });

  it("시나리오 2 경계: 대면 확인이 done이면 권장에서 빠진다", () => {
    expect(needsCheck(row("s1", { needs_check: true, face_check_status: "done" }))).toBe(false);
  });

  it("시나리오 2 경계: needs_check가 null·false면 권장이 아니다", () => {
    expect(needsCheck(row("s1", { needs_check: null }))).toBe(false);
    expect(needsCheck(row("s2", { needs_check: false }))).toBe(false);
  });

  it("시나리오 2: 대시보드 todayTodo의 대면 확인 숫자와 같은 규칙이다(모든 조합 대조)", () => {
    const rows: SessionListItem[] = [];
    let i = 0;
    for (const needs of [true, false, null] as const)
      for (const face of ["scheduled", "done", null] as const)
        for (const make of [row, live, awaiting]) rows.push(make(`s${i++}`, { needs_check: needs, face_check_status: face }));
    expect(rows.filter(needsCheck).length).toBe(todayTodo([], rows).needsCheck.count);
    for (const r of rows) expect(needsCheck(r)).toBe(todayTodo([], [r]).needsCheck.count === 1);
  });
});

describe("tabCounts — 탭 숫자는 학생 응시 수", () => {
  it("탭마다 응시 수를 센다. 대면 확인 권장은 다른 상태와 겹쳐 셀 수 있다", () => {
    const rows = [
      row("todo1", { needs_check: true }),
      row("todo2"),
      row("done1", { ...qs(2, 2), needs_check: true, face_check_status: "done" }),
      live("live1", { needs_check: true }),
      awaiting("rev1"),
      awaiting("rev2"),
    ];
    expect(tabCounts(rows)).toEqual({ all: 6, todo: 2, check: 2, live: 1, review: 2 });
  });

  it("응시가 없으면 모든 탭이 0", () => {
    expect(tabCounts([])).toEqual({ all: 0, todo: 0, check: 0, live: 0, review: 0 });
  });
});

describe("filterRows — 과제·탭·이름 거르기", () => {
  const rows = [
    row("s1", { assignment_id: "a1", student_name: "김민준" }),
    row("s2", { assignment_id: "a2", student_name: "Lee Ji Ho", ...qs(2, 2) }),
    awaiting("s3", { assignment_id: "a1", student_name: "박서연" }),
    row("s4", { assignment_id: null, student_name: "김 민 서", needs_check: true }),
    live("s5", { assignment_id: "a2", student_name: "최유나" }),
  ];

  it("조건이 없으면 모두(전체)", () => {
    expect(ids(filterRows(rows))).toEqual(["s1", "s2", "s3", "s4", "s5"]);
    expect(ids(filterRows(rows, { a: null, f: null, q: "" }))).toEqual(["s1", "s2", "s3", "s4", "s5"]);
  });

  it("시나리오 4: 과제를 고르면 그 과제 응시만, assignment_id가 null인 빠른 시연 응시는 빠진다", () => {
    expect(ids(filterRows(rows, { a: "a1" }))).toEqual(["s1", "s3"]);
  });

  it("assignment_id가 null인 응시는 전체에는 나온다", () => {
    expect(ids(filterRows(rows, {}))).toContain("s4");
  });

  it("시나리오 1: 탭 판단 남음은 판단이 남은 끝난 응시만", () => {
    expect(ids(filterRows(rows, { f: "todo" }))).toEqual(["s1", "s4"]);
  });

  it("시나리오 2: 탭 대면 확인 권장", () => {
    expect(ids(filterRows(rows, { f: "check" }))).toEqual(["s4"]);
  });

  it("시나리오 4: 과제 + 탭 검수 대기", () => {
    expect(ids(filterRows(rows, { a: "a1", f: "review" }))).toEqual(["s3"]);
  });

  it("탭 응시 중", () => {
    expect(ids(filterRows(rows, { f: "live" }))).toEqual(["s5"]);
  });

  it("시나리오 3: 이름 부분 일치는 공백을 무시한다(검색어·이름 양쪽)", () => {
    expect(ids(filterRows(rows, { q: "김민" }))).toEqual(["s1", "s4"]);
    expect(ids(filterRows(rows, { q: " 민 준 " }))).toEqual(["s1"]);
  });

  it("시나리오 3: 이름 검색은 대소문자를 무시한다", () => {
    expect(ids(filterRows(rows, { q: "jiho" }))).toEqual(["s2"]);
    expect(ids(filterRows(rows, { q: "LEE J" }))).toEqual(["s2"]);
  });

  it("시나리오 3: 전체에서 이름을 찾으면 그 학생의 모든 과제 응시가 나온다", () => {
    const many = [
      row("x1", { assignment_id: "a1", student_name: "김민준" }),
      row("x2", { assignment_id: "a2", student_name: "김민준" }),
      row("x3", { assignment_id: null, student_name: "김민준" }),
      row("x4", { assignment_id: "a1", student_name: "박서연" }),
    ];
    expect(ids(filterRows(many, { q: "김민준" }))).toEqual(["x1", "x2", "x3"]);
  });

  it("공백만 있는 검색어는 거르지 않는다", () => {
    expect(filterRows(rows, { q: "   " })).toHaveLength(rows.length);
  });
});

describe("sortRows — 정렬", () => {
  it("시나리오 1·2: 할 일 순 = 대면 확인 권장 → 판단 남음 → 검수 대기 → 응시 중 → 판단 끝", () => {
    const rows = [
      row("done", qs(3, 3)),
      live("live"),
      awaiting("review"),
      row("todo"),
      row("check", { ...qs(3, 3), needs_check: true }),
    ];
    expect(ids(sortRows(rows, "todo"))).toEqual(["check", "todo", "review", "live", "done"]);
  });

  it("정렬을 주지 않으면 할 일 순", () => {
    const rows = [row("done", qs(1, 1)), row("todo")];
    expect(ids(sortRows(rows))).toEqual(["todo", "done"]);
  });

  it("할 일 순: 같은 묶음 안에서는 최근 순(끝낸 시각, 없으면 시작 시각)", () => {
    const rows = [
      row("old", { completed_at: "2026-11-26T01:00:00Z" }),
      row("new", { completed_at: "2026-11-26T09:00:00Z" }),
      row("mid", { completed_at: "2026-11-26T05:00:00Z" }),
      live("liveOld", { created_at: "2026-11-26T02:00:00Z" }),
      live("liveNew", { created_at: "2026-11-26T08:00:00Z" }),
    ];
    expect(ids(sortRows(rows, "todo"))).toEqual(["new", "mid", "old", "liveNew", "liveOld"]);
  });

  it("할 일 순: 같은 묶음·같은 시각이면 원래 순서를 지킨다(안정 정렬)", () => {
    const rows = [row("b"), row("a"), row("c")];
    expect(ids(sortRows(rows, "todo"))).toEqual(["b", "a", "c"]);
  });

  it("최근 제출 순: 상태와 상관없이 끝낸 시각(없으면 시작 시각) 최근 순", () => {
    const rows = [
      row("done", { ...qs(1, 1), completed_at: "2026-11-26T03:00:00Z" }),
      live("live", { created_at: "2026-11-26T07:00:00Z" }),
      row("todo", { completed_at: "2026-11-26T05:00:00Z" }),
    ];
    expect(ids(sortRows(rows, "recent"))).toEqual(["live", "todo", "done"]);
  });

  it("이름 순: 한국어 가나다 순", () => {
    const rows = [row("1", { student_name: "최유나" }), row("2", { student_name: "김민준" }), row("3", { student_name: "박서연" })];
    expect(sortRows(rows, "name").map((r) => r.student_name)).toEqual(["김민준", "박서연", "최유나"]);
  });

  it("입력 배열을 바꾸지 않는다", () => {
    const rows = [row("done", qs(1, 1)), row("todo")];
    const before = ids(rows);
    sortRows(rows, "todo");
    sortRows(rows, "recent");
    sortRows(rows, "name");
    expect(ids(rows)).toEqual(before);
  });
});

describe("rowStatusLabel — 행 상태 글자(위치 번호·점수·백분율 없음)", () => {
  it("응시 중은 끝낸 질문 수/전체 질문 수(progress)", () => {
    expect(rowStatusLabel(live("s1", { progress: { done: 2, total: 3 } }))).toBe("응시 중 2/3");
  });

  it("시나리오 4: 검수 대기", () => {
    expect(rowStatusLabel(awaiting("s1"))).toBe("질문 검수 대기");
  });

  it("시나리오 1: 판단 남음은 판단한 수/질문 수", () => {
    expect(rowStatusLabel(row("s1", qs(3, 1)))).toBe("판단 1/3");
  });

  it("판단을 다 했거나 질문이 0개면 판단 끝", () => {
    expect(rowStatusLabel(row("s1", qs(3, 3)))).toBe("판단 끝");
    expect(rowStatusLabel(row("s2", qs(0, 0)))).toBe("판단 끝");
  });
});

describe("sidebarBadge — 사이드바 과제 옆 숫자(시나리오 4·1)", () => {
  const rows = [
    awaiting("r1", { assignment_id: "a1" }),
    awaiting("r2", { assignment_id: "a1" }),
    row("t1", { assignment_id: "a1" }),
    row("t2", { assignment_id: "a2" }),
    row("t3", { assignment_id: "a2" }),
    row("d1", { assignment_id: "a3", ...qs(2, 2) }),
    live("l1", { assignment_id: "a3" }),
    row("t4", { assignment_id: null }),
  ];

  it("시나리오 4: 그 과제에 검수 대기 학생이 있으면 판단 남음이 있어도 '검수 n'", () => {
    expect(sidebarBadge(rows, "a1")).toEqual({ kind: "검수", n: 2 });
  });

  it("시나리오 1: 검수 대기가 없으면 판단 남은 학생 '판단 n'", () => {
    expect(sidebarBadge(rows, "a2")).toEqual({ kind: "판단", n: 2 });
  });

  it("둘 다 0이면 null(숨김) — 응시 중·판단 끝만 있는 과제", () => {
    expect(sidebarBadge(rows, "a3")).toBeNull();
  });

  it("응시가 없는 과제도 null", () => {
    expect(sidebarBadge(rows, "a9")).toBeNull();
  });

  it("전체(null)는 검수 대기와 상관없이 판단 남은 학생 수만, assignment_id null 응시도 센다", () => {
    expect(sidebarBadge(rows, null)).toEqual({ kind: "판단", n: 4 });
  });

  it("전체(null)에서 판단 남은 학생이 없으면 검수 대기가 있어도 null", () => {
    expect(sidebarBadge([awaiting("r1"), live("l1")], null)).toBeNull();
  });
});

describe("URL 값 읽기", () => {
  it("?f= 모르는 값·없음은 전체 탭", () => {
    expect(parseDeskTab("check")).toBe("check");
    expect(parseDeskTab("zzz")).toBe("all");
    expect(parseDeskTab(null)).toBe("all");
  });

  it("?sort= 모르는 값·없음은 할 일 순", () => {
    expect(parseDeskOrder("name")).toBe("name");
    expect(parseDeskOrder("zzz")).toBe("todo");
    expect(parseDeskOrder(undefined)).toBe("todo");
  });
});

describe("비동기 접수의 새 상태(이슈 #5) — generating·generation_failed", () => {
  const generating = (id: string) => row(id, { status: "generating", completed_at: null, progress: { done: 0, total: 2 }, ...qs(0, 0) });
  const failed = (id: string) => row(id, { status: "generation_failed", completed_at: null, progress: { done: 0, total: 2 }, ...qs(0, 0) });

  it("generating은 질문 준비 중, generation_failed는 질문 만들기 실패로 나뉜다(질문 0개라도 판단 끝이 아니다)", () => {
    expect(deskStatus(generating("g1"))).toBe("generating");
    expect(deskStatus(failed("f1"))).toBe("failed");
    expect(rowStatusLabel(generating("g1"))).toBe("질문 준비 중");
    expect(rowStatusLabel(failed("f1"))).toBe("질문 만들기 실패");
  });

  it("두 상태는 탭 전체에만 들어가고 응시 중·판단 남음·검수 대기에는 들어가지 않는다", () => {
    const rows = [generating("g1"), failed("f1"), live("l1")];
    expect(tabCounts(rows)).toEqual({ all: 3, todo: 0, check: 0, live: 1, review: 0 });
    expect(ids(filterRows(rows, { f: "live" }))).toEqual(["l1"]);
    expect(ids(filterRows(rows, { f: "all" }))).toEqual(["g1", "f1", "l1"]);
  });

  it("할 일 순에서 응시 중 뒤, 판단 끝 앞에 온다", () => {
    const rows = [row("done1", qs(2, 2)), failed("f1"), generating("g1"), live("l1")];
    expect(ids(sortRows(rows, "todo"))).toEqual(["l1", "g1", "f1", "done1"]);
  });
});

describe("termOf·termsOf — 학기", () => {
  // 달 가운데 낮 시각을 써서 어느 시간대에서 돌려도 같은 달로 읽힌다.
  const at = (ym: string) => `${ym}-15T03:00:00Z`;

  it("3~8월은 그해 1학기, 9~12월은 그해 2학기", () => {
    expect(termOf(at("2026-03"))).toBe("2026학년도 1학기");
    expect(termOf(at("2026-08"))).toBe("2026학년도 1학기");
    expect(termOf(at("2026-09"))).toBe("2026학년도 2학기");
    expect(termOf(at("2026-12"))).toBe("2026학년도 2학기");
  });

  it("1~2월은 앞 해의 2학기", () => {
    expect(termOf(at("2027-01"))).toBe("2026학년도 2학기");
    expect(termOf(at("2027-02"))).toBe("2026학년도 2학기");
  });

  it("읽을 수 없는 날짜는 빈 문자열", () => {
    expect(termOf("")).toBe("");
    expect(termOf("어제")).toBe("");
  });

  it("termsOf: 과제가 만들어진 학기를 중복 없이 최신순으로", () => {
    const list = [at("2026-04"), at("2026-11"), at("2025-10"), at("2026-10"), at("2027-01"), "모름"].map((created_at) => ({ created_at }));
    expect(termsOf(list)).toEqual(["2026학년도 2학기", "2026학년도 1학기", "2025학년도 2학기"]);
  });

  it("termsOf: 과제가 없으면 빈 목록", () => {
    expect(termsOf([])).toEqual([]);
  });
});

describe("assignmentProgress — 과제 카드의 숫자", () => {
  const rows = [
    row("t1"),
    row("t2", { ...qs(3, 1) }),
    row("d1", { ...qs(3, 3) }),
    row("c1", { needs_check: true }),
    row("c2", { needs_check: true, face_check_status: "done", ...qs(3, 3) }),
    live("l1"),
    awaiting("r1"),
    row("x1", { assignment_id: "a2" }),
    row("x2", { assignment_id: null }),
  ];

  it("그 과제의 응시만 세고, 판단을 다 끝낸 학생만 judged에 넣는다", () => {
    expect(assignmentProgress(rows, { id: "a1" })).toEqual({ students: 7, completed: 5, judged: 2, check: 1, live: 1, review: 1 });
  });

  it("다른 과제는 따로 센다", () => {
    expect(assignmentProgress(rows, { id: "a2" })).toEqual({ students: 1, completed: 1, judged: 0, check: 0, live: 0, review: 0 });
  });

  it("응시가 없으면 모두 0", () => {
    expect(assignmentProgress([], { id: "a1" })).toEqual({ students: 0, completed: 0, judged: 0, check: 0, live: 0, review: 0 });
    expect(assignmentProgress(rows, { id: "없는 과제" }).students).toBe(0);
  });
});

describe("studentHref·nextToJudge — 학생을 누르면 가는 곳", () => {
  it("판단이 남은 응시는 리포트의 판단 안 한 첫 질문으로(질문 순서 기준)", () => {
    const questions = [
      { ...q("q3"), order: 3 },
      { ...q("q1", "understood"), order: 1 },
      { ...q("q2"), order: 2 },
    ];
    expect(studentHref(row("s 1", { questions, reviewed_count: 1 }))).toBe("/review/s%201?q=q2");
  });

  it("판단을 다 끝낸 응시는 리포트로", () => {
    expect(studentHref(row("s1", { ...qs(3, 3) }))).toBe("/review/s1");
  });

  it("검수 대기는 그 과제의 질문 검수로, 과제가 없으면 갈 곳이 없다", () => {
    expect(studentHref(awaiting("s1"))).toBe("/assignments/a1/review");
    expect(studentHref(awaiting("s1", { assignment_id: null }))).toBeNull();
  });

  it("응시 중·질문 준비 중은 갈 곳이 없다", () => {
    expect(studentHref(live("s1"))).toBeNull();
    expect(studentHref(row("s1", { status: "generating", completed_at: null }))).toBeNull();
    expect(studentHref(row("s1", { status: "generation_failed", completed_at: null }))).toBeNull();
  });

  it("nextToJudge: 할 일 순 첫 학생(대면 확인 권장이 먼저, 같은 묶음은 최근 순)", () => {
    const rows = [
      row("old", { completed_at: "2026-11-26T05:00:00Z" }),
      row("new", { completed_at: "2026-11-26T06:00:00Z" }),
      row("check", { needs_check: true, completed_at: "2026-11-26T04:00:00Z" }),
      row("done", { ...qs(3, 3), needs_check: true }),
      live("live"),
    ];
    expect(nextToJudge(rows)?.id).toBe("check");
    expect(nextToJudge(rows.filter((r) => r.id !== "check"))?.id).toBe("new");
  });

  it("nextToJudge: 판단이 남은 학생이 없으면 null", () => {
    expect(nextToJudge([])).toBeNull();
    expect(nextToJudge([row("d", { ...qs(3, 3) }), live("l"), awaiting("r")])).toBeNull();
  });
});

describe("groupRows — 학생 묶음", () => {
  it("판단 남음 → 질문 검수 대기 → 응시 중 → 질문 준비 → 판단 끝 순서, 빈 묶음은 없다", () => {
    const rows = [
      row("done", { ...qs(3, 3) }),
      row("gen", { status: "generating", completed_at: null }),
      live("live"),
      awaiting("rev"),
      row("todo"),
      row("check", { needs_check: true }),
      row("fail", { status: "generation_failed", completed_at: null }),
    ];
    const groups = groupRows(rows);
    expect(groups.map((g) => [g.label, ids(g.rows)])).toEqual([
      ["판단 남음", ["todo", "check"]],
      ["질문 검수 대기", ["rev"]],
      ["응시 중", ["live"]],
      ["질문 준비", ["gen", "fail"]],
      ["판단 끝", ["done"]],
    ]);
    expect(groupRows([row("todo")]).map((g) => g.key)).toEqual(["todo"]);
    expect(groupRows([])).toEqual([]);
  });

  it("대면 확인 권장인 학생도 자기 상태 묶음에 있다: 묶음 숫자가 거르기 탭 숫자와 같다", () => {
    const rows = [row("a"), row("b", { needs_check: true }), row("c"), row("d", { needs_check: true, ...qs(3, 3) })];
    const groups = groupRows(rows);
    expect(groups.map((g) => [g.key, ids(g.rows)])).toEqual([
      ["todo", ["a", "b", "c"]],
      ["done", ["d"]],
    ]);
    expect(groups.find((g) => g.key === "todo")?.rows).toHaveLength(tabCounts(rows).todo);
    // 따로 된 "대면 확인 권장" 묶음은 없다(탭으로만 거른다).
    expect(groups.some((g) => g.label === "대면 확인 권장")).toBe(false);
  });

  it("할 일 순으로 정렬해 넘기면 대면 확인 권장 학생이 묶음의 맨 위에 온다", () => {
    const rows = [row("a"), row("b", { needs_check: true }), row("c")];
    expect(ids(groupRows(sortRows(rows, "todo"))[0]?.rows ?? [])[0]).toBe("b");
  });
});

// ── 현황: 반이 어려워한 기준 ─────────────────────────────

/** 기준 goal을 물은 질문(AI 제안 ai, 교수 판단 professor). */
const qc = (goal: number, ai: Verdict | null, professor: Verdict | null = null): SessionListQuestion => ({
  ...q(`g${goal}`, professor),
  order: goal + 1,
  ai_verdict: ai,
  goal_index: goal,
});

/** 기준 두 개짜리 과제의 응시 한 건: 기준 1·2의 AI 제안(와 기준 2의 교수 판단). */
const answered = (id: string, assignment_id: string, first: Verdict, second: Verdict, professor: Verdict | null = null) =>
  row(id, { assignment_id, questions: [qc(0, first), qc(1, second, professor)], reviewed_count: professor ? 1 : 0 });

describe("weakCriteria — 현황의 '반이 어려워한 기준'", () => {
  const nursing = { id: "a1", title: "간호 과정 보고서", course: " 성인간호학 ", criteria: [{ title: "우선순위를 설명할 수 있다" }, { title: "기전으로 설명할 수 있다" }] };
  const chem = { id: "a2", title: "적정 실험", course: "일반화학", criteria: [{ title: "당량점을 설명할 수 있다" }, { title: "오차를 해석할 수 있다" }] };
  const plain = { id: "a3", title: "기준 없는 과제", course: "", criteria: [] };

  const rows = [
    // a1 — 기준 1은 모두 이해함, 기준 2는 설명 못함 2 · 부분 이해 1 · 이해함 1
    answered("n1", "a1", "understood", "not_explained"),
    answered("n2", "a1", "understood", "not_explained"),
    answered("n3", "a1", "understood", "partial"),
    answered("n4", "a1", "understood", "understood"),
    live("n5", { assignment_id: "a1", questions: [qc(0, null), qc(1, null)] }),
    // a2 — 기준 1은 부분 이해 4(설명 못함 0%), 기준 2는 설명 못함 2(판정된 답 2개, 100%)
    answered("c1", "a2", "partial", "not_explained"),
    answered("c2", "a2", "partial", "not_explained"),
    row("c3", { assignment_id: "a2", questions: [qc(0, "partial")] }),
    row("c4", { assignment_id: "a2", questions: [qc(0, "partial")] }),
    // a3 — 기준이 없는 과제는 설명 못함이 많아도 나오지 않는다
    row("p1", { assignment_id: "a3", questions: [qc(0, "not_explained")] }),
    row("p2", { assignment_id: "a3", questions: [qc(0, "not_explained")] }),
    row("p3", { assignment_id: "a3", questions: [qc(0, "not_explained")] }),
  ];

  it("부분 이해·설명 못함이 하나라도 있는 기준만, '설명 못함' 비율이 높은 순으로(기준 없는 과제·모두 이해함인 기준은 빠진다)", () => {
    const found = weakCriteria([chem, plain, nursing], rows);
    expect(found.map((w) => [w.assignmentId, w.column.index])).toEqual([
      ["a2", 1],
      ["a1", 1],
      ["a2", 0],
    ]);
  });

  it("'설명 못함' 비율이 같으면 판정된 답(응답)이 많은 기준이 위", () => {
    const small = { ...chem, id: "s", criteria: [{ title: "작은 반" }] };
    const big = { ...chem, id: "b", criteria: [{ title: "큰 반" }] };
    const one = (id: string, assignment_id: string, v: Verdict) => row(id, { assignment_id, questions: [qc(0, v)] });
    const found = weakCriteria(
      [small, big],
      [one("s1", "s", "not_explained"), one("s2", "s", "partial"), one("b1", "b", "not_explained"), one("b2", "b", "not_explained"), one("b3", "b", "partial"), one("b4", "b", "partial")],
    );
    expect(found.map((w) => w.assignmentId)).toEqual(["b", "s"]);
  });

  it("한 줄에는 과제 · 과목 · 기준 제목과 판정별 사람 수가 담긴다(응시 중인 학생은 판정 수에 넣지 않는다)", () => {
    const [top] = weakCriteria([nursing], rows);
    expect(top).toMatchObject({
      assignmentId: "a1",
      assignmentTitle: "간호 과정 보고서",
      course: "성인간호학",
      column: { index: 1, title: "기전으로 설명할 수 있다", byCriterion: true },
      counts: { understood: 1, partial: 1, not_explained: 2, pending: 1 },
      judged: 4,
      professorJudged: 0,
    });
  });

  it("교수 판단이 있으면 AI 제안 대신 그것으로 세고, 교수가 판단한 답 수를 따로 센다", () => {
    const judged = rows.map((r) => (r.id === "n1" ? answered("n1", "a1", "understood", "not_explained", "partial") : r));
    const [top] = weakCriteria([nursing], judged);
    expect(top?.counts).toMatchObject({ understood: 1, partial: 2, not_explained: 1 });
    expect(top?.professorJudged).toBe(1);
    expect(top?.judged).toBe(4);
  });

  it("limit개까지만 돌려준다. 응시가 없거나 어려워한 기준이 없으면 빈 배열", () => {
    expect(weakCriteria([nursing, chem], rows, 1).map((w) => w.assignmentId)).toEqual(["a2"]);
    expect(weakCriteria([nursing, chem], [])).toEqual([]);
    expect(weakCriteria([nursing], [answered("x1", "a1", "understood", "understood"), answered("x2", "a1", "understood", "understood"), answered("x3", "a1", "understood", "understood")])).toEqual([]);
  });

  it("돌려주는 값에는 사람 수만 담는다(비율은 화면이 percent로 계산한다)", () => {
    const [top] = weakCriteria([nursing], rows);
    expect(Object.keys(top ?? {}).sort()).toEqual(["assignmentId", "assignmentTitle", "column", "counts", "course", "judged", "professorJudged"]);
  });
});

describe("percent — 숫자 카드·어려워한 기준의 비율", () => {
  it("반올림한 0~100, 나눌 수 없으면 null", () => {
    expect(percent(45, 61)).toBe(74);
    expect(percent(0, 45)).toBe(0);
    expect(percent(1, 3)).toBe(33);
    expect(percent(0, 0)).toBeNull();
  });
});

describe("overviewStats — 현황 숫자 카드 넷(이슈 #29)", () => {
  const rows = [
    // 응시 끝: 모두 확정(c1·c4·c5), 일부 확정(c2), 확정 없음(c3 — 대면 확인 권장)
    row("c1", { questions: [q("q1", "understood"), q("q2", "partial"), q("q3", "understood")], reviewed_count: 3 }),
    row("c2", { questions: [q("q1", "not_explained"), q("q2"), q("q3")], reviewed_count: 1 }),
    row("c3", { needs_check: true }),
    // 대면 확인을 예정으로 잡은 학생, 이미 끝낸 학생(대면 확인 숫자에 세지 않는다)
    row("c4", { needs_check: true, face_check_status: "scheduled", questions: [q("q1", "understood"), q("q2", "understood"), q("q3", "understood")], reviewed_count: 3 }),
    row("c5", { needs_check: true, face_check_status: "done", questions: [q("q1", "understood"), q("q2", "understood"), q("q3", "understood")], reviewed_count: 3 }),
    live("l1"),
    awaiting("w1"),
  ];

  it("응시 완료 = 응시 끝 ÷ 응시 시작(응시 중 + 응시 끝). 질문 검수 대기는 아직 시작 전이다", () => {
    const stats = overviewStats(rows);
    expect(stats.completed).toBe(5);
    expect(stats.live).toBe(1);
    expect(stats.started).toBe(6);
  });

  it("판단 진행 = 질문을 모두 교수가 확정한 학생(응시 끝 가운데)", () => {
    expect(overviewStats(rows).confirmed).toBe(3);
  });

  it("반 이해도: 교수 확정이 있으면 그것, 없으면 AI 제안으로 센다. AI 제안으로 센 답 수를 따로 센다", () => {
    const { answers } = overviewStats(rows);
    // 확정: c1(이해·부분·이해) c2(못함) c4·c5(이해 ×6) / AI 제안(모두 부분): c2 둘 + c3 셋
    expect(answers).toEqual({ understood: 8, partial: 6, not_explained: 1, total: 15, fromAi: 5 });
  });

  it("판정이 없는 답(AI 제안도 없음)과 응시 중인 학생의 답은 세지 않는다", () => {
    const { answers } = overviewStats([row("x", { questions: [{ ...q("q1"), ai_verdict: null }] }), live("l1")]);
    expect(answers.total).toBe(0);
  });

  it("대면 확인: 끝내지 않은 권장만, 예정과 권장을 나눈다", () => {
    expect(overviewStats(rows).check).toEqual({ total: 2, scheduled: 1, recommended: 1 });
  });
});

// ── 심사 화면: 이전·다음 학생 ────────────────────────────

describe("reviewNeighbors — 심사 화면의 이전·다음 학생(표와 같은 할 일 순)", () => {
  // 할 일 순: s1(대면 확인 권장) → s2 → s3(끝난 시각이 늦은 순) → s4(판단 끝)
  const rows = [
    row("s3", { completed_at: "2026-11-26T05:10:00Z" }),
    row("s4", { ...qs(3, 3), completed_at: "2026-11-26T05:40:00Z" }),
    row("s2", { completed_at: "2026-11-26T05:20:00Z" }),
    row("s1", { needs_check: true, completed_at: "2026-11-26T05:05:00Z" }),
    live("l1"),
    awaiting("r1"),
    row("o1", { assignment_id: "a2", completed_at: "2026-11-26T05:50:00Z" }),
  ];
  const at = (id: string) => {
    const n = reviewNeighbors(rows, id);
    return { prev: n.prev?.id ?? null, next: n.next?.id ?? null, remaining: n.remaining };
  };

  it("next는 지금 학생 뒤의 첫 '판단 남음' 학생, prev는 그 순서의 바로 앞 학생", () => {
    expect(at("s1")).toEqual({ prev: null, next: "s2", remaining: 2 });
    expect(at("s2")).toEqual({ prev: "s1", next: "s3", remaining: 2 });
  });

  it("뒤에 판단 남은 학생이 없으면 앞쪽의 첫 판단 남음으로 돌아간다", () => {
    expect(at("s3")).toEqual({ prev: "s2", next: "s1", remaining: 2 });
    expect(at("s4")).toEqual({ prev: "s3", next: "s1", remaining: 3 });
  });

  it("같은 과제의 끝난 응시만 본다(다른 과제·응시 중·검수 대기는 건너뛴다)", () => {
    expect(at("o1")).toEqual({ prev: null, next: null, remaining: 0 });
    expect([at("s1").next, at("s2").next, at("s3").next]).not.toContain("l1");
  });

  it("판단이 남은 다른 학생이 없으면 next는 null, 모르는 응시면 모두 비어 있다", () => {
    const done = rows.map((r) => (r.id === "s2" || r.id === "s3" ? { ...r, ...qs(3, 3) } : r));
    expect(reviewNeighbors(done, "s1")).toMatchObject({ next: null, remaining: 0 });
    expect(reviewNeighbors(rows, "nope")).toEqual({ prev: null, next: null, remaining: 0, position: 0, total: 0 });
  });

  it("position·total은 같은 순서에서의 자리와 학생 수(다른 과제·응시 중·검수 대기는 세지 않는다)", () => {
    const place = (id: string) => {
      const n = reviewNeighbors(rows, id);
      return [n.position, n.total];
    };
    expect(place("s1")).toEqual([1, 4]);
    expect(place("s2")).toEqual([2, 4]);
    expect(place("s3")).toEqual([3, 4]);
    expect(place("s4")).toEqual([4, 4]);
    expect(place("o1")).toEqual([1, 1]);
  });
});
