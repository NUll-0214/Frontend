import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import type { Assignment } from "@/domain/types";
import {
  DESK_ORDERS,
  DESK_TABS,
  assignmentProgress,
  deskColumns,
  deskStatus,
  filterRows,
  groupRows,
  nextToJudge,
  overviewStats,
  parseDeskOrder,
  parseDeskTab,
  resolveTerm,
  sortRows,
  studentHref,
  tabCounts,
  termOf,
  termsOf,
  weakCriteria,
  type DeskGroup,
  type DeskOrder,
  type DeskTab,
} from "@/domain/desk";
import { groupByCourse } from "@/domain/dashboard";
import { useApi } from "@/services/ServicesContext";
import { useFlash, useHotkeys } from "@/shared/lib/hooks";
import { ShellHead } from "@/shared/ui/AppShell";
import { Button, Kbd, LoadError, Skeleton } from "@/shared/ui";
import { ArrowRightIcon, CheckIcon, ChecklistIcon, ChevronDownIcon, DocIcon, JudgeIcon, LiveIcon, PersonCheckIcon, PlusIcon, SearchIcon } from "@/shared/ui/icons";
import { AssignmentHome, COPY_FAIL, COPY_OK, parseAssignmentView, parseGoal, type AssignmentView } from "./AssignmentHome";
import { FilterTabs } from "./FilterTabs";
import { GradeLegend, GradeTable, LiveTable } from "./GradeTable";
import { FirstSteps, NextUp } from "./NextUp";
import { AssignmentProgressList, StatTiles, assignmentRows, type OverviewView } from "./Overview";
import { WeakCriteria } from "./WeakCriteria";
import { StudentLegend, StudentStrip } from "./StudentList";
import { reviewHref } from "@/features/assignments/overview/OverviewCard";
import { useAssignmentOverview } from "@/features/assignments/overview/useOverview";
import { SCORE_ORDER, overviewGroups } from "@/features/assignments/overview/studentGroups";
import s from "./desk.module.css";

/** URL에 남기는 값. 기본값(거르기 없음·할 일 순·빈 검색·가장 최근 학기)은 주소에서 지운다. */
type DeskParam = "a" | "f" | "q" | "sort" | "term" | "v" | "goal";

/** 현황의 "반이 어려워한 기준"에 보이는 최대 줄 수. */
const WEAK_LIMIT = 5;

/** 보기(현황의 숫자 카드에서 여는 학생 목록)마다 표 위에 한 줄: 이 목록이 무엇이고 무엇을 하면 되는지. */
const VIEW_NOTE: Partial<Record<DeskTab, string>> = {
  check: "응시 중 관찰된 사실이 여럿 겹친 학생이에요. 판단과는 따로, 직접 만나 확인해 보세요.",
  live: "응시가 끝나면 판단 남음으로 옮겨져요",
};

/**
 * 교수 첫 화면(`/`). 사이드바는 과목(그 안의 과제)만 다루고, 과제를 가로지르는 숫자와 학생 목록은 이 화면이 맡는다.
 * - 현황(`?a`·`?f` 없음, 메인 대시보드): 지금 할 일 한 줄(다음에 판단할 학생이 누구인지) → 숫자 카드 넷(낸 학생 · 응시 끝 · 판단 끝 · 대면 확인 권장)
 *   → 과제별 진행 → 반이 어려워한 기준. 처음일 때만 네 걸음 안내.
 * - 보기(`?f=todo|check|live|review`): 과제를 가로질러 그 학생들만 표로. 현황의 숫자 카드 아래 한 줄에서 연다(헤더의 뒤로 가기는 현황).
 * - 과제 하나(`?a=id`): 안쪽 탭(`AssignmentHome`). "학생" = 한 줄 요약 띠 + 학생 표(거르기 · 검색 · 정렬, 열 = 루브릭 기준).
 *   줄을 누르면 그 아래에 미리 보기가 펼쳐지고, 이름·›는 판단 화면으로 간다. 반 이해도 · 낸 과제 · QR·링크 · 루브릭은 옆 탭에 있다(`&v=`, 지도에서 고른 기준은 `&goal=`).
 * 숫자는 모두 `listSessions()` 하나에서 `domain/desk`가 계산한다. 과제마다 따로 부르지 않는다.
 * 보고 있는 맥락은 URL에 남는다: `?a=`(과제) `&f=`(거르기) `&q=`(이름) `&sort=` `&term=`(학기).
 * 사이드바·헤더·"테스트"·교수 정보는 틀(`ProfShell`)이 그린다. 이 화면은 헤더에 제목·부제·행동만 넘긴다(`ShellHead`).
 * 과제(`?a=`)와 학기(`?term=`)는 사이드바가 주소를 바꿔서 고른다.
 */
export function DeskPage() {
  const api = useApi();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { hash } = useLocation();

  const assignments = useQuery({ queryKey: ["assignments"], queryFn: () => api.listAssignments(), refetchInterval: 8000 });
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: () => api.listSessions(), refetchInterval: 5000 });
  const [copyMsg, flashCopy] = useFlash();
  const searchRef = useRef<HTMLInputElement>(null);

  const write = (changes: Partial<Record<DeskParam, string | null>>, replace = true) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace },
    );

  // ── URL → 지금 맥락 ──
  const all = useMemo(() => assignments.data ?? [], [assignments.data]);
  const byAssignment = useMemo(() => new Map(all.map((x) => [x.id, x])), [all]);
  const rawA = params.get("a") || null;
  // 없는 과제 id(지워진 과제 등)는 과제 목록을 받은 뒤 "전체"로 본다.
  const a = rawA && (assignments.data === undefined || byAssignment.has(rawA)) ? rawA : null;
  const current: Assignment | undefined = a ? byAssignment.get(a) : undefined;
  const tab = parseDeskTab(params.get("f"));
  const order = parseDeskOrder(params.get("sort"));
  const urlQ = params.get("q") ?? "";
  const view = parseAssignmentView(params.get("v"));
  const goal = parseGoal(params.get("goal"));

  // 학기: 주소에 없으면 가장 최근 학기, `all`이면 전체 학기. 다른 학기의 과제를 주소로 바로 열면 그 과제의 학기를 따른다(틀과 같은 규칙).
  const terms = useMemo(() => termsOf(all), [all]);
  const term = resolveTerm(params.get("term"), terms, current);

  const list = useMemo(() => (term === null ? all : all.filter((x) => termOf(x.created_at) === term)), [all, term]);

  // 검색 칸은 입력 중 글자(한글 조합)가 끊기지 않게 자기 값을 들고, URL에는 따라 적는다.
  // 우리가 적은 적 없는 값으로 URL이 바뀌면(뒤로 가기 등) 그 값을 받아 온다.
  const [query, setQuery] = useState(urlQ);
  const written = useRef(new Set([urlQ]));
  useEffect(() => {
    if (written.current.has(urlQ)) return;
    written.current = new Set([urlQ]);
    setQuery(urlQ);
  }, [urlQ]);
  // 사이드바에서 과제·학기를 바꾸면(주소의 검색어도 지워진다) 검색 칸도 주소의 값으로 돌린다.
  const urlQRef = useRef(urlQ);
  urlQRef.current = urlQ;
  useEffect(() => {
    written.current = new Set([urlQRef.current]);
    setQuery(urlQRef.current);
  }, [a, term]);

  const rows = useMemo(() => sessions.data ?? [], [sessions.data]);
  // 이 학기 과제에 낸 응시만 센다. 과제 없이 해 본 응시(학생 입장으로 응시해 보기)는 숫자에 넣지 않고 "테스트"에서 연다.
  const scoped = useMemo(() => {
    const ids = new Set(list.map((x) => x.id));
    return rows.filter((row) => row.assignment_id !== null && ids.has(row.assignment_id));
  }, [rows, list]);

  const contextRows = useMemo(() => (a ? filterRows(scoped, { a }) : scoped), [scoped, a]);
  const counts = useMemo(() => tabCounts(contextRows), [contextRows]);
  const visible = useMemo(() => sortRows(filterRows(contextRows, { f: tab, q: query }), order), [contextRows, tab, query, order]);
  const groups: DeskGroup[] = useMemo(() => {
    if (tab === "all") return groupRows(visible);
    const label = DESK_TABS.find((t) => t.tab === tab)?.label ?? "";
    return visible.length ? [{ key: tab, label, rows: visible }] : [];
  }, [visible, tab]);

  // 다음에 판단할 학생: 표와 같은 할 일 순의 첫 "판단 남음" 학생. 교수 판단이 아직 하나도 없으면 버튼은 "판단 시작하기".
  const next = useMemo(() => nextToJudge(contextRows), [contextRows]);
  const continueHref = next ? studentHref(next) : null;
  const started = useMemo(() => contextRows.some((row) => row.reviewed_count > 0), [contextRows]);
  const goLabel = started ? "이어서 판단하기" : "판단 시작하기";
  // 표의 열: 과제를 보고 있으면 그 과제의 루브릭 기준, 보기면 질문 순서.
  const columns = useMemo(() => deskColumns(current, contextRows), [current, contextRows]);
  const viewColumns = useMemo(() => deskColumns(null, visible), [visible]);

  // ── 과제 한눈에(프론트 이슈 #24): 있으면 학생 표에 "학생이 한 말"·점수·직접 볼 답과 할 일 순 묶음·점수순이 더해진다. 없으면 지금 표 그대로. ──
  const overviewQ = useAssignmentOverview(current?.id, view === "students");
  const ov = current ? overviewQ.data : undefined;
  const scoreOn = Boolean(ov) && params.get("sort") === SCORE_ORDER.order;
  const ovStudents = useMemo(() => (ov ? new Map(ov.students.map((st) => [st.session_id, st])) : null), [ov]);
  const tableOverview = useMemo(
    () => (ov && ovStudents ? { students: ovStudents, weights: new Map(ov.criteria.map((c) => [c.index, c.weight])), rank: scoreOn } : undefined),
    [ov, ovStudents, scoreOn],
  );
  const ovGroups = useMemo(
    () => (ov && ovStudents && current ? overviewGroups({ rows: visible, students: ovStudents, overview: ov, order: scoreOn ? "score" : order, tab, assignmentId: current.id }) : null),
    [ov, ovStudents, current, visible, scoreOn, order, tab],
  );
  const orderOptions = ov ? [DESK_ORDERS[0]!, SCORE_ORDER, ...DESK_ORDERS.slice(1)] : DESK_ORDERS;

  // ── 현황 ──
  const weak = useMemo(() => weakCriteria(list, scoped, WEAK_LIMIT), [list, scoped]);
  const firstReview = useMemo(() => sortRows(scoped.filter((row) => deskStatus(row) === "review"), "todo")[0] ?? null, [scoped]);
  const stats = useMemo(() => overviewStats(scoped), [scoped]);
  // 과제별 진행: 사이드바와 같은 순서(과목 묶음 순)로 한 줄씩.
  const progressRows = useMemo(() => assignmentRows(groupByCourse(list).flatMap((g) => g.assignments), scoped), [list, scoped]);
  /** 링크를 보낼 과제: 가장 최근에 만든 과제. */
  const newest = useMemo(() => [...list].sort((x, y) => y.created_at.localeCompare(x.created_at))[0], [list]);

  // ── 바꾸기 ──
  const resetQuery = () => {
    written.current.add("");
    setQuery("");
  };
  const pickTab = (nextTab: DeskTab) => write({ f: nextTab === "all" ? null : nextTab });
  const changeQuery = (nextQ: string) => {
    setQuery(nextQ);
    written.current.add(nextQ);
    write({ q: nextQ.trim() ? nextQ : null });
  };
  const changeOrder = (nextOrder: DeskOrder) => write({ sort: nextOrder === "todo" ? null : nextOrder });
  /** 과제 화면의 탭을 바꾼다. 탭은 뒤로 가기로 되돌아갈 수 있게 주소 기록에 남긴다. 기준(goal)은 주면 바꾸고, 안 주면 그대로 둔다. */
  const changeView = (nextView: AssignmentView, nextGoal?: number | null) =>
    write({ v: nextView === "students" ? null : nextView, ...(nextGoal === undefined ? {} : { goal: nextGoal === null ? null : String(nextGoal) }) }, false);
  const showAll = () => {
    resetQuery();
    write({ f: null, q: null });
  };

  /** 숫자 카드가 여는 학생 목록의 주소: 정렬·학기는 그대로 들고 간다. 카드 링크는 모두 여기서 정한다. */
  const viewHref = (f: OverviewView) => {
    const nextParams = new URLSearchParams();
    nextParams.set("f", f);
    for (const key of ["sort", "term"] as const) {
      const value = params.get(key);
      if (value) nextParams.set(key, value);
    }
    return `/?${nextParams.toString()}`;
  };

  /** 과제 카드가 가는 주소: 정렬·보기·학기는 그대로 들고 간다. */
  const assignmentHref = (id: string) => {
    const nextParams = new URLSearchParams();
    nextParams.set("a", id);
    for (const key of ["sort", "term"] as const) {
      const value = params.get(key);
      if (value) nextParams.set(key, value);
    }
    return `/?${nextParams.toString()}`;
  };

  const copyLink = (x: Assignment) => {
    // 클립보드를 쓸 수 없는 곳(https가 아닌 주소 등)에서도 조용히 넘어가지 않고 못 했다고 알린다.
    const write = navigator.clipboard ? navigator.clipboard.writeText(`${window.location.origin}${x.join_path}`) : Promise.reject(new Error("no clipboard"));
    void write.then(() => flashCopy(COPY_OK)).catch(() => flashCopy(COPY_FAIL));
  };

  // 단축키: / 검색(과제 화면에서만, 입력 중에는 무시).
  useHotkeys(
    {
      "/": () => searchRef.current?.focus(),
    },
    Boolean(current),
  );

  // 판단 화면에서 "학생 목록"으로 돌아오면(`#students`) 학생 표가 바로 보이게 한다. 들어올 때 한 번만.
  const studentsReady = Boolean(current) && sessions.data !== undefined && view === "students";
  const jumped = useRef(false);
  useEffect(() => {
    if (jumped.current || hash !== "#students" || !studentsReady) return;
    jumped.current = true;
    document.getElementById("students")?.scrollIntoView?.({ block: "start" });
  }, [hash, studentsReady]);

  // ── 헤더에 넘길 제목·부제 ──
  const loadFailed = (sessions.isError && !sessions.data) || (assignments.isError && !assignments.data);
  const loading = sessions.isPending || assignments.isPending;

  let title: string | null;
  let subtitle: string | undefined;
  if (rawA && assignments.isPending) {
    title = null;
  } else if (current) {
    // 제출 = 과제를 낸 학생(응시 수), 응시 끝 = 그 가운데 구술을 끝낸 학생.
    const progress = sessions.data ? assignmentProgress(rows, current) : current.stats;
    title = current.title;
    subtitle = [current.course.trim(), `제출 ${progress.students}명`, `응시 끝 ${progress.completed}명`].filter(Boolean).join(" · ");
  } else {
    // 숫자 카드의 줄과 같은 이름으로 적는다. 현황은 제목만.
    title = tab === "all" ? "현황" : (DESK_TABS.find((t) => t.tab === tab)?.label ?? "현황");
    subtitle = loading || loadFailed || tab === "all" ? undefined : `학생 ${visible.length}명`;
  }
  const viewLabel = DESK_TABS.find((t) => t.tab === tab)?.label ?? "";
  const assignmentTitle = (row: { assignment_id: string | null }) => (row.assignment_id ? byAssignment.get(row.assignment_id)?.title : undefined);

  // ── 본문 ──
  let body: ReactNode;
  if (loadFailed) {
    body = (
      <LoadError
        error={sessions.error ?? assignments.error}
        onRetry={() => {
          void sessions.refetch();
          void assignments.refetch();
        }}
      />
    );
  } else if (loading) {
    body = <DeskSkeleton table={Boolean(rawA) || tab !== "all"} />;
  } else if (current) {
    // 학생 표: "학생" 탭에 놓인다.
    const students = (
          <>
            {ov && (
              <StudentStrip
                judged={ov.counts.reviewed}
                total={ov.counts.completed}
                look={ov.attention.look}
                check={counts.check}
                firstLookHref={ov.attention.first ? reviewHref(ov.attention.first.session_id, ov.attention.first.question_id) : null}
                onTodo={() => write({ f: "todo" })}
                onLook={() => write({ f: null, sort: null })}
                onCheck={() => write({ f: "check" })}
              />
            )}
            <div className={s.toolbar}>
              <FilterTabs counts={counts} total={contextRows.length} selected={tab} onSelect={pickTab} />
              <label className={s.search}>
                <SearchIcon />
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  placeholder="이름 검색"
                  aria-label="이름 검색"
                  onChange={(e) => changeQuery(e.target.value)}
                />
                {!query && <Kbd>/</Kbd>}
              </label>
              {/* 닫힌 모양은 사이드바의 학기 선택과 같다(옅은 면 + 아래 화살표). 목록은 기기의 것을 쓴다. */}
              <span className={s.sort}>
                <select
                  value={scoreOn ? SCORE_ORDER.order : order}
                  aria-label="정렬"
                  onChange={(e) => (e.target.value === SCORE_ORDER.order ? write({ sort: SCORE_ORDER.order }) : changeOrder(e.target.value as DeskOrder))}
                >
                  {orderOptions.map((o) => (
                    <option key={o.order} value={o.order}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <ChevronDownIcon />
              </span>
            </div>
            {visible.length === 0 ? (
              <Empty {...emptyCopy(tab, query)}>
                <Button variant="secondary" size="sm" onClick={showAll}>
                  전체 학생 보기
                </Button>
              </Empty>
            ) : (
              // 거르기·보기가 바뀌면 새로 그려져 살짝 떠오른다(5초마다 다시 읽을 때는 그대로 있다).
              // 범례는 폭에 따라 줄이 바뀌지 않게 늘 표 바로 위 한 줄에 둔다(응시 중만 볼 때는 판정이 없어 뺀다).
              // 과제 한눈에가 있으면 한 줄 표이고 범례는 표 아래 한 줄(교수님 판단 / AI 제안 / 임시 점수).
              <div key={tab} className={`${s.section} ${s.fade}`}>
                {tab === "live" ? (
                  <LiveTable rows={visible} label={`${current.title} 응시 중 학생 표`} />
                ) : (
                  <>
                    {!tableOverview && (
                      <div className={s.viewBar}>
                        <GradeLegend />
                      </div>
                    )}
                    <GradeTable
                      dense
                      groups={ovGroups ?? groups}
                      columns={columns}
                      distributionRows={contextRows}
                      label={`${current.title} 학생 표`}
                      overview={tableOverview}
                    />
                    {tableOverview && <StudentLegend />}
                  </>
                )}
              </div>
            )}
          </>
    );
    body = (
      <AssignmentHome
        assignment={current}
        view={view}
        onView={changeView}
        goal={goal}
        onGoal={(next) => write({ goal: next === null ? null : String(next) })}
        studentCount={contextRows.length}
        reviewCount={counts.review}
        students={students}
        copyMessage={copyMsg}
        onCopy={() => copyLink(current)}
      />
    );
  } else if (list.length === 0) {
    body = (
      <Empty icon={<DocIcon />} text="과제를 만들면 학생이 말로 설명하고, 교수님이 근거를 보고 판단해요" extra={<FirstSteps now={0} />}>
        <Button size="sm" onClick={() => navigate("/assignments/new")}>
          새 과제 만들기
        </Button>
      </Empty>
    );
  } else if (tab !== "all") {
    // 현황에서 연 "판단 남음"·"대면 확인 권장" 등: 과제를 가로질러 그 학생들만 표로. 제목과 인원은 헤더에 있다.
    const note = VIEW_NOTE[tab];
    const legend = tab === "todo" || tab === "check";
    body =
      visible.length === 0 ? (
        <Empty {...emptyCopy(tab, query)}>
          <Button variant="secondary" size="sm" onClick={showAll}>
            현황으로 가기
          </Button>
        </Empty>
      ) : (
        <section key={tab} className={`${s.section} ${s.fade}`} aria-label={`${viewLabel} 학생`}>
          {(note || legend) && (
            <div className={s.viewBar}>
              {note && <p className={s.viewNote}>{note}</p>}
              {legend && <GradeLegend />}
            </div>
          )}
          {tab === "live" ? (
            <LiveTable rows={visible} assignmentTitle={assignmentTitle} label={`${viewLabel} 학생 표`} />
          ) : (
            <GradeTable groups={groups} columns={viewColumns} assignmentTitle={assignmentTitle} label={`${viewLabel} 학생 표`} />
          )}
        </section>
      );
  } else {
    body = (
      <>
        {/* 이슈 #29: 숫자 카드 → 다음 판단 한 줄 → 반이 어려워한 기준 → 과제별 진행 */}
        <StatTiles stats={stats} hrefOf={viewHref} />
        <NextUp
          review={{ count: counts.review, href: firstReview ? studentHref(firstReview) : null }}
          next={next && continueHref ? { row: next, href: continueHref, assignmentTitle: assignmentTitle(next) } : null}
          started={started}
          invite={scoped.length === 0 && newest ? { assignmentTitle: newest.title, action: <CopyLinkButton message={copyMsg} onCopy={() => copyLink(newest)} /> } : null}
          live={counts.live}
        />
        <WeakCriteria items={weak} hrefOf={assignmentHref} />
        <AssignmentProgressList items={progressRows} hrefOf={assignmentHref} />
      </>
    );
  }

  // 헤더의 "이어서 판단하기": 과제 화면과 판단 남음 보기에서만. 현황은 본문에 같은 버튼이 있고, 다른 보기는 판단하는 자리가 아니다.
  const headGo = (current || tab === "todo") && next && continueHref ? { href: continueHref, name: next.student_name } : null;
  // 헤더의 "새 과제 만들기": 현황에서만. 본문의 주 행동(이어서 판단하기)과 겹치지 않게 테두리 버튼으로 둔다.
  // 과제가 하나도 없을 때는 본문의 빈 화면에 같은 버튼이 있어 두지 않는다.
  const headNew = !current && tab === "all" && !loading && !loadFailed && list.length > 0;

  return (
    <>
      <ShellHead
        title={title}
        subtitle={subtitle}
        actions={
          <>
            {/* 과제 화면의 헤더에는 주 행동 하나만 둔다. 링크·QR·루브릭은 본문의 탭에 있다. */}
            {headGo && (
              <Link to={headGo.href} className={s.headGo} title={`다음 판단 · ${headGo.name}`}>
                {goLabel}
                <ArrowRightIcon />
              </Link>
            )}
            {headNew && (
              <Link to="/assignments/new" className={s.quietBtn}>
                <PlusIcon />새 과제 만들기
              </Link>
            )}
          </>
        }
      />
      <main className={s.desk}>{body}</main>
      {/* 복사 결과는 버튼 글자가 바뀌어 보이고, 화면 읽기 프로그램에는 여기서 한 번 읽힌다. */}
      <p className="visually-hidden" role="status" aria-live="polite">
        {copyMsg}
      </p>
    </>
  );
}

/** "학생 링크 복사" 버튼. 누르면 잠깐 버튼 글자가 결과로 바뀐다(자리를 따로 잡지 않는다). */
function CopyLinkButton({ message, onCopy, className }: { message: string | null; onCopy: () => void; className?: string }) {
  return (
    <button type="button" className={className ? `${s.quietBtn} ${className}` : s.quietBtn} onClick={onCopy} data-state={message === null ? undefined : message === COPY_OK ? "ok" : "fail"}>
      {message === null ? (
        "학생 링크 복사"
      ) : (
        <>
          {message === COPY_OK && <CheckIcon />}
          {message}
        </>
      )}
    </button>
  );
}

/** 빈 화면에 쓸 그림·한 문장·설명. 무엇이 없는지와 언제 생기는지를 말한다. */
function emptyCopy(tab: DeskTab, query: string): { icon: ReactNode; text: string; hint: string } {
  if (query.trim()) return { icon: <SearchIcon />, text: `"${query.trim()}"와 맞는 학생이 없어요`, hint: "이름의 일부만 적어도 찾을 수 있어요." };
  switch (tab) {
    case "todo":
      return { icon: <JudgeIcon />, text: "판단이 남은 학생이 없어요", hint: "응시를 끝낸 학생이 생기면 여기에 모여요." };
    case "check":
      return { icon: <PersonCheckIcon />, text: "대면 확인을 권하는 학생이 없어요", hint: "응시 중 관찰된 사실이 여럿 겹친 학생만 여기에 나타나요." };
    case "live":
      return { icon: <LiveIcon />, text: "지금 응시 중인 학생이 없어요", hint: "학생이 응시를 시작하면 여기에서 진행을 볼 수 있어요." };
    case "review":
      return { icon: <ChecklistIcon />, text: "검수를 기다리는 질문이 없어요", hint: "과제를 만들 때 검수 후 응시를 고르면, 학생에게 나갈 질문을 여기서 먼저 볼 수 있어요." };
    default:
      return { icon: <DocIcon />, text: "해당하는 학생이 없어요", hint: "" };
  }
}

/** 빈 화면: 화면 가운데에 그림 · 한 문장 · 설명 한 줄(또는 네 걸음) · 행동 하나. */
function Empty({ icon, text, hint, extra, children }: { icon: ReactNode; text: string; hint?: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <div className={s.empty}>
      <span className={s.emptyIcon} aria-hidden>
        {icon}
      </span>
      <p className={s.emptyText}>{text}</p>
      {hint && <p className={s.emptyHint}>{hint}</p>}
      {extra && <div className={s.emptyExtra}>{extra}</div>}
      <div className={s.emptyAction}>{children}</div>
    </div>
  );
}

/** 불러오는 중: 곧 그려질 구성대로 자리를 잡는다. 현황 = 할 일 한 줄 + 기준 5줄, 과제·보기 = 도구 줄 + 표. */
function DeskSkeleton({ table }: { table: boolean }) {
  if (table)
    return (
      <div className={s.skeleton} aria-busy="true" aria-label="불러오는 중이에요">
        <Skeleton h={38} w="min(560px, 100%)" r={10} />
        <div className={s.skelBox}>
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <div key={i} className={s.skelLine}>
              <Skeleton h={14} w={96} r={6} />
              <Skeleton h={14} w="min(46%, 520px)" r={6} />
            </div>
          ))}
        </div>
      </div>
    );
  return (
    <div className={s.skeleton} aria-busy="true" aria-label="불러오는 중이에요">
      <Skeleton h={72} r={12} />
      <div className={s.skelSection}>
        <Skeleton h={14} w={132} r={6} />
        <div className={s.skelBox}>
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className={s.skelRow}>
              <Skeleton h={14} w="min(38%, 420px)" r={6} />
              <Skeleton h={8} w="min(24%, 300px)" r={4} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
