import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import type { ReactNode } from "react";
import type { Assignment } from "@/domain/types";
import type { AssignmentResults, ReadyResult, ResultsUpdate, StudentResult } from "@/domain/results";
import { ApiError, type ExplainApi } from "@/services/api/ExplainApi";
import { ServicesProvider, useApi, type Services } from "@/services/ServicesContext";
import { ResultView } from "./ResultView";
import { ResultPage } from "./ResultPage";
import { ResultNotice } from "./ResultNotice";
import { ResultsTab } from "./ResultsTab";

const VERDICT_WORDS = ["이해함", "부분 이해", "설명 못함"];

const ready = (over: Partial<ReadyResult> = {}): ReadyResult => ({
  status: "ready",
  student_name: "강지우",
  professor_name: "김지원",
  assignment: { course: "성인간호학실습 Ⅱ", title: "폐렴 환자 사례 간호과정 보고서" },
  released_at: "2026-11-26T14:10:00Z",
  score: null,
  items: [
    {
      order: 1,
      criterion_title: "사정 자료를 근거로 간호진단의 우선순위를 설명할 수 있다",
      verdict: "understood",
      verdict_label_ko: "이해함",
      comment: "사정 자료 두 개를 진단과 잘 이었어요.",
      question: "표시한 표에서 SpO2가 91%까지 떨어진 것을 어떻게 읽었나요?",
      answers: [
        { turn_id: "t1", kind: "main", prompt: "표시한 표에서 SpO2가 91%까지 떨어진 것을 어떻게 읽었나요?", transcript: "산소포화도가 먼저 떨어져서요.", audio_url: "/api/sessions/s1/result/audio/t1", duration_sec: 30 },
        { turn_id: "t2", kind: "follow_up", prompt: "그다음은요?", transcript: "가래를 묽게 해요.", audio_url: null, duration_sec: 12 },
      ],
      review_points: [],
    },
    {
      order: 2,
      criterion_title: "간호중재가 왜 효과가 있는지 설명할 수 있다",
      verdict: "partial",
      verdict_label_ko: "부분 이해",
      comment: null,
      question: "q",
      answers: null,
      review_points: ["섬모 운동", "수분 섭취"],
    },
  ],
  ...over,
});

let client: QueryClient | null = null;
afterEach(() => client?.clear());

function wrap(api: Partial<ExplainApi>, children: ReactNode, path = "/") {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={{ api: api as ExplainApi } as Services}>
        <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
      </ServicesProvider>
    </QueryClientProvider>,
  );
}

describe("ResultView (학생 화면)", () => {
  it.each(["not_released", "waiting"] as const)("%s: 판정을 한 글자도 그리지 않는다", (status) => {
    // 서버가 실수로 판정을 실어 보내도(계약 위반) 화면은 상태만 본다.
    const leaked = { ...ready(), status } as unknown as StudentResult;
    const { container } = render(<ResultView result={leaked} />);
    expect(screen.getByRole("heading", { name: "교수님이 확인 중이에요" })).toBeInTheDocument();
    for (const w of VERDICT_WORDS) expect(container.textContent).not.toContain(w);
    expect(container.textContent).not.toContain("사정 자료");
    expect(container.querySelector("[data-tone]")).toBeNull();
  });

  it("ready: 교수 확인 문구, 기준 카드, 판정, 한마디, 다시 볼 곳", () => {
    render(<ResultView result={ready()} />);
    expect(screen.getByRole("heading", { level: 1, name: "폐렴 환자 사례 간호과정 보고서" })).toBeInTheDocument();
    expect(screen.getByText("김지원 교수님이 확인했어요")).toBeInTheDocument();
    expect(screen.getByText(/강지우 님이 말로 설명한 것을 듣고 판단한 결과예요/)).toBeInTheDocument();
    const cards = screen.getAllByRole("listitem");
    expect(cards).toHaveLength(2);
    expect(within(cards[0]!).getByText("이해함")).toBeInTheDocument();
    expect(within(cards[0]!).getByText("사정 자료 두 개를 진단과 잘 이었어요.")).toBeInTheDocument();
    expect(within(cards[1]!).getByText("부분 이해")).toBeInTheDocument();
    expect(within(cards[1]!).getByText("섬모 운동 · 수분 섭취")).toBeInTheDocument();
  });

  it("학생 화면에는 'AI'라는 말이 없다", () => {
    const { container } = render(<ResultView result={ready({ score: { value: 65, max: 100, rank: 8, total: 22 } })} />);
    expect(container.textContent).not.toMatch(/AI/);
    expect(container.textContent).not.toContain("대면 확인");
  });

  it("점수는 있을 때만 맨 위에, 22명 중 8등", () => {
    const { rerender } = render(<ResultView result={ready()} />);
    expect(screen.queryByText(/명 중/)).toBeNull();
    rerender(<ResultView result={ready({ score: { value: 65, max: 100, rank: 8, total: 22 } })} />);
    expect(screen.getByText("22명 중 8등")).toBeInTheDocument();
    expect(screen.getByText("65")).toBeInTheDocument();
  });

  it("받아쓴 글은 펼쳐야 보이고, 녹음 주소는 학생 방식으로 바꿔 쓴다", async () => {
    const { container } = render(<ResultView result={ready()} audioSrc={(p) => `http://h${p}`} />);
    expect(screen.queryByText("산소포화도가 먼저 떨어져서요.")).toBeNull();
    const [first] = screen.getAllByRole("button", { name: "받아쓴 글 보기" });
    await userEvent.click(first!);
    expect(screen.getByText("산소포화도가 먼저 떨어져서요.")).toBeInTheDocument();
    expect(first).toHaveAttribute("aria-expanded", "true");
    const audios = container.querySelectorAll("audio");
    expect(audios).toHaveLength(1);
    expect(audios[0]!.getAttribute("src")).toBe("http://h/api/sessions/s1/result/audio/t1");
    expect(screen.getByRole("button", { name: "꼬리질문 답 다시 듣기" })).toBeDisabled();
  });
});

describe("ResultPage", () => {
  const renderPage = (api: Partial<ExplainApi>) =>
    wrap(
      api,
      <Routes>
        <Route path="/s/:sessionId/result" element={<ResultPage />} />
      </Routes>,
      "/s/s1/result",
    );

  it("공개 전에는 판정 없이 안내만", async () => {
    const getSessionResult = vi.fn(async () => ({ status: "not_released" }) as StudentResult);
    const { container } = renderPage({ getSessionResult, studentAssetUrl: (p) => p });
    expect(await screen.findByRole("heading", { name: "교수님이 확인 중이에요" })).toBeInTheDocument();
    expect(getSessionResult).toHaveBeenCalledWith("s1");
    for (const w of VERDICT_WORDS) expect(container.textContent).not.toContain(w);
  });

  it("ready면 결과를 그리고 녹음은 studentAssetUrl을 거친다", async () => {
    const studentAssetUrl = vi.fn((p: string) => `http://student${p}`);
    renderPage({ getSessionResult: async () => ready(), studentAssetUrl });
    expect(await screen.findByRole("heading", { level: 1, name: "폐렴 환자 사례 간호과정 보고서" })).toBeInTheDocument();
    expect(studentAssetUrl).toHaveBeenCalledWith("/api/sessions/s1/result/audio/t1");
  });

  it("없는 응시면 한 문장 안내", async () => {
    renderPage({ getSessionResult: async () => Promise.reject(new ApiError(404, "SESSION_NOT_FOUND", "없음")), studentAssetUrl: (p) => p });
    expect(await screen.findByRole("alert")).toHaveTextContent("링크가 잘못됐을 수 있어요");
  });
});

describe("ResultNotice (응시 끝 화면)", () => {
  it("ready면 결과 보기 링크", async () => {
    wrap({ getSessionResult: async () => ready() }, <ResultNotice sessionId="s1" />);
    expect(await screen.findByText("결과가 나왔어요")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "결과 보기" })).toHaveAttribute("href", "/s/s1/result");
    // 안내에는 판정을 그리지 않는다.
    for (const w of VERDICT_WORDS) expect(screen.getByRole("status").textContent).not.toContain(w);
  });

  it("판단 전이면 확인 중 안내, 링크 없음", async () => {
    wrap({ getSessionResult: async () => ({ status: "waiting" }) as StudentResult }, <ResultNotice sessionId="s1" />);
    expect(await screen.findByText("교수님이 확인 중이에요")).toBeInTheDocument();
    expect(screen.getByText("나중에 이 링크를 다시 열어 주세요.")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("옛 서버(404)면 아무것도 그리지 않는다", async () => {
    const getSessionResult = vi.fn(async () => Promise.reject(new ApiError(404, "http_error", "없음")));
    const { container } = wrap({ getSessionResult }, <ResultNotice sessionId="s1" />);
    await waitFor(() => expect(getSessionResult).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).toBe("");
  });
});

describe("ResultsTab (교수)", () => {
  const results = (over: Partial<AssignmentResults> = {}): AssignmentResults => ({
    released: false,
    released_at: null,
    ready: 3,
    show: { comment: true, answers: true, review_points: true, score: false },
    ...over,
  });
  const assignment = (r: AssignmentResults | undefined): Assignment =>
    ({
      id: "a1",
      course: "성인간호학실습 Ⅱ",
      title: "폐렴 환자 사례 간호과정 보고서",
      criteria: [{ title: "사정 자료 기준" }, { title: "간호중재 기준" }],
      results: r,
    }) as Assignment;

  // 서버 흉내: 저장하면 과제 목록도 바뀐다(첫 화면처럼 과제는 목록 쿼리에서 읽는다).
  function fake(initial: AssignmentResults | undefined) {
    let current = initial;
    const putAssignmentResults = vi.fn(async (_id: string, input: ResultsUpdate) => {
      const base = current ?? results();
      current = { ...base, released: input.released ?? base.released, released_at: input.released ? "2026-11-26T14:10:00" : base.released_at, show: { ...base.show, ...input.show } };
      return assignment(current);
    });
    return {
      putAssignmentResults,
      listAssignments: vi.fn(async () => [assignment(current)]),
      getProfile: async () => ({ school: "", department: "", professor_name: "김지원", semester: "" }),
    };
  }

  function Host() {
    const api = useApi();
    const list = useQuery({ queryKey: ["assignments"], queryFn: () => api.listAssignments() });
    const a = list.data?.find((x) => x.id === "a1");
    return a ? <ResultsTab assignment={a} /> : null;
  }
  const show = async (api: Partial<ExplainApi>) => {
    wrap(api, <Host />);
    await screen.findByRole("switch", { name: "교수님 판단" });
  };

  const sw = (name: string) => screen.getByRole("switch", { name });
  const preview = () => within(screen.getByRole("region", { name: "학생 화면 미리 보기" }));

  it("판단 스위치는 늘 켜짐·잠김, 점수는 기본 꺼짐", async () => {
    const api = fake(results());
    await show(api);
    expect(sw("교수님 판단")).toHaveAttribute("aria-checked", "true");
    expect(sw("교수님 판단")).toBeDisabled();
    expect(sw("점수와 반에서의 위치")).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(/학생에게 절대 보이지 않는 것/)).toBeInTheDocument();
  });

  it("스위치를 끄면 미리 보기에서 바로 사라지고 그 항목만 저장한다", async () => {
    const api = fake(results());
    await show(api);
    expect(preview().getAllByText("판단할 때 적은 한마디가 여기에 나가요.").length).toBeGreaterThan(0);
    await userEvent.click(sw("교수님의 한마디"));
    expect(preview().queryByText("판단할 때 적은 한마디가 여기에 나가요.")).toBeNull();
    expect(api.putAssignmentResults).toHaveBeenCalledWith("a1", { show: { comment: false } });

    expect(preview().queryByText(/명 중/)).toBeNull();
    await userEvent.click(sw("점수와 반에서의 위치"));
    expect(preview().getByText("22명 중 8등")).toBeInTheDocument();

    await userEvent.click(sw("내 답 다시 듣기"));
    expect(preview().queryByText("받아쓴 글 보기")).toBeNull();
    await userEvent.click(sw("다시 볼 곳"));
    expect(preview().queryByText(/다시 볼 곳/)).toBeNull();
    // 판정은 늘 남는다
    expect(preview().getByText("이해함")).toBeInTheDocument();
  });

  it("결과 공개하기는 확인을 한 번 거친다", async () => {
    const api = fake(results());
    await show(api);
    expect(screen.getByText((_, el) => el?.tagName === "P" && /판단이 끝난 3명부터 나가요/.test(el.textContent ?? ""))).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "결과 공개하기" }));
    expect(api.putAssignmentResults).not.toHaveBeenCalled();
    expect(screen.getByText(/공개할까요/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "공개하기" }));
    expect(api.putAssignmentResults).toHaveBeenCalledWith("a1", { released: true, show: results().show });
  });

  it("준비된 학생이 0명이면 버튼을 끈다", async () => {
    const api = fake(results({ ready: 0 }));
    await show(api);
    expect(screen.getByRole("button", { name: "결과 공개하기" })).toBeDisabled();
    expect(screen.getByText("먼저 한 명 이상 판단을 끝내 주세요.")).toBeInTheDocument();
  });

  it("공개 중이면 공개 시각, 공개 닫기, 알릴 문장", async () => {
    const r = results({ released: true, released_at: "2026-11-26T14:10:00" });
    const api = fake(r);
    await show(api);
    expect(screen.getByText(/공개 중 · 11월 26일 14:10/)).toBeInTheDocument();
    expect(screen.getByText("응시했던 링크를 다시 열면 결과가 보여요.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "공개 닫기" }));
    expect(api.putAssignmentResults).toHaveBeenCalledWith("a1", { released: false });
  });

  it("저장에 실패하면 스위치를 되돌리고 알린다", async () => {
    const api = { ...fake(results()), putAssignmentResults: vi.fn(async () => Promise.reject(new ApiError(0, "network", "x"))) };
    await show(api);
    await userEvent.click(sw("교수님의 한마디"));
    expect(await screen.findByRole("alert")).toHaveTextContent("저장하지 못했어요");
    expect(sw("교수님의 한마디")).toHaveAttribute("aria-checked", "true");
  });

  it("옛 서버(results 없음)도 깨지지 않는다", async () => {
    await show(fake(undefined));
    expect(screen.getByRole("button", { name: "결과 공개하기" })).toBeDisabled();
  });
});
