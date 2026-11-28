import { loadProfessorToken, saveProfessorToken, withProfessorToken, withProfessorTokenQuery } from "./professorToken";

describe("교수 토큰 보관", () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("저장한 토큰을 앞뒤 공백 없이 읽고, 빈 값을 저장하면 지운다", () => {
    expect(loadProfessorToken()).toBeNull();
    expect(saveProfessorToken("  top-secret  ")).toBe(true);
    expect(loadProfessorToken()).toBe("top-secret");
    saveProfessorToken("   ");
    expect(loadProfessorToken()).toBeNull();
  });

  it("저장소를 쓸 수 없어도 깨지지 않는다(읽기는 null, 저장은 false)", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(loadProfessorToken()).toBeNull();
    expect(saveProfessorToken("t")).toBe(false);
  });
});

describe("withProfessorToken", () => {
  it("토큰이 없으면 요청을 그대로 둔다", () => {
    const init = { method: "GET" };
    expect(withProfessorToken(init, null)).toBe(init);
  });

  it("토큰이 있으면 Authorization: Bearer를 싣고 다른 헤더는 지킨다", () => {
    const out = withProfessorToken({ method: "POST", headers: { "Idempotency-Key": "k1" } }, "top-secret");
    const headers = new Headers(out.headers);
    expect(headers.get("Authorization")).toBe("Bearer top-secret");
    expect(headers.get("Idempotency-Key")).toBe("k1");
    expect(out.method).toBe("POST");
  });

  it("이미 Authorization이 있는 요청(측면 카메라 업로드 토큰)은 덮어쓰지 않는다", () => {
    const init = { headers: { authorization: "Bearer upload-token" } };
    const out = withProfessorToken(init, "top-secret");
    expect(new Headers(out.headers).get("Authorization")).toBe("Bearer upload-token");
  });
});

describe("withProfessorTokenQuery", () => {
  it("토큰이 없으면 주소를 그대로 둔다", () => {
    expect(withProfessorTokenQuery("/api/frames/f1", null)).toBe("/api/frames/f1");
  });

  it("쿼리가 없으면 ?, 있으면 &로 붙이고 값은 인코딩한다", () => {
    expect(withProfessorTokenQuery("/api/frames/f1", "a b&c")).toBe("/api/frames/f1?professor_token=a%20b%26c");
    expect(withProfessorTokenQuery("/api/sessions/s1/pages/1.png?w=360", "t")).toBe("/api/sessions/s1/pages/1.png?w=360&professor_token=t");
  });

  it("이미 붙어 있으면 다시 붙이지 않고, # 뒤는 지킨다", () => {
    expect(withProfessorTokenQuery("/api/x?professor_token=old", "t")).toBe("/api/x?professor_token=old");
    expect(withProfessorTokenQuery("/api/rec/v.webm#t=12", "t")).toBe("/api/rec/v.webm?professor_token=t#t=12");
  });
});
