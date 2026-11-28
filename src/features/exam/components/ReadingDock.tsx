import { formatSeconds } from "@/shared/lib/time";
import s from "./exam.module.css";

/**
 * 면접관이 질문을 읽어 주는 동안 녹음 막대 자리에 놓인다(크기가 같아 녹음이 시작될 때 화면이 흔들리지 않는다).
 * 아직 녹음 전이다: 남은 시간은 멈춰 있고, 다 읽은 순간부터 간다. 기다리지 않고 바로 답할 수도 있다.
 */
export function ReadingDock({ seconds, onSkip }: { seconds: number; onSkip: () => void }) {
  return (
    <>
      <div className={s.reading}>
        <span className={s.readingTime}>
          <span className="visually-hidden">답하는 시간 </span>
          {formatSeconds(seconds)}
        </span>
        <p className={s.readingSay} role="status">
          <span className={s.dots} aria-hidden>
            <i />
            <i />
            <i />
          </span>
          쫑이가 질문을 읽고 있어요
        </p>
        <button type="button" className={s.readingSkip} onClick={onSkip}>
          건너뛰고 바로 답하기
        </button>
      </div>
      <div className={s.readingBar} aria-hidden />
      <p className={s.dockHint}>다 읽으면 바로 녹음이 시작돼요. 답하는 시간은 그때부터 가요</p>
    </>
  );
}
