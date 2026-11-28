import { describe, expect, it, vi } from "vitest";
import { HttpExplainApi } from "@/services/api/HttpExplainApi";
import { ApiError } from "@/services/api/ExplainApi";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("결과 보내기 API", () => {
  it("공개 설정은 PUT으로 바뀐 것만 보낸다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({ id: "a1", results: { released: true, released_at: "x", ready: 3, show: { comment: true, answers: true, review_points: true, score: false } } }));
    const api = new HttpExplainApi("", fetchImpl, () => "prof");
    const a = await api.putAssignmentResults("a1", { released: true, show: { score: false } });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("/api/assignments/a1/results");
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(String(init?.body))).toEqual({ released: true, show: { score: false } });
    expect(a.results?.released).toBe(true);
  });

  it("학생 결과: 공개 전 응답은 상태만 남긴다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({ status: "not_released", items: [{ verdict: "understood" }] }));
    const api = new HttpExplainApi("", fetchImpl, () => null);
    await expect(api.getSessionResult("s 1")).resolves.toEqual({ status: "not_released" });
    expect(fetchImpl.mock.calls[0]![0]).toBe("/api/sessions/s%201/result");
  });

  it("학생 결과: 404는 그대로 오류", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({ code: "SESSION_NOT_FOUND", message: "없음" }, 404));
    const api = new HttpExplainApi("", fetchImpl, () => null);
    await expect(api.getSessionResult("s1")).rejects.toMatchObject({ status: 404 });
  });

  it("학생 결과: 모양이 맞지 않으면 오류", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({ hello: 1 }));
    const api = new HttpExplainApi("", fetchImpl, () => null);
    await expect(api.getSessionResult("s1")).rejects.toBeInstanceOf(ApiError);
  });

  it("학생 녹음 주소에는 교수 토큰을 붙이지 않는다", () => {
    const api = new HttpExplainApi("http://h", vi.fn<typeof fetch>(), () => "prof");
    expect(api.studentAssetUrl("/api/sessions/s1/result/audio/t1")).toBe("http://h/api/sessions/s1/result/audio/t1");
    expect(api.assetUrl("/api/x")).toContain("professor_token");
  });
});
