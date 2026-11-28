import { useEffect, useRef } from "react";
import { LIMITS, type FieldError } from "@/domain/limits";
import type { BlueprintFocus, Criterion } from "@/domain/types";
import { BLUEPRINT_LABELS, fieldNote } from "./fields";
import { Note } from "./Note";
import { FOCUSES, LENSES } from "./rubric";
import s from "./wizard.module.css";

const NO_ERRORS: ReadonlyMap<string, FieldError> = new Map();

/**
 * 기준 하나를 어떻게 물을지. 오른쪽에는 학생 화면에서 어떻게 보일지를 그림으로 보여 준다.
 * errors: 저장 때 서버가 막은 칸(경로 → 오류). 칸 아래에 한 문장으로 보여 준다.
 */
export function BlueprintCard({ index, value, onChange, errors = NO_ERRORS }: { index: number; value: Criterion; onChange: (c: Criterion) => void; errors?: ReadonlyMap<string, FieldError> }) {
  const bp = value.blueprint;
  const set = (patch: Partial<Criterion["blueprint"]>) => onChange({ ...value, blueprint: { ...bp, ...patch } });
  const fixed = bp.fixed_question !== null;
  const where = pointerFor(bp.focus);
  const askPath = `criteria.${index}.blueprint.${fixed ? "fixed_question" : "ask"}`;
  const avoidPath = `criteria.${index}.blueprint.avoid`;
  const avoidBad = errors.has(avoidPath);
  // 접혀 있는 "묻지 말아야 할 것"에서 저장이 막히면 펼쳐서 보이게 한다(닫는 건 사용자가)
  const moreRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (avoidBad && moreRef.current) moreRef.current.open = true;
  }, [avoidBad]);
  return (
    <section className={s.bp}>
      <div className={s.bpForm}>
        <div className={s.seg} role="radiogroup" aria-label="질문 정하는 방법">
          <button type="button" role="radio" aria-checked={!fixed} onClick={() => set({ fixed_question: null })}>
            묻는 방향만 정하기
            <small>AI가 학생마다 맞춰 문장을 써요</small>
          </button>
          <button type="button" role="radio" aria-checked={fixed} onClick={() => set({ fixed_question: bp.fixed_question ?? "" })}>
            질문을 직접 쓰기
            <small>모두에게 같은 문장, 짚는 곳만 달라요</small>
          </button>
        </div>
        <label className={s.q}>
          <span>{fixed ? BLUEPRINT_LABELS.fixed_question : BLUEPRINT_LABELS.ask}</span>
          <textarea
            rows={2}
            value={fixed ? bp.fixed_question ?? "" : bp.ask}
            onChange={(e) => (fixed ? set({ fixed_question: e.target.value }) : set({ ask: e.target.value }))}
            maxLength={fixed ? LIMITS.fixedQuestion : LIMITS.ask}
            placeholder={fixed ? "예: 표시한 곳에서 1순위로 둔 진단의 근거가 된 자료는 무엇인가요?" : "예: 1순위로 둔 진단을 짚어, 그 순위를 정한 근거 자료를 묻는다"}
            aria-invalid={errors.has(askPath) || undefined}
          />
          <Note text={fieldNote(askPath, fixed ? bp.fixed_question ?? "" : bp.ask, errors)} />
        </label>
        <div className={s.q}>
          <span>학생 과제의 어디를 짚을까요</span>
          <div className={s.focus}>
            {FOCUSES.map((f) => (
              <button key={f.value} type="button" aria-pressed={bp.focus === f.value} onClick={() => set({ focus: f.value })}>
                <FocusIcon kind={f.value} />
                {f.label}
              </button>
            ))}
          </div>
        </div>
        {/* 질문을 직접 쓸 때는 각도를 고르지 않는다. 자리는 남겨 둬서 기준을 넘겨도 높이가 출렁이지 않게(이슈 #31). */}
        <div className={s.q} data-off={fixed || undefined} inert={fixed || undefined} aria-hidden={fixed || undefined}>
          <span>어떤 각도로 물을까요</span>
          <div className={s.lens}>
            {LENSES.map((l) => (
              <button key={l.label} type="button" aria-pressed={bp.lens === l.value} onClick={() => set({ lens: l.value })}>
                <b>{l.label}</b>
                <small>{l.hint}</small>
              </button>
            ))}
          </div>
        </div>
        <details className={s.more} ref={moreRef}>
          <summary>묻지 말아야 할 것이 있나요?</summary>
          <input
            value={bp.avoid}
            onChange={(e) => set({ avoid: e.target.value })}
            maxLength={LIMITS.avoid}
            placeholder="예: 약물 용량 계산은 묻지 않는다"
            aria-invalid={avoidBad || undefined}
          />
          <Note text={fieldNote(avoidPath, bp.avoid, errors)} />
        </details>
      </div>

      <figure className={s.bpPreview} aria-label="학생 화면 예시">
        <figcaption>학생에게는 이렇게 보여요</figcaption>
        <div className={s.mini}>
          <div className={s.miniPaper}>
            <MiniPage focus={bp.focus} />
          </div>
          <div className={s.miniCard}>
            <small>질문 {index + 1}</small>
            {fixed ? (
              <p>{bp.fixed_question || "여기에 쓴 문장이 그대로 나가요"}</p>
            ) : (
              <>
                <p className={s.miniWhere}>{where}</p>
                <p className={s.miniAsk}>{bp.ask.trim() || "무엇을 물을지 적으면 여기에 보여요"}</p>
              </>
            )}
            <span className={s.miniRec}>
              <i />
              0:90
            </span>
          </div>
        </div>
        <p className={s.bpNote}>{fixed ? "문장은 그대로, 짚는 곳은 학생 과제마다 찾아요." : "문장은 학생 과제의 값과 용어로 바뀌어요. 묻는 방향은 그대로예요."}</p>
      </figure>
    </section>
  );
}

function pointerFor(focus: BlueprintFocus) {
  return focus === "table" ? "표시한 표에서" : focus === "figure" ? "이 그래프에서" : focus === "handwriting" ? "표시한 줄에서" : focus === "code" ? "이 줄에서" : focus === "text" ? "표시한 문단에서" : "표시한 곳에서";
}

/** 짚는 곳 종류마다 작은 쪽 그림: 그 부분만 파란 상자로 켜진다. */
function MiniPage({ focus }: { focus: BlueprintFocus }) {
  const on = (k: BlueprintFocus) => focus === k || focus === "any";
  return (
    <svg viewBox="0 0 120 160" className={s.miniSvg} aria-hidden>
      <rect x="0.5" y="0.5" width="119" height="159" rx="2" fill="#fff" stroke="#dce1e8" />
      <rect x="12" y="12" width="60" height="5" rx="1.5" fill="#18202c" />
      <g data-on={on("text") ? "" : undefined} className={s.miniBlock}>
        <rect x="10" y="24" width="100" height="20" rx="3" />
        {[28, 33, 38].map((y) => (
          <rect key={y} x="14" y={y} width={y === 38 ? 60 : 92} height="2.4" rx="1" className={s.miniLine} />
        ))}
      </g>
      <g data-on={on("table") ? "" : undefined} className={s.miniBlock}>
        <rect x="10" y="50" width="100" height="34" rx="3" />
        {[0, 1, 2, 3].map((r) => (
          <g key={r}>
            <rect x="14" y={54 + r * 7} width="92" height="5" rx="1" className={s.miniCell} />
          </g>
        ))}
      </g>
      <g data-on={on("figure") ? "" : undefined} className={s.miniBlock}>
        <rect x="10" y="90" width="56" height="40" rx="3" />
        <polyline points="16,124 26,118 36,120 46,106 58,98" fill="none" strokeWidth="2" className={s.miniChart} />
      </g>
      <g data-on={on("handwriting") || on("code") ? "" : undefined} className={s.miniBlock}>
        <rect x="70" y="90" width="40" height="40" rx="3" />
        {[96, 104, 112, 120].map((y) => (
          <path key={y} d={`M74 ${y} q6 -3 12 0 t12 0 t8 0`} fill="none" strokeWidth="1.6" className={s.miniChart} />
        ))}
      </g>
      {[138, 144, 150].map((y) => (
        <rect key={y} x="12" y={y} width={y === 150 ? 50 : 96} height="2.4" rx="1" className={s.miniLine} />
      ))}
    </svg>
  );
}

function FocusIcon({ kind }: { kind: BlueprintFocus }) {
  const path =
    kind === "table"
      ? "M3 5h18v14H3zM3 10h18M3 15h18M9 5v14"
      : kind === "figure"
        ? "M4 19V5M4 19h16M7 15l4-4 3 3 5-6"
        : kind === "text"
          ? "M4 6h16M4 10h16M4 14h10M4 18h13"
          : kind === "handwriting"
            ? "M4 17c3-6 5 4 8-2s4 3 8-3"
            : kind === "code"
              ? "M9 8l-4 4 4 4M15 8l4 4-4 4"
              : "M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z";
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={path} />
    </svg>
  );
}
