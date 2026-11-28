import { useParams, useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { useApi } from "@/services/ServicesContext";
import { Crumbs, LoadError, PageSkeleton, TopBar } from "@/shared/ui";
import { AssignmentEditor } from "./editor/AssignmentEditor";
import s from "./assign.module.css";

/** 과제 만들기. 사이드바의 과목 줄 +로 왔으면(`?course=`) 그 과목을 채운 채로 시작한다. */
export function NewAssignmentPage() {
  const [search] = useSearchParams();
  const course = search.get("course") ?? "";
  return (
    <div className={s.page}>
      <TopBar crumb={<Crumbs items={[{ label: "새 과제 만들기" }]} />} />
      {/* 다른 과목의 +를 누르면 그 과목으로 처음부터 다시 시작한다. */}
      <AssignmentEditor key={course} course={course} />
    </div>
  );
}

/** 이미 만든 과제의 루브릭과 출제 틀 고치기(새로 내는 학생부터 적용). */
export function EditAssignmentPage() {
  const { assignmentId = "" } = useParams();
  const api = useApi();
  const a = useQuery({ queryKey: ["assignment", assignmentId], queryFn: () => api.getAssignment(assignmentId) });
  if (a.isError)
    return (
      <div className={s.page}>
        <TopBar crumb={<Crumbs items={[{ label: "루브릭과 출제 틀 고치기" }]} />} />
        <LoadError error={a.error} onRetry={() => void a.refetch()} />
      </div>
    );
  if (a.isPending)
    return (
      <div className={s.page}>
        <TopBar />
        <PageSkeleton variant="form" label="과제를 불러오는 중이에요" />
      </div>
    );
  return (
    <div className={s.page}>
      <TopBar
        crumb={
          <Crumbs
            items={[
              { label: a.data.course || a.data.title, to: `/assignments/${a.data.id}` },
              { label: "루브릭과 출제 틀 고치기" },
            ]}
          />
        }
      />
      <AssignmentEditor initial={a.data} />
    </div>
  );
}
