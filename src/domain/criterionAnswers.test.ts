import { describe, expect, it } from "vitest";
import type { Verdict } from "./types";
import {
  answerKey,
  applyJudgments,
  bulkLookCount,
  bulkTargets,
  formatDuration,
  moveCursor,
  nextAfterJudge,
  splitLanes,
  stepAdjust,
  type Adjust,
  type CriterionAnswer,
  type CriterionAnswers,
} from "./criterionAnswers";

function ans(id: string, verdict: Verdict, extra: Partial<CriterionAnswer> = {}): CriterionAnswer {
  return {
    session_id: id,
    student_name: id,
    question_id: `${id}-q`,
    question: "표시한 표에서 이 중재가 왜 효과가 있나요?",
    verdict,
    ai_verdict: verdict,
    by_professor: false,
    adjust: 0,
    comment: "",
    summary: `${id} 요약`,
    quote: null,
    concepts_explained: [],
    concepts_missing: [],
    look: null,
    needs_check: false,
    audio_url: null,
    duration_sec: null,
    ...extra,
  };
}

const LOOK = { code: "between_levels", label_ko: "두 수준 사이에 걸쳐 있어요" };

function data(answers: CriterionAnswer[]): CriterionAnswers {
  return {
    assignment_id: "a1",
    criterion: {
      index: 1,
      title: "기전 설명",
      weight: 40,
      levels: { understood: "u", partial: "p", not_explained: "n" },
      ask: "몸속 과정을 묻는다",
      fixed_question: null,
    },
    counts: { understood: 0, partial: 0, not_explained: 0 },
    judged: 0,
    total: answers.length,
    answers,
  };
}

const keys = (list: CriterionAnswer[]) => list.map((a) => a.session_id);

describe("세 줄로 나누기", () => {
  it("판정별로 나누고 줄 안 순서는 서버 순서 그대로", () => {
    const lanes = splitLanes([ans("다", "partial"), ans("가", "understood"), ans("나", "partial"), ans("라", "not_explained")]);
    expect(keys(lanes.understood)).toEqual(["가"]);
    expect(keys(lanes.partial)).toEqual(["다", "나"]);
    expect(keys(lanes.not_explained)).toEqual(["라"]);
  });
});

describe("묶어서 확정 대상", () => {
  it("직접 볼 답과 이미 교수가 판단한 답은 빠진다", () => {
    const lane = [
      ans("s1", "partial"),
      ans("s2", "partial", { look: LOOK }),
      ans("s3", "partial", { by_professor: true }),
      ans("s4", "partial", { adjust: 1 }),
    ];
    expect(bulkTargets(lane)).toEqual([
      { session_id: "s1", question_id: "s1-q", verdict: "partial", adjust: 0 },
      { session_id: "s4", question_id: "s4-q", verdict: "partial", adjust: 1 },
    ]);
    expect(bulkLookCount(lane)).toBe(1);
  });

  it("대상이 없으면 빈 목록(버튼을 숨긴다)", () => {
    expect(bulkTargets([ans("s1", "understood", { look: LOOK }), ans("s2", "understood", { by_professor: true })])).toEqual([]);
  });

  it("교수가 판단한 직접 볼 답은 빠지는 수에 세지 않는다", () => {
    expect(bulkLookCount([ans("s1", "partial", { look: LOOK, by_professor: true })])).toBe(0);
  });
});

describe("키보드로 카드 고르기", () => {
  const lanes = splitLanes([
    ans("u1", "understood"),
    ans("u2", "understood"),
    ans("p1", "partial"),
    ans("p2", "partial"),
    ans("p3", "partial"),
    ans("n1", "not_explained"),
  ]);
  const k = (id: string) => `${id}:${id}-q`;

  it("처음에는 첫 카드를 고른다", () => {
    expect(moveCursor(lanes, null, "down")).toBe(k("u1"));
  });

  it("↑↓는 같은 줄 안에서 움직이고 끝에서 멈춘다", () => {
    expect(moveCursor(lanes, k("p1"), "down")).toBe(k("p2"));
    expect(moveCursor(lanes, k("p3"), "down")).toBe(k("p3"));
    expect(moveCursor(lanes, k("p1"), "up")).toBe(k("p1"));
  });

  it("←→는 옆 줄의 같은 높이로, 그 줄이 짧으면 맨 아래로", () => {
    expect(moveCursor(lanes, k("u2"), "right")).toBe(k("p2"));
    expect(moveCursor(lanes, k("p3"), "right")).toBe(k("n1"));
    expect(moveCursor(lanes, k("p3"), "left")).toBe(k("u2"));
    expect(moveCursor(lanes, k("u1"), "left")).toBe(k("u1"));
  });

  it("빈 줄은 건너뛴다", () => {
    const gap = splitLanes([ans("u1", "understood"), ans("n1", "not_explained")]);
    expect(moveCursor(gap, k("u1"), "right")).toBe(k("n1"));
    expect(moveCursor(gap, k("n1"), "left")).toBe(k("u1"));
  });

  it("고른 카드가 사라졌으면 첫 카드, 카드가 없으면 null", () => {
    expect(moveCursor(lanes, "없음", "down")).toBe(k("u1"));
    expect(moveCursor(splitLanes([]), null, "down")).toBeNull();
  });

  it("판단 뒤에는 같은 줄의 바로 아래, 없으면 바로 위 카드", () => {
    expect(nextAfterJudge(lanes, k("p1"))).toBe(k("p2"));
    expect(nextAfterJudge(lanes, k("p3"))).toBe(k("p2"));
    expect(nextAfterJudge(lanes, k("n1"))).toBe(k("n1"));
  });
});

describe("판단을 바로 반영하기", () => {
  it("판단한 카드는 그 줄로 옮겨 가고 다른 카드 순서는 그대로", () => {
    const before = data([ans("가", "understood"), ans("다", "understood"), ans("나", "partial"), ans("라", "partial", { look: LOOK })]);
    const after = applyJudgments(before, [{ session_id: "라", question_id: "라-q", verdict: "understood", adjust: 0 }]);
    expect(keys(after.answers)).toEqual(["가", "다", "라", "나"]);
    const moved = after.answers.find((a) => a.session_id === "라")!;
    expect(moved).toMatchObject({ verdict: "understood", by_professor: true, look: null });
    expect(after.counts).toEqual({ understood: 3, partial: 1, not_explained: 0 });
    expect(after.judged).toBe(1);
    expect(after.total).toBe(4);
  });

  it("조정이 큰 카드는 그 줄의 앞쪽, 같은 조정이면 이름 순 자리에", () => {
    const before = data([ans("가", "partial"), ans("마", "partial"), ans("다", "not_explained")]);
    const up = applyJudgments(before, [{ session_id: "다", question_id: "다-q", verdict: "partial", adjust: 1 }]);
    expect(keys(up.answers)).toEqual(["다", "가", "마"]);
    const mid = applyJudgments(before, [{ session_id: "다", question_id: "다-q", verdict: "partial", adjust: 0 }]);
    expect(keys(mid.answers)).toEqual(["가", "다", "마"]);
  });

  it("그대로 확정하면 제자리에 남는다", () => {
    const before = data([ans("마", "partial"), ans("가", "partial")]);
    const after = applyJudgments(before, [{ session_id: "마", question_id: "마-q", verdict: "partial", adjust: 0 }]);
    expect(keys(after.answers)).toEqual(["마", "가"]);
    expect(after.answers[0]!.by_professor).toBe(true);
  });

  it("묶음 확정은 여러 카드를 한 번에 교수 판단으로 바꾼다", () => {
    const before = data([ans("가", "understood"), ans("나", "understood")]);
    const after = applyJudgments(before, bulkTargets(before.answers));
    expect(after.answers.every((a) => a.by_professor)).toBe(true);
    expect(after.judged).toBe(2);
  });
});

describe("조정·길이", () => {
  it("조정은 -1 ~ +1 안에서 한 칸씩", () => {
    const cases: Array<[Adjust, 1 | -1, Adjust]> = [[0, 1, 1], [1, 1, 1], [0, -1, -1], [-1, -1, -1], [1, -1, 0]];
    for (const [from, step, to] of cases) expect(stepAdjust(from, step)).toBe(to);
  });

  it("녹음 길이는 분:초, 모르면 null", () => {
    expect(formatDuration(30)).toBe("0:30");
    expect(formatDuration(75.4)).toBe("1:15");
    expect(formatDuration(null)).toBeNull();
  });

  it("답 열쇠는 응시와 질문을 함께 묶는다", () => {
    expect(answerKey({ session_id: "s", question_id: "q" })).toBe("s:q");
  });
});
