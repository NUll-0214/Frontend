import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { Session, SessionStatus } from "@/domain/types";
import { ApiError } from "@/services/api/ExplainApi";
import { useApi } from "@/services/ServicesContext";
import { Button, ErrorState, TopBar } from "@/shared/ui";
import s from "./exam.module.css";

/**
 * 응시 조회를 다시 부르는 주기(ms). 질문을 만드는 동안은 2초, 교수님 검수를 기다리는 동안은 5초,
 * 응시가 시작된 뒤(in_progress·completed)와 실패한 뒤에는 다시 부르지 않는다(이슈 #5 "구현 방법" 4).
 */
export function sessionRefetchMs(status: SessionStatus | undefined): number | false {
  if (status === "generating") return 2000;
  if (status === "awaiting_review") return 5000;
  return false;
}

/** 이만큼 기다려도 끝나지 않으면 한 줄을 덧붙인다(실측 47~65초, 보통 1분). */
export const GENERATING_LATE_MS = 90_000;

/**
 * 비동기 접수 뒤 질문을 만드는 동안 학생이 보는 화면. 끝나면 ExamPage가 다음 화면으로 넘긴다.
 * 서버가 진행 정도를 주지 않으므로 진행률은 지어내지 않고 시간 안내만 한다.
 */
export function Generating({ name, title }: { name: string; title: string }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setLate(true), GENERATING_LATE_MS);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div className={s.shell}>
      <TopBar brandLink={false} crumb={<span>{title}</span>} />
      <div className={s.center}>
        <div className={s.waitMark} aria-hidden>
          <i />
        </div>
        <div className={s.genText}>
          <h1 className={s.h1}>질문을 준비하고 있어요</h1>
          <p className={s.lead}>낸 과제를 읽고 질문을 만들고 있어요. 보통 1분쯤 걸려요. 이 화면을 닫지 말고 기다려 주세요.</p>
          <p className={s.genMeta}>
            {name} · {title}
          </p>
        </div>
        {/* 90초 뒤 덧붙이는 줄. 자리를 미리 잡아 두어 글이 생겨도 배치가 움직이지 않는다. */}
        <p className={s.genLate} aria-live="polite">
          {late ? "조금 더 걸리고 있어요. 그대로 기다려 주세요." : ""}
        </p>
      </div>
    </div>
  );
}

/**
 * 질문을 만들지 못했을 때. 서버가 준 이유(`generation_error.message`)를 그대로 보여 주고,
 * 5xx(서버 쪽 문제)면 파일을 다시 올리지 않고 다시 시도, 4xx(파일 문제)면 제출 폼으로 돌려보낸다.
 */
export function GenerationFailed({ session, onRetried }: { session: Session; onRetried: (next: Session) => void }) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const err = session.generation_error;
  // 이유가 비어 오면 서버 쪽 문제로 보고 다시 시도하게 한다(파일을 다시 올리게 하지 않는다).
  const serverSide = !err || err.status >= 500;
  const message = err?.message || "질문을 만들다가 멈췄어요. 다시 시도해 주세요.";

  const retry = async () => {
    setBusy(true);
    setRetryError(null);
    try {
      onRetried(await api.retryGeneration(session.id));
    } catch (e) {
      // 없는 응시(404)면 다시 시도해도 소용없다: 조회를 다시 해 ExamPage가 lost 화면으로 넘기게 한다.
      if (e instanceof ApiError && e.isNotFound) return onRetried(session);
      setRetryError("다시 시도하지 못했어요. 인터넷 연결을 확인한 뒤 한 번 더 눌러 주세요.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={s.shell}>
      <TopBar brandLink={false} crumb={<span>{session.submission.title}</span>} />
      <ErrorState
        title="질문을 만들지 못했어요"
        message={message}
        action={
          serverSide ? (
            <div className={s.genAction}>
              <Button onClick={() => void retry()} disabled={busy}>
                다시 시도하기
              </Button>
              <p className={s.genRetryError} aria-live="polite">
                {retryError ?? ""}
              </p>
            </div>
          ) : (
            <Link to={session.assignment_id ? `/a/${session.assignment_id}` : "/new"} className={s.lostLink}>
              다른 파일로 다시 내기
            </Link>
          )
        }
      />
    </div>
  );
}
