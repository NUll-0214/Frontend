import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Session, TurnAnswerResult } from "@/domain/types";
import { ApiError } from "@/services/api/ExplainApi";
import { useApi, useQuestionSpeaker } from "@/services/ServicesContext";
import { Button, ChannelChip, ErrorState, Loading, ProgressSegments, TopBar } from "@/shared/ui";
import { useIsNarrow } from "@/shared/lib/hooks";
import { classifyExamError } from "./model/examErrors";
import { createExamState, examReducer, findQuestion, findTurn, hasStarted } from "./model/examMachine";
import { useExamMedia } from "./hooks/useExamMedia";
import { useExamChannels } from "./hooks/useExamChannels";
import { useSessionRecording } from "./hooks/useSessionRecording";
import { useSpeechLines } from "./hooks/useSpeechLines";
import type { CapturedAnswer } from "./hooks/useTurnCapture";
import { IntroScreen } from "./components/IntroScreen";
import { SetupScreen } from "./components/SetupScreen";
import { TurnScreen } from "./components/TurnScreen";
import { Stage } from "./components/Stage";
import { RecordingPill } from "./components/RecordingPill";
import { Generating, GenerationFailed, sessionRefetchMs } from "./components/Generating";
import type { PaperPick } from "@/features/paper/Paper";
import type { PaperMark } from "@/features/paper/marks";
import { useSubmissionBody } from "@/features/paper/useSubmissionBody";
import { TapScreen } from "./components/TapScreen";
import { DoneScreen, PracticeScreen, ReviewScreen } from "./components/StepScreens";
import { soundEnabled, unlockSound } from "@/shared/lib/sound";
import { useSoundToggle } from "@/shared/lib/useSound";
import s from "./components/exam.module.css";

export function ExamPage() {
  const { sessionId = "" } = useParams();
  const api = useApi();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["session", sessionId],
    queryFn: () => api.getSession(sessionId),
    staleTime: Infinity,
    retry: 1,
    // 질문을 만드는 동안 2초, 교수님 검수를 기다리는 동안 5초마다 다시 확인한다. 응시가 시작되면 멈춘다.
    // 응시가 서버에 없다고(404) 답한 뒤에는 끝 화면이므로 더 묻지 않는다.
    refetchInterval: (query) => (query.state.error instanceof ApiError && query.state.error.isNotFound ? false : sessionRefetchMs(query.state.data?.status)),
  });
  if (q.isPending) return <Loading label="질문을 준비하는 중이에요" />;
  // 응시가 서버에 없으면(404) 언제든 끝 화면. 기다리는 중의 그 밖 조회 실패(연결 끊김 등)는 화면을 그대로 두고 다음 주기에 다시 묻는다.
  if (q.isError && q.error instanceof ApiError && q.error.isNotFound) return <LostExam assignmentId={q.data?.assignment_id ?? null} />;
  if (q.isError && q.data === undefined) {
    return (
      <ErrorState
        title="응시 화면을 열지 못했어요"
        message="서버에 연결하지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요. 이미 보낸 답은 저장돼 있어요."
        action={<Button onClick={() => void q.refetch()}>다시 시도</Button>}
      />
    );
  }
  const data = q.data;
  if (data === undefined) return <Loading label="질문을 준비하는 중이에요" />;
  // 질문이 아직 없거나(generating·generation_failed) 열리지 않은(awaiting_review) 응시는 상태 머신에 넣지 않는다.
  switch (data.status) {
    case "generating":
      return <Generating name={data.student_name} title={data.submission.title} />;
    case "generation_failed":
      return (
        <GenerationFailed
          session={data}
          onRetried={(next) => {
            // 다시 만들기를 받은 응시(generating)로 바로 바꾸고, 서버 상태를 한 번 더 확인한다.
            qc.setQueryData(["session", sessionId], next);
            void q.refetch();
          }}
        />
      );
    case "awaiting_review":
      return <AwaitingReview name={data.student_name} title={data.submission.title} total={data.progress.total} />;
    case "in_progress":
    case "completed":
      return <ExamRunner key={data.status} initial={data} />;
  }
}

/** 검수 후 응시: 교수님이 질문을 확인하는 동안 학생이 보는 화면. 열리면 저절로 넘어간다. */
function AwaitingReview({ name, title, total }: { name: string; title: string; total: number }) {
  const reads = useAi()?.speech === "live";
  return (
    <div className={s.shell}>
      <TopBar brandLink={false} crumb={<span>{title}</span>} />
      <div className={s.center}>
        <div className={s.waitMark} aria-hidden>
          <i />
        </div>
        <div>
          <h1 className={s.h1}>
            {name}님 과제로 질문 {total}개가 준비됐어요
          </h1>
          <p className={s.lead}>교수님이 질문을 확인하고 있어요. 확인이 끝나면 이 화면에서 바로 시작돼요. 창을 닫지 말고 기다려 주세요.</p>
        </div>
        <section className={s.sent}>
          <h3>기다리는 동안</h3>
          <ul>
            <li>마이크가 있는 조용한 곳으로 옮겨 두세요.</li>
            <li>질문은 과제의 한 곳을 화면에 짚어 보여 주며 물어요. 쪽 번호는 기억하지 않아도 돼요.</li>
            <li>{reads ? "질문을 읽어 주고, 다 읽으면 바로 녹음돼요." : "질문이 뜨면 바로 녹음돼요."} 생각하면서 말해도 괜찮아요.</li>
          </ul>
        </section>
      </div>
    </div>
  );
}

/** 서버에 어떤 AI가 붙어 있는지(읽어 주기·받아쓰기). 모르면 undefined — 글로만 진행하는 쪽으로 본다. */
function useAi() {
  const api = useApi();
  return useQuery({ queryKey: ["health"], queryFn: async () => api.health(), staleTime: Infinity, retry: false }).data?.ai;
}

function ExamRunner({ initial }: { initial: Session }) {
  const api = useApi();
  const questionSpeaker = useQuestionSpeaker();
  const ai = useAi();
  const lines = useSpeechLines();
  /** 녹음이 실제로 돌고 있는지. 질문을 읽어 주는 동안은 턴 단계여도 녹음 전이다. */
  const [recordingLive, setRecordingLive] = useState(false);
  const [state, dispatch] = useReducer(examReducer, initial, createExamState);
  const [resuming] = useState(() => hasStarted(initial));
  const [tapBusy, setTapBusy] = useState(false);
  const media = useExamMedia();
  const pcMode = state.examMode === "pc_side_camera";
  const { phase, session } = state;
  const channels = useExamChannels(session.id, pcMode && phase.name !== "intro" && phase.name !== "done");
  // 전체 녹화(과제에서 켠 경우만). 근거 사진만 남기는 과제에서는 아무것도 하지 않는다.
  const recording = useSessionRecording({
    session,
    phase: phase.name,
    screenStream: channels.screen.status === "connected" ? channels.screen.source.stream : null,
  });
  // 전체 녹화 과제: 답변 녹음은 녹화용 카메라+마이크 스트림의 소리를 쓴다(캡처는 한 번만, 마이크를 따로 켜는 단계 없음).
  // 그리기 전에 붙여서 "마이크 켜기"가 한 순간도 비치지 않게 한다. 근거 사진만 남기는 과제는 스트림이 없어 아무것도 하지 않는다.
  const sharedStream = recording.cameraStream;
  const { requestMic } = media;
  useLayoutEffect(() => {
    if (sharedStream) void requestMic(sharedStream);
  }, [requestMic, sharedStream]);
  /** 마지막으로 보내려던 녹음. 네트워크 실패 뒤 새로 녹음하지 않고 그대로 다시 보낼 때 쓴다. */
  const pending = useRef<{ questionId: string; turnId: string; answer: CapturedAnswer } | null>(null);

  /** 오류를 다음 할 일로 바꾼다: 응시가 사라졌으면 끝 화면, 연결 문제면 다시 보내기, 그 밖은 이어서 하기. */
  const fail = useCallback((e: unknown, doing?: string) => {
    const view = classifyExamError(e, doing);
    if (view.kind === "lost") return dispatch({ type: "LOST" });
    dispatch({ type: "FAIL", title: view.title, message: view.message, canResend: view.kind === "transient" });
  }, []);

  /** 서버 상태를 다시 받아 다음 단계를 정한다. 같은 답을 두 번 보내 재녹음 기회를 잃는 일을 막는다. */
  const resync = useCallback(async () => {
    try {
      dispatch({ type: "RESYNC", session: await api.getSession(session.id) });
    } catch (e) {
      fail(e);
    }
  }, [api, fail, session.id]);

  const send = useCallback(
    async (questionId: string, turnId: string, answer: CapturedAnswer) => {
      pending.current = { questionId, turnId, answer };
      let result: TurnAnswerResult;
      try {
        result = await api.answerTurn(session.id, questionId, turnId, {
          audio: answer.recording.blob,
          durationSec: answer.recording.durationSec,
          telemetry: answer.telemetry,
          deviceTranscript: answer.deviceTranscript,
        });
      } catch (e) {
        if (e instanceof ApiError && RESYNC_CODES.has(e.code)) return void resync();
        const view = classifyExamError(e);
        if (view.kind === "lost") return void dispatch({ type: "LOST" });
        if (view.kind === "rerecord") {
          pending.current = null;
          return void fail(e);
        }
        // 응답만 잃어버렸을 수 있다: 서버에 이미 저장됐는지 먼저 확인한다.
        try {
          const fresh = await api.getSession(session.id);
          const saved = fresh.questions.find((q) => q.id === questionId)?.turns.find((t) => t.id === turnId)?.status === "answered";
          if (saved) return void dispatch({ type: "RESYNC", session: fresh });
        } catch {
          /* 서버에도 닿지 않는다: 그대로 다시 보내게 한다 */
        }
        return void fail(e);
      }
      pending.current = null;
      dispatch({ type: "TURN_RESULT", result });
    },
    [api, fail, resync, session.id],
  );

  const onCaptured = useCallback(
    (a: CapturedAnswer) => {
      if (phase.name !== "turn") return;
      dispatch({ type: "TURN_STOPPED" });
      void send(phase.questionId, phase.turnId, a);
    },
    [phase, send],
  );

  const onResend = () => {
    const p = pending.current;
    if (!p) return;
    dispatch({ type: "RESEND" });
    void send(p.questionId, p.turnId, p.answer);
  };

  const onTap = useCallback(
    async (selected: string[], elapsedMs: number) => {
      if (phase.name !== "tap") return;
      setTapBusy(true);
      try {
        await api.submitTap(session.id, phase.questionId, selected, elapsedMs);
        dispatch({ type: "TAP_DONE" });
      } catch (e) {
        if (e instanceof ApiError && e.code === "TAP_ALREADY_RECORDED") dispatch({ type: "TAP_DONE" });
        else if (e instanceof ApiError && RESYNC_CODES.has(e.code)) void resync();
        else fail(e, "고른 곳을 보내지");
      } finally {
        setTapBusy(false);
      }
    },
    [api, fail, phase, resync, session.id],
  );

  useEffect(() => {
    if (phase.name !== "completing") return;
    let alive = true;
    api
      .complete(session.id)
      .then(() => alive && dispatch({ type: "COMPLETED" }))
      .catch((e) => {
        if (!alive) return;
        if (e instanceof ApiError && e.code === "SESSION_COMPLETED") dispatch({ type: "COMPLETED" });
        else fail(e, "제출하지");
      });
    return () => {
      alive = false;
    };
  }, [api, fail, phase.name, session.id]);

  // 브라우저는 사용자가 한 번 누른 뒤에야 소리를 낸다: 첫 누름에서 효과음과 읽어 주는 소리를 연다.
  useEffect(() => {
    const open = () => {
      unlockSound();
      questionSpeaker.unlock();
    };
    window.addEventListener("pointerdown", open, { once: true });
    return () => window.removeEventListener("pointerdown", open);
  }, [questionSpeaker]);

  // 연습 질문의 소리를 안내 화면에서 미리 받아 둔다(연습이 바로 시작되게).
  const practiceSpeech = lines.practice?.speech_url ?? null;
  useEffect(() => {
    if (phase.name === "intro" && practiceSpeech && soundEnabled()) questionSpeaker.preload(practiceSpeech);
  }, [phase.name, practiceSpeech, questionSpeaker]);

  // 시험 도중 실수로 창을 닫지 않게 한다.
  useEffect(() => {
    if (phase.name === "done" || phase.name === "intro") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [phase.name]);

  // 녹음·연습·손으로 답하기 도중에는 화면 배치를 바꾸지 않는다.
  // 배치가 바뀌면 그 단계가 새로 시작돼, 창 크기를 바꾸는 것만으로 시간을 다시 받게 된다.
  const liveNarrow = useIsNarrow();
  const body = useSubmissionBody(session.id);
  const locked = phase.name === "practice" || phase.name === "turn" || phase.name === "tap";
  const layout = useRef({ narrow: liveNarrow, hasBody: body.data !== undefined });
  if (!locked) layout.current = { narrow: liveNarrow, hasBody: body.data !== undefined };
  const { narrow, hasBody } = layout.current;
  const ordered = [...session.questions].sort((a, b) => a.order - b.order);
  const currentQ = "questionId" in phase ? findQuestion(session, phase.questionId) : null;
  const currentIdx = currentQ ? ordered.findIndex((x) => x.id === currentQ.id) : -1;

  // 학생이 낸 종이. 아직 묻지 않은 질문의 자리는 표시하지 않는다.
  const [pick, setPick] = useState<PaperPick | null>(null);
  const answering = phase.name === "turn" || phase.name === "uploading" || phase.name === "review";
  const marks: PaperMark[] = answering
    ? ordered
        .filter((q) => q.id === currentQ?.id || q.status === "done")
        .map((q) => ({ id: q.id, order: q.order, anchor: q.anchor, tone: q.id === currentQ?.id ? "ask" : "plain" }))
    : [];
  // 넓은 화면에서는 안내부터 정리까지 종이가 놓인 무대 하나에서 진행한다.
  const onStage = STAGE_PHASES.has(phase.name);
  const staged = !narrow && onStage && hasBody && body.data !== undefined;
  if (!narrow && onStage && !locked && body.isPending) return <Loading label="제출물을 펼치는 중이에요" />;

  const steps = (
    <>
      {phase.name === "intro" && (
        <IntroScreen
          session={session}
          examMode={state.examMode}
          media={media}
          recording={recording}
          resuming={resuming}
          // 전체 녹화 과제는 동의와 카메라가 끝나기 전에는 넘어가지 않는다.
          onStart={() => recording.canStart && dispatch({ type: "INTRO_DONE" })}
          staged={staged}
        />
      )}
      {phase.name === "practice" && <PracticeScreen media={media} onDone={() => dispatch({ type: "PRACTICE_DONE" })} staged={staged} line={lines.practice} />}
      {(phase.name === "turn" || phase.name === "uploading") && currentQ && (
        <TurnScreen
          sessionId={session.id}
          question={currentQ}
          turn={findTurn(session, phase.questionId, phase.turnId)}
          rerecord={phase.rerecord}
          media={media}
          recording={phase.name === "turn"}
          onCaptured={onCaptured}
          onRecording={setRecordingLive}
          staged={staged}
          lead={lines.followUpLead}
        />
      )}
      {phase.name === "tap" && currentQ && <TapScreen key={currentQ.id} sessionId={session.id} question={currentQ} onSubmit={onTap} busy={tapBusy} staged={staged} onPickable={setPick} />}
      {phase.name === "review" && currentQ && (
        <ReviewScreen
          question={currentQ}
          isLast={ordered.every((x) => x.status === "done" && (x.tap_task.done || x.tap_task.choices.length === 0))}
          onRerecord={() => dispatch({ type: "RERECORD" })}
          onNext={() => dispatch({ type: "NEXT" })}
          staged={staged}
          serverTranscript={ai?.transcriber === "live"}
        />
      )}
    </>
  );

  return (
    <div className={staged ? `${s.shell} ${s.shellStage}` : s.shell}>
      {narrow && currentQ ? (
        // 휴대폰: 질문 번호 · 진행 · 녹음 표시만(과제명·로고는 시작 화면에서 이미 봤다)
        <header className={s.mHeader}>
          <b>
            질문 {currentIdx + 1} <span>/ {ordered.length}</span>
          </b>
          <div className={s.mHeaderRight}>
            <ProgressSegments total={ordered.length} current={currentIdx} done={session.progress.done} />
            {phase.name === "turn" && recordingLive && <ChannelChip state="rec">녹음 중</ChannelChip>}
            <SoundToggle />
          </div>
          <RecordingPill indicator={recording.indicator} hanging />
        </header>
      ) : (
      <TopBar
        brandLink={false}
        crumb={<span>{session.submission.title}</span>}
        right={
          <div className={s.topRight}>
            {currentQ && (
              <>
                <span className={s.qcount}>
                  질문 {currentIdx + 1} / {ordered.length}
                </span>
                <ProgressSegments total={ordered.length} current={currentIdx} done={session.progress.done} />
              </>
            )}
            <SoundToggle />
            {(phase.name === "turn" || pcMode || recording.indicator !== "off") && (
              <div className={s.chips}>
                {phase.name === "turn" && recordingLive && <ChannelChip state="rec">녹음 중</ChannelChip>}
                <RecordingPill indicator={recording.indicator} />
                {pcMode && phase.name !== "intro" && phase.name !== "setup" && phase.name !== "done" && (
                  <>
                    <ChannelChip state={channels.screen.status === "connected" ? "on" : "off"}>화면 공유</ChannelChip>
                    <ChannelChip state={channels.webcam.status === "connected" ? "on" : "off"}>정면 카메라</ChannelChip>
                    <ChannelChip state={channels.side.status === "connected" ? "on" : "off"}>측면 휴대폰</ChannelChip>
                  </>
                )}
              </div>
            )}
          </div>
        }
      />
      )}
      <main className={s.main}>
        {staged && body.data ? (
          <Stage body={body.data} marks={marks} activeId={answering ? (currentQ?.id ?? null) : null} pick={phase.name === "tap" ? pick : null}>
            {steps}
          </Stage>
        ) : narrow || phase.name === "intro" ? (
          steps
        ) : (
          // 넓은 화면인데 제출물 본문을 받지 못했을 때: 좁은 화면 배치를 가운데에 둔다.
          onStage && <div className={s.solo}>{steps}</div>
        )}
        {phase.name === "setup" && <SetupScreen session={session} channels={channels} onDone={() => dispatch({ type: "SETUP_DONE" })} />}
        {phase.name === "completing" && <Loading label="답변을 정리해서 교수님께 보내는 중이에요" />}
        {phase.name === "done" && <DoneScreen examMode={state.examMode} answered={ordered.length} material={session.submission.material} recorded={recording.required && recording.consented} closing={recording.closing} sessionId={session.id} />}
        {phase.name === "error" && (
          <ErrorState
            title={phase.title}
            message={phase.message}
            action={
              <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
                {phase.canResend && pending.current && <Button onClick={onResend}>녹음한 답 다시 보내기</Button>}
                <Button variant={phase.canResend && pending.current ? "secondary" : "primary"} onClick={() => dispatch({ type: "RETRY" })}>
                  {phase.retry.name === "turn" ? "새로 녹음하기" : "이어서 하기"}
                </Button>
              </div>
            }
          />
        )}
        {phase.name === "lost" && <LostExam assignmentId={session.assignment_id} />}
      </main>
    </div>
  );
}

/** 서버에 이 응시가 없을 때의 끝 화면. 다시 보내기·다시 녹음은 소용없으니 다시 시작할 곳 하나만 준다. */
export function LostExam({ assignmentId }: { assignmentId: string | null }) {
  return (
    <ErrorState
      title="이 응시를 더 이어 갈 수 없어요"
      message={
        assignmentId
          ? "서버에서 이 응시 기록을 찾지 못했어요. 과제 링크에서 이름과 과제를 다시 올리면 처음부터 새로 시작해요."
          : "서버에서 이 응시 기록을 찾지 못했어요. 교수님께 받은 과제 링크(QR)를 다시 열어 처음부터 시작해 주세요."
      }
      action={
        assignmentId ? (
          <Link to={`/a/${assignmentId}`} className={s.lostLink}>
            과제 링크에서 다시 시작하기
          </Link>
        ) : undefined
      }
    />
  );
}

/** 소리(효과음 + 질문 읽어 주기) 켬/끔. 이 기기에 기억한다. 끄면 질문을 읽어 주지 않고 뜨는 순간 녹음한다. */
function SoundToggle() {
  const [on, toggle] = useSoundToggle();
  const questionSpeaker = useQuestionSpeaker();
  return (
    <button
      type="button"
      className={s.soundBtn}
      onClick={() => (unlockSound(), questionSpeaker.unlock(), toggle())}
      aria-pressed={on}
      aria-label={on ? "소리 끄기(질문 읽어 주기 포함)" : "소리 켜기(질문 읽어 주기 포함)"}
    >
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M11 5L6 9H3v6h3l5 4z" />
        {on ? <path d="M15.5 8.5a5 5 0 010 7M18.5 5.5a9 9 0 010 13" /> : <path d="M22 9l-6 6M16 9l6 6" />}
      </svg>
      {on ? "소리 켬" : "소리 끔"}
    </button>
  );
}

/** 종이가 놓인 무대에서 진행하는 단계. 채널 연결·완료·오류는 무대 밖 화면이다. */
const STAGE_PHASES = new Set(["intro", "practice", "turn", "uploading", "tap", "review"]);

/** 서버와 클라이언트가 어긋났다는 뜻: 서버 상태로 다시 맞춘다. */
const RESYNC_CODES = new Set(["TURN_NOT_FOUND", "TURN_NOT_ANSWERABLE", "RERECORD_LIMIT_EXCEEDED", "QUESTION_OUT_OF_ORDER", "SESSION_COMPLETED", "INVALID_TRANSITION", "CONCURRENT_UPDATE"]);

