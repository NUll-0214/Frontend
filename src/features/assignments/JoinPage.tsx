import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { QUESTIONS_WITHOUT_ASSIGNMENT, placesLabel } from "@/domain/questionCount";
import type { DemoScenario, JoinInput, JoinSource } from "@/domain/types";
import { ApiError } from "@/services/api/ExplainApi";
import { useApi } from "@/services/ServicesContext";
import { Button, Field, LoadError, PageSkeleton, inputClass } from "@/shared/ui";
import { LogoLockup } from "@/shared/ui/Logo";
import { cx } from "@/shared/lib/cx";
import { isNetworkFailure, useSubmitKey } from "@/shared/lib/submitKey";
import s from "./assign.module.css";

const ACCEPT = ".pdf,.hwp,.hwpx,.doc,.docx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.heic,application/pdf,image/*";
const READING_STEPS = ["쪽을 펼치는 중이에요", "표·그래프·글을 나누는 중이에요", "물어볼 곳을 고르는 중이에요", "질문을 다듬는 중이에요"];

/** 학생 입장: 과제 QR → 이름 → 낸 과제 올리기(휴대폰은 사진 찍기) → 질문 만드는 중 → 응시. */
export function JoinPage() {
  const { assignmentId = "" } = useParams();
  const api = useApi();
  const navigate = useNavigate();
  // 학생은 교수 토큰이 없으니 공개 조회를 쓴다(기준·출제 틀은 학생에게 보내지 않는다, 이슈 #6).
  const a = useQuery({ queryKey: ["assignment-public", assignmentId], queryFn: () => api.getPublicAssignment(assignmentId), retry: 1 });
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [github, setGithub] = useState("");
  const [useGithub, setUseGithub] = useState(false);
  const [scenario, setScenario] = useState<DemoScenario>("honest");
  const [touched, setTouched] = useState(false);
  const [drag, setDrag] = useState(false);
  const camera = useRef<HTMLInputElement>(null);

  // 멱등 키로 비동기 접수(이슈 #5): 응답을 받을 때까지 같은 키, 보내는 동안 잠금. 키 생명주기는 useSubmitKey.
  const submitKey = useSubmitKey();
  const join = useMutation({
    mutationFn: ({ input, key }: { input: JoinInput; key: string }) => api.joinAssignment(assignmentId, input, key),
    onSuccess: (session) => navigate(`/s/${session.id}`),
    onSettled: (_session, error) => submitKey.end(error),
  });
  /** 이 입력을 보낸다. 지난번과 같은 입력이고 응답을 못 받았으면 같은 키로, 보내는 중이면 보내지 않는다. */
  const send = (input: JoinInput) => {
    const key = submitKey.begin([input.student_name, input.source.kind, sourceValue(input.source), input.scenario]);
    if (key) join.mutate({ input, key });
  };
  const sendSource = (source: JoinSource) => send({ student_name: name.trim(), source, scenario: a.data?.mode === "demo" ? scenario : null });

  if (a.isPending || a.isError)
    return (
      <div className={s.join}>
        <header className={s.joinTop}>
          <span className={s.brand}>
            <LogoLockup />
          </span>
        </header>
        {a.isPending ? <PageSkeleton variant="form" label="과제를 여는 중이에요" /> : <LoadError error={a.error} viewer="student" onRetry={() => void a.refetch()} />}
      </div>
    );
  if (join.isPending) return <Reading file={file} />;

  const as = a.data;
  const source: JoinSource | null = useGithub ? (/^https?:\/\/(www\.)?github\.com\/[^/\s]+\/[^/\s]+/.test(github.trim()) ? { kind: "github", url: github.trim() } : null) : file ? { kind: "file", file } : null;
  const nameError = touched && !name.trim() ? "이름을 적어 주세요." : null;
  const fileError = touched && !source ? (useGithub ? "https://github.com/아이디/저장소 형태로 적어 주세요." : "낸 과제 파일을 올려 주세요.") : null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!name.trim() || !source) return;
    sendSource(source);
  };

  return (
    <div className={s.join}>
      <header className={s.joinTop}>
        <span className={s.brand}>
          <LogoLockup />
        </span>
      </header>
      <form className={s.joinBody} onSubmit={submit} noValidate>
        <div>
          <p className={s.course}>{as.course}</p>
          <h1 className={s.joinTitle}>{as.title}</h1>
          <p className={s.lead}>낸 과제를 올리면, 그 안의 {placesLabel(as.question_count || QUESTIONS_WITHOUT_ASSIGNMENT)}을 짚어 물어봐요. 말로 답하면 돼요.</p>
          {as.recording.mode === "full" && <p className={s.lead}>이 과제는 응시하는 동안 영상으로 기록돼요.</p>}
        </div>

        <Field label="이름" error={nameError}>
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 김하린" autoComplete="name" maxLength={40} />
        </Field>

        <div className={s.uploadBox}>
          <span className={s.uploadLabel}>낸 과제</span>
          {useGithub ? (
            <input className={inputClass} value={github} onChange={(e) => setGithub(e.target.value)} placeholder="https://github.com/아이디/저장소" inputMode="url" />
          ) : (
            <label
              className={cx(s.drop, drag && s.dropOn, file && s.dropDone)}
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                const f = e.dataTransfer.files[0];
                if (f) setFile(f);
              }}
            >
              <input type="file" accept={ACCEPT} className="visually-hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              {file ? (
                <>
                  <FilePreview file={file} />
                  <b>{file.name}</b>
                  <span>{Math.max(1, Math.round(file.size / 1024))}KB · 다른 파일을 고르려면 다시 누르세요</span>
                </>
              ) : (
                <>
                  <b>파일 고르기</b>
                  <span>PDF · 한글 · 워드 · 발표 자료 · 사진</span>
                </>
              )}
            </label>
          )}
          <div className={s.uploadAlt}>
            {!useGithub && (
              <button type="button" onClick={() => camera.current?.click()}>
                손으로 푼 것은 사진 찍기
              </button>
            )}
            <button type="button" onClick={() => setUseGithub(!useGithub)}>
              {useGithub ? "파일로 올리기" : "코드는 깃허브 주소로"}
            </button>
          </div>
          <input ref={camera} type="file" accept="image/*" capture="environment" className="visually-hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          {fileError && <p className={s.error}>{fileError}</p>}
        </div>

        {as.mode === "demo" && as.sample_id && (
          <div className={s.demoBox}>
            <p>시연: 예시 학생의 과제로 해 볼 수 있어요.</p>
            <div className={s.topActions}>
              <div className={s.seg}>
                <button type="button" aria-pressed={scenario === "honest"} onClick={() => setScenario("honest")}>
                  직접 설명
                </button>
                <button type="button" aria-pressed={scenario === "relayed"} onClick={() => setScenario("relayed")}>
                  화면 보고 읽기
                </button>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setTouched(true);
                  if (name.trim()) sendSource({ kind: "sample", sample_id: as.sample_id! });
                }}
              >
                예시 과제로 시작
              </Button>
            </div>
          </div>
        )}

        {join.isError && (
          <p className={s.error} role="alert">
            {join.error instanceof ApiError && join.error.code !== "network" && join.error.code !== "timeout"
              ? join.error.message
              : "과제를 보내지 못했어요. 인터넷 연결을 확인한 뒤 다시 눌러 주세요."}
          </p>
        )}
        {join.isError && isNetworkFailure(join.error) && join.variables && (
          // 보낸 그대로(같은 키) 다시 보낸다. 서버가 이미 받았으면 같은 응시로 이어진다.
          <Button variant="secondary" block onClick={() => join.variables && send(join.variables.input)}>
            다시 보내기
          </Button>
        )}
        <div className={s.joinFoot}>
          <Button type="submit" size="lg" block disabled={join.isPending}>
            올리고 시작하기
          </Button>
          <p className={s.note}>올린 과제와 녹음은 교수님께만 전달돼요.</p>
        </div>
      </form>
    </div>
  );
}

/** 같은 제출인지 가르는 값: 파일은 고른 파일 그 자체, 주소·예시는 그 값. */
function sourceValue(source: JoinSource): unknown {
  return source.kind === "file" ? source.file : source.kind === "github" ? source.url : source.sample_id;
}

function FilePreview({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file.type.startsWith("image/")) return;
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return url ? <img className={s.filePreview} src={url} alt="" /> : null;
}

/** 질문을 만드는 동안: 올린 과제를 읽고 있다는 것을 단계로 보여 준다. */
function Reading({ file }: { file: File | null }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setStep((x) => Math.min(READING_STEPS.length - 1, x + 1)), 1800);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div className={s.reading} role="status" aria-live="polite">
      <div className={s.readingPaper} aria-hidden>
        {file?.type.startsWith("image/") ? <FilePreview file={file} /> : <span className={s.readingLines} />}
        <span className={s.readingScan} />
      </div>
      <ol className={s.readingSteps}>
        {READING_STEPS.map((t, i) => (
          <li key={t} className={cx(i < step && s.stepDone, i === step && s.stepNow)}>
            {t}
          </li>
        ))}
      </ol>
    </div>
  );
}
