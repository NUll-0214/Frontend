import type { Verdict } from "./types";

// ── 수업 단위 보기(백엔드 #26) ─────────────────────
// 과제의 `course`(수업 이름)가 같은 과제끼리 묶은 기록. 응답 모양은 백엔드 `API.md`의 `GET /api/courses/overview`가 기준.

/** 수업 노트 "자주 막힌 곳"의 계획: 다음 수업에서 다루기 → 다뤘어요 → 없음. */
export type StuckPlan = "next" | "done" | null;

export interface CourseAssignment {
  id: string;
  title: string;
  created_at: string;
  /** 응시가 끝난 학생 수. */
  completed: number;
  /** 응시가 끝난 답의 판정 분포(교수 판정 우선). */
  counts: Record<Verdict, number>;
  /** 평균 점수(만점 대비 %). 끝난 응시가 없으면 null. */
  mean_percent: number | null;
}

export interface CourseStudent {
  student_name: string;
  /** 과제 순서대로의 점수(%). 응시하지 않았으면 null. */
  percents: Array<number | null>;
  needs_check: number;
}

/** `falling` 이어서 내려감 · `dropped` 크게 내려감 · `rising` 이어서 오름 · `checks` 대면 확인 권장이 여러 번. */
export type WatchKind = "falling" | "dropped" | "rising" | "checks";

export interface CourseWatch {
  student_name: string;
  kind: WatchKind;
  /** 사실 한 줄("세 번 이어서 내려갔어요"). */
  label_ko: string;
  percents: Array<number | null>;
}

/** 강조한 내용의 낱말이 그 과제에서 몇 명의 답에 글자 그대로 나왔는지(판단이 아니라 낱말 찾기). */
export interface EmphasisCheck {
  assignment_id: string;
  title: string;
  said: number;
  total: number;
}

export interface EmphasisNote {
  id: string;
  text: string;
  keywords: string[];
  source: string;
  created_at: string;
  checks: EmphasisCheck[];
}

export interface StuckItem {
  assignment_id: string;
  title: string;
  count: number;
  total: number;
}

export interface StuckNote {
  concept: string;
  plan: StuckPlan;
  items: StuckItem[];
}

export interface CourseOverview {
  course: string;
  /** 오래된 순. */
  assignments: CourseAssignment[];
  students: CourseStudent[];
  watch: CourseWatch[];
  notes: { emphasis: EmphasisNote[]; stuck: StuckNote[] };
}

export interface EmphasisInput {
  text: string;
  keywords: string[];
  source: string;
}

// ── 화면 계산 ─────────────────────

/** 수업 화면 주소. 수업 이름에는 한글·공백·로마 숫자가 섞인다. */
export function courseHref(course: string): string {
  return `/courses/${encodeURIComponent(course)}`;
}

/** 다음 계획: 없음 → 다음 수업에서 다루기 → 다뤘어요 → 없음. */
export function nextPlan(plan: StuckPlan): StuckPlan {
  return plan === null ? "next" : plan === "next" ? "done" : null;
}

export interface BarSegment {
  verdict: Verdict;
  /** 막대 위쪽 끝(0 = 맨 위). */
  y: number;
  height: number;
  /** 이 판정의 비율(반올림한 %). */
  percent: number;
}

/** 막대 아래에서 위로 쌓는 순서: 설명 못함 → 부분 이해 → 이해함. */
const STACK: readonly Verdict[] = ["not_explained", "partial", "understood"];

/**
 * 과제 하나의 판정 분포를 높이 `height`인 세로 막대 하나로 쌓는다(아래에서 위로 설명 못함·부분 이해·이해함).
 * 칸 높이의 합은 늘 `height`. 판정이 하나도 없으면 빈 배열, 0명인 판정은 칸을 만들지 않는다.
 */
export function stackBar(counts: Record<Verdict, number>, height: number): BarSegment[] {
  const total = STACK.reduce((sum, v) => sum + Math.max(0, counts[v]), 0);
  if (total === 0) return [];
  const out: BarSegment[] = [];
  let bottom = height;
  for (const v of STACK) {
    const n = Math.max(0, counts[v]);
    if (n === 0) continue;
    const h = (height * n) / total;
    bottom -= h;
    out.push({ verdict: v, y: bottom, height: h, percent: Math.round((100 * n) / total) });
  }
  // 나눗셈 오차로 맨 위가 0에서 조금 비켜나지 않게 맞춘다
  const top = out[out.length - 1];
  if (top) {
    top.height += top.y;
    top.y = 0;
  }
  return out;
}

export interface SparkPoint {
  x: number;
  y: number;
  percent: number;
}

/**
 * 점수 흐름(과제 순서대로의 %)을 너비 `width`·높이 `height`의 작은 꺾은선 좌표로. 응시하지 않은 과제(null)는 점을 찍지 않고 건너뛴다.
 * x는 과제 자리(첫 과제 = 왼쪽 끝 `pad`, 마지막 = 오른쪽 끝), y는 0% = 아래 `pad`, 100% = 위 `pad`. 과제가 하나면 가운데.
 */
export function sparkPoints(percents: ReadonlyArray<number | null>, width: number, height: number, pad = 4): SparkPoint[] {
  const n = percents.length;
  const out: SparkPoint[] = [];
  percents.forEach((p, i) => {
    if (p === null || !Number.isFinite(p)) return;
    const clamped = Math.min(100, Math.max(0, p));
    const x = n === 1 ? width / 2 : pad + (i * (width - 2 * pad)) / (n - 1);
    const y = height - pad - ((height - 2 * pad) * clamped) / 100;
    out.push({ x, y, percent: p });
  });
  return out;
}

/** 점수 흐름 글자: "62 → 40 → 15". 응시하지 않은 과제는 "–". */
export function percentFlow(percents: ReadonlyArray<number | null>): string {
  return percents.map((p) => (p === null ? "–" : String(Math.round(p)))).join(" → ");
}

/** 눈여겨볼 학생의 색: 내려감 = 설명 못함 색, 오름 = 이해함 색, 대면 확인 권장 = 부분 이해 색. 색만이 아니라 문장이 함께 간다. */
export function watchTone(kind: WatchKind | string): Verdict | "plain" {
  if (kind === "falling" || kind === "dropped") return "not_explained";
  if (kind === "rising") return "understood";
  if (kind === "checks") return "partial";
  return "plain";
}

/** 긴 과제 제목을 줄인다(끝에 "…"). */
export function shortTitle(title: string, max = 12): string {
  const chars = Array.from(title.trim());
  return chars.length <= max ? chars.join("") : `${chars.slice(0, max - 1).join("").trimEnd()}…`;
}

/** "심장, 신장 ,심장" → ["심장", "신장"]. 쉼표(, ， 、)로 나누고 앞뒤 공백·빈 칸·겹친 낱말을 뺀다. */
export function parseKeywords(raw: string): string[] {
  const out: string[] = [];
  for (const part of raw.split(/[,，、]/)) {
    const word = part.trim();
    if (word && !out.includes(word)) out.push(word);
  }
  return out;
}

/** 낱말 묶음 글자: ["심장", "신장"] → "심장·신장". */
export function keywordLabel(keywords: readonly string[]): string {
  return keywords.join("·");
}

/** 낱말 뒤에 붙는 주격 조사: 받침이 있으면 "이", 없으면 "가". 한글로 끝나지 않으면 "이(가)". */
export function subjectParticle(word: string): string {
  const last = word.trim().at(-1);
  if (!last) return "이(가)";
  const code = last.charCodeAt(0) - 0xac00;
  if (code < 0 || code > 11171) return "이(가)";
  return code % 28 === 0 ? "가" : "이";
}

export const EMPHASIS_LIMITS = { text: 200, keywords: 5, keyword: 20, source: 60 } as const;

/** 강조한 내용을 더하기 전에 고칠 곳(첫 문장 하나). 없으면 null. 서버 검증(#26)과 같은 범위. */
export function emphasisProblem(input: EmphasisInput): string | null {
  const text = input.text.trim();
  if (!text) return "강조한 내용을 한 문장으로 적어 주세요.";
  if (Array.from(text).length > EMPHASIS_LIMITS.text) return `문장은 ${EMPHASIS_LIMITS.text}자 안으로 적어 주세요.`;
  if (input.keywords.length === 0) return "학생 답에서 찾을 낱말을 하나 이상 적어 주세요.";
  if (input.keywords.length > EMPHASIS_LIMITS.keywords) return `찾을 낱말은 ${EMPHASIS_LIMITS.keywords}개까지예요.`;
  if (input.keywords.some((k) => Array.from(k).length > EMPHASIS_LIMITS.keyword)) return `낱말 하나는 ${EMPHASIS_LIMITS.keyword}자 안으로 적어 주세요.`;
  if (Array.from(input.source.trim()).length > EMPHASIS_LIMITS.source) return `출처는 ${EMPHASIS_LIMITS.source}자 안으로 적어 주세요.`;
  return null;
}
