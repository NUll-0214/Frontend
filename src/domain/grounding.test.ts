import { describe, expect, it } from "vitest";
import { cleanQuotes, describeFlag, describeFlags, quoteCells } from "./grounding";

describe("describeFlag", () => {
  it("근거 확인 필요에는 과제에 없는 내용을 말했을 수 있다는 설명을 붙인다", () => {
    expect(describeFlag("근거 확인 필요")).toEqual({
      flag: "근거 확인 필요",
      label: "근거 확인 필요",
      explain: "질문이 과제에 없는 내용을 말했을 수 있어요",
    });
  });

  it("지엽적일 수 있음에는 핵심이 아닌 곳을 물었을 수 있다는 설명을 붙인다", () => {
    expect(describeFlag(" 지엽적일 수 있음 ").explain).toBe("과제의 핵심이 아닌 곳을 물었을 수 있어요");
  });

  it("요약 근거 확인 필요는 요약을 확인하라고 말한다", () => {
    const n = describeFlag("요약 근거 확인 필요");
    expect(n.label).toBe("요약 확인 필요");
    expect(n.explain).toBe("이 요약은 확인이 필요해요");
  });

  it("콜론으로 세부 내용이 붙은 표시는 이름과 설명으로 나눈다", () => {
    expect(describeFlag("틀에서 벗어남: '용량 계산'을(를) 물음")).toEqual({
      flag: "틀에서 벗어남: '용량 계산'을(를) 물음",
      label: "틀에서 벗어남",
      explain: "'용량 계산'을(를) 물음",
    });
  });

  it("모르는 표시는 이름만 보인다", () => {
    expect(describeFlag("새 표시")).toEqual({ flag: "새 표시", label: "새 표시", explain: null });
  });
});

describe("describeFlags", () => {
  it("빈 값과 중복을 뺀다", () => {
    expect(describeFlags(["근거 확인 필요", "", "근거 확인 필요 ", "지엽적일 수 있음"]).map((n) => n.label)).toEqual([
      "근거 확인 필요",
      "지엽적일 수 있음",
    ]);
  });

  it("없으면 빈 목록", () => {
    expect(describeFlags(undefined)).toEqual([]);
    expect(describeFlags(null)).toEqual([]);
  });
});

describe("cleanQuotes", () => {
  it("감싼 따옴표와 공백을 걷고 빈 값·중복을 뺀다", () => {
    expect(cleanQuotes(['  "수분 섭취를 늘린다" ', "“수분 섭취를 늘린다”", "", "  ", "SpO2 91%"])).toEqual(["수분 섭취를 늘린다", "SpO2 91%"]);
  });

  it("없으면 빈 목록", () => {
    expect(cleanQuotes(undefined)).toEqual([]);
  });
});

describe("quoteCells", () => {
  it("표 한 행을 옮긴 인용은 칸으로 나눈다", () => {
    expect(quoteCells("1 | 비효과적 기도청결 | 과도한 기관지 분비물")).toEqual(["1", "비효과적 기도청결", "과도한 기관지 분비물"]);
  });

  it("표가 아니면 한 덩어리로 둔다", () => {
    expect(quoteCells("a|b 는 그대로")).toEqual(["a|b 는 그대로"]);
  });
});
