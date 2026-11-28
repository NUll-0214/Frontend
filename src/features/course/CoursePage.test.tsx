import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import type { CourseOverview, EmphasisInput, StuckPlan } from "@/domain/course";
import { ApiError, type ExplainApi } from "@/services/api/ExplainApi";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import { CoursePage } from "./CoursePage";

const COURSE = "성인간호학실습 Ⅱ";

const overview = (): CourseOverview => ({
  course: COURSE,
  assignments: [
    { id: "a1", title: "폐렴 환자 사례 1차 — 사정과 간호진단", created_at: "2026-10-15T01:00:00Z", completed: 30, counts: { understood: 31, partial: 36, not_explained: 23 }, mean_percent: 54 },
    { id: "a2", title: "폐렴 환자 사례 2차 — 간호계획", created_at: "2026-11-05T01:00:00Z", completed: 30, counts: { understood: 40, partial: 30, not_explained: 20 }, mean_percent: 60 },
    { id: "a3", title: "간호과정 보고서", created_at: "2026-11-26T01:00:00Z", completed: 22, counts: { understood: 28, partial: 20, not_explained: 18 }, mean_percent: 57 },
  ],
  students: [
    { student_name: "송민혁", percents: [62, 40, 15], needs_check: 0 },
    { student_name: "윤시우", percents: [45, 70, 85], needs_check: 0 },
  ],
  watch: [
    { student_name: "송민혁", kind: "falling", label_ko: "세 번 이어서 내려갔어요", percents: [62, 40, 15] },
    { student_name: "윤시우", kind: "rising", label_ko: "세 번 이어서 올랐어요", percents: [45, 70, 85] },
  ],
  notes: {
    emphasis: [
      {
        id: "n1",
        text: "수분을 늘리기 전에는 심장과 신장 기능부터 본다.",
        keywords: ["심장", "신장"],
        source: "8주차 강의",
        created_at: "2026-11-20T01:00:00Z",
        checks: [{ assignment_id: "a3", title: "간호과정 보고서", said: 7, total: 22 }],
      },
    ],
    stuck: [
      { concept: "수분을 늘리기 전 확인", plan: null, items: [{ assignment_id: "a3", title: "간호과정 보고서", count: 15, total: 22 }] },
      { concept: "근거 자료와 판단을 잇지 못함", plan: "done", items: [{ assignment_id: "a1", title: "폐렴 환자 사례 1차", count: 12, total: 30 }] },
    ],
  },
});

/** 서버처럼 노트를 기억하는 가짜 API(고친 뒤 다시 읽으면 고친 값이 온다). */
function fakeApi(data: CourseOverview | Error = overview()) {
  const state = data instanceof Error ? null : data;
  return {
    getProfile: vi.fn(async () => ({ school: "한빛대학교", department: "간호학과", professor_name: "김지원 교수", semester: "2026학년도 2학기" })),
    getCourseOverview: vi.fn(async () => {
      if (!state) throw data;
      return structuredClone(state);
    }),
    addEmphasisNote: vi.fn(async (_course: string, input: EmphasisInput) => {
      const note = { id: "n2", ...input, created_at: "2026-11-26T01:00:00Z", checks: [{ assignment_id: "a3", title: "간호과정 보고서", said: 9, total: 22 }] };
      state?.notes.emphasis.push(note);
      return note;
    }),
    deleteEmphasisNote: vi.fn(async (_course: string, id: string) => {
      if (state) state.notes.emphasis = state.notes.emphasis.filter((x) => x.id !== id);
    }),
    setStuckPlan: vi.fn(async (_course: string, concept: string, plan: StuckPlan) => {
      if (state) state.notes.stuck = state.notes.stuck.map((x) => (x.concept === concept ? { ...x, plan } : x));
    }),
  };
}

function Where() {
  const loc = useLocation();
  return <output data-testid="where">{loc.pathname + loc.search}</output>;
}

let client: QueryClient | null = null;
afterEach(() => client?.clear());

function renderPage(api = fakeApi()) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const services = { api: api as unknown as ExplainApi } as Services;
  render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={services}>
        <MemoryRouter initialEntries={[`/courses/${encodeURIComponent(COURSE)}`]}>
          <Routes>
            <Route path="/courses/:name" element={<CoursePage />} />
            <Route path="/" element={<p>과제 화면</p>} />
          </Routes>
          <Where />
        </MemoryRouter>
      </ServicesProvider>
    </QueryClientProvider>,
  );
  return api;
}

describe("CoursePage — 수업 화면", () => {
  it("주소의 수업 이름을 풀어 쿼리로 읽고, 머리에 학기·수강 인원·수업 이름을 보인다", async () => {
    const api = renderPage();
    expect(await screen.findByText("과제를 할수록 쌓이는 이 수업의 기록이에요.")).toBeInTheDocument();
    expect(api.getCourseOverview).toHaveBeenCalledWith(COURSE);
    expect(screen.getByRole("heading", { level: 1, name: COURSE })).toBeInTheDocument();
    expect(await screen.findByText("2026학년도 2학기 · 수강 2명")).toBeInTheDocument();
  });

  it("주차별 이해 추이: 과제마다 막대 하나, 누르면 그 과제로 간다", async () => {
    renderPage();
    const chart = await screen.findByRole("list", { name: "과제별 판정 비율" });
    const bars = within(chart).getAllByRole("link");
    expect(bars).toHaveLength(3);
    expect(bars[0]).toHaveAccessibleName(/폐렴 환자 사례 1차.*답 90개 가운데 이해함 31개, 부분 이해 36개, 설명 못함 23개/);
    // 가장 최근 과제만 진하게
    expect(bars.map((b) => b.hasAttribute("data-latest"))).toEqual([false, false, true]);
    expect(screen.queryByText("과제가 둘 이상 쌓이면 추이가 보여요.")).not.toBeInTheDocument();
    await userEvent.click(bars[2]!);
    expect(screen.getByTestId("where")).toHaveTextContent("/?a=a3");
  });

  it("과제가 하나뿐이면 추이 대신 안내 한 줄", async () => {
    const one = overview();
    one.assignments = one.assignments.slice(0, 1);
    renderPage(fakeApi(one));
    expect(await screen.findByText("과제가 둘 이상 쌓이면 추이가 보여요.")).toBeInTheDocument();
  });

  it("눈여겨볼 학생: 이름 · 사실 한 줄 · 점수 흐름. 없으면 안내 한 줄", async () => {
    renderPage();
    expect(await screen.findByText("송민혁")).toBeInTheDocument();
    expect(screen.getByText(/세 번 이어서 내려갔어요/)).toHaveTextContent("세 번 이어서 내려갔어요 · 62 → 40 → 15");
  });

  it("눈여겨볼 학생이 없으면 '눈에 띄는 변화가 없어요.'", async () => {
    const quiet = overview();
    quiet.watch = [];
    renderPage(fakeApi(quiet));
    expect(await screen.findByText("눈에 띄는 변화가 없어요.")).toBeInTheDocument();
  });

  it("강조한 내용: 과제마다 낱말이 나온 학생 수를 사실로 적는다(판단이 아니라 낱말 찾기)", async () => {
    renderPage();
    expect(await screen.findByText("“수분을 늘리기 전에는 심장과 신장 기능부터 본다.”")).toBeInTheDocument();
    expect(screen.getByText(/22명 중 7명의 답에 ‘심장·신장’이 나왔어요/)).toBeInTheDocument();
    expect(screen.getByText("판단이 아니라 낱말 찾기예요")).toBeInTheDocument();
    expect(screen.queryByText(/% 말함/)).not.toBeInTheDocument();
  });

  it("강조한 내용 더하기: 낱말을 쉼표로 나눠 보내고, 서버가 센 숫자가 바로 보인다", async () => {
    const api = renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "강조한 내용을 한 문장으로 적어 주세요" }));
    const form = screen.getByRole("form", { name: "강조한 내용 더하기" });
    // 비우고 누르면 보내지 않고 한 문장으로 알린다
    await userEvent.click(within(form).getByRole("button", { name: "더하기" }));
    expect(within(form).getByRole("alert")).toHaveTextContent("강조한 내용을 한 문장으로 적어 주세요.");
    expect(api.addEmphasisNote).not.toHaveBeenCalled();

    await userEvent.type(within(form).getByLabelText("강조한 문장"), "평가 자료가 바뀌면 계획도 바뀐다.");
    await userEvent.type(within(form).getByLabelText(/찾을 낱말/), "계획, 평가 , 계획");
    await userEvent.click(within(form).getByRole("button", { name: "더하기" }));
    expect(api.addEmphasisNote).toHaveBeenCalledWith(COURSE, { text: "평가 자료가 바뀌면 계획도 바뀐다.", keywords: ["계획", "평가"], source: "" });
    expect(await screen.findByText(/22명 중 9명의 답에 ‘계획·평가’가 나왔어요/)).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "강조한 내용 더하기" })).not.toBeInTheDocument();
  });

  it("강조한 내용 지우기", async () => {
    const api = renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "“수분을 늘리기 전에는 심장과 신장 기능부터 본다.” 지우기" }));
    expect(api.deleteEmphasisNote).toHaveBeenCalledWith(COURSE, "n1");
    expect(screen.queryByText("“수분을 늘리기 전에는 심장과 신장 기능부터 본다.”")).not.toBeInTheDocument();
  });

  it("자주 막힌 곳: 체크는 다음 수업에서 다루기 → 다뤘어요 → 해제로 돈다", async () => {
    const api = renderPage();
    expect(await screen.findByText(/22명 중 15명/)).toBeInTheDocument();
    const first = () => screen.getAllByRole("button", { name: /다음 수업에서 다루기|다뤘어요/ })[0]!;
    expect(first()).toHaveAttribute("aria-pressed", "false");
    expect(first()).toHaveTextContent("다음 수업에서 다루기");

    await userEvent.click(first());
    expect(api.setStuckPlan).toHaveBeenLastCalledWith(COURSE, "수분을 늘리기 전 확인", "next");
    expect(first()).toHaveAttribute("aria-pressed", "true");
    expect(first()).toHaveTextContent("다음 수업에서 다루기");

    await userEvent.click(first());
    expect(api.setStuckPlan).toHaveBeenLastCalledWith(COURSE, "수분을 늘리기 전 확인", "done");
    expect(first()).toHaveTextContent("다뤘어요");

    await userEvent.click(first());
    expect(api.setStuckPlan).toHaveBeenLastCalledWith(COURSE, "수분을 늘리기 전 확인", null);
  });

  it("예전 서버(404)면 한 줄 + 다시 시도", async () => {
    const api = renderPage(fakeApi(new ApiError(404, "NOT_FOUND", "찾을 수 없어요.")));
    expect(await screen.findByRole("alert")).toHaveTextContent("수업 기록을 불러오지 못했어요.");
    await userEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(api.getCourseOverview).toHaveBeenCalledTimes(2);
  });
});
