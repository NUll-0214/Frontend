import { useCallback, useEffect, useRef, useState } from "react";
import type { Channels, Pairing } from "@/domain/types";
import { ApiError } from "@/services/api/ExplainApi";
import type { FrameSource } from "@/services/media/ports";
import { useServices } from "@/services/ServicesContext";

export type LocalChannel =
  | { status: "idle" }
  | { status: "requesting" }
  | { status: "connected"; source: FrameSource }
  | { status: "error"; message: string };

export type SideChannel =
  | { status: "idle" }
  | { status: "waiting"; pairing: Pairing }
  | { status: "connected" }
  | { status: "error"; message: string };

const SCREEN_EVERY_MS = 3000;
const WEBCAM_EVERY_MS = 2000;
const CHANNEL_POLL_MS = 3000;
/** QR이 만료되기 이만큼 전에 새로 만든다. */
const PAIRING_REFRESH_MARGIN_MS = 30_000;

/**
 * PC 응시의 세 채널: 전체 화면 공유 · 정면 웹캠 · 측면 휴대폰.
 * - 화면·웹캠: 이 PC가 열고, 몇 초마다 한 장씩 올린다.
 * - 측면 휴대폰: 서버의 채널 상태(마지막 사진 시각 기준)를 계속 따라간다. 끊기면 다시 "연결 전"이 된다.
 * active 가 꺼지면(시험 끝) 카메라·화면 공유를 끄고 업로드를 멈춘다.
 */
export function useExamChannels(sessionId: string, active: boolean) {
  const { api, media } = useServices();
  const [screen, setScreen] = useState<LocalChannel>({ status: "idle" });
  const [webcam, setWebcam] = useState<LocalChannel>({ status: "idle" });
  const [server, setServer] = useState<Channels | null>(null);
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [pairError, setPairError] = useState<string | null>(null);
  const pairingInFlight = useRef(false);

  const shareScreen = useCallback(async () => {
    setScreen({ status: "requesting" });
    try {
      const { source, surface } = await media.openScreenShare();
      if (surface === "window" || surface === "browser") {
        source.stop();
        setScreen({ status: "error", message: "창 하나가 아니라 \"전체 화면\"을 골라 주세요. 다시 눌러서 공유할 화면을 바꿀 수 있어요." });
        return;
      }
      source.onEnded(() => setScreen({ status: "error", message: "화면 공유가 멈췄어요. 다시 눌러 공유해 주세요." }));
      // 브라우저가 화면 종류를 알려주지 않으면(unknown) 서버에 보고하지 않는다.
      if (surface === "monitor") void api.reportScreenSurface(sessionId, surface).catch(() => undefined);
      setScreen({ status: "connected", source });
    } catch {
      setScreen({ status: "error", message: "화면 공유를 시작하지 못했어요. 다시 눌러 \"전체 화면\"을 골라 주세요." });
    }
  }, [api, media, sessionId]);

  const openWebcam = useCallback(async () => {
    setWebcam({ status: "requesting" });
    try {
      const source = await media.openCamera("user");
      source.onEnded(() => setWebcam({ status: "error", message: "카메라가 꺼졌어요. 다시 눌러 켜 주세요." }));
      setWebcam({ status: "connected", source });
    } catch {
      setWebcam({ status: "error", message: "카메라를 켜지 못했어요. 주소창 왼쪽 자물쇠에서 카메라를 허용해 주세요." });
    }
  }, [media]);

  const refreshPairing = useCallback(async () => {
    if (pairingInFlight.current) return;
    pairingInFlight.current = true;
    setPairError(null);
    try {
      setPairing(await api.createPairing(sessionId));
    } catch (e) {
      setPairError(e instanceof ApiError ? e.message : "QR을 만들지 못했어요. \"QR 다시 만들기\"를 눌러 주세요.");
    } finally {
      pairingInFlight.current = false;
    }
  }, [api, sessionId]);

  const sideConnected = server?.side_camera.status === "connected";

  // 서버 채널 상태를 계속 확인한다(연결 뒤 끊김도 반영).
  useEffect(() => {
    if (!active) return;
    let alive = true;
    const poll = async () => {
      try {
        const s = await api.getSession(sessionId);
        if (alive && s.channels) setServer(s.channels);
      } catch {
        /* 다음 주기에 다시 */
      }
    };
    void poll();
    const t = window.setInterval(poll, CHANNEL_POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [active, api, sessionId]);

  // 측면 휴대폰이 연결돼 있지 않으면 쓸 수 있는 QR을 항상 준비해 둔다(없거나 곧 만료되면 새로).
  useEffect(() => {
    if (!active || sideConnected) return;
    const wait = pairing ? Math.max(0, Date.parse(pairing.expires_at) - PAIRING_REFRESH_MARGIN_MS - Date.now()) : 0;
    const t = window.setTimeout(() => void refreshPairing(), wait);
    return () => window.clearTimeout(t);
  }, [active, sideConnected, pairing, refreshPairing]);

  // 시험이 끝나면 카메라·화면 공유를 끈다.
  useEffect(() => {
    if (active) return;
    setScreen((c) => (c.status === "connected" ? (c.source.stop(), IDLE) : c));
    setWebcam((c) => (c.status === "connected" ? (c.source.stop(), IDLE) : c));
  }, [active]);

  // 화면·웹캠 사진을 주기적으로 올린다.
  useUploadLoop(active ? screen : IDLE, SCREEN_EVERY_MS, (blob, at) => api.uploadFrame(sessionId, "screen", blob, at));
  useUploadLoop(active ? webcam : IDLE, WEBCAM_EVERY_MS, (blob, at) => api.uploadFrame(sessionId, "webcam", blob, at));

  // 페이지를 떠나면 끈다(마운트 시점 값이 아니라 마지막 값을 본다).
  const latest = useRef({ screen, webcam });
  latest.current = { screen, webcam };
  useEffect(
    () => () => {
      const { screen: sc, webcam: wc } = latest.current;
      if (sc.status === "connected") sc.source.stop();
      if (wc.status === "connected") wc.source.stop();
    },
    [],
  );

  const side: SideChannel = sideConnected
    ? { status: "connected" }
    : pairing
      ? { status: "waiting", pairing }
      : pairError
        ? { status: "error", message: pairError }
        : { status: "idle" };

  const allConnected = screen.status === "connected" && webcam.status === "connected" && sideConnected;
  return { screen, webcam, side, pairError, shareScreen, openWebcam, refreshPairing, allConnected };
}

const IDLE: LocalChannel = { status: "idle" };

function useUploadLoop(channel: LocalChannel, everyMs: number, upload: (b: Blob, capturedAtMs: number) => Promise<void>) {
  const uploadRef = useRef(upload);
  uploadRef.current = upload;
  useEffect(() => {
    if (channel.status !== "connected") return;
    let busy = false;
    const t = window.setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const at = Date.now();
        const blob = await channel.source.capture(0.55, 960);
        if (blob) await uploadRef.current(blob, at);
      } catch {
        /* 한 장 실패는 넘어간다 */
      } finally {
        busy = false;
      }
    }, everyMs);
    return () => window.clearInterval(t);
  }, [channel, everyMs]);
}
