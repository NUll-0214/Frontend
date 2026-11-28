import { forwardRef, type DragEvent } from "react";
import { Link } from "react-router";
import type { Verdict } from "@/domain/types";
import { VERDICTS } from "@/domain/verdict";
import { formatDuration, stepAdjust, type Adjust, type CriterionAnswer } from "@/domain/criterionAnswers";
import { Kbd } from "@/shared/ui";
import { VerdictMark } from "@/shared/ui/VerdictMark";
import { cx } from "@/shared/lib/cx";
import s from "./criteria.module.css";

interface Props {
  answer: CriterionAnswer;
  selected: boolean;
  /** 이 카드가 막 다른 줄로 옮겨 왔다(잠깐 나타나기 효과). */
  arrived: boolean;
  playing: boolean;
  reviewHref: string;
  onSelect(): void;
  onPlay(): void;
  onJudge(verdict: Verdict, adjust: Adjust): void;
  onDragStart(e: DragEvent<HTMLElement>): void;
  onDragEnd(): void;
}

const ADJUST_MARK: Record<Adjust, string> = { [-1]: "−", 0: "", 1: "＋" };

/**
 * 학생 한 명의 답 카드. 순서 숫자·끌기 손잡이는 그리지 않는다(숫자를 붙이면 AI가 등수를 매긴 것처럼 보인다).
 * 고른 카드에만 판단 버튼 줄이 열린다.
 */
export const AnswerCard = forwardRef<HTMLDivElement, Props>(function AnswerCard(
  { answer: a, selected, arrived, playing, reviewHref, onSelect, onPlay, onJudge, onDragStart, onDragEnd },
  ref,
) {
  const duration = formatDuration(a.duration_sec);
  const verdictLabel = VERDICTS.find((x) => x.value === a.verdict)?.label ?? "";
  const status = a.by_professor ? `교수 판단 ${verdictLabel}${a.adjust ? (a.adjust > 0 ? " 조금 더" : " 조금 덜") : ""}` : `AI 제안 ${verdictLabel}`;
  return (
    <div
      ref={ref}
      role="group"
      aria-label={`${a.student_name} · ${status}`}
      aria-current={selected ? "true" : undefined}
      tabIndex={selected ? 0 : -1}
      className={cx(s.card, selected && s.cardOn)}
      data-arrived={arrived ? "" : undefined}
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onSelect}
    >
      <div className={s.cardHead}>
        <span className={s.name}>{a.student_name}</span>
        {a.by_professor ? (
          <span className={s.done}>
            ✓ 교수 판단{a.adjust ? <b aria-hidden> {ADJUST_MARK[a.adjust]}</b> : null}
          </span>
        ) : (
          <span className={s.ai}>AI 제안</span>
        )}
      </div>
      {a.summary && <p className={s.summary}>{a.summary}</p>}
      {(a.quote || a.audio_url) && (
        <div className={s.quote}>
          {a.audio_url ? (
            <button
              type="button"
              className={cx(s.play, playing && s.playOn)}
              aria-label={playing ? `${a.student_name} 녹음 멈추기` : `${a.student_name} 녹음 듣기`}
              aria-pressed={playing}
              onClick={(e) => {
                e.stopPropagation();
                onPlay();
              }}
            />
          ) : null}
          <span>
            {a.quote ? `“${a.quote}”` : "녹음만 있어요"}
            {duration && <span className={s.dur}> {duration}</span>}
          </span>
        </div>
      )}
      {(a.concepts_explained.length > 0 || a.concepts_missing.length > 0) && (
        <ul className={s.chips} aria-label="말한 것과 빠진 것">
          {a.concepts_explained.map((c) => (
            <li key={`ok-${c}`} className={s.chipOk}>
              <span className={s.srOnly}>말한 것: </span>
              {c}
            </li>
          ))}
          {a.concepts_missing.map((c) => (
            <li key={`miss-${c}`} className={s.chipMiss}>
              <span className={s.srOnly}>빠진 것: </span>
              {c}
            </li>
          ))}
        </ul>
      )}
      {a.look && <p className={s.look}>직접 볼 답 · {a.look.label_ko}</p>}
      {selected && (
        <div className={s.judge} onClick={(e) => e.stopPropagation()}>
          <div className={s.judgeRow} role="group" aria-label="판단">
            {VERDICTS.map((v) => (
              <button
                key={v.value}
                type="button"
                data-tone={v.value}
                className={cx(s.j, a.verdict === v.value && s.jCur)}
                aria-pressed={a.by_professor && a.verdict === v.value}
                onClick={() => onJudge(v.value, a.verdict === v.value ? a.adjust : 0)}
              >
                <Kbd>{v.key}</Kbd>
                <VerdictMark verdict={v.value} />
                {v.label}
              </button>
            ))}
          </div>
          <div className={s.judgeRow}>
            <span className={s.adjLabel}>같은 수준 안에서</span>
            <button
              type="button"
              className={cx(s.adj, a.by_professor && a.adjust === -1 && s.adjOn)}
              aria-pressed={a.by_professor && a.adjust === -1}
              disabled={a.by_professor && a.adjust === -1}
              onClick={() => onJudge(a.verdict, stepAdjust(a.adjust, -1))}
            >
              <Kbd>-</Kbd> 조금 덜
            </button>
            <button
              type="button"
              className={cx(s.adj, a.by_professor && a.adjust === 1 && s.adjOn)}
              aria-pressed={a.by_professor && a.adjust === 1}
              disabled={a.by_professor && a.adjust === 1}
              onClick={() => onJudge(a.verdict, stepAdjust(a.adjust, 1))}
            >
              <Kbd>+</Kbd> 조금 더
            </button>
            <Link to={reviewHref} className={s.open}>
              전체 답 보기 <Kbd>↵</Kbd>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
});
