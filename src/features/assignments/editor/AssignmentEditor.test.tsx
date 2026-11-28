import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { FieldError } from "@/domain/limits";
import type { Assignment, Health } from "@/domain/types";
import { ApiError, type ExplainApi } from "@/services/api/ExplainApi";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import { AssignmentEditor } from "./AssignmentEditor";

const initial = {
  id: "a1",
  course: "성인간호학",
  title: "폐렴 환자 사례 간호과정 보고서",
  instructions: "폐렴 환자 사례를 읽고 간호과정 보고서를 써서 내 주세요.",
  exam_mode: "voice_only",
  review_mode: "review",
  mode: "demo",
  criteria: [
    {
      title: "사정 자료로 진단의 우선순위를 설명할 수 있다",
      levels: { understood: "자료 두 개 이상을 진단과 이어 말한다", partial: "근거를 하나만 댄다", not_explained: "교과서 원칙만 말한다" },
      blueprint: { ask: "1순위 진단의 근거 자료를 묻는다", lens: null, focus: "any", avoid: "약물 용량 계산", fixed_question: null },
    },
  ],
} as unknown as Assignment;

const tooLong = (...loc: Array<string | number>): FieldError => ({ loc: ["body", ...loc], msg: "String should have at most 300 characters", type: "string_too_long" });

function fakeApi(fields: FieldError[]) {
  return {
    health: vi.fn(async () => ({}) as Health),
    updateAssignment: vi.fn(async () => {
      throw new ApiError(422, "VALIDATION_ERROR", "입력 형식이 올바르지 않아요.", fields);
    }),
  };
}

let client: QueryClient | null = null;
beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});
afterEach(() => client?.clear());

/** 편집기를 열고 마지막 단계까지 가서 저장을 누른다. */
async function renderAndSave(api: ReturnType<typeof fakeApi>) {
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
  for (let i = 0; i < 3; i++) await userEvent.click(screen.getByRole("button", { name: "다음" }));
  await userEvent.click(screen.getByRole("button", { name: "저장하고 질문 미리 보기" }));
}

describe("저장이 서버 글자 수 검사에 막혔을 때", () => {
  it("422 fields가 오면 그 칸이 있는 단계로 가서 칸 아래와 버튼 옆에 문장이 뜨고, 고치면 사라진다", async () => {
    const api = fakeApi([tooLong("criteria", 0, "levels", "partial")]);
    await renderAndSave(api);

    await screen.findByRole("heading", { name: "루브릭을 확인해 주세요" });
    const cell = screen.getByRole("textbox", { name: "기준 1 부분 이해" });
    expect(cell).toHaveAttribute("aria-invalid", "true");
    expect(within(cell.closest("label")!).getByText("300자까지 쓸 수 있어요.")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("기준 1의 '부분 이해' 칸: 300자까지 쓸 수 있어요.");
    expect(screen.queryByText("입력 형식이 올바르지 않아요.")).toBeNull();

    await userEvent.type(cell, "!");
    expect(within(cell.closest("label")!).queryByText("300자까지 쓸 수 있어요.")).toBeNull();
    expect(cell).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("접혀 있는 '묻지 말아야 할 것'에서 막히면 묻는 방식 단계에서 펼쳐 보여 준다", async () => {
    const api = fakeApi([tooLong("criteria", 0, "blueprint", "avoid")]);
    await renderAndSave(api);

    await screen.findByRole("heading", { name: "기준마다 어떻게 물을까요" });
    const avoid = screen.getByDisplayValue("약물 용량 계산");
    const details = avoid.closest("details")!;
    expect(details.open).toBe(true);
    expect(within(details).getByText("300자까지 쓸 수 있어요.")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("기준 1의 '묻지 말아야 할 것' 칸: 300자까지 쓸 수 있어요.");
  });
});
