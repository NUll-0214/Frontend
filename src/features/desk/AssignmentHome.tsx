import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import type { Assignment, MapStudent } from "@/domain/types";
import { useApi } from "@/services/ServicesContext";
import { Button, Skeleton } from "@/shared/ui";
import { CheckIcon, DocIcon } from "@/shared/ui/icons";
import { QrCode, isLoopbackHost } from "@/shared/ui/QrCode";
import { cx } from "@/shared/lib/cx";
import { ClassMapView, weakestGoal } from "@/features/assignments/ClassMapView";
import { StudentWall } from "@/features/assignments/StudentWall";
import { ResultsTab } from "@/features/results/ResultsTab";
import a from "@/features/assignments/assign.module.css";
import s from "./assignmentHome.module.css";
import { OverviewCard, criteriaHref } from "@/features/assignments/overview/OverviewCard";
import { useAssignmentOverview } from "@/features/assignments/overview/useOverview";

// 과제 하나의 화면(`/?a=id`). 반 지도 화면(옛 `/assignments/:id`)과 학생 목록 화면을 하나로 합친 것이다.
// - 학생(기본): 한 줄 요약 띠 + 누구를 판단할지(학생 표)만.
// - 반 이해도: 반 분포·교수님이 직접 볼 답 카드와 반 전체 이해도 지도(반이 무엇을 어려워했는지).
// - 낸 과제: 학생들이 낸 종이를 한 벽에. 지도에서 줄을 누르면 그 기준을 물은 자리만 켠 채로 여기로 온다.
// - QR·링크: 학생에게 보여 줄 QR과 링크(헤더의 "학생 링크 복사"·"QR 띄우기"가 여기로 왔다).
// - 루브릭: 교수가 정한 기준·수준 문장·출제 틀과 안내문, 고치기·미리 보기.

/** 과제 화면의 안쪽 탭. URL의 `v=`에 남는다(기본값 `students`는 주소에서 지운다). 예전 값 `class`는 학생 탭으로 읽는다. */
export type AssignmentView = "students" | "map" | "papers" | "share" | "rubric" | "results";

export const ASSIGNMENT_VIEWS: ReadonlyArray<{ view: AssignmentView; label: string }> = [
  { view: "students", label: "학생" },
  { view: "map", label: "반 이해도" },
  { view: "papers", label: "낸 과제" },
  { view: "share", label: "QR·링크" },
  { view: "rubric", label: "루브릭" },
  { view: "results", label: "결과 보내기" },
];

export function parseAssignmentView(value: string | null | undefined): AssignmentView {
  return ASSIGNMENT_VIEWS.find((v) => v.view === value)?.view ?? "students";
}

/** `goal=`: 지도에서 고른 기준(0부터). 숫자가 아니면 고르지 않은 것으로 본다. */
export function parseGoal(value: string | null | undefined): number | null {
  return value !== null && value !== undefined && /^\d+$/.test(value) ? Number(value) : null;
}

export const COPY_OK = "학생 링크를 복사했어요";
export const COPY_FAIL = "복사하지 못했어요. QR을 띄워 주세요";

export interface AssignmentHomeProps {
  assignment: Assignment;
  view: AssignmentView;
  /** 탭을 바꾼다. goal을 함께 주면 그 기준을 고른 채로 간다(undefined면 그대로 둔다). */
  onView: (view: AssignmentView, goal?: number | null) => void;
  goal: number | null;
  onGoal: (goal: number | null) => void;
  /** 이 과제를 낸 학생 수. 0이면 "학생"·"반 이해도"는 빈 화면이다. */
  studentCount: number;
  /** 질문 검수를 기다리는 학생 수. */
  reviewCount: number;
  /** "학생" 탭의 학생 표(요약 띠·거르기·검색·정렬 포함). 첫 화면이 만든다. */
  students: ReactNode;
  /** 링크 복사 결과 문구(잠깐 떴다 사라진다)와 복사 동작. */
  copyMessage: string | null;
  onCopy: () => void;
}

export function AssignmentHome({ assignment, view, onView, goal, onGoal, studentCount, reviewCount, students, copyMessage, onCopy }: AssignmentHomeProps) {
  const api = useApi();
  // 지도와 벽이 함께 쓴다. 표는 이 요청을 기다리지 않는다(표의 숫자는 응시 목록에서 온다).
  const map = useQuery({
    queryKey: ["map", assignment.id],
    queryFn: () => api.getClassMap(assignment.id),
    refetchInterval: 5000,
    enabled: studentCount > 0 && (view === "map" || view === "papers"),
  });
  // 과제 한눈에(프론트 이슈 #24): 반 분포 카드와 지도의 배점·자주 막힌 곳. 불러오는 중이거나 실패(구버전 서버)면 그리지 않는다.
  const overview = useAssignmentOverview(assignment.id, studentCount > 0 && view === "map");
  const tabId = (v: AssignmentView) => `assignment-tab-${v}`;

  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (step === 0 && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const at = ASSIGNMENT_VIEWS.findIndex((v) => v.view === view);
    const last = ASSIGNMENT_VIEWS.length - 1;
    const next = e.key === "Home" ? 0 : e.key === "End" ? last : (at + step + ASSIGNMENT_VIEWS.length) % ASSIGNMENT_VIEWS.length;
    const target = ASSIGNMENT_VIEWS[next]!.view;
    onView(target);
    // 탭이 다시 그려진 뒤 고른 탭으로 포커스를 옮긴다.
    requestAnimationFrame(() => document.getElementById(tabId(target))?.focus());
  };

  const empty = (
    <div className={s.empty}>
      <span className={s.emptyIcon} aria-hidden>
        <DocIcon />
      </span>
      <p className={s.emptyText}>아직 낸 학생이 없어요</p>
      <p className={s.emptyHint}>학생에게 QR이나 링크를 보내면, 과제를 낸 학생이 여기에 나타나요.</p>
      <Button size="sm" onClick={() => onView("share")}>
        QR·링크 열기
      </Button>
    </div>
  );

  const mapError = (
    <div className={s.mapError} role="alert">
      <p>반 지도를 불러오지 못했어요.</p>
      <Button size="sm" variant="outline" onClick={() => void map.refetch()}>
        다시 시도
      </Button>
    </div>
  );

  return (
    <div className={s.home}>
      <div className={s.tabs} role="tablist" aria-label="과제 화면" onKeyDown={onTabKey}>
        {ASSIGNMENT_VIEWS.map((v) => {
          const on = v.view === view;
          return (
            <button
              key={v.view}
              id={tabId(v.view)}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls="assignment-panel"
              tabIndex={on ? 0 : -1}
              className={cx(s.tab, on && s.tabOn)}
              onClick={() => onView(v.view)}
            >
              {v.label}
            </button>
          );
        })}
      </div>

      <div key={view} id="assignment-panel" role="tabpanel" aria-labelledby={tabId(view)} className={s.panel}>
        {view === "students" && (
          <>
            {reviewCount > 0 && (
              <div className={s.banner} role="status">
                <div>
                  <b>질문 검수 대기 {reviewCount}명</b>
                  <p>학생이 낸 과제로 질문이 준비됐어요. 교수님이 확인하면 응시가 열려요.</p>
                </div>
                <Link to={`/assignments/${encodeURIComponent(assignment.id)}/review`} className={s.bannerGo}>
                  검수하기
                </Link>
              </div>
            )}
            {studentCount === 0 ? (
              empty
            ) : (
              <section id="students" className={cx(s.section, s.students)} aria-labelledby="students-title">
                <div className={s.sectionHead}>
                  <h2 id="students-title" className={s.h2}>
                    학생 <span className={s.h2Count}>{studentCount}명</span>
                  </h2>
                </div>
                {students}
              </section>
            )}
          </>
        )}

        {view === "map" &&
          (studentCount === 0 ? (
            empty
          ) : (
            <>
              {overview.data && <OverviewCard assignmentId={assignment.id} overview={overview.data} onShare={() => onView("share")} />}
              <section className={s.section} aria-labelledby="map-title">
                <div className={s.sectionHead}>
                  <div>
                    <h2 id="map-title" className={s.h2}>
                      반 전체 이해도 지도
                    </h2>
                    <p className={s.note}>
                      기준마다 학생 한 명이 한 칸이에요. 옅은 칸은 AI 제안, 진한 칸은 교수 판단이에요.
                      {map.data && weakestGoal(map.data) !== null && ` ${weakestGoal(map.data)! + 1}번을 설명하지 못한 학생이 가장 많아요.`}
                    </p>
                  </div>
                  <span className={a.legend}>
                    <i data-tone="understood" />
                    이해함
                    <i data-tone="partial" />
                    부분 이해
                    <i data-tone="not_explained" />
                    설명 못함
                    <i data-tone="plain" />
                    응시 중
                  </span>
                </div>
                {map.data ? (
                  // 줄을 누르면 그 기준을 물은 자리만 켠 채로 "낸 과제"로 간다.
                  <div className={s.mapBox}>
                    <ClassMapView
                      map={map.data}
                      selected={goal}
                      onSelect={(index) => (index === null ? onGoal(null) : onView("papers", index))}
                      criteria={overview.data?.criteria}
                      criteriaHref={overview.data ? (index) => criteriaHref(assignment.id, index) : undefined}
                    />
                  </div>
                ) : map.isError ? (
                  mapError
                ) : (
                  <div className={s.mapWait} aria-busy="true" aria-label="반 지도를 불러오는 중이에요">
                    {assignment.criteria.slice(0, 4).map((_, i) => (
                      <Skeleton key={i} h={44} r={10} />
                    ))}
                  </div>
                )}
              </section>
            </>
          ))}

        {view === "papers" &&
          (studentCount === 0 ? (
            empty
          ) : map.data ? (
            <Papers assignment={assignment} students={map.data.students} goal={goal} onGoal={onGoal}>
              {(pick) => <StudentWall map={map.data} goal={goal} filter={pick} />}
            </Papers>
          ) : map.isError ? (
            mapError
          ) : (
            <div className={s.mapWait} aria-busy="true" aria-label="낸 과제를 불러오는 중이에요">
              <Skeleton h={320} r={16} />
            </div>
          ))}

        {view === "share" && <Share assignment={assignment} copyMessage={copyMessage} onCopy={onCopy} />}

        {view === "rubric" && <Rubric assignment={assignment} />}

        {view === "results" && <ResultsTab assignment={assignment} />}
      </div>
    </div>
  );
}

type WallFilter = "all" | "check";

/** 낸 과제: 기준 고르기 + 대면 확인 권장만 보기 + 종이 벽. */
function Papers({
  assignment,
  students,
  goal,
  onGoal,
  children,
}: {
  assignment: Assignment;
  students: readonly MapStudent[];
  goal: number | null;
  onGoal: (goal: number | null) => void;
  children: (pick: (st: MapStudent) => boolean) => ReactNode;
}) {
  const [filter, setFilter] = useState<WallFilter>("all");
  const check = students.filter((x) => x.needs_check).length;
  const picked = goal === null ? null : (assignment.criteria[goal]?.title ?? null);
  return (
    <section className={s.section} aria-labelledby="wall-title">
      <div className={s.sectionHead}>
        <div>
          <h2 id="wall-title" className={s.h2}>
            학생들이 낸 과제
          </h2>
          <p className={s.note}>
            {picked === null ? "질문이 짚은 자리에 판단 색이 붙어 있어요. 기준을 고르면 학생마다 그 자리만 켜져요." : `"${picked}"을 물은 자리만 켰어요. 학생마다 서로 다른 곳을 짚었어요.`}
          </p>
        </div>
        <div className={s.wallTools}>
          {assignment.criteria.length > 0 && (
            <div className={a.seg} role="group" aria-label="기준 고르기">
              <button type="button" aria-pressed={goal === null} onClick={() => onGoal(null)}>
                모든 기준
              </button>
              {assignment.criteria.map((c, i) => (
                <button key={i} type="button" aria-pressed={goal === i} title={c.title} onClick={() => onGoal(i)}>
                  기준 {i + 1}
                </button>
              ))}
            </div>
          )}
          <div className={a.seg} role="group" aria-label="보기">
            <button type="button" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>
              전체 {students.length}
            </button>
            <button type="button" aria-pressed={filter === "check"} onClick={() => setFilter("check")}>
              대면 확인 권장 {check}
            </button>
          </div>
        </div>
      </div>
      <div className={s.wall}>{children((st) => (filter === "check" ? Boolean(st.needs_check) : true))}</div>
    </section>
  );
}

/** QR·링크: 학생에게 보여 줄 QR, 링크 복사, 수업 화면에 크게 띄우기. */
function Share({ assignment, copyMessage, onCopy }: { assignment: Assignment; copyMessage: string | null; onCopy: () => void }) {
  const link = `${window.location.origin}${assignment.join_path}`;
  const [projecting, setProjecting] = useState(false);
  useEffect(() => {
    if (!projecting) return;
    const onKey = (e: globalThis.KeyboardEvent) => e.key === "Escape" && setProjecting(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [projecting]);
  const copyButton = (variant: "primary" | "secondary") => (
    <Button variant={variant} size="sm" onClick={onCopy} data-state={copyMessage === null ? undefined : copyMessage === COPY_OK ? "ok" : "fail"}>
      {copyMessage === null ? (
        "학생 링크 복사"
      ) : (
        <>
          {copyMessage === COPY_OK && <CheckIcon />}
          {copyMessage}
        </>
      )}
    </Button>
  );
  return (
    <section className={s.share} aria-labelledby="share-title">
      <div className={s.shareQr}>
        <QrCode value={link} size={224} label="과제 응시 QR" />
      </div>
      <div className={s.shareBody}>
        <h2 id="share-title" className={s.h2}>
          학생에게 보여 줄 QR
        </h2>
        <p className={s.note}>휴대폰 카메라로 찍고, 이름을 적은 뒤 낸 과제를 올리면 바로 시작해요.</p>
        <p className={s.shareLink}>{link}</p>
        {isLoopbackHost() && <p className={s.shareWarn}>localhost 주소는 휴대폰에서 열리지 않아요. PC의 네트워크 주소로 이 화면을 열어 주세요.</p>}
        <div className={s.shareBtns}>
          {copyButton("primary")}
          <Button variant="outline" size="sm" onClick={() => setProjecting(true)}>
            수업 화면에 크게 띄우기
          </Button>
        </div>
      </div>

      {projecting && (
        <div className={a.projector} role="dialog" aria-modal="true" aria-label="반 전체 QR" onClick={() => setProjecting(false)}>
          <div className={a.projectorCard} onClick={(e) => e.stopPropagation()}>
            <p className={a.course}>{assignment.course}</p>
            <h2>{assignment.title}</h2>
            <QrCode value={link} size={340} label="과제 응시 QR" />
            <p className={a.projectorHint}>휴대폰 카메라로 찍고, 이름을 적은 뒤 낸 과제를 올리면 바로 시작해요.</p>
            <p className={a.projectorLink}>{link}</p>
            <div className={a.projectorBtns}>
              {copyButton("secondary")}
              <Button size="sm" onClick={() => setProjecting(false)} autoFocus>
                닫기
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

/** 루브릭: 교수가 정한 기준·수준 문장·출제 틀(원칙 3)과 학생에게 준 안내문. */
function Rubric({ assignment }: { assignment: Assignment }) {
  const id = encodeURIComponent(assignment.id);
  return (
    <div className={s.rubricWrap}>
      <section className={s.section} aria-labelledby="rubric-title">
        <div className={s.sectionHead}>
          <div>
            <h2 id="rubric-title" className={s.h2}>
              루브릭과 출제 틀
            </h2>
            <p className={s.note}>{assignment.review_mode === "review" ? "검수 후 응시: 교수님이 질문을 확인한 뒤 응시가 열려요." : "바로 응시: 과제를 내면 바로 응시가 시작돼요."}</p>
          </div>
          <div className={s.rubricBtns}>
            <Link to={`/assignments/${id}/preview`} className={s.quiet}>
              예시 과제로 미리 보기
            </Link>
            <Link to={`/assignments/${id}/edit`} className={s.quiet}>
              루브릭과 출제 틀 고치기
            </Link>
          </div>
        </div>
        {assignment.criteria.length === 0 ? (
          <p className={s.note}>아직 정한 기준이 없어요.</p>
        ) : (
          <ol className={cx(a.rubric, s.rubric)}>
            {assignment.criteria.map((c, i) => (
              <li key={i}>
                <b>
                  {i + 1}. {c.title}
                </b>
                <span className={a.rubricAsk}>{c.blueprint.fixed_question ? `고정 질문: ${c.blueprint.fixed_question}` : `묻는 방식: ${c.blueprint.ask}`}</span>
                <span data-tone="understood">이해함 · {c.levels.understood}</span>
                <span data-tone="partial">부분 이해 · {c.levels.partial}</span>
                <span data-tone="not_explained">설명 못함 · {c.levels.not_explained}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
      {assignment.instructions.trim() && (
        <section className={s.section} aria-labelledby="instructions-title">
          <h2 id="instructions-title" className={s.h2}>
            학생에게 준 안내문
          </h2>
          <p className={s.instructions}>{assignment.instructions}</p>
        </section>
      )}
    </div>
  );
}
