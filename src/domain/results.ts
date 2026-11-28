// 학생에게 결과 보내기(백엔드 이슈 #25, 프론트 이슈 #27).
// 학생에게 나가는 것은 교수가 판단한 것만이다. AI 제안·근거, 확인 신호, 대면 확인 권장, 다른 학생 정보는 어떤 설정에서도 나가지 않는다.
import type { TurnKind, Verdict } from "./types";

/** 교수가 켜고 끄는 항목. 교수님 판단은 늘 나가므로 여기에 없다. */
export interface ResultsShow {
  comment: boolean;
  answers: boolean;
  review_points: boolean;
  score: boolean;
}

/** 과제의 결과 공개 설정(`Assignment.results`). `ready`는 모든 질문에 교수 판단이 끝난 학생 수. */
export interface AssignmentResults {
  released: boolean;
  released_at: string | null;
  ready: number;
  show: ResultsShow;
}

/** `PUT /api/assignments/{id}/results` 본문. 뺀 것은 그대로 둔다. */
export interface ResultsUpdate {
  released?: boolean;
  show?: Partial<ResultsShow>;
}

export interface ResultAnswer {
  turn_id: string;
  kind: TurnKind;
  prompt: string;
  transcript: string;
  /** 학생용 녹음 주소(`/api/sessions/{id}/result/audio/{turn_id}`). 녹음이 없으면 null. */
  audio_url: string | null;
  duration_sec: number;
}

export interface ResultItem {
  order: number;
  criterion_title: string;
  verdict: Verdict;
  verdict_label_ko: string;
  /** 교수님의 한마디. 꺼졌거나 비어 있으면 null. */
  comment: string | null;
  question: string;
  /** 꺼지면 null. 본 답 → 꼬리 답 순서. */
  answers: ResultAnswer[] | null;
  /** 물었는데 설명하지 못한 내용. 꺼지면 null. */
  review_points: string[] | null;
}

export interface ResultScore {
  value: number;
  max: number;
  rank: number;
  total: number;
}

export interface ReadyResult {
  status: "ready";
  student_name: string;
  professor_name: string;
  assignment: { course: string; title: string };
  released_at: string | null;
  items: ResultItem[];
  /** 점수가 꺼져 있으면 null. */
  score: ResultScore | null;
}

/** `GET /api/sessions/{id}/result`. 공개 전·판단 전에는 `{ status }`만 온다. */
export type StudentResult = { status: "not_released" } | { status: "waiting" } | ReadyResult;

export const DEFAULT_RESULTS_SHOW: ResultsShow = { comment: true, answers: true, review_points: true, score: false };

/** 결과 공개 설정. 아직 이 필드를 주지 않는 서버면 공개 전·준비된 학생 0명으로 본다. */
export function resultsOf(assignment: { results?: AssignmentResults | null }): AssignmentResults {
  const r = assignment.results;
  if (!r) return { released: false, released_at: null, ready: 0, show: { ...DEFAULT_RESULTS_SHOW } };
  return { ...r, show: { ...DEFAULT_RESULTS_SHOW, ...r.show } };
}

/**
 * 서버 응답을 학생 화면이 그릴 모양으로 좁힌다. `ready`가 아니면 상태만 남긴다(서버가 무엇을 더 실어 보내도 판정은 화면에 닿지 않는다).
 * 모양이 맞지 않으면 null(안내를 그리지 않는다).
 */
export function narrowResult(raw: unknown): StudentResult | null {
  if (!raw || typeof raw !== "object") return null;
  const status = (raw as { status?: unknown }).status;
  if (status === "not_released" || status === "waiting") return { status };
  if (status !== "ready") return null;
  const r = raw as ReadyResult;
  return { ...r, items: Array.isArray(r.items) ? r.items : [], score: r.score ?? null };
}

/** 교수가 끈 항목을 지운다. 미리 보기가 실제 학생 화면과 같은 규칙을 따르게 한다(서버도 같은 규칙으로 null을 준다). */
export function applyShow(result: ReadyResult, show: ResultsShow): ReadyResult {
  return {
    ...result,
    score: show.score ? result.score : null,
    items: result.items.map((it) => ({
      ...it,
      comment: show.comment && it.comment?.trim() ? it.comment : null,
      answers: show.answers ? it.answers : null,
      review_points: show.review_points ? it.review_points : null,
    })),
  };
}

const PREVIEW_VERDICTS: readonly Verdict[] = ["understood", "partial", "partial", "not_explained"];
const VERDICT_LABEL: Record<Verdict, string> = { understood: "이해함", partial: "부분 이해", not_explained: "설명 못함" };

/** 교수 미리 보기용 예시 값. 과제의 수업·제목·기준은 실제 것을 쓰고, 학생 쪽 내용은 예시임이 드러나게 적는다. */
export function previewResult(
  assignment: { course: string; title: string; criteria: ReadonlyArray<{ title: string }> },
  professorName: string,
): ReadyResult {
  const criteria = assignment.criteria.length > 0 ? assignment.criteria : [{ title: "첫 번째 기준" }];
  return {
    status: "ready",
    student_name: "예시 학생",
    professor_name: professorName,
    assignment: { course: assignment.course, title: assignment.title },
    released_at: null,
    score: { value: 80, max: 100, rank: 8, total: 22 },
    items: criteria.slice(0, 4).map((c, i) => {
      const verdict = PREVIEW_VERDICTS[i % PREVIEW_VERDICTS.length]!;
      return {
        order: i + 1,
        criterion_title: c.title,
        verdict,
        verdict_label_ko: VERDICT_LABEL[verdict],
        comment: "판단할 때 적은 한마디가 여기에 나가요.",
        question: "이 기준으로 물은 질문",
        answers: [{ turn_id: `preview-${i}`, kind: "main", prompt: "이 기준으로 물은 질문", transcript: "학생이 말한 것을 받아쓴 글이 여기에 보여요.", audio_url: null, duration_sec: 30 }],
        review_points: verdict === "understood" ? [] : ["설명하지 못한 내용"],
      };
    }),
  };
}

/** 30.4 → "0:30". */
export function formatDuration(sec: number): string {
  const total = Math.max(0, Math.round(Number.isFinite(sec) ? sec : 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** "2026-11-26T14:10:00Z" → "11월 26일 23:10"(이 기기 시간대). 읽지 못하면 빈 글자. */
export function formatReleasedAt(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${hh}:${mm}`;
}

/** 65 → "65", 65.5 → "65.5". */
export function formatScore(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/** 응시 끝 화면의 안내. `ready`면 결과가 나왔다고, 아니면 교수님이 확인 중이라고만 말한다. */
export function resultNotice(status: StudentResult["status"]): { title: string; body: string; ready: boolean } {
  return status === "ready"
    ? { title: "결과가 나왔어요", body: "교수님이 확인한 결과를 볼 수 있어요.", ready: true }
    : { title: "교수님이 확인 중이에요", body: "나중에 이 링크를 다시 열어 주세요.", ready: false };
}

/** 학생에게 알릴 문장(교수가 복사해 공지에 붙인다). */
export const RESULT_ANNOUNCEMENT = "응시했던 링크를 다시 열면 결과가 보여요.";
