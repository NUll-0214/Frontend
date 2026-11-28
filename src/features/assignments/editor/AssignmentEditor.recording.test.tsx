import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { FieldError } from "@/domain/limits";
import type { Assignment, CreateAssignmentInput, ExamMode, Health, RecordingSetting } from "@/domain/types";
import { ApiError, type ExplainApi } from "@/services/api/ExplainApi";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import { AssignmentEditor } from "./AssignmentEditor";

const DESCRIPTION = "응시하는 동안 학생의 카메라와 목소리를 영상으로 남겨요. 학생에게 미리 알리고 동의를 받아요. 보관 기간이 지나면 자동으로 지워져요. 교수님만 볼 수 있어요.";

function assignment(over: { exam_mode?: ExamMode; recording?: RecordingSetting } = {}) {
  return {
    id: "a1",
    course: "성인간호학",
    title: "폐렴 환자 사례 간호과정 보고서",
    instructions: "폐렴 환자 사례를 읽고 간호과정 보고서를 써서 내 주세요.",
    exam_mode: "voice_only",
    review_mode: "review",
    mode: "demo",
    recording: { mode: "evidence", sources: [], retention_days: 30 },
    criteria: [
      {
        title: "사정 자료로 진단의 우선순위를 설명할 수 있다",
        levels: { understood: "자료 두 개 이상을 진단과 이어 말한다", partial: "근거를 하나만 댄다", not_explained: "교과서 원칙만 말한다" },
        blueprint: { ask: "1순위 진단의 근거 자료를 묻는다", lens: null, focus: "any", avoid: "약물 용량 계산", fixed_question: null },
      },
    ],
    ...over,
  } as unknown as Assignment;
}

type Update = (id: string, input: CreateAssignmentInput) => Promise<Assignment>;

function fakeApi(update: Update = async (_id, input) => ({ ...assignment(), ...input }) as Assignment) {
  return { health: vi.fn(async () => ({}) as Health), updateAssignment: vi.fn(update) };
}

let client: QueryClient | null = null;
beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});
afterEach(() => client?.clear());

/** 편집기를 고치기로 열고 4단계(응시 방식)까지 간다. */
async function openLastStep(api: ReturnType<typeof fakeApi>, initial: Assignment) {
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
  await screen.findByRole("heading", { name: "응시 방식을 정해요" });
}

const modeGroup = () => screen.getByRole("radiogroup", { name: "기록 방식" });
const modeRadio = (name: string) => within(modeGroup()).getByRole("radio", { name });
const sources = () => screen.getByRole("group", { name: "녹화할 것" });
const retention = (name: string) => within(screen.getByRole("radiogroup", { name: "보관 기간" })).getByRole("radio", { name });
const examMode = (name: RegExp) => screen.getByRole("button", { name });
const save = () => userEvent.click(screen.getByRole("button", { name: "저장하고 질문 미리 보기" }));
const sentInput = (api: ReturnType<typeof fakeApi>, n = 0) => api.updateAssignment.mock.calls[n]![1];

describe("과제 만들기 4단계의 기록 방식", () => {
  it("기본은 '근거 사진만'이고, 전체 녹화 옵션과 설명은 보이지 않는다", async () => {
    const api = fakeApi();
    await openLastStep(api, assignment());

    expect(modeRadio("근거 사진만")).toHaveAttribute("aria-checked", "true");
    expect(modeRadio("전체 녹화")).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByRole("group", { name: "녹화할 것" })).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "보관 기간" })).toBeNull();
    expect(screen.queryByText(DESCRIPTION)).toBeNull();

    await save();
    expect(sentInput(api).recording).toEqual({ mode: "evidence", sources: [], retention_days: 30 });
  });

  it("'전체 녹화'를 고르면 카메라와 목소리(켜짐·고정), 보관 기간(기본 30일), 설명 문구가 보인다", async () => {
    await openLastStep(fakeApi(), assignment());
    await userEvent.click(examMode(/PC \+ 측면 휴대폰/));
    await userEvent.click(modeRadio("전체 녹화"));

    const camera = within(sources()).getByRole("checkbox", { name: "카메라와 목소리" });
    expect(camera).toHaveAttribute("aria-checked", "true");
    expect(camera).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(camera);
    expect(camera).toHaveAttribute("aria-checked", "true");

    expect(retention("7일")).toHaveAttribute("aria-checked", "false");
    expect(retention("30일")).toHaveAttribute("aria-checked", "true");
    expect(retention("90일")).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(DESCRIPTION)).toBeInTheDocument();
  });

  it("전체 녹화를 켜고 저장하면 입력에 recording이 실리고, 다시 열면 그대로 보인다", async () => {
    const api = fakeApi();
    await openLastStep(api, assignment());
    await userEvent.click(examMode(/PC \+ 측면 휴대폰/));
    await userEvent.click(modeRadio("전체 녹화"));
    await userEvent.click(retention("90일"));
    await save();

    expect(api.updateAssignment).toHaveBeenCalledTimes(1);
    const input = sentInput(api);
    expect(input).toMatchObject({ exam_mode: "pc_side_camera", recording: { mode: "full", sources: ["camera"], retention_days: 90 } });

    // 서버가 저장한 값으로 다시 연다
    cleanup();
    await openLastStep(fakeApi(), assignment({ exam_mode: input.exam_mode, recording: input.recording }));
    expect(modeRadio("전체 녹화")).toHaveAttribute("aria-checked", "true");
    expect(within(sources()).getByRole("checkbox", { name: "카메라와 목소리" })).toHaveAttribute("aria-checked", "true");
    expect(retention("90일")).toHaveAttribute("aria-checked", "true");
  });

  it("'화면' 체크는 응시 방식이 'PC + 측면 휴대폰'일 때만 고를 수 있고(다른 방식에서는 흐리게 + 이유), 켜서 저장하면 screen이 실린다", async () => {
    const api = fakeApi();
    await openLastStep(api, assignment());
    await userEvent.click(examMode(/강의실에서 함께/));
    await userEvent.click(modeRadio("전체 녹화"));
    const off = within(sources()).getByRole("checkbox", { name: "화면" });
    expect(off).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(off);
    expect(off).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText("화면 녹화는 'PC + 측면 휴대폰'에서만 돼요.")).toBeInTheDocument();

    await userEvent.click(examMode(/PC \+ 측면 휴대폰/));
    const screenBox = within(sources()).getByRole("checkbox", { name: "화면" });
    expect(screenBox).toHaveAttribute("aria-checked", "false");
    await userEvent.click(screenBox);
    expect(screenBox).toHaveAttribute("aria-checked", "true");

    await save();
    expect(sentInput(api)).toMatchObject({ exam_mode: "pc_side_camera", recording: { mode: "full", sources: ["camera", "screen"], retention_days: 30 } });
  });

  it("응시 방식을 'PC + 측면 휴대폰'에서 다른 것으로 바꾸면 screen이 빠지고, 되돌려도 꺼진 채다", async () => {
    const api = fakeApi();
    await openLastStep(api, assignment({ exam_mode: "pc_side_camera", recording: { mode: "full", sources: ["camera", "screen"], retention_days: 7 } }));
    expect(within(sources()).getByRole("checkbox", { name: "화면" })).toHaveAttribute("aria-checked", "true");
    expect(retention("7일")).toHaveAttribute("aria-checked", "true");

    // 전체 녹화를 켠 채 음성만으로 가는 카드는 이제 "휴대폰 하나로"다("음성만" 카드는 근거 사진만으로 되돌린다: 아래 테스트).
    await userEvent.click(examMode(/휴대폰 하나로/));
    expect(within(sources()).getByRole("checkbox", { name: "화면" })).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(examMode(/PC \+ 측면 휴대폰/));
    expect(within(sources()).getByRole("checkbox", { name: "화면" })).toHaveAttribute("aria-checked", "false");

    await userEvent.click(examMode(/강의실에서 함께/));
    await save();
    expect(sentInput(api)).toMatchObject({ exam_mode: "classroom", recording: { mode: "full", sources: ["camera"], retention_days: 7 } });
  });

  it("'PC + 측면 휴대폰'(화면 녹화)에서 '음성만'을 고르면 근거 사진만이 되고, 다시 PC로 와서 전체 녹화를 켜도 화면은 꺼진 채다", async () => {
    const api = fakeApi();
    await openLastStep(api, assignment({ exam_mode: "pc_side_camera", recording: { mode: "full", sources: ["camera", "screen"], retention_days: 7 } }));

    await userEvent.click(examMode(/음성만/));
    expect(examMode(/음성만/)).toHaveAttribute("aria-pressed", "true");
    expect(examMode(/휴대폰 하나로/)).toHaveAttribute("aria-pressed", "false");
    expect(modeRadio("근거 사진만")).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByRole("group", { name: "녹화할 것" })).toBeNull();

    await userEvent.click(examMode(/PC \+ 측면 휴대폰/));
    await userEvent.click(modeRadio("전체 녹화"));
    expect(within(sources()).getByRole("checkbox", { name: "화면" })).toHaveAttribute("aria-checked", "false");
    expect(retention("7일")).toHaveAttribute("aria-checked", "true");
    await save();
    expect(sentInput(api)).toMatchObject({ exam_mode: "pc_side_camera", recording: { mode: "full", sources: ["camera"], retention_days: 7 } });
  });

  it("기록 방식 문구에 '감시'·'부정행위'를 쓰지 않는다", async () => {
    await openLastStep(fakeApi(), assignment({ exam_mode: "pc_side_camera" }));
    await userEvent.click(modeRadio("전체 녹화"));
    expect(document.body.textContent).not.toMatch(/감시|부정행위/);
  });

  it("422가 recording 칸을 막으면 그 묶음 아래와 버튼 옆에 문장이 뜨고, 고치면 사라진다", async () => {
    const fields: FieldError[] = [{ loc: ["body", "recording", "retention_days"], msg: "Input should be less than or equal to 180", type: "less_than_equal" }];
    const api = fakeApi(async () => {
      throw new ApiError(422, "VALIDATION_ERROR", "입력 형식이 올바르지 않아요.", fields);
    });
    await openLastStep(api, assignment({ recording: { mode: "full", sources: ["camera"], retention_days: 30 } }));
    await save();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("'보관 기간': 이 칸을 다시 확인해 주세요.");
    expect(screen.getByRole("radiogroup", { name: "보관 기간" })).toHaveAttribute("aria-invalid", "true");
    expect(screen.getAllByText("이 칸을 다시 확인해 주세요.")).toHaveLength(1);
    expect(screen.queryByText("입력 형식이 올바르지 않아요.")).toBeNull();

    await userEvent.click(retention("7일"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("radiogroup", { name: "보관 기간" })).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByText("이 칸을 다시 확인해 주세요.")).toBeNull();
  });
});

describe("응시 방식 카드: 휴대폰 하나로", () => {
  const card = (name: RegExp) => screen.getByRole("button", { name });

  it("카드가 네 개이고, 음성만 + 근거 사진만인 과제는 '음성만'이 골라져 있다", async () => {
    await openLastStep(fakeApi(), assignment());
    for (const name of [/음성만/, /강의실에서 함께/, /PC \+ 측면 휴대폰/, /휴대폰 하나로/]) expect(card(name)).toBeInTheDocument();
    expect(card(/휴대폰 하나로/)).toHaveTextContent("원격 평가, 전면 카메라로 얼굴·목소리 기록");
    expect(card(/음성만/)).toHaveAttribute("aria-pressed", "true");
    expect(card(/휴대폰 하나로/)).toHaveAttribute("aria-pressed", "false");
  });

  it("'휴대폰 하나로'를 고르면 전체 녹화(카메라와 목소리)가 정해지고, 저장하면 음성만 + full + camera가 실린다", async () => {
    const api = fakeApi();
    await openLastStep(api, assignment());
    await userEvent.click(card(/휴대폰 하나로/));

    expect(card(/휴대폰 하나로/)).toHaveAttribute("aria-pressed", "true");
    expect(card(/음성만/)).toHaveAttribute("aria-pressed", "false");
    expect(modeRadio("전체 녹화")).toHaveAttribute("aria-checked", "true");
    expect(within(sources()).getByRole("checkbox", { name: "카메라와 목소리" })).toHaveAttribute("aria-checked", "true");
    expect(within(sources()).getByRole("checkbox", { name: "화면" })).toHaveAttribute("aria-checked", "false");
    // 휴대폰 하나로는 늘 전체 녹화: 근거 사진만은 흐리게 두고 이유를 적는다
    expect(modeRadio("근거 사진만")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("휴대폰 하나로는 얼굴과 목소리를 영상으로 남기는 방식이에요.")).toBeInTheDocument();
    await userEvent.click(retention("90일"));
    await save();

    expect(sentInput(api)).toMatchObject({ exam_mode: "voice_only", recording: { mode: "full", sources: ["camera"], retention_days: 90 } });
  });

  it("저장한 값으로 다시 열면 '휴대폰 하나로'가 골라져 있다(예전에 만든 음성만 + 전체 녹화 과제도 같다)", async () => {
    await openLastStep(fakeApi(), assignment({ exam_mode: "voice_only", recording: { mode: "full", sources: ["camera"], retention_days: 30 } }));
    expect(card(/휴대폰 하나로/)).toHaveAttribute("aria-pressed", "true");
    expect(card(/음성만/)).toHaveAttribute("aria-pressed", "false");
    expect(modeRadio("전체 녹화")).toHaveAttribute("aria-checked", "true");
  });

  it("'음성만'에서는 전체 녹화를 고를 수 없고(흐리게 + 이유), 위의 카드가 말없이 바뀌지 않는다(이슈 #31)", async () => {
    const api = fakeApi();
    await openLastStep(api, assignment());
    expect(modeRadio("전체 녹화")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText(/음성만은 영상을 남기지 않아요/)).toBeInTheDocument();
    await userEvent.click(modeRadio("전체 녹화"));
    expect(card(/음성만/)).toHaveAttribute("aria-pressed", "true");
    expect(card(/휴대폰 하나로/)).toHaveAttribute("aria-pressed", "false");
    expect(modeRadio("근거 사진만")).toHaveAttribute("aria-checked", "true");
    await save();
    expect(sentInput(api)).toMatchObject({ exam_mode: "voice_only", recording: { mode: "evidence", sources: [], retention_days: 30 } });
  });

  it("'휴대폰 하나로'에서 '음성만'을 고르면 근거 사진만으로 돌아간다", async () => {
    const api = fakeApi();
    await openLastStep(api, assignment());
    await userEvent.click(card(/휴대폰 하나로/));
    await userEvent.click(card(/음성만/));
    expect(card(/음성만/)).toHaveAttribute("aria-pressed", "true");
    expect(modeRadio("근거 사진만")).toHaveAttribute("aria-checked", "true");
    await save();
    expect(sentInput(api)).toMatchObject({ exam_mode: "voice_only", recording: { mode: "evidence", sources: [] } });
  });

  it("'휴대폰 하나로'를 고른 화면에도 '감시'·'부정행위'라는 말이 없다", async () => {
    await openLastStep(fakeApi(), assignment());
    await userEvent.click(card(/휴대폰 하나로/));
    expect(document.body.textContent).not.toMatch(/감시|부정행위/);
  });
});
