import { useCallback, useEffect, useRef, useState } from "react";

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!mq) return;
    const on = () => setReduced(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduced;
}

/** 최신 콜백을 가리키는 ref. 타이머·이벤트 핸들러에서 오래된 클로저를 피한다. */
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/** 키보드 단축키. 입력 중일 때는 무시한다. */
/** 한글 자판(ㅓ·ㅏ)에서도 J·K가 되도록 물리 키(e.code)로 읽는다. */
export function keyOf(e: Pick<KeyboardEvent, "code" | "key">): string {
  const c = e.code;
  if (c.startsWith("Key")) return c.slice(3).toLowerCase();
  if (c.startsWith("Digit")) return c.slice(5);
  if (c.startsWith("Numpad") && /\d$/.test(c)) return c.slice(6);
  if (c.startsWith("Arrow")) return c.toLowerCase();
  return e.key.toLowerCase();
}

export function useHotkeys(map: Record<string, () => void>, enabled = true) {
  const latest = useLatest(map);
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.repeat) return;
      const key = keyOf(e);
      // 라디오·탭에 포커스가 있으면 화살표는 그 위젯의 몫이다.
      const role = t?.getAttribute("role");
      if (key.startsWith("arrow") && (role === "radio" || role === "tab")) return;
      const fn = latest.current[key];
      if (fn) {
        e.preventDefault();
        fn();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, latest]);
}

/** 화면 폭 조건. 레이아웃이 DOM 구조부터 달라질 때(모바일 대화형 배치) 쓴다. */
export function useMediaQuery(query: string): boolean {
  const [match, setMatch] = useState(() => typeof window !== "undefined" && window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return Boolean(match);
}

export const NARROW_QUERY = "(max-width: 900px)";
export const useIsNarrow = () => useMediaQuery(NARROW_QUERY);

/**
 * 동작이 끝났다는 짧은 확인 문구("저장했어요"). flash(msg)로 띄우면 ms 뒤 저절로 사라진다.
 * 화면에는 role="status"인 <StatusFlash>로 그린다(화면 읽기 프로그램도 읽는다).
 */
export function useFlash(ms = 2600): [string | null, (message: string) => void] {
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const flash = useCallback(
    (m: string) => {
      window.clearTimeout(timer.current);
      setMessage(m);
      timer.current = window.setTimeout(() => setMessage(null), ms);
    },
    [ms],
  );
  return [message, flash];
}
