// 코드 한 줄에 색을 입히기 위한 아주 작은 토큰 나누기(교수 심사 화면의 종이에서만 쓴다).
// 줄 단위로만 본다: 여러 줄 문자열·주석은 줄마다 따로 판단한다. 언어를 가리지 않게 흔한 예약어를 한데 모았다.

export type SyntaxKind = "plain" | "keyword" | "string" | "comment" | "number" | "func" | "builtin";

export interface SyntaxToken {
  kind: SyntaxKind;
  text: string;
}

const KEYWORDS = new Set(
  (
    "def class return if elif else for while in not and or is import from as with try except finally raise pass break continue lambda yield global nonlocal assert del async await " +
    "function const let var new this typeof instanceof switch case default do throw catch extends export static public private protected void int float double char long short boolean bool " +
    "struct enum interface implements package null None True False true false undefined nil self super"
  ).split(" "),
);
const BUILTINS = new Set("print len range sorted enumerate open str int float list dict set tuple sum min max map filter zip isinstance type input abs round any all console require".split(" "));

function commentStart(path: string): string[] {
  if (/\.(py|rb|sh|r|yml|yaml|toml)$/i.test(path)) return ["#"];
  if (/\.(js|jsx|ts|tsx|java|c|h|cpp|cc|cs|go|kt|swift|rs|php)$/i.test(path)) return ["//"];
  if (/\.(sql|lua|hs)$/i.test(path)) return ["--"];
  return ["#", "//"];
}

/** 한 줄을 토큰으로 나눈다. 이어 붙이면 원래 줄과 글자 하나까지 같다. */
export function tokenizeLine(line: string, path = ""): SyntaxToken[] {
  const out: SyntaxToken[] = [];
  const push = (kind: SyntaxKind, text: string) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  const comments = commentStart(path);
  let i = 0;
  while (i < line.length) {
    const rest = line.slice(i);
    const c = line[i]!;
    if (comments.some((m) => rest.startsWith(m))) {
      push("comment", rest);
      break;
    }
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < line.length && line[j] !== c) j += line[j] === "\\" ? 2 : 1;
      push("string", line.slice(i, Math.min(line.length, j + 1)));
      i = Math.min(line.length, j + 1);
      continue;
    }
    const num = /^\d[\d_]*(\.\d+)?/.exec(rest);
    if (num && !/[A-Za-z_]/.test(line[i - 1] ?? "")) {
      push("number", num[0]);
      i += num[0].length;
      continue;
    }
    const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest);
    if (word) {
      const w = word[0];
      const after = line.slice(i + w.length);
      const prev = out[out.length - 1];
      const afterDef = prev?.kind === "plain" && /^\s+$/.test(prev.text) && out[out.length - 2]?.kind === "keyword" && /^(def|class|function)$/.test(out[out.length - 2]!.text);
      // 문자열 앞머리(f"…", r'…')는 문자열에 붙인다.
      if (/^[fFrRbBuU]{1,2}$/.test(w) && /^["']/.test(after)) {
        const q = after[0]!;
        let j = i + w.length + 1;
        while (j < line.length && line[j] !== q) j += line[j] === "\\" ? 2 : 1;
        push("string", line.slice(i, Math.min(line.length, j + 1)));
        i = Math.min(line.length, j + 1);
        continue;
      }
      if (KEYWORDS.has(w)) push("keyword", w);
      else if (afterDef) push("func", w);
      else if (BUILTINS.has(w) && /^\s*\(/.test(after)) push("builtin", w);
      else if (/^\s*\(/.test(after)) push("func", w);
      else push("plain", w);
      i += w.length;
      continue;
    }
    push("plain", c);
    i += 1;
  }
  return out;
}
