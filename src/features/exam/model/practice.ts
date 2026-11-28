import { useEffect, useState } from "react";

/** 이 크기를 넘으면 목소리가 들어온 것으로 본다(시작 화면의 "목소리가 잘 들려요"와 같은 기준). */
export const VOICE_LEVEL = 0.08;
/** 연습 질문: 녹음을 시작하고 이만큼 조용하면 마이크를 확인하라고 알린다. */
export const PRACTICE_SILENCE_MS = 4000;
/** 본 질문: 생각하는 중일 수 있으니 조금 더 기다린다. */
export const TURN_SILENCE_MS = 6000;
/** 녹음 중 목소리가 안 잡힐 때 녹음 막대 아래에 보여 주는 안내. */
export const NO_VOICE_HINT = "목소리가 안 잡히고 있어요. 마이크를 확인해 주세요.";

/** 연습에서 목소리가 잡혔는지: 말한 구간을 다 더해 0.4초 이상이면 들린 것으로 본다. */
export function practiceHeard(segments: Array<[number, number]>): boolean {
  const spokenMs = segments.reduce((sum, [a, b]) => sum + Math.max(0, b - a), 0);
  return spokenMs >= 400;
}

const SAMPLE_MS = 100;

/**
 * 녹음을 시작하고(마운트 또는 resetKey 변경) afterMs가 지나도록 소리 크기가 한 번도 기준을 넘지 않았으면 true.
 * 한 번이라도 넘으면 그 녹음에서는 다시 알리지 않는다. 녹음에는 손대지 않고 알리기만 한다.
 * `enabled`가 false인 동안(질문을 읽어 주는 중 = 녹음 전)에는 타이머를 아예 돌리지 않고 늘 false다.
 * 켜지는 순간부터 처음부터 센다. 꺼진 동안 센 값이 없으므로 켜진 첫 그림에 안내가 비치지 않는다.
 */
export function useNoVoiceHint(level: () => number, afterMs: number, resetKey: string, enabled = true): boolean {
  const [silent, setSilent] = useState(false);
  useEffect(() => {
    setSilent(false);
    if (!enabled) return;
    let waited = 0;
    const timer = window.setInterval(() => {
      if (level() > VOICE_LEVEL) {
        window.clearInterval(timer);
        setSilent(false);
        return;
      }
      waited += SAMPLE_MS;
      if (waited >= afterMs) setSilent(true);
    }, SAMPLE_MS);
    return () => window.clearInterval(timer);
  }, [level, afterMs, resetKey, enabled]);
  return enabled && silent;
}
