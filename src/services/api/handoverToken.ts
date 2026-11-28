/**
 * 인수인계 토큰 보관 (localStorage).
 * owner_token·successor_token은 만들기·시드 응답에만 오고, 조회 응답에는 null이다.
 * 받으면 인수인계 id별로 저장한다. 실패해도 화면이 깨지지 않게 try/catch로 감싼다.
 */

const PREFIX = "handover_token_";

export type HandoverTokenKind = "owner" | "successor";

function key(id: string, kind: HandoverTokenKind): string {
  return `${PREFIX}${kind}_${id}`;
}

export function saveHandoverToken(id: string, kind: HandoverTokenKind, token: string): void {
  try {
    localStorage.setItem(key(id, kind), token);
  } catch {
    // localStorage 사용 불가 환경에서도 화면은 계속 동작한다.
  }
}

export function loadHandoverToken(id: string, kind: HandoverTokenKind): string | null {
  try {
    return localStorage.getItem(key(id, kind));
  } catch {
    return null;
  }
}

export function saveHandoverTokens(
  id: string,
  tokens: { owner_token: string | null; successor_token: string | null },
): void {
  if (tokens.owner_token) saveHandoverToken(id, "owner", tokens.owner_token);
  if (tokens.successor_token) saveHandoverToken(id, "successor", tokens.successor_token);
}

/** `<img>`·`<audio>` src에 토큰 쿼리 파라미터를 붙인다. */
export function withTokenQuery(url: string, token: string): string {
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}token=${encodeURIComponent(token)}`;
}
