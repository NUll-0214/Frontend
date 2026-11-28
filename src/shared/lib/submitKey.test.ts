import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { ApiError } from "@/services/api/ExplainApi";
import { isNetworkFailure, newIdempotencyKey, useSubmitKey } from "./submitKey";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const network = () => new ApiError(0, "network", "서버에 연결하지 못했어요.");
const timeout = () => new ApiError(0, "timeout", "서버 응답이 너무 늦어요.");

describe("멱등 키 만들기", () => {
  it("randomUUID가 있으면 그것을 쓴다", () => {
    const getRandomValues = vi.fn();
    const key = newIdempotencyKey({ randomUUID: () => "11111111-1111-4111-8111-111111111111", getRandomValues });
    expect(key).toBe("11111111-1111-4111-8111-111111111111");
    expect(getRandomValues).not.toHaveBeenCalled();
  });

  it("randomUUID가 없으면(http 비보안 출처) getRandomValues로 UUID v4 모양을 만든다", () => {
    const getRandomValues = vi.fn(<T extends ArrayBufferView | null>(a: T) => {
      if (a instanceof Uint8Array) a.forEach((_, i) => (a[i] = (i * 37 + 11) % 256));
      return a;
    });
    const key = newIdempotencyKey({ getRandomValues } as Pick<Crypto, "getRandomValues">);
    expect(getRandomValues).toHaveBeenCalledTimes(1);
    expect(key).toMatch(UUID_V4);
    expect(key.length).toBeLessThanOrEqual(200);
  });

  it("대체 경로에서 난수 바이트가 모두 0xff여도 버전·변형 자리는 4와 b로 고정된다", () => {
    const getRandomValues = <T extends ArrayBufferView | null>(a: T) => {
      if (a instanceof Uint8Array) a.fill(0xff);
      return a;
    };
    expect(newIdempotencyKey({ getRandomValues } as Pick<Crypto, "getRandomValues">)).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff");
  });

  it("대체 경로로 만든 키는 부를 때마다 다르다", () => {
    const real = { getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto) } as Pick<Crypto, "getRandomValues">;
    const keys = new Set(Array.from({ length: 50 }, () => newIdempotencyKey(real)));
    expect(keys.size).toBe(50);
    for (const k of keys) expect(k).toMatch(UUID_V4);
  });
});

describe("응답을 받지 못한 실패 가르기", () => {
  it("네트워크 끊김과 시간 초과만 응답을 받지 못한 실패다", () => {
    expect(isNetworkFailure(network())).toBe(true);
    expect(isNetworkFailure(timeout())).toBe(true);
    expect(isNetworkFailure(new ApiError(409, "DUPLICATE", "이미 냈어요."))).toBe(false);
    expect(isNetworkFailure(new ApiError(422, "VALIDATION_ERROR", "이름을 적어 주세요."))).toBe(false);
    expect(isNetworkFailure(new Error("boom"))).toBe(false);
    expect(isNetworkFailure(undefined)).toBe(false);
  });
});

describe("제출 키 생명주기", () => {
  const hook = () => renderHook(() => useSubmitKey()).result.current;

  it("보내는 중에는 키를 주지 않는다(두 번 눌러도 한 번만 보낸다)", () => {
    const k = hook();
    expect(k.begin(["김하린", "a.pdf"])).toMatch(UUID_V4);
    expect(k.begin(["김하린", "a.pdf"])).toBeNull();
  });

  it("네트워크로 실패한 뒤 같은 입력이면 같은 키다", () => {
    const k = hook();
    const first = k.begin(["김하린", "a.pdf"]);
    k.end(network());
    expect(k.begin(["김하린", "a.pdf"])).toBe(first);
    k.end(timeout());
    expect(k.begin(["김하린", "a.pdf"])).toBe(first);
  });

  it("네트워크로 실패한 뒤 입력이 바뀌면 새 키다", () => {
    const k = hook();
    const first = k.begin(["김하린", "a.pdf"]);
    k.end(network());
    const second = k.begin(["김하람", "a.pdf"]);
    expect(second).toMatch(UUID_V4);
    expect(second).not.toBe(first);
  });

  it("이름이 같은 다른 파일은 다른 입력이다", () => {
    const k = hook();
    const a = new File(["a"], "report.pdf");
    const b = new File(["b"], "report.pdf");
    const first = k.begin(["김하린", a]);
    k.end(network());
    expect(k.begin(["김하린", b])).not.toBe(first);
  });

  it("응답을 받으면(성공) 키를 버려 다음 제출은 새 키다", () => {
    const k = hook();
    const first = k.begin(["김하린", "a.pdf"]);
    k.end();
    expect(k.begin(["김하린", "a.pdf"])).not.toBe(first);
  });

  it("거절 응답(409·422)을 받아도 키를 버린다", () => {
    const k = hook();
    const first = k.begin(["김하린", "a.pdf"]);
    k.end(new ApiError(422, "EMPTY_SOURCE", "제출물에서 글이나 풀이를 찾지 못했어요."));
    expect(k.begin(["김하린", "a.pdf"])).not.toBe(first);
  });
});
