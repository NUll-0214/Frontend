import { LIMITS, type FieldError } from "@/domain/limits";
import type { Criterion } from "@/domain/types";
import { cx } from "@/shared/lib/cx";
import { VerdictMark } from "@/shared/ui/VerdictMark";
import { fieldNote } from "./fields";
import { Note } from "./Note";
import { LEVELS, MAX_CRITERIA, WEIGHT_MAX, WEIGHT_MIN, emptyCriterion, weightTotal } from "./rubric";
import s from "./wizard.module.css";

const NO_ERRORS: ReadonlyMap<string, FieldError> = new Map();

/** 기준 한 줄에서 아직 비어 있는 칸 수(기준 문장 + 세 수준). */
export function emptyCells(c: Criterion): number {
  return [c.title, c.levels.understood, c.levels.partial, c.levels.not_explained].filter((v) => !v.trim()).length;
}

/**
 * 교수님이 익숙한 모양 그대로의 루브릭 표: 줄은 기준, 칸은 수준(이슈 #31).
 * 평소에는 읽는 표로 보이고(칸 테두리 없음, 글 길이만큼 줄 높이), 칸을 누르면 그 칸만 고치는 모양이 된다.
 * 빈 칸은 점선으로, 글자 수 한도에 닿은 칸은 빨간 선으로 표 안에서 바로 보인다. 기준마다 "다 적음 / n칸 남음".
 * errors: 저장 때 서버가 막은 칸(경로 → 오류). 칸 아래에 한 문장으로 보여 준다.
 */
export function RubricTable({
  criteria,
  onChange,
  onWeight,
  errors = NO_ERRORS,
}: {
  criteria: Criterion[];
  onChange: (next: Criterion[]) => void;
  /** 교수가 배점 칸을 고쳤다(비우면 undefined). 없으면 배점 칸을 그리지 않는다. */
  onWeight?: (index: number, weight: number | undefined) => void;
  errors?: ReadonlyMap<string, FieldError>;
}) {
  const set = (i: number, c: Criterion) => onChange(criteria.map((x, k) => (k === i ? c : x)));
  const weighted = Boolean(onWeight);
  const allEmpty = criteria.every((c) => c.weight === undefined);
  return (
    <>
      <div className={cx(s.rubric, weighted && s.rubricWeighted)} role="table" aria-label="루브릭">
        <div className={s.rubricHead} role="row">
          <span role="columnheader">학생이 할 수 있어야 하는 것</span>
          {LEVELS.map((l) => (
            <span key={l.key} role="columnheader" data-tone={l.key}>
              <b>
                <VerdictMark verdict={l.key} size={12} />
                {l.label}
              </b>
              <small>{l.hint}</small>
            </span>
          ))}
          {weighted && (
            <span role="columnheader">
              배점
              <small>점</small>
            </span>
          )}
        </div>
        {criteria.map((c, i) => {
          const left = emptyCells(c);
          return (
          <div key={i} className={s.rubricRow} role="row">
            <div className={s.rubricTitle} role="cell" data-empty={!c.title.trim() || undefined} data-full={c.title.length >= LIMITS.criterionTitle || undefined}>
              <span className={s.rubricNo}>{i + 1}</span>
              <textarea
                value={c.title}
                onChange={(e) => set(i, { ...c, title: e.target.value })}
                rows={2}
                maxLength={LIMITS.criterionTitle}
                placeholder="예: 사정 자료로 진단의 우선순위를 설명할 수 있다"
                aria-label={`기준 ${i + 1}`}
                aria-invalid={errors.has(`criteria.${i}.title`) || undefined}
              />
              <Note text={fieldNote(`criteria.${i}.title`, c.title, errors)} />
              <span className={s.rubricLeft} data-done={left === 0 || undefined}>
                {left === 0 ? "다 적음" : `${left}칸 남음`}
              </span>
              {criteria.length > 1 && (
                <button type="button" onClick={() => onChange(criteria.filter((_, k) => k !== i))} aria-label={`기준 ${i + 1} 지우기`}>
                  지우기
                </button>
              )}
            </div>
            {LEVELS.map((l) => (
              <label
                key={l.key}
                className={cx(s.rubricCell)}
                data-tone={l.key}
                role="cell"
                data-empty={!c.levels[l.key].trim() || undefined}
                data-full={c.levels[l.key].length >= LIMITS.level || undefined}
              >
                <span className={s.cellLevel} aria-hidden>
                  <VerdictMark verdict={l.key} size={10} />
                  {l.label}
                </span>
                <textarea
                  value={c.levels[l.key]}
                  onChange={(e) =>
                    set(i, {
                      ...c,
                      levels: { ...c.levels, [l.key]: e.target.value },
                    })
                  }
                  rows={2}
                  maxLength={LIMITS.level}
                  placeholder={l.key === "understood" ? "예: 자료 두 개 이상을 진단과 이어 말한다" : l.key === "partial" ? "예: 근거를 하나만 댄다" : "예: 교과서 원칙만 말한다"}
                  aria-label={`기준 ${i + 1} ${l.label}`}
                  aria-invalid={errors.has(`criteria.${i}.levels.${l.key}`) || undefined}
                />
                <Note text={fieldNote(`criteria.${i}.levels.${l.key}`, c.levels[l.key], errors)} />
              </label>
            ))}
            {onWeight && (
              <label className={s.rubricWeight} role="cell">
                <span className={s.weightLabel}>배점</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={WEIGHT_MIN}
                  max={WEIGHT_MAX}
                  step={1}
                  value={c.weight ?? ""}
                  placeholder="–"
                  onChange={(e) => onWeight(i, e.target.value === "" ? undefined : Number(e.target.value))}
                  aria-label={`기준 ${i + 1} 배점`}
                  aria-invalid={errors.has(`criteria.${i}.weight`) || undefined}
                />
                <span aria-hidden>점</span>
              </label>
            )}
          </div>
          );
        })}
        {criteria.length < MAX_CRITERIA && (
          <button type="button" className={s.rubricAdd} onClick={() => onChange([...criteria, emptyCriterion()])}>
            + 기준 더하기{" "}
            <small>
              {criteria.length} / {MAX_CRITERIA} · 기준마다 질문이 하나씩 나가요
            </small>
          </button>
        )}
      </div>
      {weighted && (
        <p className={s.weightSum} aria-live="polite">
          {allEmpty ? "배점을 비워 두면 기준마다 고르게 나눠요." : `합계 ${weightTotal(criteria)}점`}
        </p>
      )}
    </>
  );
}
