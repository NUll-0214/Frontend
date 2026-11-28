import { useEffect, useRef } from "react";
import type { Session } from "@/domain/types";
import { Button } from "@/shared/ui";
import { QrCode, isLoopbackHost } from "@/shared/ui/QrCode";
import { cx } from "@/shared/lib/cx";
import type { useExamChannels, LocalChannel } from "../hooks/useExamChannels";
import s from "./exam.module.css";

type Channels = ReturnType<typeof useExamChannels>;

/** PC 응시 시작 전 점검: 세 채널이 모두 연결돼야 시작 버튼이 켜진다. */
export function SetupScreen({
  session,
  channels,
  onDone,
}: {
  session: Session;
  channels: Channels;
  onDone: () => void;
}) {
  const { screen, webcam, side } = channels;

  const pairUrl = side.status === "waiting" ? pairPageUrl(side.pairing.pair_token) : null;
  const demoSkip = session.mode === "demo" && !channels.allConnected;

  return (
    <div className={cx(s.center, s.wide)}>
      <div>
        <h1 className={s.h1}>세 가지를 연결하면 시작할 수 있어요</h1>
        <p className={s.lead}>삼성 GSAT·코딩테스트와 같은 방식이에요. 무엇을 보고 어디까지 남는지 칸마다 적어 두었어요.</p>
      </div>

      <div className={s.setupGrid}>
        <LocalCard
          title="전체 화면 공유"
          desc='창 하나가 아니라 "전체 화면"을 골라 주세요. 시험 중 다른 창이나 앱이 열리면 기록돼요.'
          channel={screen}
          action="전체 화면 공유하기"
          onAction={() => void channels.shareScreen()}
        />
        <LocalCard
          title="정면 카메라"
          desc="얼굴이 가운데 오게 해 주세요. 몇 초마다 한 장씩 교수님께 전달돼요."
          channel={webcam}
          action="카메라 켜기"
          onAction={() => void channels.openWebcam()}
        />
        <section className={cx(s.chCard, side.status === "connected" ? s.chCardOk : s.chCardActive)} aria-live="polite">
          <div className={s.chView} style={{ background: "#fff" }}>
            {side.status === "waiting" && pairUrl ? (
              <QrCode value={pairUrl} size={164} label="휴대폰 측면 카메라 연결용 QR" />
            ) : side.status === "connected" ? (
              <span style={{ fontSize: 40 }} aria-hidden>
                ✓
              </span>
            ) : null}
          </div>
          <div className={s.chBody}>
            <p className={s.chTitle}>
              측면 휴대폰 <Status ok={side.status === "connected"} waiting={side.status === "waiting"} />
            </p>
            <p className={s.chDesc}>
              휴대폰 카메라로 QR을 찍고, 오른쪽 뒤에 비스듬히 세워 PC 화면과 두 손이 보이게 해 주세요. 앱 설치는 필요 없어요.
            </p>
            {side.status === "error" && <p className={s.chErr}>{side.message}</p>}
            {pairUrl && isLoopbackHost() && (
              <p className={s.chErr}>
                지금 주소(localhost)는 휴대폰에서 열리지 않아요. PC의 네트워크 주소(예: http://192.168.0.10:5173)로 이 페이지를 다시 열어 주세요.
              </p>
            )}
            {pairUrl && <p className={s.qrUrl}>{pairUrl}</p>}
            {side.status !== "connected" && (
              <Button variant="secondary" size="sm" onClick={() => void channels.refreshPairing()}>
                QR 다시 만들기
              </Button>
            )}
          </div>
        </section>
      </div>

      <div className={s.setupFoot}>
        <p>카메라를 쓸 수 없거나 휴대폰이 없다면 교수님께 강의실 응시를 요청할 수 있어요.</p>
        <div style={{ display: "flex", gap: 8 }}>
          {demoSkip && (
            <Button variant="ghost" onClick={onDone}>
              시연이라 연결 없이 계속
            </Button>
          )}
          <Button size="lg" disabled={!channels.allConnected} onClick={onDone}>
            {channels.allConnected ? "연습 질문으로 시작하기" : "세 가지를 모두 연결해 주세요"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function LocalCard({
  title,
  desc,
  channel,
  action,
  onAction,
}: {
  title: string;
  desc: string;
  channel: LocalChannel;
  action: string;
  onAction: () => void;
}) {
  const ok = channel.status === "connected";
  return (
    <section className={cx(s.chCard, ok && s.chCardOk)}>
      <div className={s.chView}>{ok ? <Preview stream={channel.source.stream} /> : null}</div>
      <div className={s.chBody}>
        <p className={s.chTitle}>
          {title} <Status ok={ok} waiting={channel.status === "requesting"} />
        </p>
        <p className={s.chDesc}>{desc}</p>
        {channel.status === "error" && <p className={s.chErr}>{channel.message}</p>}
        {!ok && (
          <Button variant="secondary" size="sm" onClick={onAction} disabled={channel.status === "requesting"}>
            {channel.status === "error" ? "다시 시도" : action}
          </Button>
        )}
      </div>
    </section>
  );
}

function Status({ ok, waiting }: { ok: boolean; waiting?: boolean }) {
  if (ok) return <em className={cx(s.st, s.stOk)}>연결됨</em>;
  if (waiting) return <em className={cx(s.st, s.stWait)}>기다리는 중</em>;
  return <em className={cx(s.st, s.stOff)}>연결 전</em>;
}

function Preview({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  return <video ref={ref} autoPlay muted playsInline aria-label="미리보기" />;
}

/** 휴대폰은 PC가 지금 연 프론트엔드 주소로 들어와야 한다(서버 주소가 아니라). */
function pairPageUrl(token: string): string {
  return `${window.location.origin}/pair/${encodeURIComponent(token)}`;
}
