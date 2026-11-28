import { useMemo, useRef } from "react";
import { ApiError } from "@/services/api/ExplainApi";

/**
 * 제출(과제 내기·빠른 시작)의 멱등 키(이슈 #5).
 *
 * - 제출 버튼을 누를 때 만든다. **응답을 받을 때까지** 같은 입력으로 다시 보내면 같은 키라서, 서버가 같은 응시로 잇는다.
 * - 응답을 받으면(성공이든 409·422 같은 거절이든) 버린다. 다음 제출은 새 키.
 * - 네트워크 끊김·제한 시간 초과는 응답을 받지 못한 것이라 키를 그대로 둔다("다시 보내기").
 * - 입력(이름·파일 등)이 바뀌면 다른 제출이므로 새 키.
 * - 보내는 동안에는 잠가서 두 번 눌러도 요청은 한 번만 나간다.
 */
export function useSubmitKey() {
  const ref = useRef<{ key: string; input: readonly unknown[]; busy: boolean } | null>(null);
  return useMemo(
    () => ({
      /** 이 입력으로 보낼 키. 이미 보내는 중이면 `null`(보내지 않는다). */
      begin(input: readonly unknown[]): string | null {
        const cur = ref.current;
        if (cur?.busy) return null;
        const key = cur && sameInput(cur.input, input) ? cur.key : newIdempotencyKey();
        ref.current = { key, input, busy: true };
        return key;
      },
      /** 요청이 끝났다. 응답을 받지 못한 실패(`error`가 네트워크·시간 초과)면 키를 남기고 잠금만 푼다. */
      end(error?: unknown) {
        if (ref.current && isNetworkFailure(error)) ref.current = { ...ref.current, busy: false };
        else ref.current = null;
      },
    }),
    [],
  );
}

/** 응답을 받지 못한 실패: 서버가 받았는지 모르니 같은 키로 다시 보내야 한다. */
export function isNetworkFailure(e: unknown): boolean {
  return e instanceof ApiError && (e.code === "network" || e.code === "timeout");
}

function sameInput(a: readonly unknown[], b: readonly unknown[]) {
  return a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
}

/**
 * UUID v4. `crypto.randomUUID`는 보안 출처(https·localhost)에서만 있어서,
 * 테일스케일 http 주소를 휴대폰으로 열면 없다. 그때는 `crypto.getRandomValues`(http에서도 있음)로 만든다.
 */
export function newIdempotencyKey(c: Pick<Crypto, "getRandomValues"> & Partial<Pick<Crypto, "randomUUID">> = globalThis.crypto): string {
  if (typeof c.randomUUID === "function") return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
