import { HttpExplainApi } from "@/services/api/HttpExplainApi";

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

describe("과제 반 전체 API(백엔드 이슈 #23·#24)", () => {
  it("한눈에 조회는 과제 id를 주소에 담아 GET", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ assignment_id: "a 1" }));
    await new HttpExplainApi("", fetchImpl, () => null).getAssignmentOverview("a 1");
    expect(fetchImpl.mock.calls[0]![0]).toBe("/api/assignments/a%201/overview");
  });

  it("등급 선은 PUT 본문 { cuts }로 저장한다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ id: "a1", criteria: [] }));
    await new HttpExplainApi("", fetchImpl, () => null).putGrading("a1", { cuts: { A: 75, B: 45 } });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("/api/assignments/a1/grading");
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(String(init?.body))).toEqual({ cuts: { A: 75, B: 45 } });
  });

  it("성적표 CSV 주소에는 교수 토큰을 쿼리로 붙인다(내려받기 링크는 헤더를 실을 수 없다)", () => {
    expect(new HttpExplainApi("", vi.fn<typeof fetch>(), () => "tok").gradesCsvUrl("a1")).toBe("/api/assignments/a1/grades.csv?professor_token=tok");
    expect(new HttpExplainApi("", vi.fn<typeof fetch>(), () => null).gradesCsvUrl("a1")).toBe("/api/assignments/a1/grades.csv");
  });
});
