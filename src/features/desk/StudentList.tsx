import { Link } from "react-router";
import type { SessionListItem, Verdict } from "@/domain/types";
import type { OverviewStudent } from "@/domain/overview";
import { verdictMeta } from "@/domain/verdict";
import { SHORT_VERDICT, judgedMarks, wholeScore } from "@/domain/studentList";
import { cx } from "@/shared/lib/cx";
import { VerdictMark } from "@/shared/ui/VerdictMark";
import { ArrowRightIcon, PersonCheckIcon } from "@/shared/ui/icons";
import l from "./studentList.module.css";

// 과제 화면 "학생" 탭의 한 줄 표(프론트 이슈 #36)에 들어가는 작은 조각들: 요약 띠 · 판정 칩 · 이름 옆 표시 · 인용 · 점수 · 판단 점 · 범례.
// 첫 화면(현황)의 표는 이것을 쓰지 않는다.

export const TEMP_SCORE = "AI 제안이 섞인 임시 점수";

/** 표 위 한 줄 요약 띠. 칸을 누르면 그 걸러 보기로, 오른쪽 끝 버튼은 첫 직접 볼 답으로. */
export function StudentStrip({
  judged,
  total,
  look,
  check,
  firstLookHref,
  onTodo,
  onLook,
  onCheck,
}: {
  judged: number;
  total: number;
  look: number;
  check: number;
  firstLookHref: string | null;
  onTodo: () => void;
  onLook: () => void;
  onCheck: () => void;
}) {
  const width = total > 0 ? `${Math.round((judged / total) * 100)}%` : "0%";
  return (
    <div className={l.strip} role="group" aria-label="학생 요약">
      <button type="button" className={l.stripItem} onClick={onTodo} aria-label={`판단한 학생 ${judged}명 / 응시 끝 ${total}명, 판단 남음만 보기`}>
        <span className={l.stripLabel}>판단</span>
        <b className={l.stripNum}>{judged}</b>
        <span className={l.stripLabel}>/ {total}명</span>
        <span className={l.stripBar} aria-hidden>
          <i style={{ width }} />
        </span>
      </button>
      <button type="button" className={l.stripItem} onClick={onLook} aria-label={`직접 볼 답 ${look}개, 할 일 순으로 보기`}>
        <span className={l.stripLabel}>직접 볼 답</span>
        <b className={l.stripNum}>{look}</b>
      </button>
      <button type="button" className={l.stripItem} onClick={onCheck} aria-label={`대면 확인 권장 ${check}명만 보기`}>
        <span className={l.stripLabel}>대면 확인 권장</span>
        <b className={l.stripNum}>{check}</b>
      </button>
      {firstLookHref && (
        <Link to={firstLookHref} className={l.stripGo}>
          직접 볼 답부터 보기
          <ArrowRightIcon />
        </Link>
      )}
    </div>
  );
}

/** 짧은 판정 칩: 막대 + "이해·부분·못함". 교수 판단은 색 채움, AI 제안은 테두리만. 읽기 프로그램에는 전체 이름과 누구의 판정인지. */
export function VerdictChip({ verdict, mine }: { verdict: Verdict | null; mine: boolean }) {
  if (!verdict) return <span className={l.none}>—</span>;
  const who = mine ? "교수 판단" : "AI 제안";
  const label = verdictMeta(verdict).label;
  return (
    <span className={cx(l.chip, mine && l.chipMine)} data-tone={verdict} title={`${label} · ${who}`}>
      <VerdictMark verdict={verdict} size={11} />
      <span aria-hidden>{SHORT_VERDICT[verdict]}</span>
      <span className="visually-hidden">
        {label} ({who})
      </span>
    </span>
  );
}

/** 이름 옆 작은 "대면 확인 권장·예정" 표시: 사람 그림 + 글자 툴팁 + 읽기 프로그램용 문장. 판정 색은 쓰지 않는다. */
export function CheckMark({ text }: { text: string }) {
  return (
    <span className={l.checkMark} title={text}>
      <PersonCheckIcon />
      <span className="visually-hidden">{text}</span>
    </span>
  );
}

/** 학생이 한 말: 가장 약했던 답의 학생 인용 한 줄(앞에 기준 번호). 인용이 없으면 빈 칸. */
export function SaidQuote({ said }: { said: OverviewStudent["said"] }) {
  if (!said?.quote) return <span className={l.none}>—</span>;
  return (
    <span className={l.quote} title={`기준 ${said.criterion + 1} · “${said.quote}”`}>
      <b className={l.quoteNum}>
        {said.criterion + 1}
        <span className="visually-hidden">번 기준에서</span>
      </b>
      <span className={l.quoteText}>“{said.quote}”</span>
    </span>
  );
}

/** 점수: 정수. 교수 판단이 다 끝났으면 진하게, AI 제안이 섞였으면 회색 + 점선 밑줄(임시 점수). 등수는 점수순일 때만. */
export function ScoreCell({ student, rank }: { student: OverviewStudent | undefined; rank: boolean }) {
  if (!student || student.score === null) return <span className={l.none}>—</span>;
  const n = wholeScore(student.score);
  return (
    <span className={l.score}>
      {student.final ? (
        <b className={l.scoreFinal}>{n}</b>
      ) : (
        <span className={l.scoreTemp} title={TEMP_SCORE}>
          {n}
          <span className="visually-hidden"> ({TEMP_SCORE})</span>
        </span>
      )}
      {rank && student.rank !== null && <small className={l.rank}>{student.rank}등</small>}
    </span>
  );
}

/** 판단 점: 질문마다 하나, 교수가 판단한 질문만 채운다. */
export function JudgedDots({ row }: { row: SessionListItem }) {
  const marks = judgedMarks(row);
  if (marks.length === 0) return <span className={l.none}>—</span>;
  const done = marks.filter(Boolean).length;
  return (
    <span className={l.dots} title={`판단 ${done}/${marks.length}`}>
      {marks.map((on, i) => (
        <i key={i} data-on={on ? "" : undefined} aria-hidden />
      ))}
      <span className="visually-hidden">
        판단 {done}/{marks.length}
      </span>
    </span>
  );
}

/** 표 아래 범례 한 줄: 교수님 판단 / AI 제안 / 임시 점수. 견본은 표의 칸과 같은 모양이다. */
export function StudentLegend() {
  return (
    <p className={l.legend}>
      <span>
        <span className={cx(l.chip, l.chipMine)} data-tone="understood" aria-hidden>
          <VerdictMark verdict="understood" size={11} />
          이해
        </span>
        교수님 판단
      </span>
      <span>
        <span className={l.chip} data-tone="understood" aria-hidden>
          <VerdictMark verdict="understood" size={11} />
          이해
        </span>
        AI 제안
      </span>
      <span>
        <span className={l.scoreTemp} aria-hidden>
          58
        </span>
        {TEMP_SCORE}
      </span>
    </p>
  );
}
