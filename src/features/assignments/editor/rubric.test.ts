import { describe, expect, it } from "vitest";
import { cleanCriteria, criteriaProblems, emptyCriterion, evenWeights, isEvenSplit, spreadWeights, weightProblems, weightTotal, weightsChosen } from "./rubric";

describe("rubric", () => {
  it("빈 기준은 무엇을 채워야 하는지 알려 준다", () => {
    const problems = criteriaProblems([emptyCriterion()]);
    expect(problems).toEqual([
      "기준 1의 이름을 적어 주세요.",
      "기준 1에서 '이해함'이 어떤 모습인지 적어 주세요.",
      "기준 1에서 무엇을 물을지 적어 주세요.",
    ]);
  });
  it("고정 질문이 있으면 '무엇을 물을지'는 비어도 된다", () => {
    const c = emptyCriterion("근거를 설명할 수 있다");
    c.levels.understood = "자료 두 개를 잇는다";
    c.blueprint.fixed_question = "이 판단의 근거는 무엇인가요?";
    expect(criteriaProblems([c])).toEqual([]);
  });
  it("저장할 때 공백을 정리하고 빈 고정 질문은 없앤다", () => {
    const c = emptyCriterion("  제목 ");
    c.blueprint.fixed_question = "   ";
    const [out] = cleanCriteria([c]);
    expect(out?.title).toBe("제목");
    expect(out?.blueprint.fixed_question).toBeNull();
    expect(out?.index).toBe(0);
  });
});

// ── 멘토링 반영: 배점(백엔드 #23) ──
describe("배점", () => {
  const withWeights = (...ws: Array<number | undefined>) => ws.map((weight, i) => ({ ...emptyCriterion(`기준 ${i + 1}`), weight }));

  it("100을 고르게 나누고 나머지는 앞 기준부터(서버와 같은 값)", () => {
    expect(evenWeights(1)).toEqual([100]);
    expect(evenWeights(2)).toEqual([50, 50]);
    expect(evenWeights(3)).toEqual([34, 33, 33]);
    expect(evenWeights(4)).toEqual([25, 25, 25, 25]);
    expect(evenWeights(0)).toEqual([]);
    expect(spreadWeights(withWeights(undefined, 70, 1)).map((c) => c.weight)).toEqual([34, 33, 33]);
  });

  it("모두 비우거나 모두 적어야 하고, 적은 값은 1~100 정수", () => {
    expect(weightProblems(withWeights(undefined, undefined))).toEqual([]);
    expect(weightProblems(withWeights(60, 40))).toEqual([]);
    expect(weightProblems(withWeights(60, undefined))).toEqual(["배점은 모든 기준에 적거나 모두 비워 주세요."]);
    expect(weightProblems(withWeights(0, 101, 2.5))).toHaveLength(3);
    // 저장 전 검사(criteriaProblems)에도 들어간다
    expect(criteriaProblems(withWeights(60, undefined))).toContain("배점은 모든 기준에 적거나 모두 비워 주세요.");
  });

  it("고르게 나눈 값·모두 비움은 보내지 않고(서버가 같게 나눈다), 교수가 정한 값만 weight로 보낸다", () => {
    expect(cleanCriteria(withWeights(34, 33, 33)).map((c) => c.weight)).toEqual([undefined, undefined, undefined]);
    expect(cleanCriteria(withWeights(undefined, undefined)).every((c) => !("weight" in c))).toBe(true);
    expect(cleanCriteria(withWeights(50, 30, 20)).map((c) => c.weight)).toEqual([50, 30, 20]);
  });

  it("과제를 열 때: 배점이 없거나(예전 서버) 고르게 나눈 값이면 교수가 정한 것으로 보지 않는다", () => {
    expect(weightsChosen(withWeights(undefined, undefined))).toBe(false);
    expect(weightsChosen(withWeights(50, 50))).toBe(false);
    expect(weightsChosen(withWeights(70, 30))).toBe(true);
    expect(isEvenSplit(withWeights(34, 33, 33))).toBe(true);
    expect(weightTotal(withWeights(50, undefined, 20))).toBe(70);
  });
});
