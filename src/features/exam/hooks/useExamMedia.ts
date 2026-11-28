import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AudioRecorder, VoiceActivityTracker } from "@/services/media/ports";
import { useServices } from "@/services/ServicesContext";

export type MicState =
  | { status: "idle" }
  | { status: "requesting" }
  | { status: "ready" }
  | { status: "denied"; message: string };

export interface ExamMedia {
  mic: MicState;
  /**
   * 마이크를 켠다. `shared`(전체 녹화의 카메라+마이크 스트림)를 주면 새로 열지 않고 그 소리 트랙으로 녹음한다.
   * 넘겨받은 트랙은 이 훅이 멈추지 않는다(주인은 녹화 훅).
   */
  requestMic(shared?: MediaStream): Promise<void>;
  recorder: AudioRecorder | null;
  tracker: VoiceActivityTracker | null;
  level: () => number;
}

/** 시험 내내 쓰는 마이크 하나. 권한은 시작 화면에서 한 번만 받는다. */
export function useExamMedia(): ExamMedia {
  const { media } = useServices();
  const [mic, setMic] = useState<MicState>({ status: "idle" });
  const stream = useRef<MediaStream | null>(null);
  /** 지금 녹음에 쓰는 소리가 넘겨받은 스트림의 것이면 그 스트림. 직접 연 마이크면 null(그때만 끌 때 멈춘다). */
  const borrowed = useRef<MediaStream | null>(null);
  const inFlight = useRef(false);
  const [recorder, setRecorder] = useState<AudioRecorder | null>(null);
  const [tracker, setTracker] = useState<VoiceActivityTracker | null>(null);

  /** 넘겨받은 스트림의 소리 트랙으로 녹음기와 목소리 추적기를 만든다. 권한 팝업도 새 캡처도 없다. */
  const borrow = useCallback(
    (shared: MediaStream) => {
      if (borrowed.current === shared) return;
      const audio = shared.getAudioTracks();
      if (audio.length === 0) {
        setMic({ status: "denied", message: micErrorMessage(null) });
        return;
      }
      // 앞서 직접 연 마이크가 있으면(끊겨서 따로 켠 경우) 이제 쓰지 않으니 닫는다.
      if (!borrowed.current) stream.current?.getTracks().forEach((t) => t.stop());
      const s = new MediaStream(audio);
      borrowed.current = shared;
      stream.current = s;
      setRecorder(media.createRecorder(s));
      setTracker(media.createVoiceTracker(s));
      setMic({ status: "ready" });
      // 소리 트랙이 끊기면(전화, 다른 앱) 마이크 안내를 다시 보이게 한다. 녹화 훅이 새 스트림을 주면 다시 붙는다.
      const onEnded = () => {
        if (borrowed.current !== shared) return;
        borrowed.current = null;
        stream.current = null;
        setMic({ status: "idle" });
      };
      audio.forEach((t) => t.addEventListener("ended", onEnded, { once: true }));
    },
    [media],
  );

  const requestMic = useCallback(
    async (shared?: MediaStream) => {
      if (shared) return borrow(shared);
      if (stream.current || inFlight.current) return; // 두 번 눌러도 스트림은 하나
      inFlight.current = true;
      setMic({ status: "requesting" });
      try {
        const s = await media.openMicrophone();
        stream.current = s;
        setRecorder(media.createRecorder(s));
        setTracker(media.createVoiceTracker(s));
        setMic({ status: "ready" });
      } catch (e) {
        setMic({ status: "denied", message: micErrorMessage(e) });
      } finally {
        inFlight.current = false;
      }
    },
    [borrow, media],
  );

  useEffect(
    () => () => {
      // 넘겨받은 트랙은 녹화 훅이 닫는다.
      if (!borrowed.current) stream.current?.getTracks().forEach((t) => t.stop());
    },
    [],
  );
  useEffect(() => () => tracker?.dispose(), [tracker]);

  const level = useCallback(() => tracker?.level() ?? 0, [tracker]);
  return useMemo(() => ({ mic, requestMic, recorder, tracker, level }), [mic, requestMic, recorder, tracker, level]);
}

function micErrorMessage(e: unknown): string {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError")
    return "마이크가 꺼져 있어요. 주소창 왼쪽 자물쇠 아이콘에서 마이크를 허용한 뒤 다시 눌러 주세요.";
  if (name === "NotFoundError") return "마이크를 찾지 못했어요. 이어폰이나 마이크를 연결한 뒤 다시 눌러 주세요.";
  return "마이크를 켜지 못했어요. 다른 앱이 마이크를 쓰고 있다면 닫고 다시 눌러 주세요.";
}
