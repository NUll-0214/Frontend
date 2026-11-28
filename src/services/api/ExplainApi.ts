import type { FieldError } from "@/domain/limits";
import type { AssignmentOverview, GradingInput } from "@/domain/overview";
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
  ProfessorProfile,
  PairResult,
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
import type { Adjust, AnswerJudgmentResult, BulkJudgmentResult, CriterionAnswers, JudgmentItem } from "@/domain/criterionAnswers";

/**
 * 화면이 의존하는 유일한 서버 계약(포트). 화면은 HTTP·fetch를 모른다.
 * 학생·교수·측면 카메라가 쓰는 메서드를 역할별 인터페이스로 나눠(ISP) 필요한 것만 받게 한다.
 */
export interface StudentApi {
  getSession(id: string): Promise<Session>;
  /**
   * 실패한 질문 생성(`generation_failed`)을 파일을 다시 올리지 않고 다시 시작한다.
   * 접수되면 `generating` 세션(202), 이미 세션이 됐으면 그 세션(200)을 돌려준다.
   */
  retryGeneration(sessionId: string): Promise<Session>;
  answerTurn(sessionId: string, questionId: string, turnId: string, payload: AnswerPayload): Promise<TurnAnswerResult>;
  submitTap(sessionId: string, questionId: string, selected: string[], elapsedMs: number): Promise<void>;
  complete(sessionId: string): Promise<void>;
  createPairing(sessionId: string): Promise<Pairing>;
  uploadFrame(sessionId: string, channel: "screen" | "webcam", frame: Blob, capturedAtMs: number): Promise<void>;
  reportScreenSurface(sessionId: string, surface: string): Promise<void>;
  /** 전체 녹화에 동의한다. 동의 전에는 조각을 올릴 수 없다(409 `RECORDING_CONSENT_REQUIRED`). */
  consentRecording(sessionId: string): Promise<RecordingConsent>;
  /**
   * 녹화 조각 하나를 올린다. `seq`는 0부터 1씩, `startedAtMs`는 녹화기를 시작한 시각(`Date.now()`)으로 `seq=0`에 꼭 준다.
   * 순서가 어긋나면 409 `RECORDING_OUT_OF_ORDER`가 오고, `ApiError.expectedSeq`부터 다시 보낸다.
   */
  uploadRecordingChunk(sessionId: string, source: RecordingSource, seq: number, blob: Blob, startedAtMs?: number): Promise<RecordingChunkResult>;
  /** 마지막 조각까지 올린 뒤 그 소스의 녹화를 닫는다. */
  finishRecording(sessionId: string, source: RecordingSource): Promise<RecordingFinishResult>;
  /** 학생이 듣는 고정 문장(연습 질문, "이어서 물을게요.")과 그 소리의 주소. 읽어 주기가 꺼져 있으면 주소가 null. */
  getSpeechLines(): Promise<SpeechLine[]>;
}

export interface SideCameraApi {
  pair(token: string): Promise<PairResult>;
  uploadSideFrame(sessionId: string, uploadToken: string, frame: Blob, capturedAtMs: number): Promise<void>;
}

export interface ProfessorApi {
  health(): Promise<Health>;
  listSamples(): Promise<Sample[]>;
  /**
   * 응시를 시작한다. `idempotencyKey`를 주면 비동기 접수(`?async=1` + `Idempotency-Key`)로 보내
   * 곧바로 `generating` 세션(202)이나 같은 키로 이미 끝난 세션(201)을 받는다. 주지 않으면 예전처럼 질문이 다 만들어질 때까지 기다린다.
   */
  startSession(input: StartSessionInput, idempotencyKey?: string): Promise<Session>;
  listSessions(): Promise<SessionListItem[]>;
  getReport(sessionId: string): Promise<Report>;
  putJudgment(sessionId: string, questionId: string, verdict: Verdict | null): Promise<JudgmentResult>;
  recordFaceCheck(sessionId: string, status: FaceCheck["status"], note: string): Promise<FaceCheck>;
  getEvidence(sessionId: string, questionId: string): Promise<EvidenceWindow[]>;
  seedDemo(): Promise<void>;
  /** 첫 화면 머리띠의 학교·학과·이름·학기. */
  getProfile(): Promise<ProfessorProfile>;
  putProfile(profile: ProfessorProfile): Promise<ProfessorProfile>;
  /** 응시 영상과 지점 목록. 영상 주소(`items[].url`)는 `assetUrl`을 거쳐 쓴다. */
  getRecordings(sessionId: string): Promise<SessionRecordings>;
  /** 이 응시의 영상을 지운다(되돌릴 수 없다). */
  deleteRecordings(sessionId: string): Promise<void>;
  assetUrl(path: string): string;
}

/** 과제 하나를 반 전체에 낸다. 학생은 과제 링크로 들어와 자기 파일을 올린다. */
export interface AssignmentApi {
  listAssignments(): Promise<Assignment[]>;
  getAssignment(id: string): Promise<Assignment>;
  /** 학생 참여 화면(`/a/{id}`)용 공개 조회. 교수 토큰 없이 열리고 기준·출제 틀·통계는 없다(질문 수는 `question_count`). */
  getPublicAssignment(id: string): Promise<AssignmentPublic>;
  createAssignment(input: CreateAssignmentInput): Promise<Assignment>;
  draftGoals(instructions: string): Promise<string[]>;
  /** 과제에 제출한다. `idempotencyKey`의 뜻은 `startSession`과 같다. */
  joinAssignment(id: string, input: JoinInput, idempotencyKey?: string): Promise<Session>;
  getClassMap(id: string): Promise<ClassMap>;
  listAssignmentSessions(id: string): Promise<SessionListItem[]>;
  updateAssignment(id: string, input: CreateAssignmentInput): Promise<Assignment>;
  draftRubric(instructions: string, rubricText?: string): Promise<Criterion[]>;
  previewAssignment(id: string, source: { kind: "file"; file: File } | { kind: "sample"; sample_id: string }): Promise<Session>;
  regenerateQuestion(sessionId: string, questionId: string, instruction?: string): Promise<Question>;
  editQuestion(sessionId: string, questionId: string, prompt: string): Promise<Question>;
  getReviewQueue(id: string): Promise<ReviewQueue>;
  /** 검수 대기 응시를 연다. 교수가 화면에서 본 학생의 id만 보낸다(비우면 서버가 대기 전부를 여므로 늘 채워 보낸다). */
  approveReview(id: string, sessionIds: string[]): Promise<{ opened: number }>;

  // ── 멘토링 반영: 기준별로 나란히 보기 ──
  /** 기준 하나(`index`, 0부터)에 대한 반 전체의 답. 응시가 끝난 학생만. 없는 기준은 404 `CRITERION_NOT_FOUND`. */
  getCriterionAnswers(assignmentId: string, index: number): Promise<CriterionAnswers>;
  /** 여러 답을 한 번에 판단한다. 화면이 교수에게 보여 준 답만 보낸다(서버는 보낸 것만 저장). */
  judgeAnswers(assignmentId: string, items: JudgmentItem[]): Promise<BulkJudgmentResult>;
  /** 한 건 판단 + 같은 수준 안 조정(`adjust` -1·0·+1). `putJudgment`와 같은 주소에 `adjust`를 함께 보낸다. */
  judgeAnswer(input: { sessionId: string; questionId: string; verdict: Verdict; adjust: Adjust }): Promise<AnswerJudgmentResult>;

  // ── 멘토링 반영: 수업 화면 ──
  /** 수업 하나(과제의 `course`가 같은 과제들)의 추이·눈여겨볼 학생·수업 노트(`GET /api/courses/overview?course=`). */
  getCourseOverview(course: string): Promise<import("@/domain/course").CourseOverview>;
  /** 수업에서 강조한 내용을 더한다. 서버가 낱말이 나온 학생 수(`checks`)를 세어 돌려준다. */
  addEmphasisNote(course: string, input: import("@/domain/course").EmphasisInput): Promise<import("@/domain/course").EmphasisNote>;
  deleteEmphasisNote(course: string, noteId: string): Promise<void>;
  /** 자주 막힌 곳의 계획(`next` 다음 수업에서 다루기 · `done` 다뤘어요 · `null` 없음). */
  setStuckPlan(course: string, concept: string, plan: import("@/domain/course").StuckPlan): Promise<void>;
}

/** 학생·교수 화면이 함께 쓰는 제출물 본문. */
export interface SubmissionApi {
  getSubmission(sessionId: string): Promise<SubmissionBody>;
}

export type ExplainApi = StudentApi & SideCameraApi & ProfessorApi & SubmissionApi & AssignmentApi;

/** 서버가 돌려준 문제 응답(problem+json)을 화면이 다룰 수 있는 오류로 바꾼다. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** 서버 검증 오류(`VALIDATION_ERROR`)일 때 어느 칸이 문제인지. 그 밖에는 빈 배열. */
    readonly fields: readonly FieldError[] = [],
    /** 문제 응답 본문 전체. `code`·`message` 말고 오류마다 딸려 오는 값(`expected_seq` 등)을 읽을 때 쓴다. 본문이 없으면 빈 객체. */
    readonly body: Readonly<Record<string, unknown>> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** 409 `RECORDING_OUT_OF_ORDER`일 때 서버가 기다리는 조각 번호. 그 밖에는 null. */
  get expectedSeq(): number | null {
    const seq = this.body.expected_seq;
    return typeof seq === "number" && Number.isInteger(seq) && seq >= 0 ? seq : null;
  }

  get isNotFound() {
    return this.status === 404;
  }
}

// ── 멘토링 반영: 결과 보내기 ──
// 기존 인터페이스에 메서드를 덧붙인다(같은 이름의 인터페이스는 합쳐진다). 백엔드 #25.
export interface AssignmentApi {
  /** 결과 공개 설정을 바꾼다. 뺀 것은 그대로 둔다. 바뀐 과제를 돌려준다. */
  putAssignmentResults(id: string, input: import("@/domain/results").ResultsUpdate): Promise<Assignment>;
}

export interface StudentApi {
  /** 학생이 자기 결과를 본다. 공개 전·판단 전이면 `{ status }`만 온다. */
  getSessionResult(sessionId: string): Promise<import("@/domain/results").StudentResult>;
  /** 학생 녹음 주소(`audio_url`)를 `<audio>`가 열 주소로. 교수 토큰을 붙이지 않는다. */
  studentAssetUrl(path: string): string;
}

// ── 멘토링 반영: 과제 반 전체 ──
// 위 `AssignmentApi`에 덧붙는다(같은 이름의 인터페이스는 합쳐진다). 백엔드 이슈 #24(overview)·#23(grading·grades.csv).
export interface AssignmentApi {
  /** 과제 한눈에: 반 분포·직접 볼 답·기준별 자주 막힌 곳·학생별 점수와 가장 약했던 답. */
  getAssignmentOverview(id: string): Promise<AssignmentOverview>;
  /** 등급 선·부분 이해 비율을 저장한다. */
  putGrading(id: string, input: GradingInput): Promise<Assignment>;
  /** 성적표 CSV 주소(교수 토큰이 있으면 붙인다). */
  gradesCsvUrl(id: string): string;
}
// ── 멘토링 반영: 심사 화면 판단 ──
export interface ProfessorApi {
  /**
   * 판단을 조정·한마디와 함께 저장한다(백엔드 #23). `verdict: null`이면 서버가 조정·한마디도 지운다.
   * 응답과 리포트 항목에 `professor_adjust`·`professor_comment`가 실린다.
   */
  judgeWithNote(sessionId: string, questionId: string, note: import("@/domain/basis").JudgmentNote): Promise<JudgedWithNote>;
}

/** `judgeWithNote`의 응답: 판단 결과 + 조정·한마디. */
export type JudgedWithNote = JudgmentResult & { professor_adjust?: import("@/domain/basis").Adjust | null; professor_comment?: string | null };
