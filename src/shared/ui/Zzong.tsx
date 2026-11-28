import { useEffect, useId, useRef } from "react";
import { cx } from "@/shared/lib/cx";
import s from "./zzong.module.css";

export type ZzongMood = "idle" | "ask" | "listen" | "think";
/** 기분과 따로 정하는 자세. 인사(wave)와 끝인사(nod)에서만 쓴다. */
export type ZzongPose = "wave" | "nod";
/** small = 얼굴만(52·58px 자리), big = 전신(96px 자리). 같은 그림을 보는 범위만 다르다. */
export type ZzongSize = "small" | "big";
export type ZzongArt = "default" | "ask" | "listen" | "think" | "wave" | "nod";

const MOOD_ART: Record<ZzongMood, ZzongArt> = { idle: "default", ask: "ask", listen: "listen", think: "think" };

/** 어떤 자세인지: 자세를 정했으면 자세, 아니면 기분에 맞는 자세. */
export function zzongArt(mood: ZzongMood, pose?: ZzongPose): ZzongArt {
  return pose ?? MOOD_ART[mood];
}

/** 그림 좌표(512 기준)에서 보여 줄 정사각형: [x, y, 한 변]. 얼굴은 귀 끝부터 턱 밑까지, 전신은 조금 안쪽에 둔다. */
const VIEW: Record<ZzongSize, readonly [number, number, number]> = {
  small: [70, 2, 380],
  big: [-18, -22, 556],
};

type Side = "L" | "R";
/** 왼쪽 그림을 그대로 뒤집어 오른쪽에 쓴다. 관절(귀뿌리·어깨·눈 가운데)이 늘 (0,0)이라 CSS는 그 점을 축으로 돌린다. */
const place = (side: Side, x: number, y: number, rotate = 0) =>
  `translate(${side === "L" ? x : 520 - x} ${y})${side === "R" ? " scale(-1 1)" : ""}${rotate ? ` rotate(${rotate})` : ""}`;

/**
 * 쫑이(면접관 캐릭터, 후보 B). 그림 한 장을 뼈대로 나눠 움직인다. 꾸밈이 아니라 지금 일어나는 일을 보여 준다:
 * 들을 때는 학생 목소리 크기만큼 귀가 쫑긋 서고, 물을 때는 소리 크기만큼 입이 움직이고, 정리할 때는 위를 보며 점 세 개가 뛴다.
 * 판정은 말하지 않는다(듣기·생각·격려 표정만). 흰 몸이 흰 바탕에 묻히지 않도록 늘 둥근 틀 안에 둔다.
 */
export function Zzong({
  mood,
  pose,
  size = "small",
  getLevel,
  className,
}: {
  mood: ZzongMood;
  pose?: ZzongPose;
  size?: ZzongSize;
  /** 지금 소리 크기(0~1). 들을 때는 귀, 물을 때는 입이 따라 움직인다. 없으면 물을 때 입이 혼자 움직인다. */
  getLevel?: () => number;
  className?: string;
}) {
  const ref = useRef<SVGSVGElement>(null);
  // 한 화면에 쫑이가 여럿 있어도 그라데이션·오려 내기 이름이 겹치지 않게 한다.
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const id = (name: string) => `zz${uid}-${name}`;
  const url = (name: string) => `url(#${id(name)})`;

  // 눈 깜빡임이 여러 쫑이에서 동시에 일어나지 않게 시작 시점을 조금씩 흩는다.
  useEffect(() => {
    ref.current?.style.setProperty("--blink-delay", `${(-Math.random() * 6).toFixed(2)}s`);
  }, []);

  useEffect(() => {
    if (!getLevel || (mood !== "ask" && mood !== "listen")) {
      ref.current?.style.setProperty("--lv", "0");
      return;
    }
    let raf = 0;
    let smooth = 0;
    const tick = () => {
      smooth += (Math.max(0, Math.min(1, getLevel())) - smooth) * 0.35;
      ref.current?.style.setProperty("--lv", smooth.toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [mood, getLevel]);

  const [vx, vy, vw] = VIEW[size];
  const r = vw / 2;

  // 귀: 귀뿌리가 축. 파란 끝 → 흰 귓바퀴 → 파란 안쪽 순서로 겹친다.
  const ear = (side: Side) => (
    <g transform={place(side, 219, 208)}>
      <g className={cx(s.ear, s[`ear${side}`])}>
        <g className={s.earTwitch}>
          <path fill={url("blue")} d="M-51-124C-45-160-29-188-8-188C13-188 27-160 32-124V-110H-51Z" />
          <path fill={url("ear")} d="M-51-124C-36-158 17-158 32-124C34.5-106 35-90 34.5-74C34-48 33-22 32 4H-27C-36-22-47-48-50-74C-53-92-54-108-51-124Z" />
          <path fill={url("blue")} d="M-8-119C5-119 17-92 17.5-66C18-40 13-10 3-2C-12-10-27-40-27-68C-27-94-20-119-8-119Z" />
        </g>
      </g>
    </g>
  );

  // 눈: 눈썹 / 뜬 눈(흰자·눈동자·눈꺼풀·속눈썹) / 눈웃음(끄덕일 때)
  const eye = (side: Side) => (
    <g transform={place(side, 214, 286)}>
      <path className={cx(s.brow, s[`brow${side}`])} d="M-22-42.5C-17-51-8-57 2-57C6-57 9-55.5 9-53.5C9-51.5 6-50.5 2-50.5C-7-50.5-15-47-22-42.5Z" />
      <g className={s.eyeOpen}>
        <ellipse fill={url("white")} cx="-3.5" cy="-1" rx="24.5" ry="26" />
        <g clipPath={url("eye")}>
          <g className={cx(s.pupil, s[`pupil${side}`])}>
            <ellipse className={s.ink} cx="2" cy="-.5" rx="18" ry="23" />
            <circle fill="#fff" cx="6" cy="-10" r="7" />
            <circle fill="#fff" cx="-5" cy="8.5" r="3" />
          </g>
        </g>
        <ellipse className={s.lid} cx="-3.5" cy="-1" rx="26" ry="27.5" />
        <path className={s.lash} d="M-29.5 3C-29.5-14-18.5-29.5-3.5-29.5C9.5-29.5 18-20.5 19.5-7C15.5-13 8-22-3.5-24.3C-15.5-24.8-25.5-13-27 3Q-28.2 4.6-29.5 3Z" />
      </g>
      <path className={s.eyeSmile} d="M-21 9Q0-13 21 9" />
    </g>
  );

  // 팔: 어깨가 축. 내린 자세가 기준이고 자세마다 돌리고 뻗는다. 왼손에만 손바닥 젤리(인사할 때 보인다).
  const arm = (side: Side) => (
    <g transform={place(side, 206, 391, 32)}>
      <g className={cx(s.arm, s[`arm${side}`])}>
        <g className={s.armSwing}>
          <path className={s.limb} fill={url("limb")} d="M0-14C7.7-14 14-7.7 14 0C14.6 12 17.5 30 17.5 44C17.5 54 9.7 61.5 0 61.5C-9.7 61.5-17.5 54-17.5 44C-17.5 30-14.6 12-14 0C-14-7.7-7.7-14 0-14Z" />
          {side === "L" && (
            <g className={s.pads}>
              <ellipse cx="0" cy="42" rx="6" ry="5.2" />
              <circle cx="-8" cy="50.5" r="2.6" />
              <circle cx="0" cy="53.5" r="2.6" />
              <circle cx="8" cy="50.5" r="2.6" />
            </g>
          )}
        </g>
      </g>
    </g>
  );

  return (
    <svg
      ref={ref}
      className={cx(s.zz, s[`zz_${mood}`], pose && s[`zz_${pose}`], !getLevel && s.zzAuto, className)}
      viewBox={`${vx} ${vy} ${vw} ${vw}`}
      data-art={zzongArt(mood, pose)}
      data-size={size}
      aria-hidden
      focusable="false"
    >
      <defs>
        <radialGradient id={id("head")} gradientUnits="userSpaceOnUse" cx="254" cy="250" r="146">
          <stop offset="0" stopColor="#fff" />
          <stop offset=".48" stopColor="#fbfbff" />
          <stop offset=".72" stopColor="#edeffb" />
          <stop offset=".88" stopColor="#d8ddf4" />
          <stop offset="1" stopColor="#bcc6ea" />
        </radialGradient>
        <radialGradient id={id("ear")} cx=".48" cy=".42" r=".66">
          <stop offset="0" stopColor="#fff" />
          <stop offset=".5" stopColor="#f6f7fd" />
          <stop offset=".82" stopColor="#dbe0f4" />
          <stop offset="1" stopColor="#bfc8ea" />
        </radialGradient>
        <radialGradient id={id("torso")} cx=".46" cy=".42" r=".64">
          <stop offset="0" stopColor="#fff" />
          <stop offset=".55" stopColor="#f6f7fd" />
          <stop offset=".84" stopColor="#dbe0f4" />
          <stop offset="1" stopColor="#bcc6ea" />
        </radialGradient>
        <radialGradient id={id("limb")} cx=".46" cy=".45" r=".62">
          <stop offset="0" stopColor="#fff" />
          <stop offset=".5" stopColor="#f6f7fd" />
          <stop offset=".8" stopColor="#dfe3f6" />
          <stop offset="1" stopColor="#b7c1e8" />
        </radialGradient>
        <linearGradient id={id("shade")} gradientUnits="userSpaceOnUse" x1="0" y1="292" x2="0" y2="374">
          <stop offset="0" stopColor="#aab6e6" stopOpacity="0" />
          <stop offset="1" stopColor="#aab6e6" stopOpacity=".42" />
        </linearGradient>
        <radialGradient id={id("white")} cx=".5" cy=".5" r=".5">
          <stop offset=".82" stopColor="#fff" />
          <stop offset="1" stopColor="#eceffa" />
        </radialGradient>
        <linearGradient id={id("blue")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3068ff" />
          <stop offset="1" stopColor="#2059f6" />
        </linearGradient>
        <linearGradient id={id("scarf")} gradientUnits="userSpaceOnUse" x1="0" y1="364" x2="0" y2="418">
          <stop offset="0" stopColor="#174ad9" />
          <stop offset=".3" stopColor="#2560fb" />
          <stop offset="1" stopColor="#2a64ff" />
        </linearGradient>
        <radialGradient id={id("belly")}>
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id("ground")}>
          <stop offset="0" stopColor="#101b3d" stopOpacity=".16" />
          <stop offset="1" stopColor="#101b3d" stopOpacity="0" />
        </radialGradient>
        <clipPath id={id("eye")}>
          <ellipse cx="-3.5" cy="-1" rx="24.5" ry="26" />
        </clipPath>
        {/* 틀 아래쪽은 원으로 자르고, 위쪽은 열어 둔다: 쫑긋 선 귀가 틀 밖으로 살짝 나올 수 있다 */}
        <clipPath id={id("frame")}>
          <rect x={vx - vw} y={vy - vw} width={vw * 3} height={vw + r} />
          <circle cx={vx + r} cy={vy + r} r={r} />
        </clipPath>
      </defs>

      <circle className={s.frame} cx={vx + r} cy={vy + r} r={r} />

      <g clipPath={url("frame")}>
        {/* 바닥 그림자 · 발 */}
        <ellipse fill={url("ground")} cx="260" cy="493" rx="84" ry="10" />
        <ellipse fill={url("limb")} cx="231" cy="481.5" rx="25" ry="13" />
        <ellipse fill={url("limb")} cx="289" cy="481.5" rx="25" ry="13" />

        {/* 몸통 · 배: 숨 쉴 때 발끝을 축으로 살짝 부푼다 */}
        <g className={s.body}>
          <path fill={url("torso")} d="M260 366C288 366 303 380 309 402C315 422 319 440 318 452C317 468 301 476 260 476C219 476 203 468 202 452C201 440 205 422 211 402C217 380 232 366 260 366Z" />
          <ellipse fill={url("belly")} cx="257" cy="430" rx="40" ry="36" />
        </g>

        {/* 몸통 위에 얹힌 것들(스카프·머리·팔): 숨에 맞춰 같이 오르내린다 */}
        <g className={s.upper}>
          {/* 스카프 천(매듭과 꼬리는 오른팔 위에 따로 그린다) */}
          <path className={s.scarf} fill={url("scarf")} d="M210 362H311L308 383C294 396 276 408 266 415.5Q260 420 254 415.5C240 404 222 388 211.5 375Q209.5 372 210 362Z" />

          {/* 머리: 목(260,372)을 축으로 기울고 끄덕인다. 귀가 머리 뒤, 얼굴이 머리 위 */}
          <g className={s.head}>
            {ear("L")}
            {ear("R")}
            <path fill={url("head")} d="M260 188C322 188 377 240 377 303C377 345 331 372 260 372C189 372 143 345 143 303C143 240 198 188 260 188Z" />
            <path fill={url("shade")} d="M377 303C377 345 331 372 260 372C189 372 143 345 143 303Z" />
            <ellipse className={s.cheek} cx="181" cy="318" rx="16.5" ry="10.5" />
            <ellipse className={s.cheek} cx="339" cy="318" rx="16.5" ry="10.5" />
            {eye("L")}
            {eye("R")}
            <path fill="#ff8fa1" d="M251.5 293C251.5 290 255.5 289 260 289C264.5 289 268.5 290 268.5 293C268.5 297 263.5 301.5 260 301.5C256.5 301.5 251.5 297 251.5 293Z" />
            {/* 입: 미소 / 다문 입(생각) / 벌린 입(말할 때 소리 크기만큼) */}
            <g transform="translate(260 312)">
              <path className={cx(s.mouthLine, s.mSmile)} d="M-13 4Q0 15 13 4" />
              <path className={cx(s.mouthLine, s.mHum)} d="M-5.5 9.5Q0 8 5.5 8" />
              <g className={s.mOpen}>
                <path className={s.mouthFill} d="M-21 1Q0 6 21 1C21 17 12 29 0 29C-12 29-21 17-21 1Z" />
                <path fill="#ff7d95" d="M-13 21.5C-9 15 9 15 13 21.5C10 26.5 5 28.5 0 28.5C-5 28.5-10 26.5-13 21.5Z" />
              </g>
            </g>
          </g>

          {arm("R")}
          <g className={s.knot}>
            <path fill="#1d54ef" d="M304 385C318 382 333 389 338 402Q339.5 406 335 405.5C323 405 310 399 302 390Z" />
            <path fill="#2a62fd" d="M306 378C316 365 337 365 347 375.5Q350 378.5 346.5 381C335 389 318 389 305 385Z" />
            <ellipse fill="#1a4de4" cx="306.5" cy="382.5" rx="7.5" ry="10" transform="rotate(-14 306.5 382.5)" />
          </g>
          {arm("L")}
        </g>
      </g>

      {/* 정리할 때만: 생각 풍선 속 점 세 개. 틀에 잘리지 않게 밖에 둔다 */}
      {mood === "think" && (
        <g className={s.dots}>
          <circle className={s.dotsPill} cx="366" cy="243" r="3" />
          <circle className={s.dotsPill} cx="377" cy="231" r="5" />
          <rect className={s.dotsPill} x="386" y="192" width="60" height="28" rx="14" />
          <circle className={s.dot} data-dot cx="401" cy="206" r="4.6" />
          <circle className={s.dot} data-dot cx="416" cy="206" r="4.6" />
          <circle className={s.dot} data-dot cx="431" cy="206" r="4.6" />
        </g>
      )}
    </svg>
  );
}
