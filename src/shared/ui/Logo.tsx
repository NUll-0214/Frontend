import { cx } from "@/shared/lib/cx";
import s from "./logo.module.css";

// 서비스 로고. 심볼(쫑긋 말풍선)은 말풍선이 쫑이 얼굴이고, 귀는 듣는다·꼬리는 말로 답한다는 뜻이다.
// 그림 파일을 부르지 않고 인라인 SVG로 그린다(원본: 디자인 파일 a_symbol.svg · a_lockup.svg).
// - `LogoMark`: 심볼만. 접힌 사이드바처럼 이름을 적을 자리가 없는 곳.
// - `LogoLockup`: 심볼 + "설명해봐" 글자 도안. 서비스 이름을 적는 모든 자리.

/** 심볼의 도형(512 × 512 기준). */
function SymbolShapes() {
  return (
    <>
      <g style={{ fill: "var(--blue)" }}>
        <rect x="151" y="30" width="86" height="250" rx="43" transform="rotate(-10 194 262)" />
        <rect x="275" y="30" width="86" height="250" rx="43" transform="rotate(10 318 262)" />
        <path d="M190 196H322C387 196 440 249 440 314V320C440 385 387 438 322 438H246C214 466 170 484 118 488C141 468 152 444 154 420C104 400 72 364 72 320V314C72 249 125 196 190 196Z" />
      </g>
      <g fill="#fff">
        <ellipse cx="204" cy="316" rx="21" ry="29" />
        <ellipse cx="308" cy="316" rx="21" ry="29" />
      </g>
    </>
  );
}

export function LogoMark({ size = 22, className }: { size?: number; className?: string }) {
  return (
    <svg className={cx(s.mark, className)} viewBox="0 0 512 512" width={size} height={size} aria-hidden="true" focusable="false">
      <SymbolShapes />
    </svg>
  );
}

/** "설명해봐" 글자 도안(a_lockup.svg의 글자 윤곽 그대로). */
const WORDMARK =
  "M54.6 -57.6V-68.4H65.8V-30.1H54.6V-48.7H41.1V-57.6ZM65.8 -27V-6.5H26.9V-2.3H67.9V6.4H15.8V-14.5H54.7V-18.4H15.7V-27ZM30.9 -66V-60.7Q30.9 -53.6 35.1 -47.8Q39.2 -42.1 47.7 -39.5L42 -30.9Q30.5 -34.5 25.4 -44.8Q22.8 -39.3 18.4 -35.4Q13.9 -31.4 7.6 -29.5L1.8 -38.2Q10.8 -40.9 15.2 -47Q19.6 -53.1 19.6 -60.7V-66ZM137.6 -68.4V-24.2H126.3V-33.6H113.1V-28.1H77.3V-63.1H113.1V-57.6H126.3V-68.4ZM88.3 -54.2V-36.9H102.1V-54.2ZM137.8 -7.6Q137.8 -0.6 130.9 3.3Q124 7.2 111.9 7.2Q99.8 7.2 92.9 3.3Q85.9 -0.6 85.9 -7.6Q85.9 -14.4 92.9 -18.4Q99.8 -22.3 111.9 -22.3Q123.9 -22.3 130.9 -18.4Q137.8 -14.4 137.8 -7.6ZM97.1 -7.6Q97.1 -1.3 111.9 -1.3Q126.7 -1.3 126.7 -7.6Q126.7 -13.7 111.9 -13.7Q97.1 -13.7 97.1 -7.6ZM126.3 -42.5V-48.8H113.1V-42.5ZM158.5 -57.2V-66.5H169.5V-57.2H181.9V-48.4H145.8V-57.2ZM180.6 -27Q180.6 -21.8 178.5 -17.7Q176.4 -13.6 172.6 -11.3Q168.8 -9 164.1 -9Q159.3 -9 155.5 -11.3Q151.7 -13.6 149.6 -17.7Q147.4 -21.8 147.4 -27Q147.4 -32.3 149.6 -36.4Q151.7 -40.5 155.5 -42.8Q159.3 -45.1 164.1 -45.1Q168.8 -45.1 172.6 -42.8Q176.4 -40.5 178.5 -36.4Q180.6 -32.3 180.6 -27ZM157.3 -27Q157.3 -22.8 159.2 -20.5Q161 -18.2 164.1 -18.2Q167.1 -18.2 168.9 -20.5Q170.8 -22.8 170.8 -27Q170.8 -31.2 168.9 -33.5Q167 -35.9 164.1 -35.9Q161 -35.9 159.2 -33.5Q157.3 -31.2 157.3 -27ZM210.9 -68.5V7.1H200.3V-28.8H194.9V3.9H184.5V-67H194.9V-37.8H200.3V-68.5ZM232.3 -62.4V-53.3H248.4V-62.4H259.5V-27.6H246V-16.4Q256.1 -17 262.5 -17.9L263.3 -9.7Q254.3 -8.1 244.6 -7.5Q234.9 -6.9 224 -6.9H218.3L216.9 -15.9Q228.4 -15.9 234.9 -16V-27.6H221.3V-62.4ZM232.3 -36.4H248.4V-44.8H232.3ZM277.5 -68.5V-38.3H287.3V-29.1H277.5V7.1H266.4V-68.5Z";
/** 로고가 차지하는 상자: 원본에서 바깥 여백을 뺀 심볼 칸(120 × 120)부터 글자 끝까지. */
const LOCKUP = { x: 28, y: 28, width: 434.6, height: 120 };

/**
 * 심볼 + "설명해봐" 글자 도안. 글자는 글자색(currentColor)을 따른다.
 * 그림은 화면 읽기에서 숨기고 이름은 숨긴 글자로 둔다: 링크가 읽히는 말이 전과 같이 "설명해봐"다.
 */
export function LogoLockup({ height = 26, className }: { height?: number; className?: string }) {
  const width = Math.round(((height * LOCKUP.width) / LOCKUP.height) * 10) / 10;
  return (
    <>
      <svg
        className={cx(s.mark, className)}
        viewBox={`${LOCKUP.x} ${LOCKUP.y} ${LOCKUP.width} ${LOCKUP.height}`}
        width={width}
        height={height}
        aria-hidden="true"
        focusable="false"
        data-logo="lockup"
      >
        <g transform="translate(28 28) scale(0.23438)">
          <SymbolShapes />
        </g>
        <path fill="currentColor" transform="translate(174 116.6)" d={WORDMARK} />
      </svg>
      <span className="visually-hidden">설명해봐</span>
    </>
  );
}
