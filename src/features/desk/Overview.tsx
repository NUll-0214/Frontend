import { Link } from "react-router";
import type { Assignment, SessionListItem, Verdict } from "@/domain/types";
import { assignmentProgress, percent, type AssignmentProgress, type OverviewStats } from "@/domain/desk";
import { VERDICTS } from "@/domain/verdict";
import { ChevronRightIcon, PersonCheckIcon } from "@/shared/ui/icons";
import s from "./overview.module.css";

// 현황(메인 대시보드)의 숫자 카드와 과제별 진행.
// - 숫자 카드 넷(이슈 #29): 응시 완료 → 판단 진행 → 반 이해도 → 대면 확인 권장. 카드 전체가 그 목록으로 가는 링크다.
// - 과제별 진행: 과제마다 사람 수를 한 줄씩. 줄을 누르면 그 과제 화면으로 간다.
// 숫자는 모두 응시 목록 하나에서 센다(`overviewStats`).

/** 진행 막대: 끝낸 수 / 전체. 같은 숫자가 옆에 글자로 있어 읽기 프로그램에서는 뺀다. */
function Bar({ done, total }: { done: number; total: number }) {
  return (
    <span className={s.bar} aria-hidden>
      <i style={{ width: total > 0 ? `${(done / total) * 100}%` : 0 }} />
    </span>
  );
}

/**
 * 판정 막대: 이해함 · 부분 이해 · 설명 못함 조각을 2px 띄워 놓는다(색을 구분하기 어려워도 조각이 나뉘어 보이게).
 * 같은 숫자가 옆에 글자로 있어 읽기 프로그램에서는 뺀다. 0인 조각은 그리지 않는다.
 */
export function VerdictBar({ counts, className }: { counts: Record<Verdict, number>; className?: string }) {
  return (
    <span className={className ? `${s.segments} ${className}` : s.segments} aria-hidden>
      {VERDICTS.filter((v) => counts[v.value] > 0).map((v) => (
        <i key={v.value} data-tone={v.value} style={{ flexGrow: counts[v.value] }} />
      ))}
    </span>
  );
}

/** "74%"처럼 큰 숫자. 나눌 수 없으면 "—". */
const pct = (value: number | null) => (value === null ? "—" : `${value}%`);

/** 숫자 카드가 여는 학생 목록(과제를 가로질러 본다). 주소는 화면(DeskPage의 viewHref) 한 곳에서 정한다. */
export type OverviewView = "todo" | "check" | "live" | "review";

/** 반 이해도 카드가 가는 곳: 같은 화면의 "반이 어려워한 기준"(WeakCriteria의 구역 id). */
const WEAK_ID = "desk-weak";

/**
 * 같은 화면 안에서 "반이 어려워한 기준"으로 내려간다. 주소(학기·정렬)는 바꾸지 않고 스크롤만 한다(PR #33 리뷰).
 * 움직임 줄이기 설정이면 바로 옮긴다.
 */
function scrollToWeak() {
  const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.getElementById(WEAK_ID)?.scrollIntoView?.({ block: "start", behavior: reduce ? "auto" : "smooth" });
}

/**
 * 숫자 카드 넷(이슈 #29). 카드 하나 = 이름표 · 큰 숫자 · 보조 숫자 · 막대 · 설명 한 줄, 카드 전체가 링크다:
 * 응시 완료 → 응시 중 · 판단 진행 → 판단 남음 · 반 이해도 → 반이 어려워한 기준 · 대면 확인 권장 → 대면 확인 권장.
 * 사이드바는 과목만 다루므로 학생 목록으로 가는 길은 여기다.
 */
export function StatTiles({ stats, hrefOf }: { stats: OverviewStats; hrefOf: (view: OverviewView) => string }) {
  const { started, completed, live, confirmed, answers, check } = stats;
  const understood = percent(answers.understood, answers.total);
  const confirmedPct = percent(confirmed, completed);
  return (
    <ul className={s.tiles} aria-label="이번 학기 진행">
      <li>
        <Link to={hrefOf("live")} className={s.tile}>
          <span className={s.tileHead}>응시 완료</span>
          <span className={s.tileNum}>
            <b>{pct(percent(completed, started))}</b>
            <span className={s.of}>
              {completed} / {started}명
            </span>
          </span>
          <Bar done={completed} total={started} />
          <span className={s.tileSub}>{started === 0 ? "학생이 응시를 시작하면 보여요" : live > 0 ? `응시 중 ${live}명` : "응시 중인 학생은 없어요"}</span>
        </Link>
      </li>
      <li>
        <Link to={hrefOf("todo")} className={s.tile}>
          <span className={s.tileHead}>판단 진행</span>
          <span className={s.tileNum}>
            <b>{confirmed}</b>
            <span className={s.of}>/ {completed}명 확정</span>
          </span>
          <Bar done={confirmed} total={completed} />
          <span className={s.tileSub}>
            {completed === 0 ? "응시가 끝나면 판단할 수 있어요" : `질문을 모두 교수가 확정한 학생${confirmedPct === null ? "" : ` · ${confirmedPct}%`}`}
          </span>
        </Link>
      </li>
      <li>
        <a
          href={`#${WEAK_ID}`}
          className={s.tile}
          onClick={(e) => {
            e.preventDefault();
            scrollToWeak();
          }}
        >
          <span className={s.tileHead}>
            반 이해도
            {answers.fromAi > 0 && <span className={s.tileTag}>AI 제안 포함</span>}
          </span>
          <span className={s.tileNum}>
            <b>{pct(understood)}</b>
            <span className={s.of}>
              이해함 · 답 {answers.total}개 중 {answers.understood}개
            </span>
          </span>
          <VerdictBar counts={answers} className={s.tileSegments} />
          <span className={s.tileSub}>
            {answers.total === 0
              ? "응시가 끝나면 보여요"
              : `부분 이해 ${pct(percent(answers.partial, answers.total))} · 설명 못함 ${pct(percent(answers.not_explained, answers.total))}`}
          </span>
        </a>
      </li>
      <li>
        <Link to={hrefOf("check")} className={s.tile} data-accent={check.total > 0 ? "check" : undefined}>
          <span className={s.tileHead}>
            <PersonCheckIcon />
            대면 확인 권장
          </span>
          <span className={s.tileNum}>
            <b>{check.total}</b>
            <span className={s.of}>명</span>
          </span>
          <span className={s.tileSub}>{check.total > 0 ? `예정 ${check.scheduled} · 권장 ${check.recommended}` : "권하는 학생이 없어요"}</span>
          <span className={s.tileMore} aria-hidden>
            명단 보기 →
          </span>
        </Link>
      </li>
    </ul>
  );
}

export interface AssignmentRow {
  assignment: Pick<Assignment, "id" | "title" | "course">;
  progress: AssignmentProgress;
}

/** 과제마다 진행을 센다(사이드바와 같은 순서로 받는다). */
export function assignmentRows(assignments: ReadonlyArray<Pick<Assignment, "id" | "title" | "course">>, rows: readonly SessionListItem[]): AssignmentRow[] {
  return assignments.map((assignment) => ({ assignment, progress: assignmentProgress(rows, assignment) }));
}

/** 과제별 진행: 과제 한 줄 = 낸 학생 · 응시 끝 · 판단(막대) · 대면 확인 권장. 줄을 누르면 그 과제 화면. */
export function AssignmentProgressList({ items, hrefOf }: { items: readonly AssignmentRow[]; hrefOf: (assignmentId: string) => string }) {
  return (
    <section className={s.section} aria-labelledby="desk-assignments">
      <h2 id="desk-assignments" className={s.h2}>
        과제별 진행
      </h2>
      <div className={s.box}>
        {/* 넓은 화면의 열 이름(좁은 화면에서는 줄마다 글자로 적는다). 읽기 프로그램은 줄 안의 글자를 읽는다. */}
        <div className={s.cols} aria-hidden>
          <span>과제</span>
          <span>낸 학생</span>
          <span>응시 끝</span>
          <span>판단</span>
          <span>대면 확인 권장</span>
          <span />
        </div>
        <ul className={s.rows}>
          {items.map(({ assignment, progress }) => {
            const { students, completed, judged, check, review } = progress;
            return (
              <li key={assignment.id}>
                <Link to={hrefOf(assignment.id)} className={s.row}>
                  <span className={s.what}>
                    <span className={s.title} title={assignment.title}>
                      {assignment.title}
                    </span>
                    <span className={s.from}>
                      {assignment.course}
                      {review > 0 && <span className={s.review}>검수 대기 {review}명</span>}
                    </span>
                  </span>
                  {students === 0 ? (
                    <span className={s.none}>아직 낸 학생이 없어요</span>
                  ) : (
                    <>
                      <span className={s.num}>
                        <span className={s.numLabel}>낸 학생 </span>
                        <b>{students}</b>명
                      </span>
                      <span className={s.num}>
                        <span className={s.numLabel}>응시 끝 </span>
                        <b>{completed}</b>명
                      </span>
                      <span className={s.judge}>
                        <span className={s.judgeNum}>
                          <span className={s.numLabel}>판단 </span>
                          {completed > 0 ? (
                            <>
                              <b>{judged}</b>/{completed}
                            </>
                          ) : (
                            "—"
                          )}
                        </span>
                        <Bar done={judged} total={completed} />
                      </span>
                      <span className={s.check}>
                        {check > 0 ? (
                          <>
                            <PersonCheckIcon />
                            <span className={s.numLabel}>대면 확인 권장 </span>
                            {check}명
                          </>
                        ) : (
                          <span className={s.dash} aria-hidden>
                            —
                          </span>
                        )}
                      </span>
                    </>
                  )}
                  <span className={s.open} aria-hidden>
                    <ChevronRightIcon />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
