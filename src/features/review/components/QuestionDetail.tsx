import type { ReportItem } from "@/domain/types";
import { EvidenceLine, FlagNotes } from "@/shared/ui";
import s from "./prof.module.css";

/**
 * 물은 말: 교수가 정한 기준(작은 줄: 기준 번호·제목·배점)과 질문 문장.
 * 질문이 기댄 원문 인용은 종이가 옆에 없을 때만 그린다(`withQuote`). 종이가 있으면 짚은 곳이 그 자리를 보여 준다.
 */
export function QuestionHead({ item, withQuote = true }: { item: ReportItem; withQuote?: boolean }) {
  const criterion = item.criterion;
  const basis = criterion?.title ?? item.goal;
  // 배점(백엔드 #23)은 기준 사본에 실려 올 때만 적는다
  const weight = (criterion as { weight?: unknown } | null)?.weight;
  return (
    <div>
      {basis && (
        <p className={s.crit}>
          {criterion && <b>기준 {criterion.index + 1}</b>}
          {basis}
          {typeof weight === "number" && ` · 배점 ${weight}점`}
        </p>
      )}
      <h2 className={s.dq}>{item.question}</h2>
      {withQuote && <EvidenceLine quotes={item.evidence} className={s.groundGap} />}
      <FlagNotes flags={item.review_flags} className={s.groundGap} />
    </div>
  );
}
