import type {
  AnswerPayload,
  Assignment,
  AssignmentPublic,
  ClassMap,
  CreateAssignmentInput,
  Criterion,
  JoinInput,
  Question,
  ReviewQueue,
  EvidenceWindow,
  FaceCheck,
  Health,
  JudgmentResult,
  Pairing,
  PairResult,
  Problem,
  ProfessorProfile,
  RecordingChunkResult,
  RecordingConsent,
  RecordingFinishResult,
  RecordingSource,
  SessionRecordings,
  Report,
  Sample,
  Session,
  SessionListItem,
  SpeechLine,
  StartSessionInput,
  SubmissionBody,
  TurnAnswerResult,
  Verdict,
} from "@/domain/types";
import type { FieldError } from "@/domain/limits";
import {
  withRecordingDefaults,
  withReportRecordingDefaults,
  withSessionRecordingDefaults,
  type RawAssignment,
  type RawReport,
  type RawSession,
  type WithoutRecording,
} from "@/domain/recording";
import { ApiError, type ExplainApi } from "./ExplainApi";
import { narrowResult, type ResultsUpdate, type StudentResult } from "@/domain/results";
import { loadProfessorToken, withProfessorToken, withProfessorTokenQuery } from "./professorToken";
import type { Adjust, AnswerJudgmentResult, BulkJudgmentResult, CriterionAnswers, JudgmentItem } from "@/domain/criterionAnswers";
import type { AssignmentOverview, GradingInput } from "@/domain/overview";

type Fetch = typeof fetch;

/** fetch 기반 어댑터. baseUrl 은 비워 두면 같은 출처(/api, Vite 프록시)를 쓴다. */
export class HttpExplainApi implements ExplainApi {
  constructor(
    private readonly baseUrl = "",
    private readonly fetchImpl: Fetch = (...args) => fetch(...args),
    /** 이 기기에 저장된 교수 토큰(이슈 #6). 요청마다 읽어서, 저장한 직후 요청부터 바로 쓰인다. */
    private readonly professorToken: () => string | null = loadProfessorToken,
  ) {}

  // ── 공통 ──
  /** timeoutMs 안에 답이 없으면 끊는다. 받아쓰기·평가가 멈춰도 학생이 무한정 기다리지 않게. */
  private async request<T>(path: string, init: RequestInit = {}, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<T> {
    let res: Response;
    try {
      // 교수 토큰이 저장돼 있으면 싣는다. 토큰을 비워 둔 서버는 무시하고, 학생 기기에는 저장된 토큰이 없다.
      const withToken = withProfessorToken(init, this.professorToken());
      res = await this.fetchImpl(this.baseUrl + path, { ...withToken, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      if (e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError"))
        throw new ApiError(0, "timeout", "서버 응답이 너무 늦어요. 잠시 뒤 다시 시도해 주세요.");
      throw new ApiError(0, "network", "서버에 연결하지 못했어요. 네트워크를 확인한 뒤 다시 시도해 주세요.");
    }
    if (!res.ok) throw await toApiError(res);
    if (res.status === 204) return undefined as T;
    const type = res.headers.get("content-type") ?? "";
    return (type.includes("json") ? await res.json() : undefined) as T;
  }

  private json<T>(path: string, method: string, body?: unknown): Promise<T> {
    return this.request<T>(path, jsonInit(method, body));
  }

  // 녹화 필드를 아직 모르는 서버의 응답도 화면에는 늘 채워진 모양으로 준다(이슈 #10). 과제·세션·리포트를 받는 곳은 모두 여기를 거친다.
  private async session(path: string, init?: RequestInit, timeoutMs?: number): Promise<Session> {
    return withSessionRecordingDefaults(await this.request<RawSession>(path, init, timeoutMs));
  }
  private async assignment(path: string, init?: RequestInit): Promise<Assignment> {
    return withRecordingDefaults(await this.request<RawAssignment>(path, init));
  }

  // ── 교수 ──
  health() {
    return this.request<Health>("/api/health");
  }
  getProfile() {
    return this.request<ProfessorProfile>("/api/profile");
  }
  putProfile(profile: ProfessorProfile) {
    return this.json<ProfessorProfile>("/api/profile", "PUT", profile);
  }
  listSamples() {
    return this.request<Sample[]>("/api/samples");
  }
  startSession(input: StartSessionInput, idempotencyKey?: string) {
    const { path, headers } = submitTarget("/api/sessions", idempotencyKey);
    const extra = { mode: input.mode, scenario: input.scenario ?? undefined, exam_mode: input.exam_mode };
    if (input.source.kind === "pdf") {
      const form = new FormData();
      form.set("student_name", input.student_name);
      form.set("file", input.source.file);
      form.set("mode", input.mode);
      form.set("exam_mode", input.exam_mode);
      if (input.scenario) form.set("scenario", input.scenario);
      return this.session(path, { method: "POST", body: form, headers }, SLOW_TIMEOUT_MS);
    }
    return this.session(
      path,
      {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ student_name: input.student_name, source: input.source, ...extra }),
      },
      SLOW_TIMEOUT_MS,
    );
  }
  listSessions() {
    return this.request<SessionListItem[]>("/api/sessions");
  }
  async getReport(sessionId: string): Promise<Report> {
    return withReportRecordingDefaults(await this.request<RawReport>(`/api/sessions/${enc(sessionId)}/report`));
  }
  getRecordings(sessionId: string) {
    return this.request<SessionRecordings>(`/api/sessions/${enc(sessionId)}/recordings`);
  }
  async deleteRecordings(sessionId: string) {
    await this.request<void>(`/api/sessions/${enc(sessionId)}/recordings`, { method: "DELETE" });
  }
  putJudgment(sessionId: string, questionId: string, verdict: Verdict | null) {
    return this.json<JudgmentResult>(
      `/api/sessions/${enc(sessionId)}/questions/${enc(questionId)}/judgment`,
      "PUT",
      { verdict },
    );
  }
  recordFaceCheck(sessionId: string, status: FaceCheck["status"], note: string) {
    return this.json<FaceCheck>(`/api/sessions/${enc(sessionId)}/check`, "POST", { status, note });
  }
  async getEvidence(sessionId: string, questionId: string) {
    const res = await this.request<{ windows: EvidenceWindow[] } | EvidenceWindow[]>(
      `/api/sessions/${enc(sessionId)}/evidence?question_id=${enc(questionId)}`,
    );
    return Array.isArray(res) ? res : res.windows;
  }
  async seedDemo() {
    await this.request<unknown>("/api/demo/seed", { method: "POST" });
  }
  /**
   * `<img>`·`<audio>`·`<video>`가 여는 주소(쪽 그림, 녹음, 녹화, 증거 사진, 질문 읽어 주기)는 모두 여기를 거친다.
   * 이 요청들은 헤더를 실을 수 없어서, 이 기기에 교수 토큰이 저장돼 있으면 `/api/…` 주소에 `professor_token`을
   * 붙인다(이슈 #11 댓글, API.md §0-1 미디어). 학생 세션 토큰(`?session_token=`)은 아직 보관하지 않는다.
   */
  assetUrl(path: string) {
    const url = path.startsWith("http") ? path : this.baseUrl + path;
    // 우리 서버의 경로에만 붙인다. 외부 주소(http로 시작하는 원래 값)에는 토큰을 보내지 않는다.
    return path.startsWith("/api/") ? withProfessorTokenQuery(url, this.professorToken()) : url;
  }

  // ── 과제 ──
  async listAssignments(): Promise<Assignment[]> {
    return (await this.request<RawAssignment[]>("/api/assignments")).map(withRecordingDefaults);
  }
  getAssignment(id: string) {
    return this.assignment(`/api/assignments/${enc(id)}`);
  }
  // 녹화 필드를 아직 주지 않는 서버면 근거 사진만(기본값)으로 채운다(이슈 #10과 같은 방식).
  async getPublicAssignment(id: string): Promise<AssignmentPublic> {
    return withRecordingDefaults(await this.request<WithoutRecording<AssignmentPublic, "recording">>(`/api/assignments/${enc(id)}/public`));
  }
  createAssignment(input: CreateAssignmentInput) {
    return this.assignment("/api/assignments", jsonInit("POST", input));
  }
  async draftGoals(instructions: string) {
    const r = await this.json<{ goals: string[] }>("/api/assignments/goals", "POST", { instructions });
    return r.goals;
  }
  joinAssignment(id: string, input: JoinInput, idempotencyKey?: string) {
    const { path, headers } = submitTarget(`/api/assignments/${enc(id)}/submissions`, idempotencyKey);
    const form = new FormData();
    form.set("student_name", input.student_name);
    if (input.source.kind === "file") form.set("file", input.source.file);
    else if (input.source.kind === "sample") form.set("sample_id", input.source.sample_id);
    else form.set("github_url", input.source.url);
    if (input.scenario) form.set("scenario", input.scenario);
    // 한글·워드·발표 자료는 서버에서 변환하므로 넉넉히 기다린다.
    return this.session(path, { method: "POST", body: form, headers }, SLOW_TIMEOUT_MS * 2);
  }
  getClassMap(id: string) {
    return this.request<ClassMap>(`/api/assignments/${enc(id)}/map`);
  }
  listAssignmentSessions(id: string) {
    return this.request<SessionListItem[]>(`/api/sessions?assignment_id=${enc(id)}`);
  }
  updateAssignment(id: string, input: CreateAssignmentInput) {
    return this.assignment(`/api/assignments/${enc(id)}`, jsonInit("PUT", input));
  }
  async draftRubric(instructions: string, rubricText?: string) {
    const r = await this.request<{ criteria: Criterion[] }>(
      "/api/assignments/rubric-draft",
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ instructions, rubric_text: rubricText || undefined }) },
      SLOW_TIMEOUT_MS,
    );
    return r.criteria;
  }
  previewAssignment(id: string, source: { kind: "file"; file: File } | { kind: "sample"; sample_id: string }) {
    const form = new FormData();
    if (source.kind === "file") form.set("file", source.file);
    else form.set("sample_id", source.sample_id);
    return this.session(`/api/assignments/${enc(id)}/preview`, { method: "POST", body: form }, SLOW_TIMEOUT_MS * 2);
  }
  regenerateQuestion(sessionId: string, questionId: string, instruction?: string) {
    return this.request<Question>(
      `/api/sessions/${enc(sessionId)}/questions/${enc(questionId)}/regenerate`,
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ instruction: instruction || undefined }) },
      SLOW_TIMEOUT_MS,
    );
  }
  editQuestion(sessionId: string, questionId: string, prompt: string) {
    return this.json<Question>(`/api/sessions/${enc(sessionId)}/questions/${enc(questionId)}`, "PATCH", { prompt });
  }
  getReviewQueue(id: string) {
    return this.request<ReviewQueue>(`/api/assignments/${enc(id)}/review`);
  }
  /** 빈 배열은 보내지 않는다. 서버는 `session_ids: []`를 "대기 중인 학생 전부 열기"로 읽는다. */
  approveReview(id: string, sessionIds: string[]) {
    if (sessionIds.length === 0) return Promise.resolve({ opened: 0 });
    return this.json<{ opened: number }>(`/api/assignments/${enc(id)}/review/approve`, "POST", { session_ids: sessionIds });
  }

  // ── 공용 ──
  getSubmission(sessionId: string) {
    return this.request<SubmissionBody>(`/api/sessions/${enc(sessionId)}/submission`);
  }

  // ── 학생 ──
  getSession(id: string) {
    return this.session(`/api/sessions/${enc(id)}`);
  }
  retryGeneration(sessionId: string) {
    return this.session(`/api/sessions/${enc(sessionId)}/generation/retry`, { method: "POST" });
  }
  answerTurn(sessionId: string, questionId: string, turnId: string, p: AnswerPayload) {
    const form = new FormData();
    form.set("duration_sec", p.durationSec.toFixed(2));
    if (p.audio) form.set("audio", p.audio, fileNameFor(p.audio));
    if (p.transcript) form.set("transcript", p.transcript);
    if (p.deviceTranscript) form.set("device_transcript", p.deviceTranscript);
    const t = p.telemetry;
    form.set("shown_at_ms", String(Math.round(t.shown_at_ms)));
    form.set("record_started_ms", String(Math.round(t.record_started_ms)));
    if (t.speech_onset_ms !== null) form.set("speech_onset_ms", String(Math.round(t.speech_onset_ms)));
    form.set("speech_segments", JSON.stringify(t.speech_segments));
    form.set("visibility_events", JSON.stringify(t.visibility_events));
    form.set("interjections_shown", JSON.stringify(t.interjections_shown));
    return this.request<TurnAnswerResult>(
      `/api/sessions/${enc(sessionId)}/questions/${enc(questionId)}/turns/${enc(turnId)}/answer`,
      { method: "POST", body: form },
      SLOW_TIMEOUT_MS,
    );
  }
  async submitTap(sessionId: string, questionId: string, selected: string[], elapsedMs: number) {
    await this.json(`/api/sessions/${enc(sessionId)}/questions/${enc(questionId)}/tap`, "POST", {
      selected,
      elapsed_ms: Math.round(elapsedMs),
    });
  }
  async complete(sessionId: string) {
    await this.request(`/api/sessions/${enc(sessionId)}/complete`, { method: "POST" }, SLOW_TIMEOUT_MS);
  }
  createPairing(sessionId: string) {
    return this.request<Pairing>(`/api/sessions/${enc(sessionId)}/pairing`, { method: "POST" });
  }
  async uploadFrame(sessionId: string, channel: "screen" | "webcam", frame: Blob, capturedAtMs: number) {
    const form = new FormData();
    form.set("frame", frame, `${channel}.jpg`);
    form.set("captured_at_ms", String(Math.round(capturedAtMs)));
    await this.request(`/api/sessions/${enc(sessionId)}/frames?channel=${channel}`, { method: "POST", body: form });
  }
  async reportScreenSurface(sessionId: string, surface: string) {
    await this.json(`/api/sessions/${enc(sessionId)}/screen-surface`, "POST", { surface });
  }
  consentRecording(sessionId: string) {
    return this.json<RecordingConsent>(`/api/sessions/${enc(sessionId)}/recordings/consent`, "POST", { agreed: true });
  }
  /** 본문은 조각 바이트 그대로다(JSON·multipart 아님). `started_at_ms`는 줄 때만 붙인다. */
  uploadRecordingChunk(sessionId: string, source: RecordingSource, seq: number, blob: Blob, startedAtMs?: number) {
    const query = new URLSearchParams({ seq: String(seq) });
    if (startedAtMs !== undefined) query.set("started_at_ms", String(Math.round(startedAtMs)));
    return this.request<RecordingChunkResult>(
      `/api/sessions/${enc(sessionId)}/recordings/${enc(source)}/chunks?${query.toString()}`,
      { method: "POST", headers: { "Content-Type": blob.type }, body: blob },
      RECORDING_CHUNK_TIMEOUT_MS,
    );
  }
  finishRecording(sessionId: string, source: RecordingSource) {
    return this.request<RecordingFinishResult>(`/api/sessions/${enc(sessionId)}/recordings/${enc(source)}/finish`, { method: "POST" });
  }
  getSpeechLines() {
    return this.request<SpeechLine[]>("/api/speech/lines");
  }

  // ── 측면 카메라 ──
  pair(token: string) {
    return this.request<PairResult>(`/api/pair/${enc(token)}`, { method: "POST" });
  }
  async uploadSideFrame(sessionId: string, uploadToken: string, frame: Blob, capturedAtMs: number) {
    const form = new FormData();
    form.set("frame", frame, "side.jpg");
    form.set("captured_at_ms", String(Math.round(capturedAtMs)));
    await this.request(`/api/sessions/${enc(sessionId)}/side-frames`, {
      method: "POST",
      body: form,
      headers: { authorization: `Bearer ${uploadToken}` },
    });
  }

  // ── 멘토링 반영: 결과 보내기 ──
  putAssignmentResults(id: string, input: ResultsUpdate) {
    return this.assignment(`/api/assignments/${enc(id)}/results`, jsonInit("PUT", input));
  }
  /** 모양이 맞지 않는 응답은 오류로 돌려, 응시 끝 화면이 안내를 그리지 않게 한다. */
  async getSessionResult(sessionId: string): Promise<StudentResult> {
    const result = narrowResult(await this.request<unknown>(`/api/sessions/${enc(sessionId)}/result`));
    if (!result) throw new ApiError(0, "bad_result", "결과를 읽지 못했어요.");
    return result;
  }
  /** 학생 기기에서 여는 녹음 주소. 이 기기에 교수 토큰이 있어도 싣지 않는다(학생 응시 요청과 같은 방식). */
  studentAssetUrl(path: string) {
    return path.startsWith("http") ? path : this.baseUrl + path;
  }

  // ── 멘토링 반영: 기준별로 나란히 보기 ──
  getCriterionAnswers(assignmentId: string, index: number) {
    return this.request<CriterionAnswers>(`/api/assignments/${enc(assignmentId)}/criteria/${index}/answers`);
  }
  judgeAnswers(assignmentId: string, items: JudgmentItem[]) {
    return this.json<BulkJudgmentResult>(`/api/assignments/${enc(assignmentId)}/judgments`, "PUT", { items });
  }
  judgeAnswer({ sessionId, questionId, verdict, adjust }: { sessionId: string; questionId: string; verdict: Verdict; adjust: Adjust }) {
    return this.json<AnswerJudgmentResult>(
      `/api/sessions/${enc(sessionId)}/questions/${enc(questionId)}/judgment`,
      "PUT",
      { verdict, adjust },
    );
  }

  // ── 멘토링 반영: 과제 반 전체 ──
  getAssignmentOverview(id: string) {
    return this.request<AssignmentOverview>(`/api/assignments/${enc(id)}/overview`);
  }
  putGrading(id: string, input: GradingInput) {
    return this.assignment(`/api/assignments/${enc(id)}/grading`, jsonInit("PUT", input));
  }
  /** 성적표 CSV 주소. `<a download>`가 여는 주소라 헤더를 실을 수 없어 `assetUrl`로 교수 토큰을 붙인다. */
  gradesCsvUrl(id: string) {
    return this.assetUrl(`/api/assignments/${enc(id)}/grades.csv`);
  }

  // ── 멘토링 반영: 수업 화면 ──
  // 수업 이름에는 한글·공백·로마 숫자가 섞여 주소 조각이 아니라 쿼리(`?course=`)로 보낸다.
  getCourseOverview(course: string) {
    return this.request<import("@/domain/course").CourseOverview>(`/api/courses/overview?course=${enc(course)}`);
  }
  addEmphasisNote(course: string, input: import("@/domain/course").EmphasisInput) {
    return this.json<import("@/domain/course").EmphasisNote>(`/api/courses/notes/emphasis?course=${enc(course)}`, "POST", input);
  }
  async deleteEmphasisNote(course: string, noteId: string) {
    await this.request(`/api/courses/notes/emphasis/${enc(noteId)}?course=${enc(course)}`, { method: "DELETE" });
  }
  async setStuckPlan(course: string, concept: string, plan: import("@/domain/course").StuckPlan) {
    await this.json(`/api/courses/notes/stuck?course=${enc(course)}`, "PUT", { concept, plan });
  }

  // ── 멘토링 반영: 심사 화면 판단 ──
  judgeWithNote(sessionId: string, questionId: string, note: import("@/domain/basis").JudgmentNote) {
    return this.json<import("./ExplainApi").JudgedWithNote>(`/api/sessions/${enc(sessionId)}/questions/${enc(questionId)}/judgment`, "PUT", note);
  }
}

const enc = encodeURIComponent;
const DEFAULT_TIMEOUT_MS = 20_000;
/**
 * 받아쓰기 + AI 꼬리질문, 질문 생성(깃허브 내려받기 포함), 최종 평가.
 * 질문 생성이 60초를 넘겨 화면만 실패하고 서버에는 응시가 생기던 문제(이슈 #5)의 임시 조치로 120초.
 * 과제 입장·미리 보기는 이 값의 두 배(240초).
 */
const SLOW_TIMEOUT_MS = 120_000;
/** 녹화 조각 하나(8MB 이하)를 올리는 제한 시간(이슈 #10). */
const RECORDING_CHUNK_TIMEOUT_MS = 60_000;

function jsonInit(method: string, body?: unknown): RequestInit {
  return {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
}

/**
 * 응시를 만드는 두 요청(`/api/sessions`, `/api/assignments/{id}/submissions`)의 주소와 헤더.
 * 키가 있으면 비동기 접수(`?async=1` + `Idempotency-Key`, 이슈 #5)로, 없으면 예전 동기 요청 그대로 보낸다.
 * 키 없이 비동기로 보내면 다시 보낼 때 같은 응시로 이어지지 않으므로(이슈 "하지 말 것") 둘을 함께 켠다.
 */
function submitTarget(path: string, idempotencyKey: string | undefined): { path: string; headers: Record<string, string> } {
  if (!idempotencyKey) return { path, headers: {} };
  return { path: `${path}?async=1`, headers: { "Idempotency-Key": idempotencyKey } };
}

function fileNameFor(blob: Blob) {
  if (blob.type.includes("mp4")) return "answer.mp4";
  if (blob.type.includes("ogg")) return "answer.ogg";
  if (blob.type.includes("wav")) return "answer.wav";
  return "answer.webm";
}

async function toApiError(res: Response): Promise<ApiError> {
  try {
    const p = (await res.json()) as Partial<Problem> & { errors?: unknown };
    const body = p && typeof p === "object" && !Array.isArray(p) ? (p as Record<string, unknown>) : {};
    return new ApiError(res.status, p.code ?? "http_error", p.message ?? fallbackMessage(res.status), fieldErrors(p.errors), body);
  } catch {
    return new ApiError(res.status, "http_error", fallbackMessage(res.status));
  }
}

/** 검증 오류 본문의 `errors[]`에서 모양이 맞는 줄만 남긴다(어느 칸이 문제인지 화면이 보여 준다). */
function fieldErrors(raw: unknown): FieldError[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((e: unknown) => {
    if (!e || typeof e !== "object") return [];
    const { loc, msg, type } = e as Record<string, unknown>;
    if (!Array.isArray(loc) || !loc.every((x) => typeof x === "string" || typeof x === "number")) return [];
    return [{ loc: loc as Array<string | number>, msg: typeof msg === "string" ? msg : "", type: typeof type === "string" ? type : "" }];
  });
}

function fallbackMessage(status: number) {
  if (status === 404) return "찾을 수 없어요. 주소를 다시 확인해 주세요.";
  if (status >= 500) return "서버에서 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.";
  return "요청을 처리하지 못했어요.";
}
