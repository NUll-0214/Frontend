import { Fragment } from "react";
import { cleanQuotes, describeFlags, quoteCells } from "@/domain/grounding";
import { cx } from "@/shared/lib/cx";
import s from "./grounding.module.css";

/**
 * 질문이 기댄 과제 원문. 서버가 제출물에 글자 그대로 있는지 확인한 인용만 온다.
 * 종이의 형광펜과 같은 획으로 칠해, "과제의 이 문장을 보고 물었다"가 한눈에 보이게 한다.
 */
export function EvidenceLine({ quotes, className, label = "원문 근거" }: { quotes: readonly string[] | null | undefined; className?: string; label?: string }) {
  const list = cleanQuotes(quotes);
  if (list.length === 0) return null;
  return (
    <div className={cx(s.evidence, className)} data-evidence="">
      <span className={s.evLabel} title="AI가 이 질문을 만들 때 기댄 과제 원문이에요. 학생이 낸 글에 그대로 있는 문장만 보여요.">
        {label}
      </span>
      <ul className={s.evQuotes} aria-label="과제 원문에서 그대로 옮긴 구절">
        {list.map((q) => (
          <li key={q} data-tone="ask">
            <span className={s.ink}>
              {quoteCells(q).map((cell, i) => (
                <Fragment key={i}>
                  {i > 0 && <span className={s.cellSep} aria-hidden />}
                  {cell}
                </Fragment>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 검수 표시. 알려진 표시는 이름 아래 한 줄 설명을 단다. */
export function FlagNotes({ flags, className }: { flags: readonly string[] | null | undefined; className?: string }) {
  const notes = describeFlags(flags);
  if (notes.length === 0) return null;
  return (
    <ul className={cx(s.flags, className)} data-flags="">
      {notes.map((n) => (
        <li key={n.flag} data-flag={n.flag}>
          <span className={s.flagIcon} aria-hidden>
            !
          </span>
          <span className={s.flagText}>
            <b>{n.label}</b>
            {n.explain && <span>{n.explain}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
