/** 화면 코드가 의존하는 미디어 포트들. 실제 브라우저 API는 어댑터에만 있다(DIP). */

export interface Recording {
  blob: Blob;
  durationSec: number;
}

/** 이미 허락받은 마이크 스트림으로 한 턴을 녹음한다. */
export interface AudioRecorder {
  start(): void;
  stop(): Promise<Recording>;
  /** 결과 없이 버린다(화면을 벗어났거나 개발 모드에서 효과가 다시 실행될 때). */
  abort(): void;
  readonly isRecording: boolean;
}

/** 목소리가 난 구간을 잰다. 시각은 begin()에 넘긴 원점(ms) 기준. */
export interface VoiceActivityTracker {
  begin(originMs: number): void;
  end(): Array<[number, number]>;
  /** 0~1 사이의 현재 소리 크기(파형 그리기용). */
  level(): number;
  dispose(): void;
}

/** 화면 공유·웹캠·측면 카메라처럼 "주기적으로 한 장씩 찍는" 영상 입력. */
export interface FrameSource {
  readonly stream: MediaStream;
  capture(quality?: number, maxWidth?: number): Promise<Blob | null>;
  stop(): void;
  onEnded(cb: () => void): void;
}

/** 전체 녹화의 소스. 카메라는 목소리와 함께, 화면은 소리 없이 남긴다. */
export type ChunkRecorderKind = "camera" | "screen";

/**
 * 응시 내내 도는 영상 녹화기. 통째로 모으지 않고 몇 초마다 조각을 내준다(탭을 닫아도 그때까지는 남게).
 * `stop()`을 부르거나 스트림이 끊기면 마지막 조각을 `onChunk`로 준 뒤 `onEnd`를 한 번 부른다.
 */
export interface ChunkRecorder {
  start(onChunk: (chunk: Blob) => void, onEnd: () => void): void;
  stop(): void;
}

/** 답하는 중 특정 용어가 들리는지 본다(말하는 도중 끼어들기). */
export interface KeywordSpotter {
  readonly supported: boolean;
  start(terms: string[], onHit: (term: string) => void): void;
  stop(): void;
}

export type Clock = () => number;
export const performanceClock: Clock = () => performance.now();
