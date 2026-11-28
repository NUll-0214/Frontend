/**
 * 넘겨줘(인수인계) API (§8).
 * 모든 요청에 X-Handover-Token 헤더를 붙인다.
 * <img>·<audio> 주소에는 withTokenQuery()로 ?token= 을 붙여 쓴다.
 */
import type {
  Handover,
  Today,
  HandoverAnswerResult,
  HandoverDocumentBody,
  SuccessorDocumentBody,
  SuccessorAskResult,
  AskedQuestion,
} from "@/domain/types";
import { saveHandoverTokens } from "./handoverToken";
import { ApiError } from "./ExplainApi";

type Fetch = typeof fetch;

const DEFAULT_TIMEOUT_MS = 20_000;
const SLOW_TIMEOUT_MS = 60_000;

function enc(s: string) {
  return encodeURIComponent(s);
}

function handoverHeader(token: string): HeadersInit {
  return { "X-Handover-Token": token };
}

export class HandoverApi {
  constructor(
    private readonly baseUrl = "",
    private readonly fetchImpl: Fetch = (...args) => fetch(...args),
  ) {}

  private async request<T>(path: string, init: RequestInit = {}, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(this.baseUrl + path, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      if (e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError"))
        throw new ApiError(0, "timeout", "서버 응답이 너무 늦어요. 잠시 뒤 다시 시도해 주세요.");
      throw new ApiError(0, "network", "서버에 연결하지 못했어요. 네트워크를 확인한 뒤 다시 시도해 주세요.");
    }
    if (!res.ok) {
      let body: unknown;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      const p = body as { code?: string; message?: string } | null;
      throw new ApiError(res.status, p?.code ?? "UNKNOWN", p?.message ?? res.statusText);
    }
    if (res.status === 204) return undefined as T;
    return res.json() as Promise<T>;
  }

  private json<T>(path: string, method: string, token: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method,
      headers: { ...handoverHeader(token), "content-type": "application/json" },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  // ── §8-3 시작 설정 ──

  /** 인수인계 만들기. 응답에만 owner_token·successor_token이 온다 — 받아서 localStorage에 저장. */
  async createHandover(form: FormData): Promise<Handover> {
    const result = await this.request<Handover>("/api/handovers", {
      method: "POST",
      body: form,
    }, SLOW_TIMEOUT_MS);
    saveHandoverTokens(result.id, result);
    return result;
  }

  getHandover(id: string, token: string): Promise<Handover> {
    return this.request<Handover>(`/api/handovers/${enc(id)}`, { headers: handoverHeader(token) });
  }

  updateTasks(id: string, token: string, tasks: Array<{ id: string | null; name: string }>): Promise<Handover> {
    return this.json<Handover>(`/api/handovers/${enc(id)}/tasks`, "PUT", token, { tasks });
  }

  updatePlan(id: string, token: string, questionsPerDay: number): Promise<Handover> {
    return this.json<Handover>(`/api/handovers/${enc(id)}/plan`, "PUT", token, { questions_per_day: questionsPerDay });
  }

  async startHandover(id: string, token: string): Promise<Handover> {
    return this.request<Handover>(`/api/handovers/${enc(id)}/start`, {
      method: "POST",
      headers: handoverHeader(token),
    }, SLOW_TIMEOUT_MS);
  }

  // ── §8-4 오늘의 질문 ──

  getToday(id: string, token: string): Promise<Today> {
    return this.request<Today>(`/api/handovers/${enc(id)}/today`, { headers: handoverHeader(token) });
  }

  answerTurn(
    id: string,
    questionId: string,
    turnId: string,
    token: string,
    form: FormData,
  ): Promise<HandoverAnswerResult> {
    return this.request<HandoverAnswerResult>(
      `/api/handovers/${enc(id)}/questions/${enc(questionId)}/turns/${enc(turnId)}/answer`,
      { method: "POST", body: form, headers: handoverHeader(token) },
      SLOW_TIMEOUT_MS,
    );
  }

  skipQuestion(id: string, questionId: string, token: string, reason: "later" | "not_applicable"): Promise<unknown> {
    return this.json(`/api/handovers/${enc(id)}/questions/${enc(questionId)}/skip`, "POST", token, { reason });
  }

  pullQuestion(id: string, token: string): Promise<Today> {
    return this.request<Today>(`/api/handovers/${enc(id)}/questions/pull`, {
      method: "POST",
      headers: handoverHeader(token),
    });
  }

  // ── §8-5 인수인계서 ──

  getDocument(id: string, token: string): Promise<HandoverDocumentBody> {
    return this.request<HandoverDocumentBody>(`/api/handovers/${enc(id)}/document`, {
      headers: handoverHeader(token),
    });
  }

  patchSentence(id: string, sentenceId: string, token: string, text: string): Promise<void> {
    return this.json(`/api/handovers/${enc(id)}/document/sentences/${enc(sentenceId)}`, "PATCH", token, { text });
  }

  voiceEditSentence(id: string, sentenceId: string, token: string, form: FormData): Promise<unknown> {
    return this.request(
      `/api/handovers/${enc(id)}/document/sentences/${enc(sentenceId)}/voice-edit`,
      { method: "POST", body: form, headers: handoverHeader(token) },
      SLOW_TIMEOUT_MS,
    );
  }

  approve(id: string, token: string, acceptGaps: boolean): Promise<Handover> {
    return this.json<Handover>(`/api/handovers/${enc(id)}/approve`, "POST", token, { accept_gaps: acceptGaps });
  }

  // ── §8-6 시연 ──

  async seedHandover(reset = false): Promise<Handover> {
    const result = await this.request<Handover>(
      `/api/demo/handover-seed${reset ? "?reset=true" : ""}`,
      { method: "POST" },
      SLOW_TIMEOUT_MS,
    );
    saveHandoverTokens(result.id, result);
    return result;
  }

  nextDay(id: string, token: string): Promise<Handover> {
    return this.request<Handover>(`/api/handovers/${enc(id)}/demo/next-day`, {
      method: "POST",
      headers: handoverHeader(token),
    });
  }

  // ── §8-7 후임자 ──

  getSuccessorDocument(id: string, token: string): Promise<SuccessorDocumentBody> {
    return this.request<SuccessorDocumentBody>(`/api/handovers/${enc(id)}/successor/document`, {
      headers: handoverHeader(token),
    });
  }

  askSuccessor(id: string, token: string, question: string): Promise<SuccessorAskResult> {
    return this.json<SuccessorAskResult>(`/api/handovers/${enc(id)}/successor/ask`, "POST", token, { question });
  }

  getAskedQuestions(id: string, token: string): Promise<AskedQuestion[]> {
    return this.request<AskedQuestion[]>(`/api/handovers/${enc(id)}/successor/asked`, {
      headers: handoverHeader(token),
    });
  }

  /** 넘겨줘 문서 쪽 그림 URL. `<img>`는 헤더를 실을 수 없으므로 token을 쿼리 파라미터로 붙인다(§8-1). */
  documentPageUrl(handoverId: string, documentId: string, page: number, token: string, w = 1600): string {
    return `${this.baseUrl}/api/handovers/${enc(handoverId)}/documents/${enc(documentId)}/pages/${page}.png?w=${w}&token=${enc(token)}`;
  }
}
