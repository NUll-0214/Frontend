import { useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Assignment, ClassMap, ProfessorProfile } from "@/domain/types";
import {
  ACTIVITY_LABEL,
  CARD_STATUS_LABEL,
  cardStatus,
  formatToday,
  groupByCourse,
  recentActivity,
  relativeTime,
  schoolInitial,
  todayTodo,
  weakSpots,
  type Activity,
  type CourseGroup,
  type TodayTodo,
} from "@/domain/dashboard";
import { EXAM_PRESET_LABEL, examPresetOf } from "@/domain/examPreset";
import { useApi } from "@/services/ServicesContext";
import { cx } from "@/shared/lib/cx";
import { Button, ErrorState, Skeleton, TopBar } from "@/shared/ui";
import { weakestGoal } from "./ClassMapView";
import s from "./dashboard.module.css";

/**
 * 교수 첫 화면(대시보드). 위에서 아래로: 누구의 화면인지(학교·학과·교수·학기) → 오늘 할 일 →
 * 과목별 과제 카드 → (옆) 반 전체가 어려워한 곳·최근 제출.
 */
export function AssignmentsPage() {
  const api = useApi();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const profile = useQuery({ queryKey: ["profile"], queryFn: () => api.getProfile(), retry: 1 });
  const list = useQuery({ queryKey: ["assignments"], queryFn: () => api.listAssignments(), refetchInterval: 8000 });
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: () => api.listSessions(), refetchInterval: 8000 });
  const maps = useQueries({
    queries: (list.data ?? []).map((a) => ({ queryKey: ["map", a.id], queryFn: () => api.getClassMap(a.id), staleTime: 5000 })),
  });
  const mapById = new Map<string, ClassMap>();
  for (const m of maps) if (m.data) mapById.set(m.data.assignment_id, m.data);

  const seed = useMutation({
    mutationFn: () => api.seedDemo(),
    onSuccess: () => {
      for (const key of ["assignments", "map", "sessions", "profile"]) void qc.invalidateQueries({ queryKey: [key] });
    },
  });

  const assignments = list.data ?? [];
  const todo = todayTodo(assignments, sessions.data ?? []);
  const groups = groupByCourse(assignments);
  const spots = weakSpots(
    assignments,
    maps.map((m) => m.data),
  );
  const feed = recentActivity(sessions.data ?? [], assignments);
  const ready = !list.isPending && !sessions.isPending;

  return (
    <div className={s.page}>
      <TopBar crumb={<span>현황</span>} />
      <main className={s.wrap}>
        <ProfileBand
          profile={profile.data}
          loading={profile.isPending}
          seeding={seed.isPending}
          seeded={seed.isSuccess}
          onSeed={() => seed.mutate()}
          onNew={() => navigate("/assignments/new")}
        />
        {seed.isError && (
          <p className={s.inlineError} role="alert">
            시연 데이터를 불러오지 못했어요. 서버가 켜져 있는지 확인한 뒤 다시 눌러 주세요.
          </p>
        )}

        {list.isError ? (
          <ErrorState
            title="과제를 불러오지 못했어요"
            message="서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요."
            action={<Button onClick={() => void list.refetch()}>다시 시도</Button>}
          />
        ) : (
          <>
            <TodoRow todo={todo} loading={!ready} />
            <div className={s.grid}>
              <section className={s.main} aria-labelledby="courses-title">
                <header className={s.sectionHead}>
                  <h2 id="courses-title">강의</h2>
                  {ready && assignments.length > 0 && (
                    <p>
                      과목 {groups.length}개 · 과제 {assignments.length}개
                    </p>
                  )}
                </header>
                {!ready ? (
                  <CoursesSkeleton />
                ) : assignments.length === 0 ? (
                  <EmptyCourses seeding={seed.isPending} onSeed={() => seed.mutate()} onNew={() => navigate("/assignments/new")} />
                ) : (
                  <div className={s.courses}>
                    {groups.map((g) => (
                      <CourseBlock key={g.course} group={g} mapById={mapById} />
                    ))}
                  </div>
                )}
                <p className={s.footLinks}>
                  <Link to="/sessions">모든 응시 한눈에 보기</Link>
                  <Link to="/new">학생 한 명으로 빠르게 해 보기</Link>
                </p>
              </section>

              <aside className={s.side} aria-label="반 전체 요약">
                <WeakSpotsPanel spots={spots} loading={!ready || maps.some((m) => m.isPending)} hasAssignments={assignments.length > 0} />
                <RecentPanel feed={feed} loading={!ready} />
              </aside>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

// ── 머리띠 ───────────────────────────────────────────────

function ProfileBand({
  profile,
  loading,
  seeding,
  seeded,
  onSeed,
  onNew,
}: {
  profile?: ProfessorProfile;
  loading: boolean;
  seeding: boolean;
  seeded: boolean;
  onSeed: () => void;
  onNew: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const school = profile?.school ?? "";
  const org = [school, profile?.department].filter(Boolean).join(" · ");
  const name = profile?.professor_name ?? "";

  return (
    <header className={s.band}>
      <div className={s.identity}>
        <span className={s.mark} aria-hidden>
          {schoolInitial(school)}
        </span>
        <div className={s.who}>
          {loading ? (
            <>
              <Skeleton h={14} w={180} />
              <Skeleton h={28} w={300} r={12} />
              <Skeleton h={14} w={220} />
            </>
          ) : (
            <>
              <p className={s.org}>
                {org || "학교 정보를 아직 넣지 않았어요"}
                <button type="button" className={s.editLink} onClick={() => setEditing((v) => !v)} aria-expanded={editing}>
                  {editing ? "닫기" : org ? "고치기" : "넣기"}
                </button>
              </p>
              <h1 className={s.hello}>{name ? `${name}님, 오늘 볼 것을 모았어요` : "교수님, 오늘 볼 것을 모았어요"}</h1>
              <p className={s.meta}>
                {profile?.semester && <span>{profile.semester}</span>}
                <span>{formatToday()}</span>
              </p>
            </>
          )}
        </div>
      </div>
      <div className={s.bandActions}>
        <Button variant="ghost" size="sm" onClick={onSeed} disabled={seeding}>
          {seeding ? "불러오는 중…" : seeded ? "시연 데이터 새로 불러오기" : "시연 데이터 불러오기"}
        </Button>
        <Button onClick={onNew}>새 과제 만들기</Button>
      </div>
      {editing && profile && <ProfileForm profile={profile} onDone={() => setEditing(false)} />}
    </header>
  );
}

function ProfileForm({ profile, onDone }: { profile: ProfessorProfile; onDone: () => void }) {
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
  const field = (key: keyof ProfessorProfile, label: string, placeholder: string) => (
    <label className={s.field}>
      <span>{label}</span>
      <input value={draft[key]} maxLength={60} placeholder={placeholder} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
    </label>
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <form className={s.profileForm} onSubmit={submit}>
      {field("school", "학교", "예: 한빛대학교")}
      {field("department", "학과", "예: 간호학과")}
      {field("professor_name", "이름", "예: 김지원 교수")}
      {field("semester", "학기", "예: 2026학년도 2학기")}
      <div className={s.formActions}>
        {save.isError && <span className={s.inlineError}>저장하지 못했어요. 다시 눌러 주세요.</span>}
        <Button variant="ghost" size="sm" onClick={onDone}>
          취소
        </Button>
        <Button size="sm" type="submit" disabled={save.isPending}>
          {save.isPending ? "저장하는 중…" : "저장"}
        </Button>
      </div>
    </form>
  );
}

// ── 오늘 할 일 ──────────────────────────────────────────

function TodoRow({ todo, loading }: { todo: TodayTodo; loading: boolean }) {
  return (
    <section aria-labelledby="todo-title" className={s.todoSection}>
      <h2 id="todo-title" className={s.todoTitle}>
        오늘 할 일
      </h2>
      <ul className={s.tiles}>
        <Tile
          tone="ask"
          label="질문 검수 대기"
          count={todo.awaiting.count}
          unit="명"
          hint="나갈 질문을 보고 승인하면 학생이 바로 답해요"
          calm="검수할 질문이 없어요"
          to={todo.awaiting.assignments.length > 1 ? undefined : todo.awaiting.to}
          loading={loading}
        >
          {todo.awaiting.assignments.length > 1 && (
            <span className={s.tileLinks} id="review-list">
              {todo.awaiting.assignments.map((a) => (
                <Link key={a.id} to={`/assignments/${a.id}/review`}>
                  {a.course} {a.stats.awaiting_review}명
                </Link>
              ))}
            </span>
          )}
        </Tile>
        <Tile
          tone="partial"
          label="대면 확인 권장"
          count={todo.needsCheck.count}
          unit="명"
          hint="3분만 직접 물어보면 확실해져요"
          calm="대면 확인할 학생이 없어요"
          to={todo.needsCheck.to}
          loading={loading}
        />
        <Tile
          tone="plain"
          label="교수 판단이 남은 답변"
          count={todo.unjudged.count}
          unit="개"
          hint="AI가 '부분'·'설명 못함'으로 본 답이에요"
          calm="판단할 답이 남지 않았어요"
          to={todo.unjudged.to}
          loading={loading}
        />
        <Tile
          tone="understood"
          label="지금 응시 중"
          count={todo.inProgress.count}
          unit="명"
          hint="답이 들어오는 대로 반 지도에 채워져요"
          calm="지금 응시 중인 학생이 없어요"
          to={todo.inProgress.to}
          loading={loading}
          live
        />
      </ul>
    </section>
  );
}

function Tile({
  tone,
  label,
  count,
  unit,
  hint,
  calm,
  to,
  loading,
  live,
  children,
}: {
  tone: string;
  label: string;
  count: number;
  unit: string;
  hint: string;
  calm: string;
  to?: string;
  loading: boolean;
  live?: boolean;
  children?: ReactNode;
}) {
  const zero = !loading && count === 0;
  const body = (
    <>
      <span className={s.tileLabel}>
        {live && count > 0 && <i className={s.liveDot} aria-hidden />}
        {label}
      </span>
      {loading ? (
        <Skeleton h={40} w={72} r={10} />
      ) : (
        <span className={s.tileNum}>
          <b>{count}</b>
          <small>{unit}</small>
        </span>
      )}
      <span className={s.tileHint}>{loading ? " " : zero ? calm : hint}</span>
      {children}
      {!zero && !loading && to && (
        <span className={s.tileGo} aria-hidden>
          →
        </span>
      )}
    </>
  );
  return (
    <li>
      {to && !zero && !loading ? (
        <Link to={to} className={cx(s.tile, s.tileLink)} data-tone={tone}>
          {body}
        </Link>
      ) : (
        <div className={cx(s.tile, zero && s.tileZero)} data-tone={tone}>
          {body}
        </div>
      )}
    </li>
  );
}

// ── 강의(과목별 과제 카드) ──────────────────────────────

function CourseBlock({ group, mapById }: { group: CourseGroup; mapById: Map<string, ClassMap> }) {
  return (
    <section className={s.course} aria-label={group.course}>
      <header className={s.courseHead}>
        <h3>{group.course}</h3>
        <span>
          학생 {group.students}명{group.assignments.length > 1 && ` · 과제 ${group.assignments.length}개`}
        </span>
      </header>
      <ul className={s.cards}>
        {group.assignments.map((a) => (
          <li key={a.id}>
            <AssignmentCard a={a} map={mapById.get(a.id)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function AssignmentCard({ a, map }: { a: Assignment; map?: ClassMap }) {
  const status = cardStatus(a);
  const weak = map ? weakestGoal(map) : null;
  const weakGoal = weak === null ? undefined : map?.goals.find((g) => g.index === weak);
  const pct = a.stats.students ? a.stats.completed / a.stats.students : 0;
  const awaiting = a.stats.awaiting_review;

  return (
    <Link to={`/assignments/${a.id}`} className={s.card}>
      <span className={s.cardTop}>
        <span className={s.status} data-status={status}>
          {status === "in_progress" && <i className={s.liveDot} aria-hidden />}
          {CARD_STATUS_LABEL[status]}
        </span>
        <span className={s.examMode}>{EXAM_PRESET_LABEL[examPresetOf(a.exam_mode, a.recording)]}</span>
      </span>
      <b className={s.cardTitle}>{a.title}</b>

      <span className={s.progress}>
        <Ring pct={pct} />
        <span className={s.progressText}>
          <b>
            제출 {a.stats.completed}
            <small> / {a.stats.students}명</small>
          </b>
          <span>
            {[
              awaiting > 0 && `검수 대기 ${awaiting}명`,
              a.stats.reviewed > 0 && `교수 판단 ${a.stats.reviewed}명`,
              a.stats.needs_check > 0 && `대면 확인 권장 ${a.stats.needs_check}명`,
            ]
              .filter(Boolean)
              .join(" · ") || (a.stats.students === 0 ? "QR을 열어 학생에게 보내 주세요" : "아직 교수 판단 전이에요")}
          </span>
        </span>
      </span>

      {map && map.goals.length > 0 ? (
        <span className={s.strips} aria-label="기준별 반 전체 결과">
          {map.goals.map((g) => {
            const c = g.counts;
            const total = Math.max(1, c.understood + c.partial + c.not_explained + c.pending);
            return (
              <span key={g.index} className={cx(s.strip, weak === g.index && s.stripWeak)}>
                <span className={s.stripLabel} title={g.text}>
                  <em>{g.index + 1}</em>
                  <span>{g.text}</span>
                </span>
                <span className={s.stripBar} aria-hidden>
                  {(["understood", "partial", "not_explained", "pending"] as const).map((k) =>
                    c[k] > 0 ? <i key={k} data-tone={k === "pending" ? "plain" : k} style={{ flexGrow: c[k] / total } as CSSProperties} /> : null,
                  )}
                </span>
                <span className="visually-hidden">
                  이해함 {c.understood}명, 부분 이해 {c.partial}명, 설명 못함 {c.not_explained}명, 응시 중 {c.pending}명
                </span>
              </span>
            );
          })}
        </span>
      ) : (
        <span className={s.strips}>
          {a.stats.students === 0 ? <span className={s.stripEmpty}>학생이 답하면 기준마다 반 전체 결과가 여기에 쌓여요.</span> : <Skeleton h={44} r={8} />}
        </span>
      )}

      {weakGoal && (
        <span className={s.weak}>
          <small>다음 수업에서 다시 다룰 곳</small>
          <span>
            {weakGoal.index + 1}. {weakGoal.text}
          </span>
        </span>
      )}
    </Link>
  );
}

function Ring({ pct }: { pct: number }) {
  const r = 17;
  const c = 2 * Math.PI * r;
  return (
    <svg className={s.ring} viewBox="0 0 44 44" width={44} height={44} aria-hidden>
      <circle cx={22} cy={22} r={r} className={s.ringTrack} />
      <circle cx={22} cy={22} r={r} className={s.ringFill} strokeDasharray={`${c * pct} ${c}`} transform="rotate(-90 22 22)" />
      <text x={22} y={22} dominantBaseline="central" textAnchor="middle">
        {Math.round(pct * 100)}
      </text>
    </svg>
  );
}

function CoursesSkeleton() {
  return (
    <div className={s.courses} aria-busy="true">
      {[0, 1].map((i) => (
        <div key={i} className={s.course}>
          <Skeleton h={18} w={160} />
          <div className={s.card} style={{ gap: 14 }}>
            <Skeleton h={22} w={110} />
            <Skeleton h={24} w="80%" />
            <Skeleton h={44} w="60%" />
            <Skeleton h={60} />
          </div>
        </div>
      ))}
    </div>
  );
}

function EmptyCourses({ seeding, onSeed, onNew }: { seeding: boolean; onSeed: () => void; onNew: () => void }) {
  return (
    <div className={s.empty}>
      <h3>아직 만든 과제가 없어요</h3>
      <p>과제를 만들면 반 전체에 보낼 QR이 나와요. 시연 데이터를 불러오면 간호·화학·경영·수학·코드 과제가 채워져요.</p>
      <div className={s.emptyActions}>
        <Button onClick={onNew}>새 과제 만들기</Button>
        <Button variant="secondary" onClick={onSeed} disabled={seeding}>
          {seeding ? "불러오는 중…" : "시연 데이터 불러오기"}
        </Button>
      </div>
    </div>
  );
}

// ── 옆 칸 ──────────────────────────────────────────────

function WeakSpotsPanel({ spots, loading, hasAssignments }: { spots: ReturnType<typeof weakSpots>; loading: boolean; hasAssignments: boolean }) {
  return (
    <section className={s.panel} aria-labelledby="weak-title">
      <header className={s.panelHead}>
        <h2 id="weak-title">반 전체에서 어려워한 것</h2>
        <p>'부분'·'설명 못함'이 많은 기준이에요. 누르면 그 과제의 반 지도로 가요.</p>
      </header>
      {loading ? (
        <div className={s.panelSkel}>
          <Skeleton h={44} />
          <Skeleton h={44} />
        </div>
      ) : spots.length === 0 ? (
        <p className={s.panelEmpty}>{hasAssignments ? "아직 두드러지게 어려워한 기준이 없어요." : "과제가 생기면 여기에 모여요."}</p>
      ) : (
        <ol className={s.spots}>
          {spots.map((x) => (
            <li key={`${x.assignmentId}-${x.goalIndex}`}>
              <Link to={`/assignments/${x.assignmentId}?goal=${x.goalIndex}`} className={s.spot}>
                <span className={s.spotMeter} aria-hidden>
                  <i style={{ width: `${Math.round(x.ratio * 100)}%` }} />
                </span>
                <span className={s.spotText}>
                  <b>{x.goalText}</b>
                  <small>
                    {x.course} · {x.judged}명 중 {x.struggled}명이 어려워함
                  </small>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function RecentPanel({ feed, loading }: { feed: Activity[]; loading: boolean }) {
  return (
    <section className={s.panel} aria-labelledby="recent-title">
      <header className={s.panelHead}>
        <h2 id="recent-title">최근 제출</h2>
      </header>
      {loading ? (
        <div className={s.panelSkel}>
          <Skeleton h={36} />
          <Skeleton h={36} />
          <Skeleton h={36} />
        </div>
      ) : feed.length === 0 ? (
        <p className={s.panelEmpty}>학생이 제출하면 여기에 차례로 보여요.</p>
      ) : (
        <ul className={s.feed}>
          {feed.map((x) => (
            <li key={x.sessionId}>
              <Link to={x.kind === "completed" ? `/review/${x.sessionId}` : x.assignmentId ? `/assignments/${x.assignmentId}` : "/sessions"} className={s.feedItem}>
                <span className={s.avatar} aria-hidden>
                  {Array.from(x.student)[0] ?? "?"}
                </span>
                <span className={s.feedText}>
                  <b>{x.student.replace(/\s*\(시연-낭독\)/, "")}</b>
                  <small>{x.assignmentTitle}</small>
                </span>
                <span className={s.feedMeta}>
                  <span className={s.feedKind} data-kind={x.kind}>
                    {x.needsCheck ? "대면 확인 권장" : ACTIVITY_LABEL[x.kind]}
                  </span>
                  <time dateTime={x.at}>{relativeTime(x.at)}</time>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
