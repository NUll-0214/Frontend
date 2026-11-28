import { describe, expect, it, vi } from "vitest";
import { HttpExplainApi } from "@/services/api/HttpExplainApi";

// 판단 저장(조정·한마디 포함, 백엔드 #23)이 계약대로 나가는지. 기존 putJudgment는 그대로 둔다.
describe("judgeWithNote", () => {
  it("PUT …/judgment에 verdict·adjust·comment를 담아 보낸다", async () => {
    const reply = { question_id: "q1", professor_verdict: "partial", professor_verdict_label_ko: "부분 이해", reviewed_count: 1, professor_adjust: 1, professor_comment: "좋았어요." };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(reply), { status: 200, headers: { "content-type": "application/json" } }));
    const api = new HttpExplainApi("", fetchImpl, () => null);

    await expect(api.judgeWithNote("s 1", "q1", { verdict: "partial", adjust: 1, comment: "좋았어요." })).resolves.toEqual(reply);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("/api/sessions/s%201/questions/q1/judgment");
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(String(init?.body))).toEqual({ verdict: "partial", adjust: 1, comment: "좋았어요." });
  });
});
