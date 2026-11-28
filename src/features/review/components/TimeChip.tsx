import { formatClock } from "@/domain/recordingTimeline";
import a from "./answer.module.css";

/**
 * ▶ 0:52 시각 칩. 누르면 "학생의 답" 재생기가 그 자리로 간다.
 * 자리를 모르면(ms가 null) 눌리지 않는 글자(`fallback`)로 남거나, 글자도 없으면 그리지 않는다.
 */
export function TimeChip({ ms, onSeek, text, fallback, what }: { ms: number | null; onSeek: (ms: number) => void; text?: string; fallback?: string; what: string }) {
  if (ms === null) {
    if (!fallback) return null;
    return (
      <button type="button" className={a.chip} disabled>
        {fallback}
      </button>
    );
  }
  const label = text ?? formatClock(ms);
  return (
    <button type="button" className={a.chip} onClick={() => onSeek(ms)} aria-label={`${what}: ${formatClock(ms)} 자리 재생`}>
      {label}
    </button>
  );
}
