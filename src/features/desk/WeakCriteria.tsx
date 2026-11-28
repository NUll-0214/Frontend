import { Link } from "react-router";
import { percent, type WeakCriterion } from "@/domain/desk";
import { VERDICTS } from "@/domain/verdict";
import { VerdictMark } from "@/shared/ui/VerdictMark";
import { ChevronRightIcon } from "@/shared/ui/icons";
import { VerdictBar } from "./Overview";
import s from "./desk.module.css";

/** '설명 못함' 비율이 이만큼(%) 이상이면 숫자를 빨갛게 하고 "많음"을 붙인다. */
export const HIGH_NOT_EXPLAINED = 30;
/** 응답(판정된 답)이 이보다 적으면 "응답 적음"을 붙인다. */
export const FEW_ANSWERS = 5;

/**
 * 현황의 "반이 어려워한 기준"(이슈 #29). 한 줄 = 루브릭 기준 하나, 네 칸:
 * [설명 못함 %] [기준 문장 / 과목 · 과제 · 응답 수] [판정 막대 + 판정별 사람 수] [AI 제안 N · 교수 확정 N].
 * '설명 못함' 비율이 높은 순이다(`weakCriteria`). 줄을 누르면 그 과제의 학생 표로 간다.
 */
export function WeakCriteria({ items, hrefOf }: { items: readonly WeakCriterion[]; hrefOf: (assignmentId: string) => string }) {
  return (
    <section id="desk-weak" className={`${s.section} ${s.weakSection}`} aria-labelledby="desk-weak-head">
      <div className={s.sectionHead}>
        <div className={s.weakHead}>
          <h2 id="desk-weak-head" className={s.groupHead}>
            반이 어려워한 기준
          </h2>
          {items.length > 0 && <span className={s.groupHeadSub}>설명 못함 비율 높은 순</span>}
        </div>
        {items.length > 0 && <p className={s.sectionNote}>판단 전인 답은 AI 제안으로 세요</p>}
      </div>
      {items.length === 0 ? (
        <div className={s.weakEmpty}>
          <p className={s.weakEmptyText}>아직 어려워한 기준이 없어요</p>
          <p className={s.weakEmptyHint}>부분 이해나 설명 못함인 답이 생기면 여기에 보여요.</p>
        </div>
      ) : (
        <ul className={s.weak}>
          {items.map((item) => {
            const share = percent(item.counts.not_explained, item.judged) ?? 0;
            const high = share >= HIGH_NOT_EXPLAINED;
            return (
              <li key={`${item.assignmentId}:${item.column.index}`}>
                <Link to={hrefOf(item.assignmentId)} className={s.weakRow}>
                  {/* 많은 줄은 빨간 숫자 + ▲ 모양으로 보인다(색만으로 뜻을 전하지 않게). 읽기 프로그램에는 "많음"을 글자로 읽힌다. */}
                  <span className={s.weakPct} data-high={high || undefined}>
                    <b>{share}%</b>
                    <span className={s.weakPctLabel}>
                      {high && (
                        <span className={s.weakPctMark} aria-hidden>
                          ▲
                        </span>
                      )}
                      설명 못함{high && <span className="visually-hidden"> 많음</span>}
                    </span>
                  </span>
                  <span className={s.weakWhat}>
                    <span className={s.weakTitle} title={item.column.title}>
                      {item.column.title}
                    </span>
                    <span className={s.weakFrom}>
                      <span className={s.weakFromText}>{[item.course, item.assignmentTitle, `응답 ${item.judged}명`].filter(Boolean).join(" · ")}</span>
                      {item.judged < FEW_ANSWERS && <span className={s.weakFew}>응답 적음</span>}
                    </span>
                  </span>
                  <span className={s.weakDist}>
                    <VerdictBar counts={item.counts} />
                    <span className={s.weakCounts}>
                      {VERDICTS.map((v) => (
                        <span key={v.value} className={s.weakCount} data-tone={v.value}>
                          <VerdictMark verdict={v.value} size={10} />
                          {v.label} <b>{item.counts[v.value]}</b>
                        </span>
                      ))}
                    </span>
                  </span>
                  <span className={s.weakJudged}>
                    AI 제안 {item.judged - item.professorJudged} · <b>교수 확정 {item.professorJudged}</b>
                  </span>
                  <span className={s.weakOpen} aria-hidden>
                    <ChevronRightIcon />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
