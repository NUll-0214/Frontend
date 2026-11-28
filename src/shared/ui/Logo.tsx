import { cx } from "@/shared/lib/cx";
import s from "./logo.module.css";

// 서비스 로고. 심볼(쫑긋 말풍선)은 말풍선이 쫑이 얼굴이고, 귀는 듣는다·꼬리는 말로 답한다는 뜻이다.
// 그림 파일을 부르지 않고 인라인 SVG로 그린다(원본: 디자인 파일 a_symbol.svg · a_lockup.svg).
// - `LogoMark`: 심볼만. 접힌 사이드바처럼 이름을 적을 자리가 없는 곳.
// - `LogoLockup`: 심볼 + "넘겨줘" 글자 도안. 서비스 이름을 적는 모든 자리.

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

/** "넘겨줘" 글자 도안(SUIT ExtraBold 윤곽선을 기존 도안과 같은 높이·기준선으로 맞춘 것). */
const WORDMARK =
  "M10.7 -22.2V6.4H61.2V-22.2ZM50.2 -13.4V-2.4H21.7V-13.4ZM1.8 -64.5V-27.8H8.3C19.2 -27.8 30.7 -28.5 42.7 -30.8L41.4 -40.1C31.6 -38.1 22.1 -37.4 13 -37.2V-64.5ZM49.9 -68.5V-56H31.9V-47H49.9V-25.4H61.2V-68.5ZM109.6 -60.8H73.9V-51.8H98.3C96.5 -35.2 87.9 -23.6 70.3 -14.4L76.1 -5.7C93.6 -14.5 102.9 -26.4 107 -40.4H123.3V-28.5H105.8V-19.5H123.3V7.2H134.6V-68.5H123.3V-49.2H108.9C109.4 -52.9 109.6 -56.8 109.6 -60.8ZM148.8 -63.9V-55H163.3C163 -49.6 157.7 -44.1 145.7 -42.3L150 -33.8C159.3 -35.4 165.6 -39.2 169.1 -44.4C172.5 -39.6 178.5 -36 187.1 -34.6L191.6 -43.1C180.2 -44.7 175 -49.8 174.7 -55H188.9V-63.9ZM197.8 -68.5V-17.3H182.8V-8.8H197.8V7.2H209V-68.5ZM144.5 -29.5 145.8 -20.5C150.9 -20.5 156.7 -20.5 162.8 -20.7V5H174.1V-21.3C180.5 -21.8 187.2 -22.7 193.6 -23.8L193 -31.9C176.8 -29.6 158.1 -29.5 144.5 -29.5Z";
/** 로고가 차지하는 상자: 원본에서 바깥 여백을 뺀 심볼 칸(120 × 120)부터 글자 끝까지. */
const LOCKUP = { x: 28, y: 28, width: 356.3, height: 120 };

/**
 * 심볼 + "넘겨줘" 글자 도안. 글자는 글자색(currentColor)을 따른다.
 * 그림은 화면 읽기에서 숨기고 이름은 숨긴 글자로 둔다: 링크가 읽히는 말이 "넘겨줘"다.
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
      <span className="visually-hidden">넘겨줘</span>
    </>
  );
}
