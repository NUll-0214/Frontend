import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Assignment } from "@/domain/types";
import {
  applyShow,
  formatReleasedAt,
  previewResult,
  RESULT_ANNOUNCEMENT,
  resultsOf,
  type ResultsShow,
  type ResultsUpdate,
} from "@/domain/results";
import { useApi } from "@/services/ServicesContext";
import { Button } from "@/shared/ui";
import { ResultView } from "./ResultView";
import s from "./results.module.css";

type ShowKey = keyof ResultsShow;

const OPTIONS: ReadonlyArray<{ key: ShowKey | "verdict"; title: string; desc: string }> = [
  { key: "verdict", title: "교수님 판단", desc: "기준마다 이해함 · 부분 이해 · 설명 못함. 교수님이 판단한 것만 나가요." },
  { key: "comment", title: "교수님의 한마디", desc: "판단할 때 적은 한 줄. 비어 있으면 보이지 않아요." },
  { key: "answers", title: "내 답 다시 듣기", desc: "자기 녹음과 받아쓴 글. 다른 학생의 답은 보이지 않아요." },
  { key: "review_points", title: "다시 볼 곳", desc: "물었는데 설명하지 못한 내용." },
  { key: "score", title: "점수와 반에서의 위치", desc: "100점 만점 점수와 반에서 몇 등인지." },
];

/**
 * 교수 · 과제 화면의 "결과 보내기" 탭. 왼쪽은 학생에게 보일 것(스위치)과 공개, 오른쪽은 실제 학생 화면과 같은 컴포넌트로 그린 미리 보기.
 * 스위치는 바로 저장한다(공개 중이면 학생 화면에도 바로 반영). 공개는 확인을 한 번 거친다.
 */
export function ResultsTab({ assignment }: { assignment: Assignment }) {
  const api = useApi();
  const qc = useQueryClient();
  const saved = resultsOf(assignment);
  // 저장을 기다리지 않고 스위치·미리 보기를 바로 바꾼다. 저장에 실패하면 서버 값으로 돌아간다.
  const [draft, setDraft] = useState<Partial<ResultsShow>>({});
  const show: ResultsShow = { ...saved.show, ...draft };
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const profile = useQuery({ queryKey: ["profile"], queryFn: () => api.getProfile(), retry: 1 });

  const save = useMutation({
    mutationFn: (input: ResultsUpdate) => api.putAssignmentResults(assignment.id, input),
    onSuccess: (updated, input) => {
      qc.setQueryData<Assignment[]>(["assignments"], (list) => list?.map((a) => (a.id === updated.id ? updated : a)));
      // 저장된 스위치만 초안에서 뺀다(그사이 다른 스위치를 눌렀으면 그것은 남긴다).
      setDraft((d) => Object.fromEntries(Object.entries(d).filter(([k]) => !(input.show && k in input.show))));
      setConfirming(false);
      void qc.invalidateQueries({ queryKey: ["assignments"] });
    },
    onError: () => setDraft({}),
  });

  const toggle = (key: ShowKey) => {
    const next = !show[key];
    setDraft((d) => ({ ...d, [key]: next }));
    save.mutate({ show: { [key]: next } });
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(RESULT_ANNOUNCEMENT);
      setCopied("복사했어요");
    } catch {
      setCopied("복사하지 못했어요. 문장을 직접 골라 복사해 주세요");
    }
  };

  const sample = applyShow(previewResult(assignment, profile.data?.professor_name?.trim() || "담당"), show);
  const releasedAt = formatReleasedAt(saved.released_at);

  return (
    <div className={s.send}>
      <section className={s.panel} aria-labelledby="results-title">
        <h2 id="results-title" className={s.h2}>
          학생에게 보일 것
        </h2>
        <p className={s.lead}>학생은 응시했던 그 링크를 다시 열면 돼요. 새로 가입하거나 앱을 깔지 않아요.</p>
        <ul className={s.opts}>
          {OPTIONS.map((o) => {
            const locked = o.key === "verdict";
            const on = o.key === "verdict" ? true : show[o.key];
            const titleId = `results-opt-${o.key}`;
            return (
              <li key={o.key} className={s.opt}>
                <span id={titleId} className={s.optT}>
                  {o.title}
                </span>
                <span className={s.optM}>{o.desc}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-labelledby={titleId}
                  className={s.sw}
                  disabled={locked}
                  onClick={locked ? undefined : () => toggle(o.key as ShowKey)}
                />
              </li>
            );
          })}
        </ul>
        <p className={s.never}>
          <b>학생에게 절대 보이지 않는 것</b> · AI 제안과 근거, 확인 신호, 대면 확인 권장, 다른 학생의 이름과 답
        </p>

        {saved.released ? (
          <>
            <div className={s.bar}>
              <p className={s.barText}>
                <span className={s.live}>
                  <i aria-hidden />
                  공개 중{releasedAt && ` · ${releasedAt}`}
                </span>
                <br />
                판단이 끝난 <b>{saved.ready}명</b>이 볼 수 있어요. 나머지는 판단이 끝나는 대로 열려요.
              </p>
              <Button variant="outline" size="sm" disabled={save.isPending} onClick={() => save.mutate({ released: false })}>
                공개 닫기
              </Button>
            </div>
            <div className={s.announce}>
              <q>{RESULT_ANNOUNCEMENT}</q>
              <Button variant="secondary" size="sm" onClick={() => void copy()}>
                {copied ?? "학생에게 알릴 문장 복사"}
              </Button>
            </div>
          </>
        ) : (
          <div className={s.bar}>
            <p className={s.barText}>
              {saved.ready > 0 ? (
                confirming ? (
                  <>
                    지금 <b>{saved.ready}명</b>에게 결과가 열려요. 공개할까요?
                  </>
                ) : (
                  <>
                    판단이 끝난 <b>{saved.ready}명</b>부터 나가요. 나머지는 판단이 끝나는 대로 열려요.
                  </>
                )
              ) : (
                "먼저 한 명 이상 판단을 끝내 주세요."
              )}
            </p>
            <div className={s.barBtns}>
              {confirming && (
                <Button variant="secondary" size="sm" onClick={() => setConfirming(false)}>
                  취소
                </Button>
              )}
              <Button
                size="sm"
                disabled={saved.ready === 0 || save.isPending}
                onClick={() => (confirming ? save.mutate({ released: true, show }) : setConfirming(true))}
              >
                {confirming ? "공개하기" : "결과 공개하기"}
              </Button>
            </div>
          </div>
        )}
        {save.isError && (
          <p className={s.error} role="alert">
            저장하지 못했어요. 다시 시도해 주세요.
          </p>
        )}
      </section>

      <section className={s.previewCol} aria-label="학생 화면 미리 보기">
        <p className={s.previewLabel}>학생 휴대폰 미리 보기 · 예시 값이에요</p>
        <div className={s.phone}>
          <div className={s.screen}>
            <ResultView result={sample} preview />
          </div>
        </div>
      </section>
    </div>
  );
}
