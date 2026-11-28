import type { ReactNode } from "react";
import { Link } from "react-router";
import type { SessionListItem } from "@/domain/types";
import { needsCheck } from "@/domain/desk";
import { relativeTime } from "@/domain/dashboard";
import { ArrowRightIcon, CheckIcon, ChevronRightIcon } from "@/shared/ui/icons";
import { CheckChip } from "./GradeTable";
import s from "./desk.module.css";

// 현황의 "지금 할 일"(숫자 카드 아래). 사이드바가 못 담는 한 가지(다음 한 건이 '누구'인지)를 한 줄로 보이고 바로 열게 한다.
// AI 제안은 여기에 그리지 않는다: 답을 읽기도 전에 AI 판정부터 보이지 않게.
// 처음 쓰는 네 걸음은 여기서 그리지 않는다(이슈 #29). 과제가 하나도 없을 때의 빈 화면에만 있다.

/** 처음 쓰는 교수에게 보이는 네 걸음. 글자는 여기 한 곳에만 둔다. */
export const FIRST_STEPS = ["과제 만들기", "학생에게 링크 보내기", "학생이 말로 답하기", "근거 보고 판단하기"] as const;

/** 네 걸음 한 줄. 끝난 걸음은 체크, 지금 걸음만 진하게. 숫자·백분율은 적지 않는다. */
export function FirstSteps({ now, className }: { now: number; className?: string }) {
  return (
    <ol className={className ? `${s.steps} ${className}` : s.steps} aria-label="처음 쓰는 순서">
      {FIRST_STEPS.map((label, i) => {
        const state = i < now ? "done" : i === now ? "now" : "todo";
        return (
          <li key={label} className={s.step} data-state={state} aria-current={state === "now" ? "step" : undefined}>
            <span className={s.stepMark} aria-hidden>
              {state === "done" && <CheckIcon />}
            </span>
            <span className={s.stepLabel}>
              {label}
              {state === "done" && <span className="visually-hidden"> (끝남)</span>}
            </span>
            {i < FIRST_STEPS.length - 1 && (
              <span className={s.stepSep} aria-hidden>
                <ChevronRightIcon />
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export interface NextUpProps {
  /** 질문 검수를 기다리는 학생 수와 검수 화면 주소. 0명이면 그 줄이 없다. */
  review: { count: number; href: string | null };
  /** 다음에 판단할 학생(할 일 순 첫 학생)과 여는 주소. */
  next: { row: SessionListItem; href: string; assignmentTitle: string | undefined } | null;
  /** 교수 판단이 하나라도 있으면 "이어서 판단하기", 없으면 "판단 시작하기". */
  started: boolean;
  /** 응시가 하나도 없을 때: 링크를 보낼 과제(가장 최근 과제)와 복사 버튼. */
  invite: { assignmentTitle: string; action: ReactNode } | null;
  /** 지금 응시 중인 학생 수(판단할 학생이 없을 때 한 줄 덧붙인다). */
  live: number;
}

export function NextUp({ review, next, started, invite, live }: NextUpProps) {
  const hasReview = review.count > 0 && review.href !== null;
  return (
    <section className={s.nextUp} aria-label="지금 할 일">
      {hasReview && review.href && (
        <div className={s.nextRow}>
          <span className={s.nextLabel}>질문 검수</span>
          <div className={s.nextMain}>
            <p className={s.nextLine}>{review.count}명이 응시를 기다리고 있어요</p>
          </div>
          <Link to={review.href} className={s.quietBtn}>
            검수하기
          </Link>
        </div>
      )}
      {next ? (
        <div className={s.nextRow}>
          <span className={s.nextLabel}>다음 판단</span>
          <div className={s.nextMain}>
            <p className={s.nextName}>
              <span className={s.nextNameText}>{next.row.student_name}</span>
              {needsCheck(next.row) && <CheckChip row={next.row} />}
            </p>
            <p className={s.nextSub}>
              {[next.assignmentTitle, next.row.completed_at ? `${relativeTime(next.row.completed_at)} 응시 끝` : null].filter(Boolean).join(" · ")}
            </p>
          </div>
          <Link to={next.href} className={s.go}>
            {started ? "이어서 판단하기" : "판단 시작하기"}
            <ArrowRightIcon />
          </Link>
        </div>
      ) : invite ? (
        <div className={s.nextRow} data-plain>
          <div className={s.nextMain}>
            <p className={s.nextLine}>학생에게 링크를 보내 주세요</p>
            <p className={s.nextSub}>{invite.assignmentTitle}</p>
          </div>
          {invite.action}
        </div>
      ) : (
        !hasReview && (
          <div className={s.nextRow} data-plain>
            <div className={s.nextMain}>
              <p className={s.nextLine}>지금 판단할 학생이 없어요</p>
              {live > 0 && <p className={s.nextSub}>응시 중 {live}명 · 응시가 끝나면 판단 남음으로 옮겨져요</p>}
            </div>
          </div>
        )
      )}
    </section>
  );
}
