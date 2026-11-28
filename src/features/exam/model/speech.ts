import type { SpeechLine, Turn } from "@/domain/types";
import type { SpeechOutcome } from "@/services/speech/questionSpeech";

/**
 * 질문 읽어 주기의 판단(순수 함수). 소리를 실제로 내는 일은 `services/speech/questionSpeech.ts`가 한다.
 *
 *   턴 진입 → (읽을 것이 있으면) 읽기 → 읽기가 끝난 순간 녹음·타이머 시작
 *
 * 읽는 시간은 답하는 시간(본 질문 90초·꼬리질문 60초)에서 빠지지 않는다.
 */

/** 읽어 줄 소리 한 토막. `durationMs`는 서버가 아는 길이(아직 만들지 않았으면 null). */
export interface SpeechClip {
  url: string;
  durationMs: number | null;
}

/**
 * 재생을 시작하라고 한 뒤 이 안에 소리가 나오지 않으면 글로만 진행한다.
 * 방금 만들어진 꼬리질문은 서버가 소리를 다 만들 때까지 요청이 기다리므로(보통 1.5~2.5초, 길면 3.6초) 넉넉히 둔다.
 */
export const SPEECH_START_TIMEOUT_MS = 6000;
/** 소리 길이 + 이만큼이 지나도 끝났다는 신호가 없으면 멈추고 녹음을 시작한다. */
export const SPEECH_END_SLACK_MS = 3000;
/** 길이를 어디서도 알 수 없을 때 잡는 한 문장의 상한. */
export const SPEECH_UNKNOWN_LENGTH_MS = 15000;

/**
 * 이 턴에서 읽어 줄 소리를 순서대로 고른다. 비어 있으면 읽지 않고 곧바로 녹음한다.
 * - 다시 녹음은 이미 들은 질문이라 읽지 않는다.
 * - 주소가 없으면(읽어 주기 꺼짐·검수 대기) 읽지 않는다. 주소는 받은 값 그대로 쓴다.
 * - 꼬리질문은 앞에 고정 문장("이어서 물을게요.")을 먼저 읽는다. 그 소리가 없으면 질문만 읽는다.
 */
export function speechQueue({
  turn,
  rerecord,
  lead,
}: {
  turn: Pick<Turn, "kind" | "speech_url" | "speech_duration_ms">;
  rerecord: boolean;
  lead?: Pick<SpeechLine, "speech_url" | "speech_duration_ms"> | null;
}): SpeechClip[] {
  if (rerecord || !turn.speech_url) return [];
  const main: SpeechClip = { url: turn.speech_url, durationMs: turn.speech_duration_ms ?? null };
  if (turn.kind === "follow_up" && lead?.speech_url) return [{ url: lead.speech_url, durationMs: lead.speech_duration_ms ?? null }, main];
  return [main];
}

/**
 * 재생이 시작된 뒤 `ended`를 기다리는 상한(ms).
 * 소리 파일이 말해 주는 길이가 기준이고, 없으면 서버가 알려 준 길이, 그것도 없으면 15초로 본다.
 */
export function speechEndGuardMs(elementDurationSec: number, declaredMs: number | null | undefined): number {
  const fromElement = Number.isFinite(elementDurationSec) && elementDurationSec > 0 ? elementDurationSec * 1000 : null;
  const length = fromElement ?? (declaredMs && declaredMs > 0 ? declaredMs : SPEECH_UNKNOWN_LENGTH_MS);
  return Math.round(length + SPEECH_END_SLACK_MS);
}

/**
 * 한 토막이 끝난 뒤 할 일: 다음 토막을 읽거나("next") 녹음을 시작한다("record").
 * - 끝까지 읽었으면(`ended`·`overrun`) 다음으로.
 * - 그 소리만 못 받았으면(`failed`) 남은 것은 읽어 본다(고정 문장이 없어도 질문은 읽는다).
 * - 막혔거나(`blocked`) 시작이 너무 늦거나(`no_start`) 멈추게 했으면(`stopped`) 더 기다리지 않고 녹음한다.
 */
export function afterClip(outcome: SpeechOutcome, isLast: boolean): "next" | "record" {
  if (isLast) return "record";
  return outcome === "ended" || outcome === "overrun" || outcome === "failed" ? "next" : "record";
}

/** 읽지 못한 까닭 가운데 학생에게 알릴 것. 자동 재생이 막힌 것만 알리고, 그 밖의 실패는 조용히 글로 진행한다. */
export function speechNotice(outcome: SpeechOutcome): string | null {
  return outcome === "blocked" ? "소리가 꺼져 있어 글로 진행해요" : null;
}

/**
 * "다시 듣기"를 보여 줄지. 한 턴에 한 번, 녹음이 시작된 뒤에만(읽는 중에는 이미 듣고 있다).
 * 다시 들어도 녹음과 타이머는 계속 간다.
 */
export function canReplay({ clips, soundOn, recording, used }: { clips: SpeechClip[]; soundOn: boolean; recording: boolean; used: boolean }): boolean {
  return clips.length > 0 && soundOn && recording && !used;
}
