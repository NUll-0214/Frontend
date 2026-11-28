import { describe, expect, it } from "vitest";
import type { ReportAttempt, ReportTurn } from "./types";
import { basisOf, bestQuote, coverageOf, firstSentence, followUpMiss, stems, type BasisSource } from "./basis";

const attempt = (transcript: string, over: Partial<ReportAttempt> = {}): ReportAttempt => ({
  number: 1,
  transcript,
  duration_sec: 10,
  channel: "voice",
  recorded_at: "2026-11-26T10:00:00Z",
  audio_url: null,
  label: null,
  is_counted: true,
  timeline: { shown_at_ms: 0, record_started_ms: 0, speech_onset_ms: 0, speech_segments: [], end_ms: 10_000, visibility_events: [], interjections_shown: [] },
  ...over,
});
const turn = (id: string, kind: ReportTurn["kind"], answers: string[]): ReportTurn => ({
  id,
  kind,
  prompt: `${id} 물음`,
  reason: null,
  time_limit_sec: 90,
  attempts: answers.map((a, i) => attempt(a, { number: i + 1 })),
});

const MAIN = "평가 결과 우하엽 수포음이 지속되는 경우, 분비물 배출을 위한 중재를 강화해야 합니다. 체위배액과 흉부 물리요법을 추가하겠습니다.";
const FOLLOW = "어… 오른쪽이니까… 오른쪽으로 눕히는…? 아, 아닌가. 음, 그 부분은 잘 모르겠습니다.";

const source = (over: Partial<BasisSource> = {}): BasisSource => ({
  verdict: "not_explained",
  criterion: { index: 2, title: "평가 후 계획", levels: { understood: "구체적으로 말한다", partial: "근거를 대지 못한다", not_explained: "일반론만 말한다" } },
  concepts_explained: ["남은 문제를 우하엽으로 특정", "중재 수정(체위배액·타진)"],
  concepts_missing: ["악화 가능성 보고"],
  evidence_quotes: ["평가 결과 우하엽 수포음이 지속되는 경우, 분비물 배출을 위한 중재를 강화해야 합니다.", "체위배액과 흉부 물리요법을 추가하겠습니다."],
  turns: [turn("q3-t1", "main", [MAIN]), turn("q3-t2", "follow_up", [FOLLOW])],
  ...over,
});

describe("basisOf — 서버가 basis를 주면", () => {
  it("그대로 쓰고, 빈 수준 문장은 null로 둔다", () => {
    const b = basisOf(
      source({
        basis: {
          level: "partial",
          level_sentence: "  ",
          said: [{ concept: "분비물 점도 감소", quote: "물을 많이 마시면 가래가 묽어지니까요.", turn_id: "q2-t1" }],
          missing: [{ concept: "섬모·기침으로 배출", asked_quote: "몸속에서 일어나는 순서대로", asked_turn_id: "q2-t1" }],
          unasked: ["수분 섭취량"],
        },
      }),
    );
    expect(b.level).toBe("partial");
    expect(b.level_sentence).toBeNull();
    expect(b.said[0]?.quote).toBe("물을 많이 마시면 가래가 묽어지니까요.");
    expect(b.missing[0]?.asked_quote).toBe("몸속에서 일어나는 순서대로");
    expect(b.unasked).toEqual(["수분 섭취량"]);
  });
});

describe("basisOf — basis가 없을 때(구버전 서버·예전 리포트)의 대체", () => {
  it("말한 개념마다 낱말이 가장 많이 겹치는 근거 구절을 글자 그대로 붙이고 그 턴을 찾는다", () => {
    const b = basisOf(source());
    expect(b.level).toBe("not_explained");
    expect(b.level_sentence).toBe("일반론만 말한다");
    expect(b.said).toEqual([
      { concept: "남은 문제를 우하엽으로 특정", quote: "평가 결과 우하엽 수포음이 지속되는 경우, 분비물 배출을 위한 중재를 강화해야 합니다.", turn_id: "q3-t1" },
      { concept: "중재 수정(체위배액·타진)", quote: "체위배액과 흉부 물리요법을 추가하겠습니다.", turn_id: "q3-t1" },
    ]);
    // 인용은 학생 답에 글자 그대로 있다
    for (const s of b.said) expect(MAIN).toContain(s.quote!);
  });

  it("빠진 개념은 물은 구절 없이(null) 개념만 남기고, 묻지 않은 내용은 concepts_unasked에서 읽는다", () => {
    const b = basisOf(source({ concepts_unasked: ["가족 교육"] }));
    expect(b.missing).toEqual([{ concept: "악화 가능성 보고", asked_quote: null, asked_turn_id: null }]);
    expect(b.unasked).toEqual(["가족 교육"]);
    expect(basisOf(source()).unasked).toEqual([]);
  });

  it("겹치는 낱말이 없으면 인용을 지어내지 않고 null", () => {
    const b = basisOf(source({ concepts_explained: ["산소 포화도 해석"], evidence_quotes: ["체위배액과 흉부 물리요법을 추가하겠습니다."] }));
    expect(b.said).toEqual([{ concept: "산소 포화도 해석", quote: null, turn_id: null }]);
  });

  it("기준이 없거나 수준 문장이 비면 수준 문장은 null", () => {
    expect(basisOf(source({ criterion: null })).level_sentence).toBeNull();
    expect(basisOf(source({ criterion: { index: 0, title: "t", levels: { understood: "", partial: "", not_explained: "" } } })).level_sentence).toBeNull();
  });
});

describe("낱말 견주기", () => {
  it("조사를 떼고 두 글자 이상만 남긴다", () => {
    expect(stems("남은 문제를 우하엽으로 특정")).toEqual(["남은", "문제", "우하엽", "특정"]);
  });
  it("같은 점수면 앞의 인용", () => {
    expect(bestQuote("우하엽", ["우하엽 하나", "우하엽 둘"])).toBe("우하엽 하나");
  });
});

describe("꼬리질문에 답하지 못함", () => {
  it("꼬리 포함률이 0이고 꼬리 답이 있으면 그 턴과 첫 문장(말줄임표에서는 끊지 않음)", () => {
    expect(followUpMiss({ follow_up_coverage: 0, turns: source().turns })).toEqual({ turnId: "q3-t2", quote: "어… 오른쪽이니까… 오른쪽으로 눕히는…?" });
  });
  it("포함률이 0이 아니거나 꼬리 답이 없으면 null", () => {
    expect(followUpMiss({ follow_up_coverage: 0.5, turns: source().turns })).toBeNull();
    expect(followUpMiss({ follow_up_coverage: 0, turns: [turn("t1", "main", [MAIN])] })).toBeNull();
    expect(followUpMiss({ follow_up_coverage: null, turns: source().turns })).toBeNull();
  });
  it("첫 문장: 부호가 없으면 전체", () => {
    expect(firstSentence("  모르겠어요  ")).toBe("모르겠어요");
    expect(firstSentence("하나입니다. 둘입니다.")).toBe("하나입니다.");
  });
});

describe("물은 내용 가운데 몇 개를 말했나", () => {
  const b = basisOf(source());
  it("말한 것 + 빠진 것 = 물은 내용, 포함률을 개수로", () => {
    expect(coverageOf({ main_coverage: 0.67, follow_up_coverage: 0, turns: source().turns }, b)).toEqual({ asked: 3, main: 2, follow: 0 });
  });
  it("꼬리질문 답이 없으면 본 답만", () => {
    expect(coverageOf({ main_coverage: 1, follow_up_coverage: null, turns: [turn("t1", "main", [MAIN])] }, b)).toEqual({ asked: 3, main: 3, follow: null });
  });
  it("물은 내용이 없으면 null", () => {
    expect(coverageOf({ main_coverage: 1, follow_up_coverage: null, turns: [] }, { said: [], missing: [] })).toBeNull();
  });
});
