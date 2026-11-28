import type { Verdict } from "@/domain/types";

const LEVEL: Record<Verdict, number> = { understood: 3, partial: 2, not_explained: 1 };
/** 막대 세 개(왼쪽부터 낮음 → 높음). */
const BARS = [
  { x: 0.5, h: 4.5 },
  { x: 5, h: 8 },
  { x: 9.5, h: 11.5 },
] as const;

/**
 * 판정을 "이해한 정도" 막대 세 칸으로 그린다(휴대폰 신호 세기처럼). 이해함 = 세 칸, 부분 이해 = 두 칸, 설명 못함 = 한 칸.
 * 글꼴마다 달리 보이는 ● ◐ ○ 글자 대신 쓴다. 색은 글자색(currentColor)을 따르고, 색 없이도 찬 칸 수로 구분된다.
 * `outline`: 찬 칸을 채우지 않고 윤곽만 그린다 = AI 제안(판단 전). 채운 막대는 교수 판단에만 쓴다.
 */
export function VerdictMark({ verdict, size = 12, outline = false }: { verdict: Verdict; size?: number; outline?: boolean }) {
  const level = LEVEL[verdict];
  return (
    <svg
      width={(size * 13) / 12}
      height={size}
      viewBox="0 0 13 12"
      aria-hidden
      focusable="false"
      style={{ flex: "none", display: "inline-block", verticalAlign: "-1px" }}
    >
      {BARS.map((b, i) =>
        outline && i < level ? (
          <rect key={i} x={b.x + 0.6} y={12 - b.h + 0.6} width="1.8" height={b.h - 1.2} rx="0.6" fill="none" stroke="currentColor" strokeWidth="1.2" />
        ) : (
          <rect key={i} x={b.x} y={12 - b.h} width="3" height={b.h} rx="1" fill="currentColor" opacity={i < level ? 1 : 0.22} />
        ),
      )}
    </svg>
  );
}
