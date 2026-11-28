import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import type { Assignment, ReviewItem, ReviewQueue } from "@/domain/types";
import type { ExplainApi } from "@/services/api/ExplainApi";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import { afterApprove, isPicked, pickedIds, ReviewQueuePage, setPick, startPicks } from "./ReviewQueuePage";

describe("응시 열기 체크 판단", () => {
  it("처음 받은 학생은 체크, 그 뒤 들어온 학생은 체크 안 됨", () => {
    const p = startPicks(["s1", "s2"]);
    expect(isPicked(p, "s1")).toBe(true);
    expect(isPicked(p, "s3")).toBe(false);
    expect(pickedIds(p, ["s1", "s2", "s3"])).toEqual(["s1", "s2"]);
  });

  it("새 학생을 체크하면 보내는 목록에 들어간다", () => {
    const p = setPick(startPicks(["s1"]), "s3", true);
    expect(pickedIds(p, ["s1", "s3"])).toEqual(["s1", "s3"]);
  });

  it("본 학생의 체크를 풀면 보내는 목록에서 빠진다", () => {
    const p = setPick(startPicks(["s1", "s2"]), "s1", false);
    expect(pickedIds(p, ["s1", "s2"])).toEqual(["s2"]);
  });

  it("승인 뒤 화면에 있던 학생은 본 학생이 되고, 체크 안 된 학생은 그대로 체크 안 됨", () => {
    const p = afterApprove(setPick(startPicks(["s1", "s2"]), "s2", false), ["s1", "s2", "s3"]);
    expect([...p.seen]).toEqual(["s1", "s2", "s3"]);
    expect(isPicked(p, "s2")).toBe(false);
    expect(isPicked(p, "s3")).toBe(false);
    expect(isPicked(p, "s1")).toBe(true);
  });

  it("승인 뒤 다시 들어온 학생은 본 학생이 아니어서 체크 안 됨", () => {
    const p = afterApprove(startPicks(["s1"]), ["s1"]);
    expect(p.seen.has("s4")).toBe(false);
    expect(isPicked(p, "s4")).toBe(false);
  });
});

// ── 화면 ─────────────────────────────────────────────
const item = (sessionId: string, name: string): ReviewItem => ({
  session_id: sessionId,
  student_name: name,
  question_id: `${sessionId}-q1`,
  prompt: `${name} 학생에게 물을 질문`,
  anchor: { kind: "document", page: 1, paragraph: 2, label: "표시한 문단", excerpt: "간호 중재를 이 순서로 정한 이유" },
  lens: null,
  flags: [],
  approved: false,
  evidence: [],
  edits: [],
});

function fakeApi(initial: Array<[string, string]>) {
  let roster = [...initial];
  const queue = (): ReviewQueue => ({
    assignment_id: "a1",
    waiting: roster.length,
    groups: [{ criterion: 0, title: "설계 이유", ask: "왜 이렇게 했는지", items: roster.map(([id, name]) => item(id, name)) }],
  });
  const api = {
    getAssignment: vi.fn(async () => ({ id: "a1", course: "자료구조", title: "단어 빈도" }) as Assignment),
    getReviewQueue: vi.fn(async () => queue()),
    approveReview: vi.fn(async (_id: string, ids: string[]) => {
      roster = roster.filter(([id]) => !ids.includes(id));
      return { opened: ids.length };
    }),
    getProfile: vi.fn(async () => ({ school: "" })),
  };
  return {
    api,
    /** 학생이 과제를 내서 검수 목록에 새로 붙는다. */
    arrive: (id: string, name: string) => void roster.push([id, name]),
  };
}

let client: QueryClient | null = null;
afterEach(() => client?.clear());

async function renderPage(api: ReturnType<typeof fakeApi>["api"]) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const services = { api: api as unknown as ExplainApi } as Services;
  render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={services}>
        <MemoryRouter initialEntries={["/assignments/a1/review"]}>
          <Routes>
            <Route path="/assignments/:assignmentId/review" element={<ReviewQueuePage />} />
          </Routes>
        </MemoryRouter>
      </ServicesProvider>
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { name: "질문 검수" });
  const qc = client;
  return {
    /** refetchInterval 갱신과 같은 일을 지금 바로 일으킨다. */
    refresh: () => act(() => qc.refetchQueries({ queryKey: ["review", "a1"] })),
  };
}

const box = (name: string) => screen.getByRole("checkbox", { name });

describe("검수 화면 응시 열기", () => {
  it("갱신으로 들어온 학생은 체크 안 된 채 따로 묶이고, 버튼 숫자와 보내는 id에 안 들어간다", async () => {
    const { api, arrive } = fakeApi([["s1", "김민준"], ["s2", "이서연"]]);
    const page = await renderPage(api);
    expect(box("김민준")).toBeChecked();
    expect(box("이서연")).toBeChecked();
    expect(screen.getByRole("button", { name: "모두 승인하고 2명 열기" })).toBeEnabled();

    arrive("s3", "박지호");
    await page.refresh();

    const fresh = await screen.findByRole("list", { name: "새로 들어온 1명" });
    const newBox = within(fresh).getByRole("checkbox", { name: "박지호" });
    expect(newBox).not.toBeChecked();
    expect(screen.queryByRole("button", { name: /모두 승인하고/ })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "선택한 2명 열기" }));
    await waitFor(() => expect(api.approveReview).toHaveBeenCalledTimes(1));
    expect(api.approveReview).toHaveBeenCalledWith("a1", ["s1", "s2"]);
  });

  it("새로 들어온 학생을 체크하면 보내는 id에 들어간다", async () => {
    const { api, arrive } = fakeApi([["s1", "김민준"]]);
    const page = await renderPage(api);
    arrive("s3", "박지호");
    await page.refresh();

    await userEvent.click(await screen.findByRole("checkbox", { name: "박지호" }));
    expect(box("박지호")).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "모두 승인하고 2명 열기" }));
    await waitFor(() => expect(api.approveReview).toHaveBeenCalledTimes(1));
    expect(api.approveReview).toHaveBeenCalledWith("a1", ["s1", "s3"]);
  });

  it("승인 뒤에도 체크 안 된 학생은 그대로 두고, 다시 들어온 학생은 새 학생으로 분리한다", async () => {
    const { api, arrive } = fakeApi([["s1", "김민준"]]);
    const page = await renderPage(api);
    arrive("s3", "박지호");
    await page.refresh();
    await screen.findByRole("list", { name: "새로 들어온 1명" });

    await userEvent.click(screen.getByRole("button", { name: "선택한 1명 열기" }));
    await waitFor(() => expect(api.approveReview).toHaveBeenCalledWith("a1", ["s1"]));
    // 승인한 김민준은 목록에서 빠지고, 승인할 때 화면에 있던 박지호는 본 학생이 되지만 체크는 안 된 채 남는다.
    await waitFor(() => expect(screen.queryByRole("checkbox", { name: "김민준" })).toBeNull());
    expect(screen.queryByRole("list", { name: /새로 들어온/ })).toBeNull();
    expect(box("박지호")).not.toBeChecked();

    arrive("s4", "최유나");
    await page.refresh();
    const fresh = await screen.findByRole("list", { name: "새로 들어온 1명" });
    expect(within(fresh).getByRole("checkbox", { name: "최유나" })).not.toBeChecked();
    expect(within(fresh).queryByRole("checkbox", { name: "박지호" })).toBeNull();
    expect(screen.getByRole("button", { name: "선택한 0명 열기" })).toBeDisabled();
  });
});
