import { describe, expect, it } from "vitest";
import { courseHref, emphasisProblem, keywordLabel, nextPlan, parseKeywords, percentFlow, shortTitle, sparkPoints, stackBar, subjectParticle, watchTone } from "./course";

describe("courseHref", () => {
  it("한글·공백·로마 숫자가 섞인 수업 이름을 주소 한 조각으로 감싼다", () => {
    const href = courseHref("성인간호학실습 Ⅱ");
    expect(href).toBe(`/courses/${encodeURIComponent("성인간호학실습 Ⅱ")}`);
    expect(decodeURIComponent(href.slice("/courses/".length))).toBe("성인간호학실습 Ⅱ");
    expect(courseHref("a/b")).toBe("/courses/a%2Fb");
  });
});

describe("nextPlan — 자주 막힌 곳의 체크는 누를 때마다 돈다", () => {
  it("없음 → 다음 수업에서 다루기 → 다뤘어요 → 없음", () => {
    expect(nextPlan(null)).toBe("next");
    expect(nextPlan("next")).toBe("done");
    expect(nextPlan("done")).toBeNull();
  });
});

describe("stackBar — 판정 분포를 세로 막대 하나로 쌓는다", () => {
  it("아래에서 위로 설명 못함·부분 이해·이해함, 높이는 사람 수에 비례하고 합이 막대 높이와 같다", () => {
    const segs = stackBar({ understood: 31, partial: 36, not_explained: 23 }, 180);
    expect(segs.map((x) => x.verdict)).toEqual(["not_explained", "partial", "understood"]);
    expect(segs[0]!.height).toBeCloseTo(46);
    expect(segs[1]!.height).toBeCloseTo(72);
    expect(segs[2]!.height).toBeCloseTo(62);
    expect(segs.reduce((sum, x) => sum + x.height, 0)).toBeCloseTo(180);
    // 맨 아래 칸은 바닥에 붙고, 맨 위 칸은 0에서 시작한다
    expect(segs[0]!.y + segs[0]!.height).toBeCloseTo(180);
    expect(segs[2]!.y).toBe(0);
    // 칸끼리 겹치거나 벌어지지 않는다
    expect(segs[1]!.y + segs[1]!.height).toBeCloseTo(segs[0]!.y);
  });

  it("비율은 반올림한 %다", () => {
    expect(stackBar({ understood: 31, partial: 36, not_explained: 23 }, 100).map((x) => x.percent)).toEqual([26, 40, 34]);
  });

  it("0명인 판정은 칸을 만들지 않고, 판정이 하나도 없으면 빈 막대다", () => {
    expect(stackBar({ understood: 2, partial: 0, not_explained: 0 }, 100)).toEqual([{ verdict: "understood", y: 0, height: 100, percent: 100 }]);
    expect(stackBar({ understood: 0, partial: 0, not_explained: 0 }, 100)).toEqual([]);
  });
});

describe("sparkPoints — 학생 한 명의 점수 흐름을 작은 꺾은선 좌표로", () => {
  it("첫 과제는 왼쪽 끝, 마지막은 오른쪽 끝, 100%는 위 · 0%는 아래", () => {
    expect(sparkPoints([100, 50, 0], 120, 30, 4)).toEqual([
      { x: 4, y: 4, percent: 100 },
      { x: 60, y: 15, percent: 50 },
      { x: 116, y: 26, percent: 0 },
    ]);
  });

  it("응시하지 않은 과제(null)는 점을 건너뛰되 자리는 지킨다", () => {
    const pts = sparkPoints([62, null, 15], 120, 30, 4);
    expect(pts.map((p) => p.x)).toEqual([4, 116]);
  });

  it("과제가 하나면 가운데, 0~100 밖의 값은 끝에 붙인다", () => {
    expect(sparkPoints([40], 120, 30, 4)[0]!.x).toBe(60);
    expect(sparkPoints([130, -5], 100, 30, 4).map((p) => p.y)).toEqual([4, 26]);
  });
});

describe("글자 다듬기", () => {
  it("percentFlow: 점수를 반올림해 화살표로 잇고, 응시하지 않은 과제는 –", () => {
    expect(percentFlow([62, 40.4, 15])).toBe("62 → 40 → 15");
    expect(percentFlow([62, null, 15])).toBe("62 → – → 15");
  });

  it("shortTitle: 길면 줄이고 끝에 …", () => {
    expect(shortTitle("간호과정 보고서", 12)).toBe("간호과정 보고서");
    expect(shortTitle("폐렴 환자 사례 1차 — 사정과 간호진단", 11)).toBe("폐렴 환자 사례 1…");
    // 자른 자리 끝의 빈칸은 남기지 않는다
    expect(shortTitle("폐렴 환자 사례 1차 — 사정과 간호진단", 10)).toBe("폐렴 환자 사례…");
  });

  it("parseKeywords: 쉼표로 나누고 빈 칸·겹친 낱말을 뺀다", () => {
    expect(parseKeywords(" 심장, 신장 ,, 심장，수분")).toEqual(["심장", "신장", "수분"]);
    expect(parseKeywords("  ")).toEqual([]);
    expect(keywordLabel(["심장", "신장"])).toBe("심장·신장");
  });

  it("subjectParticle: 받침이 있으면 이, 없으면 가, 한글이 아니면 이(가)", () => {
    expect(subjectParticle("심장·신장")).toBe("이");
    expect(subjectParticle("체위")).toBe("가");
    expect(subjectParticle("SpO2")).toBe("이(가)");
    expect(subjectParticle("")).toBe("이(가)");
  });

  it("watchTone:내려감은 설명 못함 색, 오름은 이해함 색, 대면 확인 권장은 부분 이해 색", () => {
    expect(watchTone("falling")).toBe("not_explained");
    expect(watchTone("dropped")).toBe("not_explained");
    expect(watchTone("rising")).toBe("understood");
    expect(watchTone("checks")).toBe("partial");
    expect(watchTone("unknown")).toBe("plain");
  });
});

describe("emphasisProblem — 강조한 내용을 더하기 전에", () => {
  const ok = { text: "수분을 늘리기 전에는 심장과 신장 기능부터 본다.", keywords: ["심장", "신장"], source: "8주차 강의" };
  it("문제가 없으면 null(출처는 비워도 된다)", () => {
    expect(emphasisProblem(ok)).toBeNull();
    expect(emphasisProblem({ ...ok, source: "" })).toBeNull();
  });
  it("문장·낱말·출처의 범위를 서버와 같게 본다", () => {
    expect(emphasisProblem({ ...ok, text: "  " })).toBe("강조한 내용을 한 문장으로 적어 주세요.");
    expect(emphasisProblem({ ...ok, text: "가".repeat(201) })).toMatch("200자");
    expect(emphasisProblem({ ...ok, keywords: [] })).toMatch("낱말을 하나 이상");
    expect(emphasisProblem({ ...ok, keywords: ["1", "2", "3", "4", "5", "6"] })).toMatch("5개까지");
    expect(emphasisProblem({ ...ok, keywords: ["가".repeat(21)] })).toMatch("20자");
    expect(emphasisProblem({ ...ok, source: "가".repeat(61) })).toMatch("60자");
  });
});
