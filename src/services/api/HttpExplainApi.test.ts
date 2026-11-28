import { ApiError } from "./ExplainApi";
import { HttpExplainApi } from "./HttpExplainApi";

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

describe("approveReview", () => {
  it("빈 배열이면 요청을 보내지 않는다(서버는 빈 배열을 대기 전부 열기로 읽는다)", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const api = new HttpExplainApi("", fetchImpl);

    await expect(api.approveReview("a1", [])).resolves.toEqual({ opened: 0 });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("고른 학생 id만 담아 보낸다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ opened: 2 }));
    const api = new HttpExplainApi("", fetchImpl);

    await expect(api.approveReview("a1", ["s1", "s2"])).resolves.toEqual({ opened: 2 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("/api/assignments/a1/review/approve");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ session_ids: ["s1", "s2"] });
  });
});

describe("오류 본문", () => {
  it("검증 오류의 errors[]를 칸별 오류로 남긴다", async () => {
    const body = {
      code: "VALIDATION_ERROR",
      message: "입력 형식이 올바르지 않아요.",
      errors: [
        { loc: ["body", "criteria", 0, "title"], msg: "String should have at most 120 characters", type: "string_too_long" },
        { loc: "깨진 줄", msg: 1, type: null },
      ],
    };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body), { status: 422, headers: { "content-type": "application/json" } }));
    const api = new HttpExplainApi("", fetchImpl);

    const err = await api.editQuestion("s1", "q1", "x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("VALIDATION_ERROR");
    expect((err as ApiError).fields).toEqual([{ loc: ["body", "criteria", 0, "title"], msg: "String should have at most 120 characters", type: "string_too_long" }]);
  });

  it("errors가 없는 오류는 빈 배열", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ code: "NOT_FOUND", message: "없어요" }), { status: 404, headers: { "content-type": "application/json" } }));
    const err = await new HttpExplainApi("", fetchImpl).getReviewQueue("a1").catch((e: unknown) => e);
    expect((err as ApiError).fields).toEqual([]);
  });
});

describe("비동기 접수(이슈 #5)", () => {
  const generating = { id: "CBt2j2V4", status: "generating", session_token: "tok", generation_error: null, questions: [], progress: { done: 0, total: 2 } };
  function accepted(body: unknown = generating) {
    return new Response(JSON.stringify(body), { status: 202, headers: { "content-type": "application/json" } });
  }
  const file = new File(["%PDF"], "report.pdf", { type: "application/pdf" });

  it("과제 제출은 키가 있으면 ?async=1 주소와 Idempotency-Key 헤더로 보내고 202를 세션으로 받는다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(accepted());
    const api = new HttpExplainApi("", fetchImpl);

    const session = await api.joinAssignment("a1", { student_name: "김하나", source: { kind: "file", file }, scenario: null }, "key-1");
    expect(session.id).toBe("CBt2j2V4");
    expect(session.status).toBe("generating");
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("/api/assignments/a1/submissions?async=1");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("Idempotency-Key")).toBe("key-1");
    expect(init?.body).toBeInstanceOf(FormData);
  });

  it("빠른 시작(파일)도 키가 있으면 ?async=1과 Idempotency-Key로 보낸다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(accepted());
    const api = new HttpExplainApi("", fetchImpl);

    await api.startSession({ student_name: "김하나", source: { kind: "pdf", file }, mode: "live", scenario: null, exam_mode: "voice_only" }, "key-2");
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("/api/sessions?async=1");
    expect(new Headers(init?.headers).get("Idempotency-Key")).toBe("key-2");
  });

  it("빠른 시작(JSON)은 Idempotency-Key와 content-type을 함께 보낸다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(accepted());
    const api = new HttpExplainApi("", fetchImpl);

    await api.startSession({ student_name: "김하나", source: { kind: "sample", sample_id: "s1" }, mode: "live", scenario: null, exam_mode: "voice_only" }, "key-3");
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("/api/sessions?async=1");
    const headers = new Headers(init?.headers);
    expect(headers.get("Idempotency-Key")).toBe("key-3");
    expect(headers.get("content-type")).toBe("application/json");
  });

  it("같은 키로 이미 끝난 제출은 201 세션을 그대로 받는다", async () => {
    const done = { ...generating, status: "in_progress", session_token: null };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(done), { status: 201, headers: { "content-type": "application/json" } }));
    const session = await new HttpExplainApi("", fetchImpl).joinAssignment("a1", { student_name: "김하나", source: { kind: "file", file }, scenario: null }, "key-1");
    expect(session.status).toBe("in_progress");
  });

  it("키가 없으면 예전 동기 요청 그대로(?async=1도 헤더도 없음)", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => jsonResponse({ ...generating, status: "in_progress" }));
    const api = new HttpExplainApi("", fetchImpl);

    await api.joinAssignment("a1", { student_name: "김하나", source: { kind: "file", file }, scenario: null });
    await api.startSession({ student_name: "김하나", source: { kind: "pdf", file }, mode: "live", scenario: null, exam_mode: "voice_only" });
    const [joinUrl, joinInit] = fetchImpl.mock.calls[0]!;
    const [startUrl, startInit] = fetchImpl.mock.calls[1]!;
    expect(joinUrl).toBe("/api/assignments/a1/submissions");
    expect(startUrl).toBe("/api/sessions");
    expect(new Headers(joinInit?.headers).has("Idempotency-Key")).toBe(false);
    expect(new Headers(startInit?.headers).has("Idempotency-Key")).toBe(false);
  });

  it("retryGeneration은 POST /api/sessions/{id}/generation/retry로 보내고 202 세션을 받는다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(accepted());
    const session = await new HttpExplainApi("", fetchImpl).retryGeneration("dwF9 q6hy");
    expect(session.status).toBe("generating");
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("/api/sessions/dwF9%20q6hy/generation/retry");
    expect(init?.method).toBe("POST");
  });

  it("retryGeneration이 404면 SESSION_NOT_FOUND 오류로 바꾼다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ code: "SESSION_NOT_FOUND", message: "없어요" }), { status: 404, headers: { "content-type": "application/json" } }));
    const err = await new HttpExplainApi("", fetchImpl).retryGeneration("x").catch((e: unknown) => e);
    expect((err as ApiError).isNotFound).toBe(true);
    expect((err as ApiError).code).toBe("SESSION_NOT_FOUND");
  });
});

describe("녹화 기본값 채우기(이슈 #10)", () => {
  const evidence = { mode: "evidence", sources: [], retention_days: 30 };
  const full = { mode: "full", sources: ["camera"], retention_days: 7 };
  const apiWith = (body: unknown) => new HttpExplainApi("", vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(jsonResponse(body))));

  it("녹화 필드가 없는 세션 응답에 기본값을 채운다(조회·다시 만들기·응시 시작·과제 입장·미리 보기)", async () => {
    const api = apiWith({ id: "s1", status: "in_progress" });
    const sessions = await Promise.all([
      api.getSession("s1"),
      api.retryGeneration("s1"),
      api.startSession({ student_name: "김민준", source: { kind: "sample", sample_id: "x" }, mode: "demo", exam_mode: "voice_only" }),
      api.joinAssignment("a1", { student_name: "김민준", source: { kind: "sample", sample_id: "x" } }),
      api.previewAssignment("a1", { kind: "sample", sample_id: "x" }),
    ]);
    for (const s of sessions) {
      expect(s.recording).toEqual(evidence);
      expect(s.recording_consent_at).toBeNull();
    }
  });

  it("세션 응답의 녹화 설정과 동의 시각은 그대로 둔다", async () => {
    const s = await apiWith({ id: "s1", recording: full, recording_consent_at: "2026-11-26T10:01:12Z" }).getSession("s1");
    expect(s.recording).toEqual(full);
    expect(s.recording_consent_at).toBe("2026-11-26T10:01:12Z");
  });

  it("녹화 필드가 없는 과제 응답에 기본값을 채운다(목록·조회·만들기·고치기)", async () => {
    const input = { course: "자료구조", title: "과제", instructions: "", exam_mode: "voice_only" as const };
    const one = apiWith({ id: "a1" });
    expect((await one.getAssignment("a1")).recording).toEqual(evidence);
    expect((await one.createAssignment(input)).recording).toEqual(evidence);
    expect((await one.updateAssignment("a1", input)).recording).toEqual(evidence);
    const list = await apiWith([{ id: "a1" }, { id: "a2", recording: full }]).listAssignments();
    expect(list.map((a) => a.recording)).toEqual([evidence, full]);
  });

  it("과제를 만들 때 준 녹화 설정을 본문에 그대로 보낸다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ id: "a1", recording: full }));
    await new HttpExplainApi("", fetchImpl).createAssignment({ course: "자료구조", title: "과제", instructions: "", exam_mode: "voice_only", recording: { mode: "full", sources: ["camera"], retention_days: 7 } });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("/api/assignments");
    expect(init?.method).toBe("POST");
    expect((JSON.parse(String(init?.body)) as { recording: unknown }).recording).toEqual(full);
  });

  it("리포트 응답에 recordings_available이 없으면 false, 있으면 그대로", async () => {
    expect((await apiWith({ session_id: "s1" }).getReport("s1")).recordings_available).toBe(false);
    expect((await apiWith({ session_id: "s1", recordings_available: true }).getReport("s1")).recordings_available).toBe(true);
  });
});

describe("녹화 올리기(이슈 #10)", () => {
  function created(body: unknown) {
    return new Response(JSON.stringify(body), { status: 201, headers: { "content-type": "application/json" } });
  }
  function conflict(body: unknown) {
    return vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body), { status: 409, headers: { "content-type": "application/json" } }));
  }

  it("동의는 agreed: true를 보내고 동의 시각을 돌려준다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ recording_consent_at: "2026-11-26T10:01:12Z" }));
    await expect(new HttpExplainApi("", fetchImpl).consentRecording("s 1")).resolves.toEqual({ recording_consent_at: "2026-11-26T10:01:12Z" });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("/api/sessions/s%201/recordings/consent");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ agreed: true });
  });

  it("첫 조각은 seq와 started_at_ms를 쿼리에, 조각을 본문에 그대로, 형식을 Content-Type에 싣는다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(created({ source: "camera", next_seq: 1, received_bytes: 3 }));
    const blob = new Blob(["abc"], { type: "video/webm" });
    await expect(new HttpExplainApi("", fetchImpl).uploadRecordingChunk("s1", "camera", 0, blob, 1795688000000)).resolves.toEqual({ source: "camera", next_seq: 1, received_bytes: 3 });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("/api/sessions/s1/recordings/camera/chunks?seq=0&started_at_ms=1795688000000");
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe(blob);
    expect(new Headers(init?.headers).get("content-type")).toBe("video/webm");
  });

  it("started_at_ms를 주지 않으면 쿼리에 seq만 붙는다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(created({ source: "screen", next_seq: 4, received_bytes: 9 }));
    await new HttpExplainApi("", fetchImpl).uploadRecordingChunk("s1", "screen", 3, new Blob(["x"], { type: "video/mp4" }));
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("/api/sessions/s1/recordings/screen/chunks?seq=3");
    expect(new Headers(init?.headers).get("content-type")).toBe("video/mp4");
  });

  it("조각 올리기의 제한 시간은 60초다", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(created({ source: "camera", next_seq: 1, received_bytes: 1 }));
    await new HttpExplainApi("", fetchImpl).uploadRecordingChunk("s1", "camera", 0, new Blob(["x"], { type: "video/webm" }), 1);
    expect(timeout).toHaveBeenCalledWith(60_000);
    timeout.mockRestore();
  });

  it("순서가 어긋난 409에서 expected_seq를 읽을 수 있다", async () => {
    const fetchImpl = conflict({ code: "RECORDING_OUT_OF_ORDER", message: "순서가 맞지 않아요.", expected_seq: 7 });
    const err = await new HttpExplainApi("", fetchImpl).uploadRecordingChunk("s1", "camera", 0, new Blob(["x"], { type: "video/webm" }), 1).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(409);
    expect((err as ApiError).code).toBe("RECORDING_OUT_OF_ORDER");
    expect((err as ApiError).expectedSeq).toBe(7);
    expect((err as ApiError).body.expected_seq).toBe(7);
  });

  it("expected_seq가 없거나 숫자가 아닌 오류에서는 expectedSeq가 null이다", async () => {
    const closed = await new HttpExplainApi("", conflict({ code: "RECORDING_CLOSED", message: "끝났어요." })).finishRecording("s1", "camera").catch((e: unknown) => e);
    expect((closed as ApiError).expectedSeq).toBeNull();
    const broken = await new HttpExplainApi("", conflict({ code: "RECORDING_OUT_OF_ORDER", message: "", expected_seq: "7" })).finishRecording("s1", "camera").catch((e: unknown) => e);
    expect((broken as ApiError).expectedSeq).toBeNull();
    expect(new ApiError(0, "network", "연결 실패").expectedSeq).toBeNull();
  });

  it("끝내기는 소스별 finish로 본문 없이 POST한다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ source: "screen", status: "processing" }));
    await expect(new HttpExplainApi("", fetchImpl).finishRecording("s1", "screen")).resolves.toEqual({ source: "screen", status: "processing" });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("/api/sessions/s1/recordings/screen/finish");
    expect(init?.method).toBe("POST");
    expect(init?.body).toBeUndefined();
  });
});

describe("녹화 보기·지우기(이슈 #11)", () => {
  it("getRecordings는 GET /recordings의 응답을 그대로 돌려준다", async () => {
    const body = { session_id: "s1", mode: "full", consent_at: null, retention_until: null, items: [], markers: [] };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(body));
    await expect(new HttpExplainApi("", fetchImpl).getRecordings("s1")).resolves.toEqual(body);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("/api/sessions/s1/recordings");
    expect(init?.method ?? "GET").toBe("GET");
  });

  it("deleteRecordings는 DELETE /recordings를 보내고 204를 받는다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    await expect(new HttpExplainApi("", fetchImpl).deleteRecordings("s1")).resolves.toBeUndefined();
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("/api/sessions/s1/recordings");
    expect(init?.method).toBe("DELETE");
  });
});

describe("교수 토큰(이슈 #6)", () => {
  const ok = () => vi.fn<typeof fetch>().mockImplementation(async () => jsonResponse([]));

  it("저장된 교수 토큰이 있으면 요청에 Authorization: Bearer를 싣는다", async () => {
    const fetchImpl = ok();
    const api = new HttpExplainApi("", fetchImpl, () => "top-secret");
    await api.listAssignments();
    const [, init] = fetchImpl.mock.calls[0]!;
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer top-secret");
  });

  it("토큰이 없으면 Authorization을 싣지 않는다(토큰을 비워 둔 서버·학생 기기)", async () => {
    const fetchImpl = ok();
    const api = new HttpExplainApi("", fetchImpl, () => null);
    await api.listAssignments();
    const [, init] = fetchImpl.mock.calls[0]!;
    expect(new Headers(init?.headers).has("Authorization")).toBe(false);
  });

  it("측면 카메라 업로드는 교수 토큰이 있어도 업로드 토큰을 그대로 보낸다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => new Response(JSON.stringify({}), { status: 201, headers: { "content-type": "application/json" } }));
    const api = new HttpExplainApi("", fetchImpl, () => "top-secret");
    await api.uploadSideFrame("s1", "upload-token", new Blob(["x"], { type: "image/jpeg" }), 1000);
    const [, init] = fetchImpl.mock.calls[0]!;
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer upload-token");
  });

  it("교수 토큰이 틀리거나 없으면 서버의 401을 PROFESSOR_UNAUTHORIZED 오류로 돌려준다", async () => {
    const body = { code: "PROFESSOR_UNAUTHORIZED", message: "교수 인증이 필요해요." };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body), { status: 401, headers: { "content-type": "application/problem+json" } }));
    const api = new HttpExplainApi("", fetchImpl, () => "wrong");
    await expect(api.listAssignments()).rejects.toMatchObject({ status: 401, code: "PROFESSOR_UNAUTHORIZED" });
  });
});

describe("getPublicAssignment(이슈 #6)", () => {
  const publicBody = {
    id: "a1", course: "자료구조", title: "단어 빈도", instructions: "", exam_mode: "voice_only", mode: "live",
    accepts: ["pdf"], join_path: "/a/a1", review_mode: "auto", sample_id: null, question_count: 3,
  };

  it("공개 주소로 묻고, 녹화 필드가 없으면 근거 사진만으로 채운다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(publicBody));
    const api = new HttpExplainApi("", fetchImpl, () => null);
    const got = await api.getPublicAssignment("a1");
    expect(fetchImpl.mock.calls[0]![0]).toBe("/api/assignments/a1/public");
    expect(got.question_count).toBe(3);
    expect(got.recording).toEqual({ mode: "evidence", sources: [], retention_days: 30 });
  });

  it("서버가 녹화 설정을 주면 그대로 쓴다", async () => {
    const recording = { mode: "full", sources: ["camera"], retention_days: 7 };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ ...publicBody, recording }));
    const api = new HttpExplainApi("", fetchImpl, () => null);
    expect((await api.getPublicAssignment("a1")).recording).toEqual(recording);
  });
});

describe("질문 읽어 주기(이슈 #7)", () => {
  it("getSpeechLines는 GET /api/speech/lines로 고정 문장과 소리 주소를 받는다", async () => {
    const lines = [
      { id: "practice", text: "오늘 아침에 무엇을 먹었는지, 생각나는 대로 말해 주세요.", speech_url: "/api/speech/lines/practice?v=8c1d2e4f90", speech_duration_ms: 4296 },
      { id: "follow_up_lead", text: "이어서 물을게요.", speech_url: null, speech_duration_ms: null },
    ];
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(lines), { status: 200, headers: { "content-type": "application/json" } }));
    const got = await new HttpExplainApi("", fetchImpl).getSpeechLines();
    expect(fetchImpl.mock.calls[0]![0]).toBe("/api/speech/lines");
    expect(got).toEqual(lines);
  });

  it("소리 주소는 받은 값 그대로 쓰고(?v= 포함) 서버 주소만 앞에 붙인다", () => {
    const url = "/api/sessions/CBt2j2V4/questions/mGQ23tnr/turns/mGQ23tnr-t1/speech?v=c78e1f2159";
    expect(new HttpExplainApi("").assetUrl(url)).toBe(url);
    expect(new HttpExplainApi("https://api.example.test").assetUrl(url)).toBe(`https://api.example.test${url}`);
  });
});

describe("assetUrl과 교수 토큰(이슈 #11)", () => {
  it("교수 토큰이 저장돼 있으면 /api 미디어 주소에 professor_token을 붙인다", () => {
    const api = new HttpExplainApi("", vi.fn<typeof fetch>(), () => "top-secret");
    expect(api.assetUrl("/api/sessions/s1/recordings/camera/video?v=1")).toBe("/api/sessions/s1/recordings/camera/video?v=1&professor_token=top-secret");
    expect(api.assetUrl("/api/frames/f1")).toBe("/api/frames/f1?professor_token=top-secret");
  });

  it("토큰이 없으면(학생 기기·토큰을 끈 서버) 지금과 같다", () => {
    const api = new HttpExplainApi("http://backend", vi.fn<typeof fetch>(), () => null);
    expect(api.assetUrl("/api/frames/f1")).toBe("http://backend/api/frames/f1");
  });

  it("외부 주소에는 토큰을 보내지 않는다", () => {
    const api = new HttpExplainApi("", vi.fn<typeof fetch>(), () => "top-secret");
    expect(api.assetUrl("https://cdn.example.com/a.png")).toBe("https://cdn.example.com/a.png");
  });
});

// ── 멘토링 반영: 수업 화면 ──
describe("수업 화면 요청", () => {
  const COURSE = "성인간호학실습 Ⅱ";
  const Q = `course=${encodeURIComponent(COURSE)}`;

  it("수업 이름은 쿼리(?course=)로 감싸 보낸다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ course: COURSE, assignments: [], students: [], watch: [], notes: { emphasis: [], stuck: [] } }));
    const api = new HttpExplainApi("", fetchImpl);
    await expect(api.getCourseOverview(COURSE)).resolves.toMatchObject({ course: COURSE });
    expect(fetchImpl.mock.calls[0]![0]).toBe(`/api/courses/overview?${Q}`);
  });

  it("강조한 내용 더하기·지우기, 막힌 곳 계획", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "n1" }), { status: 201, headers: { "content-type": "application/json" } }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const api = new HttpExplainApi("", fetchImpl);

    await api.addEmphasisNote(COURSE, { text: "심장과 신장부터 본다.", keywords: ["심장", "신장"], source: "" });
    await api.deleteEmphasisNote(COURSE, "n 1");
    await api.setStuckPlan(COURSE, "수분을 늘리기 전 확인", null);

    const [add, del, put] = fetchImpl.mock.calls;
    expect(add![0]).toBe(`/api/courses/notes/emphasis?${Q}`);
    expect(add![1]?.method).toBe("POST");
    expect(JSON.parse(String(add![1]?.body))).toEqual({ text: "심장과 신장부터 본다.", keywords: ["심장", "신장"], source: "" });
    expect(del![0]).toBe(`/api/courses/notes/emphasis/n%201?${Q}`);
    expect(del![1]?.method).toBe("DELETE");
    expect(put![0]).toBe(`/api/courses/notes/stuck?${Q}`);
    expect(put![1]?.method).toBe("PUT");
    expect(JSON.parse(String(put![1]?.body))).toEqual({ concept: "수분을 늘리기 전 확인", plan: null });
  });

  it("예전 서버(404)면 ApiError로 알린다", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ code: "NOT_FOUND", message: "없어요" }), { status: 404, headers: { "content-type": "application/json" } }));
    const api = new HttpExplainApi("", fetchImpl);
    await expect(api.getCourseOverview(COURSE)).rejects.toMatchObject({ status: 404 });
  });
});
