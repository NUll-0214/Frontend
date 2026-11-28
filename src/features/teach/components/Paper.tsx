import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cx } from "@/shared/lib/cx";
import type { TeachPlan } from "../model/plan";
import type { Note } from "../model/teachMachine";
import { ZzongLegacy, type ZzongMood } from "./ZzongLegacy";
import s from "../teach.module.css";

export type Audience = "student" | "professor";

interface Props {
  plan: TeachPlan;
  lit: string[];
  gaps: string[];
  anchor: string | null;
  marked: string[];
  notes: Note[];
  audience: Audience;
  mood: ZzongMood;
  getLevel: () => number;
  started: boolean;
}

const signature = (n: Note) => `${n.id}:${n.status ?? n.kind}`;

/**
 * 학생이 낸 과제 한 쪽. 설명한 문장은 잉크가 진해지고, 쫑이가 여백에 받아 적는다.
 * 넓은 화면에서는 오른쪽 여백에, 좁은 화면에서는 문단 바로 아래에 필기가 붙는다.
 */
export function Paper({ plan, lit, gaps, anchor, marked, notes, audience, mood, getLevel, started }: Props) {
  const sheet = useRef<HTMLDivElement>(null);
  const noteEls = useRef(new Map<string, HTMLElement>());
  const rowEls = useRef(new Map<string, HTMLElement>());
  const seen = useRef(new Set<string>());
  const [top, setTop] = useState(110);
  const [writing, setWriting] = useState(false);

  // 쫑이는 방금 적은(또는 고쳐 적은) 필기 옆으로 간다
  useLayoutEffect(() => {
    const changed = [...notes].reverse().find((n) => !seen.current.has(signature(n)));
    seen.current = new Set(notes.map(signature));
    const box = sheet.current?.getBoundingClientRect();
    if (!changed || !box) return;
    const el = noteEls.current.get(changed.id);
    if (!el) return;
    const r = el.getBoundingClientRect();
    setTop(Math.max(90, r.top - box.top + r.height / 2 - 70));
    setWriting(true);
    const t = window.setTimeout(() => setWriting(false), 1500);
    return () => window.clearTimeout(t);
  }, [notes]);

  // 새 질문이 짚은 문단으로 먼저 내려가 있는다
  useEffect(() => {
    const box = sheet.current?.getBoundingClientRect();
    const row = plan.paragraphs.find((p) => p.sentences.some((x) => x.id === anchor));
    const el = row && rowEls.current.get(row.id);
    if (box && el && notes.every((n) => n.row !== row.id)) setTop(Math.max(90, el.getBoundingClientRect().top - box.top - 10));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchor]);

  return (
    <div ref={sheet} className={cx(s.sheet, started && s.sheetStarted, "no-copy")}>
      <div className={s.scribe} style={{ top }}>
        <ZzongLegacy mood={mood} pen writing={writing} getLevel={getLevel} />
      </div>
      <div className={s.runhead}>
        <span>
          {plan.course} · {plan.title}
        </span>
        <span>
          {plan.student} · {plan.pageLabel}
        </span>
      </div>
      <h2 className={s.heading}>{plan.heading}</h2>
      {plan.paragraphs.map((p) => (
        <div
          key={p.id}
          className={s.row}
          ref={(el) => {
            if (el) rowEls.current.set(p.id, el);
          }}
        >
          <p>
            {p.sentences.map((x) => (
              <span key={x.id} className={cx(s.sentence, marked.includes(x.id) && s.anchor, lit.includes(x.id) && s.lit, gaps.includes(x.id) && s.gap)}>
                {x.text.split(" ").map((w, i) => (
                  <i key={i} style={{ transitionDelay: `${i * 110}ms` }}>
                    {w}{" "}
                  </i>
                ))}
              </span>
            ))}
          </p>
          <div className={s.margin}>
            {notes
              .filter((n) => n.row === p.id)
              .map((n) => (
                <div
                  key={n.id}
                  ref={(el) => {
                    if (el) noteEls.current.set(n.id, el);
                  }}
                >
                  <NoteView note={n} audience={audience} />
                </div>
              ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** 학생에게는 되묻기가 맞았는지 틀렸는지 알려 주지 않는다. 교수님 화면에서만 사실을 적는다. */
function chipOf(note: Note, audience: Audience): { label: string; tone: "ok" | "warn" | "plain" } | null {
  if (note.kind === "blank") return audience === "professor" ? { label: "빈칸", tone: "warn" } : { label: "아직 못 들었어요", tone: "plain" };
  if (note.kind !== "check") return null;
  if (note.status === "asked") return { label: "쫑이가 되묻는 중", tone: "plain" };
  if (note.status === "corrected") return { label: audience === "professor" ? "학생이 바로잡음" : "내가 바로잡음", tone: "ok" };
  if (audience === "student") return null;
  if (note.status === "accepted") return { label: "틀린 되묻기에 그렇다고 함", tone: "warn" };
  if (note.status === "confirmed") return { label: "맞는 되묻기에 그렇다고 함", tone: "ok" };
  if (note.status === "disputed") return { label: "맞는 되묻기에 아니라고 함", tone: "warn" };
  return { label: "대답 없음", tone: "plain" };
}

function NoteView({ note, audience }: { note: Note; audience: Audience }) {
  const chip = chipOf(note, audience);
  const fixed = note.status === "corrected";
  return (
    <div className={cx(s.note, fixed && s.noteFixed)}>
      {note.kind === "taught" && (
        <svg className={s.arrow} viewBox="0 0 26 18" aria-hidden>
          <path d="M25 9C17 4 9 5 2 10M2 10l7-5M2 10l8 3" />
        </svg>
      )}
      {chip && <span className={cx(s.chip, s[`chip_${chip.tone}`])}>{chip.label}</span>}
      <span className={s.write}>
        <span className={s.strike}>{note.text}</span>
      </span>
      {fixed && note.fixedText && <span className={s.rewrite}>{note.fixedText}</span>}
      {note.kind === "blank" && audience === "professor" && <span className={s.blankBox}>과제에는 적혀 있음</span>}
    </div>
  );
}
