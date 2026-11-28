import { Zzong, type ZzongMood, type ZzongPose } from "@/shared/ui/Zzong";
import { cx } from "@/shared/lib/cx";
import s from "./exam.module.css";

/**
 * 면접관 쫑이. 꾸밈이 아니라 지금 무슨 일이 일어나는지 보여 준다:
 * 물을 때·들을 때는 소리 크기만큼 살짝 반응하고, 정리할 때는 생각한다. 큰 자리(big)는 전신, 나머지는 얼굴.
 */
export function Guide({ mood, pose, say, level, big }: { mood: ZzongMood; pose?: ZzongPose; say: string; level?: () => number; big?: boolean }) {
  return (
    <div className={cx(s.guide, big && s.guideBig)} aria-live="polite">
      <Zzong mood={mood} pose={pose} size={big ? "big" : "small"} getLevel={level} className={s.guideZz} />
      <p className={s.guideSay} data-mood={mood}>
        {mood === "listen" && <i aria-hidden />}
        {say}
      </p>
    </div>
  );
}
