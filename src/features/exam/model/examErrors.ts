import { ApiError } from "@/services/api/ExplainApi";

/**
 * 응시 중 오류를 "다음에 무엇을 하면 되는지"로 나눈다. 화면은 이 분류만 보고 버튼을 고른다.
 *
 * - lost: 서버에 이 응시가 없다 → 이어 갈 수 없으니 과제 링크에서 다시 시작(다시 보내기·다시 녹음 없음)
 * - transient: 연결이 끊기거나 늦었다 → 녹음한 답을 그대로 다시 보낼 수 있다
 * - rerecord: 녹음 자체가 문제(소리 없음·너무 김 등) → 같은 질문에 새로 녹음
 * - other: 그 밖 → 멈춘 곳부터 다시
 */
export type ExamErrorKind = "lost" | "transient" | "rerecord" | "other";

export interface ExamErrorView {
  kind: ExamErrorKind;
  title: string;
  message: string;
}

/**
 * 녹음을 새로 해야 하는 서버 코드(seolmyeong-backend app/api/errors.py, app/api/deps.py).
 * - EMPTY_ANSWER(422): 소리가 들리지 않음 · ANSWER_TOO_LONG(422): 시간 제한을 넘김
 * - INVALID_ANSWER_INPUT(422): 녹음 파일이 비었거나 형식이 맞지 않음
 * - PAYLOAD_TOO_LARGE(413): 파일이 너무 큼(앞단 서버가 막을 때)
 */
const RERECORD_CODES = new Set(["EMPTY_ANSWER", "ANSWER_TOO_LONG", "INVALID_ANSWER_INPUT", "PAYLOAD_TOO_LARGE"]);
/**
 * 받아쓰기 서버가 잠깐 실패함(503). 녹음은 멀쩡하고 시도 횟수도 쓰지 않으므로(API.md 6절) 같은 녹음을 그대로 다시 보낸다.
 * 500번대라 아래 "서버 오류"에 먼저 걸리지 않게 따로 본다.
 */
const TRANSCRIPTION_CODES = new Set(["TRANSCRIPTION_FAILED"]);
const LOST_CODES = new Set(["SESSION_NOT_FOUND"]);

export function classifyExamError(e: unknown, doing = "보내지"): ExamErrorView {
  if (e instanceof ApiError) {
    if (LOST_CODES.has(e.code))
      return {
        kind: "lost",
        title: "이 응시를 더 이어 갈 수 없어요",
        message: "서버에서 이 응시 기록을 찾지 못했어요. 처음부터 다시 시작해 주세요.",
      };
    if (e.code === "network")
      return {
        kind: "transient",
        title: "인터넷 연결이 잠깐 끊겼어요",
        message: "녹음한 답은 이 화면에 그대로 있어요. 연결을 확인한 뒤 다시 보내 주세요.",
      };
    if (TRANSCRIPTION_CODES.has(e.code))
      return {
        kind: "transient",
        title: "말한 내용을 글로 옮기지 못했어요",
        message: "녹음한 답은 이 화면에 그대로 있어요. 다시 보내 주세요. 다시 녹음하지 않아도 돼요.",
      };
    if (e.code === "timeout" || e.status >= 500)
      return {
        kind: "transient",
        title: "서버 응답이 늦어요",
        message: "녹음한 답은 이 화면에 그대로 있어요. 잠시 뒤 다시 보내 주세요.",
      };
    if (RERECORD_CODES.has(e.code))
      return {
        kind: "rerecord",
        title: "답을 알아듣지 못했어요",
        message: `${e.message} 같은 질문에 한 번 더 말해 주세요.`.replace(/\s+/g, " ").trim(),
      };
    return { kind: "other", title: "잠깐 문제가 생겼어요", message: `${e.message} '이어서 하기'를 누르면 멈춘 곳부터 다시 해요.` };
  }
  return {
    kind: "transient",
    title: "인터넷 연결이 잠깐 끊겼어요",
    message: `답을 ${doing} 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.`,
  };
}
