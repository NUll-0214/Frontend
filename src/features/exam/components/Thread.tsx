import { useEffect, useRef, type ReactNode } from "react";
import type { Question, Turn } from "@/domain/types";
import { cx } from "@/shared/lib/cx";
import s from "./exam.module.css";

/**
 * 한 단계의 내용과 아래 조작부를 담는 틀.
 * 넓은 화면에서는 무대의 질문 카드 안에, 좁은 화면에서는 위는 내용·아래는 엄지가 닿는 막대로 놓인다.
 */
export function Panel({ staged, children, dock, follow = false }: { staged: boolean; children: ReactNode; dock?: ReactNode; follow?: boolean }) {
  const body = useRef<HTMLDivElement>(null);
  // 문답이 쌓여 카드가 화면보다 길어지면 지금 답할 질문(맨 아래)이 보이게 한다.
  useEffect(() => {
    const el = body.current;
    if (follow && el && el.scrollHeight > el.clientHeight) el.scrollTop = el.scrollHeight;
  });
  if (staged)
    return (
      <>
        <div ref={body} className={s.cardBody}>
          {children}
        </div>
        {dock && <div className={s.cardDock}>{dock}</div>}
      </>
    );
  return (
    <div className={s.mScreen}>
      <div className={s.mColumn}>
        <div className={s.thread} aria-live="polite">
          {children}
        </div>
        {dock && <div className={s.dock}>{dock}</div>}
      </div>
    </div>
  );
}

/** 카드 맨 위 한 줄: 몇 번째 질문이고 어디를 짚었는지. */
export function Where({ label, place, tag }: { label: string; place?: string; tag?: string }) {
  return (
    <p className={s.where}>
      <b>{label}</b>
      {place && <span>{place}</span>}
      {tag && <em>{tag}</em>}
    </p>
  );
}

/** 지금 답할 질문. */
export function Ask({ children, small }: { children: ReactNode; small?: boolean }) {
  return <p className={cx(s.ask, small && s.askSm, "no-copy")}>{children}</p>;
}

/** 이미 지나간 문답 한 쌍: 물은 말은 작게, 학생이 한 말은 들린 그대로. */
export function Exchange({ prompt, transcript, clamp }: { prompt: string; transcript: string | null; clamp?: boolean }) {
  return (
    <div className={s.exchange}>
      <p className={cx(s.past, "no-copy")}>{prompt}</p>
      <blockquote className={cx(s.heard, clamp && s.heardClamp)}>
        <small>이렇게 들렸어요</small>
        {transcript || "(들린 말이 없어요)"}
      </blockquote>
    </div>
  );
}

/** 질문 하나의 지나간 문답들. `until` 턴 앞까지만 보여 준다(없으면 답한 것 전부). */
export function History({ question, until, clamp }: { question: Question; until?: Turn; clamp?: boolean }) {
  const earlier = question.turns.filter((t) => t.id !== until?.id && t.status === "answered");
  return (
    <>
      {earlier.map((t) => (
        <Exchange key={t.id} prompt={t.kind === "main" ? question.prompt : t.prompt} transcript={t.transcript} clamp={clamp} />
      ))}
    </>
  );
}
