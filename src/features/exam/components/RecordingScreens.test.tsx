import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { Session } from "@/domain/types";
import { ServicesProvider } from "@/services/ServicesContext";
import { session as makeSession } from "@/test/fixtures";
import type { ExamMedia, MicState } from "../hooks/useExamMedia";
import { useSessionRecording } from "../hooks/useSessionRecording";
import { fakeRecordingServices } from "../hooks/recordingTestKit";
import { IntroScreen } from "./IntroScreen";
import { RecordingPill } from "./RecordingPill";
import { DoneScreen } from "./StepScreens";

type Kit = ReturnType<typeof fakeRecordingServices>;

function fakeMedia(mic: MicState = { status: "idle" }) {
  return { mic, requestMic: vi.fn(async () => undefined), recorder: null, tracker: null, level: () => 0 } as unknown as ExamMedia;
}

/** 실제 응시 화면처럼 녹화 훅과 안내 화면을 이어 붙인다. */
function Intro({ session, media, onStart }: { session: Session; media: ExamMedia; onStart: () => void }) {
  const recording = useSessionRecording({ session, phase: "intro", screenStream: null });
  return <IntroScreen session={session} examMode={session.exam_mode} media={media} recording={recording} resuming={false} onStart={() => recording.canStart && onStart()} staged={false} />;
}

function renderIntro(kit: Kit, session: Session, media = fakeMedia()) {
  const onStart = vi.fn();
  render(
    <ServicesProvider services={kit.services}>
      <Intro session={session} media={media} onStart={onStart} />
    </ServicesProvider>,
  );
  return { onStart, media };
}

const fullSession = (over: Partial<Session> = {}) =>
  makeSession({ recording: { mode: "full", sources: ["camera"], retention_days: 30 }, recording_consent_at: null, ...over });

/** 누르고, 이어지는 약속(동의 저장·카메라 권한)을 끝낸다. */
async function click(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
    await Promise.resolve();
  });
  await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
}

const NOTICE_TITLE = "이 응시는 영상으로 기록돼요";
const HELP_LINE = "녹화가 어려우면 교수님께 대면 응시를 요청하세요";

beforeEach(() => {
  // jsdom에는 캔버스가 없다. 이 테스트가 보는 것이 아니므로 그리지 않게 둔다.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => void vi.restoreAllMocks());

describe("안내 화면: 녹화 안내와 동의", () => {
  it("전체 녹화 과제에서 동의 전에는 녹화 안내 카드가 뜨고, 마이크 켜기·시작 버튼이 없어 시작할 수 없다", () => {
    const kit = fakeRecordingServices();
    const { onStart } = renderIntro(kit, fullSession(), fakeMedia({ status: "ready" }));

    expect(screen.getByRole("heading", { name: NOTICE_TITLE })).toBeInTheDocument();
    expect(screen.getByText("카메라와 목소리를 응시하는 동안 녹화해요")).toBeInTheDocument();
    expect(screen.getByText("교수님만 볼 수 있어요")).toBeInTheDocument();
    expect(screen.getByText("응시가 끝나고 30일 뒤 자동으로 지워져요")).toBeInTheDocument();
    expect(screen.queryByText("공유한 화면도 함께 녹화해요")).not.toBeInTheDocument();
    expect(screen.getByText(HELP_LINE)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "동의하고 계속하기" })).toBeEnabled();

    expect(screen.queryByRole("button", { name: "마이크 켜기" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "연습 질문으로 시작하기" })).not.toBeInTheDocument();
    expect(onStart).not.toHaveBeenCalled();
    expect(kit.requestCount()).toBe(0);
    expect(kit.media.openRecordingCamera).not.toHaveBeenCalled();
  });

  it("화면도 녹화하는 과제면 그 줄이 더 보이고, 보관 기간은 과제에 정한 날짜로 나온다", () => {
    const kit = fakeRecordingServices();
    renderIntro(kit, fullSession({ exam_mode: "pc_side_camera", recording: { mode: "full", sources: ["camera", "screen"], retention_days: 90 } }));
    expect(screen.getByText("공유한 화면도 함께 녹화해요")).toBeInTheDocument();
    expect(screen.getByText("응시가 끝나고 90일 뒤 자동으로 지워져요")).toBeInTheDocument();
  });

  it("동의하고 계속하기를 누르면 동의를 서버에 남기고 카메라 권한을 받은 뒤, 지금까지와 같은 마이크 켜기로 넘어간다", async () => {
    const kit = fakeRecordingServices();
    const { media } = renderIntro(kit, fullSession());
    await click("동의하고 계속하기");

    expect(kit.api.consentRecording).toHaveBeenCalledTimes(1);
    expect(kit.api.consentRecording).toHaveBeenCalledWith("s1");
    expect(kit.media.openRecordingCamera).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("heading", { name: NOTICE_TITLE })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "마이크 켜기" }));
    expect(media.requestMic).toHaveBeenCalledTimes(1);
  });

  it("동의와 카메라가 끝나고 마이크가 켜져 있으면 시작할 수 있다", async () => {
    const kit = fakeRecordingServices();
    const { onStart } = renderIntro(kit, fullSession(), fakeMedia({ status: "ready" }));
    await click("동의하고 계속하기");
    fireEvent.click(screen.getByRole("button", { name: "연습 질문으로 시작하기" }));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("이미 동의한 응시(새로 고침)는 안내 카드를 건너뛰고 카메라만 다시 켠다", async () => {
    const kit = fakeRecordingServices();
    renderIntro(kit, fullSession({ recording_consent_at: "2026-11-26T10:01:12Z" }));
    expect(screen.queryByRole("heading", { name: NOTICE_TITLE })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "동의하고 계속하기" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "마이크 켜기" })).not.toBeInTheDocument();

    await click("카메라 켜기");
    expect(kit.api.consentRecording).not.toHaveBeenCalled();
    expect(kit.media.openRecordingCamera).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "마이크 켜기" })).toBeInTheDocument();
  });

  it("카메라 권한을 거부하면 이유와 다시 시도 버튼을 보여 주고, 시작할 수 없다", async () => {
    const kit = fakeRecordingServices();
    kit.media.openRecordingCamera.mockRejectedValueOnce(new DOMException("거부", "NotAllowedError"));
    const { onStart } = renderIntro(kit, fullSession(), fakeMedia({ status: "ready" }));
    await click("동의하고 계속하기");

    expect(screen.getByRole("alert")).toHaveTextContent("카메라를 켤 수 없어요. 브라우저 설정에서 허용한 뒤 다시 시도해 주세요.");
    expect(screen.queryByRole("button", { name: "연습 질문으로 시작하기" })).not.toBeInTheDocument();
    expect(onStart).not.toHaveBeenCalled();

    await click("다시 시도");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "연습 질문으로 시작하기" })).toBeInTheDocument();
  });

  it("MediaRecorder가 없는 브라우저에서는 녹화할 수 없다고 알리고 동의 버튼을 막는다", () => {
    const kit = fakeRecordingServices({ supported: false });
    renderIntro(kit, fullSession());
    expect(screen.getByRole("alert")).toHaveTextContent("이 브라우저에서는 녹화할 수 없어요. Chrome이나 Safari 최신 버전으로 열어 주세요.");
    expect(screen.getByRole("button", { name: "동의하고 계속하기" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "마이크 켜기" })).not.toBeInTheDocument();
  });

  it("근거 사진만 남기는 과제에서는 안내 카드가 없고 지금까지처럼 마이크 켜기부터 시작한다", () => {
    const kit = fakeRecordingServices();
    renderIntro(kit, makeSession());
    expect(screen.queryByRole("heading", { name: NOTICE_TITLE })).not.toBeInTheDocument();
    expect(screen.queryByText(HELP_LINE)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "마이크 켜기" })).toBeInTheDocument();
    expect(kit.requestCount()).toBe(0);
    expect(kit.media.openRecordingCamera).not.toHaveBeenCalled();
  });

  it("녹화 문구에 감시·부정행위라는 말을 쓰지 않는다", async () => {
    const kit = fakeRecordingServices();
    kit.media.openRecordingCamera.mockRejectedValueOnce(new DOMException("거부", "NotAllowedError"));
    renderIntro(kit, fullSession({ recording: { mode: "full", sources: ["camera", "screen"], retention_days: 30 } }));
    expect(document.body.textContent).not.toMatch(/감시|부정행위/);
    await click("동의하고 계속하기");
    expect(document.body.textContent).not.toMatch(/감시|부정행위/);
  });
});

describe("안내 화면: 내 얼굴 미리 보기", () => {
  it("동의해서 카메라가 열리면 그 스트림을 좌우 반전 미리 보기로 보여 주고 휴대폰을 세우라고 안내한다", async () => {
    const kit = fakeRecordingServices();
    renderIntro(kit, fullSession(), fakeMedia({ status: "ready" }));
    expect(screen.queryByLabelText("내 얼굴 미리 보기")).not.toBeInTheDocument();

    await click("동의하고 계속하기");
    const video = screen.getByLabelText("내 얼굴 미리 보기") as HTMLVideoElement;
    expect(video.tagName).toBe("VIDEO");
    expect(video.srcObject).toBe(kit.camera.stream);
    expect(video.muted).toBe(true);
    expect(video).toHaveAttribute("playsinline");
    expect(screen.getByText("얼굴이 이 안에 보이게 휴대폰을 세워 주세요.")).toBeInTheDocument();
  });

  it("PC + 측면 휴대폰에서 전체 녹화를 켠 과제는 앉은 자리를 안내한다", async () => {
    const kit = fakeRecordingServices();
    renderIntro(kit, fullSession({ exam_mode: "pc_side_camera" }), fakeMedia({ status: "ready" }));
    await click("동의하고 계속하기");
    expect(screen.getByText("얼굴이 이 안에 보이게 앉아 주세요.")).toBeInTheDocument();
  });

  it("카메라를 거부하면 미리 보기가 없다", async () => {
    const kit = fakeRecordingServices();
    kit.media.openRecordingCamera.mockRejectedValueOnce(new DOMException("거부", "NotAllowedError"));
    renderIntro(kit, fullSession(), fakeMedia({ status: "ready" }));
    await click("동의하고 계속하기");
    expect(screen.queryByLabelText("내 얼굴 미리 보기")).not.toBeInTheDocument();
  });

  it("근거 사진만 남기는 과제에는 미리 보기가 없다", () => {
    const kit = fakeRecordingServices();
    renderIntro(kit, makeSession(), fakeMedia({ status: "ready" }));
    expect(screen.queryByLabelText("내 얼굴 미리 보기")).not.toBeInTheDocument();
    expect(document.querySelector("video")).toBeNull();
  });

  it("화면을 녹화하지 않는 과제의 녹화 안내에는 '화면'이라는 말이 없다", () => {
    const kit = fakeRecordingServices();
    renderIntro(kit, fullSession());
    const notice = screen.getByRole("heading", { name: NOTICE_TITLE }).closest("section")!;
    expect(notice.textContent).not.toMatch(/화면/);
  });
});

describe("응시 화면 위쪽의 녹화 표시", () => {
  it("녹화 중이면 녹화 중, 올리기가 밀리면 늦어지고 있다고 알리고, 꺼져 있으면 아무것도 그리지 않는다", () => {
    const { rerender, container } = render(<RecordingPill indicator="recording" />);
    expect(screen.getByRole("status")).toHaveTextContent("녹화 중");
    rerender(<RecordingPill indicator="delayed" />);
    expect(screen.getByRole("status")).toHaveTextContent("녹화 전송이 늦어지고 있어요");
    rerender(<RecordingPill indicator="off" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("완료 화면: 교수님께 전달된 것", () => {
  const sentList = () => screen.getByRole("heading", { name: "전달된 것" }).parentElement!;
  const notSentList = () => screen.getByRole("heading", { name: "전달되지 않은 것" }).parentElement!;

  it("전체 녹화로 응시했으면 전달된 것에 응시 영상이 들어가고, 연속 영상이 남지 않는다는 말은 뺀다", () => {
    render(<DoneScreen examMode="pc_side_camera" answered={2} material="pages" recorded />);
    expect(sentList()).toHaveTextContent("응시 영상(카메라·목소리)");
    expect(notSentList()).not.toHaveTextContent("연속 영상");
  });

  it("근거 사진만 남기는 과제의 완료 화면은 지금까지와 같다", () => {
    render(<DoneScreen examMode="pc_side_camera" answered={2} material="pages" />);
    expect(sentList()).not.toHaveTextContent("응시 영상");
    expect(notSentList()).toHaveTextContent("연속 영상(사진만 몇 초 간격으로 남아요)");
  });

  it("전체 녹화로 응시했고 영상을 마저 보내는 동안에는 창을 열어 두라고 하고, 끝나면 닫아도 된다고 한다", () => {
    const { rerender } = render(<DoneScreen examMode="pc_side_camera" answered={2} material="pages" recorded closing="sending" />);
    const lead = screen.getByText(/질문 2개에 모두 답했어요/);
    expect(lead).toHaveTextContent("질문 2개에 모두 답했어요. 영상을 마저 보내고 있어요. 잠깐만 이 창을 열어 두세요.");
    expect(lead).not.toHaveTextContent("닫아도 돼요");
    expect(lead).toHaveAttribute("aria-live", "polite");

    rerender(<DoneScreen examMode="pc_side_camera" answered={2} material="pages" recorded closing="done" />);
    // 같은 문단 안에서 글자만 바뀐다.
    expect(screen.getByText(/질문 2개에 모두 답했어요/)).toBe(lead);
    expect(lead).toHaveTextContent("질문 2개에 모두 답했어요. 이 창은 닫아도 돼요.");
    expect(lead).not.toHaveTextContent("열어 두세요");
  });

  it("근거 사진만 남기는 과제의 완료 화면은 끝 처리 값이 무엇이든 처음부터 닫아도 된다고 한다", () => {
    render(<DoneScreen examMode="pc_side_camera" answered={2} material="pages" closing="sending" />);
    const lead = screen.getByText(/질문 2개에 모두 답했어요/);
    expect(lead.textContent).toBe("질문 2개에 모두 답했어요. 이 창은 닫아도 돼요.");
    expect(lead).not.toHaveAttribute("aria-live");
    expect(document.body.textContent).not.toContain("열어 두세요");
  });
});
