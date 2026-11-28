import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import type { Report, ReportAttempt, ReportItem, ReportTurn, SessionRecordings, SubmissionBody } from "@/domain/types";
import type { JudgmentNote } from "@/domain/basis";
import type { ExplainApi } from "@/services/api/ExplainApi";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import { ReviewPage } from "./ReviewPage";
import { mockVideo, recordings } from "./components/recordingTestKit";

// ── 가짜 데이터 ─────────────────────────────────────────
const attempt = (transcript: string, over: Partial<ReportAttempt> = {}): ReportAttempt => ({
  number: 1,
  transcript,
  duration_sec: 8,
  channel: "voice",
  recorded_at: "2026-11-26T10:01:00Z",
  audio_url: null,
  label: null,
  is_counted: true,
  timeline: { shown_at_ms: 0, record_started_ms: 0, speech_onset_ms: 2000, speech_segments: [[2000, 8000]], end_ms: 8000, visibility_events: [], interjections_shown: [] },
  ...over,
});
const turns = (id: string): ReportTurn[] => [
  { id: `${id}-t1`, kind: "main", prompt: `${id} 본 질문`, reason: null, time_limit_sec: 90, attempts: [attempt("수액 속도는 체중으로 정했어요. 그래서 시간당 양이 나와요.", { audio_url: `/api/a/${id}-t1` })] },
  { id: `${id}-t2`, kind: "follow_up", prompt: `${id} 꼬리질문`, reason: "본 답을 더 구체적으로 확인", time_limit_sec: 60, attempts: [attempt("어… 잘 모르겠어요. 다시 볼게요.", { audio_url: `/api/a/${id}-t2` })] },
];

const item = (id: string, order: number, over: Partial<ReportItem> = {}): ReportItem => ({
  question_id: id,
  order,
  question: `질문 ${order}의 물음`,
  topic: `주제 ${order}`,
  intent: "의도",
  anchor: { kind: "document", page: 1, paragraph: order, label: `문단 ${order}`, excerpt: `문단 ${order}의 글` },
  verdict: "partial",
  verdict_label_ko: "부분 이해",
  professor_verdict: null,
  professor_verdict_label_ko: null,
  summary: `요약 ${order}`,
  evidence_quotes: ["수액 속도는 체중으로 정했어요."],
  concepts_explained: ["체중으로 속도 정하기"],
  concepts_missing: ["주입 펌프 확인"],
  main_coverage: 0.5,
  follow_up_coverage: 0,
  transcript: "",
  answer_audio_url: null,
  answer_duration_sec: 0,
  turns: turns(id),
  tap: { prompt: "", time_limit_sec: 20, choice_kind: "paragraph", choices: [], correct: [], done: false, selected: null, elapsed_ms: null, is_correct: null, timed_out: null },
  interjections: [],
  signals: [],
  goal_index: null,
  goal: null,
  lens: null,
  criterion: { index: 0, title: "수액 속도를 계산한다", levels: { understood: "근거까지 말한다", partial: "근거를 대지 못한다", not_explained: "일반론만 말한다" } },
  evidence: [],
  review_flags: [],
  summary_flags: [],
  edits: [],
  ...over,
});

const report = (over: Partial<Report> = {}): Report => ({
  session_id: "s1",
  assignment_id: null,
  student_name: "김하늘",
  submission: { title: "수액 속도 보고서", source_kind: "sample", source_label: "예시", material: "document" },
  created_at: "2026-11-26T10:00:00Z",
  completed_at: "2026-11-26T10:12:40Z",
  overall: { understood: 0, partial: 2, not_explained: 0 },
  reviewed_count: 0,
  integrity: { needs_check: false, label: null, reasons: [] },
  face_check: null,
  exam_mode: "voice_only",
  session_signals: [],
  items: [item("q1", 1), item("q2", 2)],
  disclaimer: "AI는 근거만 제시합니다. 최종 판단은 교수님이 합니다.",
  recordings_available: false,
  ...over,
});

const BODY: SubmissionBody = {
  title: "수액 속도 보고서",
  material: "document",
  pages: [{ page: 1, paragraphs: [{ paragraph: 1, text: "문단 1의 글" }, { paragraph: 2, text: "문단 2의 글" }] }],
  files: [],
  sheets: [],
};

function fakeApi(start: Report, rec: SessionRecordings = recordings(), body: SubmissionBody | null = null) {
  // 저장한 판단은 다음 리포트 조회에 실린다(서버처럼)
  let r = start;
  const known = {
    getReport: vi.fn(async () => r),
    listSessions: vi.fn(async () => []),
    getSubmission: vi.fn(async () => {
      if (!body) throw new Error("본문 없음");
      return body;
    }),
    getRecordings: vi.fn(async () => rec),
    deleteRecordings: vi.fn(async (_sessionId: string) => undefined),
    judgeWithNote: vi.fn(async (_sessionId: string, questionId: string, note: JudgmentNote) => {
      r = {
        ...r,
        items: r.items.map((i) =>
          i.question_id === questionId ? { ...i, professor_verdict: note.verdict, professor_adjust: note.verdict ? (note.adjust ?? 0) : null, professor_comment: note.verdict ? (note.comment ?? null) : null } : i,
        ),
      };
      return {};
    }),
    assetUrl: vi.fn((path: string) => `http://api.test${path}`),
  };
  // 이 화면이 쓰지 않는 나머지(프로필 등)는 실패로 둔다
  const rest = new Proxy(known, { get: (t, k) => (k in t ? t[k as keyof typeof t] : async () => Promise.reject(new Error("없음"))) });
  return { known, api: rest as unknown as ExplainApi };
}

function setWide(wide: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("reduce") ? false : wide,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

let media: ReturnType<typeof mockVideo>;
let client: QueryClient | null = null;
const originalMatchMedia = window.matchMedia;
beforeEach(() => {
  media = mockVideo();
  setWide(false);
});
afterEach(() => {
  client?.clear();
  window.matchMedia = originalMatchMedia;
  vi.restoreAllMocks();
});

async function open(r: Report, rec?: SessionRecordings, body: SubmissionBody | null = null, search = "") {
  const fake = fakeApi(r, rec, body);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={{ api: fake.api } as Services}>
        <MemoryRouter initialEntries={[`/review/${r.session_id}${search}`]}>
          <Routes>
            <Route path="/review/:sessionId" element={<ReviewPage />} />
          </Routes>
        </MemoryRouter>
      </ServicesProvider>
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { level: 1, name: r.student_name });
  return { ...view, ...fake.known };
}

const answerCard = () => screen.getByRole("region", { name: "학생의 답" });
const whyCard = () => screen.getByRole("region", { name: "AI 제안과 이유" });
const bigPanel = () => screen.queryByRole("region", { name: "응시 영상" });
const expandButton = () => screen.queryByRole("button", { name: "크게 보기" });
const smallVideo = () => within(answerCard()).queryByLabelText(/영상$/, { selector: "video" }) as HTMLVideoElement | null;
const selectedTab = () => within(screen.getByRole("tablist", { name: "질문" })).getByRole("tab", { selected: true });
const commentBox = () => screen.getByRole("textbox", { name: "학생에게 보낼 한마디" });

describe("ReviewPage — 판단 칸 한 줄기(탭 없음)", () => {
  it("AI 제안의 이유·학생의 답·판단 줄이 탭을 누르지 않고 한꺼번에 보인다", async () => {
    await open(report());
    expect(screen.queryByRole("tablist", { name: "볼 것" })).not.toBeInTheDocument();
    expect(within(whyCard()).getByText("AI 제안")).toBeInTheDocument();
    expect(within(whyCard()).getByText("요약 1")).toBeInTheDocument();
    expect(within(answerCard()).getByText("수액 속도는 체중으로 정했어요.")).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "질문 1 교수 판단" })).toBeInTheDocument();
    expect(screen.getByText("AI는 근거만 제시합니다. 최종 판단은 교수님이 합니다.")).toBeInTheDocument();
  });

  it("basis가 없으면 개념·근거 구절로 이유를 채운다: 빠진 것, 꼬리질문에 답하지 못함, 말한 것과 인용, 중립 막대", async () => {
    await open(report());
    const why = whyCard();
    expect(within(why).getByText("교수님이 정한 ‘부분 이해’")).toBeInTheDocument();
    expect(within(why).getByText("근거를 대지 못한다")).toBeInTheDocument();
    expect(within(why).getByText("물었지만 말하지 않음 · 주입 펌프 확인")).toBeInTheDocument();
    expect(within(why).getByText("꼬리질문에 답하지 못함")).toBeInTheDocument();
    expect(within(why).getByText("“어… 잘 모르겠어요.”")).toBeInTheDocument();
    expect(within(why).getByText("체중으로 속도 정하기")).toBeInTheDocument();
    expect(within(why).getByText("“수액 속도는 체중으로 정했어요.”")).toBeInTheDocument();
    expect(within(why).getByText("본 답 1개")).toBeInTheDocument();
    expect(within(why).getByText("꼬리 답 0개")).toBeInTheDocument();
  });

  it("basis가 있으면 물은 구절과 묻지 않은 내용(참고)까지 보인다. 이해함이라 이유가 없으면 '빠진 내용이 없어요.'", async () => {
    const withBasis = item("q1", 1, {
      follow_up_coverage: 0.5,
      basis: {
        level: "partial",
        level_sentence: "근거를 대지 못한다",
        said: [{ concept: "체중으로 속도 정하기", quote: "수액 속도는 체중으로 정했어요.", turn_id: "q1-t1" }],
        missing: [{ concept: "주입 펌프 확인", asked_quote: "q1 본 질문", asked_turn_id: "q1-t1" }],
        unasked: ["가족 교육"],
      },
    });
    await open(report({ items: [withBasis, item("q2", 2, { verdict: "understood", concepts_missing: [], follow_up_coverage: 1 })] }));
    expect(within(whyCard()).getByText("물은 곳: “q1 본 질문”")).toBeInTheDocument();
    expect(within(whyCard()).getByText("가족 교육")).toBeInTheDocument();
    expect(within(whyCard()).queryByText("꼬리질문에 답하지 못함")).not.toBeInTheDocument();
    await userEvent.keyboard("{ArrowRight}");
    expect(within(whyCard()).getByText("빠진 내용이 없어요.")).toBeInTheDocument();
  });

  it("?q=로 들어오면 그 질문이 열린다", async () => {
    await open(report(), undefined, null, "?q=q2");
    expect(selectedTab()).toHaveTextContent("질문 2");
  });
});

describe("ReviewPage — 영상이 없는 응시", () => {
  it("소리만으로 듣고, '이 과제는 영상을 남기지 않았어요'를 작게 알리며 영상 정보를 부르지 않는다", async () => {
    const api = await open(report());
    expect(within(answerCard()).getByRole("button", { name: "녹음 듣기" })).toBeEnabled();
    expect(within(answerCard()).getByText("이 과제는 영상을 남기지 않았어요.")).toBeInTheDocument();
    expect(within(answerCard()).queryByRole("group", { name: "보는 방식" })).not.toBeInTheDocument();
    expect(expandButton()).not.toBeInTheDocument();
    expect(document.querySelector("video")).toBeNull();
    expect(api.getRecordings).not.toHaveBeenCalled();
  });

  it("답의 ▶ 시각을 누르면 그 턴의 녹음을 그 자리부터 튼다", async () => {
    await open(report());
    await userEvent.click(within(answerCard()).getByRole("button", { name: /^꼬리 답: / }));
    const audio = answerCard().querySelector("audio")!;
    expect(audio.getAttribute("src")).toBe("http://api.test/api/a/q1-t2");
    expect(audio.currentTime).toBe(2);
    expect(media.play).toHaveBeenCalled();
  });

  it("넓은 화면에서도 종이와 판단 칸이 함께 있다", async () => {
    setWide(true);
    await open(report(), undefined, BODY);
    expect(await screen.findByLabelText("김하늘님이 낸 과제. 깃발을 누르면 그 질문으로 가요.")).toBeInTheDocument();
    expect(answerCard()).toBeInTheDocument();
    expect(expandButton()).not.toBeInTheDocument();
  });
});

describe("ReviewPage — 영상이 있는 응시", () => {
  it("판단 칸 안에 정면 영상이 바로 보이고, 이 질문이 시작한 자리에서 기다린다(스스로 재생하지 않음)", async () => {
    const api = await open(report({ recordings_available: true }));
    await waitFor(() => expect(smallVideo()).not.toBeNull());
    expect(api.getRecordings).toHaveBeenCalledWith("s1");
    expect(within(answerCard()).getByRole("button", { name: "정면 영상" })).toHaveAttribute("aria-pressed", "true");
    expect(smallVideo()!.currentTime).toBe(12);
    expect(media.play).not.toHaveBeenCalled();
  });

  it("인용·답의 시각 칩을 누르면 영상이 그 턴의 자리로 간다", async () => {
    await open(report({ recordings_available: true }));
    await waitFor(() => expect(smallVideo()).not.toBeNull());
    // 꼬리질문 지점(25초) + 말 시작(2초)
    await userEvent.click(within(answerCard()).getByRole("button", { name: /^꼬리 답: / }));
    expect(smallVideo()!.currentTime).toBe(27);
    expect(media.play).toHaveBeenCalled();
    // 말한 것의 인용 칩: 본 답의 첫 문장 → 본 질문 지점(12초) + 말 시작(2초)
    await userEvent.click(within(whyCard()).getByRole("button", { name: /^체중으로 속도 정하기: / }));
    expect(smallVideo()!.currentTime).toBe(14);
  });

  it("소리만을 고르면 영상 대신 녹음 재생 단추가 보인다", async () => {
    await open(report({ recordings_available: true }));
    await waitFor(() => expect(smallVideo()).not.toBeNull());
    await userEvent.click(within(answerCard()).getByRole("button", { name: "소리만" }));
    expect(smallVideo()).toBeNull();
    expect(within(answerCard()).getByRole("button", { name: "녹음 듣기" })).toBeInTheDocument();
  });

  it("확인 신호: 사실 문장과 시각 칩, 시간 줄의 주황 점. 누르면 그 장면으로 간다", async () => {
    const sig = { code: "stall_after_interjection", label_ko: "끼어들기 질문 뒤 긴 멈춤", detail_ko: "8.5초 멈춤", weight: 1, turn_id: "q1-t1", at_ms: null };
    const tap = { code: "tap_miss", label_ko: "말한 위치를 화면에서 짚지 못함", detail_ko: "다른 위치를 고름", weight: 1, turn_id: null, at_ms: null };
    await open(report({ recordings_available: true, items: [item("q1", 1, { signals: [sig, tap] }), item("q2", 2)] }));
    await waitFor(() => expect(smallVideo()).not.toBeNull());
    const card = screen.getByRole("region", { name: "확인 신호" });
    expect(within(card).getByText("관찰된 사실만 적어요. 판단과는 따로, 직접 만나 확인해 보세요.")).toBeInTheDocument();
    expect(within(card).getByText("말한 위치를 화면에서 짚지 못함")).toBeInTheDocument();
    // 턴 신호: 본 답의 말 시작(14초)
    await userEvent.click(within(card).getByRole("button", { name: /^끼어들기 질문 뒤 긴 멈춤: / }));
    expect(smallVideo()!.currentTime).toBe(14);
    // 시간 줄의 점
    expect(within(answerCard()).getByRole("button", { name: "0:14 끼어들기 질문 뒤 긴 멈춤" })).toBeInTheDocument();
  });

  it("크게 보기는 넓은 화면에서 종이 자리에 열리고, 닫으면 종이와 초점이 돌아온다", async () => {
    setWide(true);
    await open(report({ recordings_available: true }), undefined, BODY);
    const paperLabel = "김하늘님이 낸 과제. 깃발을 누르면 그 질문으로 가요.";
    expect(await screen.findByLabelText(paperLabel)).toBeInTheDocument();
    await waitFor(() => expect(expandButton()).not.toBeNull());
    await userEvent.click(expandButton()!);
    expect(bigPanel()).toBeInTheDocument();
    expect(screen.queryByLabelText(paperLabel)).not.toBeInTheDocument();
    await userEvent.click(within(bigPanel()!).getByRole("button", { name: "닫기" }));
    expect(screen.getByLabelText(paperLabel)).toBeInTheDocument();
    expect(expandButton()).toHaveFocus();
  });

  it("크게 보기에 초점이 있을 때 ←·→는 영상을 옮기고 질문은 바꾸지 않는다. 밖에서는 질문을 옮긴다", async () => {
    await open(report({ recordings_available: true }));
    await waitFor(() => expect(expandButton()).not.toBeNull());
    await userEvent.click(expandButton()!);
    await waitFor(() => expect(within(bigPanel()!).getByLabelText(/영상$/, { selector: "video" })).toBeInTheDocument());
    expect(bigPanel()).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    expect(selectedTab()).toHaveTextContent("질문 1");
    (document.activeElement as HTMLElement).blur();
    await userEvent.keyboard("{ArrowRight}");
    expect(selectedTab()).toHaveTextContent("질문 2");
  });

  it("지금 지우기 뒤에는 영상이 사라지고 소리만 남는다", async () => {
    const api = await open(report({ recordings_available: true }));
    await waitFor(() => expect(expandButton()).not.toBeNull());
    await userEvent.click(expandButton()!);
    await userEvent.click(await screen.findByRole("button", { name: "지금 지우기" }));
    await userEvent.click(screen.getByRole("button", { name: "지우기" }));
    await waitFor(() => expect(bigPanel()).not.toBeInTheDocument());
    expect(api.deleteRecordings).toHaveBeenCalledWith("s1");
    expect(smallVideo()).toBeNull();
    expect(expandButton()).not.toBeInTheDocument();
    expect(within(answerCard()).getByText("이 과제는 영상을 남기지 않았어요.")).toBeInTheDocument();
    expect(client!.getQueryData<Report>(["report", "s1"])?.recordings_available).toBe(false);
  });

  it("서버에 볼 영상이 없으면(근거 사진 방식 등) 소리만 남는다", async () => {
    await open(report({ recordings_available: true }), recordings({ items: [] }));
    await waitFor(() => expect(within(answerCard()).getByText("이 과제는 영상을 남기지 않았어요.")).toBeInTheDocument());
    expect(smallVideo()).toBeNull();
    expect(expandButton()).not.toBeInTheDocument();
  });
});

describe("ReviewPage — 판단·조정·한마디", () => {
  it("1로 판단하면 조정 0·한마디 없음으로 저장하고, 판단한 뒤에만 −·＋가 켜진다(키 +·-)", async () => {
    const api = await open(report());
    expect(screen.getByRole("button", { name: "조금 더" })).toBeDisabled();
    await userEvent.keyboard("1");
    expect(api.judgeWithNote).toHaveBeenCalledWith("s1", "q1", { verdict: "understood", adjust: 0, comment: null });
    // 판단 뒤에도 같은 질문에 머문다(조정·한마디를 이어서 적게)
    expect(selectedTab()).toHaveTextContent("질문 1");
    await waitFor(() => expect(screen.getByRole("button", { name: "조금 더" })).toBeEnabled());
    await new Promise((r) => setTimeout(r, 320));
    await userEvent.keyboard("+");
    expect(api.judgeWithNote).toHaveBeenLastCalledWith("s1", "q1", { verdict: "understood", adjust: 1, comment: null });
    await userEvent.keyboard("-");
    expect(api.judgeWithNote).toHaveBeenLastCalledWith("s1", "q1", { verdict: "understood", adjust: 0, comment: null });
  });

  it("한마디 칸 안에서는 1·2·3·J·K·+·- 단축키가 먹지 않고, Enter에 저장한다", async () => {
    const api = await open(report({ items: [item("q1", 1, { professor_verdict: "partial" }), item("q2", 2)] }), undefined, null, "?q=q1");
    await userEvent.click(commentBox());
    await userEvent.type(commentBox(), "1jk+ 좋아요");
    expect(api.judgeWithNote).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    expect(api.judgeWithNote).toHaveBeenCalledWith("s1", "q1", { verdict: "partial", adjust: 0, comment: "1jk+ 좋아요" });
    expect(await screen.findByText("질문 1 한마디를 저장했어요")).toBeInTheDocument();
  });

  it("포커스를 잃으면 저장한다. 판단 전에 적은 한마디는 판단을 고를 때 함께 저장된다", async () => {
    const api = await open(report());
    await userEvent.type(commentBox(), "다시 그려 보세요");
    await userEvent.click(document.body);
    expect(api.judgeWithNote).not.toHaveBeenCalled();
    expect(screen.getByText("판단을 고르면 함께 저장돼요")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: /부분 이해/ }));
    expect(api.judgeWithNote).toHaveBeenCalledWith("s1", "q1", { verdict: "partial", adjust: 0, comment: "다시 그려 보세요" });
  });

  it("다시 열면 저장한 조정과 한마디가 남아 있다", async () => {
    await open(report({ items: [item("q1", 1, { professor_verdict: "partial", professor_adjust: 1, professor_comment: "섬모까지 이어 보세요." }), item("q2", 2)] }), undefined, null, "?q=q1");
    expect(commentBox()).toHaveValue("섬모까지 이어 보세요.");
    expect(screen.getByRole("button", { name: "조금 더" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("조금 더", { selector: "span" })).toBeInTheDocument();
  });
});
