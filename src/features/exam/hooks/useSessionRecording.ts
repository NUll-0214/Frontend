import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RecordingSource, Session } from "@/domain/types";
import type { ChunkRecorder } from "@/services/media/ports";
import { useServices } from "@/services/ServicesContext";
import type { Phase } from "../model/examMachine";
import { RecordingQueue } from "../model/recordingQueue";

export type RecordingCameraState =
  | { status: "idle" }
  | { status: "requesting" }
  | { status: "ready" }
  | { status: "denied"; message: string }
  | { status: "unsupported"; message: string };

/** 응시 화면 위쪽 알약: 꺼짐 / "녹화 중" / "녹화 전송이 늦어지고 있어요". */
export type RecordingIndicator = "off" | "recording" | "delayed";
/**
 * 완료 화면의 끝 처리: idle = 보낼 것이 없음(녹화 과제가 아니거나 아직 완료 전), sending = 마지막 조각과 닫는 요청을 보내는 중,
 * done = 모든 소스가 끝남(닫았거나, 서버가 받지 않아 그만뒀거나, 너무 오래 걸려 더 기다리지 않음).
 */
export type RecordingClosing = "idle" | "sending" | "done";

export interface SessionRecording {
  /** 교수님이 이 과제에 전체 녹화를 켰는지. false면 이 훅은 아무것도 하지 않는다. */
  required: boolean;
  /** 화면도 함께 녹화하는 과제인지(안내 문구용). */
  withScreen: boolean;
  retentionDays: number;
  consented: boolean;
  /** 동의를 보내는 중. */
  agreeing: boolean;
  agreeError: string | null;
  camera: RecordingCameraState;
  /** 동의를 서버에 남기고, 이어서 카메라 권한을 받는다. */
  agree(): Promise<void>;
  /** 카메라 권한을 (다시) 받는다. 새로 고침 뒤나 거부한 뒤에 쓴다. */
  requestCamera(): Promise<void>;
  /**
   * 열린 카메라+마이크 스트림(전체 녹화 과제에서 카메라가 준비된 뒤). 없으면 null.
   * 답변 녹음은 새로 열지 않고 이 스트림의 소리를 쓴다(`useExamMedia.requestMic(shared)`): 캡처는 한 번만 연다.
   */
  cameraStream: MediaStream | null;
  /** 응시를 시작해도 되는지: 전체 녹화 과제는 동의와 카메라가 모두 있어야 한다. */
  canStart: boolean;
  indicator: RecordingIndicator;
  /** 완료 화면에서 영상을 마저 보내는 중인지. `sending`인 동안에는 창을 닫지 말라고 안내한다. */
  closing: RecordingClosing;
}

export const CAMERA_DENIED_MESSAGE = "카메라를 켤 수 없어요. 브라우저 설정에서 허용한 뒤 다시 시도해 주세요.";
export const RECORDING_UNSUPPORTED_MESSAGE = "이 브라우저에서는 녹화할 수 없어요. Chrome이나 Safari 최신 버전으로 열어 주세요.";
export const CONSENT_FAILED_MESSAGE = "동의를 저장하지 못했어요. 연결을 확인한 뒤 다시 눌러 주세요.";

/** 녹화가 도는 단계. 안내·채널 연결·연습은 녹화하지 않는다. 첫 질문(또는 이어 하는 질문)에 들어설 때 시작한다. */
const RECORDED_PHASES: ReadonlySet<Phase["name"]> = new Set(["turn", "uploading", "tap", "review"]);
/** 녹화기가 멈췄다는 신호가 오지 않을 때, 이만큼 기다린 뒤 닫는다. */
const STOP_GRACE_MS = 3000;
/** 완료 화면에 들어선 뒤 이만큼 지나면 끝나지 않았어도 학생을 붙잡아 두지 않는다. 올리기 재시도는 뒤에서 계속한다. */
export const CLOSING_TIMEOUT_MS = 20_000;

interface SourceRuntime {
  queue: RecordingQueue;
  recorder: ChunkRecorder | null;
  stream: MediaStream | null;
  /** 큐가 녹화를 멈추라고 했다(너무 밀렸거나 서버가 더 받지 않음). 다시 시작하지 않는다. */
  blocked: boolean;
  /** 완료 화면에 들어섰다: 녹화기가 마지막 조각을 주고 끝나면 닫는다. */
  finishWhenEnded: boolean;
  /** 큐에 닫아 달라고 했다(마지막 조각이 온 뒤). */
  closeAsked: boolean;
  /** 닫는 요청이 서버로 나간 적이 있다. 그러면 그 답이 올 때까지 끝난 것으로 보지 않는다. */
  closeSent: boolean;
}

/**
 * 전체 녹화(이슈 #10): 동의 → 카메라 권한 → 첫 질문부터 조각 녹화·올리기 → 완료 화면에서 닫기.
 *
 * - 과제가 `mode: "evidence"`면 아무것도 하지 않는다(요청 0건, 권한 요청 없음).
 * - 연습 질문은 녹화하지 않는다. 동의 전에는 카메라도 열지 않는다.
 * - 녹화는 보조 기록이다: 올리기가 실패해도 응시 흐름에는 아무 영향이 없다.
 */
export function useSessionRecording({
  session,
  phase,
  screenStream,
}: {
  session: Session;
  phase: Phase["name"];
  /** 이미 받은 화면 공유 스트림(PC + 측면 휴대폰 방식). 없으면 null. */
  screenStream: MediaStream | null;
}): SessionRecording {
  const { api, media } = useServices();
  const sessionId = session.id;
  const required = session.recording.mode === "full";
  const withScreen = required && session.recording.sources.includes("screen");

  const [consented, setConsented] = useState(session.recording_consent_at !== null);
  /** 동의 직후 같은 흐름에서 카메라를 열 때도 최신 값을 보게 한다. */
  const consentedRef = useRef(consented);
  const [agreeing, setAgreeing] = useState(false);
  const [agreeError, setAgreeError] = useState<string | null>(null);
  const supported = useMemo(() => !required || media.canRecordVideo(), [media, required]);
  const [cameraState, setCameraState] = useState<RecordingCameraState>({ status: "idle" });
  const [indicator, setIndicator] = useState<RecordingIndicator>("off");
  /** 완료 화면의 끝 처리가 끝났다(닫았거나 더 기다리지 않기로 했다). "보내는 중"은 상태로 두지 않고 아래에서 단계로부터 계산한다. */
  const [closed, setClosed] = useState(false);

  const apiRef = useRef(api);
  apiRef.current = api;
  const mounted = useRef(true);
  const cameraStream = useRef<MediaStream | null>(null);
  /** 밖으로 내주는 카메라 스트림(답변 녹음·미리 보기). `cameraStream` ref와 같은 것을 가리킨다. */
  const [sharedStream, setSharedStream] = useState<MediaStream | null>(null);
  const cameraInFlight = useRef(false);
  /** 이 응시에서 카메라를 한 번이라도 열었다. 그 뒤에 끊기면 탭이 다시 보일 때 저절로 다시 연다. */
  const hadCamera = useRef(false);
  const agreeInFlight = useRef(false);
  const runtimes = useRef(new Map<RecordingSource, SourceRuntime>());
  /** 완료(또는 응시 없음)로 녹화를 정리했다. 그 뒤에는 다시 시작하지 않는다. */
  const ended = useRef(false);
  /** 이미 끝난 응시를 연 경우: 닫을 녹화가 없으니 아무 요청도 하지 않는다. */
  const [openedDone] = useState(phase === "done");
  /** 완료 화면에서 끝 처리를 기다리는 소스. 비어 있으면 기다리지 않는다. */
  const closingSources = useRef<RecordingSource[]>([]);
  const closingTimer = useRef<number | null>(null);

  /** 끝 처리를 기다리는 소스가 모두 끝났으면(닫았거나, 서버가 받지 않아 닫을 것도 없으면) 알린다. */
  const checkClosed = useCallback(() => {
    if (!mounted.current || closingSources.current.length === 0) return;
    for (const source of closingSources.current) {
      const rt = runtimes.current.get(source);
      if (!rt?.closeAsked) return;
      const snap = rt.queue.snapshot();
      if (!snap.finished && !(snap.halted && !rt.closeSent)) return;
    }
    closingSources.current = [];
    if (closingTimer.current !== null) window.clearTimeout(closingTimer.current);
    closingTimer.current = null;
    setClosed(true);
  }, []);

  const refresh = useCallback(() => {
    if (!mounted.current) return;
    let delayed = false;
    let recording = false;
    for (const rt of runtimes.current.values()) {
      if (rt.queue.snapshot().delayed) delayed = true;
      if (rt.recorder) recording = true;
    }
    setIndicator(ended.current ? "off" : delayed ? "delayed" : recording ? "recording" : "off");
  }, []);

  const runtimeOf = useCallback(
    (source: RecordingSource): SourceRuntime => {
      const existing = runtimes.current.get(source);
      if (existing) return existing;
      const rt: SourceRuntime = {
        recorder: null,
        stream: null,
        blocked: false,
        finishWhenEnded: false,
        closeAsked: false,
        closeSent: false,
        queue: new RecordingQueue({
          // 새로 고침 뒤에도 0번부터 보낸다. 서버가 아는 번호가 있으면 409와 함께 알려 주고, 큐가 그 번호로 맞춘다.
          // 시작 시각은 번호가 아니라 조각에 딸려 있다: 번호를 고쳐 다시 보낼 때도 같은 값이 간다.
          upload: (seq, chunk, meta) => apiRef.current.uploadRecordingChunk(sessionId, source, seq, chunk, meta.startedAtMs),
          finish: () => {
            rt.closeSent = true;
            return apiRef.current.finishRecording(sessionId, source);
          },
          setTimer: (run, ms) => window.setTimeout(run, ms),
          clearTimer: (handle) => window.clearTimeout(handle as number),
          onStopRecording: () => {
            rt.blocked = true;
            rt.recorder?.stop();
          },
          onChange: () => {
            refresh();
            // 큐는 상태를 알린 바로 다음에 닫는 요청을 보내기도 한다: 그 뒤에 본다.
            void Promise.resolve().then(checkClosed);
          },
        }),
      };
      runtimes.current.set(source, rt);
      return rt;
    },
    [checkClosed, refresh, sessionId],
  );

  /** 이 소스에 더 올 조각이 없다: 남은 조각을 올린 뒤 닫게 한다. */
  const closeSource = useCallback(
    (rt: SourceRuntime) => {
      rt.closeAsked = true;
      rt.queue.finish();
      checkClosed();
    },
    [checkClosed],
  );

  /** 이 스트림으로 녹화기를 시작한다. 같은 스트림으로 이미 돌고 있으면 그대로 둔다. */
  const startSource = useCallback(
    (source: RecordingSource, stream: MediaStream) => {
      if (ended.current) return;
      const rt = runtimeOf(source);
      if (rt.blocked || (rt.recorder && rt.stream === stream)) return;
      // 화면 공유를 다시 잡았다: 앞 녹화기를 닫고 같은 큐에 이어 붙인다.
      rt.recorder?.stop();
      try {
        const recorder = media.createChunkRecorder(stream, source);
        rt.recorder = recorder;
        rt.stream = stream;
        // 녹화기마다 첫 조각에만 그 녹화기를 시작한 시각을 붙인다. 새 헤더로 시작하는 조각이라 서버가 새 구간으로 다뤄야 한다.
        const startedAtMs = Date.now();
        let first = true;
        recorder.start(
          (chunk) => {
            rt.queue.push(chunk, first ? { startedAtMs } : {});
            first = false;
          },
          () => {
            if (rt.recorder === recorder) rt.recorder = null;
            if (rt.finishWhenEnded && !rt.recorder) closeSource(rt);
            refresh();
          },
        );
      } catch {
        // 녹화기를 만들지 못해도 응시는 막지 않는다.
        rt.recorder = null;
      }
      refresh();
    },
    [closeSource, media, refresh, runtimeOf],
  );

  const requestCamera = useCallback(async () => {
    // 동의 전에는 카메라를 열지 않는다.
    if (!required || !supported || !consentedRef.current || cameraStream.current || cameraInFlight.current) return;
    cameraInFlight.current = true;
    setCameraState({ status: "requesting" });
    try {
      const stream = await media.openRecordingCamera();
      if (!mounted.current) return stream.getTracks().forEach((t) => t.stop());
      cameraStream.current = stream;
      hadCamera.current = true;
      setSharedStream(stream);
      setCameraState({ status: "ready" });
    } catch {
      if (mounted.current) setCameraState({ status: "denied", message: CAMERA_DENIED_MESSAGE });
    } finally {
      cameraInFlight.current = false;
    }
  }, [media, required, supported]);

  /**
   * 끊긴 카메라를 다시 연다(전화가 오거나 다른 앱이 카메라를 가져간 뒤). 새 스트림으로 녹화기를 새로 시작하고,
   * 서버는 새 녹화기의 첫 조각을 새 구간으로 받는다. 다시 열지 못해도 응시는 막지 않는다: "녹화 중" 표시만 꺼진다.
   */
  const reconnect = useCallback(async () => {
    if (!required || !supported || !consentedRef.current || ended.current || !mounted.current || !hadCamera.current || cameraInFlight.current) return;
    const old = cameraStream.current;
    if (old && !old.getTracks().some((t) => t.readyState === "ended")) return; // 아직 살아 있다
    cameraInFlight.current = true;
    cameraStream.current = null;
    // 남은 트랙도 닫는다(아이폰은 캡처를 다시 열면 앞의 것을 끊는다). 직접 멈춘 트랙은 `ended`를 알리지 않으므로,
    // 소리를 나눠 쓰는 답변 녹음이 알도록 직접 알린다. 앞 녹화기도 멈춰 다시 열지 못하면 "녹화 중"이 꺼지게 한다.
    old?.getTracks().forEach((t) => {
      if (t.readyState === "ended") return;
      t.stop();
      t.dispatchEvent(new Event("ended"));
    });
    runtimes.current.get("camera")?.recorder?.stop();
    try {
      const stream = await media.openRecordingCamera();
      if (!mounted.current || ended.current) return stream.getTracks().forEach((t) => t.stop());
      cameraStream.current = stream;
      setSharedStream(stream);
      setCameraState({ status: "ready" });
    } catch {
      if (mounted.current) {
        setSharedStream(null);
        setCameraState({ status: "denied", message: CAMERA_DENIED_MESSAGE });
      }
    } finally {
      cameraInFlight.current = false;
    }
  }, [media, required, supported]);

  const agree = useCallback(async () => {
    if (!required || !supported || consented || agreeInFlight.current) return;
    agreeInFlight.current = true;
    setAgreeing(true);
    setAgreeError(null);
    try {
      await apiRef.current.consentRecording(sessionId);
    } catch {
      if (mounted.current) {
        setAgreeError(CONSENT_FAILED_MESSAGE);
        setAgreeing(false);
      }
      agreeInFlight.current = false;
      return;
    }
    agreeInFlight.current = false;
    if (!mounted.current) return;
    consentedRef.current = true;
    setConsented(true);
    setAgreeing(false);
    await requestCamera();
  }, [consented, requestCamera, required, sessionId, supported]);

  const camera = useMemo<RecordingCameraState>(
    () => (required && !supported ? { status: "unsupported", message: RECORDING_UNSUPPORTED_MESSAGE } : cameraState),
    [cameraState, required, supported],
  );
  const cameraReady = camera.status === "ready";
  const live = required && consented && RECORDED_PHASES.has(phase);

  // 시작: 연습이 끝나고 첫 질문 단계에 들어서는 순간(동의와 권한이 끝난 뒤). 끊겨서 다시 연 스트림이 오면 새 녹화기로 잇는다.
  useEffect(() => {
    if (live && cameraReady && sharedStream) startSource("camera", sharedStream);
  }, [cameraReady, live, sharedStream, startSource]);

  // 끊김 알아차리기: 트랙이 끊겼다는 알림이 오면(보이는 동안이면) 바로, 탭이 다시 보이면 그때 다시 연다.
  // 근거 사진만 남기는 과제는 듣지도 않는다.
  useEffect(() => {
    if (!sharedStream) return;
    const tracks = sharedStream.getTracks();
    const onEnded = () => {
      if (document.visibilityState === "visible") void reconnect();
    };
    tracks.forEach((t) => t.addEventListener("ended", onEnded));
    return () => tracks.forEach((t) => t.removeEventListener("ended", onEnded));
  }, [reconnect, sharedStream]);
  useEffect(() => {
    if (!required) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void reconnect();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [reconnect, required]);

  // 화면이 꺼지면 휴대폰 카메라와 녹화도 멈춘다: 동의한 뒤 응시가 끝날 때까지 화면을 켜 둔다(지원하지 않으면 건너뛴다).
  // 알림 등으로 잠깐 가려지면 브라우저가 풀어 버리므로, 다시 보일 때 다시 요청한다(측면 카메라 화면과 같은 방법).
  const keepAwake = required && consented && phase !== "done" && phase !== "lost";
  useEffect(() => {
    if (!keepAwake) return;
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
  }, [keepAwake]);
  useEffect(() => {
    if (live && withScreen && screenStream) startSource("screen", screenStream);
  }, [live, screenStream, startSource, withScreen]);

  // 끝: 완료 화면에 들어서면 녹화기를 멈추고, 마지막 조각까지 올린 뒤 닫는다. 응시가 사라졌으면(lost) 닫지 않고 그만둔다.
  useEffect(() => {
    if (!required || !consented || openedDone || ended.current) return;
    if (phase !== "done" && phase !== "lost") return;
    ended.current = true;
    const sources: RecordingSource[] = withScreen ? ["camera", "screen"] : ["camera"];
    if (phase === "done") {
      closingSources.current = sources;
      // 안전장치: 연결이 끊겨 끝이 나지 않아도 학생을 붙잡아 두지 않는다. 큐의 재시도는 그대로 돈다.
      closingTimer.current = window.setTimeout(() => {
        closingTimer.current = null;
        closingSources.current = [];
        if (mounted.current) setClosed(true);
      }, CLOSING_TIMEOUT_MS);
    }
    for (const source of sources) {
      const rt = runtimeOf(source);
      if (phase === "lost") {
        rt.recorder?.stop();
        rt.queue.dispose();
        continue;
      }
      const recorder = rt.recorder;
      if (!recorder) {
        closeSource(rt);
        continue;
      }
      // 마지막 조각은 멈춘 뒤에 온다: 녹화기가 끝났다고 알린 다음에 닫는다.
      rt.finishWhenEnded = true;
      window.setTimeout(() => closeSource(rt), STOP_GRACE_MS);
      recorder.stop();
    }
    cameraStream.current?.getTracks().forEach((t) => t.stop());
    cameraStream.current = null;
    refresh();
  }, [closeSource, consented, openedDone, phase, refresh, required, runtimeOf, withScreen]);

  // 끝 처리 표시는 effect가 아니라 단계에서 바로 계산한다: 완료 화면의 첫 그림부터 "보내는 중"이어야
  // "이 창은 닫아도 돼요"가 잠깐 비치지 않는다. 이미 끝난 응시를 다시 열었거나 동의하지 않은 응시, 사라진 응시(lost)는 idle이다.
  const closing: RecordingClosing = closed ? "done" : required && consented && !openedDone && phase === "done" ? "sending" : "idle";
  // 같은 이유로 "녹화 중" 알약도 응시가 끝난 단계의 첫 그림부터 끈다(녹화기를 멈추는 것은 위 effect가 그 뒤에 한다).
  const shownIndicator: RecordingIndicator = phase === "done" || phase === "lost" ? "off" : indicator;

  // 응시 화면을 떠나면 카메라를 끈다. 응시 도중이었다면 녹화와 올리기도 그만둔다(완료 뒤라면 남은 조각은 끝까지 올린다).
  useEffect(() => {
    mounted.current = true;
    const all = runtimes.current;
    return () => {
      mounted.current = false;
      if (closingTimer.current !== null) window.clearTimeout(closingTimer.current);
      closingTimer.current = null;
      if (!ended.current) {
        for (const rt of all.values()) {
          rt.recorder?.stop();
          rt.queue.dispose();
        }
      }
      cameraStream.current?.getTracks().forEach((t) => t.stop());
      cameraStream.current = null;
    };
  }, []);

  return useMemo(
    () => ({
      required,
      withScreen,
      retentionDays: session.recording.retention_days,
      consented,
      agreeing,
      agreeError,
      camera,
      agree,
      requestCamera,
      cameraStream: sharedStream,
      canStart: !required || (consented && cameraReady),
      indicator: shownIndicator,
      closing,
    }),
    [required, withScreen, session.recording.retention_days, consented, agreeing, agreeError, camera, agree, requestCamera, sharedStream, cameraReady, shownIndicator, closing],
  );
}
