import type { ReactNode } from "react";
import type { ReportItem, Verdict } from "@/domain/types";
import { COMMENT_MAX, type Adjust } from "@/domain/basis";
import { VERDICTS } from "@/domain/verdict";
import { Kbd } from "@/shared/ui";
import { CheckIcon } from "@/shared/ui/icons";
import { VerdictMark } from "@/shared/ui/VerdictMark";
import a from "./answer.module.css";

const ADJUST_LABEL: Record<Adjust, string> = { [-1]: "조금 덜", 0: "그대로", 1: "조금 더" };

/**
 * 아래 고정 판단 줄: 판단 셋(1·2·3, 교수가 정한 수준 문장 두 줄까지) + 같은 수준 안에서 −·＋(판단한 뒤에만)
 * + 학생에게 보낼 한마디(포커스를 잃거나 Enter에 저장) + "AI는 근거만 제시합니다…".
 */
export function JudgeBar({
  item,
  adjust,
  comment,
  commentPending,
  saved,
  error,
  disclaimer,
  next,
  onDecide,
  onAdjust,
  onComment,
  onCommentCommit,
}: {
  item: ReportItem;
  adjust: Adjust;
  comment: string;
  /** 판단 전에 적은 한마디: 판단을 고르면 함께 저장된다. */
  commentPending: boolean;
  saved: string | null;
  error: string | null;
  disclaimer: string;
  next: ReactNode;
  onDecide: (v: Verdict) => void;
  onAdjust: (delta: -1 | 1) => void;
  onComment: (text: string) => void;
  onCommentCommit: () => void;
}) {
  const levels = item.criterion?.levels;
  const judged = item.professor_verdict !== null;
  return (
    <footer className={a.judge}>
      <div className={a.judgeHead}>
        <b>질문 {item.order} 교수 판단</b>
        {error && (
          <span role="alert" className={a.error}>
            {error}
          </span>
        )}
        <span role="status" aria-live="polite" className={a.saved}>
          {!error && saved && (
            <>
              <CheckIcon />
              {saved}
            </>
          )}
        </span>
      </div>
      <div className={a.judgeRow}>
        <div role="radiogroup" aria-label={`질문 ${item.order} 교수 판단`} className={a.verdicts}>
          {VERDICTS.map((v) => (
            <button key={v.value} type="button" role="radio" className={a.jb} data-tone={v.value} aria-checked={item.professor_verdict === v.value} onClick={() => onDecide(v.value)}>
              <Kbd>{v.key}</Kbd>
              <span className={a.jText}>
                <span className={a.jName}>
                  <VerdictMark verdict={v.value} size={13} />
                  {v.label}
                </span>
                {levels?.[v.value] && (
                  <span className={a.jLevel} title={levels[v.value]}>
                    {levels[v.value]}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
        <div className={a.adj} data-off={judged ? undefined : ""} role="group" aria-label="같은 수준 안에서 조정">
          <small>같은 수준 안에서</small>
          <div>
            <button type="button" disabled={!judged || adjust === -1} aria-label="조금 덜" aria-pressed={adjust === -1} onClick={() => onAdjust(-1)}>
              −
            </button>
            <span className={a.adjNow} aria-live="polite">
              {ADJUST_LABEL[adjust]}
            </span>
            <button type="button" disabled={!judged || adjust === 1} aria-label="조금 더" aria-pressed={adjust === 1} onClick={() => onAdjust(1)}>
              ＋
            </button>
          </div>
        </div>
      </div>
      <div className={a.comment}>
        <label htmlFor="review-comment">학생에게 보낼 한마디</label>
        <input
          id="review-comment"
          type="text"
          value={comment}
          maxLength={COMMENT_MAX}
          placeholder="한 줄로 적어 주세요"
          onChange={(e) => onComment(e.target.value)}
          onBlur={onCommentCommit}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onCommentCommit();
            }
          }}
        />
        <small>{commentPending ? "판단을 고르면 함께 저장돼요" : "결과를 보낼 때 함께 나가요"}</small>
      </div>
      <div className={a.judgeFoot}>
        <span>{disclaimer}</span>
        {next}
      </div>
    </footer>
  );
}
