import type { ReportItem } from "@/domain/types";
import { basisOf, coverageOf, followUpMiss } from "@/domain/basis";
import { verdictMeta } from "@/domain/verdict";
import { FlagNotes } from "@/shared/ui";
import { VerdictMark } from "@/shared/ui/VerdictMark";
import { promptAt, quoteAt, type AnswerClock } from "../model/answerClock";
import { TimeChip } from "./TimeChip";
import a from "./answer.module.css";

/**
 * AI 제안과 이유(늘 펼쳐 있음). 판정 색 바탕에 제안·요약·교수가 정한 수준 문장,
 * 왼쪽 "이 수준으로 본 이유"(빠진 것·꼬리질문에 답하지 못함), 오른쪽 "말한 것"(인용), 아래 중립 막대.
 * 낙차 막대는 회색: 숫자만으로 결론을 만들지 않는다.
 */
export function WhyCard({ item, clock, onSeek }: { item: ReportItem; clock: AnswerClock | null; onSeek: (ms: number) => void }) {
  const basis = basisOf(item);
  const miss = followUpMiss(item);
  const cov = coverageOf(item, basis);
  const v = verdictMeta(item.verdict);
  const turnKind = (id: string | null) => item.turns.find((t) => t.id === id)?.kind;
  const hasReasons = basis.missing.length > 0 || miss !== null;
  return (
    <section className={a.why} data-tone={item.verdict} aria-label="AI 제안과 이유">
      <div className={a.whyHead}>
        <span className={a.whyVerdict}>
          <VerdictMark verdict={item.verdict} size={13} outline />
          {v.label}
        </span>
        <span className={a.tag}>AI 제안</span>
        <span className={a.sub}>판단은 교수님이 해요</span>
      </div>
      <p className={a.summary}>{item.summary}</p>
      <FlagNotes flags={item.summary_flags} className={a.flags} />
      {basis.level_sentence && (
        <p className={a.level}>
          <b>교수님이 정한 ‘{verdictMeta(basis.level).label}’</b>
          <span>{basis.level_sentence}</span>
        </p>
      )}
      <div className={a.grid}>
        <div className={a.box}>
          <h3>이 수준으로 본 이유</h3>
          <div className={a.reasons}>
            {miss && (
              <div className={a.reason} data-kind="bad">
                <i aria-hidden>✕</i>
                <b>꼬리질문에 답하지 못함</b>
                <span>“{miss.quote}”</span>
                {clock && <TimeChip ms={quoteAt(clock, miss.turnId, miss.quote)} onSeek={onSeek} what="꼬리질문 답" />}
              </div>
            )}
            {basis.missing.map((m) => (
              <div key={m.concept} className={a.reason} data-kind="bad">
                <i aria-hidden>✕</i>
                <b>물었지만 말하지 않음 · {m.concept}</b>
                {m.asked_quote && <span>물은 곳: “{m.asked_quote}”</span>}
                {clock && m.asked_turn_id && (
                  <TimeChip
                    ms={promptAt(clock, m.asked_turn_id)}
                    onSeek={onSeek}
                    text={turnKind(m.asked_turn_id) === "follow_up" ? "꼬리질문" : "질문"}
                    what={`${m.concept}을 물은 곳`}
                  />
                )}
              </div>
            ))}
            {!hasReasons && <p className={a.none}>빠진 내용이 없어요.</p>}
          </div>
          {cov && (
            <p className={a.cov}>
              <span>물은 내용 {cov.asked}개 가운데</span>
              <span className={a.covBar} aria-hidden>
                <i style={{ width: `${(cov.main / cov.asked) * 100}%` }} />
              </span>
              <b>본 답 {cov.main}개</b>
              {cov.follow !== null && (
                <>
                  <span className={a.covBar} aria-hidden>
                    <i style={{ width: `${(cov.follow / cov.asked) * 100}%` }} />
                  </span>
                  <b>꼬리 답 {cov.follow}개</b>
                </>
              )}
            </p>
          )}
        </div>
        <div className={a.box}>
          <h3>말한 것</h3>
          <div className={a.reasons}>
            {basis.said.map((sd) => (
              <div key={sd.concept} className={a.reason} data-kind="ok">
                <i aria-hidden>✓</i>
                <b>{sd.concept}</b>
                {sd.quote && <span>“{sd.quote}”</span>}
                {clock && sd.turn_id && <TimeChip ms={quoteAt(clock, sd.turn_id, sd.quote)} onSeek={onSeek} what={sd.concept} />}
              </div>
            ))}
            {basis.said.length === 0 && <p className={a.none}>물은 내용 가운데 말한 것이 없어요.</p>}
          </div>
        </div>
      </div>
      {basis.unasked.length > 0 && (
        <p className={a.unasked}>
          <b>묻지 않은 내용(참고)</b>
          {basis.unasked.join(" · ")}
        </p>
      )}
    </section>
  );
}
