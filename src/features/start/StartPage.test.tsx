import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useParams } from "react-router";
import type { Health, Sample, Session, StartSessionInput } from "@/domain/types";
import { ApiError, type ExplainApi } from "@/services/api/ExplainApi";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import { question, session } from "@/test/fixtures";
import { StartPage } from "./StartPage";

const network = () => new ApiError(0, "network", "서버에 연결하지 못했어요. 네트워크를 확인한 뒤 다시 시도해 주세요.");
const timeout = () => new ApiError(0, "timeout", "서버 응답이 너무 늦어요. 잠시 뒤 다시 시도해 주세요.");
const generating = (id: string) => session({ id, status: "generating", questions: [] });
const ready = (id: string) => session({ id, status: "in_progress", questions: [question("q1", 1)] });
const failedWith = (id: string, status: number, code: string, message: string) =>
  session({ id, status: "generation_failed", questions: [], generation_error: { status, code, message } });

type Start = (input: StartSessionInput, key?: string) => Promise<Session>;
type Get = (id: string) => Promise<Session>;

/** `get`: 접수 뒤 조회(`GET /api/sessions/{id}`)의 응답. 따로 주지 않으면 바로 질문이 만들어진 응시. */
function fakeApi(start: Start, get: Get = async (id) => ready(id)) {
  return {
    getSession: vi.fn(get),
    retryGeneration: vi.fn(async (id: string) => generating(id)),
    listSamples: vi.fn(async () => [{ id: "smp1", title: "간호 과정 보고서", kind: "pages", description: "간호 진단과 중재", major: "간호", assignment: null }] as unknown as Sample[]),
    health: vi.fn(async () => ({ status: "ok", ai: { question_generator: "live" }, typed_answers_allowed: { live: false, demo: true } }) as unknown as Health),
    startSession: vi.fn(start),
    getSubmission: vi.fn(async () => {
      throw new ApiError(404, "SESSION_NOT_FOUND", "없어요");
    }),
  };
}

/** n번째 시작 요청에 실린 멱등 키. */
const keyOf = (api: ReturnType<typeof fakeApi>, n: number) => api.startSession.mock.calls[n]![1];

function ExamStub() {
  const { id } = useParams();
  return <p>응시 화면 {id}</p>;
}

let client: QueryClient | null = null;
afterEach(() => client?.clear());

async function renderPage(api: ReturnType<typeof fakeApi>) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const services = { api: api as unknown as ExplainApi } as Services;
  const view = render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={services}>
        <MemoryRouter initialEntries={["/new"]}>
          <Routes>
            <Route path="/new" element={<StartPage />} />
            <Route path="/s/:id" element={<ExamStub />} />
            <Route path="*" element={null} />
          </Routes>
        </MemoryRouter>
      </ServicesProvider>
    </QueryClientProvider>,
  );
  // 예시 과제가 와야 기본 제출물이 골라진다.
  await screen.findByText("간호 과정 보고서");
  return view;
}

const nameBox = () => screen.getByPlaceholderText("예: 김민준");
const submitButton = () => screen.getByRole("button", { name: /질문 만들기|질문을 만드는 중/ });
const retryButton = () => screen.getByRole("button", { name: "다시 보내기" });
/** 학생 링크 화면. 제출물 본문을 못 받으면 한 번 더 시도한 뒤(약 1초) 나온다. */
const linkScreen = () => screen.findByText("학생에게 보낼 링크", undefined, { timeout: 8000 });
/** 링크 화면까지 기다리는 테스트의 제한 시간(조회 한 번 + 본문 재시도 1초, 느린 PC에서도 넉넉하게). */
const SLOW = 15_000;

describe("빠른 시작 화면의 멱등 키", () => {
  it("접수(202, 질문 준비 중)되면 응시 화면으로 넘어가지 않고, 질문이 만들어지면 학생 링크 화면을 보여 준다. 요청에 키가 실린다", async () => {
    const api = fakeApi(async () => generating("M6V5pWk6"));
    await renderPage(api);
    await userEvent.type(nameBox(), "김민준");
    await userEvent.click(submitButton());

    expect(await linkScreen()).toBeInTheDocument();
    expect(screen.getByText(/\/s\/M6V5pWk6$/)).toBeInTheDocument();
    expect(screen.queryByText("응시 화면 M6V5pWk6")).toBeNull();
    expect(api.getSession).toHaveBeenCalledWith("M6V5pWk6");
    expect(api.startSession).toHaveBeenCalledTimes(1);
    expect(api.startSession.mock.calls[0]![0]).toEqual({
      student_name: "김민준",
      source: { kind: "sample", sample_id: "smp1" },
      mode: "live",
      scenario: null,
      exam_mode: "pc_side_camera",
    });
    expect(keyOf(api, 0)).toMatch(/^[0-9a-f-]{36}$/);
  }, SLOW);

  it("이미 질문이 만들어진 응시(201)를 받으면 지금처럼 학생 링크 화면을 보여 준다", async () => {
    const api = fakeApi(async () => session({ id: "done1", status: "in_progress", questions: [question("q1", 1)] }));
    await renderPage(api);
    await userEvent.type(nameBox(), "김민준");
    await userEvent.click(submitButton());

    expect(await linkScreen()).toBeInTheDocument();
    expect(screen.getByText(/\/s\/done1$/)).toBeInTheDocument();
    expect(screen.queryByText("응시 화면 done1")).toBeNull();
    // 이미 만들어진 응시는 다시 조회하지 않는다.
    expect(api.getSession).not.toHaveBeenCalled();
  }, SLOW);

  it("네트워크로 실패하면 다시 보내기가 나오고, 누르면 같은 키로 다시 보낸다", async () => {
    let n = 0;
    const api = fakeApi(async () => {
      if (n++ === 0) throw network();
      return generating("s9");
    });
    await renderPage(api);
    await userEvent.type(nameBox(), "김민준");
    await userEvent.click(submitButton());

    expect(await screen.findByText("서버에 연결하지 못했어요. 네트워크를 확인한 뒤 다시 시도해 주세요.")).toBeInTheDocument();
    await userEvent.click(retryButton());

    expect(await linkScreen()).toBeInTheDocument();
    expect(screen.getByText(/\/s\/s9$/)).toBeInTheDocument();
    expect(api.startSession).toHaveBeenCalledTimes(2);
    expect(keyOf(api, 1)).toBe(keyOf(api, 0));
    expect(api.startSession.mock.calls[1]![0]).toEqual(api.startSession.mock.calls[0]![0]);
  }, SLOW);

  it("시간 초과로 실패한 뒤 입력을 그대로 두고 제출 버튼을 다시 눌러도 같은 키다", async () => {
    let n = 0;
    const api = fakeApi(async () => {
      if (n++ === 0) throw timeout();
      return generating("s9");
    });
    await renderPage(api);
    await userEvent.type(nameBox(), "김민준");
    await userEvent.click(submitButton());
    await screen.findByRole("button", { name: "다시 보내기" });
    await userEvent.click(submitButton());

    await linkScreen();
    expect(keyOf(api, 1)).toBe(keyOf(api, 0));
  }, SLOW);

  it("네트워크로 실패한 뒤 이름을 바꿔 제출하면 새 키다", async () => {
    const api = fakeApi(async () => {
      throw network();
    });
    await renderPage(api);
    await userEvent.type(nameBox(), "김민준");
    await userEvent.click(submitButton());
    await screen.findByRole("button", { name: "다시 보내기" });

    await userEvent.type(nameBox(), "2");
    await userEvent.click(submitButton());
    await waitFor(() => expect(api.startSession).toHaveBeenCalledTimes(2));
    expect(api.startSession.mock.calls[1]![0].student_name).toBe("김민준2");
    expect(keyOf(api, 1)).not.toBe(keyOf(api, 0));
  });

  it("네트워크로 실패한 뒤 제출물을 파일로 바꿔 제출하면 새 키다", async () => {
    const api = fakeApi(async () => {
      throw network();
    });
    const { container } = await renderPage(api);
    await userEvent.type(nameBox(), "김민준");
    await userEvent.click(submitButton());
    await screen.findByRole("button", { name: "다시 보내기" });

    await userEvent.click(screen.getByRole("tab", { name: "파일 올리기" }));
    const file = new File(["%PDF"], "report.pdf", { type: "application/pdf" });
    await userEvent.upload(container.querySelector<HTMLInputElement>('input[type="file"]')!, file);
    await userEvent.click(submitButton());
    await waitFor(() => expect(api.startSession).toHaveBeenCalledTimes(2));
    expect(api.startSession.mock.calls[1]![0].source).toEqual({ kind: "pdf", file });
    expect(keyOf(api, 1)).not.toBe(keyOf(api, 0));
  });

  it("네트워크로 실패한 뒤 응시 방식을 바꿔 제출하면 새 키다", async () => {
    const api = fakeApi(async () => {
      throw network();
    });
    await renderPage(api);
    await userEvent.type(nameBox(), "김민준");
    await userEvent.click(submitButton());
    await screen.findByRole("button", { name: "다시 보내기" });

    await userEvent.click(screen.getByRole("radio", { name: /음성만/ }));
    await userEvent.click(submitButton());
    await waitFor(() => expect(api.startSession).toHaveBeenCalledTimes(2));
    expect(keyOf(api, 1)).not.toBe(keyOf(api, 0));
  });

  it("보내는 동안 버튼이 잠기고, 제출을 두 번 일으켜도 요청은 한 번만 나간다", async () => {
    let finish: (s: Session) => void = () => {};
    const api = fakeApi(() => new Promise<Session>((resolve) => (finish = resolve)));
    const { container } = await renderPage(api);
    await userEvent.type(nameBox(), "김민준");

    const form = container.querySelector("form")!;
    // 화면이 다시 그려지기 전에 연달아 두 번(빠른 두 번 누름).
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    await waitFor(() => expect(submitButton()).toBeDisabled());
    expect(submitButton()).toHaveTextContent("제출물을 읽고 질문을 만드는 중이에요…");
    // 잠긴 뒤에 또 일으켜도 나가지 않는다.
    act(() => {
      fireEvent.submit(form);
    });
    expect(api.startSession).toHaveBeenCalledTimes(1);

    await act(async () => finish(generating("s1")));
    expect(await linkScreen()).toBeInTheDocument();
    expect(api.startSession).toHaveBeenCalledTimes(1);
  }, SLOW);

  it.each([
    [409, "DUPLICATE_SUBMISSION", "같은 이름으로 이미 만든 응시가 있어요."],
    [422, "FILE_TOO_LARGE", "파일이 25MB를 넘어요. 더 작은 파일로 올려 주세요."],
  ])("%i 응답은 폼에 서버 message를 보여 주고 다시 보내기는 없다", async (status, code, message) => {
    const api = fakeApi(async () => {
      throw new ApiError(status, code, message);
    });
    await renderPage(api);
    await userEvent.type(nameBox(), "김민준");
    await userEvent.click(submitButton());

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "다시 보내기" })).toBeNull();
    expect(submitButton()).toBeEnabled();
    expect(nameBox()).toHaveValue("김민준");
  });

  it("거절 응답(422)을 받은 뒤 다시 제출하면 새 키다", async () => {
    const api = fakeApi(async () => {
      throw new ApiError(422, "EMPTY_SOURCE", "제출물에서 글이나 풀이를 찾지 못했어요.");
    });
    await renderPage(api);
    await userEvent.type(nameBox(), "김민준");
    await userEvent.click(submitButton());
    await screen.findByText("제출물에서 글이나 풀이를 찾지 못했어요.");
    await userEvent.click(submitButton());
    await waitFor(() => expect(api.startSession).toHaveBeenCalledTimes(2));
    expect(keyOf(api, 1)).not.toBe(keyOf(api, 0));
  });
});

describe("빠른 시작 화면이 질문 준비를 기다리는 동안", () => {
  it("질문을 만드는 동안 버튼을 잠근 채 2초마다 다시 묻고, 끝나면 학생 링크 화면으로 바뀐다", async () => {
    let n = 0;
    const api = fakeApi(
      async () => generating("s1"),
      async (id) => (n++ === 0 ? generating(id) : ready(id)),
    );
    await renderPage(api);
    await userEvent.type(nameBox(), "김민준");
    await userEvent.click(submitButton());

    await waitFor(() => expect(api.getSession).toHaveBeenCalledTimes(1));
    expect(submitButton()).toBeDisabled();
    expect(submitButton()).toHaveTextContent("제출물을 읽고 질문을 만드는 중이에요…");
    expect(screen.getByText("보통 1분쯤 걸려요. 깃허브 저장소가 크면 조금 더 걸려요.")).toBeInTheDocument();
    expect(screen.queryByText("학생에게 보낼 링크")).toBeNull();

    expect(await screen.findByText("학생에게 보낼 링크", undefined, { timeout: 8000 })).toBeInTheDocument();
    expect(api.getSession).toHaveBeenCalledTimes(2);
    expect(api.startSession).toHaveBeenCalledTimes(1);
  }, SLOW);

  it("기다리는 중 조회가 네트워크로 실패해도 그대로 기다리다가 다음 주기에 이어진다", async () => {
    let n = 0;
    const api = fakeApi(
      async () => generating("s1"),
      async (id) => {
        if (n++ === 0) throw network();
        return ready(id);
      },
    );
    await renderPage(api);
    await userEvent.type(nameBox(), "김민준");
    await userEvent.click(submitButton());

    await waitFor(() => expect(api.getSession).toHaveBeenCalledTimes(1));
    expect(submitButton()).toBeDisabled();
    expect(screen.queryByText("서버에 연결하지 못했어요. 네트워크를 확인한 뒤 다시 시도해 주세요.")).toBeNull();

    expect(await screen.findByText("학생에게 보낼 링크", undefined, { timeout: 8000 })).toBeInTheDocument();
  }, SLOW);

  it("서버 쪽 문제(5xx)로 만들지 못하면 이유와 다시 시도하기를 보여 주고, 누르면 파일을 다시 올리지 않고 이어진다", async () => {
    let n = 0;
    const api = fakeApi(
      async () => generating("s1"),
      async (id) => (n++ === 0 ? failedWith(id, 503, "GENERATION_INTERRUPTED", "질문을 만들다가 멈췄어요. 다시 시도해 주세요.") : ready(id)),
    );
    await renderPage(api);
    await userEvent.type(nameBox(), "김민준");
    await userEvent.click(submitButton());

    expect(await screen.findByText("질문을 만들다가 멈췄어요. 다시 시도해 주세요.")).toBeInTheDocument();
    expect(submitButton()).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "다시 시도하기" }));

    expect(await screen.findByText("학생에게 보낼 링크", undefined, { timeout: 8000 })).toBeInTheDocument();
    expect(api.retryGeneration).toHaveBeenCalledWith("s1");
    expect(api.startSession).toHaveBeenCalledTimes(1);
  }, SLOW);

  it("파일 문제(4xx)로 만들지 못하면 서버가 준 이유만 보여 주고 다시 시도하기는 없다. 다시 제출하면 새 키다", async () => {
    const api = fakeApi(
      async () => generating("s1"),
      async (id) => failedWith(id, 422, "EMPTY_SOURCE", "제출물에서 글이나 풀이를 찾지 못했어요. 내용이 보이는 파일로 다시 올려 주세요."),
    );
    await renderPage(api);
    await userEvent.type(nameBox(), "김민준");
    await userEvent.click(submitButton());

    expect(await screen.findByText("제출물에서 글이나 풀이를 찾지 못했어요. 내용이 보이는 파일로 다시 올려 주세요.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "다시 시도하기" })).toBeNull();
    expect(submitButton()).toBeEnabled();
    expect(nameBox()).toHaveValue("김민준");

    await userEvent.click(submitButton());
    await waitFor(() => expect(api.startSession).toHaveBeenCalledTimes(2));
    expect(keyOf(api, 1)).not.toBe(keyOf(api, 0));
  });

  it("접수한 응시가 서버에 없으면(404) 더 묻지 않고 다시 만들 수 있게 한다", async () => {
    const api = fakeApi(
      async () => generating("s1"),
      async () => {
        throw new ApiError(404, "SESSION_NOT_FOUND", "없어요");
      },
    );
    await renderPage(api);
    await userEvent.type(nameBox(), "김민준");
    await userEvent.click(submitButton());

    expect(await screen.findByText("질문을 만들지 못했어요. 다시 시도해 주세요.")).toBeInTheDocument();
    expect(submitButton()).toBeEnabled();
    await new Promise((r) => setTimeout(r, 2300));
    expect(api.getSession).toHaveBeenCalledTimes(1);
  }, SLOW);
});
