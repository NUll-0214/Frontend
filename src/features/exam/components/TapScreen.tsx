import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Question } from "@/domain/types";
import type { PaperPick } from "@/features/paper/Paper";
import { CodeView } from "@/shared/ui";
import { RegionCrop, pageImageUrl } from "@/shared/ui/RegionCrop";
import { cx } from "@/shared/lib/cx";
import { useLatest } from "@/shared/lib/hooks";
import { Ask, Panel, Where } from "./Thread";
import { Guide } from "./Guide";
import { play } from "@/shared/lib/sound";
import s from "./exam.module.css";

/**
 * 손으로 답하기. 다른 화면의 AI는 이 화면을 볼 수 없다.
 * 누르면 바로 제출하고, 시간이 다 되면 고르지 않은 채로 제출한다.
 * 넓은 화면에서는 책상 위 종이에서 직접 고르고(`onPickable`로 종이에 알린다), 좁은 화면에서는 보기 목록에서 고른다.
 */
export function TapScreen({
  sessionId,
  question,
  onSubmit,
  busy,
  staged,
  onPickable,
}: {
  sessionId: string;
  question: Question;
  onSubmit: (selected: string[], elapsedMs: number) => void;
  busy: boolean;
  staged: boolean;
  onPickable: (pick: PaperPick | null) => void;
}) {
  const task = question.tap_task;
  const [picked, setPicked] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const start = useRef(performance.now());
  const sent = useRef(false);
  const submit = useLatest((sel: string[]) => {
    if (sent.current) return;
    sent.current = true;
    onSubmit(sel, performance.now() - start.current);
  });

  useEffect(() => {
    const t = window.setInterval(() => {
      const el = performance.now() - start.current;
      setElapsed(el);
      if (el >= task.time_limit_sec * 1000) submit.current([]);
    }, 100);
    return () => window.clearInterval(t);
  }, [task.time_limit_sec, submit]);

  useEffect(() => play("question"), []);
  const pick = useLatest((id: string) => {
    if (sent.current) return;
    play("select");
    setPicked(id); // 고른 곳은 "기록하는 중" 동안 강조된 채로 남는다
    submit.current([id]);
  });

  const line = task.choice_kind === "line";
  const tellPaper = useLatest(onPickable);
  useLayoutEffect(() => {
    if (!staged) return;
    tellPaper.current({
      kind: task.choice_kind,
      ids: task.choices.map((c) => c.id),
      path: question.anchor.kind === "code" ? question.anchor.path : undefined,
      picked,
      onPick: (id) => pick.current(id),
    });
    // 같은 레이아웃 효과에서 치운다: 화면이 다시 그려질 때 새 고르기보다 늦게 지워지는 일이 없게.
    return () => tellPaper.current(null);
  }, [staged, picked, task, question.anchor, tellPaper, pick]);

  const left = Math.max(0, task.time_limit_sec - elapsed / 1000);
  const region = task.choice_kind === "region";
  const thing = line ? "줄" : region ? "곳" : "문단";
  const timer = (
    <>
      <div className={s.tapBar} aria-hidden>
        <b style={{ width: `${(left / task.time_limit_sec) * 100}%` }} />
      </div>
      <p className={s.tapHint}>
        <span>{busy ? "기록하는 중이에요" : `${staged ? "왼쪽 제출물에서" : "위에서"} ${thing}${region ? "을" : "을"} 누르면 바로 넘어가요`}</span>
        <b aria-live="off">{Math.ceil(left)}초</b>
      </p>
    </>
  );

  return (
    <Panel staged={staged} dock={timer}>
      <Guide mood="ask" say="이번엔 손으로 짚어 주세요" />
      <Where label={`질문 ${question.order}`} place="손으로 답하기" />
      <div className={s.now}>
        <p className={s.next}>이번엔 말 대신 손으로 답해 주세요</p>
        <Ask small>{task.prompt}</Ask>
      </div>
      {!staged &&
        (region ? (
          <div className={s.tapRegions} role="listbox" aria-label="제출물에서 고르기">
            {task.choices.map((c) => (
              <button
                key={c.id}
                type="button"
                role="option"
                aria-selected={picked === c.id}
                className={cx(s.tapRegion, picked === c.id && s.tapRegionPicked)}
                onClick={() => pick.current(c.id)}
              >
                {c.box && c.page ? <RegionCrop src={pageImageUrl(sessionId, c.page, 1200)} box={c.box} pad={0.02} showBox={false} /> : <span className={s.paraMeta}>{c.text}</span>}
                <span className={s.tapRegionLabel}>{c.label}</span>
              </button>
            ))}
          </div>
        ) : line ? (
          <div className={s.inlineCode}>
            <div className={s.inlineHead}>
              <span>{question.anchor.kind === "code" ? question.anchor.path : "제출한 코드"}</span>
              <span>한 줄을 고르세요</span>
            </div>
            <CodeView
              className={s.inlineCodeBody}
              label="코드 줄 고르기"
              lines={task.choices.map((c) => ({ number: Number(c.id), text: c.text }))}
              picked={picked ? Number(picked) : null}
              onPick={(n) => pick.current(String(n))}
            />
          </div>
        ) : (
          <div className={s.tapPaper} role="listbox" aria-label="문단 고르기">
            {task.choices.map((c) => (
              <button
                key={c.id}
                type="button"
                role="option"
                aria-selected={picked === c.id}
                className={cx(s.para, "no-copy", picked === c.id && s.paraPicked)}
                onClick={() => pick.current(c.id)}
              >
                <span className={s.paraMeta}>{c.label}</span>
                {c.text}
              </button>
            ))}
          </div>
        ))}
    </Panel>
  );
}
