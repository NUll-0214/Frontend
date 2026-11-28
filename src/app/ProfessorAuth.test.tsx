import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/services/api/ExplainApi";
import { createQueryClient, isProfessorUnauthorized, ProfessorAuthPrompt } from "./ProfessorAuth";

const unauthorized = () => new ApiError(401, "PROFESSOR_UNAUTHORIZED", "교수 인증이 필요해요.");

describe("isProfessorUnauthorized", () => {
  it("교수 인증 오류만 알아본다", () => {
    expect(isProfessorUnauthorized(unauthorized())).toBe(true);
    expect(isProfessorUnauthorized(new ApiError(401, "UPLOAD_UNAUTHORIZED", "x"))).toBe(false);
    expect(isProfessorUnauthorized(new ApiError(404, "NOT_FOUND", "x"))).toBe(false);
    expect(isProfessorUnauthorized(new Error("x"))).toBe(false);
  });
});

describe("createQueryClient", () => {
  it("조회가 교수 인증 오류로 막히면 알리고, 다시 묻지 않는다", async () => {
    const onUnauthorized = vi.fn();
    const qc = createQueryClient(onUnauthorized);
    const queryFn = vi.fn().mockRejectedValue(unauthorized());
    await expect(qc.fetchQuery({ queryKey: ["assignments"], queryFn })).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(queryFn).toHaveBeenCalledTimes(1);
  });

  it("저장(mutation)이 교수 인증 오류로 막혀도 알린다", async () => {
    const onUnauthorized = vi.fn();
    const qc = createQueryClient(onUnauthorized);
    const mutation = qc.getMutationCache().build(qc, { mutationFn: () => Promise.reject(unauthorized()) });
    await expect(mutation.execute(undefined)).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("다른 오류에는 안내를 띄우지 않는다", async () => {
    const onUnauthorized = vi.fn();
    const qc = createQueryClient(onUnauthorized);
    const queryFn = vi.fn().mockRejectedValue(new ApiError(404, "NOT_FOUND", "없어요"));
    await expect(qc.fetchQuery({ queryKey: ["x"], queryFn })).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});

describe("ProfessorAuthPrompt", () => {
  it("닫혀 있으면 아무것도 그리지 않는다", () => {
    const { container } = render(<ProfessorAuthPrompt open={false} onSaved={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("한 문장 + 토큰 칸 + 저장 하나. 빈 칸이면 저장할 수 없다", () => {
    render(<ProfessorAuthPrompt open onSaved={() => {}} />);
    expect(screen.getByRole("dialog", { name: "교수 인증이 필요해요" })).toBeInTheDocument();
    expect(screen.getByLabelText("교수 토큰")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "저장" })).toBeDisabled();
  });

  it("넣은 토큰을 저장하고 알린다", async () => {
    const save = vi.fn().mockReturnValue(true);
    const onSaved = vi.fn();
    render(<ProfessorAuthPrompt open onSaved={onSaved} save={save} />);
    await userEvent.type(screen.getByLabelText("교수 토큰"), "top-secret");
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith("top-secret");
  });
});
