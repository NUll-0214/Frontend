import type { SessionListItem } from "@/domain/types";
import type { OverviewStudent } from "@/domain/overview";
import { byRank, countGrades, cutMarks, dotPlot, gradeOf, hasLook, lookFor, moveCut, stackHeight, todoBuckets } from "./distribution";

const student = (id: string, name: string, score: number | null, rank: number | null, over: Partial<OverviewStudent> = {}): OverviewStudent => ({
  session_id: id,
  student_name: name,
  status: score === null ? "in_progress" : "completed",
  needs_check: false,
  score,
  percent: score,
  rank,
  grade: null,
  final: false,
  answers: [],
  said: null,
  ...over,
});

const row = (id: string, name: string, over: Partial<SessionListItem> = {}): SessionListItem => ({
  id,
  assignment_id: "a1",
  student_name: name,
  title: "제출물",
  source_kind: "sample",
  status: "completed",
  mode: "demo",
  exam_mode: "voice_only",
  created_at: "2026-11-26T05:00:00Z",
  completed_at: "2026-11-26T05:08:00Z",
  progress: { done: 1, total: 1 },
  verdict_counts: null,
  needs_check: false,
  face_check_status: null,
  paper: { material: "document", pages: [], indents: [], marks: [], sheets: [] },
  questions: [{ id: "q1", order: 1, topic: "", anchor_label: "", ai_verdict: "partial", professor_verdict: null, goal_index: 0, lens: null }],
  reviewed_count: 0,
  ...over,
});

const look = { code: "between_levels", label_ko: "두 수준 사이에 걸쳐 있어요" };

describe("등급", () => {
  it("A 이상 A, B 이상 B, 아니면 C(선 위의 점수는 위 등급)", () => {
    const cuts = { A: 80, B: 50 };
    expect(gradeOf(80, cuts)).toBe("A");
    expect(gradeOf(79.9, cuts)).toBe("B");
    expect(gradeOf(50, cuts)).toBe("B");
    expect(gradeOf(0, cuts)).toBe("C");
  });

  it("점수가 없는 학생은 세지 않는다", () => {
    const list = [student("s1", "가", 100, 1), student("s2", "나", 60, 2), student("s3", "다", 30, 3), student("s4", "라", null, null)];
    expect(countGrades(list, { A: 80, B: 50 })).toEqual({ A: 1, B: 1, C: 1 });
    expect(countGrades(list, { A: 55, B: 20 })).toEqual({ A: 2, B: 1, C: 0 });
  });

  it("선을 옮겨도 0 < B < A ≤ 100을 지키고 정수로 맞춘다", () => {
    const cuts = { A: 80, B: 50 };
    expect(moveCut(cuts, "A", 72.6)).toEqual({ A: 73, B: 50 });
    expect(moveCut(cuts, "A", 30)).toEqual({ A: 51, B: 50 });
    expect(moveCut(cuts, "A", 140)).toEqual({ A: 100, B: 50 });
    expect(moveCut(cuts, "B", 95)).toEqual({ A: 80, B: 79 });
    expect(moveCut(cuts, "B", -4)).toEqual({ A: 80, B: 1 });
  });
});

describe("점 그림", () => {
  it("같은 점수는 등수 순으로 위로 쌓고, 점수가 없는 학생은 뺀다", () => {
    const dots = dotPlot([student("s1", "가", 60, 2), student("s2", "나", 60, 1), student("s3", "다", 30, 3), student("s4", "라", null, null)], 100);
    expect(dots.map((d) => [d.student.session_id, d.x, d.level])).toEqual([
      ["s3", 0.3, 0],
      ["s2", 0.6, 0],
      ["s1", 0.6, 1],
    ]);
    expect(stackHeight(dots)).toBe(2);
    expect(stackHeight([])).toBe(0);
  });

  it("만점이 100이 아니어도 가로 자리는 만점 대비", () => {
    expect(dotPlot([student("s1", "가", 25, 1)], 50)[0]!.x).toBe(0.5);
  });
});

describe("직접 볼 답", () => {
  const st = student("s1", "가", 50, 1, {
    answers: [
      { criterion: 0, question_id: "q1", verdict: "partial", ai_verdict: "partial", by_professor: false, adjust: 0, look },
      { criterion: 1, question_id: "q2", verdict: "understood", ai_verdict: "understood", by_professor: false, adjust: 0, look: null },
    ],
  });
  it("질문마다 이유를 찾는다", () => {
    expect(lookFor(st, "q1")).toEqual(look);
    expect(lookFor(st, "q2")).toBeNull();
    expect(lookFor(undefined, "q1")).toBeNull();
    expect(hasLook(st)).toBe(true);
    expect(hasLook(student("s2", "나", 10, 2))).toBe(false);
  });
});

describe("할 일 순 묶음", () => {
  it("직접 볼 답 → 한 줄 근거 → 판단 끝 → 응시 중, 앞의 둘은 등수 순", () => {
    const rows = [
      row("s1", "가"),
      row("s2", "나"),
      row("s3", "다", { reviewed_count: 1, questions: [{ id: "q1", order: 1, topic: "", anchor_label: "", ai_verdict: "partial", professor_verdict: "partial", goal_index: 0, lens: null }] }),
      row("s4", "라", { status: "in_progress", completed_at: null }),
      row("s5", "마"),
    ];
    const students = new Map<string, OverviewStudent>([
      ["s1", student("s1", "가", 40, 3)],
      ["s2", student("s2", "나", 60, 2, { answers: [{ criterion: 0, question_id: "q1", verdict: "partial", ai_verdict: "partial", by_professor: false, adjust: 0, look }] })],
      ["s3", student("s3", "다", 50, 1)],
      ["s5", student("s5", "마", 90, 1)],
    ]);
    const out = todoBuckets(rows, students);
    expect(out.map((b) => [b.key, b.rows.map((r) => r.id)])).toEqual([
      ["look", ["s2"]],
      ["brief", ["s5", "s1"]],
      ["done", ["s3"]],
      ["live", ["s4"]],
    ]);
  });

  it("점수가 없는 학생은 등수 순 정렬에서 뒤로", () => {
    const students = new Map([["s2", student("s2", "나", 10, 4)]]);
    expect(byRank([row("s1", "가"), row("s2", "나")], students).map((r) => r.id)).toEqual(["s2", "s1"]);
  });
});

describe("점수순 표의 등급 선", () => {
  const students = new Map<string, OverviewStudent>([
    ["s1", student("s1", "가", 100, 1)],
    ["s2", student("s2", "나", 85, 2)],
    ["s3", student("s3", "다", 60, 3)],
    ["s4", student("s4", "라", 20, 4)],
  ]);
  const rows = ["s1", "s2", "s3", "s4", "s5"].map((id) => row(id, id));

  it("등급이 바뀌는 학생 바로 아래에 그 등급의 인원과 선의 점수", () => {
    expect(cutMarks(rows, students, { A: 80, B: 50 }, 100)).toEqual([
      { afterId: "s2", grade: "A", score: 80, count: 2 },
      { afterId: "s3", grade: "B", score: 50, count: 1 },
    ]);
  });

  it("그 등급이 없거나 아래에 아무도 없으면 긋지 않는다", () => {
    expect(cutMarks(rows, students, { A: 99, B: 10 }, 100)).toEqual([{ afterId: "s1", grade: "A", score: 99, count: 1 }]);
    expect(cutMarks(rows, students, { A: 100, B: 90 }, 50)).toEqual([{ afterId: "s1", grade: "A", score: 50, count: 1 }]);
  });
});
