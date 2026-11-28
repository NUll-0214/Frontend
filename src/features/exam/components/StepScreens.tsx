import { useEffect, useState, type ReactNode } from "react";
import type { ExamMode, Material, Question, SpeechLine } from "@/domain/types";
import { Button } from "@/shared/ui";
import type { ExamMedia } from "../hooks/useExamMedia";
import type { RecordingClosing } from "../hooks/useSessionRecording";
import { useTurnCapture, type CapturedAnswer } from "../hooks/useTurnCapture";
import { NO_VOICE_HINT, PRACTICE_SILENCE_MS, practiceHeard, useNoVoiceHint } from "../model/practice";
import type { SpeechClip } from "../model/speech";
import { RecordPill } from "@/shared/ui/RecordPill";
import type { ZzongMood } from "@/shared/ui/Zzong";
import { Ask, History, Panel, Where } from "./Thread";
import { Guide } from "./Guide";
import { ResultNotice } from "@/features/results/ResultNotice";
import { ReadingDock } from "./ReadingDock";
import { play, soundEnabled } from "@/shared/lib/sound";
import s from "./exam.module.css";

const PRACTICE_SEC = 12;
/** 연습 질문. 서버의 고정 문장(`practice`)과 글자까지 같다. 서버 문장을 받았으면 그것을 쓴다. */
const PRACTICE_PROMPT = "오늘 아침에 무엇을 먹었는지, 생각나는 대로 말해 주세요.";
const NO_SPEECH: SpeechClip[] = [];

/** 연습 결과. null = 아직 녹음 중 */
type PracticeResult = { heard: boolean } | null;

/**
 * 점수와 무관한 연습 질문. "질문을 읽어 주고, 다 읽으면 바로 녹음"을 한 번 몸으로 겪게 한다. 서버로 보내지 않는다.
 * `line`은 서버의 연습 문장과 그 소리. 없으면 지금까지처럼 글로만 뜨고 곧바로 녹음한다.
 */
export function PracticeScreen({ media, onDone, staged, line }: { media: ExamMedia; onDone: () => void; staged: boolean; line?: SpeechLine | null }) {
  const [result, setResult] = useState<PracticeResult>(null);
  const [attempt, setAttempt] = useState(1);
  const micOff = media.mic.status !== "ready";
  const head = (mood: ZzongMood, say: string, level: () => number = media.level) => (
    <>
      <Guide mood={mood} say={say} level={level} />
      <Where label="연습" place="교수님께 전달되지 않아요" />
      <Ask>{line?.text ?? PRACTICE_PROMPT}</Ask>
    </>
  );
  // 처음 한 번만 읽어 준다. 다시 하는 연습은 이미 들은 질문이라 곧바로 녹음한다.
  const speech: SpeechClip[] = attempt === 1 && line?.speech_url ? [{ url: line.speech_url, durationMs: line.speech_duration_ms }] : NO_SPEECH;
  // 마이크가 중간에 끊겼다: 녹음을 돌리지 않고 다시 켜게 한다.
  if (micOff)
    return (
      <Panel
        staged={staged}
        dock={
          <Button size="lg" block onClick={() => void media.requestMic()} disabled={media.mic.status === "requesting"} autoFocus>
            마이크 켜기
          </Button>
        }
      >
        {head("idle", "마이크가 꺼졌어요")}
        <p className={s.lead}>마이크가 꺼졌어요. 다시 켜 주세요.</p>
      </Panel>
    );
  if (!result)
    return (
      <PracticeRecorder
        key={attempt}
        media={media}
        staged={staged}
        turnKey={`practice-${attempt}`}
        speech={speech}
        onFinished={(answer) => setResult({ heard: practiceHeard(answer.telemetry.speech_segments) })}
        head={(speaking, speechLevel) => (speaking ? head("ask", "연습 질문을 읽어 드릴게요", speechLevel) : head("listen", "연습이에요. 편하게 말해 보세요"))}
      />
    );
  if (!result.heard)
    return (
      <Panel
        staged={staged}
        dock={
          <div className={s.actions}>
            <Button
              size="lg"
              block
              autoFocus
              onClick={() => {
                setAttempt((n) => n + 1);
                setResult(null);
              }}
            >
              연습 다시 하기
            </Button>
            <Button variant="ghost" size="sm" block onClick={onDone}>
              그래도 시작하기
            </Button>
          </div>
        }
      >
        {head("idle", "목소리가 안 들렸어요")}
        <p className={s.lead}>
          마이크에 소리가 잡히지 않았어요. 마이크가 음소거돼 있지 않은지, 다른 마이크가 선택돼 있지 않은지 확인하고 다시 해 보세요.
        </p>
      </Panel>
    );
  return (
    <Panel
      staged={staged}
      dock={
        <Button size="lg" block onClick={onDone} autoFocus>
          첫 질문 시작하기
        </Button>
      }
    >
      {head("idle", "잘 들렸어요! 이제 진짜 질문이에요")}
      <p className={s.okLine}>잘 들렸어요.</p>
      <p className={s.lead}>
        실제 질문도 이렇게 진행돼요. {line?.speech_url && soundEnabled() ? "쫑이가 질문을 다 읽으면" : "질문이 뜨는 순간"} 녹음이 시작되고, 다 말했으면 "다 말했어요"를 누르면 돼요.
        {staged ? " 질문은 제출물의 한 곳을 짚고, 이 카드가 그 옆으로 옮겨 가요." : ""}
      </p>
    </Panel>
  );
}

function PracticeRecorder({
  media,
  staged,
  turnKey,
  speech,
  onFinished,
  head,
}: {
  media: ExamMedia;
  staged: boolean;
  turnKey: string;
  speech: SpeechClip[];
  onFinished: (answer: CapturedAnswer) => void;
  /** 질문을 읽어 주는 중인지에 따라 쫑이의 말과 반응할 소리(읽는 소리·마이크)가 달라진다. */
  head: (speaking: boolean, speechLevel: () => number) => ReactNode;
}) {
  const cap = useTurnCapture({ media, timeLimitSec: PRACTICE_SEC, onFinished, turnKey, speech });
  // 질문을 읽어 주는 동안은 녹음 전이므로 타이머를 돌리지 않고, 녹음이 시작된 순간부터 센다.
  const noVoice = useNoVoiceHint(media.level, PRACTICE_SILENCE_MS, turnKey, !cap.speaking);
  return (
    <Panel
      staged={staged}
      dock={
        cap.speaking ? (
          <ReadingDock seconds={PRACTICE_SEC} onSkip={cap.skipSpeech} />
        ) : (
          <>
            <RecordPill secondsLeft={cap.secondsLeft} totalSeconds={PRACTICE_SEC} level={media.level} onStop={cap.stop} />
            <p className={s.dockHint}>{noVoice ? NO_VOICE_HINT : '지금 녹음 중이에요. "음…"으로 시작해도 괜찮아요'}</p>
          </>
        )
      }
    >
      {head(cap.speaking, cap.speechLevel)}
    </Panel>
  );
}

/** 질문 하나가 끝나면 들린 내용을 보여준다. 잘못 들렸을 때만 다시 녹음(질문당 1번). */
export function ReviewScreen({
  question,
  isLast,
  onRerecord,
  onNext,
  staged,
  serverTranscript,
}: {
  question: Question;
  isLast: boolean;
  onRerecord: () => void;
  onNext: () => void;
  staged: boolean;
  /** 서버가 녹음을 받아쓴 글인지(`ai.transcriber: "live"`). 브라우저가 들은 글과 다를 수 있어 알려 준다. */
  serverTranscript?: boolean;
}) {
  const canRerecord = question.rerecords_left > 0 && question.rerecordable_turn_id !== null;
  return (
    <Panel
      staged={staged}
      dock={
        <div className={s.actions}>
          <Button size="lg" block onClick={onNext} autoFocus>
            {isLast ? "답변 제출하기" : "다음 질문"}
          </Button>
          {canRerecord && (
            <>
              <Button variant="secondary" block onClick={onRerecord}>
                잘못 들렸어요, 다시 녹음하기 ({question.rerecords_left}번 남음)
              </Button>
              <p className={s.actionNote}>다시 녹음해도 두 녹음 모두 교수님께 전달돼요.</p>
            </>
          )}
        </div>
      }
    >
      <Guide mood="idle" say="잘 들렸는지 확인해 주세요" />
      <Where label={`질문 ${question.order}`} place={question.anchor.label} />
      <h1 className={s.cardTitle}>이렇게 들렸어요</h1>
      {serverTranscript && <p className={s.fine}>서버가 받아쓴 글이에요.</p>}
      <History question={question} />
    </Panel>
  );
}

/** 완료: 판정은 보여주지 않는다. 무엇이 넘어갔고 무엇이 넘어가지 않았는지만. */
export function DoneScreen({
  examMode,
  answered,
  material,
  recorded = false,
  closing = "idle",
  sessionId,
}: {
  examMode: ExamMode;
  answered: number;
  material: Material;
  /** 전체 녹화 과제에서 동의하고 응시했다: 영상이 전달됐다고 알린다. */
  recorded?: boolean;
  /** 전체 녹화의 끝 처리. 영상을 마저 보내는 동안(`sending`)에는 창을 열어 두라고 안내한다. */
  closing?: RecordingClosing;
  /** 있으면 결과가 나왔는지 묻고 "결과 보기" 안내를 붙인다(이슈 #27). */
  sessionId?: string;
}) {
  const pc = examMode === "pc_side_camera";
  const sending = recorded && closing === "sending";
  useEffect(() => play("complete"), []);
  return (
    <div className={s.center}>
      <Guide mood="idle" pose="nod" say="수고했어요! 모두 전달했어요" big />
      <div>
        <h1 className={s.h1}>교수님께 전달했어요</h1>
        {recorded ? (
          // 문구만 바뀐다: 두 줄 자리를 미리 잡아 아래가 밀리지 않게 한다.
          <p className={`${s.lead} ${s.doneLead}`} aria-live="polite">
            질문 {answered}개에 모두 답했어요. {sending ? "영상을 마저 보내고 있어요. 잠깐만 이 창을 열어 두세요." : "이 창은 닫아도 돼요."}
          </p>
        ) : (
          <p className={s.lead}>질문 {answered}개에 모두 답했어요. 이 창은 닫아도 돼요.</p>
        )}
      </div>
      {sessionId && <ResultNotice sessionId={sessionId} />}
      <ol className={s.nextSteps} aria-label="다음은 이렇게 돼요">
        <li>
          <b>교수님이 녹음을 듣고 직접 판단해요</b>
          <span>AI는 근거만 정리해 드리고, 판단은 교수님이 해요.</span>
        </li>
        <li>
          <b>결과는 교수님이 확인한 뒤 알려 줘요</b>
          <span>교수님이 결과를 공개하면 이 링크에서 볼 수 있어요. 지금 따로 할 일은 없어요.</span>
        </li>
        <li>
          <b>더 물어볼 것이 있으면 연락이 가요</b>
          <span>교수님이 3분 대면 확인을 요청할 수 있어요.</span>
        </li>
      </ol>
      <div className={s.sentGrid}>
        <section className={s.sent}>
          <h3>전달된 것</h3>
          <ul>
            <li>질문마다 녹음과 받아쓰기</li>
            <li>질문이 뜬 뒤 말을 시작한 시점과 말한 구간</li>
            <li>{material === "code" ? "코드 줄" : material === "pages" ? "제출물 위의 한 곳" : "글의 문단"}을 손으로 고른 결과</li>
            {pc && <li>몇 초마다 한 장씩 찍은 화면·정면·측면 사진</li>}
            {recorded && <li>응시 영상(카메라·목소리)</li>}
          </ul>
        </section>
        <section className={`${s.sent} ${s.sentNot}`}>
          <h3>전달되지 않은 것</h3>
          <ul>
            <li>연습 질문의 녹음</li>
            {pc && !recorded && <li>연속 영상(사진만 몇 초 간격으로 남아요)</li>}
            <li>AI의 판정. 판단은 교수님이 직접 해요</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
