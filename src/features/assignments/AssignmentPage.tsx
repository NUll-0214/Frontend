import { Navigate, useParams, useSearchParams } from "react-router";

/**
 * 옛 과제 화면 주소(`/assignments/:id`). 반 지도와 학생 목록이 한 화면(`/?a=id`, `features/desk/AssignmentHome`)으로 합쳐져
 * 이 주소는 그리로 넘기기만 한다. 이미 나가 있는 링크와 다른 화면의 이동(과제를 만든 직후, 검수 뒤)이 그대로 살아 있게 둔다.
 * - `?share=1`(막 만든 과제): QR·링크 탭으로.
 * - `?goal=n`(어려워한 기준에서 옴): 그 기준을 켠 채 "낸 과제" 탭으로.
 */
export function AssignmentPage() {
  const { assignmentId = "" } = useParams();
  const [params] = useSearchParams();
  const next = new URLSearchParams({ a: assignmentId });
  const goal = params.get("goal");
  if (params.get("share") === "1") next.set("v", "share");
  else if (goal !== null && /^\d+$/.test(goal)) {
    next.set("v", "papers");
    next.set("goal", goal);
  }
  return <Navigate replace to={`/?${next.toString()}`} />;
}
