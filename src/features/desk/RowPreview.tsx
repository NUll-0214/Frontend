import type { CSSProperties } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import type { SessionListItem } from "@/domain/types";
import { questionFor, type DeskColumn } from "@/domain/desk";
import { previewOf } from "@/domain/studentList";
import { useApi } from "@/services/ServicesContext";
import { reportQuery } from "@/features/review/usePrefetchStudent";
import { useAudioPlayer } from "@/features/criteria/useAudioPlayer";
import { Button, Skeleton } from "@/shared/ui";
import { ArrowRightIcon } from "@/shared/ui/icons";
import { cx } from "@/shared/lib/cx";
import l from "./studentList.module.css";

/**
 * 학생 표의 줄을 펼친 미리 보기(프론트 이슈 #36): 기준마다 카드 하나(기준 이름 · AI 한 줄 요약 · 학생 인용 · 본 답 재생)와
 * 오른쪽에 "이 학생 판단하기". 리포트는 펼칠 때 부르고 판단 화면과 같은 캐시를 쓴다. 불러오는 동안 카드 자리를 미리 잡아 높이가 튀지 않는다.
 * 녹음은 한 번에 하나만 재생되고, 접으면 멈춘다.
 */
export function RowPreview({ id, row, columns, href }: { id: string; row: SessionListItem; columns: readonly DeskColumn[]; href: string }) {
  const api = useApi();
  const report = useQuery(reportQuery(api, row.id));
  const player = useAudioPlayer();
  const items = report.data?.items ?? [];

  return (
    <div id={id} className={l.preview} style={{ "--q": columns.length } as CSSProperties} aria-busy={report.isPending || undefined}>
      {report.isError ? (
        <div className={l.previewError} role="alert">
          <p>미리 보기를 불러오지 못했어요.</p>
          <Button size="sm" variant="outline" onClick={() => void report.refetch()}>
            다시 시도
          </Button>
        </div>
      ) : (
        columns.map((c) => {
          const q = questionFor(row, c);
          const item = q ? items.find((it) => it.question_id === q.id) : undefined;
          const card = item ? previewOf(item) : null;
          const head = c.byCriterion ? `기준 ${c.index + 1} · ${c.title}` : c.title;
          return (
            <div key={c.index} className={l.card}>
              <span className={l.cardHead} title={head}>
                {head}
              </span>
              {report.isPending ? (
                <span className={l.cardWait} aria-hidden>
                  <Skeleton h={12} w="80%" r={6} />
                  <Skeleton h={14} w="100%" r={6} />
                  <Skeleton h={14} w="60%" r={6} />
                </span>
              ) : card ? (
                <>
                  {card.summary && (
                    <span className={l.cardSummary} title={card.summary}>
                      <b>AI 요약</b> {card.summary}
                    </span>
                  )}
                  <span className={l.cardQuote}>{card.quote ? `“${card.quote}”` : "받아쓴 답이 없어요"}</span>
                  {card.audioUrl && (
                    <button
                      type="button"
                      className={cx(l.play, player.current === card.audioUrl && l.playOn)}
                      aria-label={player.current === card.audioUrl ? `${head} 녹음 멈추기` : `${head} 녹음 듣기`}
                      aria-pressed={player.current === card.audioUrl}
                      onClick={() => player.toggle(card.audioUrl!)}
                    />
                  )}
                </>
              ) : (
                <span className={l.cardQuote}>아직 답이 없어요</span>
              )}
            </div>
          );
        })
      )}
      <div className={l.previewAction}>
        <Link to={href} className={l.stripGo}>
          이 학생 판단하기
          <ArrowRightIcon />
        </Link>
        <span className={l.previewHint}>Space로 펼치기·접기</span>
      </div>
    </div>
  );
}
