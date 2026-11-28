import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AiMode, Assignment, Criterion, ExamMode, RecordingSetting, ReviewMode } from "@/domain/types";
import { type ExamPreset, applyExamPreset, examPresetOf } from "@/domain/examPreset";
import { defaultAiMode } from "@/domain/health";
import { LIMITS } from "@/domain/limits";
import { ApiError } from "@/services/api/ExplainApi";
import { useApi } from "@/services/ServicesContext";
import { Button, Field, inputClass } from "@/shared/ui";
import { cx } from "@/shared/lib/cx";
import { BlueprintStep, blueprintFilled } from "./BlueprintStep";
import { ExamStep } from "./ExamStep";
import { COURSE_MAX, RUBRIC_TEXT_MAX, TITLE_MAX, fieldNote, fieldSpec, firstProblem, limitNote, liveFieldErrors } from "./fields";
import { initialRecording, recordingForExamMode, recordingInput } from "./recordingSetting";
import { RubricTable } from "./RubricTable";
import { MAX_CRITERIA, cleanCriteria, criteriaProblems, emptyCriterion, spreadWeights, weightsChosen } from "./rubric";
import s from "./wizard.module.css";

const STEPS = ["과제", "루브릭", "묻는 방식", "응시 방식"] as const;

/** 저장할 때 보낸 칸들(저장이 막혔을 때 어느 칸을 고쳤는지 비교한다). `recording`은 서버로 가는 값 그대로. */
type SaveForm = { course: string; title: string; instructions: string; criteria: Criterion[]; recording: RecordingSetting };

/**
 * 과제 만들기·고치기를 네 단계로: 과제 → 루브릭 → 묻는 방식(기준 하나씩) → 응시 방식(질문 셋 + 요약).
 * 한 번에 한 가지만 묻고, 각 단계에서 학생에게 어떻게 보일지 그림으로 보여 준다.
 */
export function AssignmentEditor({ initial, course: presetCourse = "" }: { initial?: Assignment; /** 새 과제를 만들 때 미리 채울 과목 이름. */ course?: string }) {
  const api = useApi();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const health = useQuery({ queryKey: ["health"], queryFn: () => api.health() });
  const [step, setStep] = useState(0);
  /** 묻는 방식 단계에서 지금 보는 기준(이슈 #31: 한 화면에 기준 하나). */
  const [bpIndex, setBpIndex] = useState(0);
  const [course, setCourse] = useState(initial?.course ?? presetCourse.slice(0, COURSE_MAX));
  const [title, setTitle] = useState(initial?.title ?? "");
  const [instructions, setInstructions] = useState(initial?.instructions ?? "");
  const [rubricText, setRubricText] = useState("");
  // 배점: 교수가 숫자를 직접 고친 적이 없으면(새 과제·고르게 나눈 과제·배점을 모르는 예전 서버) 기준 수에 맞춰 늘 고르게 나눠 보여 준다.
  const [weightsTouched, setWeightsTouched] = useState(() => weightsChosen(initial?.criteria ?? []));
  const [criteria, setCriteria] = useState<Criterion[]>(() => {
    const c = initial?.criteria ?? [];
    return weightsChosen(c) ? c : spreadWeights(c);
  });
  /** 기준을 더하고 빼고 고친다. 배점을 직접 고친 적이 없으면 기준 수에 맞춰 다시 고르게 나눈다. */
  const changeRubric = (next: Criterion[]) => setCriteria(weightsTouched ? next : spreadWeights(next));
  const changeWeight = (index: number, weight: number | undefined) => {
    setWeightsTouched(true);
    setCriteria((prev) => prev.map((c, k) => (k === index ? { ...c, weight } : c)));
  };
  const [examMode, setExamMode] = useState<ExamMode>(initial?.exam_mode ?? "voice_only");
  const [reviewMode, setReviewMode] = useState<ReviewMode>(initial?.review_mode ?? "review");
  const [recording, setRecording] = useState<RecordingSetting>(() => initialRecording(initial?.recording));
  /** 응시 방식 카드를 고른다. 휴대폰 하나로·음성만은 기록 방식도 정하고, 화면 녹화가 안 되는 방식에서는 `screen`을 뺀다. */
  const choosePreset = (preset: ExamPreset) => {
    const next = applyExamPreset(preset, recording);
    setExamMode(next.examMode);
    setRecording(recordingForExamMode(next.recording, next.examMode));
  };
  const preset = examPresetOf(examMode, recording);
  const [tried, setTried] = useState(false);
  const mode: AiMode = initial?.mode ?? defaultAiMode(health.data);

  const draft = useMutation({
    mutationFn: () => api.draftRubric(instructions, rubricText),
    onSuccess: (c) => {
      setWeightsTouched(false);
      setCriteria(spreadWeights(c.slice(0, MAX_CRITERIA)));
      setStep(1);
    },
  });
  const save = useMutation({
    mutationFn: (f: SaveForm) => {
      const input = { course: f.course.trim(), title: f.title.trim(), instructions: f.instructions.trim(), criteria: cleanCriteria(f.criteria), exam_mode: examMode, review_mode: reviewMode, mode, recording: f.recording };
      return initial ? api.updateAssignment(initial.id, input) : api.createAssignment(input);
    },
    onError: (e, sent) => {
      // 서버가 막은 첫 칸이 있는 단계로 옮기고, 그 칸이 보이게 한다
      const errs = e instanceof ApiError ? liveFieldErrors(e.fields, sent, sent) : null;
      const first = errs ? firstProblem(errs) : null;
      if (!errs || !first) return;
      setStep(first.step);
      // 묻는 방식에서 막혔으면 그 칸이 있는 기준 탭을 연다
      if (first.step === 2) {
        const path = [...errs.keys()].find((k) => fieldSpec(k) !== null);
        const m = path ? /^criteria\.(\d+)\./.exec(path) : null;
        if (m) setBpIndex(Number(m[1]));
      }
      setSeek((n) => n + 1);
    },
    onSuccess: (a) => {
      void qc.invalidateQueries({ queryKey: ["assignments"] });
      void qc.invalidateQueries({ queryKey: ["assignment", a.id] });
      // 미리 보기에서 "저장했어요"를 한 번 알려 준다
      navigate(`/assignments/${a.id}/preview`, { state: { saved: true } });
    },
  });

  // 저장이 막힌 칸: 사용자가 그 칸을 고치면 그 칸 오류는 빠진다
  const form: SaveForm = { course, title, instructions, criteria, recording: recordingInput(recording, examMode) };
  const saveFields = save.error instanceof ApiError ? save.error.fields : [];
  const fieldErrors = liveFieldErrors(saveFields, save.variables, form);
  const note = (path: string, value: string) => fieldNote(path, value, fieldErrors);
  const saveError = !save.isError
    ? null
    : !(save.error instanceof ApiError)
      ? "저장하지 못했어요. 인터넷 연결을 확인한 뒤 다시 눌러 주세요."
      : saveFields.length === 0
        ? save.error.message
        : fieldErrors.size === 0
          ? null
          : (firstProblem(fieldErrors)?.text ?? save.error.message);

  // 저장이 막혀 단계를 옮긴 뒤, 첫 문제 칸으로 스크롤
  const [seek, setSeek] = useState(0);
  const wizardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (seek === 0) return;
    wizardRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  }, [seek]);

  // 단계마다 넘어가기 전에 확인할 것. 묻는 방식은 지금 보는 기준만(마지막 기준에서 넘어갈 때는 전부).
  const bpLast = bpIndex >= criteria.length - 1;
  const askProblems = criteriaProblems(criteria).filter((p) => p.includes("물을지"));
  const stepProblems = [
    [...(!title.trim() ? ["과제 이름을 적어 주세요."] : []), ...(instructions.trim().length < 20 ? ["학생에게 준 안내문을 붙여 넣어 주세요."] : [])],
    criteriaProblems(criteria).filter((p) => !p.includes("물을지")),
    bpLast ? askProblems : askProblems.filter((p) => p.startsWith(`기준 ${bpIndex + 1}에서`)),
    [],
  ][step]!;

  const goStep = (to: number) => {
    // 응시 방식에서 묻는 방식으로 돌아가면 마지막 기준부터, 앞 단계에서 들어가면 첫 기준부터
    if (to === 2) setBpIndex(step > 2 ? Math.max(0, criteria.length - 1) : 0);
    setStep(to);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const next = () => {
    setTried(true);
    if (stepProblems.length > 0) {
      // 마지막 기준에서 넘어가려는데 다른 기준이 비었으면 그 기준 탭을 연다(문구가 아니라 기준 값으로 찾는다)
      if (step === 2 && bpLast) {
        const empty = criteria.findIndex((c) => !blueprintFilled(c));
        if (empty >= 0) setBpIndex(empty);
      }
      return;
    }
    setTried(false);
    if (step === 0 && criteria.length === 0) return draft.mutate();
    if (step === STEPS.length - 1) return save.mutate(form);
    if (step === 2 && !bpLast) {
      setBpIndex(bpIndex + 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    goStep(step + 1);
  };
  /**
   * 위의 단계 표시를 눌러 갈 수 있는지. 지난 단계는 언제든, 앞 단계는 "다음"을 눌렀을 때 가는 곳일 때만.
   * 묻는 방식은 기준을 하나씩 확인하므로, 마지막 기준(모든 기준 확인)에서만 응시 방식으로 갈 수 있다(이슈 #31).
   */
  const canJump = (i: number) => {
    if (i < step) return true;
    if (i !== step + 1 || criteria.length === 0 || stepProblems.length > 0) return false;
    return step !== 2 || bpLast;
  };
  const back = () => {
    setTried(false);
    if (step === 2 && bpIndex > 0) {
      setBpIndex(bpIndex - 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    goStep(step - 1);
  };

  return (
    <div className={s.wizard} ref={wizardRef}>
      <nav className={s.steps} aria-label="단계">
        {STEPS.map((label, i) => {
          const open = canJump(i);
          return (
            <button
              key={label}
              type="button"
              className={cx(s.stepDot, i === step && s.stepOn, i < step && s.stepDone)}
              onClick={open ? () => goStep(i) : undefined}
              aria-current={i === step ? "step" : undefined}
              aria-disabled={i !== step && !open ? true : undefined}
            >
              <i>{i < step ? "✓" : i + 1}</i>
              {label}
            </button>
          );
        })}
        <span className={s.stepBar} style={{ width: `${(step / (STEPS.length - 1)) * 100}%` }} aria-hidden />
      </nav>

      <main className={s.body} key={step}>
        {step === 0 && (
          <>
            <Lead title={initial ? "과제 정보를 확인해요" : "어떤 과제인가요?"} sub="학생에게 준 안내문을 붙여 넣으면, 그걸 읽고 루브릭 초안을 만들어 드려요. 가지고 계신 루브릭이 있으면 같이 붙여 주세요." />
            <div className={s.grid2}>
              <Field label="과목" error={note("course", course)}>
                <input className={inputClass} value={course} onChange={(e) => setCourse(e.target.value)} placeholder="예: 성인간호학실습 Ⅱ" maxLength={COURSE_MAX} aria-invalid={fieldErrors.has("course") || undefined} />
              </Field>
              <Field label="과제 이름" error={tried && !title.trim() ? "과제 이름을 적어 주세요." : note("title", title)}>
                <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="예: 폐렴 환자 사례 간호과정 보고서" maxLength={TITLE_MAX} aria-invalid={fieldErrors.has("title") || undefined} />
              </Field>
            </div>
            <Field label="학생에게 준 안내문" error={tried && instructions.trim().length < 20 ? "안내문을 붙여 넣어 주세요(20자 이상)." : note("instructions", instructions)}>
              <textarea
                className={cx(inputClass, s.area)}
                rows={6}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="과제 안내문을 그대로 붙여 넣어 주세요."
                maxLength={LIMITS.instructions}
                aria-invalid={fieldErrors.has("instructions") || undefined}
              />
            </Field>
            <Field label="가지고 계신 루브릭 (선택)" hint="표를 그대로 복사해 붙여도 돼요. 비워 두면 안내문으로 초안을 만들어요." error={limitNote(rubricText, RUBRIC_TEXT_MAX)}>
              <textarea className={cx(inputClass, s.area)} rows={4} value={rubricText} onChange={(e) => setRubricText(e.target.value)} placeholder="예: 1. 사정 자료 분석 — 상: … / 중: … / 하: …" maxLength={RUBRIC_TEXT_MAX} />
            </Field>
            {criteria.length > 0 && (
              <button type="button" className={s.textBtn} onClick={() => draft.mutate()} disabled={draft.isPending}>
                {draft.isPending ? "다시 만드는 중…" : "이 안내문으로 루브릭 초안 다시 만들기"}
              </button>
            )}
          </>
        )}

        {step === 1 && (
          <>
            <Lead title="루브릭을 확인해 주세요" sub="학생이 할 수 있어야 하는 것과, 수준마다 어떤 모습인지예요. AI는 학생 말이 어느 칸에 가까운지만 제안하고, 판단은 교수님이 해요." />
            <RubricTable criteria={criteria} onChange={changeRubric} onWeight={changeWeight} errors={fieldErrors} />
          </>
        )}

        {step === 2 && (
          <>
            <Lead title="기준마다 어떻게 물을까요" sub="학생마다 낸 과제가 달라서, 교수님은 묻는 방향과 짚을 곳만 정하시면 돼요. AI는 그 틀을 학생 과제의 맞는 자리에 적용해요." />
            <BlueprintStep
              criteria={criteria}
              index={Math.min(bpIndex, Math.max(0, criteria.length - 1))}
              onIndex={(i) => (setTried(false), setBpIndex(i))}
              onChange={(i, nextC) => setCriteria(criteria.map((x, k) => (k === i ? nextC : x)))}
              errors={fieldErrors}
            />
          </>
        )}

        {step === 3 && (
          <>
            <Lead title="응시 방식을 정해요" sub="세 가지를 차례로 고르면, 학생이 준비할 것과 남는 기록이 함께 정리돼요." />
            <ExamStep
              reviewMode={reviewMode}
              onReviewMode={setReviewMode}
              preset={preset}
              onPreset={choosePreset}
              examMode={examMode}
              recording={recording}
              onRecording={setRecording}
              errors={fieldErrors}
            />
          </>
        )}

        {draft.isPending && step === 0 && <p className={s.busy}>안내문을 읽고 루브릭 초안을 만드는 중이에요…</p>}
        {draft.isError && (
          <p className={s.error} role="alert">
            초안을 만들지 못했어요. 다시 눌러 보거나 "직접 쓰기"로 시작해 주세요.
          </p>
        )}
      </main>

      <footer className={s.foot}>
        <div className={s.footIn}>
          {tried && stepProblems.length > 0 ? (
            <p className={s.error} role="alert">
              {stepProblems[0]}
            </p>
          ) : saveError ? (
            <p className={s.error} role="alert">
              {saveError}
            </p>
          ) : (
            <p className={s.footHint}>{STEP_HINTS[step]}</p>
          )}
          <div className={s.footBtns}>
            {step > 0 && (
              <Button variant="ghost" onClick={back}>
                이전
              </Button>
            )}
            {step === 0 && criteria.length === 0 && (
              <Button variant="ghost" onClick={() => (setCriteria(spreadWeights([emptyCriterion()])), setStep(1))} disabled={!title.trim()}>
                직접 쓰기
              </Button>
            )}
            <Button size="lg" onClick={next} disabled={draft.isPending || save.isPending}>
              {step === 0 && criteria.length === 0
                ? draft.isPending
                  ? "만드는 중…"
                  : "루브릭 초안 만들기"
                : step === STEPS.length - 1
                  ? save.isPending
                    ? "저장하는 중…"
                    : "저장하고 질문 미리 보기"
                  : "다음"}
            </Button>
          </div>
        </div>
      </footer>
    </div>
  );
}

const STEP_HINTS = ["다음 단계에서 초안을 고칠 수 있어요.", "칸을 눌러 바로 고칠 수 있어요.", "오른쪽 그림이 학생 화면의 예시예요.", "저장하면 예시 과제로 실제 질문을 미리 봐요."];

function Lead({ title, sub }: { title: string; sub: string }) {
  return (
    <header className={s.lead}>
      <h1>{title}</h1>
      <p>{sub}</p>
    </header>
  );
}
