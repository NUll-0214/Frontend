import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useMutation, useQueries, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { Assignment, Verdict } from "@/domain/types";
import { VERDICTS } from "@/domain/verdict";
import {
  answerKey,
  applyJudgments,
  bulkLookCount,
  bulkTargets,
  LANES,
  moveCursor,
  nextAfterJudge,
  splitLanes,
  stepAdjust,
  type Adjust,
  type CriterionAnswers,
  type JudgmentItem,
  type Move,
} from "@/domain/criterionAnswers";
import { useApi } from "@/services/ServicesContext";
import { useAudioPlayer } from "./useAudioPlayer";
import { Button, Crumbs, ErrorState, Kbd, LoadError, PageSkeleton, StatusFlash, TopBar } from "@/shared/ui";
import { VerdictMark } from "@/shared/ui/VerdictMark";
import { useFlash, useHotkeys } from "@/shared/lib/hooks";
import { cx } from "@/shared/lib/cx";
import { AnswerCard } from "./AnswerCard";
import s from "./criteria.module.css";

const answersKey = (assignmentId: string, index: number) => ["criterion-answers", assignmentId, index] as const;

/** 판단 뒤 다시 받아 올 것: 이 화면의 모든 기준, 과제 한눈에·반 지도·응시 목록·과제, 판단한 학생의 리포트. */
function invalidateAfterJudge(qc: QueryClient, assignmentId: string, sessionIds: readonly string[]) {
  void qc.invalidateQueries({ queryKey: ["criterion-answers", assignmentId] });
  void qc.invalidateQueries({ queryKey: ["assignment-overview", assignmentId] });
  void qc.invalidateQueries({ queryKey: ["map", assignmentId] });
  void qc.invalidateQueries({ queryKey: ["assignment", assignmentId] });
  void qc.invalidateQueries({ queryKey: ["sessions"] });
  for (const id of new Set(sessionIds)) void qc.invalidateQueries({ queryKey: ["report", id] });
}

/**
 * 기준별로 나란히 보기(`/assignments/:assignmentId/criteria/:index`): 기준 하나에 대한 반 전체의 답을
 * 판정별 세 줄로 놓고, 교수가 카드를 골라 판단한다. AI 제안은 줄의 처음 자리일 뿐이고 판단은 교수가 한다.
 */
export function CriteriaPage() {
  const { assignmentId = "", index: rawIndex = "" } = useParams();
  const index = /^\d+$/.test(rawIndex) ? Number(rawIndex) : -1;
  const api = useApi();
  const assignment = useQuery({ queryKey: ["assignment", assignmentId], queryFn: () => api.getAssignment(assignmentId) });
  const indices = useMemo(() => (assignment.data?.criteria ?? []).map((c, i) => c.index ?? i), [assignment.data]);
  // 탭마다 배점·교수 판단 수를 보이고, J/K로 넘길 때 바로 그려지게 모든 기준을 함께 받는다
  const tabs = useQueries({
    queries: indices.map((i) => ({ queryKey: answersKey(assignmentId, i), queryFn: () => api.getCriterionAnswers(assignmentId, i) })),
  });
  const current = useQuery({
    queryKey: answersKey(assignmentId, index),
    queryFn: () => api.getCriterionAnswers(assignmentId, index),
    enabled: index >= 0,
  });

  const title = assignment.data?.title ?? "";
  const crumb = <Crumbs items={[{ label: title || "과제", to: `/assignments/${assignmentId}` }, { label: "기준별로 나란히 보기" }]} />;

  if (index < 0)
    return (
      <div className={s.page}>
        <TopBar crumb={crumb} />
        <ErrorState
          title="없는 기준이에요"
          message="링크가 잘못됐을 수 있어요. 과제 화면에서 다시 골라 주세요."
          action={<Link to={`/assignments/${assignmentId}`}>과제로 돌아가기</Link>}
        />
      </div>
    );
  if (assignment.isError || current.isError)
    return (
      <div className={s.page}>
        <TopBar crumb={crumb} />
        <LoadError error={assignment.error ?? current.error} onRetry={() => (void assignment.refetch(), void current.refetch())} />
      </div>
    );
  if (assignment.isPending || current.isPending)
    return (
      <div className={s.page}>
        <TopBar crumb={crumb} />
        <PageSkeleton label="반 전체의 답을 불러오는 중이에요" />
      </div>
    );

  const pos = indices.indexOf(index);
  return (
    <div className={s.page}>
      <Board
        // 기준이 바뀌면 고른 카드·알림을 새로 시작한다
        key={index}
        assignment={assignment.data}
        data={current.data}
        crumb={crumb}
        tabs={indices.map((i, k) => ({ index: i, data: tabs[k]?.data }))}
        prev={pos > 0 ? indices[pos - 1]! : null}
        next={pos >= 0 && pos < indices.length - 1 ? indices[pos + 1]! : null}
      />
    </div>
  );
}

interface BoardProps {
  assignment: Assignment;
  data: CriterionAnswers;
  crumb: ReactNode;
  tabs: Array<{ index: number; data: CriterionAnswers | undefined }>;
  prev: number | null;
  next: number | null;
}

type Failed = { items: JudgmentItem[]; bulk: boolean };

function Board({ assignment, data, crumb, tabs, prev, next }: BoardProps) {
  const api = useApi();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const audio = useAudioPlayer();
  const assignmentId = assignment.id;
  const index = data.criterion.index;
  const key = answersKey(assignmentId, index);
  const lanes = useMemo(() => splitLanes(data.answers), [data.answers]);

  const [selected, setSelected] = useState<string | null>(null);
  const [arrived, setArrived] = useState<string | null>(null);
  const [failed, setFailed] = useState<Failed | null>(null);
  const [confirming, setConfirming] = useState<Verdict | null>(null);
  const [dropTarget, setDropTarget] = useState<Verdict | null>(null);
  const [flash, setFlash] = useFlash(2400);
  const dragged = useRef<string | null>(null);
  const cardRefs = useRef(new Map<string, HTMLDivElement>());
  const focusNext = useRef(false);

  // 고른 카드가 사라졌으면(다시 받아 온 목록에 없음) 고른 것이 없는 것으로 본다
  const sel = selected && data.answers.some((a) => answerKey(a) === selected) ? selected : null;

  useEffect(() => {
    if (!focusNext.current || !sel) return;
    focusNext.current = false;
    const el = cardRefs.current.get(sel);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView?.({ block: "nearest" });
  }, [sel, data]);

  useEffect(() => {
    if (!arrived) return;
    const t = window.setTimeout(() => setArrived(null), 600);
    return () => window.clearTimeout(t);
  }, [arrived]);

  const mutation = useMutation({
    mutationFn: async ({ items, bulk }: Failed) => {
      if (bulk) return api.judgeAnswers(assignmentId, items);
      const it = items[0]!;
      await api.judgeAnswer({ sessionId: it.session_id, questionId: it.question_id, verdict: it.verdict, adjust: it.adjust });
      return { updated: 1, skipped: [] };
    },
    onMutate: async ({ items }) => {
      setFailed(null);
      await qc.cancelQueries({ queryKey: key });
      const before = qc.getQueryData<CriterionAnswers>(key);
      qc.setQueryData<CriterionAnswers>(key, (d) => (d ? applyJudgments(d, items) : d));
      return { before };
    },
    onSuccess: (res, { items, bulk }) => {
      if (!bulk) return;
      const verdict = items[0] ? VERDICTS.find((v) => v.value === items[0]!.verdict)?.label : "";
      const done = res.updated;
      setFlash(res.skipped.length > 0 ? `${verdict} ${done}명을 확정했어요. ${res.skipped.length}명은 저장되지 않았어요.` : `${verdict} ${done}명을 확정했어요`);
    },
    onError: (_e, vars, ctx) => {
      if (ctx?.before) qc.setQueryData(key, ctx.before);
      setFailed(vars);
    },
    onSettled: (_r, _e, { items }) =>
      invalidateAfterJudge(
        qc,
        assignmentId,
        items.map((i) => i.session_id),
      ),
  });

  const find = (k: string | null) => (k ? data.answers.find((a) => answerKey(a) === k) ?? null : null);

  /** 한 건 판단. 다른 줄로 가면 카드가 그 줄로 옮겨 간다. advance: 키보드 판단이면 같은 줄의 다음 카드를 고른다. */
  const judge = (k: string, verdict: Verdict, adjust: Adjust, advance = false) => {
    const a = find(k);
    if (!a) return;
    if (a.by_professor && a.verdict === verdict && a.adjust === adjust) return;
    if (a.verdict !== verdict) setArrived(k);
    if (advance) {
      focusNext.current = true;
      setSelected(nextAfterJudge(lanes, k));
    }
    mutation.mutate({ items: [{ session_id: a.session_id, question_id: a.question_id, verdict, adjust }], bulk: false });
  };

  const verdictKey = (v: Verdict) => () => {
    const a = find(sel);
    if (a) judge(answerKey(a), v, a.verdict === v ? a.adjust : 0, true);
  };
  const adjustKey = (step: 1 | -1) => () => {
    const a = find(sel);
    if (a) judge(answerKey(a), a.verdict, stepAdjust(a.adjust, step));
  };
  const move = (m: Move) => () => {
    focusNext.current = true;
    setSelected(moveCursor(lanes, sel, m));
  };
  const reviewHref = (sessionId: string, questionId: string) => `/review/${encodeURIComponent(sessionId)}?q=${encodeURIComponent(questionId)}`;
  const goCriterion = (i: number | null) => {
    if (i !== null) navigate(`/assignments/${assignmentId}/criteria/${i}`);
  };

  useHotkeys(
    {
      arrowup: move("up"),
      arrowdown: move("down"),
      arrowleft: move("left"),
      arrowright: move("right"),
      "1": verdictKey("understood"),
      "2": verdictKey("partial"),
      "3": verdictKey("not_explained"),
      "+": adjustKey(1),
      "=": adjustKey(1),
      "-": adjustKey(-1),
      _: adjustKey(-1),
      enter: () => {
        const a = find(sel);
        const t = document.activeElement;
        // 버튼·링크에서 누른 Enter는 그 버튼의 몫이다
        if (!a || (t && (t.tagName === "BUTTON" || t.tagName === "A"))) return;
        navigate(reviewHref(a.session_id, a.question_id));
      },
      j: () => goCriterion(next),
      k: () => goCriterion(prev),
    },
    confirming === null,
  );

  const onDragStart = (k: string) => (e: DragEvent<HTMLElement>) => {
    dragged.current = k;
    setSelected(k);
    e.dataTransfer?.setData("text/plain", k);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
  };
  const onDrop = (v: Verdict) => (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setDropTarget(null);
    const k = e.dataTransfer?.getData("text/plain") || dragged.current;
    dragged.current = null;
    const a = find(k);
    // 같은 줄에 놓으면 아무 일도 없다(줄 안 순서는 서버가 정한다)
    if (!a || a.verdict === v) return;
    judge(answerKey(a), v, 0);
  };

  const c = data.criterion;
  const askText = c.fixed_question ? `“${c.fixed_question}” 모든 학생에게 같은 문장으로 물었어요.` : `${c.ask.replace(/[.。\s]+$/, "")}. 문장은 학생마다 자기 과제에 맞춰 달라요.`;

  return (
    <>
      <TopBar
        crumb={crumb}
        right={
          <div className={s.topKeys}>
            <button type="button" className={s.topKey} disabled={prev === null} onClick={() => goCriterion(prev)}>
              <Kbd>K</Kbd> 이전 기준
            </button>
            <button type="button" className={s.topKey} disabled={next === null} onClick={() => goCriterion(next)}>
              <Kbd>J</Kbd> 다음 기준
            </button>
          </div>
        }
      />
      <main className={s.body}>
        <p className={s.sub}>{[assignment.course, assignment.title].filter(Boolean).join(" · ")}</p>
        <h1 className={s.h1}>기준별로 나란히 보기</h1>

        <nav className={s.tabs} aria-label="기준 고르기">
          {tabs.map((t, k) => {
            const crit = assignment.criteria[k];
            const on = t.index === index;
            const meta = on ? data : t.data;
            return (
              <Link key={t.index} to={`/assignments/${assignmentId}/criteria/${t.index}`} className={cx(s.tab, on && s.tabOn)} aria-current={on ? "page" : undefined}>
                <span className={s.tabNo}>{k + 1}</span>
                <span className={s.tabText}>
                  <span className={s.tabTitle}>{meta?.criterion.title ?? crit?.title ?? `기준 ${k + 1}`}</span>
                  {meta && (
                    <span className={s.tabMeta}>
                      배점 {meta.criterion.weight}점 · 교수 판단 {meta.judged}/{meta.total}
                    </span>
                  )}
                </span>
              </Link>
            );
          })}
        </nav>

        <div className={s.ask}>
          <b>물은 것</b>
          <span className={s.askText}>{askText}</span>
          <span className={s.keys} aria-hidden>
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> 답 고르기 <Kbd>1</Kbd>
            <Kbd>2</Kbd>
            <Kbd>3</Kbd> 판단 · 끌어서 줄 바꾸기
          </span>
        </div>
        <p className={s.aiNote}>AI는 근거만 제시합니다. 최종 판단은 교수님이 합니다.</p>

        {failed && (
          <div className={s.alert} role="alert">
            <span>저장하지 못했어요.</span>
            <Button size="sm" variant="secondary" onClick={() => mutation.mutate(failed)}>
              다시 시도
            </Button>
          </div>
        )}
        <StatusFlash message={flash} />

        {data.total === 0 ? (
          <ErrorState
            title="아직 나란히 볼 답이 없어요."
            message="응시를 마친 학생이 생기면 여기에 모여요."
            action={<Link to={`/assignments/${assignmentId}`}>과제로 돌아가기</Link>}
          />
        ) : (
          <div className={s.lanes}>
            {LANES.map((v) => {
              const list = lanes[v];
              const meta = VERDICTS.find((x) => x.value === v)!;
              const targets = bulkTargets(list);
              const looks = bulkLookCount(list);
              return (
                <section
                  key={v}
                  data-tone={v}
                  className={cx(s.lane, dropTarget === v && s.laneDrop)}
                  aria-label={`${meta.label} ${list.length}명`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dropTarget !== v) setDropTarget(v);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget(null);
                  }}
                  onDrop={onDrop(v)}
                >
                  <header className={s.laneHead}>
                    <div className={s.laneRow}>
                      <span className={s.laneLabel}>
                        <VerdictMark verdict={v} />
                        {meta.label}
                      </span>
                      <span className={s.laneCount}>{list.length}명</span>
                      {targets.length > 0 && (
                        <Button size="sm" variant="outline" className={s.bulk} onClick={() => setConfirming(v)}>
                          {targets.length}명 이대로 확정
                        </Button>
                      )}
                    </div>
                    {c.levels[v] && <p className={s.level}>{c.levels[v]}</p>}
                    {confirming === v && (
                      <BulkConfirm
                        label={meta.label}
                        count={targets.length}
                        looks={looks}
                        onCancel={() => setConfirming(null)}
                        onConfirm={() => {
                          setConfirming(null);
                          mutation.mutate({ items: targets, bulk: true });
                        }}
                      />
                    )}
                  </header>
                  {list.length === 0 ? (
                    <p className={s.laneEmpty}>이 줄에 있는 답이 없어요.</p>
                  ) : (
                    list.map((a) => {
                      const k = answerKey(a);
                      return (
                        <AnswerCard
                          key={k}
                          ref={(el) => {
                            if (el) cardRefs.current.set(k, el);
                            else cardRefs.current.delete(k);
                          }}
                          answer={a}
                          selected={k === sel}
                          arrived={k === arrived}
                          playing={audio.current === a.audio_url && a.audio_url !== null}
                          reviewHref={reviewHref(a.session_id, a.question_id)}
                          onSelect={() => setSelected(k)}
                          onPlay={() => {
                            setSelected(k);
                            if (a.audio_url) audio.toggle(a.audio_url);
                          }}
                          onJudge={(verdict, adjust) => judge(k, verdict, adjust)}
                          onDragStart={onDragStart(k)}
                          onDragEnd={() => {
                            dragged.current = null;
                            setDropTarget(null);
                          }}
                        />
                      );
                    })
                  )}
                </section>
              );
            })}
          </div>
        )}
      </main>
    </>
  );
}

/** 묶어서 확정 전 확인 한 번. 무엇을 확정할지 교수가 본 뒤에만 보낸다. */
function BulkConfirm({ label, count, looks, onCancel, onConfirm }: { label: string; count: number; looks: number; onCancel(): void; onConfirm(): void }) {
  const box = useRef<HTMLDivElement>(null);
  // 열리면 확정 버튼에 포커스(키보드로 바로 Enter·Esc)
  useEffect(() => box.current?.querySelector<HTMLButtonElement>("button:last-of-type")?.focus(), []);
  return (
    <div
      ref={box}
      className={s.confirm}
      role="alertdialog"
      aria-label="묶어서 확정"
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancel();
      }}
    >
      <p>
        {label} {count}명을 AI 제안대로 확정할까요?{looks > 0 ? ` 직접 볼 답 ${looks}명은 빠져요.` : ""}
      </p>
      <div className={s.confirmRow}>
        <Button size="sm" variant="secondary" onClick={onCancel}>
          취소
        </Button>
        <Button size="sm" onClick={onConfirm}>
          {count}명 확정
        </Button>
      </div>
    </div>
  );
}
