import { useMemo, useState, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import type { Assignment, ClassMap, Criterion, SessionListItem, SessionListQuestion, Verdict } from "@/domain/types";
import type { ExplainApi } from "@/services/api/ExplainApi";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import { ShellSlotsContext } from "@/shared/ui/shellSlots";
import { DeskPage } from "./DeskPage";

// 이 파일은 첫 화면의 본문과, 그 화면이 헤더에 넘기는 제목·부제·버튼만 본다.
// 사이드바·학기 고르기·"테스트" 패널은 틀의 것이라 `ProfShell.test.tsx`·`AppShell.test.tsx`가 맡는다.

// ── 가짜 데이터 ─────────────────────────────────────────
const q = (id: string, professor: Verdict | null = null): SessionListQuestion => ({
  id,
  order: Number(id.replace(/\D/g, "")) || 1,
  topic: "주제",
  anchor_label: "표시한 문단",
  ai_verdict: "partial",
  professor_verdict: professor,
  goal_index: null,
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
  progress: { done: 3, total: 3 },
  verdict_counts: null,
  needs_check: false,
  face_check_status: null,
  paper: { material: "document", pages: [], indents: [], marks: [], sheets: [] },
  questions: [q("q1"), q("q2"), q("q3")],
  reviewed_count: 0,
  ...over,
});

const criterion = (index: number, title: string) => ({ index, title }) as Criterion;

const assignment = (id: string, title: string, course: string, created_at = "2026-11-20T03:00:00Z", criteria: Criterion[] = []): Assignment =>
  ({
    id,
    title,
    course,
    created_at,
    join_path: `/a/${id}`,
    criteria,
    stats: { students: 0, completed: 0, reviewed: 0, needs_check: 0, awaiting_review: 0 },
  }) as Assignment;

/**
 * a1 간호 중재 계획(기준 3개): s1 김가람(대면 확인 권장, 판단 0/3) · s5 정마루(판단 1/3) · s2 이나래(판단 끝)
 *   → 기준 2는 세 명 모두 부분 이해라 "반이 어려워한 기준"에 나온다(기준 1·3은 이해함이 섞여 나오지 않는다).
 * a2 적정 실험 보고서: s3 박다온(질문 검수 대기) · s4 최라온(응시 중 1/3)
 * a3 손익분기점 분석: 응시 없음(가장 최근에 만든 과제)
 * a4 지난 학기 과제(2026학년도 1학기): s7 오하늘
 * s6 한바다: 과제 없이 해 본 응시(숫자에 넣지 않는다)
 */
const ROWS: SessionListItem[] = [
  row("s1", "김가람", { needs_check: true, completed_at: "2026-11-26T05:30:00Z" }),
  row("s2", "이나래", { questions: [q("q1", "understood"), q("q2", "partial"), q("q3", "understood")], reviewed_count: 3 }),
  row("s3", "박다온", { assignment_id: "a2", status: "awaiting_review", completed_at: null, progress: { done: 0, total: 3 } }),
  row("s4", "최라온", { assignment_id: "a2", status: "in_progress", completed_at: null, progress: { done: 1, total: 3 } }),
  row("s5", "정마루", { completed_at: "2026-11-26T05:20:00Z", questions: [q("q1", "understood"), q("q2"), q("q3")], reviewed_count: 1 }),
  row("s6", "한바다", { assignment_id: null, completed_at: "2026-11-26T05:10:00Z" }),
  row("s7", "오하늘", { assignment_id: "a4", created_at: "2026-04-10T03:00:00Z", completed_at: "2026-04-10T03:08:00Z" }),
];

const ASSIGNMENTS: Assignment[] = [
  assignment("a1", "간호 중재 계획", "성인간호학", "2026-11-20T03:00:00Z", [
    criterion(0, "우선순위의 근거를 설명할 수 있다"),
    criterion(1, "중재가 왜 듣는지 설명할 수 있다"),
    criterion(2, "평가 결과로 계획을 고칠 수 있다"),
  ]),
  assignment("a2", "적정 실험 보고서", "일반화학", "2026-11-21T03:00:00Z"),
  assignment("a3", "손익분기점 분석", "경영학원론", "2026-11-22T03:00:00Z"),
  assignment("a4", "지난 학기 과제", "성인간호학", "2026-04-01T03:00:00Z"),
];

/** 아무도 판단을 끝내지 않은 처음 상태(이나래의 판단을 지운다). */
const FIRST_ROWS = ROWS.filter((r) => r.id !== "s2");

/** 과제 화면의 반 이해도 지도: 기준마다 한 줄(칸은 비워 둔다. 이 파일은 지도가 어디에 놓이고 무엇으로 이어지는지만 본다). */
const classMap = (assignments: Assignment[], id: string): ClassMap => ({
  assignment_id: id,
  goals: (assignments.find((x) => x.id === id)?.criteria ?? []).map((c, i) => ({
    index: i,
    text: c.title,
    asked: 0,
    counts: { understood: 0, partial: 0, not_explained: 0, pending: 0 },
    entries: [],
  })),
  students: [],
});

function fakeApi(rows: SessionListItem[] = ROWS, assignments: Assignment[] = ASSIGNMENTS) {
  return {
    listSessions: vi.fn(async () => rows),
    listAssignments: vi.fn(async () => assignments),
    getClassMap: vi.fn(async (id: string) => classMap(assignments, id)),
  };
}

/** 지금 주소의 쿼리를 그대로 보여 준다(URL 상태 확인용). */
function Where() {
  const loc = useLocation();
  return <output data-testid="where">{loc.search}</output>;
}
const where = () => new URLSearchParams(screen.getByTestId("where").textContent ?? "");

/**
 * 틀(AppShell)의 헤더 자리만 흉내 낸다: 화면이 `ShellHead`로 보내는 제목·부제·버튼이 <header> 안에 그려진다.
 * 진짜 틀(사이드바·서랍·테스트 패널)을 끌어오지 않아 이 화면의 것만 확인할 수 있다.
 */
function HeaderOnlyShell({ children }: { children: ReactNode }) {
  const [left, setLeft] = useState<HTMLElement | null>(null);
  const [right, setRight] = useState<HTMLElement | null>(null);
  const slots = useMemo(() => ({ left, right }), [left, right]);
  return (
    <>
      <header>
        <div ref={setLeft} />
        <div ref={setRight} />
      </header>
      <ShellSlotsContext.Provider value={slots}>{children}</ShellSlotsContext.Provider>
    </>
  );
}

let client: QueryClient | null = null;
afterEach(() => {
  client?.clear();
});

function renderAt(url: string, api = fakeApi()) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const services = { api: api as unknown as ExplainApi } as Services;
  render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={services}>
        <MemoryRouter initialEntries={[url]}>
          <HeaderOnlyShell>
            <Routes>
              <Route path="/assignments/new" element={<p>새 과제 화면</p>} />
              <Route path="/" element={<DeskPage />} />
            </Routes>
            <Where />
          </HeaderOnlyShell>
        </MemoryRouter>
      </ServicesProvider>
    </QueryClientProvider>,
  );
  return api;
}

const main = () => screen.getByRole("main");
const header = () => within(screen.getByRole("banner"));
const title = (name: string) => screen.findByRole("heading", { level: 1, name });
/** 현황의 "지금 할 일" 구역. */
const nextUp = async () => within(await screen.findByRole("region", { name: "지금 할 일" }));
const weak = () => within(screen.getByRole("region", { name: "반이 어려워한 기준" }));
const steps = () => screen.queryByRole("list", { name: "처음 쓰는 순서" });
/** 표의 학생 이름(위에서 아래로). */
const names = () => Array.from(main().querySelectorAll('tbody th[scope="row"]')).map((th) => th.firstElementChild?.textContent);
/** 거르기 칸. 글자와 숫자가 붙어 읽힌다("판단 남음2"). */
const filterTab = (label: string, n: number) => screen.getByRole("radio", { name: `${label}${n}` });
/** 표의 묶음 소제목("판단 남음 2"). */
const groupHeads = () => Array.from(main().querySelectorAll('th[scope="colgroup"]')).map((th) => th.textContent?.replace(/\s+/g, " ").trim());
const columnHeads = () => Array.from(main().querySelectorAll("thead th")).map((th) => th.textContent);
const table = async () => within(await screen.findByRole("table"));

describe("DeskPage — 현황: 지금 할 일", () => {
  it("헤더에는 제목 '현황'과 '새 과제 만들기' 하나만 있다(부제와 '이어서 판단하기'는 없다)", async () => {
    renderAt("/");
    await nextUp();
    expect(header().getByRole("heading", { level: 1, name: "현황" })).toBeInTheDocument();
    expect(header().getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("banner").textContent).toBe("현황새 과제 만들기");
  });

  it("헤더의 '새 과제 만들기'를 누르면 과제 만들기 화면으로 간다", async () => {
    renderAt("/");
    await nextUp();
    await userEvent.click(header().getByRole("link", { name: "새 과제 만들기" }));
    expect(await screen.findByText("새 과제 화면")).toBeInTheDocument();
  });

  it("다음 판단: 할 일 순 첫 학생의 이름 · 대면 확인 권장 표시 · 과제 이름과 응시가 끝난 때, 버튼은 판단 안 한 첫 질문으로", async () => {
    renderAt("/");
    const box = await nextUp();
    expect(box.getByText("다음 판단")).toBeInTheDocument();
    expect(box.getByText("김가람")).toBeInTheDocument();
    expect(box.getByText("대면 확인 권장")).toBeInTheDocument();
    expect(box.getByText(/^간호 중재 계획 · .+ 응시 끝$/)).toBeInTheDocument();
    expect(box.getByRole("link", { name: "이어서 판단하기" })).toHaveAttribute("href", "/review/s1?q=q1");
  });

  it("교수 판단이 아직 하나도 없으면 버튼 글자는 '판단 시작하기'", async () => {
    renderAt("/", fakeApi([row("s1", "김가람"), row("s9", "서나은")]));
    const box = await nextUp();
    expect(box.getByRole("link", { name: "판단 시작하기" })).toHaveAttribute("href", "/review/s1?q=q1");
    expect(box.queryByRole("link", { name: "이어서 판단하기" })).toBeNull();
  });

  it("AI 제안은 여기에 그리지 않는다(답을 읽기 전에 AI 판정부터 보이지 않게)", async () => {
    renderAt("/");
    const box = await nextUp();
    expect(box.queryByText(/부분 이해|이해함|설명 못함|AI 제안/)).toBeNull();
  });

  it("질문 검수를 기다리는 학생이 있으면 윗줄에 몇 명인지와 '검수하기'(그 과제의 질문 검수)", async () => {
    renderAt("/");
    const box = await nextUp();
    expect(box.getByText("질문 검수")).toBeInTheDocument();
    expect(box.getByText("1명이 응시를 기다리고 있어요")).toBeInTheDocument();
    expect(box.getByRole("link", { name: "검수하기" })).toHaveAttribute("href", "/assignments/a2/review");
  });

  it("질문 검수 대기가 없으면 그 줄이 없다", async () => {
    renderAt("/", fakeApi(ROWS.filter((r) => r.id !== "s3")));
    const box = await nextUp();
    expect(box.queryByText("질문 검수")).toBeNull();
    expect(box.queryByRole("link", { name: "검수하기" })).toBeNull();
  });

  it("판단이 남은 학생이 없으면 한 문장만, 응시 중인 학생이 있으면 그 수를 덧붙인다", async () => {
    renderAt("/", fakeApi(ROWS.filter((r) => r.id === "s2" || r.id === "s4")));
    const box = await nextUp();
    expect(box.getByText("지금 판단할 학생이 없어요")).toBeInTheDocument();
    expect(box.getByText("응시 중 1명 · 응시가 끝나면 판단 남음으로 옮겨져요")).toBeInTheDocument();
    expect(box.queryByRole("link")).toBeNull();
    expect(box.queryByRole("button")).toBeNull();
  });

  it("응시가 하나도 없으면 가장 최근 과제의 학생 링크를 복사하게 한다", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderAt("/", fakeApi([]));
    const box = await nextUp();
    expect(box.getByText("학생에게 링크를 보내 주세요")).toBeInTheDocument();
    expect(box.getByText("손익분기점 분석")).toBeInTheDocument();
    fireEvent.click(box.getByRole("button", { name: "학생 링크 복사" }));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/a/a3`);
    expect(await box.findByRole("button", { name: "학생 링크를 복사했어요" })).toBeInTheDocument();
    // 화면 읽기 프로그램에는 따로 한 번 읽힌다.
    expect(screen.getByText("학생 링크를 복사했어요", { selector: "p" })).toHaveAttribute("role", "status");
  });

  it("링크를 복사하지 못하면 못 했다고 알린다", async () => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn(async () => Promise.reject(new Error("denied"))) }, configurable: true });
    renderAt("/", fakeApi([]));
    const box = await nextUp();
    fireEvent.click(box.getByRole("button", { name: "학생 링크 복사" }));
    expect(await box.findByRole("button", { name: "복사하지 못했어요. QR을 띄워 주세요" })).toBeInTheDocument();
  });

  it("학생 표·검색은 늘어놓지 않는다(학생을 고르는 길은 사이드바와 과제 화면에 있다)", async () => {
    renderAt("/");
    await nextUp();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByText("이나래")).toBeNull();
    expect(screen.queryByText(/먼저 볼 학생/)).toBeNull();
  });

  it("과제 없이 해 본 응시와 다른 학기의 응시는 세지 않는다", async () => {
    renderAt("/", fakeApi(ROWS.filter((r) => r.id === "s6" || r.id === "s7")));
    const box = await nextUp();
    expect(box.getByText("학생에게 링크를 보내 주세요")).toBeInTheDocument();
    expect(screen.queryByText("한바다")).toBeNull();
    expect(screen.queryByText("오하늘")).toBeNull();
  });

  it("학기를 고르면(?term=) 그 학기의 학생이 다음 판단이 된다", async () => {
    renderAt("/?term=2026%ED%95%99%EB%85%84%EB%8F%84+1%ED%95%99%EA%B8%B0");
    const box = await nextUp();
    expect(box.getByText("오하늘")).toBeInTheDocument();
    expect(box.getByText(/^지난 학기 과제 · /)).toBeInTheDocument();
  });

  it("없는 과제 id로 들어오면 현황을 보여 준다", async () => {
    renderAt("/?a=nope");
    await title("현황");
    expect((await nextUp()).getByText("김가람")).toBeInTheDocument();
  });

  it("'부정행위'라는 말과 점수를 쓰지 않는다", async () => {
    renderAt("/");
    await nextUp();
    expect(document.body.textContent).not.toMatch(/부정행위|점\b/);
  });

  it("숫자 카드 아래에 놓이고, 처음 쓰는 네 걸음은 그리지 않는다(이슈 #29)", async () => {
    renderAt("/", fakeApi(FIRST_ROWS));
    await nextUp();
    const tiles = screen.getByRole("list", { name: "이번 학기 진행" });
    const box = screen.getByRole("region", { name: "지금 할 일" });
    expect(tiles.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(steps()).toBeNull();
  });
});

describe("DeskPage — 현황: 숫자 카드와 과제별 진행", () => {
  /** 카드 하나(링크)의 이름은 이름표로 시작한다. */
  const tile = (name: string) => within(screen.getByRole("list", { name: "이번 학기 진행" })).getByRole("link", { name: new RegExp(`^${name}`) });
  const progress = () => within(screen.getByRole("region", { name: "과제별 진행" }));

  it("카드 넷(이슈 #29): 응시 완료 → 판단 진행 → 반 이해도 → 대면 확인 권장", async () => {
    renderAt("/");
    await nextUp();
    // 이 학기 과제에 낸 응시: a1 세 명(모두 응시 끝, 이나래만 판단 끝, 김가람 대면 확인 권장) + a2 두 명(검수 대기 · 응시 중)
    // 응시 완료 = 응시 끝 3 ÷ 응시 시작 4(응시 중 1 + 응시 끝 3, 검수 대기는 아직 시작 전)
    expect(tile("응시 완료")).toHaveTextContent("응시 완료75%3 / 4명응시 중 1명");
    // 판단 진행 = 질문을 모두 교수가 확정한 학생 1 ÷ 응시 끝 3
    expect(tile("판단 진행")).toHaveTextContent("판단 진행1/ 3명 확정질문을 모두 교수가 확정한 학생 · 33%");
    // 반 이해도: 확정(이나래 이해·부분·이해, 정마루 이해) + AI 제안(김가람 부분 ×3, 정마루 부분 ×2) = 답 9개 중 이해함 3개
    expect(tile("반 이해도")).toHaveTextContent("반 이해도AI 제안 포함33%이해함 · 답 9개 중 3개부분 이해 67% · 설명 못함 0%");
    expect(tile("대면 확인 권장")).toHaveTextContent("대면 확인 권장1명예정 0 · 권장 1");
  });

  it("카드를 누르면 그 목록으로 간다: 응시 중 · 판단 남음 · 반이 어려워한 기준 · 대면 확인 권장(학기·정렬은 들고 간다)", async () => {
    renderAt("/?sort=name");
    await nextUp();
    expect(tile("응시 완료")).toHaveAttribute("href", "/?f=live&sort=name");
    expect(tile("판단 진행")).toHaveAttribute("href", "/?f=todo&sort=name");
    expect(tile("반 이해도")).toHaveAttribute("href", "#desk-weak");
    expect(tile("대면 확인 권장")).toHaveAttribute("href", "/?f=check&sort=name");
  });

  it("'반 이해도' 카드를 누르면 주소는 그대로 두고 같은 화면의 '반이 어려워한 기준'으로 내려간다(PR #33 리뷰)", async () => {
    const scrollIntoView = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      renderAt("/?term=2026%ED%95%99%EB%85%84%EB%8F%84+2%ED%95%99%EA%B8%B0&sort=recent");
      await nextUp();
      const before = screen.getByTestId("where").textContent;
      await userEvent.click(tile("반 이해도"));
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect((scrollIntoView.mock.instances[0] as unknown as HTMLElement).id).toBe("desk-weak");
      expect(screen.getByTestId("where").textContent).toBe(before);
      expect(where().get("sort")).toBe("recent");
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it("남은 것이 없을 때: 응시 중·대면 확인이 없으면 없다고 적고, 모두 교수가 확정했으면 'AI 제안 포함'이 없다", async () => {
    renderAt("/", fakeApi([row("s2", "이나래", { questions: [q("q1", "understood"), q("q2", "partial"), q("q3", "understood")], reviewed_count: 3 })]));
    await nextUp();
    expect(tile("응시 완료")).toHaveTextContent("응시 완료100%1 / 1명응시 중인 학생은 없어요");
    expect(tile("판단 진행")).toHaveTextContent("판단 진행1/ 1명 확정질문을 모두 교수가 확정한 학생 · 100%");
    expect(tile("반 이해도")).toHaveTextContent("반 이해도67%이해함 · 답 3개 중 2개");
    expect(tile("반 이해도")).not.toHaveTextContent("AI 제안 포함");
    expect(tile("대면 확인 권장")).toHaveTextContent("대면 확인 권장0명권하는 학생이 없어요");
  });

  it("아직 응시를 시작한 학생이 없으면 비율 대신 '—'와 언제 보이는지", async () => {
    renderAt("/", fakeApi(ROWS.filter((r) => r.id === "s3")));
    await nextUp();
    expect(tile("응시 완료")).toHaveTextContent("응시 완료—0 / 0명학생이 응시를 시작하면 보여요");
    expect(tile("판단 진행")).toHaveTextContent("응시가 끝나면 판단할 수 있어요");
    expect(tile("반 이해도")).toHaveTextContent("반 이해도—이해함 · 답 0개 중 0개응시가 끝나면 보여요");
  });

  it("과제별 진행: 과제 한 줄 = 낸 학생 · 응시 끝 · 판단 · 대면 확인 권장, 누르면 그 과제 화면", async () => {
    renderAt("/");
    await nextUp();
    const rows = progress().getAllByRole("link");
    // 이 학기 과제 셋(지난 학기 과제는 없다)
    expect(rows).toHaveLength(3);
    const a1 = progress().getByRole("link", { name: /간호 중재 계획/ });
    expect(a1).toHaveAttribute("href", "/?a=a1");
    expect(a1).toHaveTextContent("성인간호학");
    expect(a1).toHaveTextContent("낸 학생 3명");
    expect(a1).toHaveTextContent("응시 끝 3명");
    expect(a1).toHaveTextContent("판단 1/3");
    expect(a1).toHaveTextContent("대면 확인 권장 1명");
    // 검수를 기다리는 학생이 있는 과제는 과목 옆에 알린다
    expect(progress().getByRole("link", { name: /적정 실험 보고서/ })).toHaveTextContent("검수 대기 1명");
    // 낸 학생이 없는 과제는 숫자 대신 한 문장
    expect(progress().getByRole("link", { name: /손익분기점 분석/ })).toHaveTextContent("아직 낸 학생이 없어요");
    expect(progress().queryByText("지난 학기 과제")).toBeNull();
  });

  it("학기와 정렬은 과제 줄의 주소에 그대로 들고 간다", async () => {
    renderAt("/?term=2026%ED%95%99%EB%85%84%EB%8F%84+1%ED%95%99%EA%B8%B0&sort=name");
    await nextUp();
    const link = progress().getByRole("link", { name: /지난 학기 과제/ });
    const href = new URLSearchParams((link.getAttribute("href") ?? "").replace(/^\/\?/, ""));
    expect(href.get("a")).toBe("a4");
    expect(href.get("sort")).toBe("name");
    expect(href.get("term")).toBe("2026학년도 1학기");
  });
});

describe("DeskPage — 현황: 처음 쓰는 네 걸음", () => {
  const stepNow = () => within(steps() as HTMLElement).getAllByRole("listitem").find((li) => li.getAttribute("aria-current") === "step")?.textContent;

  it("과제가 하나도 없으면 한 문장 + 네 걸음(첫 걸음이 지금) + 새 과제 만들기", async () => {
    renderAt("/", fakeApi([], []));
    expect(await screen.findByText("과제를 만들면 학생이 말로 설명하고, 교수님이 근거를 보고 판단해요")).toBeInTheDocument();
    expect(stepNow()).toBe("과제 만들기");
    expect(screen.queryByRole("region", { name: "지금 할 일" })).toBeNull();
    await userEvent.click(within(main()).getByRole("button", { name: "새 과제 만들기" }));
    expect(await screen.findByText("새 과제 화면")).toBeInTheDocument();
  });
});

describe("DeskPage — 현황: 반이 어려워한 기준", () => {
  it("한 줄 = 기준 하나: 설명 못함 % · 기준 문장 · 과목 · 과제 · 응답 수 · 판정별 사람 수 · AI 제안과 교수 확정 수", async () => {
    renderAt("/");
    await nextUp();
    // a1의 기준 셋 모두 부분 이해가 있다. 설명 못함은 모두 0%라 응답 수도 같으면 기준 순서대로.
    const rows = weak().getAllByRole("link");
    expect(rows).toHaveLength(3);
    const line = rows[1] as HTMLElement;
    expect(line).toHaveAttribute("href", "/?a=a1");
    expect(within(line).getByText("중재가 왜 듣는지 설명할 수 있다")).toBeInTheDocument();
    expect(within(line).getByText("성인간호학 · 간호 중재 계획 · 응답 3명")).toBeInTheDocument();
    expect(line).toHaveTextContent(/^0%설명 못함/);
    expect(line).toHaveTextContent("이해함 0부분 이해 3설명 못함 0");
    expect(line).toHaveTextContent("AI 제안 2 · 교수 확정 1");
    expect(weak().getByText("설명 못함 비율 높은 순")).toBeInTheDocument();
    expect(weak().getByText("판단 전인 답은 AI 제안으로 세요")).toBeInTheDocument();
  });

  it("설명 못함 비율이 높은 기준이 위. 30% 이상이면 ▲ 모양(읽기 프로그램에는 '많음'), 응답이 5명 미만이면 '응답 적음'", async () => {
    const ne = (id: string, name: string) => row(id, name, { questions: [q("q1", "not_explained"), q("q2", "understood"), q("q3", "understood")], reviewed_count: 3 });
    renderAt("/", fakeApi([ne("x1", "가"), ne("x2", "나"), row("x3", "다", { questions: [q("q1", "understood"), q("q2", "understood"), q("q3", "partial")], reviewed_count: 3 })]));
    await nextUp();
    const [top, second] = weak().getAllByRole("link") as HTMLElement[];
    expect(top).toHaveTextContent(/^67%▲설명 못함 많음/);
    expect(within(top as HTMLElement).getByText("많음")).toHaveClass("visually-hidden");
    expect(within(top as HTMLElement).getByText("우선순위의 근거를 설명할 수 있다")).toBeInTheDocument();
    expect(within(top as HTMLElement).getByText("응답 적음")).toBeInTheDocument();
    expect(second).toHaveTextContent(/^0%설명 못함평가 결과로/);
    expect(second).not.toHaveTextContent("많음");
  });

  it("응답이 5명 이상이면 '응답 적음'을 붙이지 않는다", async () => {
    const one = (id: string) => row(id, id, { questions: [q("q1", "not_explained")], reviewed_count: 1 });
    renderAt("/", fakeApi(["y1", "y2", "y3", "y4", "y5"].map(one)));
    await nextUp();
    const [top] = weak().getAllByRole("link") as HTMLElement[];
    expect(top).toHaveTextContent("응답 5명");
    expect(within(top as HTMLElement).queryByText("응답 적음")).toBeNull();
  });

  it("줄을 누르면 그 과제 화면으로 간다", async () => {
    renderAt("/");
    await nextUp();
    await userEvent.click(weak().getAllByRole("link")[0] as HTMLElement);
    await title("간호 중재 계획");
    expect(where().get("a")).toBe("a1");
  });

  it("어려워한 기준이 없으면 언제 생기는지 알려 준다", async () => {
    renderAt("/", fakeApi([row("s2", "이나래", { questions: [q("q1", "understood"), q("q2", "understood"), q("q3", "understood")], reviewed_count: 3 })]));
    await nextUp();
    expect(weak().getByText("아직 어려워한 기준이 없어요")).toBeInTheDocument();
    expect(weak().getByText("부분 이해나 설명 못함인 답이 생기면 여기에 보여요.")).toBeInTheDocument();
    expect(weak().queryByRole("link")).toBeNull();
  });
});

describe("DeskPage — 보기(?f=): 과제를 가로질러 그 학생들만", () => {
  it("판단 남음: 제목과 인원은 헤더에, 표에는 과제 이름이 붙고, 헤더에 '이어서 판단하기'(열릴 학생 이름은 title)", async () => {
    renderAt("/?f=todo");
    await title("판단 남음");
    await table();
    expect(header().getByText("학생 2명")).toBeInTheDocument();
    expect(names()).toEqual(["김가람", "정마루"]);
    expect(columnHeads().slice(0, 2)).toEqual(["학생", "과제"]);
    expect(within(main()).getAllByText("간호 중재 계획")).toHaveLength(2);
    const go = header().getByRole("link", { name: "이어서 판단하기" });
    expect(go).toHaveAttribute("href", "/review/s1?q=q1");
    expect(go).toHaveAttribute("title", "다음 판단 · 김가람");
  });

  it("대면 확인 권장: 표 위에 뜻 한 줄, 헤더에 판단 버튼은 없다", async () => {
    renderAt("/?f=check");
    await title("대면 확인 권장");
    await table();
    expect(screen.getByText("응시 중 관찰된 사실이 여럿 겹친 학생이에요. 판단과는 따로, 직접 만나 확인해 보세요.")).toBeInTheDocument();
    expect(names()).toEqual(["김가람"]);
    expect(header().queryByRole("link")).toBeNull();
  });

  it("응시 중: 열은 학생 · 과제 · 진행 · 시작한 때, 범례 없이 한 줄 안내. 줄은 누를 수 없다", async () => {
    renderAt("/?f=live");
    await title("응시 중");
    const t = await table();
    expect(columnHeads()).toEqual(["학생", "과제", "진행", "시작한 때"]);
    expect(names()).toEqual(["최라온"]);
    expect(t.getByText("응시 중 1/3")).toBeInTheDocument();
    expect(t.getByText("적정 실험 보고서")).toBeInTheDocument();
    expect(t.queryByRole("link")).toBeNull();
    expect(screen.getByText("응시가 끝나면 판단 남음으로 옮겨져요")).toBeInTheDocument();
    expect(screen.queryByText(/색 바탕/)).toBeNull();
    expect(document.body.textContent).not.toContain("답하는 중");
    expect(header().queryByRole("link")).toBeNull();
  });

  it("질문 검수 대기: 학생을 누르면 그 과제의 질문 검수로 간다", async () => {
    renderAt("/?f=review");
    await title("질문 검수 대기");
    const t = await table();
    expect(t.getByRole("link", { name: "박다온" })).toHaveAttribute("href", "/assignments/a2/review");
    expect(header().queryByRole("link")).toBeNull();
  });

  it("해당하는 학생이 없으면 무엇이 없는지 한 문장 + 현황으로 가기", async () => {
    renderAt("/?f=live", fakeApi(ROWS.filter((r) => r.id !== "s4")));
    expect(await screen.findByText("지금 응시 중인 학생이 없어요")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "현황으로 가기" }));
    expect(where().get("f")).toBeNull();
    await title("현황");
  });
});

describe("DeskPage — 과제 하나(?a=): 헤더", () => {
  it("제목 · '과목 · 제출 n명 · 응시 끝 n명' · 이어서 판단하기 하나만(링크 복사·반 지도 링크는 본문의 탭으로 갔다)", async () => {
    renderAt("/?a=a1");
    await title("간호 중재 계획");
    await table();
    expect(header().getByText("성인간호학 · 제출 3명 · 응시 끝 3명")).toBeInTheDocument();
    expect(header().queryByRole("button", { name: "학생 링크 복사" })).toBeNull();
    expect(header().getAllByRole("link")).toHaveLength(1);
    const go = header().getByRole("link", { name: "이어서 판단하기" });
    expect(go).toHaveAttribute("href", "/review/s1?q=q1");
    expect(go).toHaveAttribute("title", "다음 판단 · 김가람");
  });

  it("제출은 과제를 낸 학생, 응시 끝은 그 가운데 구술을 끝낸 학생이다", async () => {
    renderAt("/?a=a2");
    await title("적정 실험 보고서");
    await table();
    expect(header().getByText("일반화학 · 제출 2명 · 응시 끝 0명")).toBeInTheDocument();
    // 판단이 남은 학생이 없으면 판단 버튼도 없다.
    expect(header().queryByRole("link", { name: /판단/ })).toBeNull();
  });

  it("이 과제에 교수 판단이 하나도 없으면 '판단 시작하기'", async () => {
    renderAt("/?a=a1", fakeApi([row("s1", "김가람"), row("s9", "서나은")]));
    await table();
    expect(header().getByRole("link", { name: "판단 시작하기" })).toHaveAttribute("href", "/review/s1?q=q1");
  });

});

describe("DeskPage — 과제 하나(?a=): 안쪽 탭", () => {
  const tabs = () => within(screen.getByRole("tablist", { name: "과제 화면" }));
  const tab = (name: string) => tabs().getByRole("tab", { name });
  const classMapList = () => screen.findByRole("list", { name: "확인하고 싶은 것별 반 전체 결과" });

  it("탭은 학생 · 반 이해도 · 낸 과제 · QR·링크 · 루브릭 · 결과 보내기. 처음에는 '학생': 학생 표만 있고 지도는 '반 이해도'에 있다", async () => {
    const api = renderAt("/?a=a1");
    await table();
    expect(tabs().getAllByRole("tab").map((x) => x.textContent)).toEqual(["학생", "반 이해도", "낸 과제", "QR·링크", "루브릭", "결과 보내기"]);
    expect(tab("학생")).toHaveAttribute("aria-selected", "true");
    const students = screen.getByRole("region", { name: /^학생/ });
    expect(students).toHaveAttribute("id", "students");
    expect(within(students).getByRole("heading", { level: 2 })).toHaveTextContent("학생 3명");
    expect(within(students).getByRole("table")).toBeInTheDocument();
    // 학생 탭은 지도를 그리지도 부르지도 않는다
    expect(screen.queryByRole("list", { name: "확인하고 싶은 것별 반 전체 결과" })).toBeNull();
    expect(api.getClassMap).not.toHaveBeenCalled();
    await userEvent.click(tab("반 이해도"));
    expect(where().get("v")).toBe("map");
    expect(await classMapList()).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("예전 주소의 ?v=class는 학생 탭으로 연다", async () => {
    renderAt("/?a=a1&v=class");
    await table();
    expect(tab("학생")).toHaveAttribute("aria-selected", "true");
  });

  it("탭을 누르면 ?v=가 남고(학생은 지운다) 그 탭의 내용만 보인다. 화살표 키로도 옮긴다", async () => {
    renderAt("/?a=a1");
    await table();
    await userEvent.click(tab("QR·링크"));
    expect(where().get("v")).toBe("share");
    expect(where().get("a")).toBe("a1");
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByRole("img", { name: "과제 응시 QR" })).toBeInTheDocument();
    await userEvent.keyboard("{ArrowLeft}");
    expect(where().get("v")).toBe("papers");
    expect(tab("낸 과제")).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{Home}");
    expect(where().get("v")).toBeNull();
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });

  it("지도에서 기준 줄을 누르면 그 기준을 켠 채 '낸 과제'로 간다", async () => {
    renderAt("/?a=a1&v=map");
    const map = within(await classMapList());
    await userEvent.click(map.getByRole("button", { name: /중재가 왜 듣는지 설명할 수 있다/ }));
    expect(where().get("v")).toBe("papers");
    expect(where().get("goal")).toBe("1");
    expect(await screen.findByRole("heading", { level: 2, name: "학생들이 낸 과제" })).toBeInTheDocument();
    const pick = within(screen.getByRole("group", { name: "기준 고르기" }));
    expect(pick.getByRole("button", { name: "기준 2" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(pick.getByRole("button", { name: "모든 기준" }));
    expect(where().get("goal")).toBeNull();
  });

  it("QR·링크: 이 과제의 QR과 주소, '학생 링크 복사'는 이 과제의 링크를 복사한다", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderAt("/?a=a1&v=share");
    await title("간호 중재 계획");
    expect(tab("QR·링크")).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText(`${window.location.origin}/a/a1`)).toBeInTheDocument();
    fireEvent.click(within(main()).getByRole("button", { name: "학생 링크 복사" }));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/a/a1`);
    expect(await within(main()).findByRole("button", { name: "학생 링크를 복사했어요" })).toBeInTheDocument();
    // 수업 화면에 크게 띄우기: 큰 QR 창이 뜨고 닫을 수 있다
    await userEvent.click(screen.getByRole("button", { name: "수업 화면에 크게 띄우기" }));
    const big = within(screen.getByRole("dialog", { name: "반 전체 QR" }));
    await userEvent.click(big.getByRole("button", { name: "닫기" }));
    expect(screen.queryByRole("dialog", { name: "반 전체 QR" })).toBeNull();
  });

  it("루브릭: 교수가 정한 기준과 수준 문장, 고치기·미리 보기 링크, 학생에게 준 안내문", async () => {
    const full = {
      ...assignment("a1", "간호 중재 계획", "성인간호학"),
      instructions: "보고서를 내고 말로 설명해 주세요.",
      review_mode: "review",
      criteria: [
        {
          index: 0,
          title: "우선순위의 근거를 설명할 수 있다",
          levels: { understood: "근거를 자료로 댄다", partial: "근거가 일부만 맞다", not_explained: "근거를 대지 못한다" },
          blueprint: { ask: "왜 그 순서인지 묻는다", fixed_question: null },
        },
      ],
    } as unknown as Assignment;
    renderAt("/?a=a1&v=rubric", fakeApi(ROWS, [full]));
    await title("간호 중재 계획");
    expect(await screen.findByRole("heading", { level: 2, name: "루브릭과 출제 틀" })).toBeInTheDocument();
    expect(screen.getByText("검수 후 응시: 교수님이 질문을 확인한 뒤 응시가 열려요.")).toBeInTheDocument();
    expect(screen.getByText("1. 우선순위의 근거를 설명할 수 있다")).toBeInTheDocument();
    expect(screen.getByText("묻는 방식: 왜 그 순서인지 묻는다")).toBeInTheDocument();
    expect(screen.getByText("이해함 · 근거를 자료로 댄다")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "루브릭과 출제 틀 고치기" })).toHaveAttribute("href", "/assignments/a1/edit");
    expect(screen.getByRole("link", { name: "예시 과제로 미리 보기" })).toHaveAttribute("href", "/assignments/a1/preview");
    expect(screen.getByText("보고서를 내고 말로 설명해 주세요.")).toBeInTheDocument();
  });

  it("질문 검수를 기다리는 학생이 있으면 '학생' 맨 위에 몇 명인지와 '검수하기'", async () => {
    renderAt("/?a=a2");
    await table();
    const banner = within(screen.getByText("질문 검수 대기 1명").closest("[role=status]") as HTMLElement);
    expect(banner.getByRole("link", { name: "검수하기" })).toHaveAttribute("href", "/assignments/a2/review");
  });

  it("판단 화면에서 '학생 목록'으로 돌아오면(#students) 학생 표로 내려간다", async () => {
    const scrollIntoView = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      renderAt("/?a=a1#students");
      await table();
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect((scrollIntoView.mock.instances[0] as unknown as HTMLElement).id).toBe("students");
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it("지도를 불러오지 못하면 반 이해도 탭에 한 문장과 다시 시도, 학생 표는 그대로 쓸 수 있다", async () => {
    const api = fakeApi();
    api.getClassMap.mockRejectedValue(new Error("down"));
    renderAt("/?a=a1&v=map", api);
    expect(await screen.findByText("반 지도를 불러오지 못했어요.")).toBeInTheDocument();
    await userEvent.click(tab("학생"));
    await table();
    expect(names()).toEqual(["김가람", "정마루", "이나래"]);
  });
});

describe("DeskPage — 과제 하나(?a=): 학생 표", () => {
  it("열은 학생 · 루브릭 기준 · 판단 · 응시 끝('제출' 열은 없다)", async () => {
    renderAt("/?a=a1");
    await table();
    const heads = columnHeads();
    expect(heads).toHaveLength(7);
    expect(heads[0]).toBe("학생");
    // 기준 열 머리에는 번호 · 기준 문장(화면에서는 접고 이름으로만 읽힌다. 문장은 바로 위 지도에 있다) · 반 전체의 분포가 있다.
    expect(heads[1]).toMatch(/^기준 1우선순위의 근거를 설명할 수 있다/);
    expect(heads[2]).toBe("기준 2중재가 왜 듣는지 설명할 수 있다부분 이해 3");
    expect(heads[3]).toMatch(/^기준 3평가 결과로 계획을 고칠 수 있다/);
    expect(heads.slice(4)).toEqual(["판단", "응시 끝", "열기"]);
    expect(heads).not.toContain("제출");
  });

  it("묶음은 판단 남음 → 판단 끝. 대면 확인 권장 학생은 따로 묶지 않고 판단 남음의 맨 위에 둔다(묶음 숫자 = 거르기 숫자)", async () => {
    renderAt("/?a=a1");
    await table();
    expect(groupHeads()).toEqual(["판단 남음 2", "판단 끝 1"]);
    expect(names()).toEqual(["김가람", "정마루", "이나래"]);
    expect(filterTab("판단 남음", 2)).toBeInTheDocument();
  });

  it("칸: 교수 판단과 AI 제안이 글자로도 구분된다. 범례는 한 번만", async () => {
    renderAt("/?a=a1");
    const t = await table();
    const mine = t.getByRole("row", { name: /이나래/ });
    expect(within(mine).getAllByText("(교수 판단)", { exact: false })).toHaveLength(3);
    const untouched = t.getByRole("row", { name: /김가람/ });
    expect(within(untouched).getAllByText("(AI 제안)", { exact: false })).toHaveLength(3);
    expect(within(untouched).queryByText("(교수 판단)", { exact: false })).toBeNull();
    // 범례는 두 가지뿐이다: 누구의 판정인지(판정 이름은 칸마다 글자로 있다).
    expect(screen.getAllByText("색 바탕 = 교수 판단")).toHaveLength(1);
    expect(screen.getAllByText("바탕 없음 = AI 제안(판단 전)")).toHaveLength(1);
    expect(screen.getByText("색 바탕 = 교수 판단").parentElement?.children).toHaveLength(2);
    expect(document.body.textContent).not.toContain("교수님 판단");
  });

  it("학생을 누르면: 판단이 남았으면 판단 안 한 첫 질문부터, 다 끝냈으면 첫 화면", async () => {
    renderAt("/?a=a1");
    const t = await table();
    expect(t.getByRole("link", { name: "김가람" })).toHaveAttribute("href", "/review/s1?q=q1");
    expect(t.getByRole("link", { name: "정마루" })).toHaveAttribute("href", "/review/s5?q=q2");
    expect(t.getByRole("link", { name: "이나래" })).toHaveAttribute("href", "/review/s2");
  });

  it("대면 확인 권장일 때만 이름 옆에 표시가 붙고, 예정으로 잡았으면 '대면 확인 예정'", async () => {
    renderAt("/?a=a1", fakeApi([row("s1", "김가람", { needs_check: true }), row("s8", "문하람", { needs_check: true, face_check_status: "scheduled" }), row("s9", "서나은")]));
    const t = await table();
    expect(t.getByRole("row", { name: /김가람/ })).toHaveTextContent("대면 확인 권장");
    expect(t.getByRole("row", { name: /문하람/ })).toHaveTextContent("대면 확인 예정");
    expect(t.getByRole("row", { name: /서나은/ })).not.toHaveTextContent("대면 확인");
  });

  it("질문 검수 대기는 질문 검수로 가는 링크, 응시 중인 학생은 링크가 아니고 '응시 중 n/m'", async () => {
    renderAt("/?a=a2");
    const t = await table();
    expect(groupHeads()).toEqual(["질문 검수 대기 1", "응시 중 1"]);
    expect(t.getByRole("link", { name: "박다온" })).toHaveAttribute("href", "/assignments/a2/review");
    expect(t.queryByRole("link", { name: "최라온" })).toBeNull();
    expect(t.getByRole("row", { name: /최라온/ })).toHaveTextContent("응시 중 1/3");
  });

  it("과제 없이 해 본 응시와 다른 과제의 학생은 나오지 않는다", async () => {
    renderAt("/?a=a1");
    await table();
    expect(screen.queryByText("한바다")).toBeNull();
    expect(screen.queryByText("박다온")).toBeNull();
  });

  it("좁은 화면(900px 이하): 작은 표는 목록 위에 기준 문장을 되풀이하지 않고, 학생 카드의 칸에는 '기준 1' 같은 짧은 이름을 단다", async () => {
    const original = window.matchMedia;
    window.matchMedia = vi.fn((query: string) => ({
      matches: query.includes("max-width: 900px"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })) as unknown as typeof window.matchMedia;
    try {
      renderAt("/?a=a1");
      await table();
      expect(screen.queryByText("기준 3개")).toBeNull();
      const cells = Array.from(main().querySelectorAll("tbody tr:not(:has(th[scope=colgroup])) td[data-label]")).slice(0, 3);
      expect(cells.map((td) => td.getAttribute("data-label"))).toEqual(["기준 1", "기준 2", "기준 3"]);
    } finally {
      window.matchMedia = original;
    }
  });

  it("넓은 화면에서도 목록 위 기준 묶음은 그리지 않는다", async () => {
    renderAt("/?a=a1");
    await table();
    expect(screen.queryByText("기준 3개")).toBeNull();
  });
});

describe("DeskPage — 과제 하나(?a=): 거르기·검색·정렬이 URL에 남는다", () => {
  it("거르기 칸을 누르면 ?f=가 남고 그 학생만 보인다(칸의 숫자는 그대로)", async () => {
    renderAt("/?a=a1");
    await table();
    await userEvent.click(filterTab("대면 확인 권장", 1));
    expect(where().get("f")).toBe("check");
    expect(names()).toEqual(["김가람"]);
    expect(filterTab("전체", 3)).toBeInTheDocument();
    await userEvent.click(filterTab("전체", 3));
    expect(where().get("f")).toBeNull();
    expect(names()).toEqual(["김가람", "정마루", "이나래"]);
  });

  it("응시 중만 거르면 진행 표가 되고 범례가 사라진다", async () => {
    renderAt("/?a=a2&f=live");
    await table();
    expect(columnHeads()).toEqual(["학생", "진행", "시작한 때"]);
    expect(names()).toEqual(["최라온"]);
    expect(screen.queryByText(/색 바탕/)).toBeNull();
  });

  it("이름 검색은 ?q=로 남고 그 학생만 보인다", async () => {
    renderAt("/?a=a1");
    await table();
    await userEvent.type(screen.getByRole("searchbox", { name: "이름 검색" }), "마루");
    expect(where().get("q")).toBe("마루");
    expect(names()).toEqual(["정마루"]);
  });

  it("정렬을 바꾸면 ?sort=가 남고 묶음 안 순서가 바뀐다. 이름은 '최근 응시 순'", async () => {
    renderAt("/?a=a1");
    await table();
    const sort = screen.getByRole("combobox", { name: "정렬" });
    expect(within(sort).getAllByRole("option").map((o) => o.textContent)).toEqual(["할 일 순", "최근 응시 순", "이름 순"]);
    await userEvent.selectOptions(sort, "name");
    expect(where().get("sort")).toBe("name");
    expect(names()).toEqual(["김가람", "정마루", "이나래"]);
    await userEvent.selectOptions(sort, "recent");
    expect(names()).toEqual(["김가람", "정마루", "이나래"]);
  });

  it("URL에 적힌 거르기·검색·정렬로 들어오면 그 화면 그대로 보인다", async () => {
    renderAt("/?a=a1&f=todo&q=%EB%A7%88%EB%A3%A8&sort=name");
    await table();
    expect(filterTab("판단 남음", 2)).toBeChecked();
    expect(screen.getByRole("searchbox", { name: "이름 검색" })).toHaveValue("마루");
    expect(screen.getByRole("combobox", { name: "정렬" })).toHaveValue("name");
    expect(names()).toEqual(["정마루"]);
  });

  it("단축키 / 는 검색 칸으로 간다", async () => {
    renderAt("/?a=a1");
    await table();
    await userEvent.keyboard("/");
    expect(screen.getByRole("searchbox", { name: "이름 검색" })).toHaveFocus();
  });
});

describe("DeskPage — 빈 화면과 오류", () => {
  it("과제에 낸 학생이 없으면 한 문장 + 'QR·링크 열기' 하나(지도·도구 줄은 없고 지도를 부르지도 않는다)", async () => {
    const api = renderAt("/?a=a3");
    expect(await screen.findByText("아직 낸 학생이 없어요")).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByRole("list", { name: "확인하고 싶은 것별 반 전체 결과" })).toBeNull();
    expect(api.getClassMap).not.toHaveBeenCalled();
    expect(header().getByText("경영학원론 · 제출 0명 · 응시 끝 0명")).toBeInTheDocument();
    await userEvent.click(within(main()).getByRole("button", { name: "QR·링크 열기" }));
    expect(where().get("v")).toBe("share");
    expect(within(main()).getByRole("button", { name: "학생 링크 복사" })).toBeInTheDocument();
  });

  it("거른 결과가 없으면 무엇이 없는지 말하고, '전체 학생 보기'로 거르기가 풀린다", async () => {
    renderAt("/?a=a2&f=todo");
    expect(await screen.findByText("판단이 남은 학생이 없어요")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "전체 학생 보기" }));
    expect(where().get("f")).toBeNull();
    expect(where().get("a")).toBe("a2");
    expect(names()).toEqual(["박다온", "최라온"]);
  });

  it("검색 결과가 없으면 찾은 말을 되짚어 주고, '전체 학생 보기'로 검색이 풀린다", async () => {
    renderAt("/?a=a1&q=%EC%97%86%EB%8A%94");
    expect(await screen.findByText('"없는"와 맞는 학생이 없어요')).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "전체 학생 보기" }));
    expect(where().get("q")).toBeNull();
    expect(names()).toEqual(["김가람", "정마루", "이나래"]);
  });

  it("질문 검수 대기가 비었으면 언제 생기는지 알려 준다", async () => {
    renderAt("/?f=review", fakeApi(ROWS.filter((r) => r.id !== "s3")));
    expect(await screen.findByText("검수를 기다리는 질문이 없어요")).toBeInTheDocument();
    expect(screen.getByText("과제를 만들 때 검수 후 응시를 고르면, 학생에게 나갈 질문을 여기서 먼저 볼 수 있어요.")).toBeInTheDocument();
  });

  it("불러오는 동안에는 자리만 잡아 둔다", () => {
    const api = fakeApi();
    api.listSessions.mockReturnValue(new Promise(() => undefined));
    renderAt("/", api);
    expect(main().querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByRole("region", { name: "지금 할 일" })).toBeNull();
  });

  it("목록을 불러오지 못하면 오류 상자와 다시 시도", async () => {
    const api = fakeApi();
    api.listSessions.mockRejectedValue(new Error("down"));
    renderAt("/", api);
    expect(await screen.findByRole("button", { name: "다시 시도" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "지금 할 일" })).toBeNull();
  });
});
