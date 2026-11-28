import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/services/api/ExplainApi";
import { MAX_BACKLOG, RecordingQueue, retryDelayMs, type ChunkMeta, type RecordingStopReason } from "./recordingQueue";

/** "ok" = 답에 `next_seq`가 없는 성공, `{ next_seq }` = 서버가 다음 번호를 알려 준 성공. */
type Outcome = "ok" | { next_seq: number } | ApiError | Error;

const network = () => new ApiError(0, "network", "연결 끊김");
const server = () => new ApiError(503, "http_503", "서버 오류");
const outOfOrder = (expected: number) => new ApiError(409, "RECORDING_OUT_OF_ORDER", "순서 어긋남", [], { expected_seq: expected });

/** 가짜 서버: 테스트가 정한 차례대로 답한다. 정해 둔 답이 떨어지면 성공으로 답한다. */
function harness(script: Outcome[] = []) {
  const sent: Array<{ seq: number; chunk: Blob; meta: ChunkMeta }> = [];
  const stops: RecordingStopReason[] = [];
  let finishScript: Outcome[] = [];
  const finish = vi.fn(async () => {
    const next = finishScript.shift() ?? "ok";
    if (next !== "ok") throw next;
  });
  const queue = new RecordingQueue({
    upload: async (seq, chunk, meta) => {
      sent.push({ seq, chunk, meta });
      const next = script.shift() ?? "ok";
      if (next === "ok") return undefined;
      if (next instanceof Error) throw next;
      return next;
    },
    finish,
    setTimer: (run, ms) => setTimeout(run, ms),
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    onStopRecording: (reason) => stops.push(reason),
  });
  return {
    queue,
    sent,
    stops,
    finish,
    seqs: () => sent.map((x) => x.seq),
    starts: () => sent.map((x) => x.meta.startedAtMs),
    setFinishScript: (s: Outcome[]) => (finishScript = s),
  };
}

const chunk = (name: string) => new Blob([name], { type: "video/webm" });
/** 약속(마이크로태스크)만 끝낸다. 시계는 돌리지 않는다. */
const settle = () => vi.advanceTimersByTimeAsync(0);
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("녹화 올리기 큐: 순서", () => {
  it("조각을 seq 0부터 1씩, 받은 순서대로 올린다", async () => {
    const h = harness();
    const [a, b, c] = [chunk("a"), chunk("b"), chunk("c")];
    h.queue.push(a);
    h.queue.push(b);
    h.queue.push(c);
    await settle();
    expect(h.seqs()).toEqual([0, 1, 2]);
    expect(h.sent.map((x) => x.chunk)).toEqual([a, b, c]);
    expect(h.queue.snapshot().pending).toBe(0);
  });

  it("한 번에 하나만 보낸다: 앞 조각의 답이 오기 전에는 다음 조각을 보내지 않는다", async () => {
    const waiting: Array<() => void> = [];
    const seqs: number[] = [];
    const queue = new RecordingQueue({
      upload: (seq) => {
        seqs.push(seq);
        return new Promise<void>((resolve) => waiting.push(resolve));
      },
      finish: async () => undefined,
      setTimer: (run, ms) => setTimeout(run, ms),
      clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
      onStopRecording: () => undefined,
    });
    queue.push(chunk("a"));
    queue.push(chunk("b"));
    await settle();
    expect(seqs).toEqual([0]);
    waiting[0]?.();
    await settle();
    expect(seqs).toEqual([0, 1]);
  });
});

describe("녹화 올리기 큐: 다시 보내기", () => {
  it("다시 보내는 간격은 2초, 4초, 8초, 16초이고 30초를 넘지 않는다", () => {
    expect([1, 2, 3, 4, 5, 6, 9].map(retryDelayMs)).toEqual([2000, 4000, 8000, 16000, 30000, 30000, 30000]);
  });

  it("연결 오류면 같은 seq를 2초, 4초, 8초 뒤에 다시 보낸다", async () => {
    const h = harness([network(), network(), network()]);
    h.queue.push(chunk("a"));
    await settle();
    expect(h.seqs()).toEqual([0]);

    await advance(1999);
    expect(h.seqs()).toEqual([0]);
    await advance(1);
    expect(h.seqs()).toEqual([0, 0]);

    await advance(3999);
    expect(h.seqs()).toEqual([0, 0]);
    await advance(1);
    expect(h.seqs()).toEqual([0, 0, 0]);

    await advance(7999);
    expect(h.seqs()).toEqual([0, 0, 0]);
    await advance(1);
    expect(h.seqs()).toEqual([0, 0, 0, 0]);
    expect(h.queue.snapshot().pending).toBe(0);
  });

  it("5xx도 같은 seq를 다시 보내고, 성공하면 간격을 처음(2초)으로 되돌린다", async () => {
    const h = harness([server(), server(), "ok", server()]);
    h.queue.push(chunk("a"));
    h.queue.push(chunk("b"));
    await settle();
    await advance(2000);
    await advance(4000);
    expect(h.seqs()).toEqual([0, 0, 0, 1]);
    await advance(2000);
    expect(h.seqs()).toEqual([0, 0, 0, 1, 1]);
  });

  it("끊긴 동안 쌓인 조각은 다시 이어질 때 순서대로 한 번씩만 올라간다(같은 seq에 다른 조각 없음)", async () => {
    const h = harness([network(), network()]);
    const chunks = ["a", "b", "c", "d"].map(chunk);
    h.queue.push(chunks[0]!);
    await settle();
    // 와이파이가 꺼진 동안 녹화는 계속된다.
    h.queue.push(chunks[1]!);
    h.queue.push(chunks[2]!);
    await advance(2000);
    h.queue.push(chunks[3]!);
    await advance(4000);

    const accepted = h.sent.slice(2);
    expect(accepted.map((x) => x.seq)).toEqual([0, 1, 2, 3]);
    expect(accepted.map((x) => x.chunk)).toEqual(chunks);
    // 실패한 두 번도 같은 조각을 같은 번호로 보냈다.
    expect(h.sent.slice(0, 2).every((x) => x.seq === 0 && x.chunk === chunks[0])).toBe(true);
    const bySeq = new Map<number, Set<Blob>>();
    for (const x of h.sent) bySeq.set(x.seq, (bySeq.get(x.seq) ?? new Set()).add(x.chunk));
    expect([...bySeq.values()].every((set) => set.size === 1)).toBe(true);
  });

  it("다시 보내기를 기다리는 동안 새 조각이 와도 먼저 보내지 않는다", async () => {
    const h = harness([network()]);
    h.queue.push(chunk("a"));
    await settle();
    h.queue.push(chunk("b"));
    await advance(1000);
    expect(h.seqs()).toEqual([0]);
    await advance(1000);
    expect(h.seqs()).toEqual([0, 0, 1]);
  });
});

describe("녹화 올리기 큐: 서버가 기다리는 번호에 맞추기", () => {
  it("새로 고침 뒤 seq 0을 보냈다가 409가 오면 expected_seq로 같은 조각을 다시 보내고 거기서 이어 간다", async () => {
    const h = harness([outOfOrder(17)]);
    const [a, b] = [chunk("a"), chunk("b")];
    h.queue.push(a);
    h.queue.push(b);
    await settle();
    expect(h.seqs()).toEqual([0, 17, 18]);
    expect(h.sent.map((x) => x.chunk)).toEqual([a, a, b]);
  });

  it("번호를 맞출 때는 기다리지 않는다", async () => {
    const h = harness([outOfOrder(5)]);
    h.queue.push(chunk("a"));
    await settle();
    expect(h.seqs()).toEqual([0, 5]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("서버가 번호를 계속 바꿔 불러도 쉬지 않고 되묻지 않는다", async () => {
    const h = harness([outOfOrder(1), outOfOrder(2), outOfOrder(3), outOfOrder(4), outOfOrder(5)]);
    h.queue.push(chunk("a"));
    await settle();
    expect(h.seqs()).toEqual([0, 1, 2, 3]);
    await advance(2000);
    expect(h.seqs()).toEqual([0, 1, 2, 3, 4]);
  });
});

describe("녹화 올리기 큐: 조각 메타(녹화기를 시작한 시각)", () => {
  it("새 녹화기의 첫 조각에 시작 시각이 붙고, 둘째 조각부터는 없다", async () => {
    const h = harness();
    h.queue.push(chunk("a"), { startedAtMs: 1000 });
    h.queue.push(chunk("b"));
    h.queue.push(chunk("c"), {});
    await settle();
    expect(h.seqs()).toEqual([0, 1, 2]);
    expect(h.starts()).toEqual([1000, undefined, undefined]);
  });

  it("409 뒤 expected_seq로 번호를 고쳐 다시 보낼 때도 같은 시작 시각이 붙는다", async () => {
    const h = harness([outOfOrder(17)]);
    h.queue.push(chunk("a"), { startedAtMs: 1000 });
    h.queue.push(chunk("b"));
    await settle();
    expect(h.seqs()).toEqual([0, 17, 18]);
    expect(h.starts()).toEqual([1000, 1000, undefined]);
  });

  it("연결 오류·5xx로 다시 보낼 때도 같은 시작 시각이 유지된다", async () => {
    const h = harness([network(), server()]);
    h.queue.push(chunk("a"), { startedAtMs: 1000 });
    h.queue.push(chunk("b"));
    await settle();
    await advance(2000);
    await advance(4000);
    expect(h.seqs()).toEqual([0, 0, 0, 1]);
    expect(h.starts()).toEqual([1000, 1000, 1000, undefined]);
  });

  it("같은 큐에 이어 붙은 새 녹화기의 첫 조각(seq ≠ 0)에는 그 녹화기의 시작 시각이 붙는다", async () => {
    const h = harness();
    h.queue.push(chunk("a"), { startedAtMs: 1000 });
    h.queue.push(chunk("b"));
    await settle();
    // 화면 공유를 다시 잡아 새 녹화기가 시작됐다.
    h.queue.push(chunk("c"), { startedAtMs: 9000 });
    h.queue.push(chunk("d"));
    await settle();
    expect(h.seqs()).toEqual([0, 1, 2, 3]);
    expect(h.starts()).toEqual([1000, undefined, 9000, undefined]);
  });

  it("번호가 0이 아닌 첫 조각이 연결 오류와 409를 차례로 만나도 시작 시각을 잃지 않는다", async () => {
    const h = harness(["ok", network(), outOfOrder(7)]);
    h.queue.push(chunk("a"));
    await settle();
    h.queue.push(chunk("c"), { startedAtMs: 9000 });
    h.queue.push(chunk("d"));
    await advance(2000);
    expect(h.seqs()).toEqual([0, 1, 1, 7, 8]);
    expect(h.starts()).toEqual([undefined, 9000, 9000, 9000, undefined]);
  });
});

describe("녹화 올리기 큐: 응답의 next_seq", () => {
  it("성공 응답에 next_seq가 있으면 다음 조각을 그 번호로 보낸다", async () => {
    const h = harness([{ next_seq: 5 }, { next_seq: 6 }]);
    h.queue.push(chunk("a"));
    h.queue.push(chunk("b"));
    h.queue.push(chunk("c"));
    await settle();
    expect(h.seqs()).toEqual([0, 5, 6]);
  });

  it("next_seq가 없거나 쓸 수 없는 값이면 보낸 번호에 1을 더한다", async () => {
    const h = harness(["ok", { next_seq: -1 }, { next_seq: 2.5 }, { next_seq: Number.NaN }]);
    for (const name of ["a", "b", "c", "d", "e"]) h.queue.push(chunk(name));
    await settle();
    expect(h.seqs()).toEqual([0, 1, 2, 3, 4]);
  });
});

describe("녹화 올리기 큐: 그만두는 답", () => {
  it.each([
    ["413 RECORDING_TOO_LARGE", new ApiError(413, "RECORDING_TOO_LARGE", "너무 큼")],
    ["409 RECORDING_CLOSED", new ApiError(409, "RECORDING_CLOSED", "닫힘")],
    ["409 RECORDING_NOT_ENABLED", new ApiError(409, "RECORDING_NOT_ENABLED", "녹화 과제 아님")],
  ])("%s가 오면 녹화를 멈추게 하고 더 보내지 않는다", async (_name, error) => {
    const h = harness([error]);
    h.queue.push(chunk("a"));
    h.queue.push(chunk("b"));
    await settle();
    expect(h.stops).toEqual(["rejected"]);
    expect(h.queue.snapshot()).toMatchObject({ halted: true, pending: 0, delayed: false });

    h.queue.push(chunk("c"));
    await advance(60_000);
    expect(h.seqs()).toEqual([0]);
  });

  it("닫혔거나 녹화 과제가 아니면 닫는 요청도 보내지 않는다", async () => {
    const h = harness([new ApiError(409, "RECORDING_CLOSED", "닫힘")]);
    h.queue.push(chunk("a"));
    await settle();
    h.queue.finish();
    await settle();
    expect(h.finish).not.toHaveBeenCalled();
  });

  it("조각이 너무 커서 멈췄으면 앞서 올린 영상은 닫아 준다", async () => {
    const h = harness(["ok", new ApiError(413, "RECORDING_TOO_LARGE", "너무 큼")]);
    h.queue.push(chunk("a"));
    h.queue.push(chunk("b"));
    await settle();
    h.queue.finish();
    await settle();
    expect(h.finish).toHaveBeenCalledTimes(1);
  });
});

describe("녹화 올리기 큐: 너무 밀리면 녹화를 멈춘다", () => {
  it("30개까지는 계속 받고, 30개를 넘는 순간 한 번만 멈추라고 한다. 쌓인 조각은 버리지 않는다", async () => {
    // 서버에 닿지 않는 동안 조각이 쌓인다.
    const h = harness(Array.from({ length: 50 }, network));
    for (let i = 0; i < MAX_BACKLOG; i++) h.queue.push(chunk(`c${i}`));
    await settle();
    expect(h.stops).toEqual([]);
    expect(h.queue.snapshot().pending).toBe(MAX_BACKLOG);

    h.queue.push(chunk("넘침"));
    expect(h.stops).toEqual(["backlog"]);
    // 녹화기가 멈추면서 주는 마지막 조각도 받는다.
    h.queue.push(chunk("마지막"));
    expect(h.stops).toEqual(["backlog"]);
    expect(h.queue.snapshot().pending).toBe(MAX_BACKLOG + 2);
  });

  it("연결이 돌아오면 쌓인 조각을 빠짐없이 순서대로 올린다", async () => {
    const h = harness([network()]);
    for (let i = 0; i < MAX_BACKLOG + 2; i++) h.queue.push(chunk(`c${i}`));
    await advance(2000);
    expect(h.seqs().slice(1)).toEqual(Array.from({ length: MAX_BACKLOG + 2 }, (_, i) => i));
    expect(h.queue.snapshot().pending).toBe(0);
  });

  it("3개 이상 밀리면 늦어지고 있다고 알리고, 다 올리면 푼다", async () => {
    const h = harness([network()]);
    h.queue.push(chunk("a"));
    h.queue.push(chunk("b"));
    await settle();
    expect(h.queue.snapshot().delayed).toBe(false);
    h.queue.push(chunk("c"));
    expect(h.queue.snapshot().delayed).toBe(true);
    await advance(2000);
    expect(h.queue.snapshot().delayed).toBe(false);
  });
});

describe("녹화 올리기 큐: 닫기", () => {
  it("남은 조각을 다 올린 뒤에 닫는 요청을 한 번 보낸다", async () => {
    const h = harness([network()]);
    h.queue.push(chunk("a"));
    h.queue.push(chunk("b"));
    await settle();
    h.queue.finish();
    h.queue.finish();
    await settle();
    expect(h.finish).not.toHaveBeenCalled();

    await advance(2000);
    expect(h.seqs()).toEqual([0, 0, 1]);
    expect(h.finish).toHaveBeenCalledTimes(1);
    expect(h.queue.snapshot().finished).toBe(true);
  });

  it("올린 조각이 없어도 닫는 요청은 한 번 보낸다", async () => {
    const h = harness();
    h.queue.finish();
    await settle();
    expect(h.finish).toHaveBeenCalledTimes(1);
  });

  it("닫는 요청이 연결 오류로 실패하면 다시 보내고, 서버가 거절하면 그만둔다", async () => {
    const h = harness();
    h.setFinishScript([network(), new ApiError(409, "RECORDING_CLOSED", "닫힘")]);
    h.queue.finish();
    await settle();
    expect(h.finish).toHaveBeenCalledTimes(1);
    await advance(2000);
    expect(h.finish).toHaveBeenCalledTimes(2);
    await advance(60_000);
    expect(h.finish).toHaveBeenCalledTimes(2);
  });

  it("화면을 떠나면(dispose) 기다리던 다시 보내기를 지우고 더 보내지 않는다", async () => {
    const h = harness([network()]);
    h.queue.push(chunk("a"));
    await settle();
    h.queue.dispose();
    await advance(60_000);
    expect(h.seqs()).toEqual([0]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
