import { useCallback, useEffect, useRef, useState } from "react";
import type { AnswerTelemetry, Interjection } from "@/domain/types";
import type { Recording } from "@/services/media/ports";
import { useQuestionSpeaker, useServices } from "@/services/ServicesContext";
import type { SpeechPlayback } from "@/services/speech/questionSpeech";
import { useLatest } from "@/shared/lib/hooks";
import { play, soundEnabled } from "@/shared/lib/sound";
import { useSoundToggle } from "@/shared/lib/useSound";
import { SPEECH_START_TIMEOUT_MS, afterClip, canReplay, speechEndGuardMs, speechNotice, type SpeechClip } from "../model/speech";
import type { ExamMedia } from "./useExamMedia";

export interface CapturedAnswer {
  recording: Recording;
  telemetry: AnswerTelemetry;
  /** 브라우저가 들은 말(서버에 음성 인식이 없을 때 이것을 쓴다). */
  deviceTranscript: string;
}

/** 멈춘 뒤 마지막 말이 글자로 확정되기를 잠깐 기다린다. */
const TRANSCRIPT_SETTLE_MS = 450;

/** 끼어들기는 답을 시작하고 이만큼 지난 뒤에만 띄운다(첫마디부터 끊지 않는다). */
const INTERJECT_AFTER_MS = 5000;
/** 서버는 제한 시간 + 3초까지 받는다. 탭이 느려져 늦게 멈춰도 그 안으로 맞춘다. */
const DURATION_SLACK_SEC = 2;
/** "다시 듣기" 소리가 끝난 뒤에도 이만큼은 그 소리로 본다(스피커 출력 지연과 방의 울림). */
const REPLAY_TAIL_MS = 300;
/** 다시 듣기 구간을 잘라 내고 남은 조각이 이보다 짧으면 잡음으로 버린다(말한 구간 측정의 최소 길이와 같다). */
const MIN_CUT_PIECE_MS = 180;

/**
 * 말한 구간에서 "다시 듣기" 소리가 난 구간(`windows`, 같은 원점의 ms)을 뺀다. 그 동안 마이크에 잡힌 것은
 * 스피커에서 나온 질문 소리일 수 있어 학생의 말로 세지 않는다. 걸친 구간은 앞뒤 조각으로 나뉘고,
 * 잘려서 생긴 아주 짧은 조각은 버린다. 손대지 않은 구간은 그대로 둔다(결과는 시간순·겹침 없음 그대로).
 */
export function withoutReplay(segments: Array<[number, number]>, windows: Array<[number, number]>): Array<[number, number]> {
  if (windows.length === 0) return segments;
  const out: Array<[number, number]> = [];
  for (const seg of segments) {
    let pieces: Array<[number, number]> = [seg];
    let cut = false;
    for (const [from, to] of windows) {
      const until = to + REPLAY_TAIL_MS;
      const next: Array<[number, number]> = [];
      for (const [a, b] of pieces) {
        if (b <= from || a >= until) {
          next.push([a, b]);
          continue;
        }
        cut = true;
        if (a < from) next.push([a, from]);
        if (b > until) next.push([until, b]);
      }
      pieces = next;
    }
    out.push(...(cut ? pieces.filter(([a, b]) => b - a >= MIN_CUT_PIECE_MS) : pieces));
  }
  return out;
}

/**
 * 한 턴을 녹음한다. 읽어 줄 소리(`speech`)가 있으면 먼저 읽고, **읽기가 끝난 순간**을 기준점으로 녹음과 타이머를 시작한다.
 * 읽는 동안에는 녹음·타이머·말한 구간 측정·끼어들기 감지가 돌지 않는다(마이크가 질문 소리를 답으로 녹음하지 않고,
 * 읽는 시간이 답하는 시간에서 빠지지 않는다). 읽을 것이 없거나 소리가 꺼져 있으면 질문이 뜬 순간 곧바로 녹음한다.
 * 화면 이탈만은 질문 글이 보이는 턴 진입부터 기록한다(읽는 동안의 이탈도 남는다).
 * "다시 듣기" 소리가 나는 동안에는 받아쓰기·끼어들기 판단을 멈추고, 그 구간은 말한 구간에서 뺀다(녹음은 계속 간다).
 * 학생이 멈추거나 시간이 다 되면 onFinished 로 녹음과 관찰값(epoch ms)을 넘긴다.
 * 끝나기 전에 화면이 사라지면(개발 모드의 재실행 포함) 녹음은 버린다.
 */
export function useTurnCapture({
  media,
  timeLimitSec,
  interjections = [],
  onFinished,
  turnKey,
  speech = NO_SPEECH,
}: {
  media: ExamMedia;
  timeLimitSec: number;
  interjections?: Interjection[];
  onFinished: (answer: CapturedAnswer) => void;
  /** 바뀌면 새 턴으로 다시 시작한다 */
  turnKey: string;
  /** 녹음 전에 읽어 줄 소리(순서대로). 비어 있으면 읽지 않는다. `speechQueue`가 고른다. */
  speech?: SpeechClip[];
}) {
  const { createTranscriber } = useServices();
  const questionSpeaker = useQuestionSpeaker();
  const [soundOn] = useSoundToggle();
  /** 질문을 읽어 주는 중(아직 녹음 전). 첫 그림부터 맞게 보이도록 처음 값을 바로 정한다. */
  const [speaking, setSpeaking] = useState(() => speech.length > 0 && soundEnabled());
  const [notice, setNotice] = useState<string | null>(null);
  const [replayUsed, setReplayUsed] = useState(false);
  const [done, setDone] = useState(false);
  const speechRef = useLatest(speech);
  const playback = useRef<SpeechPlayback | null>(null);
  /** 녹음이 시작됐는지. 읽는 중에는 멈출 녹음이 없다. */
  const started = useRef(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [interjection, setInterjection] = useState<Interjection | null>(null);
  const [leftApp, setLeftApp] = useState(false);
  const [heard, setHeard] = useState("");
  const heardRef = useRef("");
  const transcriber = useRef<ReturnType<typeof createTranscriber> | null>(null);
  const origin = useRef(0);
  /** 녹음을 시작한 순간(읽어 줬으면 읽기가 끝난 순간, 아니면 질문이 뜬 순간)의 epoch ms. 서버와 다른 채널(사진)이 같은 시계로 맞춘다. */
  const wallOrigin = useRef(0);
  const recordStartedAt = useRef(0);
  const finishing = useRef(false);
  /** 화면 이탈 기록. 읽는 동안에는 기준점(`origin`)이 아직 없어 `performance.now()` 그대로 두고, 끝낼 때 기준점에 맞춘다. */
  const visibility = useRef<Array<{ type: "hidden" | "visible"; at: number }>>([]);
  /** 턴 번호. 지난 턴의 늦은 소리 신호(다시 듣기)가 새 턴을 건드리지 않게 한다. */
  const turnGen = useRef(0);
  /** 다시 듣기를 눌렀고 아직 끝나지 않았다(두 번 눌러도 한 번만 튼다). */
  const replayPending = useRef(false);
  /** 다시 듣기 소리가 나기 시작한 시각(기준점부터의 ms). 소리가 나는 중이 아니면 null. */
  const replaySince = useRef<number | null>(null);
  /** 다시 듣기 소리가 난 구간들(기준점부터의 ms). 끝낼 때 말한 구간에서 뺀다. */
  const replayWindows = useRef<Array<[number, number]>>([]);
  /** 브라우저 받아쓰기를 잠시 멈추고 잇는 손잡이(녹음이 시작된 뒤에만 있다). */
  const hearing = useRef<{ pause(): void; resume(): void } | null>(null);
  const interjectionShown = useRef<{ id: string; at_ms: number } | null>(null);
  const onFinishedRef = useLatest(onFinished);
  const interjectionsRef = useLatest(interjections);

  /** 다시 듣기 소리가 나던 구간을 닫는다(소리가 끝났거나 멈췄다). 여러 번 불러도 한 번만 닫는다. */
  const closeReplayWindow = useCallback(() => {
    const from = replaySince.current;
    if (from === null) return;
    replaySince.current = null;
    replayWindows.current.push([from, performance.now() - origin.current]);
  }, []);

  const finish = useCallback(async () => {
    const { recorder, tracker } = media;
    if (finishing.current || !started.current || !recorder || !tracker) return;
    finishing.current = true;
    setDone(true);
    playback.current?.stop(); // 다시 듣던 소리가 있으면 멈춘다
    closeReplayWindow();
    play("stop");
    const recording = await recorder.stop();
    const segments = withoutReplay(tracker.end(), replayWindows.current);
    await new Promise((r) => window.setTimeout(r, TRANSCRIPT_SETTLE_MS));
    transcriber.current?.stop();
    const abs = (rel: number) => Math.round(wallOrigin.current + rel);
    const shown = interjectionShown.current;
    onFinishedRef.current({
      recording: { ...recording, durationSec: Math.min(recording.durationSec, timeLimitSec + DURATION_SLACK_SEC) },
      telemetry: {
        shown_at_ms: abs(0),
        record_started_ms: abs(Math.max(0, recordStartedAt.current - origin.current)),
        speech_onset_ms: segments[0] ? abs(segments[0][0]) : null,
        speech_segments: segments.map(([a, b]) => [abs(a), abs(b)]),
        // 읽는 동안(녹음 전)의 이탈은 기준점보다 앞이라 0(= shown_at_ms)에 맞춘다. 서버 리포트는 모든 시각을
        // shown_at_ms부터의 오프셋으로 돌려주고 흐름 막대가 그 값을 0~끝 사이에 그리므로, 음수가 되면 막대 밖으로 나간다.
        // 0에 두면 "녹음이 시작될 때 이미 벗어난 적이 있다/벗어나 있었다"로 읽힌다(횟수와 hidden→visible 순서는 그대로).
        visibility_events: visibility.current.map((v) => ({ type: v.type, at_ms: abs(Math.max(0, v.at - origin.current)) })),
        interjections_shown: shown ? [{ id: shown.id, at_ms: abs(shown.at_ms) }] : [],
      },
      deviceTranscript: heardRef.current.trim(),
    });
  }, [media, onFinishedRef, timeLimitSec, closeReplayWindow]);

  // 턴 시작: (읽을 것이 있으면 읽고) 읽기가 끝난 순간 = 녹음 시작
  useEffect(() => {
    const { recorder, tracker } = media;
    if (!recorder || !tracker) return;
    finishing.current = false;
    started.current = false;
    visibility.current = [];
    replayPending.current = false;
    replaySince.current = null;
    replayWindows.current = [];
    hearing.current = null;
    interjectionShown.current = null;
    setInterjection(null);
    setElapsedMs(0);
    setLeftApp(false);
    setHeard("");
    setNotice(null);
    setReplayUsed(false);
    setDone(false);
    heardRef.current = "";
    let disposed = false;
    let stopRecording: (() => void) | null = null;

    // 화면 이탈은 질문 글이 보이는 순간(턴 진입)부터 기록한다. 읽어 주는 동안에도 질문은 화면에 떠 있다.
    const onVis = () => {
      const type = document.visibilityState === "hidden" ? "hidden" : "visible";
      visibility.current.push({ type, at: performance.now() });
      if (type === "hidden") setLeftApp(true);
    };
    document.addEventListener("visibilitychange", onVis);

    /** 녹음·타이머·측정을 시작한다. 이 순간이 서버로 가는 모든 시각의 기준점이다(`shown_at_ms`). */
    const begin = (afterSpeech: boolean) => {
      if (disposed || started.current) return;
      started.current = true;
      setSpeaking(false);
      origin.current = performance.now();
      wallOrigin.current = Date.now();
      // 읽어 준 뒤에는 녹음 시작음만, 글로만 뜬 질문은 지금처럼 "띠링" 뒤 녹음 시작음.
      let recCue: number | null = null;
      if (afterSpeech) play("rec");
      else {
        play("question");
        recCue = window.setTimeout(() => play("rec"), 380);
      }
      tracker.begin(origin.current);
      recorder.start();
      recordStartedAt.current = performance.now();

      // 화면 표시용 시계(느려져도 됨)와, 제한 시간에 반드시 끝내는 보조 타이머
      const tick = window.setInterval(() => setElapsedMs(performance.now() - origin.current), 200);
      const deadline = window.setTimeout(() => void finish(), timeLimitSec * 1000);

      // 브라우저 받아쓰기 하나로 두 가지를 한다: 들은 말을 화면에 보여 주고(서버로도 보낸다),
      // 미리 만들어 둔 끼어들기 질문의 용어가 들리면 한 번만 띄운다.
      // (크롬은 음성 인식을 한 번에 하나만 돌리므로 따로 켜지 않는다.)
      const live = createTranscriber();
      transcriber.current = live;
      const list = interjectionsRef.current;
      /** 받아쓰기를 멈췄다 이을 때, 멈추기 전까지 들은 말. 다시 켠 받아쓰기는 빈 글에서 시작하므로 앞에 붙인다. */
      let before = "";
      const onText = (fresh: string) => {
        // 다시 듣기 소리가 나는 동안 들린 글은 질문 문장일 수 있다: 쌓지도, 끼어들기를 판단하지도 않는다.
        if (replaySince.current !== null) return;
        const text = `${before} ${fresh}`.trim();
        heardRef.current = text;
        setHeard(text);
        if (interjectionShown.current || list.length === 0) return;
        const at = performance.now() - origin.current;
        if (at < INTERJECT_AFTER_MS) return;
        const compact = text.replace(/\s+/g, "");
        const hit = list.find((i) => i.trigger_terms.some((term) => compact.includes(term.replace(/\s+/g, ""))));
        if (!hit) return;
        interjectionShown.current = { id: hit.id, at_ms: Math.round(at) };
        setInterjection(hit);
        play("pop");
      };
      live.start(onText);
      // 받아쓰기는 start()부터의 말 전체를 주므로, 소리가 나는 동안 인식을 아예 꺼야 질문 문장이 뒤에 섞여 들어오지 않는다.
      hearing.current = {
        pause: () => {
          before = heardRef.current;
          live.stop();
        },
        resume: () => {
          if (!disposed && !finishing.current) live.start(onText);
        },
      };

      stopRecording = () => {
        window.clearInterval(tick);
        window.clearTimeout(deadline);
        if (recCue !== null) window.clearTimeout(recCue);
        if (!finishing.current) {
          live.stop();
          // 끝내지 않고 사라졌다: 녹음과 측정을 버린다(다음 시작에 섞이지 않게)
          recorder.abort();
          tracker.end();
        }
      };
    };

    // 소리를 끄면 읽던 것(다시 듣기 포함)을 멈춘다. 읽는 중이었으면 곧바로 녹음으로 넘어간다.
    const onSound = () => {
      if (!soundEnabled()) playback.current?.stop();
    };
    window.addEventListener("seolmyeong-sound", onSound);

    const clips = soundEnabled() ? speechRef.current : [];
    if (clips.length === 0) {
      setSpeaking(false);
      begin(false);
    } else {
      setSpeaking(true);
      void (async () => {
        for (const [i, clip] of clips.entries()) {
          const next = clips[i + 1];
          if (next) questionSpeaker.preload(next.url); // 앞 문장을 읽는 동안 다음 소리를 받아 둔다
          const pb = questionSpeaker.play(clip.url, {
            startTimeoutMs: SPEECH_START_TIMEOUT_MS,
            endGuardMs: (elementSec) => speechEndGuardMs(elementSec, clip.durationMs),
          });
          playback.current = pb;
          const outcome = await pb.done;
          if (playback.current === pb) playback.current = null;
          if (disposed) return;
          const say = speechNotice(outcome);
          if (say) setNotice(say);
          if (afterClip(outcome, next === undefined) === "record") break;
        }
        begin(true);
      })();
    }

    return () => {
      disposed = true;
      turnGen.current += 1;
      hearing.current = null;
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("seolmyeong-sound", onSound);
      playback.current?.stop();
      playback.current = null;
      stopRecording?.();
      finishing.current = true; // 사라진 턴은 다시 끝내지 않는다
    };
    // turnKey 가 바뀔 때만 새 턴을 시작한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnKey, media.recorder, media.tracker]);

  /** 읽는 것을 건너뛰고 바로 답한다. */
  const skipSpeech = useCallback(() => {
    if (!started.current) playback.current?.stop();
  }, []);

  const replayable = canReplay({ clips: speech, soundOn, recording: !speaking && !done, used: replayUsed });
  /**
   * 질문만 한 번 더 읽는다(앞의 "이어서 물을게요."는 빼고). 녹음과 타이머는 계속 간다.
   * 기회는 소리가 실제로 나기 시작했을 때만 쓴다. 못 틀었으면(`failed`·`no_start`·`blocked`) 버튼이 그대로 남는다.
   * 소리가 나는 동안에는 받아쓰기와 끼어들기 판단을 멈추고, 그 구간을 적어 두었다가 말한 구간에서 뺀다
   * (스피커에서 나온 질문 문장이 학생의 말로 세어지지 않게). 녹음 파일에는 손대지 않는다.
   */
  const replay = () => {
    const clip = speech[speech.length - 1];
    if (!replayable || !clip || !started.current || finishing.current || replayPending.current) return;
    const turn = turnGen.current;
    let sounded = false;
    replayPending.current = true;
    const pb = questionSpeaker.play(clip.url, {
      startTimeoutMs: SPEECH_START_TIMEOUT_MS,
      endGuardMs: (elementSec) => speechEndGuardMs(elementSec, clip.durationMs),
      onStart: () => {
        if (sounded || turn !== turnGen.current || finishing.current) return;
        sounded = true;
        replaySince.current = performance.now() - origin.current;
        hearing.current?.pause();
        setReplayUsed(true);
      },
    });
    playback.current = pb;
    void pb.done.then(() => {
      if (playback.current === pb) playback.current = null;
      if (turn !== turnGen.current) return;
      replayPending.current = false;
      if (!sounded) return;
      closeReplayWindow();
      hearing.current?.resume();
    });
  };

  const speechLevel = useCallback(() => playback.current?.level() ?? 0, []);

  // 남은 10초, 5초에 한 번씩 부드럽게 알린다
  const left = Math.ceil(Math.max(0, timeLimitSec - elapsedMs / 1000));
  useEffect(() => {
    if (left === 10 || left === 5) play("warn");
  }, [left]);

  return {
    secondsLeft: Math.max(0, timeLimitSec - elapsedMs / 1000),
    stop: () => void finish(),
    interjection,
    leftApp,
    /** 지금까지 들은 말(브라우저 받아쓰기). 지원하지 않는 브라우저면 빈 문자열. */
    heard,
    hearing: transcriber.current?.supported ?? false,
    /** 질문을 읽어 주는 중이다. 아직 녹음도 타이머도 시작하지 않았다. */
    speaking,
    skipSpeech,
    /** 읽는 소리의 크기(0~1). 쫑이의 입이 움직이는 데 쓴다. */
    speechLevel,
    /** 읽지 못한 까닭 가운데 학생에게 알릴 말(자동 재생이 막혔을 때). 없으면 null. */
    speechNotice: notice,
    /** "다시 듣기"를 보여 줄지(한 턴에 한 번, 녹음이 시작된 뒤). */
    canReplay: replayable,
    replayUsed,
    replay,
  };
}

const NO_SPEECH: SpeechClip[] = [];
