import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { practiceHeard, useNoVoiceHint } from "./practice";

describe("practiceHeard: 연습에서 목소리가 잡혔는지", () => {
  it("말한 구간이 없으면 안 들린 것이다", () => {
    expect(practiceHeard([])).toBe(false);
  });
  it("0.2초 구간 하나는 짧은 잡음으로 보고 안 들린 것이다", () => {
    expect(practiceHeard([[1000, 1200]])).toBe(false);
  });
  it("0.3초 구간 둘은 합쳐 0.6초라 들린 것이다", () => {
    expect(
      practiceHeard([
        [1000, 1300],
        [2000, 2300],
      ]),
    ).toBe(true);
  });
  it("1초 구간 하나는 들린 것이다", () => {
    expect(practiceHeard([[500, 1500]])).toBe(true);
  });
});

describe("useNoVoiceHint: 녹음 중 목소리가 안 잡히면 알린다", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

  /** 그릴 때마다 돌려준 값을 모두 모은다(한 번이라도 true가 비쳤는지 보려고). */
  function setup(afterMs: number, enabled: boolean) {
    const state = { level: 0 };
    const level = vi.fn(() => state.level);
    const seen: boolean[] = [];
    const hook = renderHook(
      ({ on }: { on: boolean }) => {
        const silent = useNoVoiceHint(level, afterMs, "q1-t1-f", on);
        seen.push(silent);
        return silent;
      },
      { initialProps: { on: enabled } },
    );
    return { ...hook, state, level, seen };
  }

  it("정한 시간 동안 조용하면 알린다", async () => {
    const t = setup(6000, true);
    await advance(5900);
    expect(t.result.current).toBe(false);
    await advance(200);
    expect(t.result.current).toBe(true);
  });

  it("그 안에 목소리가 한 번이라도 잡히면 그 녹음에서는 알리지 않는다", async () => {
    const t = setup(4000, true);
    await advance(1000);
    t.state.level = 0.3;
    await advance(200);
    t.state.level = 0;
    await advance(10_000);
    expect(t.result.current).toBe(false);
  });

  it("알린 뒤에 목소리가 잡히면 안내를 내린다", async () => {
    const t = setup(4000, true);
    await advance(4100);
    expect(t.result.current).toBe(true);
    t.state.level = 0.3;
    await advance(200);
    expect(t.result.current).toBe(false);
  });

  it("꺼져 있는 동안(질문을 읽어 주는 중)에는 타이머를 돌리지 않는다: 소리 크기를 재지도, 알리지도 않는다", async () => {
    const t = setup(6000, false);
    await advance(20_000);
    expect(t.level).not.toHaveBeenCalled();
    expect(t.seen).not.toContain(true);
  });

  it("읽기가 길어도 켜진 첫 그림에 안내가 비치지 않고, 켜진 순간부터 처음부터 센다", async () => {
    const t = setup(6000, false);
    await advance(16_000); // 읽는 데 16초(기준 6초를 훌쩍 넘긴다)
    t.rerender({ on: true });
    expect(t.seen).not.toContain(true);
    await advance(5900);
    expect(t.seen).not.toContain(true);
    await advance(200);
    expect(t.result.current).toBe(true);
  });

  it("알리던 중에 꺼지면 바로 내린다", async () => {
    const t = setup(4000, true);
    await advance(4100);
    expect(t.result.current).toBe(true);
    t.rerender({ on: false });
    expect(t.result.current).toBe(false);
  });
});
