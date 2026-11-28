import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import type { Session } from "@/domain/types";
import { ApiError, type ExplainApi } from "@/services/api/ExplainApi";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import { session } from "@/test/fixtures";
import { ExamPage } from "../ExamPage";
import { sessionRefetchMs } from "./Generating";

/** 질문을 만드는 중인 응시: 아직 질문이 없다(이슈 #5 접수 응답 모양). */
const generating = (over: Partial<Session> = {}) =>
  session({ status: "generating", assignment_id: "a1", questions: [], current_question_id: null, current_turn_id: null, generation_error: null, ...over });
const failed = (status: number, message: string, over: Partial<Session> = {}) =>
  generating({ status: "generation_failed", generation_error: { status, code: status >= 500 ? "GENERATION_INTERRUPTED" : "EMPTY_SOURCE", message }, ...over });
const networkError = () => new ApiError(0, "network", "서버에 연결하지 못했어요.");

/** getSession이 돌려줄 응답을 차례로 준다. 마지막 응답은 그 뒤로 계속 준다. */
function fakeApi(...replies: Array<Session | Error>) {
  let i = 0;
  const api = {
    getSession: vi.fn(async () => {
      const r = replies[Math.min(i++, replies.length - 1)]!;
      if (r instanceof Error) throw r;
      return r;
    }),
    retryGeneration: vi.fn(async (id: string) => generating({ id })),
    // 응시 화면(ExamRunner)이 열리면 제출물 본문을 부른다. 끝나지 않게 두어 "펼치는 중"에 머물게 한다.
    getSubmission: vi.fn(() => new Promise(() => undefined)),
  };
  return api;
}

let client: QueryClient | null = null;
afterEach(() => {
  client?.clear();
  vi.useRealTimers();
});

function renderExam(api: ReturnType<typeof fakeApi>) {
  client = new QueryClient();
  const services = { api: api as unknown as ExplainApi } as Services;
  render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={services}>
        <MemoryRouter initialEntries={["/s/s1"]}>
          <Routes>
            <Route path="/s/:sessionId" element={<ExamPage />} />
          </Routes>
        </MemoryRouter>
      </ServicesProvider>
    </QueryClientProvider>,
  );
}

/**
 * 가짜 시계를 ms만큼 돌리고 그 사이의 응답·다시 그리기를 모두 끝낸다.
 * react-query는 응답 → 캐시 갱신 → 화면 알림을 setTimeout(0)으로 미루는데, 가짜 시계는 시계가 도는 중에 잡힌
 * 0ms 타이머를 1ms 뒤로 잡는다. 그래서 0ms가 아니라 1ms씩 몇 번 더 돌려야 알림이 화면에 닿는다(틱마다 3ms 더 흐른다).
 */
const tick = async (ms: number) => {
  await act(() => vi.advanceTimersByTimeAsync(ms));
  for (let i = 0; i < 3; i++) await act(() => vi.advanceTimersByTimeAsync(1));
};

const WAIT_TITLE = "질문을 준비하고 있어요";
const LATE = "조금 더 걸리고 있어요. 그대로 기다려 주세요.";

describe("응시 조회 주기", () => {
  it("질문을 만드는 중 2초, 검수 대기 5초, 그 밖에는 다시 부르지 않는다", () => {
    expect(sessionRefetchMs("generating")).toBe(2000);
    expect(sessionRefetchMs("awaiting_review")).toBe(5000);
    expect(sessionRefetchMs("generation_failed")).toBe(false);
    expect(sessionRefetchMs("in_progress")).toBe(false);
    expect(sessionRefetchMs("completed")).toBe(false);
    expect(sessionRefetchMs(undefined)).toBe(false);
  });
});

describe("질문 준비 대기 화면", () => {
  it("2초마다 다시 조회하고, in_progress가 되면 응시 화면으로 넘어간다", async () => {
    vi.useFakeTimers();
    const api = fakeApi(generating(), generating(), session({ assignment_id: "a1" }));
    renderExam(api);
    await tick(0);
    expect(screen.getByRole("heading", { name: WAIT_TITLE })).toBeInTheDocument();
    expect(screen.getByText("낸 과제를 읽고 질문을 만들고 있어요. 보통 1분쯤 걸려요. 이 화면을 닫지 말고 기다려 주세요.")).toBeInTheDocument();
    expect(screen.getByText("김민준 · 단어 빈도 세기")).toBeInTheDocument();
    // 진행률은 지어내지 않는다
    expect(screen.queryByText(/%/)).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(api.getSession).toHaveBeenCalledTimes(1);

    await tick(2000);
    expect(api.getSession).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("heading", { name: WAIT_TITLE })).toBeInTheDocument();

    await tick(2000);
    expect(api.getSession).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole("heading", { name: WAIT_TITLE })).toBeNull();
    // 응시 화면(ExamRunner)이 열려 제출물을 부른다
    expect(api.getSubmission).toHaveBeenCalledWith("s1");

    // 응시가 시작되면 더 조회하지 않는다
    await tick(10_000);
    expect(api.getSession).toHaveBeenCalledTimes(3);
  });

  it("90초가 지나면 한 줄을 덧붙인다(그 전에는 없다)", async () => {
    vi.useFakeTimers();
    renderExam(fakeApi(generating()));
    await tick(0);
    expect(screen.queryByText(LATE)).toBeNull();
    await tick(89_000);
    expect(screen.queryByText(LATE)).toBeNull();
    await tick(1_000);
    expect(screen.getByText(LATE)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: WAIT_TITLE })).toBeInTheDocument();
  });

  it("조회가 네트워크로 실패해도 대기 화면을 유지하고 다음 주기에 다시 조회한다", async () => {
    vi.useFakeTimers();
    const api = fakeApi(generating(), networkError(), networkError(), generating(), session({ assignment_id: "a1" }));
    renderExam(api);
    await tick(0);
    // 2초 뒤 조회 실패 + 한 번 다시 시도(1초)까지 실패
    await tick(3_000);
    expect(api.getSession).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("heading", { name: WAIT_TITLE })).toBeInTheDocument();
    expect(screen.queryByText("응시 화면을 열지 못했어요")).toBeNull();

    // 다음 주기에는 다시 조회해 이어 간다
    await tick(2_000);
    expect(api.getSession).toHaveBeenCalledTimes(4);
    expect(screen.getByRole("heading", { name: WAIT_TITLE })).toBeInTheDocument();
    await tick(2_000);
    expect(screen.queryByRole("heading", { name: WAIT_TITLE })).toBeNull();
    expect(api.getSubmission).toHaveBeenCalled();
  });

  it("조회가 404(응시 없음)면 lost 화면으로 바꾸고 과제 링크를 준다", async () => {
    vi.useFakeTimers();
    const lost = new ApiError(404, "SESSION_NOT_FOUND", "응시를 찾지 못했어요.");
    const api = fakeApi(generating(), lost);
    renderExam(api);
    await tick(0);
    await tick(3_000);
    expect(screen.queryByRole("heading", { name: WAIT_TITLE })).toBeNull();
    expect(screen.getByText("이 응시를 더 이어 갈 수 없어요")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "과제 링크에서 다시 시작하기" })).toHaveAttribute("href", "/a/a1");
    // 없는 응시는 더 조회하지 않는다(첫 조회 1 + 실패 1 + 다시 시도 1)
    expect(api.getSession).toHaveBeenCalledTimes(3);
    await tick(10_000);
    expect(api.getSession).toHaveBeenCalledTimes(3);
  });
});

describe("질문 만들기 실패 화면", () => {
  it("5xx면 서버가 준 이유와 '다시 시도하기'를 보여 주고, 누르면 retryGeneration 뒤 대기 화면으로 돌아간다", async () => {
    const api = fakeApi(failed(503, "질문을 만들다가 멈췄어요. 다시 시도해 주세요."), generating());
    renderExam(api);
    expect(await screen.findByText("질문을 만들지 못했어요")).toBeInTheDocument();
    expect(screen.getByText("질문을 만들다가 멈췄어요. 다시 시도해 주세요.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "다른 파일로 다시 내기" })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "다시 시도하기" }));
    expect(api.retryGeneration).toHaveBeenCalledWith("s1");
    expect(await screen.findByRole("heading", { name: WAIT_TITLE })).toBeInTheDocument();
    expect(screen.queryByText("질문을 만들지 못했어요")).toBeNull();
  });

  it("다시 시도가 네트워크로 실패하면 실패 화면에 남아 한 번 더 누를 수 있다", async () => {
    const api = fakeApi(failed(502, "질문을 만들지 못했어요. 잠시 뒤 다시 시도해 주세요."));
    api.retryGeneration.mockRejectedValueOnce(networkError());
    renderExam(api);
    await userEvent.click(await screen.findByRole("button", { name: "다시 시도하기" }));
    expect(await screen.findByText("다시 시도하지 못했어요. 인터넷 연결을 확인한 뒤 한 번 더 눌러 주세요.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "다시 시도하기" })).toBeEnabled();
  });

  it("4xx면 서버가 준 이유와 '다른 파일로 다시 내기'(과제 링크)를 보여 준다", async () => {
    const api = fakeApi(failed(422, "제출물에서 글이나 풀이를 찾지 못했어요. 내용이 보이는 파일로 다시 올려 주세요."));
    renderExam(api);
    expect(await screen.findByText("제출물에서 글이나 풀이를 찾지 못했어요. 내용이 보이는 파일로 다시 올려 주세요.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "다른 파일로 다시 내기" })).toHaveAttribute("href", "/a/a1");
    expect(screen.queryByRole("button", { name: "다시 시도하기" })).toBeNull();
    expect(api.retryGeneration).not.toHaveBeenCalled();
  });

  it("4xx인데 과제로 들어온 응시가 아니면(빠른 시작) '다른 파일로 다시 내기'가 /new로 간다", async () => {
    renderExam(fakeApi(failed(422, "제출물에서 글이나 풀이를 찾지 못했어요.", { assignment_id: null })));
    expect(await screen.findByRole("link", { name: "다른 파일로 다시 내기" })).toHaveAttribute("href", "/new");
  });

  it("실패한 응시는 다시 조회하지 않는다", async () => {
    vi.useFakeTimers();
    const api = fakeApi(failed(503, "질문을 만들다가 멈췄어요. 다시 시도해 주세요."));
    renderExam(api);
    await tick(0);
    await tick(10_000);
    expect(api.getSession).toHaveBeenCalledTimes(1);
  });
});
