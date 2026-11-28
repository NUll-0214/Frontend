import { percentFlow, sparkPoints, watchTone, type CourseWatch } from "@/domain/course";
import s from "./course.module.css";

const SPARK_W = 112;
const SPARK_H = 30;

/** 학생 한 명의 점수 흐름을 작은 꺾은선으로. 같은 숫자가 바로 옆에 글자로 있으므로 읽기 프로그램에서는 뺀다. */
function Spark({ percents, tone }: { percents: ReadonlyArray<number | null>; tone: string }) {
  const pts = sparkPoints(percents, SPARK_W, SPARK_H, 5);
  if (pts.length === 0) return <span className={s.sparkSlot} aria-hidden />;
  return (
    <svg className={s.spark} data-tone={tone} width={SPARK_W} height={SPARK_H} viewBox={`0 0 ${SPARK_W} ${SPARK_H}`} aria-hidden focusable="false">
      <polyline points={pts.map((p) => `${p.x},${p.y}`).join(" ")} />
      {pts.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={i === pts.length - 1 ? 3.8 : 2.4} />
      ))}
    </svg>
  );
}

/** 눈여겨볼 학생: 이름 · 사실 한 줄(서버 문장 + 점수 흐름) · 작은 꺾은선. 색은 문장과 함께 간다(내려감·오름·대면 확인 권장). */
export function WatchList({ watch }: { watch: readonly CourseWatch[] }) {
  if (watch.length === 0) return <p className={s.empty}>눈에 띄는 변화가 없어요.</p>;
  return (
    <ul className={s.watchList}>
      {watch.map((w) => (
        <li key={`${w.student_name}-${w.kind}`} className={s.watch}>
          <b className={s.watchName}>{w.student_name}</b>
          <span className={s.watchFact}>
            {w.label_ko}
            {w.percents.length > 0 && <span className={s.flow}> · {percentFlow(w.percents)}</span>}
          </span>
          <Spark percents={w.percents} tone={watchTone(w.kind)} />
        </li>
      ))}
    </ul>
  );
}
