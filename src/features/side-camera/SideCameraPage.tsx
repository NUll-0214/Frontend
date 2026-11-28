import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router";
import type { PairResult } from "@/domain/types";
import { ApiError } from "@/services/api/ExplainApi";
import type { FrameSource } from "@/services/media/ports";
import { useServices } from "@/services/ServicesContext";
import { Button } from "@/shared/ui";
import { cx } from "@/shared/lib/cx";
import s from "./side.module.css";

const DEFAULT_EVERY_MS = 2000;

type Step =
  | { name: "ready" }
  | { name: "connecting" }
  | { name: "live"; pair: PairResult; source: FrameSource }
  | { name: "error"; message: string };

/** QR로 열리는 측면 카메라. 휴대폰을 PC 오른쪽 뒤에 세워 PC 화면과 두 손을 비춘다. */
export function SideCameraPage() {
  const { token = "" } = useParams();
  const { api, media } = useServices();
  const [step, setStep] = useState<Step>({ name: "ready" });
  // 카메라 스트림은 이 페이지가 연다. 페이지를 떠날 때만 끈다(자식 화면의 재실행과 무관하게).
  const opened = useRef<FrameSource | null>(null);
  useEffect(() => () => opened.current?.stop(), []);

  const connect = async () => {
    setStep({ name: "connecting" });
    let source: FrameSource | null = null;
    try {
      // 카메라를 먼저 켠다. 1회용 연결 토큰은 카메라가 확실히 켜진 뒤에 쓴다.
      source = opened.current ?? (await media.openCamera("environment"));
      opened.current = source;
      const pair = await api.pair(token);
      setStep({ name: "live", pair, source });
    } catch (e) {
      setStep({
        name: "error",
        message:
          e instanceof ApiError
            ? e.status === 404 || e.status === 410
              ? "QR이 만료됐어요. PC 화면의 새 QR을 다시 찍어 주세요."
              : e.message
            : "카메라를 켜지 못했어요. 브라우저 설정에서 카메라를 허용한 뒤 다시 눌러 주세요.",
      });
    }
  };

  if (step.name === "live") return <LiveView pair={step.pair} source={step.source} />;

  return (
    <div className={s.page}>
      <div className={s.intro}>
        <p className={s.kicker}>설명해봐 · 측면 카메라</p>
        <h1 className={s.h1}>이 휴대폰을 옆에서 비추는 카메라로 쓸게요</h1>
        <ol className={s.steps}>
          <li>PC 오른쪽 뒤에 휴대폰을 비스듬히 세워 주세요.</li>
          <li>PC 화면, 두 손, 키보드가 모두 보이게 맞춰 주세요.</li>
          <li>시험이 끝날 때까지 휴대폰은 만지지 않아도 돼요.</li>
        </ol>
        <p className={s.small}>뒤 카메라만 써요. 2초마다 사진 한 장이 교수님께 전달되고, 소리는 녹음하지 않아요.</p>
        {step.name === "error" && <p className={s.err}>{step.message}</p>}
        <Button size="lg" block onClick={() => void connect()} disabled={step.name === "connecting"}>
          {step.name === "connecting" ? "연결하는 중…" : step.name === "error" ? "다시 연결하기" : "카메라 켜고 연결하기"}
        </Button>
      </div>
    </div>
  );
}

function LiveView({ pair, source }: { pair: PairResult; source: FrameSource }) {
  const { api } = useServices();
  const video = useRef<HTMLVideoElement>(null);
  const [lastSent, setLastSent] = useState<number | null>(null);
  const [failures, setFailures] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (video.current) video.current.srcObject = source.stream;
  }, [source]);

  // 사진 업로드
  useEffect(() => {
    let busy = false;
    const t = window.setInterval(async () => {
      setNow(Date.now());
      if (busy) return;
      busy = true;
      try {
        const at = Date.now();
        const blob = await source.capture(0.55, 1024);
        if (blob) {
          await api.uploadSideFrame(pair.session_id, pair.upload_token, blob, at);
          setLastSent(Date.now());
          setFailures(0);
        }
      } catch {
        setFailures((n) => n + 1);
      } finally {
        busy = false;
      }
    }, pair.frame_interval_ms || DEFAULT_EVERY_MS);
    return () => window.clearInterval(t);
  }, [api, pair, source]);

  // 화면이 꺼지면 카메라도 멈추므로 켜진 상태를 유지한다. 알림 등으로 잠깐 가려졌다 돌아오면 다시 요청한다.
  useEffect(() => {
    type Lock = { release(): Promise<void> };
    const nav = navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<Lock> } };
    let lock: Lock | null = null;
    let alive = true;
    const acquire = () => {
      if (!nav.wakeLock || document.visibilityState !== "visible") return;
      nav.wakeLock
        .request("screen")
        .then((l) => (alive ? (lock = l) : void l.release()))
        .catch(() => undefined);
    };
    acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", acquire);
      void lock?.release();
    };
  }, []);

  const offline = failures >= 3;
  const ago = lastSent ? Math.max(0, Math.round((now - lastSent) / 1000)) : null;
  return (
    <div className={s.live}>
      <video ref={video} autoPlay muted playsInline className={s.video} aria-label="측면 카메라 화면" />
      <div className={s.frame} aria-hidden />
      <div className={s.top}>
        <span className={cx(s.dot, offline && s.dotOff)} aria-hidden />
        <span>{offline ? "연결이 끊겼어요. 자동으로 다시 시도하는 중" : "PC와 연결됨"}</span>
      </div>
      <div className={s.bottom}>
        <ul className={s.checks}>
          <li>PC 화면이 초록 테두리 안에 보이게</li>
          <li>두 손과 키보드가 보이게</li>
          <li>휴대폰이 움직이지 않게</li>
        </ul>
        <p className={s.status} aria-live="polite">
          {ago === null
            ? "첫 사진을 보내는 중이에요"
            : `${Math.round((pair.frame_interval_ms || DEFAULT_EVERY_MS) / 1000)}초마다 사진을 보내고 있어요 · 마지막 전송 ${ago}초 전`}
        </p>
      </div>
    </div>
  );
}
