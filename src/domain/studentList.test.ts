import { describe, expect, it } from "vitest";
import type { ReportAttempt, ReportItem, ReportTurn, SessionListItem } from "./types";
import { firstSentence, judgedMarks, previewOf, wholeScore } from "./studentList";

const attempt = (over: Partial<ReportAttempt>): ReportAttempt => ({
  number: 1,
  transcript: "",
  duration_sec: 10,
  channel: "voice",
  recorded_at: "2026-11-26T05:00:00Z",
  audio_url: null,
  label: null,
  is_counted: true,
  timeline: { shown_at_ms: null, record_started_ms: null, speech_onset_ms: null, speech_segments: [], end_ms: null, visibility_events: [], interjections_shown: [] },
  ...over,
});

const turn = (kind: ReportTurn["kind"], attempts: ReportAttempt[]): ReportTurn => ({ id: kind, kind, prompt: "", reason: null, time_limit_sec: 90, attempts });

const item = (over: Partial<ReportItem>): ReportItem =>
  ({
    question_id: "q1",
    summary: "가래를 원인으로 봄",
    evidence_quotes: [],
    transcript: "",
    answer_audio_url: null,
    turns: [],
    ...over,
  }) as ReportItem;

describe("firstSentence", () => {
  it("마침표·물음표·느낌표까지 자른다", () => {
    expect(firstSentence("음, 가래 때문이에요. 그리고 기침도요.")).toBe("음, 가래 때문이에요.");
    expect(firstSentence("왜 그럴까요? 잘 모르겠어요")).toBe("왜 그럴까요?");
  });
  it("줄바꿈에서 자르고, 끝이 없으면 전부", () => {
    expect(firstSentence("첫 줄\n둘째 줄")).toBe("첫 줄");
    expect(firstSentence("  끝맺지 않은 말  ")).toBe("끝맺지 않은 말");
  });
  it("소수점은 문장 끝으로 보지 않는다", () => {
    expect(firstSentence("0.1몰이라서요. 그래서")).toBe("0.1몰이라서요.");
  });
  it("빈 글이면 null", () => {
    expect(firstSentence("   ")).toBeNull();
  });
});

describe("previewOf", () => {
  it("인용은 근거 구절의 첫 번째(원문 그대로), 녹음은 본 답에서 센 시도", () => {
    const card = previewOf(
      item({
        evidence_quotes: ["수분이 많아지면 가래가 묽어져서요.", "다른 구절"],
        turns: [
          turn("main", [attempt({ number: 1, audio_url: "/a/1", is_counted: false }), attempt({ number: 2, audio_url: "/a/2", is_counted: true })]),
          turn("follow_up", [attempt({ audio_url: "/a/f" })]),
        ],
      }),
    );
    expect(card).toEqual({ summary: "가래를 원인으로 봄", quote: "수분이 많아지면 가래가 묽어져서요.", audioUrl: "/a/2" });
  });

  it("근거 구절이 없으면 본 답 받아쓴 글의 첫 문장, 센 시도가 없으면 마지막 시도", () => {
    const card = previewOf(
      item({
        transcript: "본 답 전체. 꼬리 답",
        turns: [turn("main", [attempt({ transcript: "처음 말. 뒤", audio_url: "/a/1", is_counted: false }), attempt({ transcript: "다시 말해 볼게요. 음", audio_url: null, is_counted: false })])],
      }),
    );
    expect(card.quote).toBe("다시 말해 볼게요.");
    expect(card.audioUrl).toBeNull();
  });

  it("본 질문 차례가 없으면 답 전체의 첫 문장과 답 녹음", () => {
    const card = previewOf(item({ transcript: "답 전체예요. 더", answer_audio_url: "/a/answer" }));
    expect(card.quote).toBe("답 전체예요.");
    expect(card.audioUrl).toBe("/a/answer");
  });

  it("받아쓴 글도 없으면 인용은 null", () => {
    expect(previewOf(item({})).quote).toBeNull();
  });
});

describe("judgedMarks · wholeScore", () => {
  it("판단 점은 질문 순서대로, 교수가 판단한 질문만 채운다", () => {
    const row = {
      questions: [
        { id: "b", order: 2, professor_verdict: "partial" },
        { id: "a", order: 1, professor_verdict: null },
        { id: "c", order: 3, professor_verdict: null },
      ],
    } as unknown as SessionListItem;
    expect(judgedMarks(row)).toEqual([false, true, false]);
  });

  it("점수는 정수로 반올림한다", () => {
    expect(wholeScore(83.5)).toBe(84);
    expect(wholeScore(50.4)).toBe(50);
  });
});
