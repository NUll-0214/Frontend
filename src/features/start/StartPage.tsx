import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AiMode, DemoScenario, ExamMode, Session, StartSessionInput, StartSource } from "@/domain/types";
import { defaultAiMode, serverAiIsLive } from "@/domain/health";
import { QUESTIONS_WITHOUT_ASSIGNMENT } from "@/domain/questionCount";
import { ApiError } from "@/services/api/ExplainApi";
import { useApi } from "@/services/ServicesContext";
import { Button, Crumbs, Field, PageSkeleton, StatusFlash, TopBar, inputClass } from "@/shared/ui";
import { useFlash } from "@/shared/lib/hooks";
import { QrCode, isLoopbackHost } from "@/shared/ui/QrCode";
import { cx } from "@/shared/lib/cx";
import { isNetworkFailure, useSubmitKey } from "@/shared/lib/submitKey";
import { Paper } from "@/features/paper/Paper";
import type { PaperMark } from "@/features/paper/marks";
import { useSubmissionBody } from "@/features/paper/useSubmissionBody";
import { sessionRefetchMs } from "@/features/exam/components/Generating";
import s from "./start.module.css";

type SourceTab = "sample" | "github" | "pdf";

const EXAM_MODES: Array<{ value: ExamMode; title: string; desc: string; tag?: string }> = [
  { value: "pc_side_camera", title: "PC + 측면 휴대폰", desc: "전체 화면 공유, 정면 카메라, 옆에 세운 휴대폰을 함께 기록해요.", tag: "원격 평가" },
  { value: "voice_only", title: "음성만", desc: "QR이나 링크 하나로 바로 시작해요. 연습·과제 점검에 맞아요." },
  { value: "classroom", title: "강의실에서 함께", desc: "수업 중 모두가 동시에 응시해요. 교수님이 현장에 계셔요.", tag: "성적 평가" },
];

/** 제출물로 질문 3개(과제 없이 연 응시)를 만들고, 학생에게 보낼 링크·QR을 준다. */
export function StartPage() {
  const api = useApi();
  const qc = useQueryClient();
  const samples = useQuery({ queryKey: ["samples"], queryFn: () => api.listSamples() });
  const health = useQuery({ queryKey: ["health"], queryFn: () => api.health() });
  const [name, setName] = useState("");
  const [tab, setTab] = useState<SourceTab>("sample");
  const [sampleId, setSampleId] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [examMode, setExamMode] = useState<ExamMode>("pc_side_camera");
  const [aiMode, setAiMode] = useState<AiMode | null>(null);
  const [scenario, setScenario] = useState<DemoScenario>("honest");
  const [touched, setTouched] = useState(false);

  // 질문 생성기가 시연용일 때만 "AI 키가 없다"고 본다(문체 판별 "rules", 받아쓰기 "fake"는 정상 구성).
  const fakeAi = health.data ? !serverAiIsLive(health.data) : false;
  const mode: AiMode = aiMode ?? defaultAiMode(health.data);
  // 글 과제를 앞에 두고 기본으로 고른다(코드가 먼저 보이면 "우리 전공 얘기가 아니다"로 읽힌다).
  const sampleList = [...(samples.data ?? [])].sort((a, b) => Number(a.kind === "code") - Number(b.kind === "code"));
  const chosenSample = sampleId ?? sampleList[0]?.id ?? null;

  const source: StartSource | null =
    tab === "sample" ? (chosenSample ? { kind: "sample", sample_id: chosenSample } : null) : tab === "github" ? (isGithubUrl(url) ? { kind: "github", url: url.trim() } : null) : file ? { kind: "pdf", file } : null;

  // 멱등 키로 비동기 접수(이슈 #5): 응답을 받을 때까지 같은 키, 보내는 동안 잠금. 키 생명주기는 useSubmitKey.
  const submitKey = useSubmitKey();
  const create = useMutation({
    mutationFn: ({ input, key }: { input: StartSessionInput; key: string }) => api.startSession(input, key),
    onSettled: (_session, error) => submitKey.end(error),
  });
  // 접수만 된 응시(질문 준비 중)는 이 화면에서 기다린다. 교수가 받을 것은 학생용 대기 화면이 아니라 학생에게 보낼 링크·QR이다.
  // 조회 주기는 응시 화면과 같다(2초). 연결이 잠깐 끊겨도 기다리던 그대로 두고 다음 주기에 다시 묻는다.
  const accepted = create.data ?? null;
  const acceptedId = accepted?.id ?? "";
  const made = useQuery({
    queryKey: ["session", acceptedId],
    queryFn: () => api.getSession(acceptedId),
    enabled: accepted?.status === "generating",
    staleTime: Infinity,
    retry: false,
    refetchInterval: (query) => (isNotFound(query.state.error) ? false : sessionRefetchMs(query.state.data?.status ?? "generating")),
  });
  const session = made.data ?? accepted;
  // 접수한 응시가 서버에 없다고(404) 답하면 더 기다려도 소용없다.
  const lost = isNotFound(made.error);
  const preparing = session?.status === "generating" && !lost;
  const failed = session?.status === "generation_failed" ? session : null;
  // 이유가 비어 오면 서버 쪽 문제로 보고 다시 시도하게 한다(응시 화면의 실패 화면과 같은 기준).
  const failedServerSide = failed !== null && (!failed.generation_error || failed.generation_error.status >= 500);
  const retry = useMutation({
    mutationFn: (id: string) => api.retryGeneration(id),
    // 다시 만들기를 받은 응시(generating)로 바로 바꾸면 조회가 다시 돈다.
    onSuccess: (next, id) => qc.setQueryData(["session", id], next),
  });
  const busy = create.isPending || preparing || retry.isPending;
  /** 이 입력을 보낸다. 지난번과 같은 입력이고 응답을 못 받았으면 같은 키로, 보내는 중이면 보내지 않는다. */
  const send = (input: StartSessionInput) => {
    const key = submitKey.begin([input.student_name, input.source.kind, sourceValue(input.source), input.mode, input.scenario, input.exam_mode]);
    if (key) create.mutate({ input, key });
  };

  const nameError = touched && !name.trim() ? "학생 이름을 적어 주세요." : null;
  const sourceError =
    touched && !source ? (tab === "github" ? "https://github.com/아이디/저장소 형태의 주소를 넣어 주세요." : tab === "pdf" ? "파일을 골라 주세요." : "예시 과제를 골라 주세요.") : null;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!name.trim() || !source) return;
    send({ student_name: name.trim(), source, mode, scenario: mode === "demo" ? scenario : null, exam_mode: examMode });
  };

  if (session && !preparing && !failed && !lost) return <Created session={session} onAgain={() => create.reset()} />;

  return (
    <div className={s.page}>
      <TopBar crumb={<Crumbs items={[{ label: "모든 응시", to: "/sessions" }, { label: "새 응시 만들기" }]} />} />
      <form className={s.form} onSubmit={onSubmit} noValidate>
        <div>
          <h1 className={s.h1}>학생이 낸 과제에서 물을 곳을 짚어요</h1>
          <p className={s.lead}>표·그래프·슬라이드·손풀이·코드, 무엇을 냈든 그 자리를 짚는 질문 {QUESTIONS_WITHOUT_ASSIGNMENT}개가 만들어지고 학생에게 보낼 링크가 나와요.</p>
        </div>

        <Field label="학생 이름" error={nameError}>
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 김민준" maxLength={40} autoComplete="off" />
        </Field>

        <fieldset className={s.group}>
          <legend className={s.legend}>제출물</legend>
          <div className={s.tabs} role="tablist">
            {(
              [
                ["sample", "예시 과제"],
                ["github", "깃허브 주소"],
                ["pdf", "파일 올리기"],
              ] as const
            ).map(([v, label]) => (
              <button key={v} type="button" role="tab" aria-selected={tab === v} className={cx(tab === v && s.tabOn)} onClick={() => setTab(v)}>
                {label}
              </button>
            ))}
          </div>
          {tab === "sample" && (
            <div className={s.options}>
              {sampleList.map((sm) => (
                <label key={sm.id} className={cx(s.option, chosenSample === sm.id && s.optionOn)}>
                  <input type="radio" name="sample" checked={chosenSample === sm.id} onChange={() => setSampleId(sm.id)} className="visually-hidden" />
                  <b>
                    {sm.major && <em className={s.major}>{sm.major}</em>}
                    {sm.title}
                  </b>
                  <span>{sm.description}</span>
                </label>
              ))}
              {samples.isPending && <p className={s.hint}>예시 과제를 불러오는 중이에요</p>}
            </div>
          )}
          {tab === "github" && (
            <input className={inputClass} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://github.com/아이디/저장소" inputMode="url" autoComplete="off" />
          )}
          {tab === "pdf" && (
            <label className={s.drop}>
              <input type="file" accept=".pdf,.hwp,.hwpx,.doc,.docx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,application/pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="visually-hidden" />
              <b>{file ? file.name : "파일 고르기"}</b>
              <span>{file ? `${Math.round(file.size / 1024)}KB · 다른 파일을 고르려면 다시 누르세요` : "PDF · 한글 · 워드 · 발표 자료 · 손풀이 사진"}</span>
            </label>
          )}
          {sourceError && <p className={s.error}>{sourceError}</p>}
        </fieldset>

        <fieldset className={s.group}>
          <legend className={s.legend}>응시 방식</legend>
          <div className={s.modes}>
            {EXAM_MODES.map((m) => (
              <label key={m.value} className={cx(s.option, examMode === m.value && s.optionOn)}>
                <input type="radio" name="exam" checked={examMode === m.value} onChange={() => setExamMode(m.value)} className="visually-hidden" />
                <em className={s.tag} style={{ visibility: m.tag ? "visible" : "hidden" }}>
                  {m.tag ?? "-"}
                </em>
                <b>{m.title}</b>
                <span>{m.desc}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <details className={s.details} open={fakeAi}>
          <summary>AI 설정</summary>
          <div className={s.detailsBody}>
            <div className={s.inline}>
              <span>AI</span>
              <div className={s.seg}>
                <button type="button" aria-pressed={mode === "live"} onClick={() => setAiMode("live")}>
                  실제 AI
                </button>
                <button type="button" aria-pressed={mode === "demo"} onClick={() => setAiMode("demo")}>
                  예시 응답(네트워크 없이)
                </button>
              </div>
            </div>
            {mode === "demo" && (
              <div className={s.inline}>
                <span>시나리오</span>
                <div className={s.seg}>
                  <button type="button" aria-pressed={scenario === "honest"} onClick={() => setScenario("honest")}>
                    직접 설명
                  </button>
                  <button type="button" aria-pressed={scenario === "relayed"} onClick={() => setScenario("relayed")}>
                    화면 보고 읽기
                  </button>
                </div>
              </div>
            )}
            {fakeAi && <p className={s.hint}>지금 서버에 AI 키가 없어 예시 응답으로 동작해요.</p>}
          </div>
        </details>

        {create.isError && <p className={s.error}>{create.error instanceof ApiError ? create.error.message : "질문을 만들지 못했어요. 다시 시도해 주세요."}</p>}
        {create.isError && isNetworkFailure(create.error) && create.variables && (
          // 보낸 그대로(같은 키) 다시 보낸다. 서버가 이미 받았으면 같은 응시로 이어진다.
          <Button variant="secondary" block onClick={() => create.variables && send(create.variables.input)}>
            다시 보내기
          </Button>
        )}

        {/* 접수는 됐는데 질문을 만들지 못한 경우: 서버가 준 이유를 그대로 보여 주고, 서버 쪽 문제면 파일을 다시 올리지 않고 다시 시도한다. */}
        {failed && !retry.isPending && <p className={s.error}>{failed.generation_error?.message || "질문을 만들다가 멈췄어요. 다시 시도해 주세요."}</p>}
        {lost && <p className={s.error}>질문을 만들지 못했어요. 다시 시도해 주세요.</p>}
        {failed && failedServerSide && (
          <Button variant="secondary" block disabled={retry.isPending} onClick={() => retry.mutate(failed.id)}>
            다시 시도하기
          </Button>
        )}
        {failed && retry.isError && <p className={s.error}>다시 시도하지 못했어요. 인터넷 연결을 확인한 뒤 한 번 더 눌러 주세요.</p>}

        <Button type="submit" size="lg" block disabled={busy}>
          {busy ? "제출물을 읽고 질문을 만드는 중이에요…" : "질문 만들기"}
        </Button>
        {busy && <p className={s.hint} style={{ textAlign: "center" }}>보통 1분쯤 걸려요. 깃허브 저장소가 크면 조금 더 걸려요.</p>}
      </form>
    </div>
  );
}

function Created({ session, onAgain }: { session: Session; onAgain: () => void }) {
  const navigate = useNavigate();
  const link = `${window.location.origin}/s/${session.id}`;
  const [copyMsg, flashCopy] = useFlash();
  const [pointed, setPointed] = useState<string | null>(null);
  const qs = [...session.questions].sort((a, b) => a.order - b.order);
  const body = useSubmissionBody(session.id);
  const marks: PaperMark[] = qs.map((q) => ({ id: q.id, order: q.order, anchor: q.anchor, tone: "ask" }));
  const crumb = <Crumbs items={[{ label: "모든 응시", to: "/sessions" }, { label: "응시 링크" }]} />;
  if (body.isPending)
    return (
      <div className={s.page}>
        <TopBar crumb={crumb} />
        <PageSkeleton variant="split" label="제출물을 펼치는 중이에요" />
      </div>
    );
  const paper = body.data;
  return (
    <div className={cx(s.page, paper && s.pageMade)}>
      <TopBar crumb={crumb} />
      <div className={cx(s.made, !paper && s.madeSolo)}>
        {paper && (
          <Paper
            className={s.madePaper}
            body={paper}
            marks={marks}
            activeId={pointed}
            spotlight
            reveal
            spread
            byline={session.student_name}
            label={`${session.student_name}님이 낸 과제. 질문이 짚은 곳 ${qs.length}군데가 표시돼 있어요.`}
          />
        )}
        <section className={s.madePanel}>
          <div className={s.madeBody}>
            <div>
              <p className={s.kicker}>{session.submission.title}</p>
              <h1 className={s.h1}>
                {session.student_name}님 과제에서
                <br />
                물을 곳 {qs.length}군데를 짚었어요
              </h1>
            </div>
            <ol className={cx(s.qlist, paper && s.qlistReveal)}>
              {qs.map((q, i) => (
                <li
                  key={q.id}
                  tabIndex={paper ? 0 : undefined}
                  className={cx(pointed === q.id && s.qOn)}
                  style={{ "--i": i } as React.CSSProperties}
                  onMouseEnter={() => setPointed(q.id)}
                  onMouseLeave={() => setPointed(null)}
                  onFocus={() => setPointed(q.id)}
                  onBlur={() => setPointed(null)}
                >
                  <i aria-hidden>{q.order}</i>
                  <div>
                    <span>{q.anchor.label}</span>
                    <b>{q.prompt}</b>
                  </div>
                </li>
              ))}
            </ol>
            <p className={s.hint}>학생이 시작하면 이 질문이 그대로 나오고, 이어지는 질문은 학생이 한 말을 듣고 그때 만들어져요.</p>
          </div>
          <footer className={s.share}>
            <QrCode value={link} size={112} label="학생 응시 링크 QR" />
            <div className={s.shareBody}>
              <b>학생에게 보낼 링크</b>
              <p className={s.link}>{link}</p>
              <div className={s.shareBtns}>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void navigator.clipboard
                      ?.writeText(link)
                      .then(() => flashCopy("학생 링크를 복사했어요"))
                      .catch(() => flashCopy("복사하지 못했어요. 주소를 직접 골라 복사해 주세요"));
                  }}
                >
                  학생 링크 복사
                </Button>
                <Button size="sm" onClick={() => navigate(`/s/${session.id}`)}>
                  이 PC에서 응시 열기
                </Button>
              </div>
              <StatusFlash message={copyMsg} />
            </div>
            {isLoopbackHost() && <p className={s.shareNote}>localhost 주소는 다른 기기에서 열리지 않아요. PC의 네트워크 주소로 이 페이지를 열면 QR도 그 주소로 바뀌어요.</p>}
            <div className={s.after}>
              <Link to="/sessions">응시 현황으로</Link>
              <button type="button" onClick={onAgain}>
                다른 학생 만들기
              </button>
            </div>
          </footer>
        </section>
      </div>
    </div>
  );
}

/** 같은 제출인지 가르는 값: 파일은 고른 파일 그 자체, 주소·예시는 그 값. */
function sourceValue(source: StartSource): unknown {
  return source.kind === "pdf" ? source.file : source.kind === "github" ? source.url : source.sample_id;
}

function isNotFound(e: unknown): boolean {
  return e instanceof ApiError && e.isNotFound;
}

function isGithubUrl(v: string) {
  return /^https?:\/\/(www\.)?github\.com\/[^/\s]+\/[^/\s]+/.test(v.trim());
}
