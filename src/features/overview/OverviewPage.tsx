import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SessionListItem, SessionListQuestion } from "@/domain/types";
import { useApi } from "@/services/ServicesContext";
import { Button, Crumbs, LoadError, PageSkeleton, TopBar } from "@/shared/ui";
import { verdictMeta } from "@/domain/verdict";
import { questionColumns } from "@/domain/questionCount";
import { formatDateTime } from "@/shared/lib/time";
import { cx } from "@/shared/lib/cx";
import { useMediaQuery } from "@/shared/lib/hooks";
import { PaperThumb } from "@/features/paper/PaperThumb";
import { PageStack, type ThumbMark } from "@/features/paper/PageThumb";
import type { MarkTone } from "@/features/paper/marks";
import s from "@/features/review/components/prof.module.css";

type Filter = "all" | "check" | "todo";

/** 교수 첫 화면: 반 전체를 학생 × 질문 표로 훑는다. 칸을 누르면 한 명씩 검토 화면으로. */
export function OverviewPage() {
  const api = useApi();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<Filter>("all");
  const phone = useMediaQuery("(max-width: 640px)");
  const q = useQuery({ queryKey: ["sessions"], queryFn: () => api.listSessions(), refetchInterval: 5000 });
  const seed = useMutation({ mutationFn: () => api.seedDemo(), onSuccess: () => qc.invalidateQueries({ queryKey: ["sessions"] }) });

  const rows = useMemo(() => {
    const all = [...(q.data ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at));
    if (filter === "check") return all.filter((r) => r.needs_check);
    if (filter === "todo") return all.filter((r) => r.status === "completed" && r.reviewed_count < r.questions.length);
    return all;
  }, [q.data, filter]);
  // 질문 수는 과제의 기준 수(1~4)라 응시마다 다르다. 보이는 응시 중 가장 많은 것에 칸을 맞춘다.
  const cols = questionColumns(rows);

  const data = q.data ?? [];
  const completed = data.filter((r) => r.status === "completed");
  const checkCount = data.filter((r) => r.needs_check).length;
  const reviewed = completed.filter((r) => r.reviewed_count >= r.questions.length).length;

  return (
    <div className={s.page}>
      <TopBar
        crumb={<Crumbs items={[{ label: "모든 응시" }]} />}
        right={
          <div className={s.actionsRow}>
            <Button variant="ghost" size="sm" onClick={() => seed.mutate()} disabled={seed.isPending}>
              {seed.isPending ? "불러오는 중…" : phone ? "예시 데이터" : "예시 데이터 채우기"}
            </Button>
            <Button size="sm" onClick={() => navigate("/new")}>
              새 응시 만들기
            </Button>
          </div>
        }
      />
      <div className={s.wrap}>
        {q.isPending ? (
          <PageSkeleton label="응시 목록을 불러오는 중이에요" />
        ) : q.isError ? (
          <LoadError error={q.error} onRetry={() => void q.refetch()} />
        ) : data.length === 0 ? (
          <div className={s.empty}>
            <h2>아직 응시한 학생이 없어요</h2>
            <p>제출물(깃허브 주소·PDF·예시 과제)로 새 응시를 만들고 학생에게 링크를 보내 주세요.</p>
            <div className={s.actionsRow} style={{ justifyContent: "center" }}>
              <Button onClick={() => navigate("/new")}>새 응시 만들기</Button>
              <Button variant="secondary" onClick={() => seed.mutate()}>
                예시 데이터 채우기
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className={s.headRow}>
              <div>
                <h1 className={s.h1}>응시 {data.length}명</h1>
                <p className={s.sub}>
                  제출 {completed.length}명 · 판단 끝 {reviewed}명 · 대면 확인 권장 {checkCount}명
                </p>
                <p className={s.legend2}>
                  <span className={s.v} data-tone="understood">
                    <i aria-hidden>●</i>AI 제안
                  </span>
                  <span className={cx(s.v, s.vMine)} data-tone="understood">
                    <i aria-hidden>●</i>교수 판단
                  </span>
                  옅은 표시는 AI 제안이고, 교수님이 판단하면 진하게 바뀌어요.
                </p>
              </div>
              <div className={s.seg} role="group" aria-label="보기">
                <FilterBtn on={filter === "all"} onClick={() => setFilter("all")}>
                  전체
                </FilterBtn>
                <FilterBtn on={filter === "check"} onClick={() => setFilter("check")}>
                  대면 확인 권장 {checkCount}
                </FilterBtn>
                <FilterBtn on={filter === "todo"} onClick={() => setFilter("todo")}>
                  판단 남음
                </FilterBtn>
              </div>
            </div>
            {phone ? (
              <ul className={s.cards}>
                {rows.map((r) => (
                  <li key={r.id}>
                    <StudentCard r={r} />
                  </li>
                ))}
              </ul>
            ) : (
            <table className={s.table}>
              <thead>
                <tr>
                  <th>학생</th>
                  <th>낸 과제와 짚은 곳</th>
                  {Array.from({ length: cols }, (_, i) => (
                    <th key={i}>질문 {i + 1}</th>
                  ))}
                  <th>교수 판단</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <Row key={r.id} r={r} cols={cols} onOpen={() => navigate(`/review/${r.id}`)} />
                ))}
              </tbody>
            </table>
            )}
            {rows.length === 0 && <p className={s.muted}>이 조건에 맞는 학생이 없어요.</p>}
          </>
        )}
      </div>
    </div>
  );
}

function FilterBtn({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  );
}

function Row({ r, cols, onOpen }: { r: SessionListItem; cols: number; onOpen: () => void }) {
  const qs = [...r.questions].sort((a, b) => a.order - b.order);
  const done = r.status === "completed";
  return (
    <tr className={cx(s.row, done && s.rowOpen, r.needs_check && s.rowCheck)} onClick={done ? onOpen : undefined}>
      <td>
        <div className={s.who}>
          {done ? (
            <Link to={`/review/${r.id}`} onClick={(e) => e.stopPropagation()}>
              {r.student_name}
            </Link>
          ) : (
            <b>{r.student_name}</b>
          )}
          <Status r={r} />
        </div>
      </td>
      <td>
        <span className={s.paperCell}>
          <StudentPaper r={r} />
          <span>{r.title}</span>
        </span>
      </td>
      {done ? (
        Array.from({ length: cols }, (_, i) => <td key={i}>{qs[i] ? <Cell q={qs[i]!} /> : null}</td>)
      ) : (
        <td colSpan={cols} className={s.muted}>
          응시 중 · {r.progress.done} / {r.progress.total}
        </td>
      )}
      <td className={s.count}>
        {done && (
          <>
            <b>{r.reviewed_count}</b> / {r.questions.length}
          </>
        )}
      </td>
    </tr>
  );
}

/** 이름 아래 한 줄: 확인이 필요하면 그것부터, 아니면 언제 냈는지. */
function Status({ r }: { r: SessionListItem }) {
  if (r.needs_check)
    return <small className={s.whoCheck}>{r.face_check_status === "scheduled" ? "대면 확인 예정" : r.face_check_status === "done" ? "대면 확인 끝" : "대면 확인 권장"}</small>;
  if (r.status !== "completed" || !r.completed_at) return <small>응시 중</small>;
  return <small>{formatDateTime(r.completed_at)} 제출</small>;
}

function StudentCard({ r }: { r: SessionListItem }) {
  const done = r.status === "completed";
  const qs = [...r.questions].sort((a, b) => a.order - b.order);
  const body = (
    <>
      <div className={s.cardTop}>
        <div className={s.who}>
          <b>{r.student_name}</b>
          <Status r={r} />
        </div>
        {done ? (
          <span className={s.count}>
            <b>{r.reviewed_count}</b> / {r.questions.length}
          </span>
        ) : (
          <span className={s.muted}>
            {r.progress.done} / {r.progress.total}
          </span>
        )}
      </div>
      <p className={s.paperCell}>
        <StudentPaper r={r} />
        <span>{r.title}</span>
      </p>
      {done && (
        <div className={s.cardQs}>
          {qs.map((q) => (
            <Cell key={q.id} q={q} />
          ))}
        </div>
      )}
    </>
  );
  return done ? (
    <Link to={`/review/${r.id}`} className={cx(s.card, r.needs_check && s.cardCheck)}>
      {body}
    </Link>
  ) : (
    <div className={s.card}>{body}</div>
  );
}

/** 학생이 낸 과제의 작은 그림. 질문이 짚은 자리에 지금 붙은 판단(교수 판단 우선)의 색이 붙는다. */
function StudentPaper({ r }: { r: SessionListItem }) {
  if (r.paper.material === "pages" && r.paper.sheets.length) {
    const marks: ThumbMark[] = r.paper.marks.flatMap((m) => {
      const q = r.questions.find((x) => x.id === m.question_id);
      return m.box ? [{ key: m.question_id, page: m.page + 1, box: m.box, tone: q?.professor_verdict ?? q?.ai_verdict ?? "plain" }] : [];
    });
    return <PageStack sheets={r.paper.sheets} marks={marks} />;
  }
  if (!r.paper || r.paper.pages.length === 0) return null;
  const toneOf = (id: string): MarkTone => {
    const q = r.questions.find((x) => x.id === id);
    return q?.professor_verdict ?? q?.ai_verdict ?? "plain";
  };
  return <PaperThumb outline={r.paper} toneOf={toneOf} label={`${r.student_name}님이 낸 과제에서 질문이 짚은 자리`} />;
}

/** 교수 판단이 있으면 진하게, 없으면 AI 제안을 옅게 보여준다. */
function Cell({ q }: { q: SessionListQuestion }) {
  const verdict = q.professor_verdict ?? q.ai_verdict;
  if (!verdict) return <span className={s.muted}>—</span>;
  const m = verdictMeta(verdict);
  const mine = q.professor_verdict !== null && q.professor_verdict !== undefined;
  return (
    <span className={cx(s.v, mine && s.vMine)} data-tone={verdict} title={`${q.anchor_label} ${q.topic}`}>
      <i aria-hidden>{m.mark}</i>
      {m.label}
      <span className="visually-hidden">{mine ? " (교수 판단)" : " (AI 제안)"}</span>
    </span>
  );
}
