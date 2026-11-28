import { useEffect, useRef, useState } from "react";
import type { ExamMode, Session } from "@/domain/types";
import { Button } from "@/shared/ui";
import { cx } from "@/shared/lib/cx";
import type { ExamMedia } from "../hooks/useExamMedia";
import type { SessionRecording } from "../hooks/useSessionRecording";
import { Panel } from "./Thread";
import { Guide } from "./Guide";
import { unlockSound } from "@/shared/lib/sound";
import { useSoundToggle } from "@/shared/lib/useSound";
import { useQuestionSpeaker } from "@/services/ServicesContext";
import s from "./exam.module.css";

/** 시작 전 안내: 규칙을 숨기지 않고 먼저 말하고, 마이크를 여기서 한 번만 켠다. */
export function IntroScreen({
  session,
  examMode,
  media,
  recording,
  resuming,
  onStart,
  staged,
}: {
  session: Session;
  examMode: ExamMode;
  media: ExamMedia;
  /** 전체 녹화 과제면 마이크를 켜기 전에 녹화 안내·동의·카메라 권한을 먼저 받는다. */
  recording: SessionRecording;
  resuming: boolean;
  onStart: () => void;
  /** 넓은 화면: 왼쪽에 낸 종이가 놓여 있고, 안내는 그 옆 카드에 들어간다. */
  staged: boolean;
}) {
  const r = session.rules;
  const ready = media.mic.status === "ready";
  const material = session.submission.material;
  const code = material === "code";
  const thing = code ? "코드" : material === "pages" ? "과제" : "글";
  const place = code ? "코드 줄" : material === "pages" ? "제출물 위의 한 곳" : "글의 문단";
  const pc = examMode === "pc_side_camera";
  const count = session.questions.length;
  const questionSpeaker = useQuestionSpeaker();
  const [soundOn] = useSoundToggle();
  // 면접관이 질문을 읽어 주는 응시인지(서버가 소리 주소를 줬고, 이 기기의 소리가 켜져 있다).
  const reads = soundOn && session.questions.some((q) => Boolean(q.speech_url));
  /** 누른 동작 안에서 효과음과 읽어 주는 소리를 함께 연다(휴대폰은 누른 뒤에야 소리를 낸다). */
  const unlock = () => {
    unlockSound();
    questionSpeaker.unlock();
  };
  const head = (
    <>
      <Guide mood="ask" pose="wave" say={`안녕하세요, ${session.student_name}님! 면접관 쫑이예요`} big />
      <div>
        <p className={s.kicker}>{session.submission.title}</p>
        <h1 className={s.h1}>
          {session.student_name}님이 낸 {thing}에서
          <br />
          {count}군데를 짚어 물어볼게요
        </h1>
      </div>
      {resuming && <p className={s.lead}>중간에 멈춘 곳부터 이어서 할게요. 이미 답한 질문은 다시 하지 않아요.</p>}
      <ul className={s.rules}>
        <Rule title="물어보는 곳은 화면에 표시돼요">몇 쪽 몇째 문단인지 기억하지 않아도 돼요. 질문할 때마다 그 자리를 짚어 보여 줘요.</Rule>
        {reads ? (
          <Rule title="질문을 읽어 주고, 다 읽으면 바로 녹음돼요">답하는 시간은 다 읽은 뒤부터 가요. 생각하면서 말해도, "음…"으로 시작해도 괜찮아요.</Rule>
        ) : (
          <Rule title="질문이 뜨면 바로 녹음돼요">읽는 시간이 따로 없어요. 생각하면서 말해도, "음…"으로 시작해도 괜찮아요.</Rule>
        )}
        <Rule title="짧게 여러 번 묻고 답해요">
          질문마다 {r.main_time_limit_sec}초, 이어지는 질문은 {r.follow_up_time_limit_sec}초예요. 말하는 중에 이어서 물을 수도 있어요.
        </Rule>
        <Rule title="말로 답하고, 한 번은 손으로 답해요">
          글자를 입력하는 칸은 없어요. 질문마다 한 번, {place}을 눌러서 답해요.
        </Rule>
        {pc && <Rule title="화면·얼굴·책상을 함께 기록해요">전체 화면 공유, 정면 카메라, 옆에 세운 휴대폰을 연결해요. 삼성 GSAT·코딩테스트와 같은 방식이에요.</Rule>}
        <Rule title="판단은 교수님이 직접 해요">
          잘못 들렸다면 질문마다 한 번 다시 녹음할 수 있어요. 답변이 어색하게 기록되면 3분 대면 확인이 있을 수 있어요.
        </Rule>
      </ul>
    </>
  );
  const cam = recording.camera;
  const camBlocked = cam.status === "denied" || cam.status === "unsupported";
  // 전체 녹화 과제: 동의 → 카메라 → (지금까지와 같은) 마이크 순서. 앞 단계가 끝나기 전에는 시작 버튼이 나오지 않는다.
  const foot = !recording.canStart ? (
    <div className={s.introFoot}>
      {!recording.consented && <RecordingNotice withScreen={recording.withScreen} retentionDays={recording.retentionDays} />}
      {camBlocked && (
        <p className={s.alert} role="alert">
          {cam.message}
        </p>
      )}
      {recording.agreeError && (
        <p className={s.alert} role="alert">
          {recording.agreeError}
        </p>
      )}
      {!recording.consented ? (
        <Button size="lg" block onClick={() => (unlockSound(), void recording.agree())} disabled={recording.agreeing || cam.status === "unsupported"}>
          동의하고 계속하기
        </Button>
      ) : (
        <Button size="lg" block onClick={() => (unlockSound(), void recording.requestCamera())} disabled={cam.status === "requesting" || cam.status === "unsupported"}>
          {cam.status === "requesting" ? "카메라 허용을 기다리는 중…" : cam.status === "denied" ? "다시 시도" : "카메라 켜기"}
        </Button>
      )}
      <p className={s.note}>녹화가 어려우면 교수님께 대면 응시를 요청하세요</p>
    </div>
  ) : (
    <div className={s.introFoot}>
      {recording.required && recording.cameraStream && <CameraPreview stream={recording.cameraStream} pc={pc} />}
      <MicCheck media={media} />
      {media.mic.status === "denied" && <p className={s.alert}>{media.mic.message}</p>}
      {ready ? (
        <Button size="lg" block onClick={() => (unlock(), onStart())}>
          {pc ? "화면과 카메라 연결하기" : resuming ? "이어서 하기" : "연습 질문으로 시작하기"}
        </Button>
      ) : (
        // 전체 녹화 과제는 이미 연 카메라+마이크의 소리를 쓴다(보통은 응시 화면이 먼저 붙여 이 버튼이 보이지 않는다).
        <Button size="lg" block onClick={() => (unlock(), void media.requestMic(recording.cameraStream ?? undefined))} disabled={media.mic.status === "requesting"}>
          {media.mic.status === "requesting" ? "마이크 허용을 기다리는 중…" : "마이크 켜기"}
        </Button>
      )}
      <p className={s.note}>녹음과 받아쓰기는 교수님께만 전달돼요.</p>
    </div>
  );
  // 넓은 화면: 규칙이 길어도 시작 버튼은 카드 아래에 늘 보인다.
  if (staged) return <Panel staged dock={foot}>{head}</Panel>;
  return (
    <div className={s.center}>
      {head}
      {foot}
    </div>
  );
}

/** 녹화 안내 카드. 동의하기 전에 무엇을·누가·언제까지를 먼저 말한다. */
function RecordingNotice({ withScreen, retentionDays }: { withScreen: boolean; retentionDays: number }) {
  return (
    <section className={s.recNotice} aria-labelledby="recording-notice-title">
      <h2 id="recording-notice-title">이 응시는 영상으로 기록돼요</h2>
      <ul>
        <li>카메라와 목소리를 응시하는 동안 녹화해요</li>
        {withScreen && <li>공유한 화면도 함께 녹화해요</li>}
        <li>교수님만 볼 수 있어요</li>
        <li>응시가 끝나고 {retentionDays}일 뒤 자동으로 지워져요</li>
      </ul>
    </section>
  );
}

function Rule({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <li>
      <b>{title}</b>
      <span>{children}</span>
    </li>
  );
}

/** 전체 녹화 과제: 녹화될 내 얼굴을 시작 전에 확인한다. 안내 화면에만 두고, 응시 화면에는 "녹화 중" 표시만 있다. */
function CameraPreview({ stream, pc }: { stream: MediaStream; pc: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    v.srcObject = stream;
    return () => {
      v.srcObject = null;
    };
  }, [stream]);
  return (
    <figure className={s.camPreview}>
      <video ref={video} autoPlay muted playsInline aria-label="내 얼굴 미리 보기" />
      <figcaption>{pc ? "얼굴이 이 안에 보이게 앉아 주세요." : "얼굴이 이 안에 보이게 휴대폰을 세워 주세요."}</figcaption>
    </figure>
  );
}

/** "아, 아—" 해 보면 막대가 움직인다. 시험 전에 소리가 들어가는지 학생이 직접 확인한다. */
function MicCheck({ media }: { media: ExamMedia }) {
  const [lvl, setLvl] = useState(0);
  const on = media.mic.status === "ready";
  const { level } = media;
  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => setLvl(level()), 80);
    return () => window.clearInterval(t);
  }, [on, level]);
  return (
    <div className={cx(s.mic, on && s.micOn)} aria-live="polite">
      <span className={s.micDot} aria-hidden />
      <span>{on ? (lvl > 0.08 ? "목소리가 잘 들려요" : "\"아, 아\" 하고 말해 보세요") : "마이크가 아직 꺼져 있어요"}</span>
      <div className={s.meter} aria-hidden>
        <b style={{ width: `${Math.round(Math.min(1, lvl * 1.6) * 100)}%` }} />
      </div>
    </div>
  );
}
