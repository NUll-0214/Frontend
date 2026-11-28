import { describe, expect, it } from "vitest";
import { SegmentAccumulator } from "./segments";

const opts = { threshold: 0.1, hangoverMs: 300, minSegmentMs: 150 };

describe("SegmentAccumulator", () => {
  it("짧은 숨은 같은 구간으로 묶고, 긴 침묵에서 구간을 닫는다", () => {
    const a = new SegmentAccumulator(opts);
    a.active = true;
    for (let t = 0; t <= 2000; t += 50) {
      const loud = (t >= 1000 && t < 1500) || (t >= 1600 && t < 1900);
      a.push(t, loud ? 0.5 : 0.01);
    }
    expect(a.finish(2000)).toEqual([[1000, 1850]]);
  });

  it("너무 짧은 소리는 잡음으로 버린다", () => {
    const a = new SegmentAccumulator(opts);
    a.active = true;
    a.push(100, 0.5);
    a.push(150, 0.01);
    a.push(600, 0.01);
    expect(a.finish(700)).toEqual([]);
  });

  it("끝날 때 열려 있는 구간도 닫는다", () => {
    const a = new SegmentAccumulator(opts);
    a.active = true;
    a.push(0, 0.5);
    a.push(400, 0.5);
    expect(a.finish(420)).toEqual([[0, 420]]);
  });
});
