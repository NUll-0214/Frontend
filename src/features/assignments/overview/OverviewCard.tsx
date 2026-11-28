import { useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { Link } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { AssignmentOverview, GradeCuts } from "@/domain/overview";
import { countGrades, dotPlot, moveCut, stackHeight, toScore, type PlotDot } from "@/domain/distribution";
import { useApi } from "@/services/ServicesContext";
import { Button } from "@/shared/ui";
import { ArrowRightIcon } from "@/shared/ui/icons";
import { cx } from "@/shared/lib/cx";
import { overviewKey } from "./useOverview";
import s from "./overview.module.css";

// 과제 화면 "반 전체"의 맨 위 카드(프론트 이슈 #24 ①): 왼쪽은 반 분포(점 하나 = 학생 한 명, 등급 선 둘),
// 오른쪽은 교수님이 직접 볼 답. 점수는 서버가 교수 판단(없으면 AI 제안) × 배점으로 더한 값이다(원칙 1: AI는 채점하지 않는다).

/** 점 한 칸의 높이(px). 같은 점수의 학생은 이만큼씩 위로 쌓인다. */
const STEP = 16;
const TICKS = [0, 20, 40, 60, 80, 100];

export const reviewHref = (sessionId: string, questionId?: string | null) =>
  `/review/${encodeURIComponent(sessionId)}${questionId ? `?q=${encodeURIComponent(questionId)}` : ""}`;

export const criteriaHref = (assignmentId: string, index: number) => `/assignments/${encodeURIComponent(assignmentId)}/criteria/${index}`;

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export function OverviewCard({ assignmentId, overview, onShare }: { assignmentId: string; overview: AssignmentOverview; onShare: () => void }) {
  const scored = overview.students.filter((st) => st.score !== null);
  if (scored.length === 0)
    return (
      <div className={s.waiting} role="status">
        <p>아직 응시를 끝낸 학생이 없어요. QR을 띄워 주세요.</p>
        <Button size="sm" variant="outline" onClick={onShare}>
          QR·링크 열기
        </Button>
      </div>
    );
  return (
    <section className={s.card} aria-label="반 분포와 직접 볼 답">
      <Distribution assignmentId={assignmentId} overview={overview} />
      <Attention assignmentId={assignmentId} overview={overview} />
    </section>
  );
}

function Distribution({ assignmentId, overview }: { assignmentId: string; overview: AssignmentOverview }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { max_score: max, summary } = overview.grading;
  const saved = overview.grading.cuts;
  const [draft, setDraftState] = useState<GradeCuts | null>(null);
  // 끄는 중의 값. 놓을 때 저장할 값을 상태 갱신 함수 밖에서 읽으려고 함께 둔다.
  const draftRef = useRef<GradeCuts | null>(null);
  const setDraft = (next: GradeCuts | null) => {
    draftRef.current = next;
    setDraftState(next);
  };
  const cuts = draft ?? saved;
  const dots = useMemo(() => dotPlot(overview.students, max), [overview.students, max]);
  const counts = countGrades(overview.students, cuts);
  const plotRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<PlotDot | null>(null);
  const [error, setError] = useState(false);

  const save = useMutation({
    mutationFn: (next: GradeCuts) => api.putGrading(assignmentId, { cuts: next }),
    onSuccess: (_, next) => {
      queryClient.setQueryData<AssignmentOverview>(overviewKey(assignmentId), (old) => (old ? { ...old, grading: { ...old.grading, cuts: next } } : old));
      void queryClient.invalidateQueries({ queryKey: overviewKey(assignmentId) });
      setError(false);
    },
    onError: () => setError(true),
    onSettled: () => setDraft(null),
  });

  const commit = (next: GradeCuts) => {
    if (next.A === saved.A && next.B === saved.B) return setDraft(null);
    save.mutate(next);
  };

  /** 포인터 자리 → 만점 대비 %. */
  const percentAt = (clientX: number) => {
    const rect = plotRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return null;
    return ((clientX - rect.left) / rect.width) * 100;
  };

  const height = 26 + Math.max(3, stackHeight(dots)) * STEP + 6;
  const meanAt = summary.mean !== null && max > 0 ? Math.min(100, Math.max(0, (summary.mean / max) * 100)) : null;
  const notFinal = summary.final < summary.count;

  return (
    <div className={s.dist}>
      <div className={s.head}>
        <h2 className={s.h2}>반 분포</h2>
        <p className={s.note}>점 하나가 학생 한 명이에요. 점에 올리면 그 학생이 한 말이 보여요.</p>
      </div>

      <div className={s.plotWrap}>
        <div ref={plotRef} className={s.plot} style={{ height }} onPointerLeave={() => setHover(null)}>
          {/* 등급 구역: 아래에서부터 C · B · A */}
          <span className={s.zone} data-grade="C" style={{ left: 0, width: `${cuts.B}%` }}>
            <i>C</i>
          </span>
          <span className={s.zone} data-grade="B" style={{ left: `${cuts.B}%`, width: `${cuts.A - cuts.B}%` }}>
            <i>B</i>
          </span>
          <span className={s.zone} data-grade="A" style={{ left: `${cuts.A}%`, width: `${100 - cuts.A}%` }}>
            <i>A</i>
          </span>

          {dots.map((d) => {
            const st = d.student;
            const label = `${st.student_name} · ${fmt(d.score)}점 · ${summary.count}명 중 ${st.rank ?? "—"}등${st.needs_check ? " · 대면 확인 권장" : ""}`;
            return (
              <Link
                key={st.session_id}
                to={reviewHref(st.session_id, st.said?.question_id)}
                className={cx(s.dot, st.needs_check && s.dotCheck, hover?.student.session_id === st.session_id && s.dotOn)}
                style={{ left: `${d.x * 100}%`, bottom: 6 + d.level * STEP } as CSSProperties}
                aria-label={`${label}${st.said?.quote ? ` · "${st.said.quote}"` : ""}`}
                onPointerEnter={() => setHover(d)}
                onFocus={() => setHover(d)}
                onBlur={() => setHover(null)}
              />
            );
          })}

          {(["B", "A"] as const).map((which) => (
            <CutLine
              key={which}
              which={which}
              percent={cuts[which]}
              points={Math.round(toScore(cuts[which], max))}
              onMove={(clientX) => {
                const p = percentAt(clientX);
                if (p !== null) setDraft(moveCut(draftRef.current ?? saved, which, p));
              }}
              onStep={(delta) => {
                const base = draftRef.current ?? saved;
                setDraft(moveCut(base, which, base[which] + delta));
              }}
              onCommit={() => {
                if (draftRef.current) commit(draftRef.current);
              }}
            />
          ))}

          {hover && (
            <div className={s.tip} data-side={hover.x > 0.7 ? "end" : hover.x < 0.3 ? "start" : undefined} style={{ left: `${hover.x * 100}%`, bottom: 6 + hover.level * STEP + 22 } as CSSProperties} aria-hidden>
              <b>
                {hover.student.student_name} · {fmt(hover.score)}점 · {summary.count}명 중 {hover.student.rank ?? "—"}등
              </b>
              {hover.student.said?.quote && (
                <span>
                  {hover.student.said.criterion + 1}번 · “{hover.student.said.quote}”
                </span>
              )}
            </div>
          )}
        </div>

        <div className={s.axis} aria-hidden>
          {TICKS.map((t) => (
            <span key={t} style={{ left: `${t}%` }}>
              {Math.round(toScore(t, max))}
            </span>
          ))}
          {meanAt !== null && (
            <b className={s.mean} style={{ left: `${meanAt}%` }}>
              평균 {Math.round(summary.mean!)}점
            </b>
          )}
        </div>
      </div>

      <div className={s.foot}>
        <p className={s.grades} aria-live="polite">
          <span data-grade="A">A {counts.A}명</span>
          <span data-grade="B">B {counts.B}명</span>
          <span data-grade="C">C {counts.C}명</span>
          <small>등급 선을 끌면 인원이 바로 바뀌어요</small>
        </p>
        <a className={s.csv} href={api.gradesCsvUrl(assignmentId)} download>
          성적표 내려받기(CSV)
        </a>
      </div>
      {error && (
        <p className={s.error} role="alert">
          등급 선을 저장하지 못했어요. 다시 옮겨 주세요.
        </p>
      )}
      {notFinal && <p className={s.small}>AI 제안이 섞인 점수예요. 판단이 끝나면 확정돼요.</p>}
    </div>
  );
}

/** 끌어 옮기는 등급 선. 포인터로 끌거나 ←→로 1점씩. 놓을 때(키는 뗄 때) 저장한다. */
function CutLine({
  which,
  percent,
  points,
  onMove,
  onStep,
  onCommit,
}: {
  which: "A" | "B";
  percent: number;
  points: number;
  onMove: (clientX: number) => void;
  onStep: (delta: number) => void;
  onCommit: () => void;
}) {
  const dragging = useRef(false);
  const down = (e: PointerEvent<HTMLButtonElement>) => {
    dragging.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    if (dragging.current) onMove(e.clientX);
  };
  const up = () => {
    if (!dragging.current) return;
    dragging.current = false;
    onCommit();
  };
  const key = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    onStep(e.key === "ArrowRight" ? 1 : -1);
  };
  const keyUp = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") onCommit();
  };
  return (
    <span className={s.cut} style={{ left: `${percent}%` }}>
      <button
        type="button"
        role="slider"
        aria-label={`${which} 등급 선`}
        aria-valuemin={1}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${points}점 이상 ${which}`}
        className={s.handle}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onKeyDown={key}
        onKeyUp={keyUp}
      >
        {points}점
      </button>
    </span>
  );
}

function Attention({ assignmentId, overview }: { assignmentId: string; overview: AssignmentOverview }) {
  const { look, answers, reasons, first } = overview.attention;
  const firstCriterion = overview.criteria[0]?.index ?? 0;
  return (
    <aside className={s.attn} aria-labelledby="attention-title">
      <h2 id="attention-title" className={s.h2}>
        교수님이 직접 볼 답
      </h2>
      {look > 0 ? (
        <>
          <p className={s.big}>
            <b>{look}</b>개 <span>/ 답 {answers}개</span>
          </p>
          <ul className={s.reasons}>
            {reasons
              .filter((r) => r.count > 0)
              .map((r) => (
                <li key={r.code}>
                  <span>{r.label_ko}</span>
                  <b>{r.count}</b>
                </li>
              ))}
          </ul>
          <p className={s.rest}>
            {answers - look > 0 && `나머지 ${answers - look}개는 한 줄 근거를 읽고 묶어서 확정할 수 있어요. `}판단은 늘 교수님이 해요.
          </p>
          {first && (
            <Link to={reviewHref(first.session_id, first.question_id)} className={s.go}>
              직접 볼 답부터 보기
              <ArrowRightIcon />
            </Link>
          )}
        </>
      ) : (
        <>
          <p className={s.rest}>직접 볼 답이 없어요. 판단은 늘 교수님이 해요.</p>
          <Link to={criteriaHref(assignmentId, firstCriterion)} className={s.goQuiet}>
            기준별로 나란히 보기
            <ArrowRightIcon />
          </Link>
        </>
      )}
    </aside>
  );
}
