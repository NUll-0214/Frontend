import type { Verdict } from "./types";

/** 판정은 색만으로 구분하지 않는다: 항상 글자 + 모양을 함께 쓴다(색약·흑백 인쇄 대응). */
export const VERDICTS: ReadonlyArray<{ value: Verdict; label: string; mark: string; key: string }> = [
  { value: "understood", label: "이해함", mark: "●", key: "1" },
  { value: "partial", label: "부분 이해", mark: "◐", key: "2" },
  { value: "not_explained", label: "설명 못함", mark: "○", key: "3" },
];

export function verdictMeta(v: Verdict) {
  const found = VERDICTS.find((x) => x.value === v);
  if (!found) throw new Error(`unknown verdict ${v}`);
  return found;
}
