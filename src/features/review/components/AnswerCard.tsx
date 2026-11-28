import { Fragment, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import type { RecordingItem, RecordingSource, ReportItem } from "@/domain/types";
import { basisOf, followUpMiss } from "@/domain/basis";
import { formatClock } from "@/domain/recordingTimeline";
import { useApi } from "@/services/ServicesContext";
import { CheckIcon, CloseIcon, PlayIcon, StopIcon } from "@/shared/ui/icons";
import { audioClockMs, audioTarget, clockPercent, type AnswerClock, type ClockTurn, type PlayMode } from "../model/answerClock";
import { TimeChip } from "./TimeChip";
import a from "./answer.module.css";

/** 재생기를 옮기라는 요청. 같은 자리를 다시 눌러도 가도록 누를 때마다 nonce가 바뀐다. `url`은 다시 녹음한 예전 녹음을 들을 때. */
export interface SeekRequest {
  ms: number;
  nonce: number;
  url?: string;
}

/** 시간 줄 위 주황 점: 확인 신호가 난 순간. */
export interface SignalDot {
  key: string;
  ms: number;
  label: string;
}

/** 크게 보기 단추. 큰 재생기를 닫으면 초점을 여기로 돌려준다. */
export const EXPAND_BUTTON_ID = "review-expand-button";

export const SOURCE_LABEL: Record<RecordingSource, string> = { camera: "정면 영상", screen: "공유 화면" };

/** 녹화 상태: 이 응시에 녹화가 없음 · 불러오는 중 · 불러오지 못함 · 볼 수 있음. */
export type RecordingState = "none" | "loading" | "error" | "ready";

/**
 * 학생의 답(한 카드): 맨 위 재생기(정면 영상 / 공유 화면 / 소리만) → 시간 줄(말한 구간·침묵·확인 신호 점) → 문답.
 * 녹화가 있으면 정면 영상이 기본이고, 없으면 답별 녹음을 소리만으로 이어 듣는다. 스스로 재생하지 않는다.
 */
export function AnswerCard({
  item,
  clock,
  mode,
  sources,
  recording,
  onMode,
  seek,
  onSeek,
  dots,
  suspended,
  onExpand,
  playerRef,
}: {
  item: ReportItem;
  clock: AnswerClock;
  /** 고른 재생 방식. 이 질문이 영상에 없으면 clock.mode가 "audio"로 내려온다. */
  mode: PlayMode;
  sources: RecordingItem[];
  recording: RecordingState;
  onMode: (mode: PlayMode) => void;
  seek: SeekRequest | null;
  onSeek: (ms: number, url?: string) => void;
  dots: SignalDot[];
  /** 크게 보기가 열려 있으면 이 재생기는 멈춘다. */
  suspended: boolean;
  /** 크게 보기(녹화가 있을 때만). */
  onExpand?: () => void;
  playerRef?: React.Ref<HTMLDivElement>;
}) {
  const api = useApi();
  const source = clock.mode === "audio" ? null : (sources.find((s) => s.source === clock.mode) ?? null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  /** 소리만: 지금 걸린 녹음. turnId가 null이면 시계 밖의 예전 녹음. */
  const loaded = useRef<{ url: string; turnId: string | null } | null>(null);

  const src = source ? api.assetUrl(source.url) : null;
  // 영상이 바뀌면(질문·방식) 이 질문이 시작한 자리에서 기다린다
  useEffect(() => {
    const v = videoRef.current;
    if (v) v.currentTime = clock.originMs / 1000;
    setNowMs(null);
    setPlaying(false);
  }, [src, clock.originMs]);

  const playAudioAt = (ms: number, url?: string) => {
    const el = audioRef.current;
    if (!el) return;
    if (url) {
      el.src = api.assetUrl(url);
      el.currentTime = 0;
      loaded.current = { url, turnId: null };
    } else {
      const t = audioTarget(clock, ms);
      if (!t) return;
      if (loaded.current?.url !== t.url) el.src = api.assetUrl(t.url);
      el.currentTime = t.sec;
      loaded.current = { url: t.url, turnId: t.turnId };
      setNowMs(ms);
    }
    void Promise.resolve(el.play()).catch(() => setPlaying(false));
  };

  const go = (ms: number, url?: string) => {
    if (clock.mode === "audio") {
      playAudioAt(ms, url);
      return;
    }
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = ms / 1000;
    setNowMs(ms);
    void Promise.resolve(v.play()).catch(() => undefined);
  };

  const handled = useRef<number | null>(null);
  useEffect(() => {
    if (!seek || handled.current === seek.nonce) return;
    handled.current = seek.nonce;
    go(seek.ms, seek.url);
  }, [seek]);

  useEffect(() => {
    if (!suspended) return;
    videoRef.current?.pause();
    audioRef.current?.pause();
  }, [suspended]);

  const toggleAudio = () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      return;
    }
    if (loaded.current) void Promise.resolve(el.play()).catch(() => setPlaying(false));
    else playAudioAt(clock.turns.find((t) => t.attempt?.audio_url)?.answerMs ?? clock.originMs);
  };

  const onAudioEnded = () => {
    setPlaying(false);
    const cur = loaded.current;
    if (!cur?.turnId) return;
    // 다음 턴의 녹음으로 이어 간다
    const at = clock.turns.findIndex((t) => t.turn.id === cur.turnId);
    const next = clock.turns.slice(at + 1).find((t) => t.attempt?.audio_url);
    if (next) playAudioAt(next.answerMs);
  };

  const onTrack = (e: MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    onSeek(clock.originMs + ratio * (clock.endMs - clock.originMs));
  };

  const hasAudio = clock.turns.some((t) => t.attempt?.audio_url);
  const videoMissing = mode !== "audio" && clock.mode === "audio";
  const pct = (ms: number) => `${clockPercent(clock, ms)}%`;
  const width = (from: number, to: number) => `${Math.max(0, clockPercent(clock, to) - clockPercent(clock, from))}%`;
  const head = nowMs !== null && nowMs >= clock.originMs && nowMs <= clock.endMs ? nowMs : null;

  return (
    <section className={a.card} aria-label="학생의 답">
      <div className={a.cardHead}>
        <h3>학생의 답</h3>
        {recording === "ready" && (
          <div className={a.seg} role="group" aria-label="보는 방식">
            {sources.map((s) => (
              <button key={s.source} type="button" aria-pressed={mode === s.source} onClick={() => onMode(s.source)}>
                {SOURCE_LABEL[s.source]}
              </button>
            ))}
            <button type="button" aria-pressed={mode === "audio"} onClick={() => onMode("audio")}>
              소리만
            </button>
          </div>
        )}
        {onExpand && (
          <button id={EXPAND_BUTTON_ID} type="button" className={a.expand} onClick={onExpand}>
            크게 보기
          </button>
        )}
      </div>

      <div ref={playerRef} className={a.player} data-mode={clock.mode}>
        {clock.mode !== "audio" ? (
          <video
            ref={videoRef}
            className={a.video}
            src={src ?? undefined}
            controls
            preload="metadata"
            playsInline
            controlsList="nodownload"
            aria-label={`${SOURCE_LABEL[clock.mode]} 영상`}
            onLoadedMetadata={(e) => {
              if (e.currentTarget.currentTime === 0 && clock.originMs > 0) e.currentTarget.currentTime = clock.originMs / 1000;
            }}
            onTimeUpdate={(e) => setNowMs(e.currentTarget.currentTime * 1000)}
            onSeeked={(e) => setNowMs(e.currentTarget.currentTime * 1000)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
          />
        ) : (
          <div className={a.audio}>
            <button type="button" className={a.playBtn} disabled={!hasAudio} onClick={toggleAudio} aria-label={playing ? "녹음 멈추기" : "녹음 듣기"}>
              {playing ? <StopIcon /> : <PlayIcon />}
            </button>
            <span className={a.clock}>
              {formatClock(Math.max(0, (head ?? clock.originMs) - clock.originMs))} / {formatClock(clock.endMs - clock.originMs)}
            </span>
            <audio
              ref={audioRef}
              preload="none"
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={onAudioEnded}
              onTimeUpdate={(e) => {
                const cur = loaded.current;
                setNowMs(cur?.turnId ? audioClockMs(clock, cur.turnId, e.currentTarget.currentTime) : null);
              }}
            />
          </div>
        )}

        <div>
          <div className={a.track} role="group" aria-label="답한 흐름" onClick={onTrack}>
            {clock.turns.map((t, i) => {
              const askFrom = i === 0 ? t.startMs : Math.min(t.startMs, clock.turns[i - 1]!.endMs);
              return (
                <Fragment key={t.turn.id}>
                  <i data-k="ask" style={{ left: pct(askFrom), width: width(askFrom, Math.max(t.answerMs, askFrom + 300)) }} title={t.turn.kind === "main" ? "질문이 뜸" : "꼬리질문"} />
                  {t.speech.map(([s, e], k) => (
                    <i key={k} data-k="speech" style={{ left: pct(s), width: width(s, e) }} title={`${t.name} 말한 구간`} />
                  ))}
                  {t.interjections.map((x) => (
                    <i key={x.id} data-k="cut" style={{ left: pct(x.atMs) }} title="면접관이 끼어든 순간" />
                  ))}
                </Fragment>
              );
            })}
            {head !== null && <b className={a.head} style={{ left: pct(head) }} aria-hidden />}
            {dots.map((d) => (
              <button key={d.key} type="button" className={a.dot} style={{ left: pct(d.ms) }} onClick={() => onSeek(d.ms)} aria-label={`${formatClock(d.ms)} ${d.label}`} title={`${formatClock(d.ms)} ${d.label}`} />
            ))}
          </div>
          <p className={a.ticks}>
            {clock.turns.map((t) => (
              <span key={t.turn.id}>
                <i style={{ background: "var(--blue)" }} />
                {t.name} {t.attempt ? formatClock(t.attempt.duration_sec * 1000) : "답 없음"}
              </span>
            ))}
            <span>
              <i style={{ background: "var(--gray-200)" }} />
              질문 읽어 줌·꼬리질문
            </span>
          </p>
          {dots.length > 0 && <p className={a.note}>주황 점은 확인 신호가 난 순간이에요. 누르면 그 장면으로 가요.</p>}
          {recording === "none" && <p className={a.note}>이 과제는 영상을 남기지 않았어요.</p>}
          {recording === "loading" && <p className={a.note}>영상을 불러오는 중이에요. 그동안 녹음으로 들을 수 있어요.</p>}
          {recording === "error" && <p className={a.note}>영상을 불러오지 못했어요. 녹음으로 들을 수 있어요.</p>}
          {videoMissing && recording === "ready" && <p className={a.note}>이 질문은 영상에 없어요. 녹음으로 들려요.</p>}
          {clock.mode === "audio" && !hasAudio && <p className={a.note}>들을 수 있는 녹음이 없어요.</p>}
        </div>
      </div>

      <Talk item={item} clock={clock} onSeek={onSeek} />
    </section>
  );
}

/** 문답: 본 질문 → 답 → 끼어들기 → 꼬리질문(왜 물었는지) → 답 → 손으로 답하기. 답마다 ▶ 시각. */
function Talk({ item, clock, onSeek }: { item: ReportItem; clock: AnswerClock; onSeek: (ms: number, url?: string) => void }) {
  const basis = basisOf(item);
  const good = [...item.evidence_quotes, ...basis.said.flatMap((s) => (s.quote ? [s.quote] : []))];
  const miss = followUpMiss(item);
  const follows = item.turns.filter((t) => t.kind === "follow_up");
  const marked = item.turns.some((t) => t.attempts.some((x) => findMarks(x.transcript, good, []).length > 0));
  return (
    <div>
      {item.turns.map((t) => {
        const ct = clock.turns.find((x) => x.turn.id === t.id);
        const counted = ct?.attempt ?? null;
        const bad = miss && miss.turnId === t.id ? [miss.quote] : [];
        return (
          <Fragment key={t.id}>
            <div className={a.talk} data-who="ask">
              <p className={a.talkLabel}>
                {t.kind === "main" ? "본 질문" : `꼬리질문${follows.length > 1 ? ` ${follows.indexOf(t) + 1}` : ""}`}
                {t.reason && <span>{t.reason}</span>}
                {t.kind === "main" && marked && (
                  <span className={a.hint}>
                    <span className={a.mark}>색칠한 말</span> = AI가 근거로 본 구절
                  </span>
                )}
              </p>
              <p>{t.prompt || item.question}</p>
            </div>
            {t.attempts.map((at) => {
              const isCounted = at === counted;
              return (
                <Fragment key={at.number}>
                  <div className={a.talk} data-who="student" data-counted={at.is_counted ? undefined : "false"}>
                    <p className={a.talkLabel}>
                      답{at.number > 1 ? ` · ${at.number}번째 녹음` : ""}
                      {isCounted && ct ? (
                        <TimeChip ms={ct.speechMs} onSeek={onSeek} what={`${ct.name}`} />
                      ) : (
                        at.audio_url &&
                        clock.mode === "audio" && (
                          <button type="button" className={a.chip} onClick={() => onSeek(ct?.startMs ?? clock.originMs, at.audio_url!)}>
                            이 녹음 듣기
                          </button>
                        )
                      )}
                      {at.label && <em>{at.label}</em>}
                    </p>
                    <p>{at.transcript ? highlight(at.transcript, good, isCounted ? bad : []) : "(들린 말이 없어요)"}</p>
                  </div>
                  {isCounted && ct && <Cuts item={item} ct={ct} onSeek={onSeek} />}
                </Fragment>
              );
            })}
            {t.attempts.length === 0 && (
              <div className={a.talk} data-who="student">
                <p className={a.talkLabel}>답</p>
                <p>답하지 않았어요</p>
              </div>
            )}
          </Fragment>
        );
      })}
      <TapResult item={item} />
    </div>
  );
}

/** 답하는 도중 면접관이 끼어든 말. */
function Cuts({ item, ct, onSeek }: { item: ReportItem; ct: ClockTurn; onSeek: (ms: number) => void }) {
  return (
    <>
      {ct.interjections.map((x) => {
        const said = item.interjections.find((i) => i.id === x.id);
        if (!said) return null;
        return (
          <div key={x.id} className={a.talk} data-who="cut">
            <p className={a.talkLabel}>
              끼어들기
              <TimeChip ms={x.atMs} onSeek={onSeek} what="끼어들기" />
            </p>
            <p>{said.prompt}</p>
          </div>
        );
      })}
    </>
  );
}

/** 손으로 답하기: 학생에게 시킨 말과, 고른 곳·걸린 시간·맞았는지. */
function TapResult({ item }: { item: ReportItem }) {
  const t = item.tap;
  if (!t.done) return <p className={a.tap}>손으로 답하기를 하지 않았어요</p>;
  const chosen = t.selected?.length ? (t.choices.find((c) => c.id === t.selected![0])?.label ?? t.selected[0]) : null;
  const correct = t.choices
    .filter((c) => t.correct.includes(c.id))
    .map((c) => c.label)
    .join(", ");
  return (
    <div className={a.tap}>
      <p>
        <b>손으로 답하기</b>
        {t.prompt}
      </p>
      <p className={a.tapGot}>
        <span>
          <b>{t.timed_out || !chosen ? `${t.time_limit_sec}초 안에 고르지 못함` : `${chosen} 고름`}</b>
          {t.elapsed_ms !== null && !t.timed_out ? ` · ${(t.elapsed_ms / 1000).toFixed(1)}초` : ""}
        </span>
        {t.is_correct ? (
          <span className={a.ok}>
            <CheckIcon /> 맞음
          </span>
        ) : (
          <span className={a.bad}>
            <CloseIcon /> 정답 {correct}
          </span>
        )}
      </p>
    </div>
  );
}

type Mark = [number, number, "good" | "bad"];

/** 학생 말 안에서 근거 구절(good)·꼬리질문에 답하지 못한 문장(bad)이 놓인 자리(겹치지 않게, 앞에서부터). */
export function findMarks(text: string, good: readonly string[], bad: readonly string[]): Mark[] {
  const found: Mark[] = [];
  const scan = (quotes: readonly string[], tone: "good" | "bad") => {
    for (const raw of quotes) {
      const q = raw.replace(/^["“”']|["“”']$/g, "").trim();
      if (q.length < 2) continue;
      const at = text.indexOf(q);
      if (at >= 0) found.push([at, at + q.length, tone]);
    }
  };
  scan(bad, "bad");
  scan(good, "good");
  found.sort((x, y) => x[0] - y[0] || (x[2] === "bad" ? -1 : 1));
  const out: Mark[] = [];
  let pos = 0;
  for (const m of found) {
    if (m[0] < pos) continue;
    out.push(m);
    pos = m[1];
  }
  return out;
}

function highlight(text: string, good: readonly string[], bad: readonly string[]): ReactNode[] {
  const out: ReactNode[] = [];
  let pos = 0;
  findMarks(text, good, bad).forEach(([s, e, tone], i) => {
    if (s > pos) out.push(text.slice(pos, s));
    out.push(
      <mark key={i} className={a.mark} data-tone={tone}>
        {text.slice(s, e)}
      </mark>,
    );
    pos = e;
  });
  if (pos < text.length) out.push(text.slice(pos));
  return out;
}
