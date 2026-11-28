import { useEffect, useMemo, useRef, useState } from "react";
import { useServices } from "@/services/ServicesContext";
import { Button, TopBar } from "@/shared/ui";
import { cx } from "@/shared/lib/cx";
import { LiveDriver, ScriptDriver } from "./drivers";
import { NURSING_PLAN, NURSING_SCRIPT } from "./model/plan";
import { countsOf, type Note } from "./model/teachMachine";
import { Paper, type Audience } from "./components/Paper";
import { Ribbon, type RibbonMark } from "./components/Ribbon";
import { ZzongLegacy, type ZzongMood } from "./components/ZzongLegacy";
import { useTeachSession } from "./useTeachSession";
import s from "./teach.module.css";

/** 띠 위에 꽂는 말. 학생 화면에 보이므로 되묻기가 맞았는지 틀렸는지는 드러내지 않는다. */
function markOf(n: Note): RibbonMark {
  if (n.kind === "taught") return { id: n.id, label: "받아 적음" };
  if (n.kind === "blank") return { id: n.id, label: "빈칸" };
  if (n.status === "asked") return { id: `${n.id}:asked`, label: "되물음" };
  if (n.status === "corrected") return { id: `${n.id}:done`, label: "바로잡음" };
  if (n.status === "unanswered") return { id: `${n.id}:done`, label: "대답 없음" };
  return { id: `${n.id}:done`, label: "대답함" };
}

/**
 * 가르치기 시제품(시안 E). 학생이 쫑이에게 자기 과제를 말로 가르치면 여백에 필기가 쌓인다.
 * 기존 응시 흐름과 분리된 실험 화면이다. 주소에 ?demo=1 을 붙이면 대본으로 바로 재생한다.
 */
export function TeachLabPage() {
  const services = useServices();
  const { state, step, heard, error, start, getLevel, mode } = useTeachSession(NURSING_PLAN);
  const [audience, setAudience] = useState<Audience>("student");
  const [runKey, setRunKey] = useState(0);
  const liveSupported = useMemo(() => services.createTranscriber().supported, [services]);
  const auto = useRef(false);

  const playScript = () => {
    setAudience("student");
    setRunKey((k) => k + 1);
    void start(new ScriptDriver(NURSING_SCRIPT));
  };
  const playLive = () => {
    setAudience("student");
    setRunKey((k) => k + 1);
    void start(new LiveDriver(services));
  };

  useEffect(() => {
    if (auto.current || !new URLSearchParams(window.location.search).has("demo")) return;
    auto.current = true;
    playScript();
    // 처음 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { phase } = state;
  const counts = countsOf(state);
  const mood: ZzongMood = phase === "speaking" ? "ask" : phase === "listening" ? "listen" : phase === "done" ? "think" : "idle";
  const marks = useMemo(() => state.notes.flatMap((n) => (n.kind === "check" && n.status !== "asked" ? [{ id: `${n.id}:asked`, label: "되물음" }, markOf(n)] : [markOf(n)])), [state.notes]);
  const idle = phase === "idle";
  const done = phase === "done";

  return (
    <div className={s.page}>
      <TopBar
        crumb={<span>가르치기 시제품</span>}
        right={
          !idle && (
            <div className={s.actions}>
              {done && (
                <Button variant="ghost" size="sm" onClick={() => setAudience((a) => (a === "student" ? "professor" : "student"))}>
                  {audience === "student" ? "교수님이 보는 모습" : "학생이 보는 모습"}
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={playScript}>
                대본으로 다시
              </Button>
              {liveSupported && (
                <Button size="sm" onClick={playLive}>
                  내 목소리로
                </Button>
              )}
            </div>
          )
        }
      />
      <main className={s.stage}>
        <div className={s.top}>
          <Paper plan={NURSING_PLAN} lit={state.lit} gaps={state.gaps} anchor={state.anchor} marked={state.marked} notes={state.notes} audience={audience} mood={mood} getLevel={getLevel} started={!idle} />
          <aside className={s.live}>
            {idle ? (
              <div className={s.intro}>
                <ZzongLegacy mood="idle" className={s.introZ} />
                <h1>쫑이에게 내 과제를 가르쳐 주세요</h1>
                <p>쫑이는 이 과제를 모르는 후배예요. 말로 설명해 주면 쫑이가 과제 여백에 받아 적어요. 가끔 잘못 알아들으니까, 틀렸으면 바로잡아 주세요.</p>
                <div className={s.introBtns}>
                  {liveSupported && (
                    <Button block onClick={playLive}>
                      내 목소리로 해 보기
                    </Button>
                  )}
                  <Button block variant={liveSupported ? "secondary" : "primary"} onClick={playScript}>
                    대본으로 먼저 보기
                  </Button>
                </div>
                {!liveSupported && <p className={s.hint}>이 브라우저는 음성 인식을 지원하지 않아요. 크롬에서 열면 내 목소리로 해 볼 수 있어요.</p>}
                {liveSupported && <p className={s.hint}>크롬에서, 가능하면 이어폰을 끼고 해 주세요. 쫑이 목소리가 마이크로 다시 들어가면 헷갈려 해요.</p>}
                {error && (
                  <p className={s.error} role="alert">
                    {error}
                  </p>
                )}
              </div>
            ) : (
              <>
                <div className={s.counts}>
                  <div className={s.c1}>
                    가르친 것<b>{counts.taught}</b>
                  </div>
                  <div className={s.c2}>
                    바로잡은 것<b>{counts.corrected}</b>
                  </div>
                  <div className={s.c3}>
                    {audience === "professor" ? "빈칸" : "아직 못 들은 것"}
                    <b>{counts.blanks}</b>
                  </div>
                </div>
                <div className={s.zrow}>
                  <ZzongLegacy mood={mood} getLevel={getLevel} className={s.dockZ} />
                  <div className={s.zbub} aria-live="polite">
                    <small>쫑이가 하는 말</small>
                    {done ? "고마워요! 덕분에 많이 알게 됐어요. 제가 적은 걸 한번 봐 주세요." : step?.ask}
                  </div>
                </div>
                <div className={cx(s.me, phase !== "listening" && s.meIdle)}>
                  <small>
                    <i />
                    {mode === "live" ? "지금 하는 말 (내 마이크)" : "지금 하는 말 (대본)"}
                  </small>
                  {phase === "listening" && !heard ? <span className={s.waiting}>천천히 생각하고 말해도 돼요</span> : heard}
                  {phase === "listening" && <span className={s.cursor} />}
                </div>
                {done && (
                  <p className={s.doneNote}>
                    {audience === "student"
                      ? "학생에게는 쫑이의 되묻기가 맞았는지 틀렸는지 알려 주지 않아요."
                      : "교수님께는 되묻기마다 무슨 일이 있었는지 사실 그대로 적혀요. 판단은 교수님이 해요."}
                  </p>
                )}
              </>
            )}
          </aside>
        </div>
        <Ribbon getLevel={getLevel} who={phase === "speaking" ? "z" : phase === "listening" ? "s" : null} running={phase === "speaking" || phase === "listening"} marks={marks} runKey={runKey} />
      </main>
    </div>
  );
}
