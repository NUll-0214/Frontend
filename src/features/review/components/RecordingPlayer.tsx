import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RecordingMarkerKind, RecordingSource } from "@/domain/types";
import {
  activeRowIndex,
  adjacentOffsetMs,
  formatClock,
  hasRecordings,
  questionOffsetMs,
  switchSourceMs,
  tickPercent,
  timelineRows,
} from "@/domain/recordingTimeline";
import { useApi } from "@/services/ServicesContext";
import { Button, Kbd } from "@/shared/ui";
import { cx } from "@/shared/lib/cx";
import p from "./recordingPlayer.module.css";

const SOURCE_LABEL: Record<RecordingSource, string> = { camera: "카메라", screen: "화면" };
const RATES = [1, 1.5, 2] as const;
const SEEK_STEP_MS = 5000;
/** 눈금에 찍는 지점. 모양은 CSS의 data-kind가 정한다(파란 점·연한 파란 고리·회색 점·주황 세모). */
const TICK_KINDS: ReadonlySet<RecordingMarkerKind> = new Set(["question", "follow_up", "tap", "signal"]);

export interface RecordingJump {
  questionId: string;
  /** 같은 질문을 다시 눌러도 다시 가도록 누를 때마다 바뀌는 값. */
  nonce: number;
}

/** 보관 기간이 끝나는 날을 "12월 26일"로. */
export function formatRetentionDate(iso: string): string {
  return new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric" }).format(new Date(iso));
}

/**
 * 응시 영상 재생기(교수 리포트 전용). 영상 하나를 질문·꼬리질문·신호 지점으로 건너뛰며 본다.
 * 자동으로 재생하지 않고, 내려받기도 없다. 지점의 글은 서버가 준 `label`·`detail`만 보여 준다.
 */
export function RecordingPlayer({
  sessionId,
  placement,
  jump,
  onClose,
  onGone,
}: {
  sessionId: string;
  /** over: 넓은 화면에서 종이 자리에 놓인다. inline: 리포트 글 사이에 놓인다. */
  placement: "over" | "inline";
  /** "이 질문 부분 보기"로 들어온 요청. */
  jump: RecordingJump | null;
  onClose: () => void;
  /** 볼 영상이 없어졌다(지웠거나 서버에 영상이 없음). 버튼과 패널을 거둔다. */
  onGone: () => void;
}) {
  const api = useApi();
  const qc = useQueryClient();
  const queryKey = ["recordings", sessionId];
  const recordings = useQuery({
    queryKey,
    queryFn: () => api.getRecordings(sessionId),
    // 영상이 아직 올라오는 중(recording)이거나 정리하는 중(processing)이면 5초마다 다시 본다.
    // 학생이 창을 닫아 마무리 요청이 오지 않으면 서버가 10분쯤 뒤 스스로 마무리하므로, 그때 저절로 영상으로 바뀐다.
    refetchInterval: (q) => (q.state.data?.items.some((i) => i.status === "processing" || i.status === "recording") ? 5000 : false),
  });
  const data = recordings.data;
  const items = data?.items ?? [];
  const markers = data?.markers ?? [];
  const available = data ? hasRecordings(data.mode, data.items) : true;

  const [picked, setPicked] = useState<RecordingSource | null>(null);
  const current = items.find((i) => i.source === picked) ?? items[0];
  const source = current?.source ?? "camera";
  const playable = Boolean(current && current.url && (current.status === "ready" || current.status === "failed"));

  const rootRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  /** 영상이 바뀌거나 다시 불릴 때 이어 갈 위치. */
  const pending = useRef<{ sec: number; play: boolean } | null>(null);

  const [currentMs, setCurrentMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [metaMs, setMetaMs] = useState<number | null>(null);
  const [videoError, setVideoError] = useState(false);
  const [rate, setRate] = useState<number>(1);
  const [jumpMiss, setJumpMiss] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const durationMs = current?.duration_ms ?? metaMs;
  const rows = timelineRows(markers, source, durationMs);
  const active = playing || currentMs > 0 ? activeRowIndex(rows, currentMs) : -1;
  const src = current && playable ? api.assetUrl(current.url) : null;

  const remove = useMutation({
    mutationFn: () => api.deleteRecordings(sessionId),
    onSuccess: () => {
      qc.removeQueries({ queryKey });
      onGone();
    },
  });

  // 열리면 초점을 패널로 옮긴다(키보드가 여기서만 듣는다). 화면은 움직이지 않게.
  useEffect(() => {
    rootRef.current?.focus({ preventScroll: true });
  }, []);

  // 서버에 볼 영상이 없으면 버튼과 패널을 거둔다
  useEffect(() => {
    if (!available) onGone();
  }, [available]);

  const nowMs = () => (videoRef.current ? videoRef.current.currentTime * 1000 : currentMs);
  const play = (v: HTMLVideoElement) => {
    // 브라우저가 재생을 막아도(전원 절약 등) 화면은 그 위치에 머문다
    void Promise.resolve(v.play()).catch(() => undefined);
  };
  const seek = (ms: number, andPlay: boolean) => {
    const v = videoRef.current;
    if (!v) return;
    const to = Math.max(0, durationMs === null ? ms : Math.min(ms, durationMs));
    v.currentTime = to / 1000;
    setCurrentMs(to);
    setJumpMiss(false);
    if (andPlay) play(v);
  };
  const toggle = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) play(v);
    else v.pause();
  };

  const switchTo = (to: RecordingSource) => {
    if (to === source) return;
    const v = videoRef.current;
    const target = switchSourceMs(markers, items, source, to, nowMs());
    pending.current = { sec: target / 1000, play: v ? !v.paused : false };
    setPicked(to);
    setCurrentMs(target);
    setMetaMs(null);
    setVideoError(false);
  };

  // 영상 주소가 바뀌면(탭 전환) 이어 갈 위치를 먼저 넣어 둔다. 메타데이터가 오면 한 번 더 맞춘다.
  useEffect(() => {
    const v = videoRef.current;
    if (v && pending.current) v.currentTime = pending.current.sec;
  }, [src]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = rate;
  }, [rate, src]);

  // "이 질문 부분 보기": 영상이 준비되면 그 질문이 뜬 순간으로 간다
  const handled = useRef<number | null>(null);
  useEffect(() => {
    if (!jump || !src || handled.current === jump.nonce) return;
    handled.current = jump.nonce;
    const at = questionOffsetMs(markers, source, jump.questionId, durationMs);
    if (at === null) setJumpMiss(true);
    else seek(at, true);
  }, [jump, src]);

  // 지금 줄이 목록 밖으로 나가면 목록만 굴린다(쪽 전체는 움직이지 않는다)
  useEffect(() => {
    const list = listRef.current;
    const row = list?.children[active] as HTMLElement | undefined;
    if (!list || !row || list.scrollHeight <= list.clientHeight) return;
    const top = row.offsetTop - list.offsetTop;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (top + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + row.offsetHeight - list.clientHeight;
  }, [active]);

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return;
    const target = e.target as HTMLElement;
    if (e.key === " ") {
      // 버튼 위의 스페이스는 그 버튼을 누르는 것이다
      if (target.tagName === "BUTTON" || !videoRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      toggle();
      return;
    }
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      // 리포트의 ←·→(질문 옮기기)로 새지 않게 여기서 멈춘다
      e.stopPropagation();
      if (!videoRef.current) return;
      e.preventDefault();
      seek(nowMs() + (e.key === "ArrowRight" ? SEEK_STEP_MS : -SEEK_STEP_MS), false);
      return;
    }
    if (e.key === "[" || e.key === "]") {
      e.stopPropagation();
      if (!videoRef.current) return;
      e.preventDefault();
      const to = adjacentOffsetMs(rows, nowMs(), e.key === "]" ? 1 : -1);
      if (to !== null) seek(to, false);
    }
  };

  if (!available) return null;

  const fillPct = tickPercent(currentMs, durationMs);
  const statusNote =
    current?.status === "recording"
      ? "아직 응시 중이에요. 끝나면 볼 수 있어요."
      : current?.status === "processing"
        ? "영상을 정리하고 있어요…"
        : current?.status === "failed"
          ? "영상을 정리하지 못했어요."
          : null;

  return (
    <div className={cx(p.place, placement === "over" ? p.over : p.inline)}>
      <section ref={rootRef} className={p.player} aria-label="응시 영상" tabIndex={-1} onKeyDown={onKeyDown}>
        <header className={p.head}>
          <h2>응시 영상</h2>
          {items.length > 1 && (
            <div className={p.seg} role="group" aria-label="영상 고르기">
              {items.map((i) => (
                <button key={i.source} type="button" aria-pressed={i.source === source} onClick={() => switchTo(i.source)}>
                  {SOURCE_LABEL[i.source]}
                </button>
              ))}
            </div>
          )}
          <button type="button" className={p.close} onClick={onClose}>
            닫기
          </button>
        </header>

        <div className={p.body}>
          <div className={p.screen}>
            <div className={p.stage}>
              {src && (
                <video
                  ref={videoRef}
                  className={p.video}
                  src={src}
                  controls
                  preload="metadata"
                  playsInline
                  controlsList="nodownload"
                  aria-label={`${SOURCE_LABEL[source]} 영상`}
                  onLoadedMetadata={(e) => {
                    const v = e.currentTarget;
                    setMetaMs(Number.isFinite(v.duration) && v.duration > 0 ? v.duration * 1000 : null);
                    v.playbackRate = rate;
                    const next = pending.current;
                    pending.current = null;
                    if (!next) return;
                    if (Math.abs(v.currentTime - next.sec) > 0.3) v.currentTime = next.sec;
                    if (next.play) play(v);
                  }}
                  onTimeUpdate={(e) => setCurrentMs(e.currentTarget.currentTime * 1000)}
                  onSeeked={(e) => setCurrentMs(e.currentTarget.currentTime * 1000)}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onEnded={() => setPlaying(false)}
                  onError={() => setVideoError(true)}
                />
              )}
              {recordings.isPending ? (
                <p className={p.stageNote} role="status">
                  영상을 불러오는 중이에요
                </p>
              ) : recordings.isError || videoError ? (
                <div className={p.stageNote} role="alert">
                  <p>영상을 불러오지 못했어요.</p>
                  <Button
                    size="sm"
                    variant="outline"
                    className={p.retry}
                    onClick={() => {
                      if (recordings.isError) {
                        void recordings.refetch();
                        return;
                      }
                      // 보던 자리에서 다시 불러온다
                      pending.current = { sec: currentMs / 1000, play: false };
                      setVideoError(false);
                      videoRef.current?.load();
                    }}
                  >
                    다시 시도
                  </Button>
                </div>
              ) : !src && statusNote ? (
                <p className={p.stageNote} role="status">
                  {statusNote}
                </p>
              ) : null}
            </div>

            {src && current?.status === "failed" && (
              <p className={p.failed} role="status">
                {statusNote}
              </p>
            )}

            {src && fillPct !== null && (
              <div className={p.track} role="group" aria-label="지점 눈금">
                <i className={p.fill} style={{ width: `${fillPct}%` }} aria-hidden />
                {rows.map((r) => {
                  const at = r.offsetMs;
                  const left = at === null || !TICK_KINDS.has(r.marker.kind) ? null : tickPercent(at, durationMs);
                  if (at === null || left === null) return null;
                  return (
                    <button
                      key={r.key}
                      type="button"
                      className={p.tick}
                      data-kind={r.marker.kind}
                      style={{ left: `${left}%` }}
                      aria-label={`${formatClock(at)} ${r.marker.label}`}
                      title={`${formatClock(at)} ${r.marker.label}`}
                      onClick={() => seek(at, false)}
                    >
                      <i aria-hidden />
                    </button>
                  );
                })}
              </div>
            )}

            {src && (
              <div className={p.controls}>
                <div className={p.seg} role="group" aria-label="재생 속도">
                  {RATES.map((r) => (
                    <button key={r} type="button" aria-pressed={rate === r} onClick={() => setRate(r)}>
                      {r}×
                    </button>
                  ))}
                </div>
                <p className={p.keys}>
                  <Kbd>Space</Kbd> 재생·멈춤 <Kbd>←</Kbd>
                  <Kbd>→</Kbd> 5초 <Kbd>[</Kbd>
                  <Kbd>]</Kbd> 앞·뒤 지점
                </p>
              </div>
            )}
            {jumpMiss && (
              <p className={p.miss} role="status">
                이 질문이 뜬 순간은 영상에 없어요.
              </p>
            )}
          </div>

          <div className={p.side}>
            <ol ref={listRef} className={p.list} aria-label="지점 목록">
              {rows.map((r, i) => {
                const at = r.offsetMs;
                return (
                  <li key={r.key}>
                    <button
                      type="button"
                      className={cx(p.row, at === null && p.rowOff)}
                      data-kind={r.marker.kind}
                      aria-current={i === active ? "true" : undefined}
                      disabled={at === null || !src}
                      onClick={() => at !== null && seek(at, true)}
                    >
                      <span className={p.time}>{at === null ? "—" : formatClock(at)}</span>
                      <i className={p.glyph} aria-hidden />
                      <span className={p.what}>
                        <b>{r.marker.label}</b>
                        {r.marker.kind === "signal" && r.marker.detail && <small>{r.marker.detail}</small>}
                        {at === null && <span className="visually-hidden">영상에 없는 지점</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>

        {data && (
          <footer className={p.foot}>
            {confirming ? (
              <>
                <p role="alert">{remove.isError ? "영상을 지우지 못했어요. 다시 눌러 주세요." : "이 응시의 영상을 지울까요? 되돌릴 수 없어요."}</p>
                <div className={p.footActions}>
                  <button type="button" className={p.danger} disabled={remove.isPending} onClick={() => remove.mutate()}>
                    {remove.isPending ? "지우는 중…" : "지우기"}
                  </button>
                  <button
                    type="button"
                    className={p.quiet}
                    disabled={remove.isPending}
                    onClick={() => {
                      remove.reset();
                      setConfirming(false);
                    }}
                  >
                    취소
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>
                  교수님만 볼 수 있어요.
                  {data.retention_until ? ` ${formatRetentionDate(data.retention_until)}에 자동으로 지워져요.` : ""}
                </p>
                <div className={p.footActions}>
                  <button type="button" className={p.quiet} onClick={() => setConfirming(true)}>
                    지금 지우기
                  </button>
                </div>
              </>
            )}
          </footer>
        )}
      </section>
    </div>
  );
}
