import type { SessionListItem } from "@/domain/types";
import { Button, Kbd } from "@/shared/ui";
import { ChevronRightIcon } from "@/shared/ui/icons";
import s from "./prof.module.css";

export type PagerDir = "next" | "prev";
/** 끝에서 더 넘기려 할 때의 알림: 누른 쪽 버튼 아래에 뜬다. */
export interface PagerEdge {
  dir: PagerDir;
  text: string;
}

/**
 * 심사 화면 헤더의 학생 넘기기 묶음: `K ‹ 이하은` · `3 / 22` · `정민재 › J`.
 * 누구로 가는지(이름)와 몇 번째인지(같은 과제의 할 일 순서)를 보여 준다. 순서를 모르면(목록을 아직 못 읽음) 자리 숫자는 숨긴다.
 * 끝에서는 버튼을 눌러도 움직이지 않고 "마지막 학생이에요"를 잠깐 보인다. 그래서 `disabled` 대신 `aria-disabled`로 둔다
 * (`disabled` 버튼은 눌러도 아무 일이 없어 알림을 띄울 수 없다).
 * 휴대폰 폭에서는 이름을 빼고 화살표와 자리 숫자만 남긴다(이름은 title·읽기 프로그램에 남는다).
 */
export function StudentPager({
  prev,
  next,
  position,
  total,
  onGo,
  onWarm,
  edge,
}: {
  prev: SessionListItem | null;
  next: SessionListItem | null;
  /** 지금 학생의 자리(1부터). total이 0이면 숨긴다. */
  position: number;
  total: number;
  onGo: (dir: PagerDir) => void;
  /** 버튼에 마우스를 올리거나 초점이 가면 그 학생을 미리 받는다. */
  onWarm: (sessionId: string) => void;
  /** 끝에서 더 넘기려 할 때 버튼 아래에 잠깐 보이는 말. */
  edge: PagerEdge | null;
}) {
  const warm = (row: SessionListItem | null) => () => row && onWarm(row.id);
  return (
    <nav className={s.pager} aria-label="학생 넘기기">
      <Button
        variant="secondary"
        size="sm"
        className={s.pagerBtn}
        aria-disabled={!prev}
        title={prev ? `이전 학생: ${prev.student_name}` : undefined}
        aria-label={prev ? `이전 학생 ${prev.student_name}` : "이전 학생"}
        onClick={() => onGo("prev")}
        onPointerEnter={warm(prev)}
        onFocus={warm(prev)}
      >
        <Kbd>K</Kbd>
        <span className={s.pagerArrow} data-dir="prev" aria-hidden>
          <ChevronRightIcon />
        </span>
        <span className={s.pagerName}>{prev ? prev.student_name : "이전"}</span>
      </Button>
      {total > 0 && (
        <span className={s.pagerPos} aria-label={`${total}명 중 ${position}번째`}>
          <b>{position}</b> / {total}
        </span>
      )}
      <Button
        variant="secondary"
        size="sm"
        className={s.pagerBtn}
        aria-disabled={!next}
        title={next ? `다음 학생: ${next.student_name}` : undefined}
        aria-label={next ? `다음 학생 ${next.student_name}` : "다음 학생"}
        onClick={() => onGo("next")}
        onPointerEnter={warm(next)}
        onFocus={warm(next)}
      >
        <span className={s.pagerName}>{next ? next.student_name : "다음"}</span>
        <span className={s.pagerArrow} aria-hidden>
          <ChevronRightIcon />
        </span>
        <Kbd>J</Kbd>
      </Button>
      <span className={s.pagerEdge} role="status" data-on={edge ? "" : undefined} data-dir={edge?.dir}>
        {edge?.text}
      </span>
    </nav>
  );
}
