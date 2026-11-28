// 심사 화면 오른쪽(학생의 답과 근거)이 쓰는 계산. 모두 서버가 준 값을 다시 묶거나 재는 것뿐이고, 새 사실을 만들지 않는다.
import type { ReportAttempt, ReportItem, ReportTurn, Signal, Timeline } from "./types";

/** 관찰된 사실을 일어난 답(턴)별로 나눈다. 어느 답에도 붙지 않는 것(손으로 답하기 등)은 `rest`. 서버가 준 순서를 지킨다. */
export function factsByTurn(item: Pick<ReportItem, "turns" | "signals">): { byTurn: Map<string, Signal[]>; rest: Signal[] } {
  const known = new Set(item.turns.map((t) => t.id));
  const byTurn = new Map<string, Signal[]>();
  const rest: Signal[] = [];
  for (const sg of item.signals) {
    if (sg.turn_id !== null && known.has(sg.turn_id)) byTurn.set(sg.turn_id, [...(byTurn.get(sg.turn_id) ?? []), sg]);
    else rest.push(sg);
  }
  return { byTurn, rest };
}

export interface ReasonPlace {
  /** 서버가 준 사실 문장 그대로. */
  label: string;
  /** 이 사실이 관찰된 질문 번호(오름차순). 어느 질문에도 없으면 빈 배열. */
  orders: number[];
  /** 그 가운데 첫 질문. 누르면 그 질문으로 간다. */
  questionId: string | null;
}

/** 대면 확인 권장의 사실 하나하나가 어느 질문에서 관찰됐는지. 질문의 사실 이름(`label_ko`)과 글자 그대로 같을 때만 잇는다. */
export function reasonPlaces(reasons: readonly string[], items: ReadonlyArray<Pick<ReportItem, "question_id" | "order" | "signals">>): ReasonPlace[] {
  const sorted = [...items].sort((a, b) => a.order - b.order);
  return reasons.map((label) => {
    const at = sorted.filter((it) => it.signals.some((sg) => sg.label_ko === label));
    return { label, orders: at.map((it) => it.order), questionId: at[0]?.question_id ?? null };
  });
}

/** 그 답에서 평가에 쓰인 녹음. 없으면 마지막 녹음. */
export function countedAttempt(turn: Pick<ReportTurn, "attempts">): ReportAttempt | undefined {
  return turn.attempts.find((a) => a.is_counted) ?? turn.attempts.at(-1);
}

/** 녹음 하나의 길이(ms). 흐름 기록의 끝 시각이 없으면 녹음 길이로 대신한다. */
export function attemptSpanMs(attempt: Pick<ReportAttempt, "timeline" | "duration_sec">): number {
  const lastSpeech = attempt.timeline.speech_segments.reduce((m, [, end]) => Math.max(m, end), 0);
  return Math.max(attempt.timeline.end_ms ?? 0, Math.round(attempt.duration_sec * 1000), lastSpeech);
}

/** 한 질문 안의 답들을 같은 눈금으로 그릴 때의 눈금 길이(ms): 가장 긴 녹음. 답이 길수록 막대도 길게 보인다. */
export function flowScaleMs(item: Pick<ReportItem, "turns">): number {
  return Math.max(1, ...item.turns.flatMap((t) => t.attempts).map(attemptSpanMs));
}

/** 말한 시간의 합(ms). */
export function spokenMs(timeline: Pick<Timeline, "speech_segments">): number {
  return timeline.speech_segments.reduce((sum, [start, end]) => sum + Math.max(0, end - start), 0);
}

/** 화면을 벗어났다 돌아온 구간(ms). 돌아온 기록이 없으면 답이 끝날 때까지로 본다. */
export function awaySpans(timeline: Pick<Timeline, "visibility_events">, endMs: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let from: number | null = null;
  for (const ev of timeline.visibility_events) {
    const at = Number(ev.at_ms);
    if (!Number.isFinite(at)) continue;
    if (ev.type === "hidden" && from === null) from = at;
    else if (ev.type === "visible" && from !== null) {
      out.push([from, Math.max(from, at)]);
      from = null;
    }
  }
  if (from !== null) out.push([from, Math.max(from, endMs)]);
  return out;
}

/** 0~1 비율을 0~100 정수로. 범위를 벗어난 값은 잘라 낸다. */
export function percent(ratio: number): number {
  return Math.round(Math.min(1, Math.max(0, ratio)) * 100);
}
