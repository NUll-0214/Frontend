/** 남은 초를 0:47 형태로. */
export function formatSeconds(totalSec: number): string {
  const s = Math.max(0, Math.ceil(totalSec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** ms 를 "11.4초" 형태로. */
export function formatMsAsSec(ms: number): string {
  return `${(ms / 1000).toFixed(1)}초`;
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).format(d);
}
