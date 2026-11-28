import { useEffect, useMemo, useRef, type ReactNode } from "react";
import type { Question, SpeechLine, Turn } from "@/domain/types";
import { RecordPill } from "@/shared/ui/RecordPill";
import type { ExamMedia } from "../hooks/useExamMedia";
import { useTurnCapture, type CapturedAnswer } from "../hooks/useTurnCapture";
import { NO_VOICE_HINT, TURN_SILENCE_MS, useNoVoiceHint } from "../model/practice";
import { speechQueue } from "../model/speech";
import { ReadingDock } from "./ReadingDock";
import { InlineSource } from "./SourcePanel";
import { Guide } from "./Guide";
import { Ask, History, Panel, Where } from "./Thread";
import s from "./exam.module.css";

interface TurnProps {
  sessionId: string;
  question: Question;
  turn: Turn;
  rerecord: boolean;
  /** 넓은 화면: 종이 옆 질문 카드 안에 놓인다. 좁은 화면: 질문 아래에 짚은 곳을 붙이고 녹음 막대는 아래에 둔다. */
  staged: boolean;
  /** 꼬리질문 앞에 읽는 고정 문장("이어서 물을게요."). 화면 문구도 이 글자 그대로 쓴다. */
  lead?: SpeechLine | null;
}

interface CaptureProps {
  media: ExamMedia;
  onCaptured: (a: CapturedAnswer) => void;
  /** 녹음이 실제로 돌고 있는지(질문을 읽어 주는 동안은 아니다). 윗줄의 "녹음 중" 표시가 쓴다. */
  onRecording?: (on: boolean) => void;
}

/** 한 턴. 질문이 뜨면 면접관이 읽어 주고, 다 읽은 순간 녹음이 시작된다(읽을 소리가 없으면 뜨는 순간 녹음). */
export function TurnScreen({ media, recording, onCaptured, onRecording, ...turn }: TurnProps & CaptureProps & { recording: boolean }) {
  const key = `${turn.turn.id}-${turn.rerecord ? "r" : "f"}`;
  if (recording) return <Recording key={key} turnKey={key} media={media} onCaptured={onCaptured} onRecording={onRecording} {...turn} />;
  return (
    <Panel
      staged={turn.staged}
      follow
      dock={
        <div className={s.uploading} role="status">
          <span className={s.dots} aria-hidden>
            <i />
            <i />
            <i />
          </span>
          듣고 정리하는 중이에요
        </div>
      }
    >
      <Guide mood="think" say="들은 말을 정리하고 있어요" />
      <Conversation {...turn} />
    </Panel>
  );
}

/** 마운트 = 턴 시작(읽어 주기 → 녹음). 답을 다 받을 때까지만 존재한다. */
function Recording({ turnKey, media, onCaptured, onRecording, ...turn }: TurnProps & CaptureProps & { turnKey: string }) {
  const isMain = turn.turn.kind === "main";
  const { speech_url, speech_duration_ms, kind } = turn.turn;
  const { rerecord, lead } = turn;
  const speech = useMemo(() => speechQueue({ turn: { kind, speech_url, speech_duration_ms }, rerecord, lead }), [kind, speech_url, speech_duration_ms, rerecord, lead]);
  const cap = useTurnCapture({
    media,
    timeLimitSec: turn.turn.time_limit_sec,
    interjections: isMain && !turn.rerecord ? turn.question.interjections : undefined,
    onFinished: onCaptured,
    turnKey,
    speech,
  });
  // 안내만 한다. 소리가 안 잡혀도 녹음은 멈추지 않는다(생각하는 중일 수 있다).
  // 질문을 읽어 주는 동안은 녹음 전이므로 타이머를 돌리지 않고, 녹음이 시작된 순간부터 센다.
  const noVoice = useNoVoiceHint(media.level, TURN_SILENCE_MS, turnKey, !cap.speaking);
  useEffect(() => {
    onRecording?.(!cap.speaking);
    return () => onRecording?.(false);
  }, [cap.speaking, onRecording]);

  // 읽어 주는 턴에서는 이 줄의 자리를 처음부터 잡아 둔다(녹음이 시작될 때 아래 내용이 밀리지 않게).
  const replay = (speech.length > 0 || cap.speechNotice) && (
    <p className={s.replay}>
      {cap.speechNotice && <span>{cap.speechNotice}</span>}
      {cap.canReplay && (
        <button type="button" onClick={cap.replay}>
          다시 듣기
        </button>
      )}
      {cap.canReplay && <span>다시 들어도 시간은 계속 가요</span>}
      {cap.replayUsed && <span>질문을 한 번 다시 들었어요</span>}
    </p>
  );

  // 화면 이탈은 질문 글이 보이는 순간부터 기록되므로, 읽어 주는 동안 벗어났어도 같은 자리에 같은 안내를 띄운다.
  const leftApp = cap.leftApp && <p className={s.leftApp}>답하는 중에 화면을 벗어났어요. 이 기록은 교수님께 함께 전달돼요.</p>;

  if (cap.speaking)
    return (
      <Panel staged={turn.staged} follow dock={<ReadingDock seconds={turn.turn.time_limit_sec} onSkip={cap.skipSpeech} />}>
        <Guide mood="ask" say="질문을 읽어 드릴게요" level={cap.speechLevel} />
        <Conversation {...turn} underAsk={replay} tailKey={`|${cap.leftApp}`}>
          {leftApp}
        </Conversation>
      </Panel>
    );
  return (
    <Panel
      staged={turn.staged}
      follow
      dock={
        <>
          <RecordPill secondsLeft={cap.secondsLeft} totalSeconds={turn.turn.time_limit_sec} level={media.level} onStop={cap.stop} />
          <p className={s.dockHint}>{cap.interjection ? "멈추지 말고 이어서 말하면 돼요" : noVoice ? NO_VOICE_HINT : "생각하면서 말해도, \"음…\"으로 시작해도 괜찮아요"}</p>
        </>
      }
    >
      <Guide mood="listen" say={cap.interjection ? "잠깐요, 이어서 물을게요" : "듣고 있어요. 말씀해 주세요"} level={media.level} />
      <Conversation {...turn} underAsk={replay} tailKey={`${cap.interjection?.id ?? ""}|${cap.leftApp}`}>
        {cap.interjection && (
          <div className={s.interject} role="alert">
            <small>잠깐요, 하나만 이어서</small>
            {cap.interjection.prompt}
          </div>
        )}
        {leftApp}
        {cap.heard && (
          <p className={s.liveHeard} aria-live="off">
            <small>듣고 있어요</small>
            {tail(cap.heard)}
          </p>
        )}
      </Conversation>
    </Panel>
  );
}

/** 긴 말은 끝부분만: 지금 하는 말이 늘 보이게. */
function tail(text: string, max = 90) {
  return text.length > max ? `…${text.slice(-max)}` : text;
}

function Conversation({
  sessionId,
  question,
  turn,
  rerecord,
  staged,
  lead,
  underAsk,
  tailKey,
  children,
}: TurnProps & { underAsk?: ReactNode; tailKey?: string; children?: ReactNode }) {
  const current = useRef<HTMLDivElement>(null);
  // 휴대폰에서는 지금 답해야 할 질문이 화면 위쪽에 오도록 맞춘다(아래 녹음 막대에 가리지 않게).
  useEffect(() => {
    if (!staged) current.current?.scrollIntoView({ block: "start" });
  }, [staged, turn.id]);
  // 끼어들기·화면 이탈 안내가 새로 생기면 그것도 보이게(타이머가 돌 때마다가 아니라 내용이 바뀔 때만)
  const tail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!staged && tailKey && tailKey !== "|false") tail.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [staged, tailKey]);

  const main = turn.kind === "main";
  return (
    <>
      <Where label={`질문 ${question.order}`} place={question.anchor.label} tag={rerecord ? "다시 녹음" : undefined} />
      {!main && <History question={question} until={turn} clamp={staged} />}
      <div ref={current} className={s.now}>
        {!main && <p className={s.next}>{lead?.text ?? "이어서 물을게요."}</p>}
        <Ask small={!main}>{main ? question.prompt : turn.prompt}</Ask>
        {underAsk}
      </div>
      {!staged && <InlineSource anchor={question.anchor} sessionId={sessionId} />}
      {rerecord && <p className={s.fine}>두 녹음 모두 교수님께 전달돼요.</p>}
      {children}
      <div ref={tail} />
    </>
  );
}
