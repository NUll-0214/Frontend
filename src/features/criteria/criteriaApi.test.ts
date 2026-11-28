import { describe, expect, it, vi } from "vitest";
import { HttpExplainApi } from "@/services/api/HttpExplainApi";

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

describe("기준별로 나란히 보기 API", () => {
  it("기준 하나의 답을 번호로 부른다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ answers: [] }));
    await new HttpExplainApi("", fetchImpl).getCriterionAnswers("a 1", 1);
    expect(fetchImpl.mock.calls[0]![0]).toBe("/api/assignments/a%201/criteria/1/answers");
  });

  it("묶음 판단은 items로 감싸 PUT", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ updated: 1, skipped: [] }));
    const items = [{ session_id: "s1", question_id: "q1", verdict: "understood" as const, adjust: 0 as const }];
    await expect(new HttpExplainApi("", fetchImpl).judgeAnswers("a1", items)).resolves.toEqual({ updated: 1, skipped: [] });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("/api/assignments/a1/judgments");
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(String(init?.body))).toEqual({ items });
  });

  it("한 건 판단은 조정을 함께 보낸다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ question_id: "q1" }));
    await new HttpExplainApi("", fetchImpl).judgeAnswer({ sessionId: "s1", questionId: "q1", verdict: "partial", adjust: -1 });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("/api/sessions/s1/questions/q1/judgment");
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(String(init?.body))).toEqual({ verdict: "partial", adjust: -1 });
  });
});
