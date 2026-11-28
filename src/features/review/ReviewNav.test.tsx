import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import type { Report, ReportItem, SessionListItem, SubmissionBody } from "@/domain/types";
import type { ExplainApi } from "@/services/api/ExplainApi";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import { ReviewPage } from "./ReviewPage";
import { paperImageSrc } from "./usePrefetchStudent";

// 심사 화면에서 J·K로 학생을 넘기기: 미리 받기, 뼈대 없이 넘기기, 순서·이름, 끝 알림.

const item = (id: string, order: number): ReportItem => ({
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
  evidence_quotes: [],
  concepts_explained: [],
  concepts_missing: [],
  main_coverage: 0.5,
  follow_up_coverage: null,
  transcript: "",
  answer_audio_url: null,
  answer_duration_sec: 0,
  turns: [],
  tap: { prompt: "", time_limit_sec: 20, choice_kind: "paragraph", choices: [], correct: [], done: false, selected: null, elapsed_ms: null, is_correct: null, timed_out: null },
  interjections: [],
  signals: [],
  goal_index: null,
  goal: null,
  lens: null,
  criterion: null,
  evidence: [],
  review_flags: [],
  summary_flags: [],
  edits: [],
});

// 할 일 순(끝난 시각이 늦은 순): s1 김하늘 → s2 이하은 → s3 정민재
const STUDENTS = [
  { id: "s1", name: "김하늘", at: "2026-11-26T10:30:00Z" },
  { id: "s2", name: "이하은", at: "2026-11-26T10:20:00Z" },
  { id: "s3", name: "정민재", at: "2026-11-26T10:10:00Z" },
];

const report = (id: string): Report => {
  const st = STUDENTS.find((x) => x.id === id)!;
  return {
    session_id: id,
    assignment_id: "a1",
    student_name: st.name,
    submission: { title: "수액 속도 보고서", source_kind: "sample", source_label: "예시", material: "pages" },
    created_at: "2026-11-26T10:00:00Z",
    completed_at: st.at,
    overall: { understood: 0, partial: 2, not_explained: 0 },
    reviewed_count: 0,
    integrity: { needs_check: false, label: null, reasons: [] },
    face_check: null,
    exam_mode: "voice_only",
    session_signals: [],
    items: [item(`${id}-q1`, 1), item(`${id}-q2`, 2)],
    disclaimer: "AI는 근거만 제시합니다. 최종 판단은 교수님이 합니다.",
    recordings_available: false,
  };
};

const body = (id: string): SubmissionBody => ({
  title: "수액 속도 보고서",
  material: "pages",
  pages: [],
  files: [],
  sheets: [1, 2].map((page) => ({ page, width: 595, height: 842, image_url: `/api/sessions/${id}/pages/${page}.png`, blocks: [] })),
});

const row = (id: string): SessionListItem => {
  const st = STUDENTS.find((x) => x.id === id)!;
  return {
    id,
    assignment_id: "a1",
    student_name: st.name,
    title: "수액 속도 보고서",
    source_kind: "sample",
    status: "completed",
    mode: "demo",
    exam_mode: "voice_only",
    created_at: "2026-11-26T10:00:00Z",
    completed_at: st.at,
    progress: { done: 2, total: 2 },
    verdict_counts: null,
    reviewed_count: 0,
    needs_check: false,
    face_check_status: null,
    questions: [1, 2].map((order) => ({ id: `${id}-q${order}`, order, topic: "", anchor_label: "", ai_verdict: "partial", professor_verdict: null, goal_index: null, lens: null })),
    paper: { material: "pages", pages: [], indents: [], marks: [], sheets: [] },
  };
};

/** 학생마다 리포트를 바로 주거나(기본), `hold`에 넣은 학생은 `release`를 부를 때까지 붙잡아 둔다. */
function fakeApi(hold: Set<string> = new Set(), fail: Set<string> = new Set()) {
  const waiting = new Map<string, () => void>();
  const known = {
    getReport: vi.fn((id: string) => {
      if (fail.has(id)) return Promise.reject(new Error("서버 오류"));
      if (!hold.has(id)) return Promise.resolve(report(id));
      return new Promise<Report>((resolve) => waiting.set(id, () => resolve(report(id))));
    }),
    listSessions: vi.fn(async () => STUDENTS.map((x) => row(x.id))),
    getSubmission: vi.fn(async (id: string) => body(id)),
    getAssignment: vi.fn(async () => ({ id: "a1", title: "간호 과제" })),
    judgeWithNote: vi.fn(async () => ({})),
    assetUrl: vi.fn((path: string) => `http://api.test${path}`),
  };
  const rest = new Proxy(known, { get: (t, k) => (k in t ? t[k as keyof typeof t] : async () => Promise.reject(new Error("없음"))) });
  const release = async (id: string) => {
    hold.delete(id);
    await act(async () => waiting.get(id)?.());
  };
  return { known, api: rest as unknown as ExplainApi, release };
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

let client: QueryClient | null = null;
const originalMatchMedia = window.matchMedia;
beforeEach(() => setWide(true));
afterEach(() => {
  client?.clear();
  window.matchMedia = originalMatchMedia;
  vi.restoreAllMocks();
});

async function open(id: string, fake = fakeApi()) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={{ api: fake.api } as Services}>
        <MemoryRouter initialEntries={[`/review/${id}`]}>
          <Routes>
            <Route path="/review/:sessionId" element={<ReviewPage />} />
          </Routes>
        </MemoryRouter>
      </ServicesProvider>
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { level: 1, name: STUDENTS.find((x) => x.id === id)!.name });
  return { ...view, ...fake };
}

const reportCalls = (fake: { known: { getReport: ReturnType<typeof vi.fn> } }) => fake.known.getReport.mock.calls.map((c) => c[0] as string);

describe("심사 화면 학생 넘기기 — 미리 받기", () => {
  it("지금 학생이 뜨면 다음·이전 학생의 리포트와 제출물을 미리 받는다", async () => {
    const fake = await open("s2");
    await waitFor(() => expect(reportCalls(fake)).toEqual(expect.arrayContaining(["s1", "s3"])));
    await waitFor(() => expect(fake.known.getSubmission.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining(["s1", "s2", "s3"])));
  });

  it("미리 받은 쪽 그림 주소는 종이가 그리는 주소와 같다", async () => {
    const fake = await open("s1");
    const imgs = await screen.findAllByRole("img", { name: /쪽$/ });
    expect(imgs.map((i) => i.getAttribute("src"))).toEqual(body("s1").sheets.map((sh) => paperImageSrc(fake.api, sh.image_url)));
  });

  it("버튼에 마우스를 올려도 이미 받아 둔 학생은 다시 받지 않는다", async () => {
    const fake = await open("s2");
    await waitFor(() => expect(reportCalls(fake)).toContain("s3"));
    const before = reportCalls(fake).length;
    await userEvent.hover(screen.getByRole("button", { name: /다음/ }));
    expect(reportCalls(fake)).toHaveLength(before);
  });
});

/** 뼈대 화면(aria-busy)이 한 번이라도 나타났는지 지켜본다. */
function watchSkeleton() {
  let seen = false;
  const check = () => {
    if (document.querySelector('[aria-busy="true"]')) seen = true;
  };
  const mo = new MutationObserver(check);
  mo.observe(document.body, { subtree: true, childList: true, attributes: true });
  return () => {
    check();
    mo.disconnect();
    return seen;
  };
}
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
const progressBar = () => screen.queryByRole("progressbar", { name: "학생을 불러오는 중이에요" });

describe("심사 화면 학생 넘기기 — 뼈대 없이 넘기기", () => {
  it("다음 학생 자료가 미리 받아져 있으면 J 뒤에 뼈대 화면 없이 바로 바뀐다", async () => {
    const fake = await open("s1");
    await waitFor(() => expect(fake.known.getSubmission.mock.calls.map((c) => c[0])).toContain("s2"));
    await act(async () => {});
    const seen = watchSkeleton();
    await userEvent.keyboard("j");
    expect(heading()).toBe("이하은");
    expect(seen()).toBe(false);
    expect(progressBar()).not.toBeInTheDocument();
  });

  it("다음 학생 자료가 아직 없으면 뼈대 없이 앞 학생을 둔 채 진행 줄만 보이다가, 오면 바뀐다", async () => {
    const fake = await open("s1", fakeApi(new Set(["s2"])));
    const seen = watchSkeleton();
    await userEvent.keyboard("j");
    expect(heading()).toBe("김하늘");
    expect(progressBar()).toBeInTheDocument();
    await fake.release("s2");
    await waitFor(() => expect(heading()).toBe("이하은"));
    expect(progressBar()).not.toBeInTheDocument();
    expect(seen()).toBe(false);
  });

  it("빠르게 여러 번 넘기면 마지막에 고른 학생만 보인다(중간 학생은 준비돼도 보여 주지 않는다)", async () => {
    const fake = await open("s1", fakeApi(new Set(["s2", "s3"])));
    const names: string[] = [];
    const mo = new MutationObserver(() => {
      const h = document.querySelector("h1")?.textContent;
      if (h && names.at(-1) !== h) names.push(h);
    });
    mo.observe(document.body, { subtree: true, childList: true, characterData: true });
    await userEvent.keyboard("j");
    // 아직 s2를 받는 중이지만, 다음(J)은 주소의 학생(s2)에서 센다
    await userEvent.keyboard("j");
    await fake.release("s2");
    expect(heading()).toBe("김하늘");
    await fake.release("s3");
    await waitFor(() => expect(heading()).toBe("정민재"));
    mo.disconnect();
    expect(names).not.toContain("이하은");
  });

  it("다음 학생 리포트를 받지 못하면 앞 학생 위에 덮지 않고 오류 화면으로 바꾼다", async () => {
    await open("s1", fakeApi(new Set(), new Set(["s2"])));
    await userEvent.keyboard("j");
    expect(await screen.findByRole("button", { name: "다시 시도" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1, name: "김하늘" })).not.toBeInTheDocument();
  });
});

describe("심사 화면 학생 넘기기 — 순서와 이름", () => {
  it("헤더에 이전 이름 · 자리/전체 · 다음 이름이 보인다", async () => {
    await open("s2");
    const pager = await screen.findByRole("navigation", { name: "학생 넘기기" });
    expect(pager).toHaveTextContent(/김하늘.*2 \/ 3.*정민재/);
    expect(screen.getByRole("button", { name: "이전 학생 김하늘" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "다음 학생 정민재" })).toBeEnabled();
    expect(screen.getByLabelText("3명 중 2번째")).toBeInTheDocument();
  });

  it("넘기면 자리와 이름이 새 학생 기준으로 바뀐다", async () => {
    await open("s2");
    await screen.findByLabelText("3명 중 2번째");
    await userEvent.click(screen.getByRole("button", { name: "다음 학생 정민재" }));
    expect(heading()).toBe("정민재");
    expect(screen.getByLabelText("3명 중 3번째")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "이전 학생 이하은" })).toBeInTheDocument();
  });

  it("목록을 아직 못 읽었으면 자리 숫자를 숨긴다", async () => {
    const fake = fakeApi();
    fake.known.listSessions.mockImplementation(() => new Promise(() => {}));
    await open("s2", fake);
    expect(screen.getByRole("navigation", { name: "학생 넘기기" })).not.toHaveTextContent("/");
  });
});

describe("심사 화면 학생 넘기기 — 방향과 알림", () => {
  const stage = () => document.querySelector("[data-enter]");

  it("처음 들어올 때는 움직이지 않고, J는 오른쪽(next)·K는 왼쪽(prev)에서 들어온다", async () => {
    await open("s2");
    expect(stage()).toHaveAttribute("data-enter", "none");
    await screen.findByLabelText("3명 중 2번째");
    await userEvent.keyboard("j");
    expect(heading()).toBe("정민재");
    expect(stage()).toHaveAttribute("data-enter", "next");
    await userEvent.keyboard("k");
    expect(heading()).toBe("이하은");
    expect(stage()).toHaveAttribute("data-enter", "prev");
    // 움직임과 강조가 끝나면 지운다(질문을 옮길 때의 움직임은 그대로 쓰게)
    await waitFor(() => expect(stage()).toHaveAttribute("data-enter", "none"), { timeout: 1500 });
  });

  it("넘어온 질문 패널은 움직임이 끝난 뒤에도 제자리 나타나기가 뒤늦게 걸리지 않는다(다른 질문으로 옮기면 그대로 움직인다)", async () => {
    await open("s1");
    await screen.findByLabelText("3명 중 1번째");
    await userEvent.keyboard("j");
    const panel = () => screen.getByRole("tabpanel", { name: /^질문/ });
    expect(panel()).toHaveAttribute("data-still");
    await waitFor(() => expect(stage()).toHaveAttribute("data-enter", "none"), { timeout: 1500 });
    expect(panel()).toHaveAttribute("data-still");
    await userEvent.keyboard("{ArrowRight}");
    expect(panel()).toHaveAccessibleName("질문 2");
    expect(panel()).not.toHaveAttribute("data-still");
  });

  it("읽기 프로그램에 누구로 넘어갔는지 알린다", async () => {
    await open("s1");
    await screen.findByLabelText("3명 중 1번째");
    await userEvent.keyboard("j");
    expect(screen.getByText("다음 학생: 이하은, 3명 중 2번째")).toHaveAttribute("aria-live", "polite");
  });

  it("넘어간 학생에서는 판단 안 한 첫 질문이 열린다(지금 그대로)", async () => {
    await open("s1");
    await screen.findByLabelText("3명 중 1번째");
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.keyboard("j");
    expect(screen.getByRole("tabpanel", { name: "질문 1" })).toBeInTheDocument();
  });
});

describe("심사 화면 학생 넘기기 — 끝 알림", () => {
  const judged = (id: string): SessionListItem => {
    const r = row(id);
    return { ...r, reviewed_count: 2, questions: r.questions.map((q) => ({ ...q, professor_verdict: "understood" })) };
  };

  it("첫 학생에서 K를 누르면 '첫 학생이에요'가 잠깐 보이고 이동하지 않는다", async () => {
    await open("s1");
    await screen.findByLabelText("3명 중 1번째");
    const prev = screen.getByRole("button", { name: "이전 학생" });
    expect(prev).toHaveAttribute("aria-disabled", "true");
    await userEvent.keyboard("k");
    expect(heading()).toBe("김하늘");
    expect(screen.getByText("첫 학생이에요")).toHaveAttribute("role", "status");
    await waitFor(() => expect(screen.queryByText("첫 학생이에요")).not.toBeInTheDocument(), { timeout: 2500 });
  });

  it("마지막 학생에서 J(또는 버튼)를 누르면 '마지막 학생이에요'가 보이고 이동하지 않는다", async () => {
    const fake = fakeApi();
    fake.known.listSessions.mockResolvedValue(STUDENTS.map((x) => judged(x.id)));
    await open("s3", fake);
    await screen.findByLabelText("3명 중 3번째");
    const next = screen.getByRole("button", { name: "다음 학생" });
    expect(next).toHaveAttribute("aria-disabled", "true");
    await userEvent.keyboard("j");
    expect(heading()).toBe("정민재");
    expect(screen.getByText("마지막 학생이에요")).toBeInTheDocument();
    await userEvent.click(next);
    expect(heading()).toBe("정민재");
  });

  it("맨 끝은 아니지만 판단이 남은 다른 학생이 없으면 그 사실을 그대로 말한다", async () => {
    const fake = fakeApi();
    // s1·s3는 판단 끝, s2만 남음 → 할 일 순: s2(1) → s1 → s3
    fake.known.listSessions.mockResolvedValue([judged("s1"), row("s2"), judged("s3")]);
    await open("s2", fake);
    await screen.findByLabelText("3명 중 1번째");
    await userEvent.keyboard("j");
    expect(heading()).toBe("이하은");
    expect(screen.getByText("판단이 남은 다른 학생이 없어요")).toBeInTheDocument();
  });
});

describe("심사 화면 학생 넘기기 — 바뀌지 않는 것", () => {
  it("1·2·3 판단 저장은 지금 학생에게 가고, 저장 직후 J로 넘겨도 저장은 뒤에서 끝난다", async () => {
    const fake = fakeApi();
    let finish: () => void = () => {};
    fake.known.judgeWithNote.mockImplementation(() => new Promise((resolve) => (finish = () => resolve({}))));
    await open("s1", fake);
    await screen.findByLabelText("3명 중 1번째");
    await userEvent.keyboard("1");
    expect(fake.known.judgeWithNote).toHaveBeenCalledWith("s1", "s1-q1", { verdict: "understood", adjust: 0, comment: null });
    await userEvent.keyboard("j");
    expect(heading()).toBe("이하은");
    // 넘어간 뒤에도 앞 학생의 판단은 캐시에 남아 있고(낙관적 반영), 저장이 끝나면 앞 학생 리포트가 무효화돼 다시 볼 때 새로 받는다
    expect(client!.getQueryData<Report>(["report", "s1"])?.items[0]?.professor_verdict).toBe("understood");
    await act(async () => finish());
    expect(fake.known.judgeWithNote).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(client!.getQueryState(["report", "s1"])?.isInvalidated).toBe(true));
  });
});
