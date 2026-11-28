import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Outlet, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ProfessorProfile } from "@/domain/types";
import { assignmentProgress, deskStatus, parseDeskTab, resolveTerm, sidebarBadge, tabCounts, termOf, termsOf } from "@/domain/desk";
import { groupByCourse } from "@/domain/dashboard";
import { courseHref } from "@/domain/course";
import { useApi } from "@/services/ServicesContext";
import { AppShell, type AppShellBadge, type AppShellSidebar, type AppShellTest } from "@/shared/ui/AppShell";
import { Button } from "@/shared/ui";
import { CloseIcon } from "@/shared/ui/icons";
import s from "./profShell.module.css";

/** 예시 데이터를 채운 뒤 다시 읽을 쿼리. */
const SEED_KEYS = ["assignments", "map", "sessions", "profile", "course"] as const;

/** `?term=`의 "전체 학기" 값. 없으면 가장 최근 학기를 본다. */
export const TERM_ALL = "all";

/** 과제를 가로지르는 학생 목록(현황 화면의 숫자에서 연다). 이름은 뒤로 가기(`?from=`)가 쓴다. */
const STUDENT_VIEWS = [
  { key: "todo", label: "판단 남음" },
  { key: "check", label: "대면 확인 권장" },
  { key: "live", label: "응시 중" },
  { key: "review", label: "질문 검수 대기" },
] as const;

/**
 * 교수 화면 전부가 쓰는 틀(레이아웃 라우트). 사이드바에 넣을 것(교수 · 학기 · 과제 목록과 숫자)을 읽어 `AppShell`에 넘기고
 * 그 안에 지금 화면(`<Outlet />`)을 그린다. 화면들은 자기 윗줄(`TopBar`·`ShellHead`)을 이 틀의 헤더로 보낸다.
 * - 사이드바는 과목 중심이다: 맨 위 "현황" 하나와 과목 폴더(그 안의 과제). 판단 남음 같은 학생 목록(`/?f=`)은 현황 화면의 숫자에서 연다.
 * - 사이드바에서 과제를 누르면 어느 화면에 있든 첫 화면의 그 과제(`/?a=id`)로 간다.
 * - 지금 화면이 과제에 속하면(과제 화면, 그 과제 학생의 리포트) 사이드바에서 그 과제가 표시된다.
 * - 학기는 첫 화면의 `?term=`에 남는다. 다른 화면에서는 보고 있는 과제의 학기(없으면 가장 최근 학기)를 보여 준다.
 * - 뒤로 가기: 리포트는 그 과제의 학생 목록(`/?a=id#students`), 그 밖의 과제 하위 화면은 과제 화면(`/?a=id`), 과제에 속하지 않으면 현황.
 *   현황에서 연 학생 목록(`/?f=`)도 현황으로 돌아간다.
 *   주소에 `?from=check`처럼 떠나온 보기가 적혀 있으면 그 보기로 돌아간다.
 * - 리포트(심사 화면)에서는 사이드바를 접어 둔다(`rail`).
 * - 수업 이름(과목 폴더 머리)을 누르면 그 수업 화면(`/courses/:name`)으로 간다. 접고 펴기는 이름 옆 화살표만 맡는다.
 */
export function ProfShell() {
  const api = useApi();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const params = useParams();
  const [search] = useSearchParams();

  const profile = useQuery({ queryKey: ["profile"], queryFn: () => api.getProfile(), retry: 1 });
  // 첫 화면은 자기 쪽에서 더 자주 읽는다(같은 쿼리 키). 다른 화면에서는 사이드바 숫자만 느슨하게 맞춘다.
  const assignments = useQuery({ queryKey: ["assignments"], queryFn: () => api.listAssignments(), refetchInterval: 30_000 });
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: () => api.listSessions(), refetchInterval: 15_000 });
  const seed = useMutation({
    mutationFn: () => api.seedDemo(),
    onSuccess: () => {
      for (const key of SEED_KEYS) void qc.invalidateQueries({ queryKey: [key] });
    },
  });
  const [editingProfile, setEditingProfile] = useState(false);

  const all = useMemo(() => assignments.data ?? [], [assignments.data]);
  const rows = useMemo(() => sessions.data ?? [], [sessions.data]);
  const terms = useMemo(() => termsOf(all), [all]);

  // 지금 화면이 속한 과제: 첫 화면의 ?a=, 과제 화면의 주소, 리포트면 그 응시의 과제.
  const onDesk = pathname === "/";
  const fromRoute = onDesk
    ? search.get("a")
    : (params.assignmentId ?? (params.sessionId ? (rows.find((row) => row.id === params.sessionId)?.assignment_id ?? null) : null));
  const current = fromRoute ? all.find((x) => x.id === fromRoute) : undefined;
  const term = resolveTerm(onDesk ? search.get("term") : null, terms, current);

  const list = useMemo(() => (term === null ? all : all.filter((x) => termOf(x.created_at) === term)), [all, term]);
  const scoped = useMemo(() => {
    const ids = new Set(list.map((x) => x.id));
    return rows.filter((row) => row.assignment_id !== null && ids.has(row.assignment_id));
  }, [rows, list]);
  /** 첫 화면의 주소: 정렬은 들고 가고, 거르기·검색은 그 과제의 처음 모습으로 지운다. */
  const deskHref = (changes: { a?: string | null; term?: string | null; f?: string | null }) => {
    const next = new URLSearchParams();
    const keep = (key: string) => {
      const value = onDesk ? search.get(key) : null;
      if (value) next.set(key, value);
    };
    keep("sort");
    const a = "a" in changes ? changes.a : onDesk ? search.get("a") : null;
    if (a) next.set("a", a);
    const termValue = "term" in changes ? changes.term : onDesk ? search.get("term") : null;
    if (termValue) next.set("term", termValue);
    if (changes.f) next.set("f", changes.f);
    const query = next.toString();
    return query ? `/?${query}` : "/";
  };
  const goDesk = (changes: Parameters<typeof deskHref>[0]) => navigate(deskHref(changes));

  const pickTerm = (nextTerm: string | null) => {
    const value = nextTerm === null ? TERM_ALL : nextTerm === terms[0] ? null : nextTerm;
    // 보던 과제가 고른 학기에 있으면 그대로, 없으면 그 학기의 전체로 간다.
    const keepsAssignment = onDesk && current && (nextTerm === null || termOf(current.created_at) === nextTerm);
    goDesk(keepsAssignment ? { term: value } : { term: value, a: null });
  };

  // "현황"은 과제를 보고 있지 않은 첫 화면 전부(현황과 거기서 연 학생 목록)의 자리다.
  const counts = useMemo(() => tabCounts(scoped), [scoped]);
  const tab = onDesk && !current ? parseDeskTab(search.get("f")) : null;
  const judgedAll = useMemo(() => scoped.filter((row) => deskStatus(row) === "done").length, [scoped]);

  /** 과제 옆 표시: 검수 대기·판단 남은 학생 수가 먼저, 남은 것이 없고 낸 학생이 있으면 "끝"(체크), 낸 학생이 없으면 빈칸. */
  const badgeOf = (assignmentId: string): AppShellBadge | null => {
    const badge = sidebarBadge(scoped, assignmentId);
    if (badge) return badge;
    const progress = assignmentProgress(scoped, { id: assignmentId });
    return progress.completed > 0 && progress.judged === progress.completed ? { kind: "끝" } : null;
  };

  // 보기(예: 대면 확인 권장)에서 연 화면은 그 보기로 돌아간다. 주소의 from이 아는 보기일 때만 따른다.
  const fromTab = onDesk ? "all" : parseDeskTab(search.get("from"));
  const fromView = STUDENT_VIEWS.find((v) => v.key === fromTab);
  // 과제 화면(`/?a=id`)은 위쪽이 반 이해도 지도, 아래쪽이 학생 표다. 리포트에서는 보던 학생 표(#students)로,
  // 그 밖의 과제 하위 화면(루브릭 고치기·미리 보기·질문 검수)에서는 과제 화면의 처음으로 돌아간다.
  const onReport = Boolean(params.sessionId);
  const back = onDesk
    ? tab !== null && tab !== "all"
      ? { to: deskHref({ a: null, f: null }), label: "현황" }
      : null
    : fromView
      ? { to: `/?f=${fromView.key}`, label: fromView.label }
      : current
        ? onReport
          ? { to: `/?a=${encodeURIComponent(current.id)}#students`, label: "학생 목록" }
          : { to: `/?a=${encodeURIComponent(current.id)}`, label: "과제" }
        : { to: "/", label: "현황" };

  const p = profile.data;
  const groups = groupByCourse(list);
  const sidebar: AppShellSidebar = {
    professor: { name: p?.professor_name ?? "", dept: p?.department ?? "", school: p?.school ?? "" },
    term: { current: term, options: terms, onTerm: pickTerm },
    courses: groups.map((g) => ({
      course: g.course,
      items: g.assignments.map((x) => ({ id: x.id, title: x.title, badge: badgeOf(x.id) })),
    })),
    current: current?.id ?? null,
    home: { current: tab !== null, onClick: () => goDesk({ a: null, f: null }) },
    progress: { done: judgedAll, total: judgedAll + counts.todo },
    // 과목 줄의 +로 왔으면 그 과목을 채운 채로 연다. 과목을 적지 않은 과제의 묶음("과목 없음")은 채울 이름이 없다.
    onNewAssignment: (label) => {
      const course = label ? (groups.find((g) => g.course === label)?.assignments[0]?.course.trim() ?? "") : "";
      navigate(course ? `/assignments/new?course=${encodeURIComponent(course)}` : "/assignments/new");
    },
    // 과목 추가: 과목은 과제가 있어야 생기므로, 적은 이름을 채운 과제 만들기 화면으로 간다(있는 과목 이름이면 그 과목에 더해진다).
    onNewCourse: (course) => navigate(`/assignments/new?course=${encodeURIComponent(course)}`),
    onPick: (id) => goDesk({ a: id }),
    onProfile: () => setEditingProfile(true),
    // 수업 이름을 누르면 그 수업 화면(`/courses/:name`)으로. 접고 펴기는 이름 옆 화살표가 맡는다.
    onCourse: (course) => navigate(courseHref(course)),
    openCourse: pathname.startsWith("/courses/") ? (params.name ?? null) : null,
  };
  const triedRows = useMemo(() => rows.filter((row) => row.assignment_id === null), [rows]);
  const test: AppShellTest = {
    onSeed: () => seed.mutate(),
    seeding: seed.isPending,
    error: seed.isError ? "예시 데이터를 채우지 못했어요. 서버가 켜져 있는지 확인한 뒤 다시 눌러 주세요." : null,
    startHref: "/new",
    tried: triedRows.length > 0 ? { count: triedRows.length, href: "/sessions" } : null,
  };

  return (
    // 심사 화면(리포트)은 학생이 낸 종이를 넓게 봐야 하므로 사이드바를 심볼만 남기고 접는다.
    <AppShell sidebar={sidebar} test={test} back={back} rail={onReport}>
      <Outlet />
      {editingProfile && p && <ProfileDialog profile={p} onDone={() => setEditingProfile(false)} />}
    </AppShell>
  );
}

/** 교수 정보 고치기. 옛 대시보드(AssignmentsPage)의 ProfileForm과 같은 칸·문구·저장 동작을 작은 창으로 띄운다. */
function ProfileDialog({ profile, onDone }: { profile: ProfessorProfile; onDone: () => void }) {
  const api = useApi();
  const qc = useQueryClient();
  const [draft, setDraft] = useState(profile);
  const save = useMutation({
    mutationFn: () => api.putProfile(draft),
    onSuccess: (saved) => {
      qc.setQueryData(["profile"], saved);
      onDone();
    },
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDone();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onDone]);

  const field = (key: keyof ProfessorProfile, label: string, placeholder: string, first = false) => (
    <label className={s.field}>
      <span>{label}</span>
      <input
        value={draft[key]}
        maxLength={60}
        placeholder={placeholder}
        autoFocus={first}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
      />
    </label>
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <div className={s.layer}>
      <div className={s.scrim} aria-hidden onClick={onDone} />
      <form className={s.dialog} role="dialog" aria-modal="true" aria-labelledby="settings-title" onSubmit={submit}>
        <header className={s.dialogHead}>
          <h2 id="settings-title">설정</h2>
          <button type="button" className={s.dialogClose} aria-label="닫기" onClick={onDone}>
            <CloseIcon />
          </button>
        </header>
        <div className={s.dialogBody}>
          <section className={s.group}>
            <div className={s.groupHead}>
              <h3>내 정보</h3>
              <p>화면 왼쪽 아래에 보이는 이름과 소속이에요.</p>
            </div>
            <div className={s.fields}>
              {field("professor_name", "이름", "예: 김지원 교수", true)}
              {field("department", "학과", "예: 간호학과")}
              {field("school", "학교", "예: 한빛대학교")}
            </div>
          </section>
          <section className={s.group}>
            <div className={s.groupHead}>
              <h3>학기</h3>
              <p>지금 학기의 이름이에요.</p>
            </div>
            <div className={s.fields}>{field("semester", "학기 이름", "예: 2026학년도 2학기")}</div>
          </section>
        </div>
        <footer className={s.formActions}>
          {save.isError && <span className={s.inlineError}>저장하지 못했어요. 다시 눌러 주세요.</span>}
          <Button variant="ghost" size="sm" onClick={onDone}>
            취소
          </Button>
          <Button size="sm" type="submit" disabled={save.isPending}>
            {save.isPending ? "저장하는 중…" : "저장"}
          </Button>
        </footer>
      </form>
    </div>
  );
}
