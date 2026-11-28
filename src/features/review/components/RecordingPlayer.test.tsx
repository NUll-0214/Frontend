import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { SessionRecordings } from "@/domain/types";
import type { ExplainApi } from "@/services/api/ExplainApi";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import { RecordingPlayer, formatRetentionDate, type RecordingJump } from "./RecordingPlayer";
import { mockVideo, recItem, recMarker, recordings } from "./recordingTestKit";

let media: ReturnType<typeof mockVideo>;
let client: QueryClient | null = null;
beforeEach(() => {
  media = mockVideo();
});
afterEach(() => {
  client?.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function fakeApi(data: SessionRecordings | (() => Promise<SessionRecordings>)) {
  return {
    getRecordings: vi.fn(typeof data === "function" ? data : async () => data),
    deleteRecordings: vi.fn(async (_sessionId: string) => undefined),
    assetUrl: vi.fn((path: string) => `http://api.test${path}`),
  };
}

function show(api: ReturnType<typeof fakeApi>, jump: RecordingJump | null = null) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onClose = vi.fn();
  const onGone = vi.fn();
  const view = render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={{ api: api as unknown as ExplainApi } as Services}>
        <RecordingPlayer sessionId="s1" placement="inline" jump={jump} onClose={onClose} onGone={onGone} />
      </ServicesProvider>
    </QueryClientProvider>,
  );
  return { ...view, onClose, onGone };
}

const video = () => screen.getByLabelText(/영상$/, { selector: "video" }) as HTMLVideoElement;
const ready = async () => waitFor(() => video());
const row = (name: RegExp) => within(screen.getByRole("list", { name: "지점 목록" })).getByRole("button", { name });

describe("RecordingPlayer — 영상", () => {
  it("영상 하나를 조작 막대와 함께 보여 주고 스스로 재생하지 않는다", async () => {
    const api = fakeApi(recordings());
    show(api);
    const v = await ready();
    expect(document.querySelectorAll("video")).toHaveLength(1);
    expect(v).toHaveAttribute("controls");
    expect(v).toHaveAttribute("preload", "metadata");
    expect(v).toHaveAttribute("playsinline");
    expect(v).not.toHaveAttribute("autoplay");
    expect(media.play).not.toHaveBeenCalled();
    expect(v.currentTime).toBe(0);
  });

  it("영상 주소는 assetUrl을 거친다", async () => {
    const api = fakeApi(recordings());
    show(api);
    expect(await ready()).toHaveAttribute("src", "http://api.test/api/sessions/s1/recordings/camera/media?v=1");
    expect(api.assetUrl).toHaveBeenCalledWith("/api/sessions/s1/recordings/camera/media?v=1");
  });

  it("내려받는 길을 만들지 않는다", async () => {
    show(fakeApi(recordings()));
    const v = await ready();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.queryByText(/내려받|다운로드/)).not.toBeInTheDocument();
    expect(v).toHaveAttribute("controlslist", "nodownload");
  });

  it("영상이 불러와지지 않으면 알리고, 다시 시도하면 다시 불러온다", async () => {
    show(fakeApi(recordings()));
    const v = await ready();
    fireEvent.error(v);
    expect(screen.getByText("영상을 불러오지 못했어요.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(media.load).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("영상을 불러오지 못했어요.")).not.toBeInTheDocument();
  });

  it("어두운 영상 자리의 다시 시도 버튼은 흰 바탕 위에 글자색을 따로 받는다(흰 글자를 물려받지 않는다)", async () => {
    show(fakeApi(recordings()));
    fireEvent.error(await ready());
    expect(screen.getByRole("button", { name: "다시 시도" }).className).toMatch(/retry/);
    const css = readFileSync("src/features/review/components/recordingPlayer.module.css", "utf8");
    // 영상 자리의 글은 흰색이고, 그 안의 흰 버튼은 본문 글자색으로 되돌린다
    expect(css).toMatch(/\.stageNote \{[^}]*color: #fff;/);
    expect(css).toMatch(/\.stageNote \.retry \{\s*color: var\(--text\);\s*\}/);
  });

  it("영상 정보를 받지 못해도 같은 말과 다시 시도를 준다", async () => {
    let fail = true;
    const api = fakeApi(async () => {
      if (fail) throw new Error("연결 끊김");
      return recordings();
    });
    show(api);
    expect(await screen.findByText("영상을 불러오지 못했어요.")).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    await ready();
    expect(api.getRecordings).toHaveBeenCalledTimes(2);
  });
});

describe("RecordingPlayer — 지점 목록", () => {
  it("시간순으로 시각과 label을 보여 준다", async () => {
    show(fakeApi(recordings()));
    await ready();
    const rows = within(screen.getByRole("list", { name: "지점 목록" })).getAllByRole("button");
    expect(rows.map((r) => r.textContent)).toEqual([
      "0:12질문 1",
      "0:25꼬리질문",
      "0:31화면을 벗어남답하는 동안 4초 동안 다른 창을 봤어요.",
      "0:40질문 2",
      "0:50손으로 답하기",
    ]);
  });

  it("신호 줄에만 detail을 한 줄 더 보여 준다", async () => {
    show(fakeApi(recordings()));
    await ready();
    expect(within(row(/화면을 벗어남/)).getByText("답하는 동안 4초 동안 다른 창을 봤어요.")).toBeInTheDocument();
    expect(screen.queryByText("꼬리질문의 속 설명")).not.toBeInTheDocument();
  });

  it("신호 지점에 결론을 덧붙이지 않는다(서버가 준 글만)", async () => {
    const { container } = show(fakeApi(recordings()));
    await ready();
    expect(container.textContent).not.toMatch(/의심|부정행위|커닝/);
  });

  it("줄을 누르면 그 위치로 가고 재생한다", async () => {
    show(fakeApi(recordings()));
    const v = await ready();
    await userEvent.click(row(/질문 2/));
    expect(v.currentTime).toBe(40);
    expect(media.play).toHaveBeenCalledTimes(1);
  });

  it("지금 위치에 해당하는 줄을 강조한다", async () => {
    show(fakeApi(recordings()));
    const v = await ready();
    expect(screen.getByRole("list", { name: "지점 목록" }).querySelector("[aria-current]")).toBeNull();
    v.currentTime = 33;
    fireEvent.timeUpdate(v);
    expect(row(/화면을 벗어남/)).toHaveAttribute("aria-current", "true");
    expect(row(/질문 1/)).not.toHaveAttribute("aria-current");
    v.currentTime = 41;
    fireEvent.timeUpdate(v);
    expect(row(/질문 2/)).toHaveAttribute("aria-current", "true");
    expect(row(/화면을 벗어남/)).not.toHaveAttribute("aria-current");
  });

  it("영상에 없는 지점은 목록에 흐리게 남기고 누를 수 없다", async () => {
    show(
      fakeApi(
        recordings({
          markers: [
            recMarker(12_000, { label: "질문 1" }),
            recMarker(70_000, { label: "질문 2" }),
            recMarker(5_000, { label: "시작 전", source_offset_ms: { camera: -3_000 } }),
          ],
        }),
      ),
    );
    await ready();
    expect(row(/질문 1/)).toBeEnabled();
    expect(row(/질문 2/)).toBeDisabled();
    expect(row(/시작 전/)).toBeDisabled();
    expect(row(/질문 2/)).toHaveTextContent("영상에 없는 지점");
  });
});

describe("RecordingPlayer — 지점 눈금", () => {
  const ticks = () => within(screen.getByRole("group", { name: "지점 눈금" })).getAllByRole("button");

  it("지점을 영상 길이에 대한 위치에 찍고, 종류를 모양으로 나눈다", async () => {
    show(fakeApi(recordings()));
    await ready();
    expect(ticks().map((t) => [t.getAttribute("data-kind"), Math.round(parseFloat(t.style.left) * 10) / 10])).toEqual([
      ["question", 20],
      ["follow_up", 41.7],
      ["signal", 51.7],
      ["question", 66.7],
      ["tap", 83.3],
    ]);
  });

  it("신호 눈금을 누르면 그 순간으로 간다(재생은 시키지 않는다)", async () => {
    show(fakeApi(recordings()));
    const v = await ready();
    await userEvent.click(within(screen.getByRole("group", { name: "지점 눈금" })).getByRole("button", { name: "0:31 화면을 벗어남" }));
    expect(v.currentTime).toBe(31);
    expect(media.play).not.toHaveBeenCalled();
  });

  it("영상 밖 지점은 눈금에서 뺀다", async () => {
    show(fakeApi(recordings({ markers: [recMarker(12_000), recMarker(70_000), recMarker(5_000, { source_offset_ms: { camera: -1 } })] })));
    await ready();
    expect(ticks()).toHaveLength(1);
  });

  it("영상 길이를 모르면 목록만 보여 주고, 영상이 길이를 알려 주면 눈금을 그린다", async () => {
    show(fakeApi(recordings({ items: [recItem("camera", { duration_ms: null })] })));
    const v = await ready();
    expect(screen.queryByRole("group", { name: "지점 눈금" })).not.toBeInTheDocument();
    expect(row(/질문 2/)).toBeEnabled();
    Object.defineProperty(v, "duration", { configurable: true, value: 100 });
    fireEvent.loadedMetadata(v);
    expect(ticks()[0]!.style.left).toBe("12%");
  });
});

describe("RecordingPlayer — 카메라·화면 탭", () => {
  const both = () =>
    recordings({
      items: [recItem("camera"), recItem("screen", { started_at: "2026-11-26T10:01:24Z" })],
      markers: [recMarker(12_000, { label: "질문 1", source_offset_ms: { camera: 12_000, screen: 8_000 } })],
    });

  it("영상이 하나면 탭이 없다", async () => {
    show(fakeApi(recordings()));
    await ready();
    expect(screen.queryByRole("group", { name: "영상 고르기" })).not.toBeInTheDocument();
  });

  it("탭을 바꾸면 같은 영상 자리에서 주소만 바뀌고 같은 시각으로 맞춘다", async () => {
    show(fakeApi(both()));
    const v = await ready();
    v.currentTime = 20;
    await userEvent.click(screen.getByRole("button", { name: "화면" }));
    expect(screen.getByRole("button", { name: "화면" })).toHaveAttribute("aria-pressed", "true");
    expect(document.querySelectorAll("video")).toHaveLength(1);
    expect(video()).toBe(v);
    expect(v).toHaveAttribute("src", "http://api.test/api/sessions/s1/recordings/screen/media?v=1");
    expect(v.currentTime).toBe(16);
    expect(row(/질문 1/)).toHaveTextContent("0:08");
    // 멈춰 있었으니 바꾼 뒤에도 재생하지 않는다
    fireEvent.loadedMetadata(v);
    expect(media.play).not.toHaveBeenCalled();
  });

  it("재생 중에 바꾸면 이어서 재생한다", async () => {
    show(fakeApi(both()));
    const v = await ready();
    await userEvent.click(row(/질문 1/));
    expect(media.play).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "화면" }));
    fireEvent.loadedMetadata(v);
    expect(v.currentTime).toBe(8);
    expect(media.play).toHaveBeenCalledTimes(2);
  });
});

describe("RecordingPlayer — 속도와 키보드", () => {
  it("속도 버튼으로 1×·1.5×·2×를 고른다", async () => {
    show(fakeApi(recordings()));
    const v = await ready();
    const speed = within(screen.getByRole("group", { name: "재생 속도" }));
    expect(speed.getAllByRole("button").map((b) => b.textContent)).toEqual(["1×", "1.5×", "2×"]);
    expect(speed.getByRole("button", { name: "1×" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(speed.getByRole("button", { name: "2×" }));
    expect(v.playbackRate).toBe(2);
    await userEvent.click(speed.getByRole("button", { name: "1.5×" }));
    expect(v.playbackRate).toBe(1.5);
  });

  it("열리면 초점이 패널에 있고, 스페이스로 재생·멈춤을 한다", async () => {
    show(fakeApi(recordings()));
    await ready();
    expect(screen.getByRole("region", { name: "응시 영상" })).toHaveFocus();
    await userEvent.keyboard(" ");
    expect(media.play).toHaveBeenCalledTimes(1);
    await userEvent.keyboard(" ");
    expect(media.pause).toHaveBeenCalledTimes(1);
  });

  it("←·→는 5초씩, [ ]는 앞·뒤 지점으로 옮긴다", async () => {
    show(fakeApi(recordings()));
    const v = await ready();
    await userEvent.keyboard("{ArrowRight}{ArrowRight}");
    expect(v.currentTime).toBe(10);
    await userEvent.keyboard("{ArrowLeft}");
    expect(v.currentTime).toBe(5);
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(v.currentTime).toBe(0);
    await userEvent.keyboard("]");
    expect(v.currentTime).toBe(12);
    await userEvent.keyboard("]");
    expect(v.currentTime).toBe(25);
    await userEvent.keyboard("[[[[");
    expect(v.currentTime).toBe(12);
    expect(media.play).not.toHaveBeenCalled();
  });

  it("패널에서 받은 ←·→·스페이스·[ ]는 바깥(리포트 단축키)으로 새지 않고, 1·2·3·J·K는 그대로 지나간다", async () => {
    const outside = vi.fn();
    const listen = (e: KeyboardEvent) => outside(e.key);
    window.addEventListener("keydown", listen);
    show(fakeApi(recordings()));
    await ready();
    await userEvent.keyboard("{ArrowRight}{ArrowLeft} [[]1jk");
    window.removeEventListener("keydown", listen);
    expect(outside.mock.calls.map((c) => c[0])).toEqual(["1", "j", "k"]);
  });

  it("초점이 패널 밖에 있으면 키를 받지 않는다", async () => {
    const { baseElement } = show(fakeApi(recordings()));
    const v = await ready();
    const other = document.createElement("button");
    baseElement.appendChild(other);
    other.focus();
    await userEvent.keyboard("{ArrowRight}]");
    expect(v.currentTime).toBe(0);
    expect(media.play).not.toHaveBeenCalled();
    other.remove();
  });

  it("버튼 위의 스페이스는 그 버튼만 누른다(재생이 같이 바뀌지 않는다)", async () => {
    show(fakeApi(recordings()));
    const v = await ready();
    screen.getByRole("button", { name: "2×" }).focus();
    await userEvent.keyboard(" ");
    expect(v.playbackRate).toBe(2);
    expect(media.play).not.toHaveBeenCalled();
  });
});

describe("RecordingPlayer — 상태별 표시", () => {
  it("아직 응시 중이면 영상 대신 안내를 보여 준다", async () => {
    show(fakeApi(recordings({ items: [recItem("camera", { status: "recording", duration_ms: null })] })));
    expect(await screen.findByText("아직 응시 중이에요. 끝나면 볼 수 있어요.")).toBeInTheDocument();
    expect(document.querySelector("video")).toBeNull();
  });

  it("아직 올라오는 중이면 5초마다 다시 불러와, 서버가 마무리하면 영상을 보여 준다", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let status: "recording" | "ready" = "recording";
    const api = fakeApi(async () => recordings({ items: [recItem("camera", status === "recording" ? { status, duration_ms: null } : { status })] }));
    show(api);
    expect(await screen.findByText("아직 응시 중이에요. 끝나면 볼 수 있어요.")).toBeInTheDocument();
    expect(api.getRecordings).toHaveBeenCalledTimes(1);
    status = "ready";
    await act(() => vi.advanceTimersByTimeAsync(5_100));
    expect(api.getRecordings).toHaveBeenCalledTimes(2);
    await ready();
    expect(screen.queryByText("아직 응시 중이에요. 끝나면 볼 수 있어요.")).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(11_000));
    expect(api.getRecordings).toHaveBeenCalledTimes(2);
    expect(media.play).not.toHaveBeenCalled();
  });

  it("정리 중이면 안내를 보여 주고 5초마다 다시 불러와, 준비되면 영상을 보여 준다", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let status: "processing" | "ready" = "processing";
    const api = fakeApi(async () => recordings({ items: [recItem("camera", { status })] }));
    show(api);
    expect(await screen.findByText("영상을 정리하고 있어요…")).toBeInTheDocument();
    expect(document.querySelector("video")).toBeNull();
    expect(api.getRecordings).toHaveBeenCalledTimes(1);
    status = "ready";
    await act(() => vi.advanceTimersByTimeAsync(5_100));
    expect(api.getRecordings).toHaveBeenCalledTimes(2);
    await ready();
    expect(screen.queryByText("영상을 정리하고 있어요…")).not.toBeInTheDocument();
    // 준비된 뒤에는 더 부르지 않는다
    await act(() => vi.advanceTimersByTimeAsync(11_000));
    expect(api.getRecordings).toHaveBeenCalledTimes(2);
    expect(media.play).not.toHaveBeenCalled();
  });

  it("정리에 실패했어도 주소가 있으면 재생을 시도한다", async () => {
    show(fakeApi(recordings({ items: [recItem("camera", { status: "failed" })] })));
    await ready();
    expect(screen.getByText("영상을 정리하지 못했어요.")).toBeInTheDocument();
  });

  it("정리에 실패했고 주소도 없으면 안내만 보여 준다", async () => {
    show(fakeApi(recordings({ items: [recItem("camera", { status: "failed", url: "" })] })));
    expect(await screen.findByText("영상을 정리하지 못했어요.")).toBeInTheDocument();
    expect(document.querySelector("video")).toBeNull();
  });

  it.each([
    ["영상이 하나도 없으면", recordings({ items: [] })],
    ["근거 사진 방식이면", recordings({ mode: "evidence" })],
  ])("%s 아무것도 그리지 않고 없다고 알린다", async (_name, data) => {
    const { container, onGone } = show(fakeApi(data));
    await waitFor(() => expect(onGone).toHaveBeenCalledTimes(1));
    expect(container).toBeEmptyDOMElement();
  });
});

describe("RecordingPlayer — 이 질문 부분 보기", () => {
  it("영상이 준비되면 그 질문이 뜬 순간으로 가고 재생한다", async () => {
    show(fakeApi(recordings()), { questionId: "q2", nonce: 1 });
    const v = await ready();
    await waitFor(() => expect(v.currentTime).toBe(40));
    expect(media.play).toHaveBeenCalledTimes(1);
  });

  it("그 질문의 지점이 영상에 없으면 그렇다고 알린다", async () => {
    show(fakeApi(recordings()), { questionId: "q9", nonce: 1 });
    const v = await ready();
    expect(await screen.findByText("이 질문이 뜬 순간은 영상에 없어요.")).toBeInTheDocument();
    expect(v.currentTime).toBe(0);
    expect(media.play).not.toHaveBeenCalled();
  });
});

describe("RecordingPlayer — 보관과 지우기", () => {
  it("교수님만 본다는 것과 자동으로 지워지는 날을 적는다", async () => {
    show(fakeApi(recordings()));
    await ready();
    expect(formatRetentionDate("2026-12-26T03:00:00Z")).toBe("12월 26일");
    expect(screen.getByText(`교수님만 볼 수 있어요. ${formatRetentionDate("2026-12-26T10:12:40Z")}에 자동으로 지워져요.`)).toBeInTheDocument();
  });

  it("지우는 날을 모르면 날짜 문장을 빼고 적는다", async () => {
    show(fakeApi(recordings({ retention_until: null })));
    await ready();
    expect(screen.getByText("교수님만 볼 수 있어요.")).toBeInTheDocument();
  });

  it("지금 지우기는 화면 안에서 먼저 묻고, 취소하면 그대로 둔다", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const api = fakeApi(recordings());
    const { onGone } = show(api);
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "지금 지우기" }));
    expect(screen.getByText("이 응시의 영상을 지울까요? 되돌릴 수 없어요.")).toBeInTheDocument();
    expect(api.deleteRecordings).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByText("이 응시의 영상을 지울까요? 되돌릴 수 없어요.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "지금 지우기" })).toBeInTheDocument();
    expect(api.deleteRecordings).not.toHaveBeenCalled();
    expect(onGone).not.toHaveBeenCalled();
  });

  it("지우기를 누르면 서버에서 지우고 사라졌다고 알린다", async () => {
    const api = fakeApi(recordings());
    const { onGone } = show(api);
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "지금 지우기" }));
    await userEvent.click(screen.getByRole("button", { name: "지우기" }));
    await waitFor(() => expect(onGone).toHaveBeenCalledTimes(1));
    expect(api.deleteRecordings).toHaveBeenCalledWith("s1");
  });

  it("지우지 못하면 알리고 영상은 그대로 둔다", async () => {
    const api = fakeApi(recordings());
    api.deleteRecordings.mockRejectedValueOnce(new Error("연결 끊김"));
    const { onGone } = show(api);
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "지금 지우기" }));
    await userEvent.click(screen.getByRole("button", { name: "지우기" }));
    expect(await screen.findByText("영상을 지우지 못했어요. 다시 눌러 주세요.")).toBeInTheDocument();
    expect(onGone).not.toHaveBeenCalled();
    expect(video()).toBeInTheDocument();
  });

  it("닫기를 누르면 닫아 달라고 알린다", async () => {
    const { onClose } = show(fakeApi(recordings()));
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
