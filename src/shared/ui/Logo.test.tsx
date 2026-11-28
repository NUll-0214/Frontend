import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { LogoLockup, LogoMark } from "./Logo";

describe("LogoMark", () => {
  it("그림 파일 없이 화면 읽기에서 숨긴 SVG 하나로 그린다", () => {
    const { container } = render(<LogoMark />);
    const svgs = container.querySelectorAll("svg");
    expect(svgs).toHaveLength(1);
    const svg = svgs[0]!;
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(svg.getAttribute("focusable")).toBe("false");
    expect(container.querySelectorAll("img, image")).toHaveLength(0);
  });

  it("기본 크기는 22, 넘긴 크기를 따른다", () => {
    const one = render(<LogoMark />).container.querySelector("svg")!;
    expect(one.getAttribute("width")).toBe("22");
    const two = render(<LogoMark size={20} />).container.querySelector("svg")!;
    expect(two.getAttribute("width")).toBe("20");
    expect(two.getAttribute("height")).toBe("20");
  });

  it("글자를 넣지 않아 옆 링크의 이름을 바꾸지 않는다", () => {
    const { container } = render(<LogoMark />);
    expect(container.textContent).toBe("");
  });
});

describe("LogoLockup", () => {
  it("심볼과 글자 도안을 SVG 하나로 그리고, 그림 파일을 부르지 않는다", () => {
    const { container } = render(<LogoLockup />);
    const svgs = container.querySelectorAll("svg");
    expect(svgs).toHaveLength(1);
    const svg = svgs[0]!;
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(svg.getAttribute("focusable")).toBe("false");
    // 심볼(귀 둘 · 말풍선 · 눈 둘) + 글자 윤곽 하나
    expect(svg.querySelectorAll("rect")).toHaveLength(2);
    expect(svg.querySelectorAll("ellipse")).toHaveLength(2);
    expect(svg.querySelectorAll("path")).toHaveLength(2);
    expect(container.querySelectorAll("img, image")).toHaveLength(0);
  });

  it("이름은 글자로 남는다: 읽히는 말이 '설명해봐'다", () => {
    const { container } = render(
      <a href="/">
        <LogoLockup />
      </a>,
    );
    expect(container.textContent).toBe("설명해봐");
  });

  it("높이를 주면 원본 비율대로 폭이 정해진다", () => {
    const svg = render(<LogoLockup height={30} />).container.querySelector("svg")!;
    expect(svg.getAttribute("height")).toBe("30");
    expect(svg.getAttribute("width")).toBe("108.7");
    expect(svg.getAttribute("viewBox")).toBe("28 28 434.6 120");
  });

  it("글자 도안은 글자색을 따른다", () => {
    const svg = render(<LogoLockup />).container.querySelector("svg")!;
    expect(svg.querySelector(":scope > path")?.getAttribute("fill")).toBe("currentColor");
  });
});
