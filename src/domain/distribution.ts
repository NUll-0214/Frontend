import type { SessionListItem } from "@/domain/types";
import { deskStatus } from "@/domain/desk";
import type { Grade, GradeCuts, LookReason, OverviewStudent } from "@/domain/overview";

// 과제 화면 "반 전체"의 화면 계산(백엔드 이슈 #23·#24 응답 위). 점수는 서버가 계산한 값을 그대로 쓰고,
// 여기서는 등급 선을 끄는 동안 인원을 다시 세는 것, 점 그림의 자리, 학생 표의 묶음·등급 선 위치만 정한다.

/** 등급: 만점 대비 %가 A 이상이면 A, B 이상이면 B, 아니면 C. */
export function gradeOf(percent: number, cuts: GradeCuts): Grade {
  if (percent >= cuts.A) return "A";
  if (percent >= cuts.B) return "B";
  return "C";
}

/** 등급별 인원. 점수가 없는 학생은 세지 않는다. */
export function countGrades(students: ReadonlyArray<Pick<OverviewStudent, "percent">>, cuts: GradeCuts): Record<Grade, number> {
  const out: Record<Grade, number> = { A: 0, B: 0, C: 0 };
  for (const st of students) if (st.percent !== null) out[gradeOf(st.percent, cuts)] += 1;
  return out;
}

/**
 * 등급 선 하나를 옮긴다(정수 %). 서버 규칙 `0 < B < A ≤ 100`을 지키도록 다른 선에 닿으면 거기서 멈춘다.
 */
export function moveCut(cuts: GradeCuts, which: keyof GradeCuts, value: number): GradeCuts {
  const v = Math.round(value);
  if (which === "A") return { A: clamp(v, cuts.B + 1, 100), B: cuts.B };
  return { A: cuts.A, B: clamp(v, 1, cuts.A - 1) };
}

/** 점수 ↔ 만점 대비 %. 만점이 0 이하이면 0. */
export function toPercent(score: number, maxScore: number): number {
  return maxScore > 0 ? (score / maxScore) * 100 : 0;
}
export function toScore(percent: number, maxScore: number): number {
  return (percent / 100) * maxScore;
}

export interface PlotDot {
  student: OverviewStudent;
  score: number;
  /** 가로 자리(0~1, 만점 대비). */
  x: number;
  /** 같은 점수에서 아래부터 몇 번째인지(0부터). */
  level: number;
}

/**
 * 반 분포 점 그림. 점 하나가 학생 한 명이고, 같은 점수(반올림한 정수)는 위로 쌓는다. 쌓는 순서는 등수 순.
 * 점수가 없는 학생(응시 중·검수 대기)은 뺀다.
 */
export function dotPlot(students: readonly OverviewStudent[], maxScore: number): PlotDot[] {
  const scored = students.filter((st): st is OverviewStudent & { score: number } => st.score !== null && Number.isFinite(st.score));
  const sorted = [...scored].sort((a, b) => a.score - b.score || (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.student_name.localeCompare(b.student_name, "ko"));
  const stacks = new Map<number, number>();
  return sorted.map((student) => {
    const bin = Math.round(student.score);
    const level = stacks.get(bin) ?? 0;
    stacks.set(bin, level + 1);
    return { student, score: student.score, x: maxScore > 0 ? clamp(student.score / maxScore, 0, 1) : 0, level };
  });
}

/** 가장 높이 쌓인 점의 수(빈 그림이면 0). */
export function stackHeight(dots: readonly PlotDot[]): number {
  return dots.reduce((m, d) => Math.max(m, d.level + 1), 0);
}

/** 학생의 답 가운데 그 질문의 "직접 볼 답" 이유. 없으면 null. */
export function lookFor(student: OverviewStudent | undefined, questionId: string): LookReason | null {
  return student?.answers.find((a) => a.question_id === questionId)?.look ?? null;
}

/** 직접 볼 답이 하나라도 있는 학생인지. */
export function hasLook(student: OverviewStudent | undefined): boolean {
  return Boolean(student?.answers.some((a) => a.look !== null));
}

/** 학생 표의 "할 일 순" 묶음. look = 직접 볼 답이 있음, brief = 한 줄 근거로 확인, done = 판단 끝. 나머지는 지금 상태 그대로. */
export type TodoBucketKey = "look" | "brief" | "done" | "review" | "live" | "preparing";

export interface TodoBucket {
  key: TodoBucketKey;
  rows: SessionListItem[];
}

const TODO_ORDER: TodoBucketKey[] = ["look", "brief", "review", "done", "live", "preparing"];

/**
 * 할 일 순 묶음: ① 직접 볼 답이 있는 학생 ② 판단이 남았지만 직접 볼 답이 없는 학생 ③ 질문 검수 대기 ④ 판단 끝 ⑤ 응시 중 ⑥ 질문 준비.
 * ①②는 등수 순(같으면 넘겨받은 순서), 나머지는 넘겨받은 순서. 빈 묶음은 뺀다.
 */
export function todoBuckets(rows: readonly SessionListItem[], students: ReadonlyMap<string, OverviewStudent>): TodoBucket[] {
  const buckets = new Map<TodoBucketKey, SessionListItem[]>(TODO_ORDER.map((k) => [k, []]));
  for (const row of rows) {
    const status = deskStatus(row);
    const key: TodoBucketKey =
      status === "todo" ? (hasLook(students.get(row.id)) ? "look" : "brief") : status === "generating" || status === "failed" ? "preparing" : status;
    buckets.get(key)?.push(row);
  }
  for (const key of ["look", "brief"] as const) buckets.set(key, byRank(buckets.get(key) ?? [], students));
  return TODO_ORDER.flatMap((key) => {
    const list = buckets.get(key) ?? [];
    return list.length ? [{ key, rows: list }] : [];
  });
}

/** 점수가 있는 학생을 등수 순으로 앞에, 점수가 없는 학생은 넘겨받은 순서대로 뒤에. */
export function byRank(rows: readonly SessionListItem[], students: ReadonlyMap<string, OverviewStudent>): SessionListItem[] {
  const rank = (row: SessionListItem) => students.get(row.id)?.rank ?? null;
  const scored = rows.filter((r) => rank(r) !== null);
  const rest = rows.filter((r) => rank(r) === null);
  scored.sort((a, b) => rank(a)! - rank(b)! || a.student_name.localeCompare(b.student_name, "ko"));
  return [...scored, ...rest];
}

export interface CutMark {
  /** 이 학생 바로 아래에 선을 긋는다. */
  afterId: string;
  grade: Exclude<Grade, "C">;
  /** 등급 선의 점수(만점 기준, 반올림). */
  score: number;
  /** 그 등급의 인원. */
  count: number;
}

/**
 * 점수순 표에서 등급이 바뀌는 자리: "여기까지 A · 80점 이상 6명". 등수 순으로 정렬된 행을 받는다.
 * 그 등급의 학생이 없거나, 그 아래에 점수가 있는 학생이 없으면 선을 긋지 않는다.
 */
export function cutMarks(rows: readonly SessionListItem[], students: ReadonlyMap<string, OverviewStudent>, cuts: GradeCuts, maxScore: number): CutMark[] {
  const scored = rows.flatMap((row) => {
    const p = students.get(row.id)?.percent;
    return p === null || p === undefined ? [] : [{ id: row.id, grade: gradeOf(p, cuts) }];
  });
  const out: CutMark[] = [];
  for (const grade of ["A", "B"] as const) {
    const lastAt = scored.reduce((at, x, i) => (x.grade === grade ? i : at), -1);
    if (lastAt < 0 || lastAt === scored.length - 1) continue;
    out.push({ afterId: scored[lastAt]!.id, grade, score: Math.round(toScore(cuts[grade], maxScore)), count: scored.filter((x) => x.grade === grade).length });
  }
  return out;
}

function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v));
}
