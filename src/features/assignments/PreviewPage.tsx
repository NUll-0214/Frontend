import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { Criterion, Question } from "@/domain/types";
import { ApiError } from "@/services/api/ExplainApi";
import { useApi } from "@/services/ServicesContext";
import { Button, Crumbs, ErrorState, EvidenceLine, FlagNotes, LoadError, Loading, PageSkeleton, Skeleton, StatusFlash, TopBar } from "@/shared/ui";
import { useFlash } from "@/shared/lib/hooks";
import { cx } from "@/shared/lib/cx";
import { Paper } from "@/features/paper/Paper";
import type { PaperMark } from "@/features/paper/marks";
import { useSubmissionBody } from "@/features/paper/useSubmissionBody";
import { QuestionTools } from "./QuestionTools";
import s from "./review.module.css";

/**
 * 미리 보기: 교수님이 정한 틀로 실제 나갈 질문을 예시 과제 하나에 만들어 본다.
 * 마음에 들지 않으면 질문을 고치거나 다시 만들고, 틀 자체를 고치려면 편집으로 돌아간다.
 */
export function PreviewPage() {
  const { assignmentId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const api = useApi();
  const navigate = useNavigate();
  const a = useQuery({ queryKey: ["assignment", assignmentId], queryFn: () => api.getAssignment(assignmentId) });
  const samples = useQuery({ queryKey: ["samples"], queryFn: () => api.listSamples() });
  const sessionId = params.get("s");
  const session = useQuery({ queryKey: ["session", sessionId], queryFn: () => api.getSession(sessionId!), enabled: Boolean(sessionId) });
  const [file, setFile] = useState<File | null>(null);
  // 편집 마법사에서 저장하고 넘어왔으면 한 번 알려 준다
  const location = useLocation();
  const [savedMsg, flashSaved] = useFlash(4000);
  useEffect(() => {
    if ((location.state as { saved?: boolean } | null)?.saved) flashSaved("저장했어요. 이 틀로 나갈 질문을 확인해 보세요.");
    // 들어올 때 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const make = useMutation({
    mutationFn: (source: { kind: "file"; file: File } | { kind: "sample"; sample_id: string }) => api.previewAssignment(assignmentId, source),
    onSuccess: (sess) => setParams({ s: sess.id }),
  });

  if (a.isError)
    return (
      <div className={s.page}>
        <TopBar crumb={<Crumbs items={[{ label: "미리 보기" }]} />} />
        <LoadError error={a.error} onRetry={() => void a.refetch()} />
      </div>
    );
  if (a.isPending)
    return (
      <div className={s.page}>
        <TopBar />
        <PageSkeleton variant={sessionId ? "split" : "form"} />
      </div>
    );
  const as = a.data;
  // 아직 아무도 내지 않은 과제(막 만든 과제)면 다음 할 일은 학생에게 QR 보여 주기
  const fresh = (as.stats.students ?? 0) === 0;
  const sampleChoices = (samples.data ?? []).filter((x) => !as.sample_id || x.id === as.sample_id).concat((samples.data ?? []).filter((x) => as.sample_id && x.id !== as.sample_id));

  return (
    <div className={cx(s.page, sessionId && s.pageFixed)}>
      <TopBar
        crumb={
          <Crumbs
            items={[
              { label: as.course || as.title, to: `/assignments/${as.id}` },
              { label: "미리 보기" },
            ]}
          />
        }
        right={
          <div className={s.actions}>
            <Button variant="secondary" size="sm" onClick={() => navigate(`/assignments/${as.id}/edit`)}>
              <span><span className="hide-phone">루브릭과 출제 </span>틀 고치기</span>
            </Button>
            <Button size="sm" onClick={() => navigate(fresh ? `/assignments/${as.id}?share=1` : `/assignments/${as.id}`)}>
              {fresh ? "학생에게 QR 보여 주기" : "과제로 돌아가기"}
            </Button>
          </div>
        }
      />
      <StatusFlash message={savedMsg} className={s.savedFlash} />
      {make.isPending ? (
        <Loading label="교수님이 정한 틀로 질문을 만드는 중이에요" />
      ) : !sessionId ? (
        <main className={s.pick}>
          <h1>예시 과제로 미리 볼까요?</h1>
          <p>모범 답안, 작년 학생 과제, 아무 예시나 괜찮아요. 이 과제 하나로 실제 나갈 질문을 만들어 보여 드려요. 학생 목록에는 남지 않아요.</p>
          <label className={cx(s.drop, file && s.dropDone)}>
            <input type="file" className="visually-hidden" accept=".pdf,.hwp,.hwpx,.doc,.docx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,application/pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <b>{file ? file.name : "예시 과제 파일 고르기"}</b>
            <span>PDF · 한글 · 워드 · 발표 자료 · 사진</span>
          </label>
          <Button size="lg" block disabled={!file} onClick={() => file && make.mutate({ kind: "file", file })}>
            이 파일로 미리 보기
          </Button>
          {sampleChoices.length > 0 && (
            <div className={s.samples}>
              <span>또는 준비된 예시로</span>
              {sampleChoices.slice(0, 5).map((sm) => (
                <button key={sm.id} type="button" onClick={() => make.mutate({ kind: "sample", sample_id: sm.id })}>
                  {sm.major && <em>{sm.major}</em>}
                  {sm.title}
                </button>
              ))}
            </div>
          )}
          {make.isError && <p className={s.err}>{make.error instanceof ApiError ? make.error.message : "질문을 만들지 못했어요."}</p>}
        </main>
      ) : session.isPending ? (
        <PageSkeleton variant="split" label="미리 보기를 불러오는 중이에요" />
      ) : session.isError ? (
        <ErrorState title="이 미리 보기를 열지 못했어요" message="지워졌거나 주소가 바뀌었을 수 있어요. 예시 과제를 다시 골라 주세요." action={<Button onClick={() => setParams({})}>예시 다시 고르기</Button>} />
      ) : (
        <PreviewBoard sessionId={session.data.id} questions={session.data.questions} criteria={as.criteria} onRefresh={() => void session.refetch()} onRestart={() => setParams({})} />
      )}
    </div>
  );
}

function PreviewBoard({ sessionId, questions, criteria, onRefresh, onRestart }: { sessionId: string; questions: Question[]; criteria: Criterion[]; onRefresh: () => void; onRestart: () => void }) {
  const body = useSubmissionBody(sessionId);
  const ordered = useMemo(() => [...questions].sort((x, y) => x.order - y.order), [questions]);
  const [active, setActive] = useState<string | null>(ordered[0]?.id ?? null);
  const marks: PaperMark[] = ordered.map((q) => ({ id: q.id, order: q.order, anchor: q.anchor, tone: "ask" }));
  return (
    <div className={s.board}>
      {body.data ? (
        <Paper className={s.boardPaper} body={body.data} marks={marks} activeId={active} onSelect={setActive} spotlight flag={(m) => <span>질문 {m.order}</span>} />
      ) : (
        <div className={s.boardPaper} aria-hidden>
          <Skeleton h="100%" r={6} />
        </div>
      )}
      <section className={s.side}>
        <div className={s.sideBody}>
          <header className={s.sideHead}>
            <h1>이 틀로 나갈 질문</h1>
            <p>학생마다 낸 과제가 다르니 문장은 조금씩 달라지지만, 기준과 묻는 방식은 이대로 나가요.</p>
          </header>
          {ordered.map((q) => {
            const c = criteria[q.goal_index ?? -1];
            return (
              <article key={q.id} className={cx(s.qcard, active === q.id && s.qcardOn)} onMouseEnter={() => setActive(q.id)}>
                <p className={s.qMeta}>
                  <b>질문 {q.order}</b>
                  {c && <span>기준 {(q.goal_index ?? 0) + 1} · {c.title}</span>}
                </p>
                {c && (
                  <p className={s.qAsk}>
                    {c.blueprint.fixed_question ? "고정 질문" : `틀: ${c.blueprint.ask}`}
                    {q.lens && <em>{q.lens}</em>}
                  </p>
                )}
                <p className={s.qPrompt}>{q.prompt}</p>
                <p className={s.qWhere}>짚은 곳 · {q.anchor.label}</p>
                <EvidenceLine quotes={q.evidence} />
                <FlagNotes flags={q.review.flags} />
                <QuestionTools sessionId={sessionId} questionId={q.id} prompt={q.prompt} onChanged={onRefresh} />
              </article>
            );
          })}
        </div>
        <footer className={s.sideFoot}>
          <button type="button" className={s.link} onClick={onRestart}>
            다른 예시로 다시 보기
          </button>
        </footer>
      </section>
    </div>
  );
}
