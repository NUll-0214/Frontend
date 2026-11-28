import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { FieldError } from "@/domain/limits";
import type { Assignment, CreateAssignmentInput, Criterion, Health } from "@/domain/types";
import { ApiError, type ExplainApi } from "@/services/api/ExplainApi";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import { AssignmentEditor } from "./AssignmentEditor";

// 이슈 #31: 루브릭 표 읽기 쉽게 · 묻는 방식 기준 하나씩 · 응시 방식 한눈에

const criterion = (n: number, over: Partial<Criterion> = {}): Criterion => ({
  title: `기준 ${n} 문장`,
  levels: { understood: `기준 ${n} 이해함 문장`, partial: `기준 ${n} 부분 문장`, not_explained: `기준 ${n} 못함 문장` },
  blueprint: { ask: `기준 ${n} 묻는 방향`, lens: null, focus: "any", avoid: "", fixed_question: null },
  ...over,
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
    recording: { mode: "evidence", sources: [], retention_days: 30 },
    criteria,
  }) as unknown as Assignment;

type Update = (id: string, input: CreateAssignmentInput) => Promise<Assignment>;

function fakeApi(update: Update = async (_id, input) => ({ ...assignment(input.criteria ?? []), id: "a1" })) {
  return { health: vi.fn(async () => ({}) as Health), updateAssignment: vi.fn(update) };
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

const next = () => userEvent.click(screen.getByRole("button", { name: "다음" }));
const back = () => userEvent.click(screen.getByRole("button", { name: "이전" }));
const tab = (n: number) => screen.getByRole("tab", { name: new RegExp(`^${n}`) });
const panel = () => within(screen.getByRole("tabpanel"));

describe("루브릭 표: 읽는 표 + 빈 칸과 남은 칸", () => {
  it("수준 머리는 모양과 글자로, 기준마다 '다 적음 / n칸 남음'을 보인다", async () => {
    renderEditor(assignment([criterion(1), criterion(2, { levels: { understood: "이어 말한다", partial: "", not_explained: "" } })]));
    await next();
    const heads = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(heads).toEqual(expect.arrayContaining([expect.stringContaining("이해함"), expect.stringContaining("부분 이해"), expect.stringContaining("설명 못함")]));
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent("다 적음");
    expect(rows[1]).toHaveTextContent("2칸 남음");
    // 빈 칸은 표 안에서 바로 보인다(점선)
    expect(screen.getByRole("textbox", { name: "기준 2 부분 이해" }).closest("label")).toHaveAttribute("data-empty");
    expect(screen.getByRole("textbox", { name: "기준 1 부분 이해" }).closest("label")).not.toHaveAttribute("data-empty");
  });
});

describe("묻는 방식: 기준을 하나씩", () => {
  it("한 화면에 기준 하나, 위에 기준 탭, 그 기준의 루브릭을 읽기 전용으로 함께 보인다", async () => {
    renderEditor(assignment([criterion(1), criterion(2), criterion(3)]));
    await next();
    await next();
    expect(screen.getAllByRole("tab")).toHaveLength(3);
    expect(tab(1)).toHaveAttribute("aria-selected", "true");
    expect(panel().getByText("기준 1 문장")).toBeInTheDocument();
    expect(panel().getByText("기준 1 이해함 문장")).toBeInTheDocument();
    expect(panel().getByText("기준 1 못함 문장")).toBeInTheDocument();
    expect(panel().getByDisplayValue("기준 1 묻는 방향")).toBeInTheDocument();
    expect(panel().queryByDisplayValue("기준 2 묻는 방향")).toBeNull();
  });

  it("'다음'은 다음 기준으로, 마지막 기준에서 응시 방식으로. '이전'은 앞 기준으로 돌아간다", async () => {
    renderEditor(assignment([criterion(1), criterion(2)]));
    await next();
    await next();
    await next();
    expect(tab(2)).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "기준마다 어떻게 물을까요" })).toBeInTheDocument();
    await back();
    expect(tab(1)).toHaveAttribute("aria-selected", "true");
    await next();
    await next();
    expect(await screen.findByRole("heading", { name: "응시 방식을 정해요" })).toBeInTheDocument();
    // 응시 방식에서 돌아오면 마지막 기준부터
    await back();
    expect(tab(2)).toHaveAttribute("aria-selected", "true");
  });

  it("기준을 다 확인하기 전에는 위의 '응시 방식' 단계를 눌러도 넘어가지 않는다. 마지막 기준에서는 '다음'처럼 넘어간다", async () => {
    renderEditor(assignment([criterion(1), criterion(2), criterion(3)]));
    await next();
    await next();
    const examDot = () => within(screen.getByRole("navigation", { name: "단계" })).getByRole("button", { name: /응시 방식/ });
    expect(examDot()).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(examDot());
    expect(screen.getByRole("heading", { name: "기준마다 어떻게 물을까요" })).toBeInTheDocument();
    expect(tab(1)).toHaveAttribute("aria-selected", "true");
    // 마지막 기준으로 가면(모든 기준 확인) 단계 표시로도 넘어갈 수 있다
    await userEvent.click(tab(3));
    expect(examDot()).not.toHaveAttribute("aria-disabled");
    await userEvent.click(examDot());
    expect(await screen.findByRole("heading", { name: "응시 방식을 정해요" })).toBeInTheDocument();
  });

  it("마지막 기준에서 '다음'을 누르는데 앞 기준이 비어 있으면, 넘어가지 않고 그 기준 탭이 열린다", async () => {
    const empty = { ask: "", lens: null, focus: "any" as const, avoid: "", fixed_question: null };
    renderEditor(assignment([criterion(1), criterion(2, { blueprint: empty }), criterion(3)]));
    await next();
    await next();
    await userEvent.click(tab(3));
    await next();
    expect(screen.getByRole("heading", { name: "기준마다 어떻게 물을까요" })).toBeInTheDocument();
    expect(tab(2)).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("alert")).toHaveTextContent("기준 2에서 무엇을 물을지 적어 주세요.");
  });

  it("탭을 누르거나 ←→ 키로 기준을 옮긴다", async () => {
    renderEditor(assignment([criterion(1), criterion(2), criterion(3)]));
    await next();
    await next();
    await userEvent.click(tab(3));
    expect(tab(3)).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{ArrowRight}");
    expect(tab(1)).toHaveAttribute("aria-selected", "true");
    expect(tab(1)).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(tab(3)).toHaveAttribute("aria-selected", "true");
  });

  it("묻는 방향이 빈 기준은 탭에 '적을 곳 남음', 그 기준에서 '다음'을 누르면 넘어가지 않고 알린다", async () => {
    renderEditor(assignment([criterion(1, { blueprint: { ask: "", lens: null, focus: "any", avoid: "", fixed_question: null } }), criterion(2)]));
    await next();
    await next();
    expect(tab(1)).toHaveTextContent("적을 곳 남음");
    expect(tab(2)).toHaveTextContent("다 적음");
    await next();
    expect(screen.getByRole("alert")).toHaveTextContent("기준 1에서 무엇을 물을지 적어 주세요.");
    expect(tab(1)).toHaveAttribute("aria-selected", "true");
  });

  it("저장이 묻는 방식의 칸에서 막히면 그 칸이 있는 기준 탭이 열린다", async () => {
    const fields: FieldError[] = [{ loc: ["body", "criteria", 1, "blueprint", "ask"], msg: "String should have at most 300 characters", type: "string_too_long" }];
    const api = fakeApi(async () => {
      throw new ApiError(422, "VALIDATION_ERROR", "입력 형식이 올바르지 않아요.", fields);
    });
    renderEditor(assignment([criterion(1), criterion(2)]), api);
    for (let i = 0; i < 4; i++) await next();
    await userEvent.click(screen.getByRole("button", { name: "저장하고 질문 미리 보기" }));
    await screen.findByRole("heading", { name: "기준마다 어떻게 물을까요" });
    expect(tab(2)).toHaveAttribute("aria-selected", "true");
    expect(panel().getByDisplayValue("기준 2 묻는 방향")).toHaveAttribute("aria-invalid", "true");
  });
});

describe("응시 방식: 질문 셋과 고른 결과", () => {
  const summary = () => within(screen.getByRole("figure", { name: "고른 결과 요약" }));

  it("① 언제 ② 어디서 ③ 무엇을 남기나요가 차례로 있고, 옆에 학생이 준비할 것 · 응시 순서 · 남는 기록 · 보관 기간을 보인다", async () => {
    renderEditor(assignment([criterion(1)]));
    for (let i = 0; i < 3; i++) await next();
    const heads = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(heads).toEqual(["1언제 응시하나요", "2어디서 응시하나요", "3무엇을 남기나요"]);
    expect(summary().getByText("휴대폰 하나(QR로 들어와요)")).toBeInTheDocument();
    expect(summary().getByText("제출 → 교수님 확인 → 응시")).toBeInTheDocument();
    expect(summary().getByText("말한 답(녹음)")).toBeInTheDocument();
    expect(summary().getByText("영상을 남기지 않아요")).toBeInTheDocument();
  });

  it("고르면 요약이 바로 따라 바뀐다", async () => {
    renderEditor(assignment([criterion(1)]));
    for (let i = 0; i < 3; i++) await next();
    await userEvent.click(screen.getByRole("button", { name: /바로 응시/ }));
    await userEvent.click(screen.getByRole("button", { name: /PC \+ 측면 휴대폰/ }));
    await userEvent.click(within(screen.getByRole("radiogroup", { name: "기록 방식" })).getByRole("radio", { name: "전체 녹화" }));
    await userEvent.click(within(screen.getByRole("group", { name: "녹화할 것" })).getByRole("checkbox", { name: "화면" }));
    expect(summary().getByText("PC 한 대 + 옆에서 비추는 휴대폰")).toBeInTheDocument();
    expect(summary().getByText("제출 → 응시")).toBeInTheDocument();
    expect(summary().getByText("말한 답 + 응시 영상(카메라와 목소리 · 화면)")).toBeInTheDocument();
    expect(summary().getByText("30일 뒤 자동으로 지워져요")).toBeInTheDocument();
  });
});
