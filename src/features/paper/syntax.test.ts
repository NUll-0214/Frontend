import { describe, expect, it } from "vitest";
import { tokenizeLine } from "./syntax";

const join = (line: string, path?: string) =>
  tokenizeLine(line, path)
    .map((t) => t.text)
    .join("");

describe("tokenizeLine — 코드 한 줄 색 나누기", () => {
  it("이어 붙이면 원래 줄과 같다(글자를 잃지 않는다)", () => {
    for (const line of ["def count_words(text):", '    print(f"{rank:>2}. {word:<15} {count}")  # 출력', "x = 3.14 * n2", "", "   ", 'return "\\n".join(lines)'])
      expect(join(line, "a.py")).toBe(line);
  });
  it("예약어·함수 이름·문자열·주석·숫자를 나눈다", () => {
    const t = tokenizeLine('def top_n(counts, n):  # 상위 n개', "word_count.py");
    expect(t.find((x) => x.text === "def")?.kind).toBe("keyword");
    expect(t.find((x) => x.text === "top_n")?.kind).toBe("func");
    expect(t.at(-1)).toEqual({ kind: "comment", text: "# 상위 n개" });
    expect(tokenizeLine("n = int(argv[2]) if len(argv) > 2 else 10", "a.py").filter((x) => x.kind === "number").map((x) => x.text)).toEqual(["2", "2", "10"]);
    expect(tokenizeLine('print(f"사용법: {x}")', "a.py").find((x) => x.kind === "string")?.text).toBe('f"사용법: {x}"');
  });
  it("문자열 안의 #은 주석이 아니다", () => {
    expect(tokenizeLine('s = "a # b"', "a.py").some((x) => x.kind === "comment")).toBe(false);
  });
  it("변수 이름 속 숫자는 숫자로 떼지 않는다", () => {
    expect(tokenizeLine("n2 = 1", "a.py").filter((x) => x.kind === "number").map((x) => x.text)).toEqual(["1"]);
  });
});
