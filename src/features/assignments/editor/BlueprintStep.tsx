import { useRef, type KeyboardEvent } from "react";
import type { FieldError } from "@/domain/limits";
import type { Criterion } from "@/domain/types";
import { VerdictMark } from "@/shared/ui/VerdictMark";
import { BlueprintCard } from "./BlueprintCard";
import { LEVELS } from "./rubric";
import s from "./wizard.module.css";

/** 그 기준의 묻는 방식을 다 채웠는지(묻는 방향이나 고정 질문 가운데 하나). `criteriaProblems`의 "물을지" 검사와 같은 규칙. */
export function blueprintFilled(c: Criterion): boolean {
  return Boolean(c.blueprint.fixed_question?.trim() || c.blueprint.ask.trim());
}

/**
 * 묻는 방식 단계(이슈 #31): 한 화면에 기준 하나.
 * 위에 기준 탭(번호 · 기준 이름 한 줄 · 다 채웠는지), 그 아래 지금 기준의 루브릭(읽기만), 그 아래 출제 틀과 학생 화면 그림.
 * 탭은 ←→ 키로도 옮긴다. 다음 기준으로 넘어가는 건 아래 버튼 줄의 "다음"이 맡는다.
 */
export function BlueprintStep({
  criteria,
  index,
  onIndex,
  onChange,
  errors,
}: {
  criteria: Criterion[];
  index: number;
  onIndex: (i: number) => void;
  onChange: (i: number, c: Criterion) => void;
  errors: ReadonlyMap<string, FieldError>;
}) {
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const current = criteria[index];
  const move = (to: number) => {
    const n = criteria.length;
    const i = (to + n) % n;
    onIndex(i);
    tabs.current[i]?.focus();
  };
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowRight") move(index + 1);
    else if (e.key === "ArrowLeft") move(index - 1);
    else if (e.key === "Home") move(0);
    else if (e.key === "End") move(criteria.length - 1);
    else return;
    e.preventDefault();
  };
  if (!current) return null;
  return (
    <div className={s.bpStep}>
      <div className={s.bpTabs} role="tablist" aria-label="기준">
        {criteria.map((c, i) => {
          const filled = blueprintFilled(c);
          const bad = [...errors.keys()].some((k) => k.startsWith(`criteria.${i}.blueprint.`));
          return (
            <button
              key={i}
              ref={(el) => {
                tabs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`bp-tab-${i}`}
              aria-selected={i === index}
              aria-controls="bp-panel"
              tabIndex={i === index ? 0 : -1}
              className={s.bpTab}
              data-filled={filled || undefined}
              data-bad={bad || undefined}
              onClick={() => onIndex(i)}
              onKeyDown={onKey}
            >
              <span className={s.bpTabNo}>{i + 1}</span>
              <span className={s.bpTabTitle}>{c.title.trim() || "이름 없는 기준"}</span>
              <span className={s.bpTabState}>{filled ? "✓ 다 적음" : "적을 곳 남음"}</span>
            </button>
          );
        })}
      </div>

      <div id="bp-panel" role="tabpanel" aria-labelledby={`bp-tab-${index}`} className={s.bpPanel} key={index}>
        {/* 무엇을 가려내려는 질문인지 보면서 적게: 지금 기준의 루브릭(읽기만) */}
        <section className={s.bpRubric} aria-label={`기준 ${index + 1}의 루브릭`}>
          <p className={s.bpRubricTitle}>
            <span>{index + 1}</span>
            {current.title.trim() || "이름 없는 기준"}
          </p>
          <dl className={s.bpLevels}>
            {LEVELS.map((l) => (
              <div key={l.key} data-tone={l.key}>
                <dt>
                  <VerdictMark verdict={l.key} size={10} />
                  {l.label}
                </dt>
                <dd>{current.levels[l.key].trim() || "—"}</dd>
              </div>
            ))}
          </dl>
        </section>
        <BlueprintCard index={index} value={current} onChange={(c) => onChange(index, c)} errors={errors} />
      </div>
    </div>
  );
}
