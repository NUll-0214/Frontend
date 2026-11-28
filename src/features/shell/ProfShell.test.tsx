import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import type { Assignment, SessionListItem } from "@/domain/types";
import type { ExplainApi } from "@/services/api/ExplainApi";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import { Crumbs, TopBar } from "@/shared/ui";
import { ProfShell } from "./ProfShell";

const assignment = (id: string, title: string, course: string, created_at = "2026-11-20T03:00:00Z"): Assignment =>
  ({ id, title, course, created_at, join_path: `/a/${id}`, stats: { students: 0, completed: 0, reviewed: 0, needs_check: 0, awaiting_review: 0 } }) as Assignment;

const row = (id: string, assignment_id: string | null, over: Partial<SessionListItem> = {}): SessionListItem =>
  ({
    id,
    assignment_id,
    student_name: `학생 ${id}`,
    status: "completed",
    created_at: "2026-11-26T05:00:00Z",
    completed_at: "2026-11-26T05:08:00Z",
    progress: { done: 3, total: 3 },
    needs_check: false,
    face_check_status: null,
    questions: [{ id: "q1", order: 1, ai_verdict: "partial", professor_verdict: null }],
    reviewed_count: 0,
    ...over,
  }) as SessionListItem;

const ASSIGNMENTS = [
  assignment("a1", "간호 중재 계획", "성인간호학"),
  assignment("a2", "적정 실험 보고서", "일반화학"),
  assignment("a4", "지난 학기 과제", "성인간호학", "2026-04-01T03:00:00Z"),
];
const ROWS = [row("s1", "a1"), row("s2", "a2"), row("s3", null), row("s4", "a4")];
/** 교수가 질문을 모두 판단한 응시. */
const judged = (id: string, assignment_id: string) =>
  row(id, assignment_id, { questions: [{ id: "q1", order: 1, ai_verdict: "partial", professor_verdict: "understood" }], reviewed_count: 1 } as Partial<SessionListItem>);

function fakeApi(rows: SessionListItem[] = ROWS) {
  return {
    listSessions: vi.fn(async () => rows),
    listAssignments: vi.fn(async () => ASSIGNMENTS),
    getProfile: vi.fn(async () => ({ school: "한빛대학교", department: "간호학과", professor_name: "김지원 교수", semester: "2026학년도 2학기" })),
    putProfile: vi.fn(async (p: unknown) => p),
    seedDemo: vi.fn(async () => undefined),
  };
}

function Where() {
  const loc = useLocation();
  return <output data-testid="where">{loc.pathname + loc.search}</output>;
}
const where = () => screen.getByTestId("where").textContent;

/** 리포트·과제 화면을 흉내 낸 화면: 자기 윗줄(TopBar)과 본문을 그린다. */
function Page({ name }: { name: string }) {
  return (
    <div>
      <TopBar crumb={<Crumbs items={[{ label: name }]} />} right={<button type="button">{name} 버튼</button>} />
      <p>{name} 본문</p>
      <Where />
    </div>
  );
}

let client: QueryClient | null = null;
afterEach(() => client?.clear());

/** 넓은 화면(1100px 이상) 흉내: "테스트"가 헤더에 있다(좁은 화면에서는 서랍 안에 있다). */
function setWide() {
  window.matchMedia = vi.fn((query: string) => ({
    matches: query.includes("min-width: 1100px"),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}
const originalMatchMedia = window.matchMedia;
// 사이드바는 한 번에 한 과목만 편다(펼친 과목은 이 기기에 남는다). 과제 줄이 보이게 "성인간호학"을 펴 둔 기기로 시작한다.
beforeEach(() => window.localStorage.setItem("seolmyeong.sidebar.open", "성인간호학"));
afterEach(() => {
  window.matchMedia = originalMatchMedia;
  window.localStorage.clear();
});
/** 다른 과목의 과제 줄을 보려면 그 과목을 편다(펴 있던 과목은 접힌다). */
const unfold = (course: string) => userEvent.click(side().getByRole("button", { name: `${course} 과제 펴기` }));

function renderAt(url: string, api = fakeApi()) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const services = { api: api as unknown as ExplainApi } as Services;
  const view = render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={services}>
        <MemoryRouter initialEntries={[url]}>
          <Routes>
            <Route element={<ProfShell />}>
              <Route path="/" element={<Page name="첫 화면" />} />
              <Route path="/assignments/new" element={<Page name="새 과제" />} />
              <Route path="/assignments/:assignmentId" element={<Page name="과제" />} />
              <Route path="/assignments/:assignmentId/review" element={<Page name="질문 검수" />} />
              <Route path="/review/:sessionId" element={<Page name="리포트" />} />
              <Route path="/sessions" element={<Page name="모든 응시" />} />
              <Route path="/courses/:name" element={<Page name="수업" />} />
            </Route>
            <Route path="/a/:assignmentId" element={<Page name="학생 입장" />} />
          </Routes>
        </MemoryRouter>
      </ServicesProvider>
    </QueryClientProvider>,
  );
  return Object.assign(api, { unmount: view.unmount });
}

const side = () => within(screen.getByRole("complementary", { name: "메뉴" }));
const loaded = () => side().findByRole("button", { name: /간호 중재 계획/ });

describe("ProfShell — 교수 화면이 모두 같은 틀을 쓴다", () => {
  it("틀 안의 화면은 사이드바와 헤더를 함께 갖고, 화면의 윗줄(빵부스러기·버튼)은 헤더에 들어간다", async () => {
    setWide();
    renderAt("/review/s1");
    await loaded();
    const header = within(screen.getByRole("banner"));
    expect(screen.getAllByRole("banner")).toHaveLength(1);
    expect(header.getByText("리포트")).toBeInTheDocument();
    expect(header.queryByText("대시보드")).toBeNull();
    expect(header.getByRole("button", { name: "리포트 버튼" })).toBeInTheDocument();
    expect(header.getByRole("button", { name: "테스트" })).toBeInTheDocument();
    expect(screen.getByText("리포트 본문")).toBeInTheDocument();
    expect(side().getByText("김지원 교수")).toBeInTheDocument();
    expect(side().getByText("간호학과 · 한빛대학교")).toBeInTheDocument();
  });

  it("학생 화면은 틀 밖이라 사이드바가 없고 자기 윗줄을 그린다", () => {
    renderAt("/a/a1");
    expect(screen.queryByRole("complementary", { name: "메뉴" })).toBeNull();
    expect(within(screen.getByRole("banner")).getByText("설명해봐")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "테스트" })).toBeNull();
  });

  it("지금 화면이 속한 과제가 사이드바에 표시된다: 과제 화면은 주소로, 리포트는 그 응시의 과제로", async () => {
    renderAt("/assignments/a2");
    await loaded();
    expect(side().getByRole("button", { name: /적정 실험 보고서/ })).toHaveAttribute("aria-current", "page");
    expect(side().getByRole("button", { name: "현황" })).not.toHaveAttribute("aria-current");
  });

  it("리포트에서는 그 응시가 속한 과제가 표시된다", async () => {
    renderAt("/review/s1");
    expect(await side().findByRole("button", { name: /간호 중재 계획/, current: "page" })).toBeInTheDocument();
  });

  it("첫 화면에서 과제를 고르지 않았으면 '현황'이 표시된다. 현황에서 연 학생 목록(?f=)도 현황의 자리다", async () => {
    const { unmount } = renderAt("/");
    await loaded();
    expect(side().getByRole("button", { name: "현황" })).toHaveAttribute("aria-current", "page");
    unmount();
    renderAt("/?f=todo");
    await loaded();
    expect(side().getByRole("button", { name: "현황" })).toHaveAttribute("aria-current", "page");
  });

  it("사이드바는 과목 중심이다: '학생' 묶음의 보기는 없고, '현황'을 누르면 어느 화면에서든 첫 화면으로 간다", async () => {
    renderAt("/review/s1");
    await loaded();
    for (const name of [/^판단 남음/, /^대면 확인 권장/, /^응시 중/, /^질문 검수 대기/]) expect(side().queryByRole("button", { name })).toBeNull();
    await userEvent.click(side().getByRole("button", { name: "현황" }));
    expect(where()).toBe("/");
  });

  it("과제에 속하지 않는 화면(모든 응시)에서는 아무 항목도 표시되지 않는다", async () => {
    renderAt("/sessions");
    await loaded();
    expect(side().queryByRole("button", { current: "page" })).toBeNull();
  });

  it("사이드바에서 과제를 누르면 어느 화면에 있든 첫 화면의 그 과제(/?a=id)로 간다", async () => {
    renderAt("/review/s1");
    await userEvent.click(await loaded());
    expect(where()).toBe("/?a=a1");
  });

  it("첫 화면에서 과제를 바꾸면 정렬·학기는 들고 가고 거르기·검색은 지운다", async () => {
    renderAt("/?a=a1&f=todo&q=%EA%B9%80&sort=name&term=all");
    await loaded();
    await unfold("일반화학");
    await userEvent.click(side().getByRole("button", { name: /적정 실험 보고서/ }));
    expect(where()).toBe("/?sort=name&a=a2&term=all");
  });

  it("'과목 추가'에 이름을 적고 Enter를 누르면 그 과목을 채운 과제 만들기 화면으로 간다", async () => {
    renderAt("/sessions");
    await loaded();
    await userEvent.click(side().getByRole("button", { name: "과목 추가" }));
    await userEvent.type(side().getByRole("textbox", { name: "새 과목 이름" }), "미시경제학{Enter}");
    expect(where()).toBe(`/assignments/new?course=${encodeURIComponent("미시경제학")}`);
  });

  it("과목 줄의 '+'는 그 과목을 채운 과제 만들기 화면으로 간다", async () => {
    renderAt("/");
    await loaded();
    await userEvent.click(side().getByRole("button", { name: "'일반화학'에 과제 만들기" }));
    expect(where()).toBe(`/assignments/new?course=${encodeURIComponent("일반화학")}`);
  });
});

describe("ProfShell — 사이드바 숫자", () => {
  it("과제 옆: 판단 남은 학생 수, 낸 학생을 모두 판단했으면 체크('판단 끝'), 낸 학생이 없으면 빈칸", async () => {
    const rows = [row("s1", "a1"), row("s5", "a1"), judged("s2", "a2")];
    renderAt("/", fakeApi(rows));
    expect(await side().findByRole("button", { name: "간호 중재 계획, 판단 남은 학생 2명" })).toBeInTheDocument();
    await unfold("일반화학");
    expect(side().getByRole("button", { name: "적정 실험 보고서, 판단 끝" })).toBeInTheDocument();
  });

  it("응시 중인 학생만 있는 과제는 아직 낸 학생이 없으므로 빈칸이다", async () => {
    renderAt("/", fakeApi([row("s1", "a1", { status: "in_progress", completed_at: null } as Partial<SessionListItem>)]));
    await loaded();
    expect(side().getByRole("button", { name: "간호 중재 계획" })).toBeInTheDocument();
    await unfold("일반화학");
    expect(side().getByRole("button", { name: "적정 실험 보고서" })).toBeInTheDocument();
  });

  it("질문 검수 대기가 있는 과제는 '검수 n'이 먼저 보인다", async () => {
    renderAt("/", fakeApi([row("s1", "a1", { status: "awaiting_review" } as Partial<SessionListItem>), row("s5", "a1")]));
    expect(await side().findByRole("button", { name: "간호 중재 계획, 질문 검수 대기 학생 1명" })).toBeInTheDocument();
  });

  it("학기 상자의 '판단 끝'은 끝난 응시 가운데 판단을 마친 학생 수다(과제 없이 해 본 응시는 세지 않는다)", async () => {
    renderAt("/", fakeApi([row("s1", "a1"), judged("s2", "a2"), row("s3", null)]));
    await loaded();
    expect(await side().findByText("1/2명")).toBeInTheDocument();
    expect(side().getByText("판단 끝")).toBeInTheDocument();
  });
});

describe("ProfShell — 뒤로 가기", () => {
  // 좁은 화면의 윗줄에는 로고 링크도 있다: 그것을 뺀 첫 링크가 뒤로 가기다.
  const backLinks = () =>
    within(screen.getByRole("banner"))
      .getAllByRole("link")
      .filter((a) => !a.textContent?.includes("설명해봐"));
  const back = () => backLinks()[0] as HTMLElement;

  it("현황과 과제 화면에는 없다", async () => {
    const view = renderAt("/");
    await loaded();
    expect(backLinks()).toHaveLength(0);
    view.unmount();
    renderAt("/?a=a1");
    await loaded();
    expect(backLinks()).toHaveLength(0);
  });

  it("현황에서 연 학생 목록(?f=)은 현황으로 돌아간다(정렬·학기는 들고, 거르기는 지운다)", async () => {
    renderAt("/?f=check&sort=name&term=all");
    await loaded();
    expect(back()).toHaveTextContent("현황");
    expect(back()).toHaveAttribute("href", "/?sort=name&term=all");
  });

  it("리포트는 그 과제의 학생 목록(#students)으로, 그 밖의 과제 하위 화면은 과제 화면으로, 과제에 속하지 않으면 현황으로", async () => {
    let view = renderAt("/review/s1");
    await side().findByRole("button", { name: /간호 중재 계획/, current: "page" });
    expect(back()).toHaveTextContent("학생 목록");
    expect(back()).toHaveAttribute("href", "/?a=a1#students");
    view.unmount();
    // 질문 검수처럼 과제 아래의 다른 화면: 과제 화면의 처음(반 이해도 지도)으로 돌아간다
    view = renderAt("/assignments/a1/review");
    await side().findByRole("button", { name: /간호 중재 계획/, current: "page" });
    expect(back()).toHaveTextContent("과제");
    expect(back()).toHaveAttribute("href", "/?a=a1");
    expect(back()).toHaveAttribute("title", "과제로 돌아가기");
    view.unmount();
    renderAt("/sessions");
    await loaded();
    expect(back()).toHaveTextContent("현황");
    expect(back()).toHaveAttribute("href", "/");
  });

  it("보기에서 연 화면(?from=check)은 그 보기로 돌아간다", async () => {
    const { unmount } = renderAt("/review/s1?q=q1&from=check");
    await side().findByRole("button", { name: /간호 중재 계획/, current: "page" });
    expect(back()).toHaveTextContent("대면 확인 권장");
    expect(back()).toHaveAttribute("href", "/?f=check");
    unmount();
    renderAt("/assignments/a1/review?from=review");
    await loaded();
    expect(back()).toHaveTextContent("질문 검수 대기");
    expect(back()).toHaveAttribute("href", "/?f=review");
  });

  it("모르는 from 값은 따르지 않는다", async () => {
    renderAt("/review/s1?from=elsewhere");
    await side().findByRole("button", { name: /간호 중재 계획/, current: "page" });
    expect(back()).toHaveAttribute("href", "/?a=a1#students");
  });
});

describe("ProfShell — 심사 화면에서는 사이드바를 접어 둔다", () => {
  const railButton = () => screen.queryByRole("button", { name: "메뉴 펼치기" });

  it("리포트(/review/:id)에서는 심볼만 남은 레일이고, 누르면 사이드바가 펼쳐진다", async () => {
    setWide();
    renderAt("/review/s1");
    await loaded();
    const aside = screen.getByRole("complementary", { name: "메뉴" });
    expect(railButton()).toHaveAttribute("aria-expanded", "false");
    expect(aside).not.toHaveAttribute("data-open");
    await userEvent.click(railButton()!);
    expect(railButton()).toHaveAttribute("aria-expanded", "true");
    expect(aside).toHaveAttribute("data-open");
  });

  it("다른 교수 화면(현황·과제·모든 응시)에서는 접지 않는다", async () => {
    setWide();
    for (const url of ["/", "/?a=a1", "/assignments/a1/review", "/sessions"]) {
      const view = renderAt(url);
      await loaded();
      expect(railButton()).toBeNull();
      view.unmount();
    }
  });

  it("좁은 화면에서는 사이드바가 서랍 안에 있으므로 레일이 없다", async () => {
    renderAt("/review/s1");
    await loaded();
    expect(railButton()).toBeNull();
    expect(screen.getByRole("button", { name: "메뉴" })).toBeInTheDocument();
  });
});

describe("ProfShell — 학기", () => {
  const termButton = () => side().getByRole("button", { name: /^학기/ });

  it("처음에는 가장 최근 학기의 과제만 사이드바에 보인다", async () => {
    renderAt("/");
    await loaded();
    expect(termButton()).toHaveTextContent("2026학년도 2학기");
    expect(side().queryByRole("button", { name: /지난 학기 과제/ })).toBeNull();
  });

  it("학기를 고르면 ?term=이 남고, '전체 학기'는 ?term=all", async () => {
    renderAt("/");
    await loaded();
    await userEvent.click(termButton());
    await userEvent.click(side().getByRole("option", { name: "2026학년도 1학기" }));
    expect(decodeURIComponent(where() ?? "")).toBe("/?term=2026학년도+1학기");
    expect(side().getByRole("button", { name: /지난 학기 과제/ })).toBeInTheDocument();
    expect(side().queryByRole("button", { name: /간호 중재 계획/ })).toBeNull();

    await userEvent.click(termButton());
    await userEvent.click(side().getByRole("option", { name: "전체 학기" }));
    expect(where()).toBe("/?term=all");
    expect(side().getByRole("button", { name: /간호 중재 계획/ })).toBeInTheDocument();
    expect(side().getByRole("button", { name: /지난 학기 과제/ })).toBeInTheDocument();
  });

  it("보던 과제가 고른 학기에 없으면 그 학기의 전체로, 있으면 과제는 그대로", async () => {
    renderAt("/?a=a1&f=todo");
    await loaded();
    await userEvent.click(termButton());
    await userEvent.click(side().getByRole("option", { name: "전체 학기" }));
    expect(where()).toBe("/?a=a1&term=all");
    await userEvent.click(termButton());
    await userEvent.click(side().getByRole("option", { name: "2026학년도 1학기" }));
    expect(decodeURIComponent(where() ?? "")).toBe("/?term=2026학년도+1학기");
  });

  it("다른 학기의 과제에 속한 화면을 열면 학기 선택이 그 과제의 학기를 따른다", async () => {
    renderAt("/review/s4");
    expect(await side().findByRole("button", { name: /지난 학기 과제/, current: "page" })).toBeInTheDocument();
    expect(termButton()).toHaveTextContent("2026학년도 1학기");
  });

  it("다른 화면에서 학기를 고르면 첫 화면의 그 학기로 간다", async () => {
    renderAt("/sessions");
    await loaded();
    await userEvent.click(termButton());
    await userEvent.click(side().getByRole("option", { name: "2026학년도 1학기" }));
    expect(decodeURIComponent(where() ?? "")).toBe("/?term=2026학년도+1학기");
  });
});

describe("ProfShell — 테스트 패널과 교수 정보", () => {
  it("'테스트' 패널: 예시 데이터 채우기, 학생 입장으로 응시해 보기, 과제 없이 해 본 응시", async () => {
    setWide();
    const api = renderAt("/sessions");
    await loaded();
    await userEvent.click(screen.getByRole("button", { name: "테스트" }));
    const panel = within(screen.getByRole("dialog", { name: "테스트" }));
    const start = panel.getByRole("link", { name: /학생 입장으로 응시해 보기/ });
    expect(start).toHaveAttribute("href", "/new");
    expect(start).toHaveAttribute("target", "_blank");
    expect(panel.getByRole("link", { name: /해 본 응시 보기/ })).toHaveTextContent("1");
    await userEvent.click(panel.getByRole("button", { name: "예시 데이터 채우기" }));
    expect(api.seedDemo).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toContain("시연");
  });

  it("예시 데이터를 채우지 못하면 패널 안에서 알린다", async () => {
    const api = fakeApi();
    api.seedDemo.mockRejectedValue(new Error("down"));
    setWide();
    renderAt("/", api);
    await loaded();
    await userEvent.click(screen.getByRole("button", { name: "테스트" }));
    await userEvent.click(screen.getByRole("button", { name: "예시 데이터 채우기" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("예시 데이터를 채우지 못했어요");
  });

  it("설정 단추를 누르면 설정 창이 열리고, 저장하면 닫히며 사이드바에 반영된다", async () => {
    const api = renderAt("/");
    await loaded();
    await userEvent.click(await side().findByRole("button", { name: "설정" }));
    const dialog = within(await screen.findByRole("dialog", { name: "설정" }));
    const name = dialog.getByRole("textbox", { name: "이름" });
    expect(name).toHaveValue("김지원 교수");
    await userEvent.clear(name);
    await userEvent.type(name, "박하늘 교수");
    await userEvent.click(dialog.getByRole("button", { name: "저장" }));
    expect(api.putProfile).toHaveBeenCalledWith(expect.objectContaining({ professor_name: "박하늘 교수", school: "한빛대학교" }));
    expect(await side().findByText("박하늘 교수")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "설정" })).toBeNull();
  });

  it("설정 창은 Esc로 닫힌다(저장하지 않는다)", async () => {
    const api = renderAt("/");
    await loaded();
    await side().findByText("김지원 교수");
    await userEvent.click(side().getByRole("button", { name: "설정" }));
    expect(screen.getByRole("dialog", { name: "설정" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "설정" })).toBeNull();
    expect(api.putProfile).not.toHaveBeenCalled();
  });
});

// ── 멘토링 반영: 수업 화면 ──
describe("ProfShell — 수업 이름을 누르면 수업 화면으로", () => {
  afterEach(() => window.localStorage.clear());

  it("이름은 수업 화면(/courses/이름)으로 가고, 접고 펴기는 옆 화살표만 맡는다", async () => {
    setWide();
    renderAt("/");
    await loaded();
    const name = side().getByRole("button", { name: "성인간호학" });
    const fold = side().getByRole("button", { name: "성인간호학 과제 접기" });
    expect(fold).toHaveAttribute("aria-expanded", "true");

    await userEvent.click(fold);
    expect(fold).toHaveAttribute("aria-expanded", "false");
    expect(fold).toHaveAccessibleName("성인간호학 과제 펴기");
    expect(side().queryByRole("button", { name: /간호 중재 계획/ })).toBeNull();
    await userEvent.click(fold);
    expect(await loaded()).toBeInTheDocument();

    await userEvent.click(name);
    expect(where()).toBe(`/courses/${encodeURIComponent("성인간호학")}`);
    // 화살표만 접고 편다: 이름을 눌러도 접히지 않는다
    expect(side().getByRole("button", { name: "성인간호학 과제 접기" })).toHaveAttribute("aria-expanded", "true");
  });

  it("수업 화면에서는 그 수업 이름이 지금 자리로 표시된다", async () => {
    setWide();
    renderAt(`/courses/${encodeURIComponent("일반화학")}`);
    expect(await screen.findByText("수업 본문")).toBeInTheDocument();
    const name = await side().findByRole("button", { name: "일반화학" });
    expect(name).toHaveAttribute("aria-current", "page");
    expect(side().getByRole("button", { name: /^성인간호학(,|$)/ })).not.toHaveAttribute("aria-current");
    // 수업 화면을 열면 그 과목이 펴지고(다른 과목은 접힌다), 흰 판이 덮을 묶음에 그 과목의 과제 줄이 함께 들어 있다
    expect(side().getByRole("button", { name: "일반화학 과제 접기" })).toHaveAttribute("aria-expanded", "true");
    expect(side().getByRole("button", { name: "성인간호학 과제 펴기" })).toHaveAttribute("aria-expanded", "false");
    expect(name.closest("[data-plate]")).toContainElement(side().getByRole("button", { name: /적정 실험 보고서/ }));
  });
});
