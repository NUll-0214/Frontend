import { useId, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  EMPHASIS_LIMITS,
  emphasisProblem,
  keywordLabel,
  nextPlan,
  parseKeywords,
  shortTitle,
  subjectParticle,
  type CourseOverview,
  type EmphasisInput,
  type EmphasisNote,
  type StuckNote,
  type StuckPlan,
} from "@/domain/course";
import { useApi } from "@/services/ServicesContext";
import { Button } from "@/shared/ui";
import { CheckIcon, PlusIcon } from "@/shared/ui/icons";
import s from "./course.module.css";

/** 수업 화면 쿼리 키. 노트를 고친 뒤 이 키를 다시 읽어 서버가 센 숫자로 맞춘다. */
export const courseKey = (course: string) => ["course", course] as const;

type Notes = CourseOverview["notes"];

/** 캐시의 노트만 바꾼다(다시 읽기 전에 화면에 바로 보이게). */
function useNotesCache(course: string) {
  const qc = useQueryClient();
  const key = courseKey(course);
  const read = () => qc.getQueryData<CourseOverview>(key);
  const write = (fn: (notes: Notes) => Notes) => qc.setQueryData<CourseOverview>(key, (old) => (old ? { ...old, notes: fn(old.notes) } : old));
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  return { read, write, refresh };
}

/** 수업 노트 두 칸: 수업에서 강조한 내용(낱말이 답에 나온 학생 수) · 학생들이 자주 막힌 곳(다음 수업 계획). */
export function CourseNotes({ course, notes }: { course: string; notes: Notes }) {
  return (
    <section className={s.notesSec} aria-labelledby="course-notes">
      <div className={s.secHead}>
        <h2 id="course-notes">수업 노트</h2>
        <p className={s.sub}>적어 둔 노트는 이 수업에 남아요.</p>
      </div>
      <div className={s.notesGrid}>
        <EmphasisCard course={course} items={notes.emphasis} />
        <StuckCard course={course} items={notes.stuck} />
      </div>
    </section>
  );
}

// ── 수업에서 강조한 내용 ──

function EmphasisCard({ course, items }: { course: string; items: readonly EmphasisNote[] }) {
  const api = useApi();
  const cache = useNotesCache(course);
  const [failed, setFailed] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteEmphasisNote(course, id),
    onMutate: (id) => {
      setFailed(null);
      const before = cache.read()?.notes.emphasis;
      cache.write((n) => ({ ...n, emphasis: n.emphasis.filter((x) => x.id !== id) }));
      return { before };
    },
    onError: (_e, _id, ctx) => {
      if (ctx?.before) cache.write((n) => ({ ...n, emphasis: ctx.before ?? n.emphasis }));
      setFailed("지우지 못했어요. 다시 눌러 주세요.");
    },
    onSettled: () => cache.refresh(),
  });

  return (
    <div className={s.card}>
      <div className={s.cardHead}>
        <h3>수업에서 강조한 내용</h3>
        <span className={s.headNote}>판단이 아니라 낱말 찾기예요</span>
      </div>
      {items.length === 0 ? (
        <p className={s.empty}>강의에서 강조한 문장과 낱말을 적으면, 학생 답에 그 낱말이 나왔는지 세어 드려요.</p>
      ) : (
        <ul className={s.noteList}>
          {items.map((note) => (
            <EmphasisRow key={note.id} note={note} onRemove={() => remove.mutate(note.id)} />
          ))}
        </ul>
      )}
      {failed && (
        <p className={s.inlineError} role="alert">
          {failed}
        </p>
      )}
      <EmphasisForm course={course} />
    </div>
  );
}

function EmphasisRow({ note, onRemove }: { note: EmphasisNote; onRemove: () => void }) {
  const kw = keywordLabel(note.keywords);
  const quoted = `‘${kw}’${subjectParticle(kw)}`;
  return (
    <li className={s.note}>
      <div className={s.noteBody}>
        <p className={s.noteText}>“{note.text}”</p>
        <p className={s.noteMeta}>{[note.source.trim(), `찾는 낱말 ‘${kw}’`].filter(Boolean).join(" · ")}</p>
        {note.checks.length === 0 ? (
          <p className={s.noteMeta}>응시가 끝난 과제가 생기면 세어 드려요.</p>
        ) : (
          <ul className={s.checks}>
            {note.checks.map((c) => (
              <li key={c.assignment_id} className={s.check}>
                <span className={s.checkText}>
                  <span className={s.checkTitle} title={c.title}>
                    {shortTitle(c.title, 16)}
                  </span>
                  {c.total === 0 ? " · 아직 응시가 끝난 학생이 없어요" : ` · ${c.total}명 중 ${c.said}명의 답에 ${quoted} 나왔어요`}
                </span>
                {c.total > 0 && (
                  <span className={s.meter} aria-hidden>
                    <i style={{ width: `${Math.min(100, (100 * c.said) / c.total)}%` }} />
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <button type="button" className={s.textBtn} onClick={onRemove} aria-label={`“${note.text}” 지우기`}>
        지우기
      </button>
    </li>
  );
}

const EMPTY_FORM = { text: "", keywords: "", source: "" };

function EmphasisForm({ course }: { course: string }) {
  const api = useApi();
  const cache = useNotesCache(course);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [problem, setProblem] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: (input: EmphasisInput) => api.addEmphasisNote(course, input),
    onSuccess: (note) => {
      // 서버가 센 숫자(checks)가 담긴 노트를 바로 보이고, 다시 읽어 순서·숫자를 서버와 맞춘다
      cache.write((n) => ({ ...n, emphasis: n.emphasis.some((x) => x.id === note.id) ? n.emphasis : [...n.emphasis, { ...note, checks: note.checks ?? [] }] }));
      void cache.refresh();
      setForm(EMPTY_FORM);
      setOpen(false);
    },
  });

  if (!open)
    return (
      <button type="button" className={s.addBtn} onClick={() => setOpen(true)}>
        <PlusIcon />
        강조한 내용을 한 문장으로 적어 주세요
      </button>
    );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const input: EmphasisInput = { text: form.text.trim(), keywords: parseKeywords(form.keywords), source: form.source.trim() };
    const p = emphasisProblem(input);
    setProblem(p);
    if (!p) add.mutate(input);
  };
  const field = (key: keyof typeof EMPTY_FORM, label: string, placeholder: string, max: number, first = false) => (
    <label className={s.formField} htmlFor={`${id}-${key}`}>
      <span>{label}</span>
      <input
        id={`${id}-${key}`}
        value={form[key]}
        maxLength={max}
        placeholder={placeholder}
        autoFocus={first}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      />
    </label>
  );
  const error = problem ?? (add.isError ? "더하지 못했어요. 다시 눌러 주세요." : null);
  return (
    <form className={s.addForm} onSubmit={submit} aria-label="강조한 내용 더하기">
      {field("text", "강조한 문장", "예: 수분을 늘리기 전에는 심장과 신장 기능부터 본다.", EMPHASIS_LIMITS.text, true)}
      {field("keywords", "학생 답에서 찾을 낱말(쉼표로 나눠요)", "예: 심장, 신장", 120)}
      {field("source", "출처(선택)", "예: 8주차 강의", EMPHASIS_LIMITS.source)}
      <div className={s.formActions}>
        {error && (
          <p className={s.inlineError} role="alert">
            {error}
          </p>
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setOpen(false);
            setProblem(null);
          }}
        >
          취소
        </Button>
        <Button size="sm" type="submit" disabled={add.isPending}>
          {add.isPending ? "더하는 중…" : "더하기"}
        </Button>
      </div>
    </form>
  );
}

// ── 학생들이 자주 막힌 곳 ──

const PLAN_LABEL: Record<Exclude<StuckPlan, null> | "none", { text: string; hint: string }> = {
  none: { text: "다음 수업에서 다루기", hint: "누르면 다음 수업에서 다룰 곳으로 표시해요" },
  next: { text: "다음 수업에서 다루기", hint: "다뤘으면 한 번 더 눌러 주세요" },
  done: { text: "다뤘어요", hint: "다시 누르면 표시를 지워요" },
};

function StuckCard({ course, items }: { course: string; items: readonly StuckNote[] }) {
  const api = useApi();
  const cache = useNotesCache(course);
  const [failed, setFailed] = useState<string | null>(null);
  const plan = useMutation({
    mutationFn: (v: { concept: string; plan: StuckPlan }) => api.setStuckPlan(course, v.concept, v.plan),
    onMutate: (v) => {
      setFailed(null);
      const before = cache.read()?.notes.stuck;
      cache.write((n) => ({ ...n, stuck: n.stuck.map((x) => (x.concept === v.concept ? { ...x, plan: v.plan } : x)) }));
      return { before };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.before) cache.write((n) => ({ ...n, stuck: ctx.before ?? n.stuck }));
      setFailed("저장하지 못했어요. 다시 눌러 주세요.");
    },
    onSettled: () => cache.refresh(),
  });

  return (
    <div className={s.card}>
      <div className={s.cardHead}>
        <h3>학생들이 자주 막힌 곳</h3>
        <span className={s.headNote}>과제에서 저절로 모여요</span>
      </div>
      {items.length === 0 ? (
        <p className={s.empty}>여러 학생이 함께 막힌 곳이 생기면 여기에 모여요.</p>
      ) : (
        <ul className={s.noteList}>
          {items.map((it) => {
            const label = PLAN_LABEL[it.plan ?? "none"];
            return (
              <li key={it.concept} className={s.note}>
                <div className={s.noteBody}>
                  <p className={s.noteText}>{it.concept}</p>
                  {it.items.map((x) => (
                    <p key={x.assignment_id} className={s.noteMeta}>
                      <span title={x.title}>{shortTitle(x.title, 16)}</span> · {x.total}명 중 {x.count}명
                    </p>
                  ))}
                </div>
                <button
                  type="button"
                  className={s.tick}
                  data-plan={it.plan ?? "none"}
                  aria-pressed={it.plan !== null}
                  title={label.hint}
                  onClick={() => plan.mutate({ concept: it.concept, plan: nextPlan(it.plan) })}
                >
                  <span className={s.tickBox} aria-hidden>
                    {it.plan !== null && <CheckIcon />}
                  </span>
                  {label.text}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {failed && (
        <p className={s.inlineError} role="alert">
          {failed}
        </p>
      )}
    </div>
  );
}
