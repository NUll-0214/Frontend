import { describe, expect, it } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { Zzong, zzongArt } from "./Zzong";

function box(container: HTMLElement) {
  const el = container.firstElementChild as SVGSVGElement;
  return { el, dots: Array.from(el.querySelectorAll("[data-dot]")) };
}
/** viewBox의 [x, y, 너비, 높이] */
const view = (el: SVGSVGElement) => (el.getAttribute("viewBox") ?? "").split(" ").map(Number);

describe("zzongArt: 기분·자세 → 그림", () => {
  it("기분마다 맞는 자세를 고른다", () => {
    expect(zzongArt("idle")).toBe("default");
    expect(zzongArt("ask")).toBe("ask");
    expect(zzongArt("listen")).toBe("listen");
    expect(zzongArt("think")).toBe("think");
  });

  it("자세를 정하면 기분보다 자세가 먼저다", () => {
    expect(zzongArt("ask", "wave")).toBe("wave");
    expect(zzongArt("idle", "nod")).toBe("nod");
  });
});

describe("Zzong", () => {
  it("그림 파일 없이 SVG 한 장으로 그린다", () => {
    const { el } = box(render(<Zzong mood="idle" />).container);
    expect(el.tagName.toLowerCase()).toBe("svg");
    expect(el.querySelectorAll("img, image")).toHaveLength(0);
  });

  it("작은 자리는 얼굴만, 큰 자리는 전신을 보여 준다(같은 그림, 보는 범위만 다르다)", () => {
    const small = box(render(<Zzong mood="listen" />).container);
    expect(small.el).toHaveAttribute("data-size", "small");
    expect(small.el).toHaveAttribute("data-art", "listen");
    const big = box(render(<Zzong mood="ask" pose="wave" size="big" />).container);
    expect(big.el).toHaveAttribute("data-size", "big");
    expect(big.el).toHaveAttribute("data-art", "wave");

    const [, sy, sw, sh] = view(small.el);
    const [, by, bw, bh] = view(big.el);
    expect(sw).toBe(sh);
    expect(bw).toBe(bh);
    expect(sw!).toBeLessThan(bw!);
    // 발(y≈494)은 전신에서만 보인다
    expect(sy! + sh!).toBeLessThan(494);
    expect(by! + bh!).toBeGreaterThan(494);
    // 그림 안쪽(뼈대)은 크기와 상관없이 같다
    expect(small.el.querySelectorAll("path").length).toBe(big.el.querySelectorAll("path").length);
  });

  it("그림은 꾸밈이라 읽지 않는다", () => {
    const { el } = box(render(<Zzong mood="idle" />).container);
    expect(el).toHaveAttribute("aria-hidden");
    expect(el).toHaveAttribute("focusable", "false");
  });

  it("쓰는 곳에서 준 class를 뿌리에 붙인다", () => {
    const { el } = box(render(<Zzong mood="idle" className="guideZz" />).container);
    expect(el).toHaveClass("guideZz");
  });

  it("정리할 때만 점 세 개가 있다", () => {
    const think = box(render(<Zzong mood="think" />).container);
    expect(think.dots).toHaveLength(3);
    const idle = box(render(<Zzong mood="idle" />).container);
    expect(idle.dots).toHaveLength(0);
  });

  it("기분이 바뀌어도 그림을 갈아 끼우지 않는다(같은 요소가 자세만 바꾼다)", () => {
    const ui = render(<Zzong mood="listen" />);
    const before = box(ui.container).el;
    const ear = before.querySelector("path");
    ui.rerender(<Zzong mood="think" />);
    const after = box(ui.container).el;
    expect(after).toBe(before);
    expect(after.querySelector("path")).toBe(ear);
    expect(after).toHaveAttribute("data-art", "think");
  });

  it("한 화면에 여럿 있어도 그라데이션 이름이 겹치지 않는다", () => {
    const { container } = render(
      <>
        <Zzong mood="idle" />
        <Zzong mood="ask" size="big" />
      </>,
    );
    const ids = Array.from(container.querySelectorAll("[id]")).map((n) => n.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("들을 때 소리 크기를 --lv로 넘긴다", async () => {
    const { el } = box(render(<Zzong mood="listen" getLevel={() => 1} />).container);
    await waitFor(() => expect(Number(el.style.getPropertyValue("--lv"))).toBeGreaterThan(0));
  });

  it("물을 때도 소리 크기를 --lv로 넘긴다", async () => {
    const { el } = box(render(<Zzong mood="ask" getLevel={() => 0.5} />).container);
    await waitFor(() => expect(Number(el.style.getPropertyValue("--lv"))).toBeGreaterThan(0));
  });

  it("소리 크기는 0~1로 자른다", async () => {
    const { el } = box(render(<Zzong mood="listen" getLevel={() => 7} />).container);
    await waitFor(() => expect(Number(el.style.getPropertyValue("--lv"))).toBeGreaterThan(0.9));
    expect(Number(el.style.getPropertyValue("--lv"))).toBeLessThanOrEqual(1);
  });

  it("생각할 때는 소리 크기를 쓰지 않는다", () => {
    const { el } = box(render(<Zzong mood="think" getLevel={() => 1} />).container);
    expect(el.style.getPropertyValue("--lv")).toBe("0");
  });
});
