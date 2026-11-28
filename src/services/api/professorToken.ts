// 교수 토큰(서버의 SEOLMYEONG_PROFESSOR_TOKEN)을 이 기기에 보관한다(이슈 #6, 할 일 표 F21).
// 서버가 토큰을 켜 두면 교수용 API는 `Authorization: Bearer <토큰>`이 있어야 열린다(API.md §0-1).
// 토큰을 비워 둔 서버에서는 저장된 값이 없어도 그대로 동작한다.
// 브라우저 저장소를 쓸 수 없는 환경(사생활 보호 창 등)에서도 화면이 깨지지 않게 모든 접근을 감싼다.

const KEY = "seolmyeong.professorToken";

/** 저장된 교수 토큰. 없거나 저장소를 읽지 못하면 null. */
export function loadProfessorToken(): string | null {
  try {
    const value = localStorage.getItem(KEY)?.trim();
    return value ? value : null;
  } catch {
    return null;
  }
}

/** 토큰을 이 기기에 저장한다. 빈 값이면 지운다. 저장하지 못하면 false. */
export function saveProfessorToken(token: string): boolean {
  try {
    const value = token.trim();
    if (value) localStorage.setItem(KEY, value);
    else localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}

/** 요청 헤더에 교수 토큰을 싣는다. 이미 `Authorization`이 있는 요청(측면 카메라의 업로드 토큰)은 건드리지 않는다. */
export function withProfessorToken(init: RequestInit, token: string | null): RequestInit {
  if (!token) return init;
  const headers = new Headers(init.headers);
  if (headers.has("authorization")) return init;
  headers.set("Authorization", `Bearer ${token}`);
  return { ...init, headers };
}

/**
 * 헤더를 실을 수 없는 미디어 주소(`<img>`·`<audio>`·`<video>`의 `src`)에 교수 토큰을 쿼리로 붙인다.
 * 토큰이 없거나 이미 붙어 있으면 그대로 둔다. 서버는 접속 로그에서 이 값을 가린다.
 */
export function withProfessorTokenQuery(url: string, token: string | null): string {
  if (!token || /[?&]professor_token=/.test(url)) return url;
  const [base, hash = ""] = url.split("#", 2) as [string, string?];
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}professor_token=${encodeURIComponent(token)}${hash ? `#${hash}` : ""}`;
}
