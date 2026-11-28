import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { AppShell, ShellHead, type AppShellProps, type AppShellSidebar, type AppShellTest } from "./AppShell";
import { TopBar } from "./index";

/** 맨 위의 "현황". current: 지금 현황(과 거기서 연 학생 목록)을 보고 있는가. */
const home = (current = true): AppShellSidebar["home"] => ({ current, onClick: vi.fn() });

function sidebar(over: Partial<AppShellSidebar> = {}): AppShellSidebar {
  return {
    professor: { name: "김하늘 교수", dept: "간호학과", school: "한빛대학교" },
    term: { current: "2026학년도 2학기", options: ["2026학년도 2학기", "2026학년도 1학기"], onTerm: vi.fn() },
    courses: [
      {
        course: "성인간호학",
        items: [
          { id: "a1", title: "심부전 환자 간호 계획", badge: { kind: "검수", n: 3 } },
          { id: "a2", title: "투약 오류 사례 분석", badge: null },
        ],
      },
      {
        course: "일반화학",
        items: [
          { id: "a3", title: "적정 실험 보고서", badge: { kind: "판단", n: 5 } },
          { id: "a4", title: "완충 용액 보고서", badge: { kind: "끝" } },
        ],
      },
    ],
    current: null,
    home: home(),
    progress: { done: 3, total: 10 },
    onNewAssignment: vi.fn(),
    onNewCourse: vi.fn(),
    onPick: vi.fn(),
    onProfile: vi.fn(),
    ...over,
  };
}

function testMenu(over: Partial<AppShellTest> = {}): AppShellTest {
  return { onSeed: vi.fn(), startHref: "/new", ...over };
}

function renderShell(sb: AppShellSidebar = sidebar(), over: Partial<Omit<AppShellProps, "sidebar" | "children">> = {}, page: ReactNode = null) {
  const props = { test: testMenu(), ...over };
  return render(
    <MemoryRouter>
      <AppShell sidebar={sb} {...props}>
        {page}
        <p>본문</p>
      </AppShell>
    </MemoryRouter>,
  );
}

/** 화면 폭 흉내: wide면 (min-width: 1100px)가 맞는다(헤더 한 줄, 메뉴 버튼 없음). */
function setWide(wide: boolean) {
  window.matchMedia = vi.fn((query: string) => ({
    matches: wide && query.includes("min-width: 1100px"),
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
afterEach(() => {
  window.matchMedia = originalMatchMedia;
  // 접어 둔 과목은 이 기기에 남는다: 다음 시험으로 새지 않게 지운다
  window.localStorage.clear();
});

const OPEN_KEY = "seolmyeong.sidebar.open";

const side = () => screen.getByRole("complementary", { name: "메뉴" });
const termButton = () => within(side()).getByRole("button", { name: /^학기/ });

describe("AppShell 사이드바", () => {
  it("지금 보는 과제에만 aria-current=page가 붙는다", () => {
    renderShell(sidebar({ current: "a3", home: home(false) }));
    const nav = within(side());
    expect(nav.getByRole("button", { name: /적정 실험 보고서/ })).toHaveAttribute("aria-current", "page");
    expect(nav.getByRole("button", { name: "현황" })).not.toHaveAttribute("aria-current");
    // 지금 과제의 과목만 펴져 있다: 같은 과목의 다른 과제는 지금 항목이 아니고, 다른 과목의 과제는 접혀 있다
    expect(nav.getByRole("button", { name: /완충 용액 보고서/ })).not.toHaveAttribute("aria-current");
    expect(nav.queryByRole("button", { name: /심부전 환자 간호 계획/ })).toBeNull();
  });

  it("현황을 보고 있으면(home.current) '현황'이 지금 항목이다", () => {
    renderShell();
    expect(within(side()).getByRole("button", { name: "현황" })).toHaveAttribute("aria-current", "page");
  });

  it("과제에도 현황에도 속하지 않는 화면에서는 아무 항목도 지금 항목이 아니다", () => {
    renderShell(sidebar({ home: home(false), current: null }));
    expect(within(side()).queryByRole("button", { current: "page" })).toBeNull();
  });

  it("과목 중심이다: '현황'이 묶음 이름 없이 맨 위에 혼자 있고, 그 아래는 '과목' 묶음뿐이다('학생' 묶음과 그 보기들은 없다)", () => {
    renderShell();
    const nav = within(within(side()).getByRole("navigation", { name: "메뉴" }));
    expect(nav.getAllByRole("button")[0]).toHaveAccessibleName("현황");
    expect(nav.getByText("과목")).toBeInTheDocument();
    expect(nav.queryByText("학생")).toBeNull();
    for (const name of [/^판단 남음/, /^대면 확인 권장/, /^응시 중/, /^질문 검수 대기/]) expect(nav.queryByRole("button", { name })).toBeNull();
  });

  it("과제 옆 숫자는 판단 남은 학생 수(검수 대기면 '검수 3'), 읽을 때와 마우스를 올렸을 때는 문장이다", async () => {
    renderShell();
    const nav = within(side());
    await userEvent.click(nav.getByRole("button", { name: /^성인간호학/ }));
    expect(nav.getByText("검수 3")).toBeInTheDocument();
    expect(nav.getByRole("button", { name: "심부전 환자 간호 계획, 질문 검수 대기 학생 3명" })).toBeInTheDocument();
    await userEvent.click(nav.getByRole("button", { name: /^일반화학/ }));
    expect(nav.getByRole("button", { name: "적정 실험 보고서, 판단 남은 학생 5명" })).toBeInTheDocument();
    expect(nav.getByTitle("판단 남은 학생 5명")).toHaveTextContent("5");
  });

  it("낸 학생을 모두 판단한 과제는 숫자 대신 체크('판단 끝'), 낸 학생이 없으면(badge null) 빈칸이다", async () => {
    renderShell();
    const nav = within(side());
    await userEvent.click(nav.getByRole("button", { name: /^일반화학/ }));
    const done = nav.getByRole("button", { name: "완충 용액 보고서, 판단 끝" });
    expect(within(done).getByTitle("판단 끝").querySelector("svg")).not.toBeNull();
    await userEvent.click(nav.getByRole("button", { name: /^성인간호학/ }));
    const empty = nav.getByRole("button", { name: "투약 오류 사례 분석" });
    expect(empty.querySelectorAll("svg")).toHaveLength(1);
  });

  it("학기 상자: 판단을 끝낸 학생 수를 '판단 끝 3/10명'으로 보이고, 끝난 응시가 없으면 그리지 않는다", () => {
    const { unmount } = renderShell();
    expect(within(side()).getByText("판단 끝").parentElement).toHaveTextContent("판단 끝3/10명");
    unmount();
    renderShell(sidebar({ progress: { done: 0, total: 0 } }));
    expect(within(side()).queryByText("판단 끝")).toBeNull();
  });

  it("긴 과제 제목은 title로 전체를 보여 준다", () => {
    const long = "아주 긴 과제 제목이 사이드바 폭을 넘어서 한 줄 말줄임이 되어야 하는 경우";
    renderShell(sidebar({ courses: [{ course: "경영학원론", items: [{ id: "x", title: long, badge: null }] }] }));
    expect(within(side()).getByTitle(long)).toBeInTheDocument();
  });

  it("과제를 누르면 onPick에 과제 id를 넘기고, '현황'을 누르면 home.onClick을 부른다", async () => {
    const sb = sidebar({ current: "a1", home: home(false) });
    renderShell(sb);
    const nav = within(side());
    await userEvent.click(nav.getByRole("button", { name: /투약 오류 사례 분석/ }));
    expect(sb.onPick).toHaveBeenLastCalledWith("a2");
    await userEvent.click(nav.getByRole("button", { name: "현황" }));
    expect(sb.home.onClick).toHaveBeenCalledTimes(1);
  });

  it("맨 아래 교수 줄: 이름과 '학과 · 학교', 설정 단추는 onProfile, 로그아웃 단추는 onLogout", async () => {
    const sb = sidebar({ onLogout: vi.fn() });
    renderShell(sb);
    const s = within(side());
    expect(s.getByText("김하늘 교수")).toBeInTheDocument();
    expect(s.getByText("간호학과 · 한빛대학교")).toBeInTheDocument();
    await userEvent.click(s.getByRole("button", { name: "설정" }));
    expect(sb.onProfile).toHaveBeenCalledTimes(1);
    await userEvent.click(s.getByRole("button", { name: "로그아웃" }));
    expect(sb.onLogout).toHaveBeenCalledTimes(1);
  });

  it("교수 이름이 비면 '교수 정보 없음'으로 보이고 설정 단추는 그대로 있다", () => {
    renderShell(sidebar({ professor: { name: "", dept: "", school: "" } }));
    expect(within(side()).getByText("교수 정보 없음")).toBeInTheDocument();
    expect(within(side()).getByRole("button", { name: "설정" })).toBeInTheDocument();
  });

  it("'과목' 머리 줄의 '과목 추가'를 누르면 이름 칸이 열리고, Enter면 앞뒤 빈칸을 뺀 이름으로 onNewCourse를 부른다. 목록 끝의 '새 과제 만들기'는 없다", async () => {
    const sb = sidebar();
    renderShell(sb);
    const nav = within(side()).getByRole("navigation", { name: "메뉴" });
    expect(within(nav).queryByRole("button", { name: "새 과제 만들기" })).not.toBeInTheDocument();
    const add = within(nav).getByRole("button", { name: "과목 추가" });
    expect(add).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(add);
    expect(add).toHaveAttribute("aria-expanded", "true");
    const input = within(nav).getByRole("textbox", { name: "새 과목 이름" });
    expect(input).toHaveFocus();
    expect(input).toHaveAccessibleDescription("Enter로 첫 과제를 만들어요");
    await userEvent.type(input, "  미시경제학  {Enter}");
    expect(sb.onNewCourse).toHaveBeenCalledTimes(1);
    expect(sb.onNewCourse).toHaveBeenCalledWith("미시경제학");
    expect(sb.onNewAssignment).not.toHaveBeenCalled();
    expect(within(nav).queryByRole("textbox", { name: "새 과목 이름" })).not.toBeInTheDocument();
  });

  it("과목 이름 칸은 Esc나 빈 Enter로 닫히고(아무것도 부르지 않는다) '과목 추가'로 포커스가 돌아간다. 빈 채로 밖을 누르면 닫히고, 적던 글이 있으면 남는다", async () => {
    const sb = sidebar();
    renderShell(sb);
    const nav = within(side()).getByRole("navigation", { name: "메뉴" });
    const add = within(nav).getByRole("button", { name: "과목 추가" });

    await userEvent.click(add);
    await userEvent.type(within(nav).getByRole("textbox", { name: "새 과목 이름" }), "통계{Escape}");
    expect(within(nav).queryByRole("textbox", { name: "새 과목 이름" })).not.toBeInTheDocument();
    expect(add).toHaveFocus();

    await userEvent.click(add);
    await userEvent.type(within(nav).getByRole("textbox", { name: "새 과목 이름" }), "   {Enter}");
    expect(within(nav).queryByRole("textbox", { name: "새 과목 이름" })).not.toBeInTheDocument();
    expect(sb.onNewCourse).not.toHaveBeenCalled();

    await userEvent.click(add);
    await userEvent.click(within(nav).getByRole("button", { name: "현황" }));
    expect(within(nav).queryByRole("textbox", { name: "새 과목 이름" })).not.toBeInTheDocument();

    await userEvent.click(add);
    await userEvent.type(within(nav).getByRole("textbox", { name: "새 과목 이름" }), "통계");
    await userEvent.click(within(nav).getByRole("button", { name: "현황" }));
    expect(within(nav).getByRole("textbox", { name: "새 과목 이름" })).toHaveValue("통계");
    expect(sb.onNewCourse).not.toHaveBeenCalled();
  });

  it("과목이 하나도 없으면 '첫 과목 만들기'가 있고, 누르면 같은 이름 칸이 열린다", async () => {
    const empty = sidebar({ courses: [] });
    renderShell(empty);
    await userEvent.click(within(side()).getByRole("button", { name: "첫 과목 만들기" }));
    expect(within(side()).queryByRole("button", { name: "첫 과목 만들기" })).not.toBeInTheDocument();
    await userEvent.type(within(side()).getByRole("textbox", { name: "새 과목 이름" }), "일반물리{Enter}");
    expect(empty.onNewCourse).toHaveBeenCalledWith("일반물리");
  });

  it("과목 줄마다 '+'가 있어 누르면 그 과목 이름으로 onNewAssignment를 부른다(과목을 접고 펴지 않는다). 묶음 이름은 '과목'", async () => {
    const sb = sidebar();
    renderShell(sb);
    const nav = within(side()).getByRole("navigation", { name: "메뉴" });
    expect(within(nav).getByText("과목")).toBeInTheDocument();
    expect(within(nav).getAllByRole("button", { name: /에 과제 만들기$/ })).toHaveLength(2);
    await userEvent.click(within(nav).getByRole("button", { name: "'일반화학'에 과제 만들기" }));
    expect(sb.onNewAssignment).toHaveBeenCalledTimes(1);
    expect(sb.onNewAssignment).toHaveBeenCalledWith("일반화학");
    expect(within(nav).getByRole("button", { name: /^일반화학/ })).toHaveAttribute("aria-expanded", "false");
  });
});

describe("AppShell 과목 폴더", () => {
  const folder = (course: string) => within(side()).getByRole("button", { name: new RegExp(`^${course}`) });
  const stored = () => window.localStorage.getItem(OPEN_KEY);
  const tree = (sb: AppShellSidebar) => (
    <MemoryRouter>
      <AppShell sidebar={sb} test={testMenu()}>
        <p>본문</p>
      </AppShell>
    </MemoryRouter>
  );

  it("과목마다 머리 줄이 버튼이고, 처음에는 모두 접혀 있다. 누르면 그 과목의 과제 목록이 펼쳐진다", async () => {
    renderShell();
    for (const course of ["성인간호학", "일반화학"]) {
      const head = folder(course);
      expect(head).toHaveAttribute("aria-expanded", "false");
      expect(document.getElementById(head.getAttribute("aria-controls") ?? "")).toHaveAttribute("hidden");
    }
    await userEvent.click(folder("일반화학"));
    const head = folder("일반화학");
    expect(head).toHaveAttribute("aria-expanded", "true");
    // 펼쳐져 있을 때는 과제 줄마다 숫자가 있으므로 머리 줄에는 모아 적지 않는다
    expect(head).toHaveAccessibleName("일반화학");
    expect(within(within(side()).getByRole("list", { name: "일반화학" })).getAllByRole("button")).toHaveLength(2);
  });

  it("과목이 하나뿐이면 처음부터 펼쳐 둔다(접으면 접힌 채로 남는다)", async () => {
    const one = { courses: [{ course: "경영학원론", items: [{ id: "a5", title: "가격 전략 발표", badge: null }] }] };
    const { unmount } = renderShell(sidebar(one));
    expect(folder("경영학원론")).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(folder("경영학원론"));
    expect(folder("경영학원론")).toHaveAttribute("aria-expanded", "false");
    unmount();
    renderShell(sidebar(one));
    expect(folder("경영학원론")).toHaveAttribute("aria-expanded", "false");
  });

  it("한 번에 한 과목만 펴진다: 다른 과목을 펴면 펴 있던 과목은 접힌다. 펴 있는 과목을 다시 누르면 모두 접힌다", async () => {
    renderShell();
    await userEvent.click(folder("성인간호학"));
    expect(within(side()).getByRole("button", { name: /심부전 환자 간호 계획/ })).toBeInTheDocument();

    await userEvent.click(folder("일반화학"));
    expect(folder("일반화학")).toHaveAttribute("aria-expanded", "true");
    expect(folder("성인간호학")).toHaveAttribute("aria-expanded", "false");
    // 접힌 과목의 과제는 사라진다(탭·화면 읽기에서도)
    expect(within(side()).queryByRole("button", { name: /심부전 환자 간호 계획/ })).toBeNull();
    expect(within(side()).getByRole("button", { name: /적정 실험 보고서/ })).toBeInTheDocument();

    await userEvent.click(folder("일반화학"));
    expect(folder("일반화학")).toHaveAttribute("aria-expanded", "false");
    expect(folder("성인간호학")).toHaveAttribute("aria-expanded", "false");
  });

  it("접은 머리 줄에는 그 과목의 표시를 모아 적는다: 검수 대기가 있으면 '검수 n', 없으면 판단 남은 학생의 합, 둘 다 없으면 빈칸", () => {
    renderShell(
      sidebar({
        courses: [
          {
            course: "성인간호학",
            items: [
              { id: "a1", title: "심부전 환자 간호 계획", badge: { kind: "검수", n: 3 } },
              { id: "a2", title: "투약 오류 사례 분석", badge: { kind: "판단", n: 4 } },
            ],
          },
          {
            course: "일반화학",
            items: [
              { id: "a3", title: "적정 실험 보고서", badge: { kind: "판단", n: 5 } },
              { id: "a4", title: "완충 용액 보고서", badge: { kind: "판단", n: 2 } },
            ],
          },
          { course: "경영학원론", items: [{ id: "a5", title: "가격 전략 발표", badge: { kind: "끝" } }] },
        ],
      }),
    );
    expect(folder("성인간호학")).toHaveAccessibleName("성인간호학, 질문 검수 대기 학생 3명");
    expect(within(folder("성인간호학")).getByText("검수 3")).toBeInTheDocument();
    expect(folder("일반화학")).toHaveAccessibleName("일반화학, 판단 남은 학생 7명");
    expect(within(folder("일반화학")).getByTitle("판단 남은 학생 7명")).toHaveTextContent("7");
    expect(folder("경영학원론")).toHaveAccessibleName("경영학원론");
  });

  it("펼친 과목은 이 기기에 남아, 다시 열어도 그 과목이 펼쳐져 있다. 모두 접은 것도 남는다", async () => {
    let view = renderShell();
    await userEvent.click(folder("일반화학"));
    expect(stored()).toBe("일반화학");
    view.unmount();

    view = renderShell();
    expect(folder("일반화학")).toHaveAttribute("aria-expanded", "true");
    expect(folder("성인간호학")).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(folder("일반화학"));
    expect(stored()).toBe("");
    view.unmount();

    renderShell();
    expect(folder("일반화학")).toHaveAttribute("aria-expanded", "false");
  });

  it("지금 보는 과제가 바뀌는 순간 그 과목을 펴고 다른 과목은 접는다. 그 뒤 다시 접으면 접힌 채로 머리 줄이 대신 표시된다", async () => {
    window.localStorage.setItem(OPEN_KEY, "성인간호학");
    const { rerender } = render(tree(sidebar({ current: null })));
    expect(folder("성인간호학")).toHaveAttribute("aria-expanded", "true");
    expect(folder("일반화학")).toHaveAttribute("aria-expanded", "false");

    rerender(tree(sidebar({ current: "a3", home: home(false) })));
    expect(folder("일반화학")).toHaveAttribute("aria-expanded", "true");
    expect(folder("성인간호학")).toHaveAttribute("aria-expanded", "false");
    expect(within(side()).getByRole("button", { name: /적정 실험 보고서/ })).toHaveAttribute("aria-current", "page");
    expect(folder("일반화학")).not.toHaveAttribute("data-current");
    // 흰 판이 잴 상자는 고른 과제 줄이 아니라 그 과목 묶음 전체다(머리 줄 + 과제 목록)
    const plate = side().querySelector("[data-plate]") as HTMLElement;
    expect(plate).toContainElement(folder("일반화학"));
    expect(plate).toContainElement(within(side()).getByRole("button", { name: /완충 용액 보고서/ }));
    expect(side().querySelectorAll("[data-plate]")).toHaveLength(1);

    // 사용자가 다시 접는 것은 그대로 둔다(같은 과제를 보는 동안에는 다시 펼치지 않는다)
    await userEvent.click(folder("일반화학"));
    rerender(tree(sidebar({ current: "a3", home: home(false) })));
    expect(folder("일반화학")).toHaveAttribute("aria-expanded", "false");
    expect(folder("일반화학")).toHaveAttribute("data-current");
    expect(folder("성인간호학")).not.toHaveAttribute("data-current");
    // 접어도 그 과목이 지금 자리다: 판은 머리 줄만 남은 묶음에 그대로 깔린다
    expect(side().querySelector("[data-plate]")).toContainElement(folder("일반화학"));
  });

  it("현황처럼 과목에 속하지 않는 화면에서는 판이 깔릴 과목 묶음이 없다", () => {
    renderShell();
    expect(side().querySelector("[data-plate]")).toBeNull();
  });

  it("수업 화면을 열면(openCourse) 그 과목이 펴지고 다른 과목은 접힌다. 흰 판은 그 과목 묶음 전체(머리 줄 + 과제 목록)를 덮는다", () => {
    window.localStorage.setItem(OPEN_KEY, "성인간호학");
    const over = { home: home(false), onCourse: vi.fn(), openCourse: "일반화학" };
    render(tree(sidebar(over)));
    const fold = within(side()).getByRole("button", { name: "일반화학 과제 접기" });
    expect(fold).toHaveAttribute("aria-expanded", "true");
    expect(within(side()).getByRole("button", { name: "성인간호학 과제 펴기" })).toHaveAttribute("aria-expanded", "false");
    const name = within(side()).getByRole("button", { name: /^일반화학$/ });
    expect(name).toHaveAttribute("aria-current", "page");
    // 흰 판이 잴 상자: 머리 줄과 과제 목록을 함께 담은 묶음
    const plate = name.closest("[data-plate]") as HTMLElement;
    expect(plate).toContainElement(within(side()).getByRole("button", { name: /적정 실험 보고서/ }));
    expect(side().querySelectorAll("[data-plate]")).toHaveLength(1);
  });

  it("수업 화면에서 그 수업의 과제로 들어가도 판은 같은 묶음에 그대로 있다(과제 줄로 줄어들지 않는다)", () => {
    const over = { home: home(false), onCourse: vi.fn() };
    const { rerender } = render(tree(sidebar({ ...over, openCourse: "일반화학" })));
    const group = () => side().querySelector("[data-plate]") as HTMLElement;
    const before = group();
    rerender(tree(sidebar({ ...over, openCourse: null, current: "a3" })));
    expect(group()).toBe(before);
    expect(group()).toContainElement(within(side()).getByRole("button", { name: /^일반화학$/ }));
    const picked = within(side()).getByRole("button", { name: /적정 실험 보고서/ });
    expect(picked).toHaveAttribute("aria-current", "page");
    expect(group()).toContainElement(picked);
  });

  it("과목 이름에 올렸을 때의 말풍선(title)은 이름이 잘려 보일 때만 붙는다", () => {
    renderShell();
    const head = folder("일반화학");
    fireEvent.mouseEnter(head);
    expect(head).not.toHaveAttribute("title");

    // 이름 칸이 좁아 글자가 잘린 경우(그려진 폭보다 글자가 길다)
    const label = head.querySelector("[data-label]") as HTMLElement;
    Object.defineProperty(label, "scrollWidth", { configurable: true, value: 200 });
    Object.defineProperty(label, "clientWidth", { configurable: true, value: 120 });
    fireEvent.mouseEnter(head);
    expect(head).toHaveAttribute("title", "일반화학");
  });

  it("서랍 안의 과목 폴더도 같은 접힘을 쓴다", async () => {
    renderShell();
    await userEvent.click(screen.getByRole("button", { name: "메뉴" }));
    const drawer = within(screen.getByRole("dialog", { name: "메뉴" }));
    expect(drawer.getByRole("button", { name: /^성인간호학/ })).toHaveAttribute("aria-expanded", "false");
    expect(drawer.queryByRole("button", { name: /심부전 환자 간호 계획/ })).toBeNull();
    await userEvent.click(drawer.getByRole("button", { name: /^성인간호학/ }));
    expect(drawer.getByRole("button", { name: /심부전 환자 간호 계획/ })).toBeInTheDocument();
    // 사이드바도 함께 펼쳐진다(접힘은 한 곳에 있다)
    expect(folder("성인간호학")).toHaveAttribute("aria-expanded", "true");
  });
});

describe("AppShell 레일(접힌 사이드바)", () => {
  const rail = () => screen.queryByRole("button", { name: "메뉴 펼치기" });
  const panelOf = (button: HTMLElement) => document.getElementById(button.getAttribute("aria-controls") ?? "") as HTMLElement;

  it("rail이 아니면 심볼 버튼이 없고, 좁은 화면에서는 rail이어도 없다(사이드바가 서랍 안에 있다)", () => {
    setWide(true);
    const { unmount } = renderShell();
    expect(rail()).toBeNull();
    expect(side()).not.toHaveAttribute("data-open");
    unmount();
    setWide(false);
    renderShell(sidebar(), { rail: true });
    expect(rail()).toBeNull();
  });

  it("rail이면 심볼 버튼만 남고 사이드바 본체는 쓸 수 없게 접혀 있다. 누르면 펼쳐지고 Esc로 접으면 버튼으로 포커스가 돌아온다", async () => {
    setWide(true);
    renderShell(sidebar(), { rail: true });
    const button = rail()!;
    const panel = panelOf(button);
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(panel).toHaveAttribute("inert");
    expect(side()).not.toHaveAttribute("data-open");
    // 랜드마크는 접혀 있어도 그대로다
    expect(side()).toContainElement(button);

    await userEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(panel).not.toHaveAttribute("inert");
    expect(side()).toHaveAttribute("data-open");
    // 펼친 판의 맨 위 로고는 평소처럼 현황으로 가는 링크다
    expect(within(panel).getByRole("link", { name: /설명해봐/ })).toHaveAttribute("href", "/");

    await userEvent.keyboard("{Escape}");
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(panel).toHaveAttribute("inert");
    expect(button).toHaveFocus();
  });

  it("키보드로 펼치면 포커스가 판 안(지금 항목)으로 들어간다", async () => {
    setWide(true);
    renderShell(sidebar({ current: "a3", home: home(false) }), { rail: true });
    const button = rail()!;
    const panel = panelOf(button);
    button.focus();
    await userEvent.keyboard("{Enter}");
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(panel).toContainElement(document.activeElement as HTMLElement);
    expect(document.activeElement).toHaveAttribute("aria-current", "page");
  });

  it("마우스를 올리는 것만으로는 펼쳐지지 않는다. 눌러서 펼치면 본문을 미는 상태(data-rail-open)가 되고, 마우스가 벗어나거나 본문을 눌러도 그대로다", async () => {
    setWide(true);
    const { container } = renderShell(sidebar(), { rail: true });
    const shell = container.querySelector("[data-rail]")!;
    const button = rail()!;
    fireEvent.mouseEnter(side());
    await userEvent.hover(button);
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(shell).not.toHaveAttribute("data-rail-open");

    await userEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(shell).toHaveAttribute("data-rail-open");
    fireEvent.mouseLeave(side());
    fireEvent.pointerDown(screen.getByText("본문"));
    await userEvent.click(screen.getByText("본문"));
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(shell).toHaveAttribute("data-rail-open");
  });

  it("펼친 판의 로고 줄에 '메뉴 접기'가 있어 누르면 접히고 심볼 버튼으로 포커스가 돌아온다. 레일이 아닌 화면에는 없다", async () => {
    setWide(true);
    const { unmount } = renderShell(sidebar(), { rail: true });
    const button = rail()!;
    await userEvent.click(button);
    await userEvent.click(within(panelOf(button)).getByRole("button", { name: "메뉴 접기" }));
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(panelOf(button)).toHaveAttribute("inert");
    expect(button).toHaveFocus();
    unmount();

    renderShell();
    expect(screen.queryByRole("button", { name: "메뉴 접기" })).toBeNull();
  });

  it("접혀 있어도 '현황'은 아이콘으로 남는다: 이름을 읽어 주고, 누르면 home.onClick을 부른다. 펼치면 그 아이콘은 사라진다", async () => {
    setWide(true);
    const sb = sidebar();
    renderShell(sb, { rail: true });
    const icons = () => [...side().querySelectorAll<HTMLElement>("button[data-tip]")];
    expect(icons()).toHaveLength(1);
    const icon = icons()[0]!;
    expect(icon).toHaveAccessibleName("현황");
    expect(icon).toHaveAttribute("data-tip", "현황");
    expect(icon).toHaveAttribute("aria-current", "page");
    await userEvent.click(icon);
    expect(sb.home.onClick).toHaveBeenCalledTimes(1);

    await userEvent.click(rail()!);
    expect(icons()).toHaveLength(0);
  });
});

describe("AppShell 학기 선택", () => {
  it("버튼에 지금 학기가 보이고, 누르면 '전체 학기' + 학기 목록(listbox)이 열린다", async () => {
    renderShell();
    const button = termButton();
    expect(button).toHaveTextContent("2026학년도 2학기");
    expect(button).toHaveAttribute("aria-haspopup", "listbox");
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(within(side()).queryByRole("listbox")).toBeNull();

    await userEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    const options = within(within(side()).getByRole("listbox", { name: "학기" })).getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["전체 학기", "2026학년도 2학기", "2026학년도 1학기"]);
    expect(options[1]).toHaveAttribute("aria-selected", "true");
    expect(options[1]).toHaveFocus();
  });

  it("학기를 고르면 onTerm에 그 학기를 넘기고 닫히며 버튼으로 포커스가 돌아온다", async () => {
    const sb = sidebar();
    renderShell(sb);
    await userEvent.click(termButton());
    await userEvent.click(within(side()).getByRole("option", { name: "2026학년도 1학기" }));
    expect(sb.term.onTerm).toHaveBeenLastCalledWith("2026학년도 1학기");
    expect(within(side()).queryByRole("listbox")).toBeNull();
    expect(termButton()).toHaveFocus();
  });

  it("'전체 학기'를 고르면 null을 넘긴다. current가 null이면 버튼에 '전체 학기'", async () => {
    const sb = sidebar();
    const { unmount } = renderShell(sb);
    await userEvent.click(termButton());
    await userEvent.click(within(side()).getByRole("option", { name: "전체 학기" }));
    expect(sb.term.onTerm).toHaveBeenLastCalledWith(null);
    unmount();
    renderShell(sidebar({ term: { current: null, options: ["2026학년도 2학기"], onTerm: vi.fn() } }));
    expect(termButton()).toHaveTextContent("전체 학기");
  });

  it("화살표로 옮기고 Enter로 고른다", async () => {
    const sb = sidebar();
    renderShell(sb);
    termButton().focus();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("{ArrowDown}");
    expect(within(side()).getByRole("option", { name: "2026학년도 1학기" })).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(within(side()).getByRole("option", { name: "전체 학기" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(sb.term.onTerm).toHaveBeenLastCalledWith(null);
  });

  it("Esc로 닫으면 버튼으로 포커스가 돌아오고, 바깥을 눌러도 닫힌다", async () => {
    const sb = sidebar();
    renderShell(sb);
    await userEvent.click(termButton());
    await userEvent.keyboard("{Escape}");
    expect(within(side()).queryByRole("listbox")).toBeNull();
    expect(termButton()).toHaveFocus();

    await userEvent.click(termButton());
    expect(within(side()).getByRole("listbox")).toBeInTheDocument();
    await userEvent.click(screen.getByText("본문"));
    expect(within(side()).queryByRole("listbox")).toBeNull();
    expect(sb.term.onTerm).not.toHaveBeenCalled();
  });
});

describe("AppShell 헤더 — 화면이 채우는 자리", () => {
  it("ShellHead: 제목(h1)·부제는 헤더 왼쪽, 행동은 오른쪽('테스트' 앞)에 놓인다", () => {
    setWide(true);
    renderShell(sidebar(), {}, <ShellHead title="적정 실험 보고서" subtitle="일반화학 · 제출 3/5명" actions={<a href="/assignments/a3">반 지도·과제 설정</a>} />);
    const header = within(screen.getByRole("banner"));
    expect(header.getByRole("heading", { level: 1, name: "적정 실험 보고서" })).toBeInTheDocument();
    expect(header.getByText("일반화학 · 제출 3/5명")).toBeInTheDocument();
    const link = header.getByRole("link", { name: "반 지도·과제 설정" });
    const test = header.getByRole("button", { name: "테스트" });
    expect(link.compareDocumentPosition(test) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("ShellHead: 제목이 null이면(불러오는 중) 제목 자리만 잡아 둔다", () => {
    renderShell(sidebar(), {}, <ShellHead title={null} />);
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(within(screen.getByRole("banner")).getByLabelText("불러오는 중이에요")).toBeInTheDocument();
  });

  it("TopBar: 틀 안에서는 빵부스러기와 버튼을 헤더로 보내고, 로고·학교 이름은 다시 그리지 않는다", () => {
    setWide(true);
    renderShell(sidebar(), {}, <TopBar crumb={<a href="/sessions">모든 응시</a>} right={<button type="button">다음 학생</button>} />);
    const banners = screen.getAllByRole("banner");
    expect(banners).toHaveLength(1);
    const header = within(banners[0] as HTMLElement);
    expect(header.getByRole("link", { name: "모든 응시" })).toBeInTheDocument();
    const next = header.getByRole("button", { name: "다음 학생" });
    expect(next.compareDocumentPosition(header.getByRole("button", { name: "테스트" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // 로고는 사이드바의 것 하나뿐이다(넓은 화면).
    expect(screen.getAllByRole("link", { name: /설명해봐/ })).toHaveLength(1);
    expect(within(side()).getByRole("link", { name: /설명해봐/ })).toBeInTheDocument();
    // 본문에는 윗줄 자리(빈칸)만 남는다.
    expect(document.querySelector("[data-shell-spacer]")).not.toBeNull();
  });

  it("TopBar: 틀 밖에서는 예전처럼 자기 윗줄(로고 포함)을 그린다", () => {
    render(
      <MemoryRouter>
        <TopBar crumb={<span>모든 응시</span>} right={<button type="button">다음 학생</button>} brandLink={false} />
      </MemoryRouter>,
    );
    const header = within(screen.getByRole("banner"));
    expect(header.getByText("설명해봐")).toBeInTheDocument();
    expect(header.getByText("모든 응시")).toBeInTheDocument();
    expect(header.getByRole("button", { name: "다음 학생" })).toBeInTheDocument();
    expect(document.querySelector("[data-shell-spacer]")).toBeNull();
  });

  it("뒤로 가기: back이 있으면 헤더 맨 왼쪽에 어디로 돌아가는지 글자와 함께 놓이고, 없으면(첫 화면) 그리지 않는다", () => {
    setWide(true);
    const { unmount } = renderShell(sidebar(), { back: { to: "/?a=a3", label: "학생 목록" } }, <TopBar crumb={<span>적정 실험 보고서</span>} />);
    const header = within(screen.getByRole("banner"));
    const back = header.getByRole("link", { name: "학생 목록" });
    expect(back).toHaveAttribute("href", "/?a=a3");
    expect(back).toHaveAttribute("title", "학생 목록으로 돌아가기");
    expect(back.compareDocumentPosition(header.getByText("적정 실험 보고서")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();

    renderShell(sidebar(), { back: { to: "/?f=review", label: "질문 검수 대기" } });
    expect(within(screen.getByRole("banner")).getByRole("link", { name: "질문 검수 대기" })).toHaveAttribute("title", "질문 검수 대기로 돌아가기");
  });

  it("뒤로 가기: back이 없으면 헤더에 돌아가는 링크가 없다", () => {
    setWide(true);
    renderShell();
    expect(within(screen.getByRole("banner")).queryByRole("link")).toBeNull();
  });

  it("넓은 화면에서는 메뉴 버튼이 없고 헤더에 테스트가 있다. 좁은 화면의 윗줄은 메뉴 · 로고뿐이고 테스트는 서랍 안에 있다", async () => {
    setWide(true);
    const { unmount } = renderShell();
    expect(screen.queryByRole("button", { name: "메뉴" })).toBeNull();
    expect(within(screen.getByRole("banner")).getByRole("button", { name: "테스트" })).toBeInTheDocument();
    unmount();
    setWide(false);
    renderShell();
    const header = within(screen.getByRole("banner"));
    expect(header.getByRole("button", { name: "메뉴" })).toBeInTheDocument();
    expect(header.getByRole("link", { name: /설명해봐/ })).toHaveAttribute("href", "/");
    expect(screen.queryByRole("button", { name: "테스트" })).toBeNull();
    await userEvent.click(header.getByRole("button", { name: "메뉴" }));
    expect(within(screen.getByRole("dialog", { name: "메뉴" })).getByRole("button", { name: "테스트" })).toBeInTheDocument();
  });
});

describe("AppShell 테스트 패널", () => {
  // 넓은 화면의 헤더에 있는 "테스트"로 확인한다(좁은 화면의 서랍 안 "테스트"는 아래 서랍 묶음에서).
  beforeEach(() => setWide(true));
  const open = async () => {
    const button = screen.getByRole("button", { name: "테스트" });
    await userEvent.click(button);
    return { button, panel: within(screen.getByRole("dialog", { name: "테스트" })) };
  };

  it("처음에는 닫혀 있고, 누르면 안내 한 줄 + 두 항목이 열린다", async () => {
    const test = testMenu();
    renderShell(sidebar(), { test });
    expect(screen.queryByRole("dialog", { name: "테스트" })).toBeNull();
    const { button, panel } = await open();
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(panel.getByText("화면을 확인할 때만 써요")).toBeInTheDocument();
    // 학생이 보는 화면은 교수 화면 자리에 열지 않고 새 탭으로 내보낸다(글자로도 알린다)
    const start = panel.getByRole("link", { name: /^학생 입장으로 응시해 보기\s*새 탭$/ });
    expect(start).toHaveAttribute("href", "/new");
    expect(start).toHaveAttribute("target", "_blank");
    expect(start).toHaveAttribute("rel", "noopener noreferrer");
    expect(panel.getByRole("button", { name: "예시 데이터 채우기" })).toHaveFocus();
    await userEvent.click(panel.getByRole("button", { name: "예시 데이터 채우기" }));
    expect(test.onSeed).toHaveBeenCalledTimes(1);
  });

  it("채우는 동안에는 버튼이 잠기고 '채우는 중…'으로 보인다", async () => {
    const test = testMenu({ seeding: true });
    renderShell(sidebar(), { test });
    const { panel } = await open();
    const seeding = panel.getByRole("button", { name: "채우는 중…" });
    expect(seeding).toBeDisabled();
    await userEvent.click(seeding);
    expect(test.onSeed).not.toHaveBeenCalled();
  });

  it("채우지 못하면 패널 안에서 알린다", async () => {
    renderShell(sidebar(), { test: testMenu({ error: "예시 데이터를 채우지 못했어요." }) });
    const { panel } = await open();
    expect(panel.getByRole("alert")).toHaveTextContent("예시 데이터를 채우지 못했어요.");
  });

  it("과제 없이 해 본 응시가 있을 때만 '해 본 응시 보기'가 보인다", async () => {
    const { unmount } = renderShell(sidebar(), { test: testMenu({ tried: { count: 3, href: "/sessions" } }) });
    let { panel } = await open();
    expect(panel.getByRole("link", { name: /해 본 응시 보기/ })).toHaveAttribute("href", "/sessions");
    expect(panel.getByRole("link", { name: /해 본 응시 보기/ })).toHaveTextContent("3");
    unmount();
    renderShell();
    ({ panel } = await open());
    expect(panel.queryByRole("link", { name: /해 본 응시 보기/ })).toBeNull();
  });

  it("Esc로 닫으면 버튼으로 포커스가 돌아오고, 바깥을 눌러도 닫힌다", async () => {
    renderShell();
    const { button } = await open();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "테스트" })).toBeNull();
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute("aria-expanded", "false");

    await open();
    await userEvent.click(screen.getByText("본문"));
    expect(screen.queryByRole("dialog", { name: "테스트" })).toBeNull();
  });

  it("화면 어디에도(사이드바·헤더·열린 패널·서랍) '시연'이라는 글자가 없다", async () => {
    const test = testMenu({ tried: { count: 1, href: "/sessions" }, error: "예시 데이터를 채우지 못했어요." });
    renderShell(sidebar(), { test });
    await open();
    expect(document.body.textContent).not.toContain("시연");
    cleanup();
    setWide(false);
    renderShell(sidebar(), { test });
    await userEvent.click(screen.getByRole("button", { name: "메뉴" }));
    await userEvent.click(within(screen.getByRole("dialog", { name: "메뉴" })).getByRole("button", { name: "테스트" }));
    expect(screen.getByRole("dialog", { name: "테스트" })).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("시연");
  });
});

describe("AppShell 좁은 화면 서랍", () => {
  it("메뉴를 열면 서랍 안으로 포커스가 가고, Esc로 닫으면 메뉴 버튼으로 돌아온다", async () => {
    renderShell(sidebar({ current: "a1" }));
    const menu = screen.getByRole("button", { name: "메뉴" });
    await userEvent.click(menu);
    const dialog = screen.getByRole("dialog", { name: "메뉴" });
    expect(menu).toHaveAttribute("aria-expanded", "true");
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    expect(document.activeElement).toHaveAttribute("aria-current", "page");

    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "메뉴" })).not.toBeInTheDocument();
    expect(menu).toHaveFocus();
    expect(menu).toHaveAttribute("aria-expanded", "false");
  });

  it("서랍 안에 교수 블록·학기 선택·과제 목록이 들어 있다", async () => {
    window.localStorage.setItem(OPEN_KEY, "일반화학");
    renderShell();
    await userEvent.click(screen.getByRole("button", { name: "메뉴" }));
    const drawer = within(screen.getByRole("dialog", { name: "메뉴" }));
    expect(drawer.getByText("김하늘 교수")).toBeInTheDocument();
    expect(drawer.getByRole("button", { name: /^학기/ })).toHaveTextContent("2026학년도 2학기");
    const nav = within(drawer.getByRole("navigation", { name: "메뉴" }));
    expect(nav.getByRole("button", { name: "현황" })).toBeInTheDocument();
    expect(nav.getByRole("button", { name: /적정 실험 보고서/ })).toBeInTheDocument();
    expect(nav.getByRole("button", { name: "과목 추가" })).toBeInTheDocument();
  });

  it("서랍 맨 아래(교수 줄 위)의 '테스트'를 누르면 같은 패널이 열리고, 다른 화면으로 가는 항목을 고르면 서랍까지 닫힌다", async () => {
    const test = testMenu({ tried: { count: 2, href: "/sessions" } });
    renderShell(sidebar(), { test });
    await userEvent.click(screen.getByRole("button", { name: "메뉴" }));
    const drawer = within(screen.getByRole("dialog", { name: "메뉴" }));
    const button = drawer.getByRole("button", { name: "테스트" });
    // 교수 줄(설정·로그아웃)보다 앞에 놓인다.
    expect(button.compareDocumentPosition(drawer.getByRole("button", { name: "설정" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(drawer.queryByRole("dialog", { name: "테스트" })).toBeNull();
    await userEvent.click(button);
    const panel = within(drawer.getByRole("dialog", { name: "테스트" }));
    expect(panel.getByText("화면을 확인할 때만 써요")).toBeInTheDocument();
    await userEvent.click(panel.getByRole("button", { name: "예시 데이터 채우기" }));
    expect(test.onSeed).toHaveBeenCalledTimes(1);
    // 채우는 동안에는 서랍과 패널이 그대로 있다(결과를 여기서 알린다).
    expect(screen.getByRole("dialog", { name: "테스트" })).toBeInTheDocument();
    // Esc는 패널만 닫는다.
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "테스트" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "메뉴" })).toBeInTheDocument();
    await userEvent.click(button);
    await userEvent.click(within(screen.getByRole("dialog", { name: "테스트" })).getByRole("link", { name: /해 본 응시 보기/ }));
    expect(screen.queryByRole("dialog", { name: "메뉴" })).not.toBeInTheDocument();
  });

  it("바깥(가림막)을 누르면 닫힌다", async () => {
    renderShell();
    await userEvent.click(screen.getByRole("button", { name: "메뉴" }));
    await userEvent.click(screen.getByTestId("drawer-scrim"));
    expect(screen.queryByRole("dialog", { name: "메뉴" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "메뉴" })).toHaveFocus();
  });

  it("서랍 안에서 항목을 고르면 onPick을 부르고 닫힌다", async () => {
    window.localStorage.setItem(OPEN_KEY, "일반화학");
    const sb = sidebar();
    renderShell(sb);
    await userEvent.click(screen.getByRole("button", { name: "메뉴" }));
    await userEvent.click(within(screen.getByRole("dialog", { name: "메뉴" })).getByRole("button", { name: /적정 실험 보고서/ }));
    expect(sb.onPick).toHaveBeenLastCalledWith("a3");
    expect(screen.queryByRole("dialog", { name: "메뉴" })).not.toBeInTheDocument();
  });

  it("서랍 안에서 학기 목록이 열려 있을 때 Esc는 목록만 닫고 서랍은 남긴다", async () => {
    renderShell();
    await userEvent.click(screen.getByRole("button", { name: "메뉴" }));
    const drawer = within(screen.getByRole("dialog", { name: "메뉴" }));
    await userEvent.click(drawer.getByRole("button", { name: /^학기/ }));
    expect(drawer.getByRole("listbox", { name: "학기" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(drawer.queryByRole("listbox")).toBeNull();
    expect(screen.getByRole("dialog", { name: "메뉴" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "메뉴" })).not.toBeInTheDocument();
  });

  it("열린 동안 Tab이 서랍 밖으로 나가지 않고 처음·끝에서 돈다", async () => {
    renderShell();
    await userEvent.click(screen.getByRole("button", { name: "메뉴" }));
    const dialog = screen.getByRole("dialog", { name: "메뉴" });
    // 서랍의 첫 칸은 로고, 끝 칸은 맨 아래 교수 줄의 "로그아웃"
    const first = within(dialog).getByRole("link", { name: /설명해봐/ });
    const last = within(dialog).getByRole("button", { name: "로그아웃" });
    last.focus();
    await userEvent.tab();
    expect(first).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(last).toHaveFocus();
  });
});
