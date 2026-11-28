import { describe, expect, it } from "vitest";
import {
  applyShow,
  DEFAULT_RESULTS_SHOW,
  formatDuration,
  formatReleasedAt,
  formatScore,
  narrowResult,
  previewResult,
  resultNotice,
  resultsOf,
  type ReadyResult,
} from "./results";

const ready = (): ReadyResult => ({
  status: "ready",
  student_name: "강지우",
  professor_name: "김지원",
  assignment: { course: "성인간호학실습 Ⅱ", title: "폐렴 환자 사례 간호과정 보고서" },
  released_at: "2026-11-26T14:10:00Z",
  score: { value: 65, max: 100, rank: 8, total: 22 },
  items: [
    {
      order: 1,
      criterion_title: "사정 자료를 근거로 간호진단의 우선순위를 설명할 수 있다",
      verdict: "understood",
      verdict_label_ko: "이해함",
      comment: "사정 자료 두 개를 진단과 잘 이었어요.",
      question: "표시한 표에서 SpO2가 91%까지 …",
      answers: [{ turn_id: "t1", kind: "main", prompt: "질문", transcript: "답", audio_url: "/api/sessions/s1/result/audio/t1", duration_sec: 30 }],
      review_points: ["섬모 운동"],
    },
  ],
});

describe("resultsOf", () => {
  it("필드가 없는 옛 서버면 공개 전·준비 0명·기본 스위치로 본다", () => {
    expect(resultsOf({})).toEqual({ released: false, released_at: null, ready: 0, show: DEFAULT_RESULTS_SHOW });
  });

  it("빠진 스위치는 기본값으로 채운다", () => {
    const r = resultsOf({ results: { released: true, released_at: "x", ready: 3, show: { score: true } as never } });
    expect(r.show).toEqual({ ...DEFAULT_RESULTS_SHOW, score: true });
    expect(r.ready).toBe(3);
  });
});

describe("narrowResult", () => {
  it("공개 전·판단 전에는 서버가 더 실어 보내도 상태만 남긴다", () => {
    const leaked = { ...ready(), status: "waiting" };
    expect(narrowResult(leaked)).toEqual({ status: "waiting" });
    expect(narrowResult({ ...ready(), status: "not_released" })).toEqual({ status: "not_released" });
  });

  it("모르는 모양이면 null", () => {
    expect(narrowResult(null)).toBeNull();
    expect(narrowResult({ status: "weird" })).toBeNull();
    expect(narrowResult("ready")).toBeNull();
  });

  it("ready는 그대로, 빠진 items·score는 비운다", () => {
    expect(narrowResult(ready())).toEqual(ready());
    const r = narrowResult({ status: "ready", student_name: "a", professor_name: "b", assignment: { course: "", title: "" }, released_at: null });
    expect(r).toMatchObject({ status: "ready", items: [], score: null });
  });
});

describe("applyShow", () => {
  it("끈 항목은 지운다", () => {
    const r = applyShow(ready(), { comment: false, answers: false, review_points: false, score: false });
    expect(r.score).toBeNull();
    expect(r.items[0]).toMatchObject({ comment: null, answers: null, review_points: null, verdict: "understood" });
  });

  it("켠 항목은 그대로, 빈 한마디는 숨긴다", () => {
    const base = ready();
    base.items[0]!.comment = "  ";
    const r = applyShow(base, { comment: true, answers: true, review_points: true, score: true });
    expect(r.score).toEqual(base.score);
    expect(r.items[0]!.comment).toBeNull();
    expect(r.items[0]!.answers).toHaveLength(1);
    expect(r.items[0]!.review_points).toEqual(["섬모 운동"]);
  });
});

describe("previewResult", () => {
  it("과제의 수업·제목·기준을 쓰고 기준마다 카드를 만든다", () => {
    const r = previewResult({ course: "일반화학실험", title: "아세트산 정량", criteria: [{ title: "기준 A" }, { title: "기준 B" }] }, "김지원");
    expect(r.assignment).toEqual({ course: "일반화학실험", title: "아세트산 정량" });
    expect(r.professor_name).toBe("김지원");
    expect(r.items.map((x) => x.criterion_title)).toEqual(["기준 A", "기준 B"]);
    expect(r.items.map((x) => x.verdict)).toEqual(["understood", "partial"]);
  });

  it("기준이 없으면 예시 카드 하나", () => {
    expect(previewResult({ course: "c", title: "t", criteria: [] }, "p").items).toHaveLength(1);
  });
});

describe("문구", () => {
  it("시간·점수", () => {
    expect(formatDuration(30.4)).toBe("0:30");
    expect(formatDuration(75)).toBe("1:15");
    expect(formatDuration(Number.NaN)).toBe("0:00");
    expect(formatScore(65)).toBe("65");
    expect(formatScore(65.25)).toBe("65.3");
  });

  it("공개 시각은 읽지 못하면 빈 글자", () => {
    expect(formatReleasedAt(null)).toBe("");
    expect(formatReleasedAt("nope")).toBe("");
    expect(formatReleasedAt("2026-11-26T14:10:00")).toBe("11월 26일 14:10");
  });

  it("응시 끝 안내는 ready일 때만 결과가 나왔다고 말한다", () => {
    expect(resultNotice("ready")).toMatchObject({ title: "결과가 나왔어요", ready: true });
    expect(resultNotice("waiting")).toMatchObject({ title: "교수님이 확인 중이에요", ready: false });
    expect(resultNotice("not_released").ready).toBe(false);
  });
});
