import type { CSSProperties } from "react";
import { Link } from "react-router";
import type { ClassMap, MapStudent, SessionStatus } from "@/domain/types";
import { PageThumb, type ThumbMark } from "@/features/paper/PageThumb";
import { cx } from "@/shared/lib/cx";
import s from "./assign.module.css";

/** 끝나지 않은 응시 위에 붙이는 상태 글자. completed는 붙이지 않는다(`done`이면 안 그린다). */
const WALL_LABEL: Record<SessionStatus, string> = {
  generating: "질문 준비 중",
  generation_failed: "질문 만들기 실패",
  awaiting_review: "검수 대기",
  in_progress: "응시 중",
  completed: "",
};

/**
 * 학생들이 낸 과제를 한 벽에 붙인다. 고른 "확인하고 싶은 것"이 있으면 학생마다 그 자리가 있는 쪽을 보여 주고
 * 그 상자만 켠다. 없으면 첫 쪽과 모든 표시를 보여 준다.
 */
export function StudentWall({ map, goal, filter }: { map: ClassMap; goal: number | null; filter: (st: MapStudent) => boolean }) {
  const students = map.students.filter(filter);
  return (
    <ul className={s.wall}>
      {students.map((st, i) => {
        const focus = goal === null ? null : st.marks.find((m) => m.goal_index === goal) ?? null;
        const page = focus?.page ?? st.sheets[0]?.page ?? 1;
        const sheet = st.sheets.find((x) => x.page === page) ?? st.sheets[0];
        const marks: ThumbMark[] = st.marks.flatMap((m) =>
          // 쪽이 없는 표시(코드 과제)는 쪽 그림 위에 놓을 자리가 없다.
          m.box && m.page !== null ? [{ key: m.question_id, page: m.page, box: m.box, tone: m.tone, faint: goal !== null && m.goal_index !== goal }] : [],
        );
        const done = st.status === "completed";
        const body = (
          <>
            <span className={s.wallPaper}>
              {sheet ? <PageThumb sheet={sheet} marks={marks} width={172} /> : <span className={s.wallBlank} />}
              {!done && <span className={s.wallLive}>{WALL_LABEL[st.status]}</span>}
            </span>
            <span className={s.wallName}>
              <b>{st.student_name}</b>
              {st.needs_check && <em>대면 확인 권장</em>}
            </span>
          </>
        );
        return (
          <li key={st.session_id} className={cx(s.wallItem, !done && s.wallItemLive, focus && s.wallItemFocus)} style={{ "--n": i } as CSSProperties} data-goal={goal ?? undefined}>
            {done ? (
              <Link to={`/review/${st.session_id}${focus ? `?q=${focus.question_id}` : ""}`}>{body}</Link>
            ) : (
              <div>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
