import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { Assignment, CreateAssignmentInput, Criterion, Health } from "@/domain/types";
import type { ExplainApi } from "@/services/api/ExplainApi";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import { AssignmentEditor } from "./AssignmentEditor";

/** 저장 검사를 지나는 기준(배점은 넘긴 값 그대로). */
const criterion = (n: number, weight?: number): Criterion => ({
  title: `기준 ${n}`,
  levels: { understood: "자료 두 개 이상을 이어 말한다", partial: "하나만 댄다", not_explained: "원칙만 말한다" },
  blueprint: { ask: "근거를 묻는다", lens: null, focus: "any", avoid: "", fixed_question: null },
  ...(weight === undefined ? {} : { weight }),
});

const assignment = (criteria: Criterion[]) =>
  ({
    id: "a1",
    course: "성인간호학",
    title: "간호과정 보고서",
    instructions: "폐렴 환자 사례를 읽고 간호과정 보고서를 써서 내 주세요.",
    exam_mode: "voice_only",
    review_mode: "review",
    mode: "demo",
    criteria,
  }) as unknown as Assignment;

function fakeApi() {
  return {
    health: vi.fn(async () => ({}) as Health),
    updateAssignment: vi.fn(async (_id: string, input: CreateAssignmentInput) => ({ ...assignment(input.criteria ?? []), id: "a1" })),
  };
}

let client: QueryClient | null = null;
beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});
afterEach(() => client?.clear());

function renderEditor(initial: Assignment, api = fakeApi()) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const services = { api: api as unknown as ExplainApi } as Services;
  render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={services}>
        <MemoryRouter>
          <AssignmentEditor initial={initial} />
        </MemoryRouter>
      </ServicesProvider>
    </QueryClientProvider>,
  );
  return api;
}

const weights = () => screen.getAllByRole("spinbutton", { name: /배점/ }).map((el) => (el as HTMLInputElement).value);
const next = () => userEvent.click(screen.getByRole("button", { name: "다음" }));

describe("루브릭 표의 배점 칸", () => {
  it("배점이 없는 과제(예전 서버)도 깨지지 않고 고르게 나눈 값을 보이며, 기준을 더하고 빼면 다시 고르게 나눈다", async () => {
    renderEditor(assignment([criterion(1), criterion(2)]));
    await next();
    expect(weights()).toEqual(["50", "50"]);
    expect(screen.getByText("합계 100점")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /기준 더하기/ }));
    expect(weights()).toEqual(["34", "33", "33"]);
    await userEvent.click(screen.getByRole("button", { name: "기준 3 지우기" }));
    expect(weights()).toEqual(["50", "50"]);
  });

  it("교수가 숫자를 고친 뒤에는 기준을 더해도 다시 나누지 않고, 일부만 비면 넘어가기 전에 알린다", async () => {
    renderEditor(assignment([criterion(1), criterion(2)]));
    await next();
    const first = screen.getByRole("spinbutton", { name: "기준 1 배점" });
    await userEvent.clear(first);
    await userEvent.type(first, "70");
    await userEvent.clear(screen.getByRole("spinbutton", { name: "기준 2 배점" }));
    await userEvent.type(screen.getByRole("spinbutton", { name: "기준 2 배점" }), "30");
    expect(screen.getByText("합계 100점")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /기준 더하기/ }));
    expect(weights()).toEqual(["70", "30", ""]);
    await userEvent.type(screen.getByRole("textbox", { name: "기준 3" }), "기준 3");
    await userEvent.type(screen.getByRole("textbox", { name: "기준 3 이해함" }), "이어 말한다");
    await next();
    expect(screen.getByRole("alert")).toHaveTextContent("배점은 모든 기준에 적거나 모두 비워 주세요.");
  });

  it("교수가 정한 배점은 저장할 때 criteria[].weight로 보낸다", async () => {
    const api = renderEditor(assignment([criterion(1, 60), criterion(2, 40)]));
    await next();
    expect(weights()).toEqual(["60", "40"]);
    // 루브릭 → 묻는 방식(기준 1 → 기준 2) → 응시 방식: 묻는 방식은 기준마다 "다음"을 누른다(이슈 #31)
    for (let i = 0; i < 3; i++) await next();
    await userEvent.click(screen.getByRole("button", { name: "저장하고 질문 미리 보기" }));
    const sent = api.updateAssignment.mock.calls[0]![1];
    expect(sent.criteria?.map((c) => c.weight)).toEqual([60, 40]);
  });
});
