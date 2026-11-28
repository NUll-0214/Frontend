import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useParams } from "react-router";
import type { AssignmentPublic, JoinInput, Session } from "@/domain/types";
import { ApiError, type ExplainApi } from "@/services/api/ExplainApi";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import { session } from "@/test/fixtures";
import { JoinPage } from "./JoinPage";

const network = () => new ApiError(0, "network", "서버에 연결하지 못했어요. 네트워크를 확인한 뒤 다시 시도해 주세요.");
const timeout = () => new ApiError(0, "timeout", "서버 응답이 너무 늦어요. 잠시 뒤 다시 시도해 주세요.");
const generating = (id: string) => session({ id, status: "generating", questions: [] });

type Join = (id: string, input: JoinInput, key?: string) => Promise<Session>;

function fakeApi(join: Join, over: Partial<AssignmentPublic> = {}) {
  return {
    getPublicAssignment: vi.fn(async () => ({ id: "a1", course: "자료구조", title: "단어 빈도", question_count: 0, mode: "live", sample_id: null, recording: { mode: "evidence", sources: [], retention_days: 30 }, ...over }) as AssignmentPublic),
    joinAssignment: vi.fn(join),
  };
}

/** n번째 제출 요청에 실린 멱등 키. */
const keyOf = (api: ReturnType<typeof fakeApi>, n: number) => api.joinAssignment.mock.calls[n]![2];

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
        <MemoryRouter initialEntries={["/a/a1"]}>
          <Routes>
            <Route path="/a/:assignmentId" element={<JoinPage />} />
            <Route path="/s/:id" element={<ExamStub />} />
          </Routes>
        </MemoryRouter>
      </ServicesProvider>
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { name: "단어 빈도" });
  return view;
}

const nameBox = () => screen.getByPlaceholderText("예: 김하린");
const submitButton = () => screen.getByRole("button", { name: "올리고 시작하기" });
const retryButton = () => screen.getByRole("button", { name: "다시 보내기" });
const pdf = (name = "report.pdf") => new File(["%PDF"], name, { type: "application/pdf" });

async function fill(container: HTMLElement, name: string, file: File) {
  await userEvent.clear(nameBox());
  await userEvent.type(nameBox(), name);
  await userEvent.upload(container.querySelector<HTMLInputElement>('input[type="file"]')!, file);
}

describe("과제 제출 화면의 멱등 키", () => {
  it("접수(202, 질문 준비 중)되면 응시 화면 주소로 넘어가고 요청에 키가 실린다", async () => {
    const api = fakeApi(async () => generating("CBt2j2V4"));
    const { container } = await renderPage(api);
    const file = pdf();
    await fill(container, "김하린", file);
    await userEvent.click(submitButton());

    expect(await screen.findByText("응시 화면 CBt2j2V4")).toBeInTheDocument();
    expect(api.joinAssignment).toHaveBeenCalledTimes(1);
    expect(api.joinAssignment.mock.calls[0]![0]).toBe("a1");
    expect(api.joinAssignment.mock.calls[0]![1]).toEqual({ student_name: "김하린", source: { kind: "file", file }, scenario: null });
    expect(keyOf(api, 0)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("이미 만들어진 응시(201)를 받아도 응시 화면 주소로 넘어간다", async () => {
    const api = fakeApi(async () => session({ id: "done1", status: "in_progress" }));
    const { container } = await renderPage(api);
    await fill(container, "김하린", pdf());
    await userEvent.click(submitButton());
    expect(await screen.findByText("응시 화면 done1")).toBeInTheDocument();
  });

  it("네트워크로 실패하면 다시 보내기가 나오고, 누르면 같은 키로 다시 보낸다", async () => {
    let n = 0;
    const api = fakeApi(async () => {
      if (n++ === 0) throw network();
      return generating("s9");
    });
    const { container } = await renderPage(api);
    const file = pdf();
    await fill(container, "김하린", file);
    await userEvent.click(submitButton());

    expect(await screen.findByRole("alert")).toHaveTextContent("과제를 보내지 못했어요. 인터넷 연결을 확인한 뒤 다시 눌러 주세요.");
    await userEvent.click(retryButton());

    expect(await screen.findByText("응시 화면 s9")).toBeInTheDocument();
    expect(api.joinAssignment).toHaveBeenCalledTimes(2);
    expect(keyOf(api, 1)).toBe(keyOf(api, 0));
    expect(api.joinAssignment.mock.calls[1]![1]).toEqual({ student_name: "김하린", source: { kind: "file", file }, scenario: null });
  });

  it("시간 초과로 실패한 뒤 입력을 그대로 두고 제출 버튼을 다시 눌러도 같은 키다", async () => {
    let n = 0;
    const api = fakeApi(async () => {
      if (n++ === 0) throw timeout();
      return generating("s9");
    });
    const { container } = await renderPage(api);
    await fill(container, "김하린", pdf());
    await userEvent.click(submitButton());
    await screen.findByRole("button", { name: "다시 보내기" });
    await userEvent.click(submitButton());

    await screen.findByText("응시 화면 s9");
    expect(keyOf(api, 1)).toBe(keyOf(api, 0));
  });

  it("네트워크로 실패한 뒤 이름을 바꿔 제출하면 새 키다", async () => {
    const api = fakeApi(async () => {
      throw network();
    });
    const { container } = await renderPage(api);
    await fill(container, "김하린", pdf());
    await userEvent.click(submitButton());
    await screen.findByRole("button", { name: "다시 보내기" });

    await userEvent.type(nameBox(), "2");
    await userEvent.click(submitButton());
    await waitFor(() => expect(api.joinAssignment).toHaveBeenCalledTimes(2));
    expect(api.joinAssignment.mock.calls[1]![1].student_name).toBe("김하린2");
    expect(keyOf(api, 1)).not.toBe(keyOf(api, 0));
  });

  it("네트워크로 실패한 뒤 파일을 바꿔 제출하면 새 키다", async () => {
    const api = fakeApi(async () => {
      throw network();
    });
    const { container } = await renderPage(api);
    await fill(container, "김하린", pdf("report.pdf"));
    await userEvent.click(submitButton());
    await screen.findByRole("button", { name: "다시 보내기" });

    // 이름이 같아도 다시 고른 파일은 다른 제출이다.
    await userEvent.upload(container.querySelector<HTMLInputElement>('input[type="file"]')!, pdf("report.pdf"));
    await userEvent.click(submitButton());
    await waitFor(() => expect(api.joinAssignment).toHaveBeenCalledTimes(2));
    expect(keyOf(api, 1)).not.toBe(keyOf(api, 0));
  });

  it("보내는 동안 제출을 두 번 일으켜도 요청은 한 번만 나간다", async () => {
    let finish: (s: Session) => void = () => {};
    const api = fakeApi(() => new Promise<Session>((resolve) => (finish = resolve)));
    const { container } = await renderPage(api);
    await fill(container, "김하린", pdf());

    const form = container.querySelector("form")!;
    // 화면이 다시 그려지기 전에 연달아 두 번(빠른 두 번 누름).
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    await waitFor(() => expect(api.joinAssignment).toHaveBeenCalledTimes(1));
    // 보내는 동안에는 폼 대신 읽는 중 화면이라 누를 버튼이 없다.
    expect(screen.queryByRole("button", { name: "올리고 시작하기" })).toBeNull();
    expect(screen.getByRole("status")).toBeInTheDocument();

    await act(async () => finish(generating("s1")));
    expect(await screen.findByText("응시 화면 s1")).toBeInTheDocument();
    expect(api.joinAssignment).toHaveBeenCalledTimes(1);
  });

  it.each([
    [409, "DUPLICATE_SUBMISSION", "같은 이름으로 이미 낸 과제가 있어요."],
    [422, "FILE_TOO_LARGE", "파일이 25MB를 넘어요. 더 작은 파일로 올려 주세요."],
  ])("%i 응답은 폼에 서버 message를 보여 주고 다시 보내기는 없다", async (status, code, message) => {
    const api = fakeApi(async () => {
      throw new ApiError(status, code, message);
    });
    const { container } = await renderPage(api);
    await fill(container, "김하린", pdf());
    await userEvent.click(submitButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.queryByRole("button", { name: "다시 보내기" })).toBeNull();
    expect(submitButton()).toBeEnabled();
    expect(nameBox()).toHaveValue("김하린");
  });

  it("거절 응답(422)을 받은 뒤 다시 제출하면 새 키다", async () => {
    const api = fakeApi(async () => {
      throw new ApiError(422, "EMPTY_SOURCE", "제출물에서 글이나 풀이를 찾지 못했어요.");
    });
    const { container } = await renderPage(api);
    await fill(container, "김하린", pdf());
    await userEvent.click(submitButton());
    await screen.findByRole("alert");
    await userEvent.click(submitButton());
    await waitFor(() => expect(api.joinAssignment).toHaveBeenCalledTimes(2));
    expect(keyOf(api, 1)).not.toBe(keyOf(api, 0));
  });

  it("예시 과제로 시작이 네트워크로 실패하면 다시 보내기가 예시 과제를 같은 키로 다시 보낸다", async () => {
    let n = 0;
    const api = fakeApi(
      async () => {
        if (n++ === 0) throw network();
        return generating("s7");
      },
      { mode: "demo", sample_id: "smp1" },
    );
    await renderPage(api);
    await userEvent.type(nameBox(), "김하린");
    await userEvent.click(screen.getByRole("button", { name: "예시 과제로 시작" }));
    await userEvent.click(await screen.findByRole("button", { name: "다시 보내기" }));

    await screen.findByText("응시 화면 s7");
    expect(api.joinAssignment.mock.calls[1]![1]).toEqual({ student_name: "김하린", source: { kind: "sample", sample_id: "smp1" }, scenario: "honest" });
    expect(keyOf(api, 1)).toBe(keyOf(api, 0));
  });
});

describe("과제 제출 화면의 녹화 안내", () => {
  const LINE = "이 과제는 응시하는 동안 영상으로 기록돼요.";

  it("전체 녹화 과제면 한 줄로 알려 준다", async () => {
    await renderPage(fakeApi(async () => generating("s1"), { recording: { mode: "full", sources: ["camera"], retention_days: 30 } }));
    expect(screen.getByText(LINE)).toBeInTheDocument();
  });

  it("근거 사진만인 과제에는 안내가 없다", async () => {
    await renderPage(fakeApi(async () => generating("s1")));
    expect(screen.queryByText(LINE)).toBeNull();
  });
});
