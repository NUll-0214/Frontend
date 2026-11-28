import type { AiMode, Health } from "./types";

/**
 * 서버에서 질문을 실제 AI가 만드는지.
 *
 * `/api/health`의 `ai`는 포트별 상태라서 "하나라도 fake/rules"로 보면 안 된다.
 * 문체 판별은 기본 설정에서 늘 "rules"이고, 음성 인식 키가 없으면 받아쓰기만 "fake"(브라우저 받아쓰기를 쓴다)인데,
 * 둘 다 실제 응시를 정상으로 돌리는 구성이다. 시연용 대본으로 바뀌는지는 질문 생성기 하나로 정해진다.
 */
export function serverAiIsLive(health: Health | undefined): boolean {
  return health?.ai.question_generator === "live";
}

/**
 * 새 과제·빠른 시연의 기본 모드.
 * 서버 상태를 아직 모르면 "live"로 둔다(서버는 키가 없는 포트만 시연용으로 바꿔 끼운다).
 */
export function defaultAiMode(health: Health | undefined): AiMode {
  if (!health) return "live";
  return serverAiIsLive(health) ? "live" : "demo";
}
