import { describe, expect, it } from "vitest";
import type { Assignment, ClassMap, MapGoal, SessionListItem } from "@/domain/types";
import { cardStatus, formatToday, groupByCourse, recentActivity, relativeTime, schoolInitial, todayTodo, weakSpots } from "./dashboard";

const assignment = (id: string, course: string, stats: Partial<Assignment["stats"]> = {}, created_at = "2026-11-20T00:00:00Z"): Assignment => ({
  id,
  course,
  title: `${course} 과제`,
  instructions: "",
  goals: [],
  exam_mode: "voice_only",
  mode: "demo",
  created_at,
  sample_id: null,
  join_path: `/a/${id}`,
  accepts: [],
  criteria: [],
  review_mode: "auto",
  recording: { mode: "evidence", sources: [], retention_days: 30 },
  stats: { students: 0, completed: 0, reviewed: 0, needs_check: 0, awaiting_review: 0, ...stats },
});

const row = (id: string, over: Partial<SessionListItem> = {}): SessionListItem => ({
  id,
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
  reviewed_count: 0,
  needs_check: false,
  face_check_status: null,
  questions: [],
  paper: { material: "document", pages: [], indents: [], marks: [], sheets: [] },
  assignment_id: "a1",
  ...over,
});

const q = (id: string, ai: "understood" | "partial" | "not_explained" | null, prof: "understood" | null = null) => ({
  id,
  order: 1,
  topic: "",
  anchor_label: "",
  ai_verdict: ai,
  professor_verdict: prof,
  goal_index: null,
  lens: null,
});

const goal = (index: number, understood: number, partial: number, not_explained: number): MapGoal => ({
  index,
  text: `기준 ${index + 1}`,
  asked: understood + partial + not_explained,
  counts: { understood, partial, not_explained, pending: 0 },
  entries: [],
});

describe("todayTodo", () => {
  it("검수 대기가 한 과제에만 있으면 그 과제의 검수 화면으로 보낸다", () => {
    const t = todayTodo([assignment("a1", "간호", { awaiting_review: 5 }), assignment("a2", "화학")], []);
    expect(t.awaiting.count).toBe(5);
    expect(t.awaiting.to).toBe("/assignments/a1/review");
  });

  it("여러 과제에 걸치면 목록(앵커)으로 보낸다", () => {
    const t = todayTodo([assignment("a1", "간호", { awaiting_review: 2 }), assignment("a2", "화학", { awaiting_review: 1 })], []);
    expect(t.awaiting.count).toBe(3);
    expect(t.awaiting.to).toBe("#review-list");
    expect(t.awaiting.assignments.map((a) => a.id)).toEqual(["a1", "a2"]);
  });

  it("교수 판단이 남은 답은 AI가 부분·설명 못함으로 본, 교수가 아직 판단하지 않은 답만 센다", () => {
    const sessions = [
      row("s1", { questions: [q("q1", "partial"), q("q2", "understood"), q("q3", "not_explained", "understood")] }),
      row("s2", { questions: [q("q4", "not_explained")] }),
      row("s3", { status: "in_progress", completed_at: null, questions: [q("q5", "partial")] }),
    ];
    const t = todayTodo([], sessions);
    expect(t.unjudged.count).toBe(2);
    expect(t.unjudged.to).toBe("/review/s1?q=q1");
    expect(t.inProgress).toEqual({ count: 1, to: "/assignments/a1" });
  });

  it("대면 확인은 아직 끝내지 않은 학생만, 한 명이면 그 학생 리포트로", () => {
    const sessions = [row("s1", { needs_check: true }), row("s2", { needs_check: true, face_check_status: "done" })];
    expect(todayTodo([], sessions).needsCheck).toEqual({ count: 1, to: "/review/s1" });
  });

  it("아무 일도 없으면 모두 0", () => {
    const t = todayTodo([], []);
    expect([t.awaiting.count, t.needsCheck.count, t.unjudged.count, t.inProgress.count]).toEqual([0, 0, 0, 0]);
  });
});

describe("groupByCourse", () => {
  it("같은 과목을 묶고 학생이 많은 과목부터, 과목 안에서는 최근 과제부터", () => {
    const groups = groupByCourse([
      assignment("a1", "화학", { students: 8 }),
      assignment("a2", "간호", { students: 29 }, "2026-11-01T00:00:00Z"),
      assignment("a3", "간호", { students: 3 }, "2026-11-25T00:00:00Z"),
    ]);
    expect(groups.map((g) => g.course)).toEqual(["간호", "화학"]);
    expect(groups[0]?.students).toBe(29);
    expect(groups[0]?.assignments.map((a) => a.id)).toEqual(["a3", "a2"]);
  });
});

describe("cardStatus", () => {
  it("검수 대기 > 응시 중 > 모두 제출 > 제출 없음", () => {
    expect(cardStatus(assignment("a", "x", { students: 5, completed: 2, awaiting_review: 1 }))).toBe("awaiting");
    expect(cardStatus(assignment("a", "x", { students: 5, completed: 2 }))).toBe("in_progress");
    expect(cardStatus(assignment("a", "x", { students: 5, completed: 5 }))).toBe("all_done");
    expect(cardStatus(assignment("a", "x"))).toBe("empty");
  });
});

describe("weakSpots", () => {
  it("과목을 가로질러 가장 어려워한 기준부터, 가벼운 것과 표본이 적은 것은 뺀다", () => {
    const a = [assignment("a1", "간호"), assignment("a2", "화학")];
    const maps: ClassMap[] = [
      { assignment_id: "a1", goals: [goal(0, 9, 1, 0), goal(1, 3, 4, 5)], students: [] },
      { assignment_id: "a2", goals: [goal(0, 1, 1, 2), goal(1, 0, 1, 1)], students: [] },
    ];
    const spots = weakSpots(a, [...maps, undefined]);
    expect(spots.map((s) => `${s.assignmentId}:${s.goalIndex}`)).toEqual(["a2:0", "a1:1"]);
    expect(spots[1]).toMatchObject({ struggled: 9, judged: 12, course: "간호" });
  });
});

describe("recentActivity", () => {
  it("끝낸 시각(없으면 시작 시각) 최신순, 과제 제목을 붙인다", () => {
    const feed = recentActivity(
      [row("old"), row("live", { status: "in_progress", completed_at: null, created_at: "2026-11-26T06:00:00Z", needs_check: null })],
      [assignment("a1", "간호")],
    );
    expect(feed.map((x) => x.sessionId)).toEqual(["live", "old"]);
    expect(feed[0]).toMatchObject({ kind: "in_progress", assignmentTitle: "간호 과제", needsCheck: false });
  });
});

describe("표시 도우미", () => {
  const now = new Date("2026-11-26T12:00:00Z");
  it("상대 시각", () => {
    expect(relativeTime("2026-11-26T11:59:40Z", now)).toBe("방금");
    expect(relativeTime("2026-11-26T11:48:00Z", now)).toBe("12분 전");
    expect(relativeTime("2026-11-26T09:00:00Z", now)).toBe("3시간 전");
    expect(relativeTime("2026-11-25T10:00:00Z", now)).toBe("어제");
    expect(relativeTime("2026-11-22T10:00:00Z", now)).toBe("4일 전");
  });
  it("오늘 날짜와 학교 첫 글자", () => {
    expect(formatToday(now)).toContain("11월 26일");
    expect(schoolInitial(" 한빛대학교")).toBe("한");
    expect(schoolInitial("")).toBe("설");
  });
});
