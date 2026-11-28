import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import type { Assignment, Verdict } from "@/domain/types";
import { applyJudgments, type CriterionAnswer, type CriterionAnswers, type JudgmentItem } from "@/domain/criterionAnswers";
import type { ExplainApi } from "@/services/api/ExplainApi";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import { CriteriaPage } from "./CriteriaPage";

const LOOK = { code: "between_levels", label_ko: "두 수준 사이에 걸쳐 있어요" };

function ans(id: string, name: string, verdict: Verdict, extra: Partial<CriterionAnswer> = {}): CriterionAnswer {
  return {
    session_id: id,
    student_name: name,
    question_id: `${id}-q`,
    question: "표시한 표에서 수분 섭취를 늘린 이유는 무엇인가요?",
    verdict,
    ai_verdict: verdict,
    by_professor: false,
    adjust: 0,
    comment: "",
    summary: `${name}의 답 요약`,
    quote: "물을 많이 마시면 가래가 묽어지니까요.",
    concepts_explained: ["분비물 점도 감소"],
    concepts_missing: ["섬모·기침으로 배출"],
    look: null,
    needs_check: false,
    audio_url: `/api/sessions/${id}/audio`,
    duration_sec: 30,
    ...extra,
  };
}

function criterion(index: number, answers: CriterionAnswer[]): CriterionAnswers {
  return {
    assignment_id: "a1",
    criterion: {
      index,
      title: index === 0 ? "사정 자료로 우선순위 설명" : "간호중재의 몸속 기전 설명",
      weight: index === 0 ? 30 : 40,
      levels: { understood: "증상 호전까지 이어 말한다", partial: "중간 단계가 빠진다", not_explained: "결론만 말한다" },
      ask: "학생이 계획한 중재 하나를 짚어 몸속 과정을 묻는다",
      fixed_question: null,
    },
    counts: {
      understood: answers.filter((a) => a.verdict === "understood").length,
      partial: answers.filter((a) => a.verdict === "partial").length,
      not_explained: answers.filter((a) => a.verdict === "not_explained").length,
    },
    judged: answers.filter((a) => a.by_professor).length,
    total: answers.length,
    answers,
  };
}

function fakeApi(initial: CriterionAnswer[] = defaultAnswers()) {
  let answers = initial;
  const api = {
    getAssignment: vi.fn(async () => ({
      id: "a1",
      course: "성인간호학실습 II",
      title: "폐렴 환자 사례 간호과정 보고서",
      criteria: [{ title: "사정 자료로 우선순위 설명" }, { title: "간호중재의 몸속 기전 설명" }],
    }) as unknown as Assignment),
    getCriterionAnswers: vi.fn(async (_id: string, index: number) => criterion(index, index === 1 ? answers : [])),
    judgeAnswer: vi.fn(async (input: { sessionId: string; questionId: string; verdict: Verdict; adjust: number }) => {
      answers = applyJudgments(criterion(1, answers), [
        { session_id: input.sessionId, question_id: input.questionId, verdict: input.verdict, adjust: input.adjust as 0 },
      ]).answers;
      return { question_id: input.questionId, professor_verdict: input.verdict, professor_verdict_label_ko: null, reviewed_count: 1 };
    }),
    judgeAnswers: vi.fn(async (_id: string, items: JudgmentItem[]) => {
      answers = applyJudgments(criterion(1, answers), items).answers;
      return { updated: items.length, skipped: [] };
    }),
    getProfile: vi.fn(async () => ({ school: "" })),
    assetUrl: (p: string) => p,
  };
  return api;
}

function defaultAnswers() {
  return [
    ans("s1", "박서윤", "understood"),
    ans("s2", "서지호", "understood"),
    ans("s3", "김도현", "understood", { by_professor: true }),
    ans("s4", "오세린", "understood", { look: { code: "signals", label_ko: "확인 신호가 있어요" } }),
    ans("s5", "최도윤", "partial", { look: LOOK }),
    ans("s6", "정민재", "not_explained"),
  ];
}

function Where() {
  const loc = useLocation();
  return <p data-testid="where">{loc.pathname + loc.search}</p>;
}

let client: QueryClient | null = null;
afterEach(() => client?.clear());
beforeAll(() => {
  // jsdom은 소리를 틀지 못한다
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(async () => {});
});

async function renderPage(api: ReturnType<typeof fakeApi>, path = "/assignments/a1/criteria/1") {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const services = { api: api as unknown as ExplainApi } as Services;
  render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={services}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/assignments/:assignmentId/criteria/:index" element={<CriteriaPage />} />
            <Route path="*" element={<Where />} />
          </Routes>
          <Where />
        </MemoryRouter>
      </ServicesProvider>
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { name: "기준별로 나란히 보기" });
  return client;
}

const lane = (name: RegExp) => screen.getByRole("region", { name });
const card = (name: string) => screen.getByRole("group", { name: new RegExp(`^${name} · `) });

describe("기준별로 나란히 보기", () => {
  it("답을 판정별 세 줄로 놓고, 카드에 순서 숫자를 붙이지 않는다", async () => {
    const api = fakeApi();
    await renderPage(api);
    expect(await screen.findByText("박서윤")).toBeInTheDocument();
    expect(lane(/^이해함 4명/)).toBeInTheDocument();
    expect(lane(/^부분 이해 1명/)).toBeInTheDocument();
    expect(lane(/^설명 못함 1명/)).toBeInTheDocument();
    expect(within(lane(/^이해함/)).getByText("✓ 교수 판단")).toBeInTheDocument();
    expect(within(lane(/^부분 이해/)).getByText("직접 볼 답 · 두 수준 사이에 걸쳐 있어요")).toBeInTheDocument();
    expect(card("박서윤").textContent).not.toMatch(/^\d/);
    expect(screen.getByText(/문장은 학생마다 자기 과제에 맞춰 달라요/)).toBeInTheDocument();
  });

  it("묶어서 확정은 직접 볼 답과 이미 판단한 답을 빼고, 확인한 뒤에만 보낸다", async () => {
    const api = fakeApi();
    await renderPage(api);
    // 이해함 4명 가운데 교수 판단 1명·직접 볼 답 1명이 빠진다
    await userEvent.click(within(lane(/^이해함/)).getByRole("button", { name: "2명 이대로 확정" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent("이해함 2명을 AI 제안대로 확정할까요? 직접 볼 답 1명은 빠져요.");
    expect(api.judgeAnswers).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole("button", { name: "2명 확정" }));
    await waitFor(() => expect(api.judgeAnswers).toHaveBeenCalledTimes(1));
    expect(api.judgeAnswers).toHaveBeenCalledWith("a1", [
      { session_id: "s1", question_id: "s1-q", verdict: "understood", adjust: 0 },
      { session_id: "s2", question_id: "s2-q", verdict: "understood", adjust: 0 },
    ]);
    // 직접 볼 답만 남은 줄에는 버튼이 없다
    expect(within(lane(/^부분 이해/)).queryByRole("button", { name: /이대로 확정/ })).toBeNull();
    await waitFor(() => expect(within(lane(/^이해함/)).queryByRole("button", { name: /이대로 확정/ })).toBeNull());
  });

  it("키보드만으로 고르고 판단하면 카드가 바로 그 줄로 옮겨 가고, 관련 화면을 다시 받아 온다", async () => {
    const api = fakeApi();
    let release!: () => void;
    api.judgeAnswer.mockImplementationOnce(
      (input) =>
        new Promise((resolve) => {
          release = () => resolve({ question_id: input.questionId, professor_verdict: input.verdict, professor_verdict_label_ko: null, reviewed_count: 1 });
        }),
    );
    const qc = await renderPage(api);
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    await screen.findByText("박서윤");

    await userEvent.keyboard("{ArrowDown}");
    expect(card("박서윤")).toHaveAttribute("aria-current", "true");
    expect(card("박서윤")).toHaveFocus();
    await userEvent.keyboard("3");

    // 서버 답을 기다리지 않고 옮겨 간다
    expect(within(lane(/^설명 못함/)).getByText("박서윤")).toBeInTheDocument();
    expect(api.judgeAnswer).toHaveBeenCalledWith({ sessionId: "s1", questionId: "s1-q", verdict: "not_explained", adjust: 0 });
    // 같은 줄의 다음 카드를 고른다
    expect(card("서지호")).toHaveAttribute("aria-current", "true");

    await act(async () => release());
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["assignment-overview", "a1"] }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["map", "a1"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["sessions"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["assignment", "a1"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["criterion-answers", "a1"] });
  });

  it("+ 로 같은 수준 안에서 조금 더를 준다", async () => {
    const api = fakeApi();
    await renderPage(api);
    await screen.findByText("박서윤");
    await userEvent.keyboard("{ArrowDown}+");
    expect(api.judgeAnswer).toHaveBeenCalledWith({ sessionId: "s1", questionId: "s1-q", verdict: "understood", adjust: 1 });
  });

  it("저장하지 못하면 카드가 제자리로 돌아오고 다시 시도를 알린다", async () => {
    const api = fakeApi();
    api.judgeAnswer.mockRejectedValueOnce(new Error("network"));
    await renderPage(api);
    await screen.findByText("박서윤");
    await userEvent.click(screen.getByText("정민재의 답 요약"));
    await userEvent.click(within(card("정민재")).getByRole("button", { name: /이해함/ }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("저장하지 못했어요.");
    expect(within(lane(/^설명 못함/)).getByText("정민재")).toBeInTheDocument();

    await userEvent.click(within(alert).getByRole("button", { name: "다시 시도" }));
    await waitFor(() => expect(api.judgeAnswer).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(within(lane(/^이해함/)).getByText("정민재")).toBeInTheDocument());
  });

  it("카드를 다른 줄로 끌어 놓으면 판단이 된다", async () => {
    const api = fakeApi();
    await renderPage(api);
    await screen.findByText("박서윤");
    fireEvent.dragStart(card("정민재"));
    fireEvent.dragOver(lane(/^부분 이해/));
    fireEvent.drop(lane(/^부분 이해/));
    await waitFor(() => expect(api.judgeAnswer).toHaveBeenCalledWith({ sessionId: "s6", questionId: "s6-q", verdict: "partial", adjust: 0 }));
    expect(within(lane(/^부분 이해/)).getByText("정민재")).toBeInTheDocument();
  });

  it("같은 줄에 놓으면 아무 일도 없다", async () => {
    const api = fakeApi();
    await renderPage(api);
    await screen.findByText("박서윤");
    fireEvent.dragStart(card("정민재"));
    fireEvent.drop(lane(/^설명 못함/));
    expect(api.judgeAnswer).not.toHaveBeenCalled();
  });

  it("녹음은 한 번에 하나만 재생한다", async () => {
    const api = fakeApi();
    await renderPage(api);
    await screen.findByText("박서윤");
    await userEvent.click(screen.getByRole("button", { name: "박서윤 녹음 듣기" }));
    expect(screen.getByRole("button", { name: "박서윤 녹음 멈추기" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "서지호 녹음 듣기" }));
    expect(screen.getByRole("button", { name: "서지호 녹음 멈추기" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "박서윤 녹음 듣기" })).toHaveAttribute("aria-pressed", "false");
  });

  it("Enter는 그 학생의 심사 화면으로, J는 다음 기준으로", async () => {
    const api = fakeApi();
    await renderPage(api, "/assignments/a1/criteria/0");
    expect(await screen.findByText("아직 나란히 볼 답이 없어요.")).toBeInTheDocument();
    await userEvent.keyboard("j");
    await screen.findByText("박서윤");
    expect(screen.getAllByTestId("where").at(-1)).toHaveTextContent("/assignments/a1/criteria/1");

    await userEvent.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("where").at(-1)).toHaveTextContent("/review/s1?q=s1-q"));
  });
});
