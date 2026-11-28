import { useContext, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import type { SidebarBadge } from "@/domain/desk";
import { useMediaQuery } from "@/shared/lib/hooks";
import { cx } from "@/shared/lib/cx";
import { LIMITS } from "@/domain/limits";
import { BackIcon, CheckIcon, ChevronDownIcon, DocIcon, FolderPlusIcon, GearIcon, HomeIcon, LogoutIcon, MenuIcon, PlusIcon } from "./icons";
import { ShellSlotsContext, type ShellSlots } from "./shellSlots";
import { LogoLockup, LogoMark } from "./Logo";
import s from "./appShell.module.css";

// 교수 화면의 앱 틀. 표시만 한다: 값과 동작은 모두 props로 받고 데이터를 부르지 않는다.
// 왼쪽 사이드바(교수 · 학기 · 과제 목록) | 위 헤더 한 줄(왼쪽 자리 · 오른쪽 자리 · "테스트") + 본문.
// 헤더의 두 자리는 안에 그려지는 화면이 채운다: 첫 화면은 <ShellHead>(제목·부제·행동), 그 밖의 화면은 <TopBar>(빵부스러기·버튼).
// 1100px 미만이면 사이드바는 "메뉴" 서랍 안으로 들어가고, 윗줄(메뉴 · 로고) 아래 한 줄에 화면의 자리가 놓인다. "테스트"도 서랍 안(교수 줄 위)으로 간다.
// 과제 목록은 과목 폴더로 접고 편다. 한 번에 한 과목만 펴지고, 펼친 과목은 이 기기에 저장한다.
// rail: 종이를 넓게 봐야 하는 화면(심사)에서는 사이드바가 심볼과 메뉴 아이콘만 남기고 접히고, 심볼을 누르면 펼쳐진다.
// 펼치면 본문을 덮지 않고 그 폭만큼 오른쪽으로 민다. 로고 줄의 "메뉴 접기"(«)로 다시 접는다. 마우스를 올리는 것만으로는 펼치지 않는다.

/** 과제 옆 표시: 질문 검수 대기 "검수 n" · 판단 남은 학생 수 · 낸 학생을 모두 판단했으면 "끝"(체크). */
export type AppShellBadge = SidebarBadge | { kind: "끝" };

export interface AppShellItem {
  id: string;
  title: string;
  /** null이면 빈칸(아직 낸 학생이 없다). */
  badge: AppShellBadge | null;
}

export interface AppShellCourse {
  course: string;
  items: AppShellItem[];
}

export interface AppShellSidebar {
  /** 교수 블록. 이름이 비면 "교수 정보 넣기"로 보인다. 학과·학교는 이름 아래 작은 글자. */
  professor: { name: string; dept: string; school: string };
  /** 학기 선택. current가 null이면 "전체 학기". options는 최신순. */
  term: { current: string | null; options: string[]; onTerm: (term: string | null) => void };
  courses: AppShellCourse[];
  /** 지금 보는 화면이 속한 과제 id. 없으면 null. */
  current: string | null;
  /** 맨 위의 "현황". 그 아래는 과목 폴더뿐이다(과목 → 과제 → 학생). 판단 남음 같은 과제를 가로지르는 학생 목록은 현황 화면에서 연다. */
  home: { current: boolean; onClick: () => void };
  /** 학기 상자의 진행: 끝낸 응시 가운데 교수 판단을 마친 학생 수. total이 0이면 그리지 않는다. */
  progress: { done: number; total: number };
  /** 과제 만들기. 과목 줄의 +로 불렀으면 그 과목 이름(사이드바에 보이는 그대로)을 넘긴다. */
  onNewAssignment: (course?: string) => void;
  /**
   * 과목 추가("과목" 머리 줄 오른쪽 버튼). 과목은 과제가 있어야 생기므로, 적은 이름(앞뒤 빈칸을 뺀 것)으로
   * 그 과목의 첫 과제를 만들러 간다.
   */
  onNewCourse: (course: string) => void;
  onPick: (assignmentId: string | null) => void;
  onProfile: () => void;
  /** 로그아웃. 지금은 갈 화면이 없어 아무 일도 하지 않는다(해커톤 범위 밖). */
  onLogout?: () => void;
  /** 수업 이름(과목 폴더 머리)을 누르면 수업 화면으로. 주면 접고 펴기는 이름 옆 화살표만 맡고, 없으면 머리 줄 전체가 접고 편다. */
  onCourse?: (course: string) => void;
  /** 지금 열린 수업 화면의 수업 이름(없으면 null). 그 머리 줄이 지금 자리로 표시된다. */
  openCourse?: string | null;
}

/** 헤더의 "테스트" 패널. 화면을 확인할 때만 쓰는 것들이라 본문과 사이드바에는 두지 않는다. */
export interface AppShellTest {
  onSeed: () => void;
  /** 예시 데이터를 채우는 중이면 버튼을 잠그고 "채우는 중…"으로 보인다. */
  seeding?: boolean;
  /** 채우지 못했을 때의 한 문장. */
  error?: string | null;
  /** 학생 입장으로 응시해 보는 주소. 새 탭으로 연다. null이면 항목을 숨긴다. */
  startHref?: string | null;
  /** 과제 없이 해 본 응시가 있으면 그 수와 보러 가는 주소. */
  tried?: { count: number; href: string } | null;
}

export interface AppShellProps {
  sidebar: AppShellSidebar;
  test: AppShellTest;
  /** 헤더 맨 왼쪽의 뒤로 가기(첫 화면이 아닐 때). 어디로 돌아가는지 글자로도 적는다. */
  back?: { to: string; label: string } | null;
  /** 넓은 화면에서 사이드바를 심볼과 메뉴 아이콘만 남기고 접어 둔다(심사 화면). 심볼을 누르면 본문을 밀며 펼쳐지고 "메뉴 접기"로 다시 접는다. */
  rail?: boolean;
  children: ReactNode;
}

const WIDE_QUERY = "(min-width: 1100px)";
/** 접어 둔 과목 이름들. 소리 켬/끔처럼 이 기기의 설정이다. */
const OPEN_KEY = "seolmyeong.sidebar.open";
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const ALL_TERMS = "전체 학기";

/** 숨긴 패널(hidden) 안의 칸은 빼고 센다. */
function focusables(root: HTMLElement | null): HTMLElement[] {
  return root ? Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => !el.closest("[hidden]")) : [];
}

/**
 * 버튼 아래 뜨는 작은 패널(학기 목록, 테스트). 바깥을 누르거나 Esc를 누르면 닫히고, Esc로 닫으면 버튼으로 포커스를 돌려준다.
 * Esc는 캡처 단계에서 받아 멈춘다: 서랍 안에서 패널만 닫히고 서랍은 남는다.
 */
function usePopover(): {
  open: boolean;
  setOpen: (open: boolean) => void;
  rootRef: RefObject<HTMLDivElement | null>;
  buttonRef: RefObject<HTMLButtonElement | null>;
  close: (refocus?: boolean) => void;
} {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const close = (refocus = false) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: Event) => {
      if (e.target instanceof Node && !rootRef.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return { open, setOpen, rootRef, buttonRef, close };
}

function badgeText(badge: SidebarBadge): { shown: string; spoken: string } {
  return badge.kind === "검수"
    ? { shown: `검수 ${badge.n}`, spoken: `질문 검수 대기 학생 ${badge.n}명` }
    : { shown: String(badge.n), spoken: `판단 남은 학생 ${badge.n}명` };
}

/**
 * 과제 옆 표시. 화면에는 "12"(검수 대기면 "검수 3"), 화면 읽기 프로그램과 마우스를 올렸을 때는 "판단 남은 학생 12명".
 * 낸 학생을 모두 판단한 과제는 숫자 대신 체크("판단 끝"). 검수 대기는 학생을 막고 있는 일이라 코발트로 띄운다.
 */
function Count({ badge }: { badge: AppShellBadge | null }) {
  if (!badge) return null;
  if (badge.kind === "끝")
    return (
      <span className={cx(s.count, s.countDone)} title="판단 끝">
        <CheckIcon />
        <span className="visually-hidden">, 판단 끝</span>
      </span>
    );
  if (badge.n <= 0) return null;
  const t = badgeText(badge);
  return (
    <span className={cx(s.count, badge.kind === "검수" && s.countBlocking)} title={t.spoken}>
      <span aria-hidden>{t.shown}</span>
      <span className="visually-hidden">{`, ${t.spoken}`}</span>
    </span>
  );
}

/** 접은 과목 머리에 모아 보이는 표시: 검수 대기가 있으면 그 합("검수 n"), 없으면 판단 남은 학생의 합. 둘 다 없으면 null. */
function foldedBadge(items: readonly AppShellItem[]): SidebarBadge | null {
  let review = 0;
  let todo = 0;
  for (const it of items) {
    if (!it.badge || it.badge.kind === "끝") continue;
    if (it.badge.kind === "검수") review += it.badge.n;
    else todo += it.badge.n;
  }
  if (review > 0) return { kind: "검수", n: review };
  return todo > 0 ? { kind: "판단", n: todo } : null;
}

/** 이 기기에 남긴 "펼친 과목". 없으면 undefined(아직 고른 적 없음), 빈 글자면 null(모두 접음). */
function readOpen(): string | null | undefined {
  try {
    const saved = window.localStorage.getItem(OPEN_KEY);
    return saved === null ? undefined : saved === "" ? null : saved;
  } catch {
    return undefined;
  }
}

interface Folds {
  /** 접혀 있는 과목들(펼친 과목 하나를 뺀 나머지). */
  folded: readonly string[];
  /** 지금 보는 과제가 속한 과목(없으면 null). */
  currentCourse: string | null;
  /** 사용자가 한 번이라도 접거나 폈다: 그 뒤로만 펼칠 때 움직임을 준다(처음 그릴 때는 움직이지 않는다). */
  moved: boolean;
  toggle: (course: string) => void;
}

/**
 * 과목 폴더의 접힘. 한 번에 한 과목만 펼친다: 다른 과목을 펴면 펴 있던 과목은 접힌다(과목이 많아도 목록이 길어지지 않게).
 * 펼친 과목은 이 기기에 남는다. 고른 적이 없으면 모두 접혀 있고, 과목이 하나뿐이면 그 과목을 펴 둔다.
 * 지금 보는 과제(또는 수업 화면)가 바뀌는 순간 그 과목을 편다(그 뒤 사용자가 다시 접는 것은 그대로 둔다).
 */
function useFolds(courses: readonly AppShellCourse[], current: string | null, openCourse: string | null): Folds {
  const [open, setOpen] = useState<string | null | undefined>(readOpen);
  const [moved, setMoved] = useState(false);
  const currentCourse = current === null ? null : (courses.find((c) => c.items.some((it) => it.id === current))?.course ?? null);
  const active = currentCourse ?? openCourse;

  useEffect(() => {
    if (active !== null) setOpen(active);
  }, [current, active]);

  useEffect(() => {
    if (open === undefined) return;
    try {
      window.localStorage.setItem(OPEN_KEY, open ?? "");
    } catch {
      // 저장하지 못해도(사생활 보호 모드 등) 이번 화면에서는 그대로 접고 편다
    }
  }, [open]);

  const only = courses.length === 1 ? (courses[0]?.course ?? null) : null;
  const shown = open === undefined ? only : open;
  const folded = useMemo(() => courses.map((c) => c.course).filter((name) => name !== shown), [courses, shown]);
  const toggle = (course: string) => {
    setMoved(true);
    setOpen(shown === course ? null : course);
  };
  return { folded, currentCourse, moved, toggle };
}

/** 패널을 열었을 때 포커스를 둘 곳: 보이는 지금 항목, 없으면 첫 칸. */
function entryTarget(root: HTMLElement | null): HTMLElement | null {
  if (!root) return null;
  const on = Array.from(root.querySelectorAll<HTMLElement>('[aria-current="page"]')).find((el) => !el.closest("[hidden]"));
  return on ?? focusables(root)[0] ?? null;
}

/**
 * 과목 이름이 잘려 보일 때만 올렸을 때 전체 이름을 띄운다. 다 보이는 이름에는 띄우지 않는다
 * (이름과 똑같은 말풍선이 아래 과제 줄을 가리기만 한다).
 */
function titleIfClipped(name: string) {
  return (e: MouseEvent<HTMLElement>) => {
    const label = e.currentTarget.querySelector<HTMLElement>("[data-label]");
    const clipped = label !== null && label.scrollWidth > label.clientWidth;
    if (clipped) e.currentTarget.title = name;
    else e.currentTarget.removeAttribute("title");
  };
}

/** "~(으)로": 앞 글자에 받침이 있으면(ㄹ 받침 빼고) "으로". 한글이 아니면 "으로". */
function withRo(word: string): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  if (code < 0 || code > 11171) return `${word}으로`;
  const final = code % 28;
  return final === 0 || final === 8 ? `${word}로` : `${word}으로`;
}

/** 학기 선택: 버튼 + 목록(listbox). 위·아래 화살표로 옮기고 Enter·Space로 고른다. */
function TermSelect({ term }: { term: AppShellSidebar["term"] }) {
  const pop = usePopover();
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const options: Array<string | null> = [null, ...term.options];

  useEffect(() => {
    if (!pop.open) return;
    const list = listRef.current;
    (list?.querySelector<HTMLElement>('[aria-selected="true"]') ?? list?.querySelector<HTMLElement>('[role="option"]'))?.focus();
  }, [pop.open]);

  const onListKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Tab") {
      pop.close();
      return;
    }
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step === 0 && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const items = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []);
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : Math.min(items.length - 1, Math.max(0, at + step));
    items[next]?.focus();
  };

  return (
    <div ref={pop.rootRef} className={s.term}>
      <button
        ref={pop.buttonRef}
        type="button"
        className={s.termBtn}
        aria-haspopup="listbox"
        aria-expanded={pop.open}
        aria-controls={listId}
        onClick={() => pop.setOpen(!pop.open)}
      >
        <span className="visually-hidden">학기 </span>
        <span className={s.termLabel}>{term.current ?? ALL_TERMS}</span>
        <ChevronDownIcon />
      </button>
      <div ref={listRef} id={listId} className={cx(s.pop, s.termList)} role="listbox" aria-label="학기" hidden={!pop.open} onKeyDown={onListKeyDown}>
        {options.map((option) => {
          const selected = option === term.current;
          return (
            <button
              key={option ?? "all"}
              type="button"
              role="option"
              aria-selected={selected}
              className={s.option}
              tabIndex={selected ? 0 : -1}
              onClick={() => {
                term.onTerm(option);
                pop.close(true);
              }}
            >
              <span className={s.optionLabel}>{option ?? ALL_TERMS}</span>
              {selected && <CheckIcon />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * 메뉴에서 지금 항목(`aria-current="page"`) 뒤에 깔리는 흰 판. 항목이 바뀌면 그 자리로 미끄러진다.
 * 위치는 그려진 뒤에 재서 CSS 변수로 넘긴다(지금 항목이 없거나 접힌 과목 안에 있으면 숨긴다).
 * 과목을 접고 펴는 동안에는 안쪽 내용의 높이가 바뀔 때마다 다시 재서 따라간다.
 */
function useActiveIndicator(deps: unknown) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = ref.current;
    if (!nav) return;
    const place = () => {
      // 수업 화면이나 그 수업의 과제를 보고 있으면 흰 판은 그 과목 묶음 전체(머리 줄 + 펼친 과제 목록)를 덮는다.
      // 수업에서 과제로 들어가도 판은 그대로다(과제 줄로 줄어들지 않는다): 고른 과제는 판 안에서 파란 줄로 알린다.
      const on = nav.querySelector<HTMLElement>("[data-plate]") ?? nav.querySelector<HTMLElement>('[aria-current="page"]');
      if (!on || on.closest("[hidden]")) {
        nav.style.setProperty("--ind-o", "0");
        return;
      }
      const a = on.getBoundingClientRect();
      const b = nav.getBoundingClientRect();
      nav.style.setProperty("--ind-y", `${a.top - b.top + nav.scrollTop}px`);
      nav.style.setProperty("--ind-h", `${a.height}px`);
      nav.style.setProperty("--ind-o", "1");
    };
    place();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    ro?.observe(nav);
    const inner = nav.querySelector<HTMLElement>("[data-nav-inner]");
    if (inner) ro?.observe(inner);
    return () => ro?.disconnect();
  }, [deps]);
  return ref;
}

/**
 * 메뉴가 넘칠 때 위·아래 가장자리를 옅게 흐려 "목록이 더 있다"를 알린다(스크롤바는 평소 숨어 있다).
 * 다시 그리지 않고 data 속성(data-more-above·data-more-below)만 바꾼다. 과목을 접고 펴는 동안에도 높이를 따라간다.
 */
function useScrollEdges(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const edges = () => {
      el.toggleAttribute("data-more-above", el.scrollTop > 2);
      el.toggleAttribute("data-more-below", el.scrollTop + el.clientHeight < el.scrollHeight - 2);
    };
    edges();
    el.addEventListener("scroll", edges, { passive: true });
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(edges);
    ro?.observe(el);
    const inner = el.querySelector<HTMLElement>("[data-nav-inner]");
    if (inner) ro?.observe(inner);
    return () => {
      el.removeEventListener("scroll", edges);
      ro?.disconnect();
    };
  }, [ref]);
}

/**
 * 새 과목 이름을 목록 안에서 바로 적는 칸. Enter면 그 이름으로 첫 과제를 만들러 가고, Esc면 닫는다.
 * 빈 채로 다른 곳을 누르면 닫고, 적던 글이 있으면 지우지 않고 남겨 둔다.
 */
function NewCourseInput({ onDone }: { onDone: (course: string | null) => void }) {
  const [value, setValue] = useState("");
  const hintId = useId();
  return (
    <form
      className={s.newCourse}
      onSubmit={(e) => {
        e.preventDefault();
        onDone(value.trim() || null);
      }}
    >
      <span className={s.newCourseField}>
        <FolderPlusIcon />
        <input
          autoFocus
          className={s.newCourseInput}
          value={value}
          maxLength={LIMITS.course}
          placeholder="새 과목 이름"
          aria-label="새 과목 이름"
          aria-describedby={hintId}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            // 서랍 안이어도 이 칸만 닫는다(서랍은 남는다).
            e.preventDefault();
            e.stopPropagation();
            onDone(null);
          }}
          onBlur={() => {
            if (!value.trim()) onDone(null);
          }}
        />
      </span>
      <span id={hintId} className={s.newCourseHint}>
        Enter로 첫 과제를 만들어요
      </span>
    </form>
  );
}

/** 사이드바와 서랍이 함께 쓰는 내용. onDone: 항목을 고르면 부른다(서랍을 닫는 데 쓴다). test: 서랍에서만 넘긴다(넓은 화면의 "테스트"는 헤더에 있다). */
function SideContent({
  sidebar,
  folds,
  test,
  onDone,
  onClose,
  onCollapse,
}: {
  sidebar: AppShellSidebar;
  folds: Folds;
  test?: AppShellTest;
  onDone?: () => void;
  onClose?: () => void;
  /** 심사 화면에서 펼친 사이드바를 다시 접는다(로고 줄 오른쪽의 «). */
  onCollapse?: () => void;
}) {
  const idBase = useId();
  const done = () => onDone?.();
  const { name, dept, school } = sidebar.professor;
  const org = [dept, school].filter(Boolean).join(" · ");
  const pick = (id: string | null) => {
    sidebar.onPick(id);
    done();
  };
  const currentKey = sidebar.home.current ? "home" : (sidebar.current ?? sidebar.openCourse ?? "");
  const shape = sidebar.courses.map((c) => c.items.length).join(",");
  const [adding, setAdding] = useState(false);
  const navRef = useActiveIndicator(`${currentKey}|${shape}|${sidebar.term.current}|${folds.folded.join("/")}|${adding}`);
  useScrollEdges(navRef);
  const { done: judged, total } = sidebar.progress;
  const newAssignment = (course?: string) => {
    sidebar.onNewAssignment(course);
    done();
  };
  const addCourseRef = useRef<HTMLButtonElement>(null);
  const finishCourse = (course: string | null) => {
    setAdding(false);
    if (course) {
      sidebar.onNewCourse(course);
      done();
      return;
    }
    addCourseRef.current?.focus();
  };
  return (
    <div className={s.content}>
      <div className={s.head}>
        <Link to="/" className={s.brand} onClick={done}>
          <LogoLockup height={30} />
        </Link>
        {onCollapse && (
          <button type="button" className={s.collapse} aria-label="메뉴 접기" title="메뉴 접기" onClick={onCollapse}>
            <BackIcon />
          </button>
        )}
        {onClose && (
          <button type="button" className={s.close} onClick={onClose}>
            닫기
          </button>
        )}
      </div>

      <nav ref={navRef} className={s.nav} aria-label="메뉴">
        <span className={s.indicator} aria-hidden />
        {/* 흰 판이 따라갈 수 있게 안쪽 높이를 잰다(과목을 접고 펴면 이 높이가 바뀐다). */}
        <div data-nav-inner>
          {/* "현황"은 묶음 이름 없이 맨 위에 혼자. 그 아래는 과목 폴더뿐이다. */}
          <ul className={s.list}>
            <li>
              <button
                type="button"
                className={cx(s.link, sidebar.home.current && s.linkOn)}
                aria-current={sidebar.home.current ? "page" : undefined}
                onClick={() => {
                  sidebar.home.onClick();
                  done();
                }}
              >
                <HomeIcon />
                <span className={s.linkLabel}>현황</span>
              </button>
            </li>
          </ul>

          {/* "과목" 머리 줄: 오른쪽 끝의 버튼으로 과목을 더한다(목록 맨 위에 이름 칸이 열린다). */}
          <div className={s.cap}>
            <span>과목</span>
            <button
              ref={addCourseRef}
              type="button"
              className={s.capAdd}
              aria-label="과목 추가"
              title="과목 추가"
              aria-expanded={adding}
              onClick={() => setAdding(true)}
            >
              <FolderPlusIcon />
            </button>
          </div>
          {adding && <NewCourseInput onDone={finishCourse} />}
          {/* 과목 = 폴더: 머리 줄을 눌러 접고 편다(한 번에 한 과목만 펴진다). 줄에 올리면 끝에 +가 보이고, 누르면 그 과목에 과제를 만든다. */}
          {sidebar.courses.map((c, ci) => {
            const headId = `${idBase}-c${ci}`;
            const listId = `${idBase}-l${ci}`;
            const isFolded = folds.folded.includes(c.course);
            // 지금 보는 과제가 이 과목에 있으면 머리 줄이 진해진다(펴 있어도). 접혀서 과제가 안 보일 때는 data-current로도 알린다.
            const inCurrent = folds.currentCourse === c.course;
            const holdsCurrent = isFolded && inCurrent;
            const onCourse = sidebar.onCourse;
            const courseOpen = sidebar.openCourse === c.course;
            // 지금 자리인 과목: 그 수업 화면을 보고 있거나, 그 수업의 과제를 보고 있다. 흰 판이 이 묶음 전체를 덮는다.
            const active = courseOpen || inCurrent;
            return (
              <div key={`${c.course}-${ci}`} className={s.group} data-plate={active ? "" : undefined}>
                <div className={s.courseRow}>
                  {onCourse ? (
                    // 수업 화면이 있으면: 이름은 수업 화면으로 가고, 접고 펴기는 화살표만 맡는다.
                    <>
                      <button
                        type="button"
                        className={s.courseFold}
                        aria-expanded={!isFolded}
                        aria-controls={listId}
                        aria-label={`${c.course} 과제 ${isFolded ? "펴기" : "접기"}`}
                        onClick={() => folds.toggle(c.course)}
                      >
                        <ChevronDownIcon />
                      </button>
                      <button
                        type="button"
                        id={headId}
                        className={cx(s.course, s.courseName, active && s.courseOn)}
                        aria-current={courseOpen ? "page" : undefined}
                        data-current={holdsCurrent ? "" : undefined}
                        onMouseEnter={titleIfClipped(c.course)}
                        onClick={() => {
                          onCourse(c.course);
                          done();
                        }}
                      >
                        <span className={s.courseLabel} data-label>{c.course}</span>
                        {isFolded && <Count badge={foldedBadge(c.items)} />}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      id={headId}
                      className={cx(s.course, active && s.courseOn)}
                      aria-expanded={!isFolded}
                      aria-controls={listId}
                      data-current={holdsCurrent ? "" : undefined}
                      onMouseEnter={titleIfClipped(c.course)}
                      onClick={() => folds.toggle(c.course)}
                    >
                      <ChevronDownIcon />
                      <span className={s.courseLabel} data-label>{c.course}</span>
                      {isFolded && <Count badge={foldedBadge(c.items)} />}
                    </button>
                  )}
                  <button type="button" className={s.courseAdd} aria-label={`'${c.course}'에 과제 만들기`} title="이 과목에 과제 만들기" onClick={() => newAssignment(c.course)}>
                    <PlusIcon />
                  </button>
                </div>
                <div id={listId} className={s.fold} hidden={isFolded} data-moved={folds.moved ? "" : undefined}>
                  <ul aria-labelledby={headId} className={s.list}>
                    {c.items.map((it) => {
                      const on = sidebar.current === it.id;
                      return (
                        <li key={it.id}>
                          <button type="button" className={cx(s.link, on && s.linkOn)} aria-current={on ? "page" : undefined} onClick={() => pick(it.id)}>
                            <DocIcon />
                            <span className={s.linkLabel} title={it.title}>
                              {it.title}
                            </span>
                            <Count badge={it.badge} />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>
            );
          })}
          {/* 과목이 하나도 없으면 그 자리에서 첫 과목을 만든다(머리 줄의 버튼과 같은 일). */}
          {sidebar.courses.length === 0 && !adding && (
            <button type="button" className={s.newBtn} onClick={() => setAdding(true)}>
              <FolderPlusIcon />첫 과목 만들기
            </button>
          )}
        </div>
      </nav>

      {/* 맥락 상자: 어느 학기를 보는지, 그 학기에서 판단이 얼마나 끝났는지.
          메뉴 아래(교수 줄 위)에 둔다: 메뉴가 로고 줄 바로 밑에서 시작해야 접힌 레일의 아이콘과 같은 자리에 선다. 학기 목록은 위로 열린다. */}
      <div className={s.context}>
        <TermSelect term={sidebar.term} />
        {total > 0 && (
          <div className={s.ctxProgress}>
            <span className={s.ctxLine}>
              <span>판단 끝</span>
              <b>
                {judged}/{total}명
              </b>
            </span>
            <span className={s.ctxBar} aria-hidden>
              <i style={{ width: `${(judged / total) * 100}%` }} />
            </span>
          </div>
        )}
      </div>
      {test && <TestMenu test={test} inDrawer onGo={done} />}
      <div className={s.me}>
        <span className={s.meAvatar} aria-hidden>
          {(name || "교").slice(0, 1)}
        </span>
        <span className={s.meText}>
          <span className={s.meName}>{name || "교수 정보 없음"}</span>
          {org && (
            <span className={s.meOrg} title={org}>
              {org}
            </span>
          )}
        </span>
        <button
          type="button"
          className={s.meBtn}
          aria-label="설정"
          title="설정"
          onClick={() => {
            sidebar.onProfile();
            done();
          }}
        >
          <GearIcon />
        </button>
        <button type="button" className={s.meBtn} aria-label="로그아웃" title="로그아웃" onClick={() => sidebar.onLogout?.()}>
          <LogoutIcon />
        </button>
      </div>
    </div>
  );
}

/**
 * "테스트" 버튼과 패널. 넓은 화면은 헤더 오른쪽 끝, 좁은 화면은 서랍 맨 아래 교수 줄 위의 한 줄(패널은 위로 열린다).
 * onGo: 다른 화면으로 가는 항목을 고르면 부른다(서랍을 닫는 데 쓴다).
 */
function TestMenu({ test, inDrawer = false, onGo }: { test: AppShellTest; inDrawer?: boolean; onGo?: () => void }) {
  const pop = usePopover();
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const go = () => {
    pop.close();
    onGo?.();
  };

  useEffect(() => {
    if (pop.open) focusables(panelRef.current)[0]?.focus();
  }, [pop.open]);

  return (
    <div ref={pop.rootRef} className={cx(s.test, inDrawer && s.testInDrawer)}>
      <button
        ref={pop.buttonRef}
        type="button"
        className={inDrawer ? s.testRow : s.testBtn}
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        aria-controls={panelId}
        onClick={() => pop.setOpen(!pop.open)}
      >
        {inDrawer ? (
          <>
            <span className={s.linkLabel}>테스트</span>
            <ChevronDownIcon />
          </>
        ) : (
          "테스트"
        )}
      </button>
      <div
        ref={panelRef}
        id={panelId}
        className={cx(s.pop, s.testPanel)}
        role="dialog"
        aria-label="테스트"
        hidden={!pop.open}
        onKeyDown={(e) => {
          if (e.key === "Tab") pop.close();
        }}
      >
        <p className={s.testNote}>화면을 확인할 때만 써요</p>
        <button type="button" className={s.option} onClick={test.onSeed} disabled={test.seeding}>
          <span className={s.optionLabel}>{test.seeding ? "채우는 중…" : "예시 데이터 채우기"}</span>
        </button>
        {/* 학생이 보는 화면이라 교수 화면 자리를 차지하지 않게 새 탭으로 내보낸다. 보던 화면은 그대로 남는다. */}
        {test.startHref && (
          <Link to={test.startHref} target="_blank" rel="noopener noreferrer" className={s.option} onClick={go}>
            <span className={s.optionLabel}>학생 입장으로 응시해 보기</span>
            <span className={s.optionCount}>새 탭</span>
          </Link>
        )}
        {test.tried && test.tried.count > 0 && (
          <Link to={test.tried.href} className={s.option} onClick={go}>
            <span className={s.optionLabel}>해 본 응시 보기</span>
            <span className={s.optionCount}>{test.tried.count}</span>
          </Link>
        )}
        {test.error && (
          <p className={s.testError} role="alert">
            {test.error}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * 첫 화면(현황)이 헤더에 놓는 제목 · 부제 · 행동. 틀 안이면 헤더의 자리로 보내고, 본문에는 헤더 높이만큼의 빈칸만 남긴다.
 * title이 null이면 불러오는 중으로 보고 제목 자리만 잡아 둔다.
 */
export function ShellHead({ title, subtitle, actions }: { title: string | null; subtitle?: string; actions?: ReactNode }) {
  const slots = useContext(ShellSlotsContext);
  const head = (
    <div className={s.titles}>
      {title === null ? (
        <span className={s.titleWait} aria-busy="true" aria-label="불러오는 중이에요" />
      ) : (
        <h1 className={s.title} title={title}>
          {title}
        </h1>
      )}
      {subtitle && <p className={s.subtitle}>{subtitle}</p>}
    </div>
  );
  if (!slots)
    return (
      <header className={s.loose}>
        {head}
        {actions}
      </header>
    );
  return (
    <>
      <div className={s.spacer} data-shell-spacer aria-hidden />
      {slots.left && createPortal(head, slots.left)}
      {slots.right && actions ? createPortal(actions, slots.right) : null}
    </>
  );
}

export function AppShell({ sidebar, test, back = null, rail = false, children }: AppShellProps) {
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState<HTMLElement | null>(null);
  const [right, setRight] = useState<HTMLElement | null>(null);
  const slots: ShellSlots = useMemo(() => ({ left, right }), [left, right]);
  const wide = useMediaQuery(WIDE_QUERY);
  const menuRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);
  const drawerId = useId();
  const close = () => setOpen(false);
  const folds = useFolds(sidebar.courses, sidebar.current, sidebar.openCourse ?? null);

  // ── 레일(넓은 화면의 접힌 사이드바) ──
  // 좁은 화면에서는 사이드바가 어차피 서랍 안에 있으므로 뜻이 없다.
  const railOn = rail && wide;
  const [peek, setPeek] = useState(false);
  const focusOnPeek = useRef(false);
  const sideRef = useRef<HTMLElement>(null);
  const railRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const closeRail = (refocus = false) => {
    setPeek(false);
    if (refocus) {
      railRef.current?.focus();
      return;
    }
    // 접힌 판 안에 포커스가 남지 않게 한다(보이지 않는 칸에서 키가 눌리지 않게).
    const active = document.activeElement;
    if (active instanceof HTMLElement && panelRef.current?.contains(active)) active.blur();
  };

  // 레일이 아닌 화면으로 가면(또는 좁아지면) 펼침 상태를 지운다.
  useEffect(() => {
    if (railOn) return;
    setPeek(false);
  }, [railOn]);
  // 키보드로 펼쳤으면 판 안(지금 항목, 없으면 첫 칸)으로 포커스를 옮긴다.
  useEffect(() => {
    if (!peek || !focusOnPeek.current) return;
    focusOnPeek.current = false;
    entryTarget(panelRef.current)?.focus();
  }, [peek]);
  // 펼친 사이드바는 본문을 밀어 연 것이라 밖을 눌러도 그대로 둔다. 접는 길은 "메뉴 접기"와 Esc(포커스가 사이드바 안에 있을 때).
  const railHandlers = railOn
    ? {
        onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
          if (e.key !== "Escape" || !peek) return;
          e.preventDefault();
          closeRail(true);
        },
      }
    : {};

  // 넓은 화면이 되면 서랍은 필요 없다(사이드바가 같은 내용을 보여 준다).
  useEffect(() => {
    if (wide) setOpen(false);
  }, [wide]);

  // 열면 서랍 안(지금 항목, 없으면 첫 칸)으로 포커스, 닫으면 "메뉴" 버튼으로 돌려준다.
  // 다른 곳이 이미 포커스를 가져갔으면(예: 프로필 폼) 빼앗지 않는다.
  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      const d = drawerRef.current;
      (entryTarget(d) ?? d)?.focus();
      return;
    }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    const active = document.activeElement;
    if (!active || active === document.body) menuRef.current?.focus();
  }, [open]);

  // 열린 동안: Esc로 닫기, 포커스가 서랍 밖으로 나가면 다시 안으로, 뒤 페이지는 스크롤되지 않게.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };
    const onFocusIn = (e: FocusEvent) => {
      const d = drawerRef.current;
      if (d && e.target instanceof Node && !d.contains(e.target)) (focusables(d)[0] ?? d).focus();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [open]);

  // Tab·Shift+Tab이 서랍 끝에서 반대쪽 끝으로 돈다.
  const onDrawerKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab") return;
    const list = focusables(drawerRef.current);
    const first = list[0];
    const last = list[list.length - 1];
    if (!first || !last) {
      e.preventDefault();
      return;
    }
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === drawerRef.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const slotPair = (
    <>
      {back && (
        <Link to={back.to} className={s.back} title={`${withRo(back.label)} 돌아가기`}>
          <BackIcon />
          <span>{back.label}</span>
        </Link>
      )}
      <div ref={setLeft} className={s.headLeft} />
      <div ref={setRight} className={s.headRight} />
    </>
  );

  return (
    <div className={s.shell} data-rail={railOn ? "" : undefined} data-rail-open={railOn && peek ? "" : undefined}>
      <aside ref={sideRef} className={s.side} aria-label="메뉴" data-open={railOn && peek ? "" : undefined} {...railHandlers}>
        {railOn && (
          // 접힌 레일에 남는 심볼. 펼친 판의 로고와 같은 자리에 있어, 펼쳐도 심볼은 움직이지 않는다.
          // 올리면 심볼이 "펼치기"(») 표시로 바뀌어 누를 수 있음을 알린다.
          <button
            ref={railRef}
            type="button"
            className={s.railBtn}
            aria-label="메뉴 펼치기"
            aria-expanded={peek}
            aria-controls={panelId}
            title="메뉴 펼치기"
            tabIndex={peek ? -1 : 0}
            onClick={(e) => {
              // 키보드(Enter·Space)로 눌렀으면 판 안으로 포커스를 옮긴다. 마우스로 눌렀으면 펼치기만 한다.
              const byKey = e.detail === 0;
              focusOnPeek.current = byKey;
              setPeek(true);
            }}
          >
            <span className={s.railLogo}>
              <LogoMark size={30} />
            </span>
            <span className={s.railExpand} aria-hidden>
              <BackIcon />
            </span>
          </button>
        )}
        {railOn && !peek && (
          // 접혀 있어도 "현황"은 아이콘으로 남아 한 번에 갈 수 있다(이름은 올리면 옆에 뜬다).
          // 펼친 판의 "현황" 아이콘과 같은 자리라, 펼쳐도 아이콘은 움직이지 않는다.
          <button
            type="button"
            className={cx(s.railLink, sidebar.home.current && s.railLinkOn)}
            aria-label="현황"
            aria-current={sidebar.home.current ? "page" : undefined}
            data-tip="현황"
            onClick={sidebar.home.onClick}
          >
            <HomeIcon />
          </button>
        )}
        <div ref={panelRef} id={panelId} className={s.sidePanel} inert={railOn && !peek}>
          <SideContent sidebar={sidebar} folds={folds} onCollapse={railOn ? () => closeRail(true) : undefined} />
        </div>
      </aside>

      <div className={s.body}>
        {wide ? (
          <header className={s.top}>
            {slotPair}
            <TestMenu test={test} />
          </header>
        ) : (
          <header className={s.topNarrow}>
            <div className={s.bar}>
              <button
                ref={menuRef}
                type="button"
                className={s.menuBtn}
                aria-label="메뉴"
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-controls={open ? drawerId : undefined}
                onClick={() => setOpen(true)}
              >
                <MenuIcon />
              </button>
              <Link to="/" className={s.brand}>
                <LogoLockup height={28} />
              </Link>
            </div>
            <div className={s.sub}>{slotPair}</div>
          </header>
        )}

        <div className={s.main}>
          <ShellSlotsContext.Provider value={slots}>{children}</ShellSlotsContext.Provider>
        </div>
      </div>

      {open && (
        <div className={s.layer}>
          <div className={s.scrim} data-testid="drawer-scrim" aria-hidden onClick={close} />
          <div
            ref={drawerRef}
            id={drawerId}
            className={s.drawer}
            role="dialog"
            aria-modal="true"
            aria-label="메뉴"
            tabIndex={-1}
            onKeyDown={onDrawerKeyDown}
          >
            <SideContent sidebar={sidebar} folds={folds} test={test} onDone={close} onClose={close} />
          </div>
        </div>
      )}
    </div>
  );
}
