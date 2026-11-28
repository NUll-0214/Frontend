import { useId, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReviewItem, ReviewQueue } from "@/domain/types";
import { useApi } from "@/services/ServicesContext";
import { AnchorView, Button, ButtonLink, Crumbs, EvidenceLine, FlagNotes, LoadError, PageSkeleton, TopBar } from "@/shared/ui";
import { cx } from "@/shared/lib/cx";
import { QuestionTools } from "./QuestionTools";
import s from "./review.module.css";

/**
 * 응시 열기 체크 상태. 교수가 본 학생(seen)은 체크된 채로, 그 뒤 갱신으로 새로 들어온 학생은
 * 체크하지 않은 채로 시작한다. 교수가 직접 바꾼 체크(marks)가 있으면 그것이 먼저다.
 * 교수가 보지 않은 학생의 응시가 저절로 열리지 않게 하려는 것이다(출제는 교수가 한다).
 */
export interface ReviewPicks {
  seen: ReadonlySet<string>;
  marks: ReadonlyMap<string, boolean>;
}

/** 교수가 처음 받은 화면의 학생을 모두 본 학생으로 친다. */
export function startPicks(ids: readonly string[]): ReviewPicks {
  return { seen: new Set(ids), marks: new Map() };
}

export function isPicked(p: ReviewPicks, id: string): boolean {
  return p.marks.get(id) ?? p.seen.has(id);
}

export function setPick(p: ReviewPicks, id: string, on: boolean): ReviewPicks {
  return { seen: p.seen, marks: new Map(p.marks).set(id, on) };
}

/** 승인으로 보낼 학생. 화면 순서를 지킨다. */
export function pickedIds(p: ReviewPicks, ids: readonly string[]): string[] {
  return ids.filter((id) => isPicked(p, id));
}

/** 승인 뒤: 그때 화면에 있던 학생은 본 학생이 되고, 체크 안 된 채 남은 학생은 계속 체크 안 된 채로 둔다. */
export function afterApprove(p: ReviewPicks, shownIds: readonly string[]): ReviewPicks {
  const marks = new Map<string, boolean>();
  for (const id of shownIds) if (!isPicked(p, id)) marks.set(id, false);
  return { seen: new Set(shownIds), marks };
}

function queueStudentIds(q: ReviewQueue | undefined): string[] {
  return [...new Set((q?.groups ?? []).flatMap((g) => g.items.map((it) => it.session_id)))];
}

/**
 * 검수: 학생이 낸 뒤 준비된 질문을 기준별로 묶어 본다. 틀에서 벗어난 것만 먼저 보이고,
 * 나머지는 한 번에 승인한다. 승인한 학생부터 응시가 열린다.
 */
export function ReviewQueuePage() {
  const { assignmentId = "" } = useParams();
  const api = useApi();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const a = useQuery({ queryKey: ["assignment", assignmentId], queryFn: () => api.getAssignment(assignmentId) });
  const queue = useQuery({ queryKey: ["review", assignmentId], queryFn: () => api.getReviewQueue(assignmentId), refetchInterval: 8000 });
  // 처음 화면을 받기 전에는 null. 받은 순간의 학생을 본 학생으로 정한다(아래).
  const [picks, setPicks] = useState<ReviewPicks | null>(null);
  const freshHeadId = useId();
  const approve = useMutation({
    mutationFn: (ids: string[]) => api.approveReview(assignmentId, ids),
    onSuccess: () => {
      const shown = queueStudentIds(qc.getQueryData<ReviewQueue>(["review", assignmentId]));
      setPicks((p) => (p ? afterApprove(p, shown) : startPicks(shown)));
      void qc.invalidateQueries({ queryKey: ["review", assignmentId] });
      void qc.invalidateQueries({ queryKey: ["assignment", assignmentId] });
      void qc.invalidateQueries({ queryKey: ["map", assignmentId] });
    },
  });

  const students = useMemo(() => {
    const byId = new Map<string, { id: string; name: string; flags: number }>();
    for (const g of queue.data?.groups ?? [])
      for (const it of g.items) {
        const cur = byId.get(it.session_id) ?? { id: it.session_id, name: it.student_name, flags: 0 };
        cur.flags += it.flags.length;
        byId.set(it.session_id, cur);
      }
    return [...byId.values()].sort((x, y) => y.flags - x.flags || x.name.localeCompare(y.name));
  }, [queue.data]);
  if (picks === null && queue.data) setPicks(startPicks(students.map((x) => x.id)));

  if (a.isError || queue.isError)
    return (
      <div className={s.page}>
        <TopBar crumb={<Crumbs items={[{ label: "질문 검수" }]} />} />
        <LoadError error={a.error ?? queue.error} onRetry={() => (void a.refetch(), void queue.refetch())} />
      </div>
    );
  if (a.isPending || queue.isPending)
    return (
      <div className={s.page}>
        <TopBar />
        <PageSkeleton label="검수할 질문을 불러오는 중이에요" />
      </div>
    );
  const flagged = queue.data.groups.flatMap((g) => g.items).filter((i) => i.flags.length > 0).length;
  const cur = picks ?? startPicks(students.map((x) => x.id));
  const chosen = pickedIds(cur, students.map((x) => x.id));
  const fresh = students.filter((x) => !cur.seen.has(x.id));
  const studentRow = (st: (typeof students)[number]) => (
    <li key={st.id}>
      <label>
        <input type="checkbox" checked={isPicked(cur, st.id)} onChange={(e) => setPicks(setPick(cur, st.id, e.target.checked))} />
        <span>{st.name}</span>
        {st.flags > 0 && <em>확인 {st.flags}</em>}
      </label>
    </li>
  );

  return (
    <div className={cx(s.page, s.pageFixed)}>
      <TopBar
        crumb={
          <Crumbs
            items={[
              { label: a.data.course || a.data.title, to: `/assignments/${assignmentId}` },
              { label: "질문 검수" },
            ]}
          />
        }
        right={
          <div className={s.actions}>
            <Button variant="secondary" size="sm" onClick={() => navigate(`/assignments/${assignmentId}/edit`)}>
              <span><span className="hide-phone">루브릭과 출제 </span>틀 고치기</span>
            </Button>
          </div>
        }
      />
      {students.length === 0 ? (
        <main className={cx(s.pick, s.pickCenter)}>
          {approve.data ? (
            <>
              <p className={s.doneMark} aria-hidden>
                ✓
              </p>
              <h1 role="status">{approve.data.opened}명의 응시를 열었어요</h1>
              <p>학생 화면에서 바로 첫 질문이 시작돼요. 다른 학생이 과제를 내면 질문이 준비돼 다시 여기에 모여요.</p>
            </>
          ) : (
            <>
              <h1>검수할 질문이 없어요</h1>
              <p>과제를 만들 때 검수 후 응시를 고르면, 학생에게 나갈 질문을 여기서 먼저 볼 수 있어요.</p>
            </>
          )}
          <ButtonLink to={`/assignments/${assignmentId}`}>과제로 돌아가기</ButtonLink>
        </main>
      ) : (
        <div className={s.queue}>
          <main className={s.queueMain}>
            <header className={s.sideHead}>
              <h1>질문 검수</h1>
              <p>
                {students.length}명의 질문이 준비됐어요.{" "}
                {flagged > 0 ? <b className={s.warnText}>틀에서 벗어난 질문 {flagged}개를 먼저 확인해 주세요.</b> : "모두 교수님이 정한 틀대로 만들어졌어요."}
              </p>
            </header>
            {queue.data.groups.map((g) => (
              <section key={g.criterion} className={s.group}>
                <header className={s.groupHead}>
                  <span className={s.groupNo}>{g.criterion + 1}</span>
                  <div>
                    <h2>{g.title}</h2>
                    <p>틀: {g.ask}</p>
                  </div>
                </header>
                <ul className={s.items}>
                  {[...g.items]
                    .sort((x, y) => y.flags.length - x.flags.length)
                    .map((it) => (
                      <Item key={it.question_id} item={it} onChanged={() => void queue.refetch()} />
                    ))}
                </ul>
              </section>
            ))}
          </main>
          <aside className={s.queueSide}>
            <h2>응시 열기</h2>
            <p>체크한 학생의 응시가 열려요. 확인이 더 필요한 학생은 체크를 풀어 두세요.</p>
            {fresh.length < students.length && <ul className={s.students}>{students.filter((x) => cur.seen.has(x.id)).map(studentRow)}</ul>}
            {fresh.length > 0 && (
              <>
                <p id={freshHeadId}>
                  <b>새로 들어온 {fresh.length}명</b>
                </p>
                <ul className={s.students} aria-labelledby={freshHeadId}>
                  {fresh.map(studentRow)}
                </ul>
              </>
            )}
            <Button block size="lg" disabled={chosen.length === 0 || approve.isPending} onClick={() => approve.mutate(chosen)}>
              {approve.isPending ? "여는 중…" : chosen.length === students.length ? `모두 승인하고 ${chosen.length}명 열기` : `선택한 ${chosen.length}명 열기`}
            </Button>
            <p className={s.ok} role="status">
              {approve.data ? `${approve.data.opened}명의 응시를 열었어요. 학생 화면에서 바로 시작돼요.` : ""}
            </p>
            {approve.isError && (
              <p className={s.err} role="alert">
                응시를 열지 못했어요. 다시 눌러 주세요.
              </p>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

function Item({ item, onChanged }: { item: ReviewItem; onChanged: () => void }) {
  return (
    <li className={cx(s.item, item.flags.length > 0 && s.itemFlag)}>
      <div className={s.itemSource}>
        <AnchorView anchor={item.anchor} sessionId={item.session_id} className={s.itemCrop} />
      </div>
      <div className={s.itemBody}>
        <p className={s.qMeta}>
          <b>{item.student_name}</b>
          <span>짚은 곳 · {item.anchor.label}</span>
          {item.lens && <em>{item.lens}</em>}
        </p>
        <p className={s.qPrompt}>{item.prompt}</p>
        <EvidenceLine quotes={item.evidence} />
        <FlagNotes flags={item.flags} />
        <QuestionTools sessionId={item.session_id} questionId={item.question_id} prompt={item.prompt} onChanged={onChanged} />
      </div>
    </li>
  );
}
