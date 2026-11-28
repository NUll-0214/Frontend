import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { Assignment, ExamMode, RecordingSetting } from "@/domain/types";
import { ApiError, type ExplainApi } from "@/services/api/ExplainApi";
import { ServicesProvider, type Services } from "@/services/ServicesContext";
import { AssignmentsPage } from "./AssignmentsPage";

const evidence: RecordingSetting = { mode: "evidence", sources: [], retention_days: 30 };
const camera: RecordingSetting = { mode: "full", sources: ["camera"], retention_days: 30 };

const assignment = (id: string, title: string, exam_mode: ExamMode, recording: RecordingSetting): Assignment =>
  ({
    id,
    title,
    course: "성인간호학",
    created_at: "2026-11-25T03:00:00Z",
    exam_mode,
    recording,
    join_path: `/a/${id}`,
    stats: { students: 0, completed: 0, reviewed: 0, needs_check: 0, awaiting_review: 0 },
  }) as Assignment;

function renderPage(list: Assignment[]) {
  const api = {
    getProfile: vi.fn(async () => ({ school: "한빛대학교", department: "간호학과", professor_name: "김지원 교수", semester: "2026학년도 2학기" })),
    listAssignments: vi.fn(async () => list),
    listSessions: vi.fn(async () => []),
    getClassMap: vi.fn(async () => {
      throw new ApiError(404, "NOT_FOUND", "없음");
    }),
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={{ api: api as unknown as ExplainApi } as Services}>
        <MemoryRouter>
          <AssignmentsPage />
        </MemoryRouter>
      </ServicesProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => cleanup());

describe("과제 목록의 응시 방식 이름", () => {
  it("음성만 + 전체 녹화 과제는 '휴대폰 하나로', 나머지는 지금처럼 응시 방식 이름으로 보인다", async () => {
    renderPage([
      assignment("a1", "휴대폰 과제", "voice_only", camera),
      assignment("a2", "음성 과제", "voice_only", evidence),
      assignment("a3", "PC 과제", "pc_side_camera", { mode: "full", sources: ["camera", "screen"], retention_days: 30 }),
      assignment("a4", "강의실 과제", "classroom", evidence),
    ]);
    const card = async (title: string) => (await screen.findByText(title)).closest("a")!;
    expect(await card("휴대폰 과제")).toHaveTextContent("휴대폰 하나로");
    expect(await card("음성 과제")).toHaveTextContent("음성만");
    expect(await card("음성 과제")).not.toHaveTextContent("휴대폰 하나로");
    expect(await card("PC 과제")).toHaveTextContent("PC + 측면 휴대폰");
    expect(await card("강의실 과제")).toHaveTextContent("강의실에서 함께");
  });
});
