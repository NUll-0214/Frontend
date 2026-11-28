import type { SessionStatus, Verdict } from "@/domain/types";

// 과제 한눈에(`GET /api/assignments/{id}/overview`)와 채점 설정(`PUT …/grading`)의 응답 모양.
// 백엔드 이슈 #24(overview)·#23(grading·grades.csv)의 계약 그대로다. 기준 번호(`index`·`criterion`)는 0부터.

/** 등급 선: 만점 대비 %. `A` 이상이면 A, `B` 이상이면 B, 아니면 C. 늘 `0 < B < A ≤ 100`. */
export interface GradeCuts {
  A: number;
  B: number;
}

export type Grade = "A" | "B" | "C";

export interface GradeSummary {
  /** 점수가 있는(응시가 끝난) 학생 수. */
  count: number;
  mean: number | null;
  median: number | null;
  grades: Record<Grade, number>;
  /** 교수 판단이 다 끝나 점수가 확정된 학생 수. */
  final: number;
}

export interface OverviewGrading {
  max_score: number;
  partial_percent: number;
  cuts: GradeCuts;
  summary: GradeSummary;
}

/** 직접 볼 답의 이유. code = signals | rule_based | between_levels. */
export interface LookReason {
  code: string;
  label_ko: string;
}

export interface OverviewAttention {
  /** 응시가 끝난 학생들의 답 수. */
  answers: number;
  /** 그 가운데 교수님이 직접 볼 답 수. */
  look: number;
  reasons: Array<LookReason & { count: number }>;
  /** 직접 볼 답 가운데 첫 번째(등수 순 → 기준 순). 없으면 null. */
  first: { session_id: string; question_id: string } | null;
}

export interface StuckConcept {
  concept: string;
  count: number;
  session_ids: string[];
}

export interface OverviewCriterion {
  index: number;
  title: string;
  weight: number;
  asked: number;
  judged: number;
  counts: { understood: number; partial: number; not_explained: number };
  follow_up_drop: number;
  /** 많이 빠진 개념(2명 이상, 많은 순으로 3개까지). */
  stuck: StuckConcept[];
}

export interface OverviewAnswer {
  criterion: number;
  question_id: string;
  verdict: Verdict | null;
  ai_verdict: Verdict | null;
  by_professor: boolean;
  adjust: number;
  look: LookReason | null;
}

/** 그 학생의 가장 약했던 답에서 한 말. `summary`는 평가 요약, `quote`는 근거 구절(원문 그대로). */
export interface StudentSaid {
  criterion: number;
  question_id: string;
  verdict: Verdict | null;
  summary: string;
  quote: string | null;
}

export interface OverviewStudent {
  session_id: string;
  student_name: string;
  status: SessionStatus;
  needs_check: boolean | null;
  score: number | null;
  percent: number | null;
  rank: number | null;
  grade: Grade | null;
  final: boolean;
  answers: OverviewAnswer[];
  said: StudentSaid | null;
}

export interface AssignmentOverview {
  assignment_id: string;
  counts: { students: number; completed: number; in_progress: number; awaiting_review: number; reviewed: number; needs_check: number };
  grading: OverviewGrading;
  attention: OverviewAttention;
  criteria: OverviewCriterion[];
  students: OverviewStudent[];
}

/** `PUT /api/assignments/{id}/grading` 본문. 둘 다 선택. */
export interface GradingInput {
  partial_percent?: number;
  cuts?: GradeCuts;
}
