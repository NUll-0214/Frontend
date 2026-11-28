import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { fieldMessage, limitMessage, LIMITS } from "@/domain/limits";
import { ApiError } from "@/services/api/ExplainApi";
import { useApi } from "@/services/ServicesContext";
import { Button, StatusFlash, inputClass } from "@/shared/ui";
import { useFlash } from "@/shared/lib/hooks";
import { cx } from "@/shared/lib/cx";
import s from "./review.module.css";

/** 질문 한 개를 고치거나 다시 만들기. 응시가 시작되기 전까지만 된다. */
export function QuestionTools({ sessionId, questionId, prompt, onChanged }: { sessionId: string; questionId: string; prompt: string; onChanged: () => void }) {
  const api = useApi();
  const [mode, setMode] = useState<"idle" | "edit" | "again">("idle");
  const [text, setText] = useState(prompt);
  const [instruction, setInstruction] = useState("");
  const [done, flash] = useFlash();
  const edit = useMutation({
    mutationFn: () => api.editQuestion(sessionId, questionId, text.trim()),
    onSuccess: () => (setMode("idle"), flash("질문을 고쳤어요"), onChanged()),
  });
  const again = useMutation({
    mutationFn: () => api.regenerateQuestion(sessionId, questionId, instruction.trim()),
    onSuccess: () => (setMode("idle"), setInstruction(""), flash("같은 틀로 다시 만들었어요"), onChanged()),
  });
  const error = edit.error ?? again.error;
  if (mode === "edit")
    return (
      <div className={s.tool}>
        <textarea className={cx(inputClass, s.toolArea)} rows={3} value={text} onChange={(e) => setText(e.target.value)} aria-label="질문 문장" maxLength={LIMITS.questionPrompt} autoFocus />
        <div className={s.toolRow}>
          <Button size="sm" onClick={() => edit.mutate()} disabled={!text.trim() || edit.isPending}>
            {edit.isPending ? "저장하는 중…" : "이 문장으로 저장"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => (setMode("idle"), setText(prompt))}>
            취소
          </Button>
        </div>
        {error ? <p className={s.err}>{errorText(error, LIMITS.questionPrompt, "저장하지 못했어요.")}</p> : text.length >= LIMITS.questionPrompt && <p className={s.err}>{limitMessage(LIMITS.questionPrompt)}</p>}
      </div>
    );
  if (mode === "again")
    return (
      <div className={s.tool}>
        <input className={inputClass} value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="어떻게 바꿀까요? 예: 더 어렵게, 그래프 말고 표를 짚어 줘 (비워도 돼요)" maxLength={LIMITS.regenerateInstruction} autoFocus />
        <div className={s.toolRow}>
          <Button size="sm" onClick={() => again.mutate()} disabled={again.isPending}>
            {again.isPending ? "다시 만드는 중…" : "같은 틀로 다시 만들기"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setMode("idle")}>
            취소
          </Button>
        </div>
        {error ? (
          <p className={s.err}>{errorText(error, LIMITS.regenerateInstruction, "다시 만들지 못했어요.")}</p>
        ) : (
          instruction.length >= LIMITS.regenerateInstruction && <p className={s.err}>{limitMessage(LIMITS.regenerateInstruction)}</p>
        )}
      </div>
    );
  return (
    <div className={s.toolRow}>
      <button type="button" className={s.link} onClick={() => (setText(prompt), setMode("edit"))}>
        문장 고치기
      </button>
      <button type="button" className={s.link} onClick={() => setMode("again")}>
        다시 만들기
      </button>
      <StatusFlash message={done} />
    </div>
  );
}

/** 입력 칸이 하나뿐이라, 서버가 칸 오류를 주면 그 칸의 한도로 바로 말한다. */
function errorText(error: Error, limit: number, fallback: string) {
  if (!(error instanceof ApiError)) return fallback;
  const first = error.fields[0];
  return first ? fieldMessage(first, limit) : error.message;
}
