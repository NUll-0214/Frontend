import { describe, expect, it } from "vitest";
import type { ClassMap, MapGoal } from "@/domain/types";
import { weakestGoal } from "./ClassMapView";

const goal = (index: number, understood: number, partial: number, not_explained: number, pending = 0): MapGoal => ({
  index,
  text: `목표 ${index + 1}`,
  asked: understood + partial + not_explained + pending,
  counts: { understood, partial, not_explained, pending },
  entries: [],
});
const map = (goals: MapGoal[]): ClassMap => ({ assignment_id: "a", goals, students: [] });

describe("weakestGoal", () => {
  it("설명하지 못한 비율이 가장 높은 것을 고른다", () => {
    expect(weakestGoal(map([goal(0, 15, 4, 3), goal(1, 4, 5, 13), goal(2, 9, 6, 7)]))).toBe(1);
  });
  it("모두 잘 설명했으면 고르지 않는다", () => {
    expect(weakestGoal(map([goal(0, 20, 1, 0), goal(1, 18, 2, 1)]))).toBeNull();
  });
  it("판단된 학생이 너무 적으면 고르지 않는다", () => {
    expect(weakestGoal(map([goal(0, 0, 0, 2, 20)]))).toBeNull();
  });
});
