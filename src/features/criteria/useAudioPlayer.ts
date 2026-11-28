import { useCallback, useEffect, useRef, useState } from "react";
import { useApi } from "@/services/ServicesContext";

export interface AudioPlayer {
  current: string | null;
  toggle(url: string): void;
}

/** 녹음은 한 번에 하나만 재생한다. */
export function useAudioPlayer(): AudioPlayer {
  const api = useApi();
  const el = useRef<HTMLAudioElement | null>(null);
  const [current, setCurrent] = useState<string | null>(null);

  useEffect(() => {
    const a = new Audio();
    a.onended = () => setCurrent(null);
    el.current = a;
    return () => {
      a.pause();
      el.current = null;
    };
  }, []);

  const toggle = useCallback(
    (url: string) => {
      const a = el.current;
      if (!a) return;
      if (current === url) {
        a.pause();
        setCurrent(null);
        return;
      }
      a.src = api.assetUrl(url);
      void a.play().catch(() => setCurrent(null));
      setCurrent(url);
    },
    [api, current],
  );

  return { current, toggle };
}
