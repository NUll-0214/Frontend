import type { ExamMode } from "./types";

/**
 * 이 응시 방식이 화면·정면·측면 사진을 남기는지.
 * 백엔드 `REQUIRED_CHANNELS`(app/domain/exam.py)와 같다: 사진 채널은 PC + 측면 휴대폰에만 있다.
 * 음성만·강의실에서 함께는 사진이 없으므로, 리포트에서 사진 보기를 내지 않는다.
 */
export function recordsPhotos(mode: ExamMode): boolean {
  return mode === "pc_side_camera";
}
