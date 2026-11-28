import type { CriterionLevels, JudgmentResult, Verdict } from "./types";

/**
 * 기준별로 나란히 보기(`GET /api/assignments/{id}/criteria/{index}/answers`, 백엔드 이슈 #24)의 응답 모양과
 * 화면 계산(세 줄로 나누기, 묶어서 확정 대상, 키보드 이동, 판단 뒤 바로 옮기기).
 */

/** 같은 수준 안 조정: 조금 덜 / 그대로 / 조금 더(백엔드 이슈 #23). */
export type Adjust = -1 | 0 | 1;

/** 직접 볼 답. 교수 판단이 없는 답에만 붙는다. `code`는 `signals` · `rule_based` · `between_levels`. */
export interface AnswerLook {
  code: string;
  label_ko: string;
}

export interface CriterionAnswer {
  session_id: string;
  student_name: string;
  question_id: string;
  /** 그 학생에게 실제로 나간 질문 문장(학생마다 다르다). */
  question: string;
  /** 교수 판단이 있으면 그것, 없으면 AI 제안. */
  verdict: Verdict;
  ai_verdict: Verdict;
  by_professor: boolean;
  adjust: Adjust;
  comment: string;
  summary: string;
  quote: string | null;
  concepts_explained: string[];
  concepts_missing: string[];
  look: AnswerLook | null;
  needs_check: boolean;
  audio_url: string | null;
  duration_sec: number | null;
}

export interface CriterionAnswersCriterion {
  index: number;
  title: string;
  weight: number;
  levels: CriterionLevels;
  ask: string;
  fixed_question: string | null;
}

export interface CriterionAnswers {
  assignment_id: string;
  criterion: CriterionAnswersCriterion;
  counts: Record<Verdict, number>;
  judged: number;
  total: number;
  /** 응시가 끝난 학생만. 판정(이해함 → 부분 이해 → 설명 못함) → adjust 큰 것 → 이름 순. */
  answers: CriterionAnswer[];
}

/** 묶음 판단 한 건(`PUT /api/assignments/{id}/judgments`의 `items[]`). */
export interface JudgmentItem {
  session_id: string;
  question_id: string;
  verdict: Verdict;
  adjust: Adjust;
}

export interface BulkJudgmentResult {
  updated: number;
  skipped: Array<{ session_id: string; question_id: string; reason: string }>;
}

/** 한 건 판단(`PUT …/judgment`)의 응답. 조정·한마디는 그 필드를 아는 서버만 싣는다. */
export interface AnswerJudgmentResult extends JudgmentResult {
  professor_adjust?: number;
  professor_comment?: string | null;
}

/** 세 줄의 순서(왼쪽부터). */
export const LANES: readonly Verdict[] = ["understood", "partial", "not_explained"];

export type Lanes = Record<Verdict, CriterionAnswer[]>;

/** 답 하나를 가리키는 열쇠(같은 학생이 한 기준에 답 하나지만 질문 id까지 묶어 둔다). */
export function answerKey(a: Pick<CriterionAnswer, "session_id" | "question_id">): string {
  return `${a.session_id}:${a.question_id}`;
}

/** 답을 판정별 세 줄로 나눈다. 줄 안 순서는 서버가 준 순서 그대로(화면이 등수를 매기지 않는다). */
export function splitLanes(answers: readonly CriterionAnswer[]): Lanes {
  const lanes: Lanes = { understood: [], partial: [], not_explained: [] };
  for (const a of answers) lanes[a.verdict].push(a);
  return lanes;
}

/**
 * "N명 이대로 확정"의 대상: 그 줄에서 직접 볼 답이 아니고 아직 교수 판단이 없는 답.
 * 직접 볼 답은 한 건씩만 판단한다(묶음은 교수가 한 줄 근거를 본 답에만 — 원칙 1).
 */
export function bulkTargets(lane: readonly CriterionAnswer[]): JudgmentItem[] {
  return lane
    .filter((a) => !a.by_professor && !a.look)
    .map((a) => ({ session_id: a.session_id, question_id: a.question_id, verdict: a.verdict, adjust: a.adjust }));
}

/** 묶어서 확정에서 빠지는 직접 볼 답의 수(확인 문구에 쓴다). 이미 교수가 판단한 답은 세지 않는다. */
export function bulkLookCount(lane: readonly CriterionAnswer[]): number {
  return lane.filter((a) => !a.by_professor && a.look).length;
}

export type Move = "up" | "down" | "left" | "right";

/**
 * 키보드로 카드 고르기. ↑↓는 같은 줄 안, ←→는 옆 줄(빈 줄은 건너뛴다)의 같은 높이(없으면 맨 아래) 카드.
 * 아무것도 고르지 않았거나 고른 카드가 사라졌으면 첫 카드를 고른다. 카드가 하나도 없으면 null.
 */
export function moveCursor(lanes: Lanes, current: string | null, move: Move): string | null {
  const pos = locate(lanes, current);
  if (!pos) return firstKey(lanes);
  const lane = lanes[LANES[pos.lane]!];
  if (move === "up" || move === "down") {
    const row = Math.max(0, Math.min(lane.length - 1, pos.row + (move === "down" ? 1 : -1)));
    return answerKey(lane[row]!);
  }
  const step = move === "right" ? 1 : -1;
  for (let i = pos.lane + step; i >= 0 && i < LANES.length; i += step) {
    const next = lanes[LANES[i]!];
    if (next.length > 0) return answerKey(next[Math.min(pos.row, next.length - 1)]!);
  }
  return current;
}

/**
 * 판단한 뒤 고를 카드: 판단한 카드가 있던 줄에서 바로 아래 카드, 없으면 바로 위 카드, 그 줄이 비면 그 카드 그대로.
 * 키보드로 한 줄을 위에서부터 차례로 판단해 내려가게 한다.
 */
export function nextAfterJudge(lanes: Lanes, key: string): string {
  const pos = locate(lanes, key);
  if (!pos) return key;
  const lane = lanes[LANES[pos.lane]!];
  const below = lane[pos.row + 1];
  if (below) return answerKey(below);
  const above = lane[pos.row - 1];
  return above ? answerKey(above) : key;
}

/** 조정 한 칸 올리기·내리기(-1 ~ +1). */
export function stepAdjust(adjust: Adjust, step: 1 | -1): Adjust {
  return Math.max(-1, Math.min(1, adjust + step)) as Adjust;
}

/**
 * 교수 판단을 화면에 바로 반영한다(낙관적 갱신). 판단한 카드는 그 판정 줄로 옮겨 가고,
 * 다른 카드의 순서는 건드리지 않는다. 옮겨 간 카드는 서버 순서 규칙(조정 큰 것 → 이름)대로 그 줄에 끼운다.
 * 인원·교수 판단 수도 다시 센다.
 */
export function applyJudgments(data: CriterionAnswers, items: readonly JudgmentItem[]): CriterionAnswers {
  const byKey = new Map(items.map((it) => [answerKey(it), it]));
  const moved: CriterionAnswer[] = [];
  const kept: CriterionAnswer[] = [];
  for (const a of data.answers) {
    const it = byKey.get(answerKey(a));
    if (!it) kept.push(a);
    else {
      // 교수가 판단한 답은 더 이상 직접 볼 답이 아니다(서버도 look을 null로 돌려준다)
      const next = { ...a, verdict: it.verdict, adjust: it.adjust, by_professor: true, look: null };
      // 같은 줄·같은 조정으로 확정만 하면 제자리에 둔다
      if (next.verdict === a.verdict && next.adjust === a.adjust) kept.push(next);
      else moved.push(next);
    }
  }
  let answers = kept;
  for (const m of moved) answers = insertInOrder(answers, m);
  return { ...data, answers, ...recount(answers) };
}

function insertInOrder(list: readonly CriterionAnswer[], card: CriterionAnswer): CriterionAnswer[] {
  const rank = LANES.indexOf(card.verdict);
  const at = list.findIndex((a) => {
    const r = LANES.indexOf(a.verdict);
    if (r !== rank) return r > rank;
    if (a.adjust !== card.adjust) return a.adjust < card.adjust;
    return a.student_name.localeCompare(card.student_name, "ko") > 0;
  });
  const out = [...list];
  out.splice(at === -1 ? out.length : at, 0, card);
  return out;
}

function recount(answers: readonly CriterionAnswer[]) {
  const counts: Record<Verdict, number> = { understood: 0, partial: 0, not_explained: 0 };
  for (const a of answers) counts[a.verdict] += 1;
  return { counts, judged: answers.filter((a) => a.by_professor).length, total: answers.length };
}

function locate(lanes: Lanes, key: string | null): { lane: number; row: number } | null {
  if (key === null) return null;
  for (let lane = 0; lane < LANES.length; lane++) {
    const row = lanes[LANES[lane]!].findIndex((a) => answerKey(a) === key);
    if (row !== -1) return { lane, row };
  }
  return null;
}

function firstKey(lanes: Lanes): string | null {
  for (const v of LANES) {
    const first = lanes[v][0];
    if (first) return answerKey(first);
  }
  return null;
}

/** 녹음 길이 "0:30". 길이를 모르면 null. */
export function formatDuration(sec: number | null | undefined): string | null {
  if (sec === null || sec === undefined || !Number.isFinite(sec) || sec < 0) return null;
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
