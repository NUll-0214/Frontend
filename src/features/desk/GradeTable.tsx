import { Fragment, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { useNavigate, Link } from "react-router";
import type { SessionListItem, Verdict } from "@/domain/types";
import type { OverviewStudent } from "@/domain/overview";
import { columnCounts, deskStatus, judgedCount, needsCheck, questionFor, studentHref, type ColumnCounts, type DeskColumn, type DeskGroup } from "@/domain/desk";
import { relativeTime } from "@/domain/dashboard";
import { verdictMeta } from "@/domain/verdict";
import { formatDateTime } from "@/shared/lib/time";
import { cx } from "@/shared/lib/cx";
import { useIsNarrow } from "@/shared/lib/hooks";
import { VerdictMark } from "@/shared/ui/VerdictMark";
import { ChevronDownIcon, ChevronRightIcon, PersonCheckIcon } from "@/shared/ui/icons";
import { CheckMark, JudgedDots, SaidQuote, ScoreCell, VerdictChip } from "./StudentList";
import { RowPreview } from "./RowPreview";
import s from "./gradeTable.module.css";

// 성적부(gradebook) 꼴의 학생 표. 행 = 학생, 열 = 루브릭 기준(기준이 없으면 질문 순서).
// 칸은 판정 막대 + 글자. 옅은 판정 색 바탕(알약) + 진한 글자 = 교수 판단, 바탕 없이 옅은 글자 = AI 제안(범례가 한 번 알려 준다).
// 열 머리 아래 얇은 막대가 반 전체의 분포다.
// 좁은 화면(900px 이하)에서는 학생마다 한 장: 이름 한 줄 + 판정 한 줄. 기준 문장은 목록 위에 한 번만 적는다.
// 과제 화면(과제 한눈에가 있을 때, 프론트 이슈 #36)은 한 줄 52px: 짧은 판정 칩 · 학생 인용 한 줄 · 정수 점수 · 판단 점.
// 그 표의 줄을 누르면(이름에 포커스가 있으면 Space) 아래에 미리 보기가 펼쳐진다(한 번에 한 줄). 이름(Enter)·›는 판단 화면으로.

/** 대면 확인 태그 글자. 예정으로 잡아 둔 응시는 "대면 확인 예정". */
export function checkLabel(row: SessionListItem): string {
  return row.face_check_status === "scheduled" ? "대면 확인 예정" : "대면 확인 권장";
}

/**
 * 이름 옆 "대면 확인 권장·예정" 표시. 판정이 아니라 "직접 만나 보세요"라는 안내라 판정 색을 쓰지 않는다:
 * 회색 테두리 + 사람 그림 + 글자. 주황은 "부분 이해"에만 쓴다.
 */
export function CheckChip({ row }: { row: SessionListItem }) {
  return (
    <span className={s.check}>
      <PersonCheckIcon />
      {checkLabel(row)}
    </span>
  );
}

/** 아직 판정이 없는 응시의 한 마디(응시 중·검수 대기·질문 준비). 끝난 응시면 null. */
function waitingLabel(row: SessionListItem): string | null {
  switch (deskStatus(row)) {
    case "live":
      return `응시 중 ${row.progress.done}/${row.progress.total}`;
    case "review":
      return "질문 검수 대기";
    case "generating":
      return "질문 준비 중";
    case "failed":
      return "질문 만들기 실패";
    default:
      return null;
  }
}

const TONES: ReadonlyArray<{ key: keyof ColumnCounts; label: string }> = [
  { key: "understood", label: "이해함" },
  { key: "partial", label: "부분 이해" },
  { key: "not_explained", label: "설명 못함" },
  { key: "pending", label: "아직" },
];

/** 열 머리 아래의 분포 막대. 색만으로 읽히지 않게 숫자를 글자로도 둔다(title·숨김 글자). 현황의 "반이 어려워한 기준"도 같은 막대를 쓴다. */
export function Distribution({ counts, size = "sm" }: { counts: ColumnCounts; size?: "sm" | "lg" }) {
  const total = counts.understood + counts.partial + counts.not_explained + counts.pending;
  const text = TONES.filter((t) => counts[t.key] > 0)
    .map((t) => `${t.label} ${counts[t.key]}`)
    .join(" · ");
  if (total === 0) return null;
  return (
    <span className={cx(s.dist, size === "lg" && s.distLg)} title={text}>
      <span className={s.distBar} aria-hidden>
        {TONES.map((t) =>
          counts[t.key] > 0 ? <i key={t.key} data-tone={t.key === "pending" ? undefined : t.key} className={t.key === "pending" ? s.distPending : undefined} style={{ flexGrow: counts[t.key] }} /> : null,
        )}
      </span>
      <span className="visually-hidden">{text}</span>
    </span>
  );
}

/** 판정 한 칸: 막대 + 글자. 교수 판단이면 옅은 판정 색 바탕 + 진한 글자, AI 제안이면 바탕 없이 옅은 글자. 화면 읽기 프로그램에는 누구의 판정인지 글자로 읽힌다. */
function VerdictCell({ verdict, mine }: { verdict: Verdict | null; mine: boolean }) {
  if (!verdict) return <span className={s.none}>—</span>;
  const m = verdictMeta(verdict);
  return (
    <span className={cx(s.verdict, mine ? s.mine : s.ai)} data-tone={verdict}>
      <VerdictMark verdict={verdict} />
      <span>{m.label}</span>
      <span className="visually-hidden">{mine ? " (교수 판단)" : " (AI 제안)"}</span>
    </span>
  );
}

/** 범례 한 줄(화면에 한 번만): 누구의 판정인지. 견본은 표의 칸과 같은 모양이다(판정 이름은 칸마다 글자로 있어 따로 적지 않는다). */
export function GradeLegend() {
  return (
    <p className={s.legend}>
      <span className={s.legendItem}>
        <span className={cx(s.verdict, s.mine, s.swatch)} data-tone="understood" aria-hidden>
          <VerdictMark verdict="understood" size={11} />
        </span>
        색 바탕 = 교수 판단
      </span>
      <span className={s.legendItem}>
        <span className={cx(s.verdict, s.ai, s.swatch)} data-tone="understood" aria-hidden>
          <VerdictMark verdict="understood" size={11} />
        </span>
        바탕 없음 = AI 제안(판단 전)
      </span>
    </p>
  );
}

/** 표의 묶음. `DeskGroup`에 과제 화면의 할 일 순·점수순이 쓰는 것(설명·행동·접힘·등급 선)이 선택으로 붙는다. */
export interface TableGroup {
  key: DeskGroup["key"] | string;
  label: string;
  rows: SessionListItem[];
  /** 소제목 옆 한 줄 설명. */
  note?: string;
  /** 소제목 오른쪽 끝의 행동(링크 등). */
  action?: ReactNode;
  /** 처음에 접어 둘지("펼치기"로 연다). */
  collapsed?: boolean;
  /** 그 학생 바로 아래에 긋는 점선과 글자(점수순의 "여기까지 A · 80점 이상 6명"). 키 = 응시 id. */
  dividers?: ReadonlyMap<string, string>;
}

/**
 * 과제 한눈에(overview)에서 표에 더하는 것. 있으면 과제 화면의 한 줄 표가 된다: 짧은 판정 칩, "학생이 한 말"(인용 한 줄)·점수 열,
 * 판단 점. "응시 끝" 열과 열 머리의 분포는 빠진다(분포는 "반 이해도" 탭에 있다).
 */
export interface TableOverview {
  /** 응시 id → 그 학생의 점수·등수·가장 약했던 답. */
  students: ReadonlyMap<string, OverviewStudent>;
  /** 기준 번호(0부터) → 배점. 열 머리에 "· 30점"으로 붙는다. */
  weights?: ReadonlyMap<number, number>;
  /** 점수 옆에 등수를 적을지(점수순일 때만). */
  rank?: boolean;
}

export interface GradeTableProps {
  /** 묶음(소제목 행)으로 나눈 학생들. 묶음이 하나면 소제목 없이 그린다. */
  groups: readonly TableGroup[];
  /** 열: 루브릭 기준 또는 질문 순서. */
  columns: DeskColumn[];
  /** 열 머리의 분포를 셀 학생들(거르기 전, 이 과제의 모든 학생). 없으면 분포를 그리지 않는다. */
  distributionRows?: readonly SessionListItem[];
  /** 여러 과제가 섞인 표면 학생 옆에 과제 이름을 보인다. */
  assignmentTitle?: (row: SessionListItem) => string | undefined;
  /** 표의 이름(화면 읽기 프로그램용). */
  label: string;
  /** 작게: 과제 화면에서 반 이해도 지도 아래에 놓일 때. 줄이 낮아지고, 기준 문장은 바로 위 지도에 있으므로 머리에는 "기준 n"과 분포만 둔다. */
  dense?: boolean;
  /** 과제 한눈에가 있을 때만(과제 화면). 없으면 지금 표 그대로. */
  overview?: TableOverview;
}

/** 응시 진행: "응시 중 1/3" + 질문 수만큼의 칸 막대(끝낸 질문만 찬다). */
function LiveProgress({ row }: { row: SessionListItem }) {
  const { done, total } = row.progress;
  return (
    <span className={s.live}>
      <span className={s.liveText}>
        응시 중 {done}/{total}
      </span>
      <span className={s.liveBar} aria-hidden>
        {Array.from({ length: total }, (_, i) => (
          <i key={i} data-on={i < done ? "" : undefined} />
        ))}
      </span>
    </span>
  );
}

/**
 * 응시 중인 학생만 보는 표. 아직 판정이 없으므로 기준 열 대신 진행과 시작한 때를 보인다.
 * 열 것이 없어 줄을 누를 수 없다(이름은 본문색 글자, 손가락 커서 없음).
 */
export function LiveTable({ rows, assignmentTitle, label }: { rows: readonly SessionListItem[]; assignmentTitle?: GradeTableProps["assignmentTitle"]; label: string }) {
  return (
    <div className={s.wrap}>
      <table className={cx(s.table, s.liveTable, assignmentTitle && s.cross)} aria-label={label}>
        <colgroup>
          <col className={s.colStudent} />
          {assignmentTitle && <col />}
          <col className={assignmentTitle ? s.colProgress : undefined} />
          <col className={s.colStarted} />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">학생</th>
            {assignmentTitle && <th scope="col">과제</th>}
            <th scope="col">진행</th>
            <th scope="col">시작한 때</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <th scope="row" className={s.cellStudent} data-label="학생">
                <span className={s.nameLive}>{row.student_name}</span>
              </th>
              {assignmentTitle && (
                <td className={s.cellAssignment} data-label="과제">
                  <span title={assignmentTitle(row)}>{assignmentTitle(row) ?? "—"}</span>
                </td>
              )}
              <td data-label="진행">
                <LiveProgress row={row} />
              </td>
              <td className={s.cellWhen} data-label="시작한 때" title={Number.isFinite(Date.parse(row.created_at)) ? formatDateTime(row.created_at) : undefined}>
                {relativeTime(row.created_at)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 좁은 화면의 학생 카드에 적는 열 이름: "기준 1"(질문 순서 열이면 "질문 1"). 기준 문장은 목록 위에 한 번만 있다. */
const shortLabel = (c: DeskColumn): string => (c.byCriterion ? `기준 ${c.index + 1}` : c.title);

/**
 * 좁은 화면에서 목록 위에 한 번만 적는 기준 문장(넓은 화면의 표 머리와 같은 내용: 기준 번호 · 문장 · 반 전체 분포).
 * 카드마다 같은 문장을 되풀이하지 않으려고 둔다. 처음에는 펴 두고, 접으면 "기준 3개" 한 줄만 남는다.
 */
function CriteriaKey({ columns, distributionRows }: { columns: readonly DeskColumn[]; distributionRows?: readonly SessionListItem[] }) {
  const [open, setOpen] = useState(true);
  return (
    <details className={s.criteria} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        기준 {columns.length}개
        <ChevronDownIcon />
      </summary>
      <ol>
        {columns.map((c) => (
          <li key={c.index}>
            <span className={s.criteriaIndex}>{shortLabel(c)}</span>
            <span className={s.criteriaTitle}>{c.title}</span>
            {distributionRows && <Distribution counts={columnCounts(distributionRows, c)} />}
          </li>
        ))}
      </ol>
    </details>
  );
}

export function GradeTable({ groups, columns, distributionRows, assignmentTitle, label, dense = false, overview }: GradeTableProps) {
  const navigate = useNavigate();
  const narrow = useIsNarrow();
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  // 펼친 줄(과제 화면의 한 줄 표에서만). 한 번에 한 줄.
  const [preview, setPreview] = useState<string | null>(null);
  const showGroupHead = groups.length > 1 || groups.some((g) => g.note || g.action || g.collapsed);
  const span = columns.length + (assignmentTitle ? 5 : 4) + (overview ? 1 : 0);
  const criteria = columns.filter((c) => c.byCriterion);
  return (
    <div className={cx(s.wrap, dense && s.dense, overview && s.withSaid)}>
      {/* 작은 표는 기준 문장을 되풀이하지 않는다(바로 위 지도에 있다). */}
      {narrow && !dense && criteria.length > 0 && <CriteriaKey columns={criteria} distributionRows={distributionRows} />}
      <table className={cx(s.table, s.grade, assignmentTitle && s.cross)} style={{ "--q": columns.length } as CSSProperties} aria-label={label}>
        <colgroup>
          <col className={s.colStudent} />
          {assignmentTitle && <col />}
          {columns.map((c) => (
            <col key={c.index} className={overview ? s.colChip : assignmentTitle ? s.colQuestion : undefined} />
          ))}
          {overview && <col />}
          {overview && <col className={s.colScore} />}
          <col className={overview ? s.colDots : s.colJudged} />
          {!overview && <col className={s.colWhen} />}
          <col className={s.colOpen} />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">학생</th>
            {assignmentTitle && <th scope="col">과제</th>}
            {columns.map((c) => (
              <th key={c.index} scope="col" className={s.thCriterion} title={overview && c.byCriterion ? c.title : undefined}>
                {c.byCriterion && (
                  <span className={s.thIndex}>
                    기준 {c.index + 1}
                    {overview?.weights?.has(c.index) && <span className={s.thWeight}> · {overview.weights.get(c.index)}점</span>}
                  </span>
                )}
                {/* 작은 표에서 기준 열은 문장을 화면에서 접는다(이름은 그대로 읽힌다). */}
                <span className={dense && c.byCriterion ? "visually-hidden" : s.thTitle} title={c.title}>
                  {c.title}
                </span>
                {distributionRows && !overview && <Distribution counts={columnCounts(distributionRows, c)} />}
              </th>
            ))}
            {overview && (
              <th scope="col">
                학생이 한 말 <small className={s.thNote}>가장 약했던 답</small>
              </th>
            )}
            {overview && (
              <th scope="col" className={s.thScore}>
                점수
              </th>
            )}
            <th scope="col">판단</th>
            {!overview && <th scope="col">응시 끝</th>}
            <th scope="col">
              <span className="visually-hidden">열기</span>
            </th>
          </tr>
        </thead>
        {groups.map((g) => {
          const shut = Boolean(g.collapsed) && !opened.has(g.key);
          const toggle = () =>
            setOpened((prev) => {
              const next = new Set(prev);
              if (next.has(g.key)) next.delete(g.key);
              else next.add(g.key);
              return next;
            });
          return (
          <tbody key={g.key}>
            {showGroupHead && (
              <tr className={s.groupRow}>
                <th colSpan={span} scope="colgroup">
                  <span className={s.groupHead}>
                    <span>
                      {g.label} <span className={s.groupCount}>{overview ? `${g.rows.length}명` : g.rows.length}</span>
                    </span>
                    {g.note && <span className={s.groupNote}>{g.note}</span>}
                    {g.collapsed && (
                      <button type="button" className={s.groupToggle} aria-expanded={!shut} onClick={toggle}>
                        {shut ? "펼치기" : "접기"}
                        <ChevronDownIcon />
                      </button>
                    )}
                    {g.action && <span className={s.groupAction}>{g.action}</span>}
                  </span>
                </th>
              </tr>
            )}
            {!shut && g.rows.map((row) => {
              const href = studentHref(row);
              const waiting = waitingLabel(row);
              const judged = judgedCount(row);
              const total = row.questions.length;
              const when = row.completed_at ?? null;
              const ov = overview?.students.get(row.id);
              const divider = g.dividers?.get(row.id);
              // 미리 보기는 응시가 끝난 학생(판단 남음·끝)만. 응시 중·검수 대기는 볼 답이 없다.
              const expandable = Boolean(overview && href && waiting === null);
              const open = expandable && preview === row.id;
              const previewId = `preview-${row.id}`;
              const toggle = () => setPreview((cur) => (cur === row.id ? null : row.id));
              return (
                <Fragment key={row.id}>
                <tr
                  className={cx(href ? s.rowOpen : s.rowIdle, open && s.rowPreviewing)}
                  aria-expanded={expandable ? open : undefined}
                  aria-controls={open ? previewId : undefined}
                  onClick={
                    href
                      ? (e) => {
                          // 이름 링크·›를 직접 누른 경우는 링크가 처리한다(새 탭 열기 등).
                          if ((e.target as HTMLElement).closest("a, button")) return;
                          if (expandable) toggle();
                          else navigate(href);
                        }
                      : undefined
                  }
                  onKeyDown={
                    expandable
                      ? (e: KeyboardEvent<HTMLTableRowElement>) => {
                          if (e.key !== " " || e.target instanceof HTMLButtonElement) return;
                          e.preventDefault();
                          toggle();
                        }
                      : undefined
                  }
                >
                  <th scope="row" className={s.cellStudent} data-label="학생">
                    {href ? (
                      <Link to={href} className={s.nameLink}>
                        {row.student_name}
                      </Link>
                    ) : (
                      <span className={s.nameIdle}>{row.student_name}</span>
                    )}
                    {needsCheck(row) && (overview ? <CheckMark text={checkLabel(row)} /> : <CheckChip row={row} />)}
                  </th>
                  {assignmentTitle && (
                    <td className={s.cellAssignment} data-label="과제">
                      <span title={assignmentTitle(row)}>{assignmentTitle(row) ?? "—"}</span>
                    </td>
                  )}
                  {waiting !== null ? (
                    <td colSpan={columns.length} className={s.cellWaiting}>
                      {waiting}
                    </td>
                  ) : (
                    columns.map((c) => {
                      const q = questionFor(row, c);
                      const verdict = q ? (q.professor_verdict ?? q.ai_verdict) : null;
                      return (
                        <td key={c.index} className={s.cellVerdict} data-label={shortLabel(c)}>
                          {overview ? (
                            <VerdictChip verdict={verdict} mine={q !== null && q.professor_verdict !== null} />
                          ) : (
                            <VerdictCell verdict={verdict} mine={q !== null && q.professor_verdict !== null} />
                          )}
                        </td>
                      );
                    })
                  )}
                  {overview && (
                    <td className={s.cellSaid} data-label="학생이 한 말">
                      <SaidQuote said={ov?.said ?? null} />
                    </td>
                  )}
                  {overview && (
                    <td className={s.cellScore} data-label="점수">
                      <ScoreCell student={ov} rank={Boolean(overview.rank)} />
                    </td>
                  )}
                  <td className={s.cellJudged} data-label="판단">
                    {overview && waiting === null ? (
                      <JudgedDots row={row} />
                    ) : waiting === null && total > 0 ? (
                      <span className={s.judged}>
                        <span className={s.judgedNum}>
                          {judged}/{total}
                        </span>
                        <span className={s.judgedBar} aria-hidden>
                          <i style={{ width: `${(judged / total) * 100}%` }} />
                        </span>
                      </span>
                    ) : (
                      <span className={s.none}>—</span>
                    )}
                  </td>
                  {!overview && (
                    <td className={s.cellWhen} data-label="응시 끝" title={when && Number.isFinite(Date.parse(when)) ? formatDateTime(when) : undefined}>
                      {when ? relativeTime(when) : <span className={s.none}>—</span>}
                    </td>
                  )}
                  <td className={s.cellOpen} aria-hidden>
                    {href &&
                      (overview ? (
                        // 펼치는 줄에서는 ›가 판단 화면으로 가는 길이다(키보드는 이름 링크의 Enter).
                        <Link to={href} className={s.arrow} tabIndex={-1}>
                          <ChevronRightIcon />
                        </Link>
                      ) : (
                        <span className={s.arrow}>
                          <ChevronRightIcon />
                        </span>
                      ))}
                  </td>
                </tr>
                {open && href && (
                  <tr className={s.previewRow}>
                    <td colSpan={span}>
                      <RowPreview id={previewId} row={row} columns={columns} href={href} />
                    </td>
                  </tr>
                )}
                {divider && (
                  <tr className={s.cutRow}>
                    <td colSpan={span}>
                      <span>{divider}</span>
                    </td>
                  </tr>
                )}
                </Fragment>
              );
            })}
          </tbody>
          );
        })}
      </table>
    </div>
  );
}
