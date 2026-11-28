import { useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { VERDICTS } from "@/domain/verdict";
import { useApi } from "@/services/ServicesContext";
import { Button, Loading } from "@/shared/ui";
import { ShellHead } from "@/shared/ui/AppShell";
import { VerdictMark } from "@/shared/ui/VerdictMark";
import { CourseNotes, courseKey } from "./CourseNotes";
import { TrendChart } from "./TrendChart";
import { WatchList } from "./WatchList";
import s from "./course.module.css";

const assignmentHref = (id: string) => `/?a=${encodeURIComponent(id)}`;

/**
 * 수업 화면(`/courses/:name`): 과제를 할수록 쌓이는 한 수업의 기록. 사이드바의 수업 이름을 누르면 온다.
 * 주차별 이해 추이(과제마다 막대 하나) · 눈여겨볼 학생(점수 흐름) · 수업 노트(강조한 내용 · 자주 막힌 곳).
 * 데이터는 `GET /api/courses/overview?course=`(백엔드 #26). 예전 서버(404)에서는 한 줄 + 다시 시도.
 */
export function CoursePage() {
  const { name = "" } = useParams();
  const api = useApi();
  const overview = useQuery({ queryKey: courseKey(name), queryFn: () => api.getCourseOverview(name), enabled: name !== "" });
  const profile = useQuery({ queryKey: ["profile"], queryFn: () => api.getProfile(), retry: 1 });

  const data = overview.data;
  const subtitle = [profile.data?.semester, data ? `수강 ${data.students.length}명` : null].filter(Boolean).join(" · ");

  let body;
  if (overview.isError) {
    body = (
      <div className={s.failed} role="alert">
        <p>수업 기록을 불러오지 못했어요.</p>
        <Button variant="secondary" size="sm" onClick={() => void overview.refetch()}>
          다시 시도
        </Button>
      </div>
    );
  } else if (!data) {
    body = <Loading label="수업 기록을 불러오는 중이에요" />;
  } else {
    body = (
      <>
        <p className={s.lead}>과제를 할수록 쌓이는 이 수업의 기록이에요.</p>
        <div className={s.grid}>
          <section className={s.card} aria-labelledby="course-trend">
            <div className={s.cardHead}>
              <h2 id="course-trend">주차별 이해 추이</h2>
              <span className={s.legend}>
                {VERDICTS.map((v) => (
                  <span key={v.value} data-tone={v.value}>
                    <VerdictMark verdict={v.value} size={11} />
                    {v.label}
                  </span>
                ))}
              </span>
            </div>
            {data.assignments.length === 0 ? (
              <p className={s.empty}>이 수업에 아직 과제가 없어요.</p>
            ) : (
              <>
                <TrendChart assignments={data.assignments} hrefOf={assignmentHref} />
                {data.assignments.length === 1 && <p className={s.empty}>과제가 둘 이상 쌓이면 추이가 보여요.</p>}
                <p className={s.caption}>응시가 끝난 답의 비율이에요. 교수님 판단이 없는 답은 AI 제안으로 세요.</p>
              </>
            )}
          </section>
          <section className={s.card} aria-labelledby="course-watch">
            <div className={s.cardHead}>
              <h2 id="course-watch">눈여겨볼 학생</h2>
            </div>
            <p className={s.sub}>과제마다의 점수 흐름과 대면 확인 권장으로 골랐어요.</p>
            <WatchList watch={data.watch} />
          </section>
        </div>
        <CourseNotes course={name} notes={data.notes} />
      </>
    );
  }

  return (
    <>
      <ShellHead title={name} subtitle={subtitle || undefined} />
      <main className={s.page}>{body}</main>
    </>
  );
}
