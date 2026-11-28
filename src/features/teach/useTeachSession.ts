import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { TeachDriver } from "./drivers";
import type { TeachPlan } from "./model/plan";
import { createTeachState, currentStep, teachReducer } from "./model/teachMachine";

const LOUD = 0.1;
const PAUSE_MS = 1300; // 이만큼 조용하면 "말을 마쳤다"로 본다
const SETTLE_MS = 800; // 인식 결과가 늦게 오는 것을 기다린다

/** 상태 머신과 말하고 듣는 수단(driver)을 잇는다. */
export function useTeachSession(plan: TeachPlan) {
  const [state, dispatch] = useReducer(teachReducer, plan, createTeachState);
  const [driver, setDriver] = useState<TeachDriver | null>(null);
  const [heard, setHeard] = useState("");
  const [error, setError] = useState<string | null>(null);
  const driverRef = useRef<TeachDriver | null>(null);

  const step = currentStep(state);
  const { phase, stepIndex } = state;

  useEffect(() => {
    if (!driver || !step) return;
    let alive = true;
    if (phase === "speaking") {
      void driver.speak(step.ask).then(() => alive && dispatch({ type: "SPOKEN" }));
      return () => {
        alive = false;
      };
    }
    if (phase !== "listening") return;
    setHeard("");
    let heardAt = 0;
    let lastLoud = performance.now();
    driver.listen(step.id, (text) => {
      if (!alive) return;
      heardAt = performance.now();
      setHeard(text);
      dispatch({ type: "HEARD", text });
    });
    const watch = window.setInterval(() => {
      const now = performance.now();
      if (driver.level() > LOUD) lastLoud = now;
      if (heardAt && now - lastLoud > PAUSE_MS && now - heardAt > SETTLE_MS) dispatch({ type: "PAUSE" });
    }, 120);
    const limit = window.setTimeout(() => dispatch({ type: "TIMEOUT" }), step.timeLimitSec * 1000);
    return () => {
      alive = false;
      window.clearInterval(watch);
      window.clearTimeout(limit);
      driver.stopListening();
    };
    // step은 stepIndex로 정해진다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driver, phase, stepIndex]);

  const stop = useCallback(() => {
    driverRef.current?.dispose();
    driverRef.current = null;
    setDriver(null);
  }, []);

  const start = useCallback(
    async (next: TeachDriver) => {
      stop();
      setError(null);
      setHeard("");
      dispatch({ type: "RESET" });
      try {
        await next.prepare();
      } catch {
        next.dispose();
        setError("마이크를 쓸 수 없어요. 브라우저 주소창에서 마이크를 허용한 뒤 다시 눌러 주세요.");
        return;
      }
      driverRef.current = next;
      setDriver(next);
      dispatch({ type: "START" });
    },
    [stop],
  );

  useEffect(() => stop, [stop]);

  const getLevel = useCallback(() => driverRef.current?.level() ?? 0, []);
  return { state, step, heard, error, start, stop, getLevel, mode: driver?.kind ?? null };
}
