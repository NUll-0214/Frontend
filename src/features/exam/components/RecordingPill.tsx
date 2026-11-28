import { cx } from "@/shared/lib/cx";
import type { RecordingIndicator } from "../hooks/useSessionRecording";
import s from "./exam.module.css";

export const RECORDING_ON_LABEL = "녹화 중";
export const RECORDING_DELAYED_LABEL = "녹화 전송이 늦어지고 있어요";

/**
 * 응시 화면 위쪽 상태 줄의 녹화 표시. 전체 녹화 과제에서 녹화가 도는 동안만 보인다.
 * `hanging`: 좁은 화면에서는 머리줄에 자리가 없어, 머리줄 바로 아래에 작게 걸어 둔다(화면 높이·배치는 그대로).
 */
export function RecordingPill({ indicator, hanging = false }: { indicator: RecordingIndicator; hanging?: boolean }) {
  if (indicator === "off") return null;
  const delayed = indicator === "delayed";
  return (
    <span className={cx(s.recPill, delayed && s.recPillDelayed, hanging && s.recPillHanging)} role="status">
      <i aria-hidden />
      {delayed ? RECORDING_DELAYED_LABEL : RECORDING_ON_LABEL}
    </span>
  );
}
