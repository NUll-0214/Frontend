import { Link } from "react-router";
import { stackBar, type CourseAssignment } from "@/domain/course";
import { verdictMeta } from "@/domain/verdict";
import s from "./course.module.css";

const BAR_W = 64;
const BAR_H = 168;
/** 칸 안에 % 글자를 넣을 만큼 높은 칸만 글자를 쓴다. */
const LABEL_MIN_H = 22;

function monthDay(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

function barLabel(a: CourseAssignment): string {
  const total = a.counts.understood + a.counts.partial + a.counts.not_explained;
  if (total === 0) return `${a.title}. 아직 끝난 응시가 없어요. 과제 열기`;
  const parts = (["understood", "partial", "not_explained"] as const).map((v) => `${verdictMeta(v).label} ${a.counts[v]}개`);
  return `${a.title}. 답 ${total}개 가운데 ${parts.join(", ")}. 과제 열기`;
}

/**
 * 주차별 이해 추이: 과제(오래된 순)마다 세로 막대 하나. 막대는 응시가 끝난 답의 판정 비율(아래에서 위로 설명 못함·부분 이해·이해함),
 * 가장 최근 과제는 진하게. 과제 제목은 두 줄까지 보이고 넘치면 줄인다(1차·2차처럼 앞이 같은 제목도 구분되게).
 * 막대를 누르면 그 과제 화면으로 간다. 그림은 SVG로 직접 그린다.
 */
export function TrendChart({ assignments, hrefOf }: { assignments: readonly CourseAssignment[]; hrefOf: (assignmentId: string) => string }) {
  const latest = assignments.length - 1;
  return (
    <div className={s.trendScroll}>
      <ol className={s.trend} aria-label="과제별 판정 비율" style={{ gridTemplateColumns: `repeat(${assignments.length}, minmax(72px, 112px))` }}>
        {assignments.map((a, i) => {
          const segs = stackBar(a.counts, BAR_H);
          return (
            <li key={a.id}>
              <Link to={hrefOf(a.id)} className={s.col} aria-label={barLabel(a)} data-latest={i === latest ? "" : undefined}>
                <svg className={s.bar} viewBox={`0 0 ${BAR_W} ${BAR_H}`} aria-hidden focusable="false">
                  {segs.length === 0 ? (
                    <>
                      <rect className={s.barEmpty} x="1" y="1" width={BAR_W - 2} height={BAR_H - 2} rx="9" />
                      <text className={s.barEmptyText} x={BAR_W / 2} y={BAR_H / 2 + 4} textAnchor="middle">
                        응시 전
                      </text>
                    </>
                  ) : (
                    segs.map((seg) => (
                      <g key={seg.verdict} data-tone={seg.verdict}>
                        <rect className={s.seg} x="0" y={seg.y + 1} width={BAR_W} height={Math.max(seg.height - 2, 1)} rx="5" />
                        {seg.height >= LABEL_MIN_H && (
                          <text className={s.segText} x={BAR_W / 2} y={seg.y + seg.height / 2 + 4.5} textAnchor="middle">
                            {seg.percent}%
                          </text>
                        )}
                      </g>
                    ))
                  )}
                </svg>
                <span className={s.colTitle} title={a.title}>
                  {a.title}
                </span>
                <span className={s.colDate}>{monthDay(a.created_at)}</span>
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
