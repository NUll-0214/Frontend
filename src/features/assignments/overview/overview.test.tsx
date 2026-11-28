import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import type { Assignment, ClassMap, Criterion, Report, SessionListItem, SessionListQuestion } from "@/domain/types";
import type { AssignmentOverview, OverviewStudent } from "@/domain/overview";
import { ApiError, type ExplainApi } from "@/services/api/ExplainApi";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import { ShellSlotsContext } from "@/shared/ui/shellSlots";
import { DeskPage } from "@/features/desk/DeskPage";

// 과제 화면(프론트 이슈 #24·#36): "반 이해도" 탭의 반 분포 카드 · 지도의 배점·자주 막힌 곳, "학생" 탭 학생 표의 학생이 한 말·점수·묶음.
// overview가 없거나 실패하면 지금 화면 그대로인지도 본다.

const q = (id: string, goal: number, professor: SessionListQuestion["professor_verdict"] = null): SessionListQuestion => ({
  id,
  order: goal + 1,
  topic: "주제",
  anchor_label: "표시한 표",
  ai_verdict: "partial",
  professor_verdict: professor,
  goal_index: goal,
  lens: null,
});

const row = (id: string, name: string, over: Partial<SessionListItem> = {}): SessionListItem => ({
  id,
  assignment_id: "a1",
  student_name: name,
  title: "제출물",
  source_kind: "sample",
  status: "completed",
  mode: "demo",
  exam_mode: "voice_only",
  created_at: "2026-11-26T05:00:00Z",
  completed_at: "2026-11-26T05:08:00Z",
  progress: { done: 2, total: 2 },
  verdict_counts: null,
  needs_check: false,
  face_check_status: null,
  paper: { material: "document", pages: [], indents: [], marks: [], sheets: [] },
  questions: [q(`${id}q1`, 0), q(`${id}q2`, 1)],
  reviewed_count: 0,
  ...over,
});

const ROWS = [
  row("s1", "박서윤"),
  row("s2", "장서영", { needs_check: true }),
  row("s3", "강지우", { questions: [q("s3q1", 0, "understood"), q("s3q2", 1, "partial")], reviewed_count: 2 }),
  row("s4", "최라온", { status: "in_progress", completed_at: null, progress: { done: 1, total: 2 } }),
];

const ASSIGNMENT = {
  id: "a1",
  title: "폐렴 환자 간호과정 보고서",
  course: "성인간호학",
  created_at: "2026-11-20T03:00:00Z",
  join_path: "/a/a1",
  criteria: [{ title: "우선순위를 설명할 수 있다" } as Criterion, { title: "중재가 왜 듣는지 설명할 수 있다" } as Criterion],
  stats: { students: 0, completed: 0, reviewed: 0, needs_check: 0, awaiting_review: 0 },
} as unknown as Assignment;

const MAP: ClassMap = {
  assignment_id: "a1",
  goals: ASSIGNMENT.criteria.map((c, i) => ({ index: i, text: c.title, asked: 0, counts: { understood: 0, partial: 0, not_explained: 0, pending: 0 }, entries: [] })),
  students: [],
};

const look = { code: "between_levels", label_ko: "두 수준 사이에 걸쳐 있어요" };

const student = (id: string, name: string, score: number | null, rank: number | null, over: Partial<OverviewStudent> = {}): OverviewStudent => ({
  session_id: id,
  student_name: name,
  status: score === null ? "in_progress" : "completed",
  needs_check: false,
  score,
  percent: score,
  rank,
  grade: null,
  final: false,
  answers: [],
  said: null,
  ...over,
});

function overview(over: Partial<AssignmentOverview> = {}): AssignmentOverview {
  return {
    assignment_id: "a1",
    counts: { students: 4, completed: 3, in_progress: 1, awaiting_review: 0, reviewed: 1, needs_check: 1 },
    grading: { max_score: 100, partial_percent: 50, cuts: { A: 80, B: 50 }, summary: { count: 3, mean: 58.3, median: 55, grades: { A: 1, B: 1, C: 1 }, final: 1 } },
    attention: {
      answers: 6,
      look: 2,
      reasons: [
        { code: "signals", label_ko: "확인 신호가 있는 답", count: 1 },
        { code: "between_levels", label_ko: "두 수준 사이에 걸친 답", count: 1 },
      ],
      first: { session_id: "s2", question_id: "s2q2" },
    },
    criteria: [
      { index: 0, title: "우선순위", weight: 40, asked: 3, judged: 1, counts: { understood: 2, partial: 1, not_explained: 0 }, follow_up_drop: 0, stuck: [] },
      {
        index: 1,
        title: "중재",
        weight: 60,
        asked: 3,
        judged: 1,
        counts: { understood: 0, partial: 2, not_explained: 1 },
        follow_up_drop: 0,
        stuck: [
          { concept: "수분을 늘리기 전 확인", count: 3, session_ids: [] },
          { concept: "섬모·기침으로 배출", count: 2, session_ids: [] },
        ],
      },
    ],
    students: [
      student("s1", "박서윤", 100, 1),
      student("s3", "강지우", 70, 2),
      student("s2", "장서영", 30, 3, {
        needs_check: true,
        answers: [{ criterion: 1, question_id: "s2q2", verdict: "partial", ai_verdict: "partial", by_professor: false, adjust: 0, look }],
        said: { criterion: 1, question_id: "s2q2", verdict: "not_explained", summary: "'물이 몸에 좋아서'라는 일반론에 머묾", quote: "물을 많이 마시면 몸에 좋으니까요." },
      }),
      student("s4", "최라온", null, null),
    ],
    ...over,
  };
}

/** 줄을 펼칠 때 부르는 리포트: 장서영의 두 답. 1번 답은 녹음이 있고, 2번 답은 근거 구절 대신 받아쓴 글만 있다. */
const REPORT = {
  items: [
    {
      question_id: "s2q1",
      summary: "우선순위를 가래로 잡음",
      evidence_quotes: ["가래 때문이라고 봤어요."],
      transcript: "",
      answer_audio_url: null,
      turns: [{ id: "t1", kind: "main", prompt: "", reason: null, time_limit_sec: 90, attempts: [{ number: 1, transcript: "가래 때문이라고 봤어요.", audio_url: "/api/sessions/s2/audio/1", is_counted: true }] }],
    },
    {
      question_id: "s2q2",
      summary: "'물이 몸에 좋아서'라는 일반론에 머묾",
      evidence_quotes: [],
      transcript: "",
      answer_audio_url: null,
      turns: [{ id: "t2", kind: "main", prompt: "", reason: null, time_limit_sec: 90, attempts: [{ number: 1, transcript: "물이 좋아서요. 그게 다예요.", audio_url: null, is_counted: true }] }],
    },
  ],
} as unknown as Report;

function fakeApi(ov: AssignmentOverview | Error = overview()) {
  return {
    getReport: vi.fn(async () => REPORT),
    assetUrl: vi.fn((path: string) => `http://api.test${path}?professor_token=tok`),
    listSessions: vi.fn(async () => ROWS),
    listAssignments: vi.fn(async () => [ASSIGNMENT]),
    getClassMap: vi.fn(async () => MAP),
    getAssignmentOverview: vi.fn(async () => {
      if (ov instanceof Error) throw ov;
      return ov;
    }),
    putGrading: vi.fn(async () => ASSIGNMENT),
    gradesCsvUrl: vi.fn((id: string) => `/api/assignments/${id}/grades.csv?professor_token=tok`),
  };
}

/** 지금 주소의 쿼리(URL 상태 확인용). */
function Where() {
  return <output data-testid="where">{useLocation().search}</output>;
}
const where = () => new URLSearchParams(screen.getByTestId("where").textContent ?? "");

let client: QueryClient | null = null;
afterEach(() => client?.clear());

function renderAt(url: string, api = fakeApi()) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={{ api: api as unknown as ExplainApi } as Services}>
        <MemoryRouter initialEntries={[url]}>
          <ShellSlotsContext.Provider value={{ left: null, right: null }}>
            <Routes>
              <Route
                path="/"
                element={
                  <>
                    <DeskPage />
                    <Where />
                  </>
                }
              />
            </Routes>
          </ShellSlotsContext.Provider>
        </MemoryRouter>
      </ServicesProvider>
    </QueryClientProvider>,
  );
  return api;
}

const card = async () => within(await screen.findByRole("region", { name: "반 분포와 직접 볼 답" }));
const groupHeads = () => Array.from(document.querySelectorAll('th[scope="colgroup"]')).map((th) => th.textContent?.replace(/\s+/g, " ").trim());

describe("반 분포 카드", () => {
  it("점 하나가 학생 한 명이고, 누르면 그 학생의 가장 약했던 답으로 간다. 대면 확인 권장 학생도 점으로 나온다", async () => {
    renderAt("/?a=a1&v=map");
    const c = await card();
    const dot = c.getByRole("link", { name: /^장서영 · 30점 · 3명 중 3등 · 대면 확인 권장/ });
    expect(dot).toHaveAttribute("href", "/review/s2?q=s2q2");
    expect(c.getAllByRole("link", { name: /명 중 \d등/ })).toHaveLength(3);
    expect(c.getByText("A 1명")).toBeInTheDocument();
    expect(c.getByText("B 1명")).toBeInTheDocument();
    expect(c.getByText("C 1명")).toBeInTheDocument();
    expect(c.getByText("평균 58점")).toBeInTheDocument();
    expect(c.getByText("AI 제안이 섞인 점수예요. 판단이 끝나면 확정돼요.")).toBeInTheDocument();
    expect(c.getByRole("link", { name: "성적표 내려받기(CSV)" })).toHaveAttribute("href", "/api/assignments/a1/grades.csv?professor_token=tok");
  });

  it("점에 포커스하면 이름·점수·등수와 학생이 한 말이 뜬다", async () => {
    renderAt("/?a=a1&v=map");
    const c = await card();
    fireEvent.focus(c.getByRole("link", { name: /^장서영/ }));
    expect(c.getByText("2번 · “물을 많이 마시면 몸에 좋으니까요.”")).toBeInTheDocument();
  });

  it("등급 선은 ←→로 1점씩 움직이고, 인원을 바로 다시 센 뒤 키를 떼면 저장한다", async () => {
    const api = renderAt("/?a=a1&v=map");
    const c = await card();
    const b = c.getByRole("slider", { name: "B 등급 선" });
    // B 선을 50 → 29: 30점 학생이 B로 올라간다
    for (let i = 0; i < 21; i++) fireEvent.keyDown(b, { key: "ArrowLeft" });
    expect(b).toHaveAttribute("aria-valuenow", "29");
    expect(c.getByText("B 2명")).toBeInTheDocument();
    expect(c.getByText("C 0명")).toBeInTheDocument();
    expect(api.putGrading).not.toHaveBeenCalled();
    fireEvent.keyUp(b, { key: "ArrowLeft" });
    await waitFor(() => expect(api.putGrading).toHaveBeenCalledWith("a1", { cuts: { A: 80, B: 29 } }));
  });

  it("A 선은 B 선 아래로 내려가지 않는다", async () => {
    renderAt("/?a=a1&v=map");
    const a = (await card()).getByRole("slider", { name: "A 등급 선" });
    for (let i = 0; i < 40; i++) fireEvent.keyDown(a, { key: "ArrowLeft" });
    expect(a).toHaveAttribute("aria-valuenow", "51");
  });

  it("직접 볼 답: 큰 숫자 · 이유 · 첫 답으로 가는 버튼", async () => {
    renderAt("/?a=a1&v=map");
    const c = await card();
    expect(c.getByText("확인 신호가 있는 답")).toBeInTheDocument();
    expect(c.getByText(/나머지 4개는 한 줄 근거를 읽고 묶어서 확정할 수 있어요/)).toBeInTheDocument();
    expect(c.getByRole("link", { name: "직접 볼 답부터 보기" })).toHaveAttribute("href", "/review/s2?q=s2q2");
  });

  it("직접 볼 답이 없으면 기준별로 나란히 보기로", async () => {
    renderAt("/?a=a1&v=map", fakeApi(overview({ attention: { answers: 6, look: 0, reasons: [], first: null } })));
    const c = await card();
    expect(c.getByText(/직접 볼 답이 없어요/)).toBeInTheDocument();
    expect(c.getByRole("link", { name: "기준별로 나란히 보기" })).toHaveAttribute("href", "/assignments/a1/criteria/0");
  });

  it("응시를 끝낸 학생이 없으면 카드 대신 한 줄", async () => {
    renderAt("/?a=a1&v=map", fakeApi(overview({ students: [student("s4", "최라온", null, null)] })));
    expect(await screen.findByText("아직 응시를 끝낸 학생이 없어요. QR을 띄워 주세요.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "반 분포와 직접 볼 답" })).toBeNull();
  });
});

describe("이해도 지도의 배점·자주 막힌 곳", () => {
  it("기준마다 배점, 가장 많이 막힌 곳 하나와 나머지 펼치기, 나란히 보기 링크", async () => {
    renderAt("/?a=a1&v=map");
    await card();
    const map = within(await screen.findByRole("list", { name: "확인하고 싶은 것별 반 전체 결과" }));
    expect(map.getByText("배점 40점")).toBeInTheDocument();
    expect(map.getByText("배점 60점")).toBeInTheDocument();
    expect(map.getByText("수분을 늘리기 전 확인")).toBeInTheDocument();
    expect(map.getByText("외 1곳")).toBeInTheDocument();
    const links = map.getAllByRole("link", { name: "나란히 보기 ›" });
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/assignments/a1/criteria/0", "/assignments/a1/criteria/1"]);
  });
});

describe("학생 표", () => {
  it("한 줄 표: 짧은 판정 칩 · 학생 인용 한 줄 · 정수 점수 · 판단 점. 응시 끝 열·AI 요약·직접 볼 답 점은 없다", async () => {
    renderAt("/?a=a1");
    await screen.findByRole("columnheader", { name: "점수" });
    const table = within(await screen.findByRole("table"));
    const heads = table.getAllByRole("columnheader").map((th) => th.textContent);
    expect(heads).toContain("학생이 한 말 가장 약했던 답");
    expect(heads).not.toContain("응시 끝");
    expect(heads[1]).toMatch(/기준 1 · 40점/);
    const jang = within(table.getByRole("row", { name: /장서영/ }));
    expect(jang.getByText("“물을 많이 마시면 몸에 좋으니까요.”")).toBeInTheDocument();
    expect(table.queryByText("'물이 몸에 좋아서'라는 일반론에 머묾")).toBeNull();
    expect(table.queryByText(/직접 볼 답:/)).toBeNull();
    expect(jang.getAllByText(/부분 이해 \(AI 제안\)/)).toHaveLength(2);
    expect(jang.getByText("대면 확인 권장")).toHaveClass("visually-hidden");
    expect(jang.getByText("30")).toHaveAttribute("title", "AI 제안이 섞인 임시 점수");
    expect(jang.getByText("판단 0/2")).toBeInTheDocument();
    const kang = within(table.getByRole("row", { name: /강지우/ }));
    expect(kang.getByText("판단 2/2")).toBeInTheDocument();
    expect(kang.getByText("부분 이해 (교수 판단)")).toBeInTheDocument();
    // 할 일 순에는 등수를 적지 않는다
    expect(table.queryByText(/\d등$/)).toBeNull();
  });

  it("할 일 순: 직접 볼 답 → 한 줄 근거 → 판단 끝 → 응시 중(접힘)", async () => {
    renderAt("/?a=a1");
    await screen.findByRole("columnheader", { name: "점수" });
    await screen.findByText("“물을 많이 마시면 몸에 좋으니까요.”");
    expect(groupHeads()).toEqual([
      expect.stringMatching(/^직접 볼 답이 있어요 1명/),
      expect.stringMatching(/^한 줄 근거로 확인하면 돼요 1명.*기준별로 나란히 보기 ›$/),
      expect.stringMatching(/^판단 끝 1명/),
      expect.stringMatching(/^응시 중 1명\s?펼치기/),
    ]);
    expect(screen.queryByText("최라온")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "펼치기" }));
    expect(screen.getByText("최라온")).toBeInTheDocument();
  });

  it("점수순: 등수대로, 등급이 바뀌는 자리에 등급 선", async () => {
    renderAt("/?a=a1&sort=score");
    await screen.findByRole("columnheader", { name: "점수" });
    expect(await screen.findByText("여기까지 A · 80점 이상 1명")).toBeInTheDocument();
    expect(screen.getByText("여기까지 B · 50점 이상 1명")).toBeInTheDocument();
    const names = Array.from(document.querySelectorAll('tbody th[scope="row"]')).map((th) => th.firstElementChild?.textContent);
    expect(names.slice(0, 3)).toEqual(["박서윤", "강지우", "장서영"]);
    expect((screen.getByRole("combobox", { name: "정렬" }) as HTMLSelectElement).value).toBe("score");
  });
});

describe("학생 탭: 요약 띠·범례·등수", () => {
  const strip = async () => within(await screen.findByRole("group", { name: "학생 요약" }));

  it("판단 n / 응시 끝 m명 · 직접 볼 답 · 대면 확인 권장, 오른쪽 끝은 첫 직접 볼 답으로", async () => {
    renderAt("/?a=a1");
    const st = await strip();
    expect(st.getByRole("button", { name: "판단한 학생 1명 / 응시 끝 3명, 판단 남음만 보기" })).toHaveTextContent("판단1/ 3명");
    expect(st.getByRole("button", { name: /^직접 볼 답 2개/ })).toBeInTheDocument();
    expect(st.getByRole("button", { name: /^대면 확인 권장 1명/ })).toBeInTheDocument();
    expect(st.getByRole("link", { name: "직접 볼 답부터 보기" })).toHaveAttribute("href", "/review/s2?q=s2q2");
  });

  it("칸을 누르면 그 걸러 보기로: 판단 → 판단 남음, 대면 확인 권장 → 그 학생만, 직접 볼 답 → 할 일 순 전체", async () => {
    renderAt("/?a=a1&sort=score");
    const st = await strip();
    await userEvent.click(st.getByRole("button", { name: /^판단한 학생/ }));
    expect(where().get("f")).toBe("todo");
    await userEvent.click(st.getByRole("button", { name: /^대면 확인 권장/ }));
    expect(where().get("f")).toBe("check");
    await userEvent.click(st.getByRole("button", { name: /^직접 볼 답/ }));
    expect(where().get("f")).toBeNull();
    expect(where().get("sort")).toBeNull();
  });

  it("범례는 표 아래 한 줄(교수님 판단 / AI 제안 / 임시 점수)이고 표 위 범례는 없다", async () => {
    renderAt("/?a=a1");
    const table = await screen.findByRole("table");
    await screen.findByRole("columnheader", { name: "점수" });
    const legend = screen.getByText("교수님 판단").closest("p")!;
    expect(legend).toHaveTextContent("교수님 판단");
    expect(legend).toHaveTextContent("AI 제안");
    expect(legend).toHaveTextContent("AI 제안이 섞인 임시 점수");
    expect(table.compareDocumentPosition(legend) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("색 바탕 = 교수 판단")).toBeNull();
  });

  it("판단이 다 끝난 학생의 점수는 확정(임시 표시 없음), 등수는 점수순일 때만", async () => {
    renderAt("/?a=a1&sort=score", fakeApi(overview({ students: [student("s1", "박서윤", 100, 1, { final: true }), student("s3", "강지우", 70, 2)] })));
    const table = within(await screen.findByRole("table"));
    const park = within(await table.findByRole("row", { name: /박서윤/ }));
    expect(park.getByText("100")).not.toHaveAttribute("title");
    expect(park.getByText("1등")).toBeInTheDocument();
    expect(within(table.getByRole("row", { name: /강지우/ })).getByText("70")).toHaveAttribute("title", "AI 제안이 섞인 임시 점수");
  });
});

describe("학생 탭: 줄 펼치기", () => {
  const rowOf = async (name: string) => within(await screen.findByRole("table")).findByRole("row", { name: new RegExp(name) });

  it("줄을 누르면 리포트를 불러 기준마다 카드(기준 이름 · AI 요약 · 학생 인용 · 재생)와 '이 학생 판단하기'", async () => {
    const api = renderAt("/?a=a1");
    await screen.findByRole("columnheader", { name: "점수" });
    const row = await rowOf("장서영");
    expect(row).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(within(row).getByText("“물을 많이 마시면 몸에 좋으니까요.”"));
    expect(row).toHaveAttribute("aria-expanded", "true");
    expect(api.getReport).toHaveBeenCalledWith("s2");
    const panel = within(document.getElementById(row.getAttribute("aria-controls")!)!);
    expect(await panel.findByText("“가래 때문이라고 봤어요.”")).toBeInTheDocument();
    // 근거 구절이 없으면 본 답 받아쓴 글의 첫 문장
    expect(panel.getByText("“물이 좋아서요.”")).toBeInTheDocument();
    expect(panel.getByText("'물이 몸에 좋아서'라는 일반론에 머묾")).toBeInTheDocument();
    expect(panel.getByText("기준 1 · 우선순위를 설명할 수 있다")).toBeInTheDocument();
    // 녹음이 있는 답만 재생 버튼
    expect(panel.getAllByRole("button", { name: /녹음 듣기$/ })).toHaveLength(1);
    expect(panel.getByRole("link", { name: "이 학생 판단하기" })).toHaveAttribute("href", "/review/s2?q=s2q1");
    // 다시 누르면 접힌다
    fireEvent.click(within(row).getByText("“물을 많이 마시면 몸에 좋으니까요.”"));
    expect(row).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: "이 학생 판단하기" })).toBeNull();
  });

  it("재생은 교수 토큰이 붙은 주소로, 누르면 멈추기로 바뀐다", async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const api = renderAt("/?a=a1");
    await screen.findByRole("columnheader", { name: "점수" });
    fireEvent.click(within(await rowOf("장서영")).getByText("“물을 많이 마시면 몸에 좋으니까요.”"));
    const listen = await screen.findByRole("button", { name: /녹음 듣기$/ });
    fireEvent.click(listen);
    expect(api.assetUrl).toHaveBeenCalledWith("/api/sessions/s2/audio/1");
    expect(play).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /녹음 멈추기$/ })).toHaveAttribute("aria-pressed", "true");
    play.mockRestore();
  });

  it("이름에 포커스가 있을 때 Space로 펼치고 접는다. 한 번에 한 줄만 펼친다", async () => {
    renderAt("/?a=a1");
    await screen.findByRole("columnheader", { name: "점수" });
    const jang = await rowOf("장서영");
    const park = await rowOf("박서윤");
    fireEvent.keyDown(within(jang).getByRole("link", { name: "장서영" }), { key: " " });
    expect(jang).toHaveAttribute("aria-expanded", "true");
    fireEvent.keyDown(within(park).getByRole("link", { name: "박서윤" }), { key: " " });
    expect(park).toHaveAttribute("aria-expanded", "true");
    expect(jang).toHaveAttribute("aria-expanded", "false");
    fireEvent.keyDown(within(park).getByRole("link", { name: "박서윤" }), { key: " " });
    expect(park).toHaveAttribute("aria-expanded", "false");
  });

  it("이름과 ›는 지금처럼 판단 화면으로 가는 링크다", async () => {
    renderAt("/?a=a1");
    await screen.findByRole("columnheader", { name: "점수" });
    const row = await rowOf("장서영");
    expect(within(row).getByRole("link", { name: "장서영" })).toHaveAttribute("href", "/review/s2?q=s2q1");
    expect(row.querySelector('td a[href="/review/s2?q=s2q1"]')).not.toBeNull();
  });

  it("불러오는 동안 카드 자리를 미리 잡고, 실패하면 한 문장과 다시 시도", async () => {
    const api = fakeApi();
    let fail!: (e: Error) => void;
    api.getReport.mockImplementationOnce(() => new Promise<Report>((_, reject) => (fail = reject)));
    renderAt("/?a=a1", api);
    await screen.findByRole("columnheader", { name: "점수" });
    const row = await rowOf("장서영");
    fireEvent.click(within(row).getByText("“물을 많이 마시면 몸에 좋으니까요.”"));
    const panel = document.getElementById(row.getAttribute("aria-controls")!)!;
    expect(panel).toHaveAttribute("aria-busy", "true");
    expect(within(panel).getByText("기준 2 · 중재가 왜 듣는지 설명할 수 있다")).toBeInTheDocument();
    fail(new Error("down"));
    expect(await within(panel).findByText("미리 보기를 불러오지 못했어요.")).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "다시 시도" }));
    expect(await within(panel).findByText("“가래 때문이라고 봤어요.”")).toBeInTheDocument();
  });

  it("응시 중 학생은 펼치지 않는다", async () => {
    renderAt("/?a=a1");
    await screen.findByRole("columnheader", { name: "점수" });
    fireEvent.click(screen.getByRole("button", { name: "펼치기" }));
    expect(await rowOf("최라온")).not.toHaveAttribute("aria-expanded");
  });
});

describe("overview가 없을 때(구버전 서버)", () => {
  it("새 카드·새 열 없이 지금 화면 그대로", async () => {
    const api = fakeApi(new ApiError(404, "http_error", "찾을 수 없어요."));
    renderAt("/?a=a1", api);
    const table = within(await screen.findByRole("table"));
    await waitFor(() => expect(api.getAssignmentOverview).toHaveBeenCalled());
    const heads = table.getAllByRole("columnheader").map((th) => th.textContent);
    expect(heads).toContain("응시 끝");
    expect(heads).not.toContain("점수");
    expect(screen.queryByText("나란히 보기 ›")).toBeNull();
    expect(Array.from(screen.getByRole("combobox", { name: "정렬" }).querySelectorAll("option")).map((o) => o.textContent)).not.toContain("점수순");
  });

  it("반 이해도 탭은 카드 없이 지도만", async () => {
    renderAt("/?a=a1&v=map", fakeApi(new ApiError(404, "http_error", "찾을 수 없어요.")));
    await screen.findByRole("list", { name: "확인하고 싶은 것별 반 전체 결과" });
    expect(screen.queryByRole("region", { name: "반 분포와 직접 볼 답" })).toBeNull();
    expect(screen.queryByText("나란히 보기 ›")).toBeNull();
  });
});
