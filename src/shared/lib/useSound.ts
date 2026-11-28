import { useEffect, useState } from "react";
import { setSoundEnabled, soundEnabled } from "./sound";

/** 소리 켬/끔 상태(이 기기에 저장). */
export function useSoundToggle(): [boolean, () => void] {
  const [on, setOn] = useState(soundEnabled);
  useEffect(() => {
    const sync = () => setOn(soundEnabled());
    window.addEventListener("seolmyeong-sound", sync);
    return () => window.removeEventListener("seolmyeong-sound", sync);
  }, []);
  return [on, () => setSoundEnabled(!on)];
}
