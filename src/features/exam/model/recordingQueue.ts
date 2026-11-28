import { ApiError } from "@/services/api/ExplainApi";

/**
 * 녹화 조각 올리기 큐(순수 로직). 소스(카메라·화면)마다 하나씩 둔다. 브라우저·React·시계를 모른다.
 *
 * - 한 번에 하나, `seq` 순서대로 보낸다. 성공하면 다음 조각으로 넘어간다.
 * - 연결 오류·5xx: 같은 `seq`를 2초, 4초, 8초… 간격(최대 30초)으로 다시 보낸다. 같은 `seq`는 서버가 한 번만 붙인다.
 * - 409 `RECORDING_OUT_OF_ORDER`: 서버가 기다리는 번호(`expected_seq`)로 맞춰 같은 조각을 다시 보낸다(새로 고침 뒤 이어 가기).
 * - 조각마다 메타(`ChunkMeta`)를 함께 들고 있다. 다시 보낼 때도, 번호를 고쳐 보낼 때도 같은 메타로 보낸다.
 * - 성공 응답에 `next_seq`가 있으면 다음 번호를 그것으로 맞춘다. 없으면 보낸 번호 + 1이다.
 * - 413·`RECORDING_CLOSED`·`RECORDING_NOT_ENABLED`처럼 다시 보내도 소용없는 답: 이 소스를 멈추고 더 보내지 않는다.
 * - 조각이 30개 넘게 쌓이면 버리지 않고 녹화기를 멈추게 한다(중간이 빈 영상보다 짧은 영상이 낫다). 이미 받은 조각은 끝까지 올린다.
 * - `finish()`를 부르면 남은 조각을 모두 올린 뒤 닫는 요청을 한 번 보낸다.
 */

/** 이만큼 넘게 쌓이면 녹화를 멈춘다(4초 조각 기준 약 2분). */
export const MAX_BACKLOG = 30;
/** 이만큼 쌓이면 "전송이 늦어지고 있다"고 알린다(약 12초). */
export const DELAYED_BACKLOG = 3;
export const RETRY_BASE_MS = 2000;
export const RETRY_MAX_MS = 30_000;
/** 서버가 번호를 계속 바꿔 부를 때 쉬지 않고 되묻지 않게 하는 한도. 넘으면 재시도 간격을 둔다. */
const MAX_REALIGNS_IN_A_ROW = 3;

/** 녹화기를 멈춰야 하는 이유. backlog = 너무 많이 밀림, rejected = 서버가 더 받지 않음. */
export type RecordingStopReason = "backlog" | "rejected";

export interface RecordingQueueSnapshot {
  /** 아직 서버에 올라가지 않은 조각 수(보내는 중인 것 포함). */
  pending: number;
  /** 올리기가 밀리고 있다. */
  delayed: boolean;
  /** 서버가 더 받지 않아 이 소스를 그만뒀다. */
  halted: boolean;
  /** 닫는 요청까지 끝났다(또는 닫기를 포기했다). */
  finished: boolean;
}

/**
 * 조각에 딸린 정보. 큐는 뜻을 모르고, 그 조각을 보낼 때마다(재시도·번호 고쳐 보내기 포함) 그대로 넘긴다.
 */
export interface ChunkMeta {
  /** 이 조각이 새 녹화기의 첫 조각일 때만: 그 녹화기를 시작한 시각. 서버가 "새 구간의 시작"으로 다룬다. */
  startedAtMs?: number;
}

interface QueuedChunk {
  chunk: Blob;
  meta: ChunkMeta;
}

export interface RecordingQueueDeps {
  /** 조각 하나를 `seq` 번호로 올린다. 답에 `next_seq`(0 이상의 정수)가 있으면 큐가 다음 번호로 쓴다. */
  upload(seq: number, chunk: Blob, meta: ChunkMeta): Promise<unknown>;
  /** 이 소스의 녹화를 닫는다. */
  finish(): Promise<unknown>;
  setTimer(run: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  /** 녹화기를 멈춰 달라고 한 번만 부른다. 멈추면서 나오는 마지막 조각은 그대로 `push`해도 된다. */
  onStopRecording(reason: RecordingStopReason): void;
  onChange?(snapshot: RecordingQueueSnapshot): void;
}

/** n번째(1부터) 실패 뒤 기다릴 시간: 2초, 4초, 8초, 16초, 30초, 30초… */
export function retryDelayMs(failures: number): number {
  return Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** Math.max(0, failures - 1));
}

/** 잠깐 뒤 같은 요청을 다시 보내면 될 오류인지: 연결 끊김·시간 초과·5xx(와 408·429). */
export function isRetryable(e: unknown): boolean {
  if (!(e instanceof ApiError)) return true;
  if (e.code === "network" || e.code === "timeout") return true;
  return e.status >= 500 || e.status === 408 || e.status === 429;
}

/** 성공 응답이 알려 준 다음 번호. 없거나 쓸 수 없는 값이면 null. */
function nextSeqOf(result: unknown): number | null {
  if (typeof result !== "object" || result === null) return null;
  const value = (result as { next_seq?: unknown }).next_seq;
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

export class RecordingQueue {
  private chunks: QueuedChunk[] = [];
  private nextSeq = 0;
  private busy = false;
  private timer: unknown = null;
  private failures = 0;
  private realigns = 0;
  private halted = false;
  /** 멈춘 뒤에도 닫는 요청은 보낼 수 있는지(조각이 너무 커서 멈춘 경우: 앞서 올린 영상은 살린다). */
  private finishAfterHalt = false;
  private stopAsked = false;
  private finishAsked = false;
  private finishStarted = false;
  private finished = false;
  private disposed = false;

  constructor(private readonly deps: RecordingQueueDeps) {}

  /** 녹화기가 준 조각을 순서대로 받는다. `meta`는 이 조각을 보낼 때마다 함께 간다. */
  push(chunk: Blob, meta: ChunkMeta = {}): void {
    if (this.disposed || this.halted || this.finishStarted) return;
    this.chunks.push({ chunk, meta });
    if (this.chunks.length > MAX_BACKLOG) this.askStop("backlog");
    this.changed();
    this.pump();
  }

  /** 남은 조각을 다 올린 뒤 닫는다. 여러 번 불러도 닫는 요청은 한 번이다. */
  finish(): void {
    if (this.disposed) return;
    this.finishAsked = true;
    this.pump();
  }

  /** 응시 화면을 떠났다: 기다리던 재시도를 지우고 더 보내지 않는다. */
  dispose(): void {
    this.disposed = true;
    this.chunks = [];
    this.cancelTimer();
  }

  snapshot(): RecordingQueueSnapshot {
    return {
      pending: this.chunks.length,
      delayed: !this.halted && !this.finished && this.chunks.length >= DELAYED_BACKLOG,
      halted: this.halted,
      finished: this.finished,
    };
  }

  private pump(): void {
    if (this.disposed || this.busy || this.timer !== null || this.finished) return;
    const head = this.chunks[0];
    if (!this.halted && head !== undefined) return this.send(head);
    if (this.finishAsked && !this.finishStarted && (!this.halted || this.finishAfterHalt)) this.sendFinish();
  }

  private send(item: QueuedChunk): void {
    const seq = this.nextSeq;
    this.busy = true;
    this.deps.upload(seq, item.chunk, item.meta).then(
      (result: unknown) => {
        this.busy = false;
        if (this.disposed) return;
        this.failures = 0;
        this.realigns = 0;
        this.chunks.shift();
        this.nextSeq = nextSeqOf(result) ?? seq + 1;
        this.changed();
        this.pump();
      },
      (e: unknown) => {
        this.busy = false;
        if (this.disposed) return;
        this.onUploadError(e, seq);
      },
    );
  }

  private onUploadError(e: unknown, seq: number): void {
    if (e instanceof ApiError && e.code === "RECORDING_OUT_OF_ORDER" && e.expectedSeq !== null && e.expectedSeq !== seq) {
      // 서버가 아는 다음 번호로 맞춘다. 조각과 메타는 그대로 두고 번호만 바꿔 다시 보낸다.
      this.nextSeq = e.expectedSeq;
      this.realigns += 1;
      if (this.realigns <= MAX_REALIGNS_IN_A_ROW) return this.pump();
      return this.retryLater();
    }
    if (isRetryable(e) || (e instanceof ApiError && e.code === "RECORDING_OUT_OF_ORDER")) return this.retryLater();
    // 다시 보내도 같은 답이 올 오류(413·닫힘·녹화 과제 아님·그 밖의 4xx): 이 소스를 그만둔다.
    this.halted = true;
    this.finishAfterHalt = e instanceof ApiError && e.status === 413;
    this.chunks = [];
    this.askStop("rejected");
    this.changed();
    this.pump();
  }

  private sendFinish(): void {
    this.finishStarted = true;
    this.busy = true;
    this.deps.finish().then(
      () => {
        this.busy = false;
        this.finished = true;
        this.changed();
      },
      (e: unknown) => {
        this.busy = false;
        if (this.disposed) return;
        if (isRetryable(e)) {
          this.finishStarted = false;
          return this.retryLater();
        }
        // 이미 닫혔거나 닫을 것이 없다: 더 묻지 않는다.
        this.finished = true;
        this.changed();
      },
    );
  }

  private retryLater(): void {
    this.failures += 1;
    this.timer = this.deps.setTimer(() => {
      this.timer = null;
      this.pump();
    }, retryDelayMs(this.failures));
  }

  private cancelTimer(): void {
    if (this.timer === null) return;
    this.deps.clearTimer(this.timer);
    this.timer = null;
  }

  private askStop(reason: RecordingStopReason): void {
    if (this.stopAsked) return;
    this.stopAsked = true;
    this.deps.onStopRecording(reason);
  }

  private changed(): void {
    this.deps.onChange?.(this.snapshot());
  }
}
