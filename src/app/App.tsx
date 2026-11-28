import { useState } from "react";
import { createBrowserRouter, RouterProvider } from "react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { createBrowserServices, ServicesProvider, type Services } from "@/services/ServicesContext";
import { OverviewPage } from "@/features/overview/OverviewPage";
import { StartPage } from "@/features/start/StartPage";
import { ReviewPage } from "@/features/review/ReviewPage";
import { ExamPage } from "@/features/exam/ExamPage";
import { SideCameraPage } from "@/features/side-camera/SideCameraPage";
import { TeachLabPage } from "@/features/teach/TeachLabPage";
import { DeskPage } from "@/features/desk/DeskPage";
import { ProfShell } from "@/features/shell/ProfShell";
import { AssignmentPage } from "@/features/assignments/AssignmentPage";
import { EditAssignmentPage, NewAssignmentPage } from "@/features/assignments/NewAssignmentPage";
import { PreviewPage } from "@/features/assignments/PreviewPage";
import { ReviewQueuePage } from "@/features/assignments/ReviewQueuePage";
import { JoinPage } from "@/features/assignments/JoinPage";
import { ResultPage } from "@/features/results/ResultPage";
import { CriteriaPage } from "@/features/criteria/CriteriaPage";
import { CoursePage } from "@/features/course/CoursePage";
import { HandoverPage } from "@/features/handover/HandoverPage";
import { HandoverDemoPage } from "@/features/handover/HandoverDemoPage";
import { SuccessorPage } from "@/features/handover/SuccessorPage";
import { NotFound, RouteError } from "./NotFound";
import { createQueryClient, ProfessorAuthPrompt } from "./ProfessorAuth";

/**
 * 경로 (교수 화면은 모두 같은 틀 `ProfShell`(사이드바 + 헤더) 안에 그린다. 학생 화면과 실험 화면은 틀 밖.)
 *   /                 교수 · 첫 화면(전체 · 과제 하나)
 *   /assignments/new  교수 · 과제 만들기
 *   /assignments/:id  교수 · 반 전체 이해도 지도 + 학생들이 낸 과제
 *   /assignments/:id/edit     교수 · 루브릭과 출제 틀 고치기
 *   /assignments/:id/preview  교수 · 예시 과제로 나갈 질문 미리 보기
 *   /assignments/:id/review   교수 · 질문 검수 후 응시 열기
 *   /a/:id            학생 · 과제 QR로 들어와 자기 과제 올리기
 *   /sessions         교수 · 모든 응시(학생 × 질문 표)
 *   /new              교수 · 학생 한 명으로 빠르게 해 보기
 *   /review/:id       교수 · 한 명씩 검토
 *   /s/:id            학생 · PC 응시
 *   /s/:id/result     학생 · 교수가 공개한 결과(응시했던 링크 뒤에 /result)
 *   /pair/:token      학생 · 측면 휴대폰 카메라
 *   /lab/teach        실험 · 가르치기 시제품(시안 E)
 *   /handover/demo             시연 시작 화면 (§8-6)
 *   /handover/:id              전임자 · 시작 설정 → 오늘의 질문 → 인수인계서 (§8-3~§8-5)
 *   /handover/:id/successor    후임자 · 인수인계서 읽기·물어보기 (?token=…) (§8-7)
 */
const router = createBrowserRouter([
  {
    errorElement: <RouteError />,
    children: [
      {
        element: <ProfShell />,
        children: [
          { path: "/", element: <DeskPage /> },
          { path: "/assignments/new", element: <NewAssignmentPage /> },
          { path: "/assignments/:assignmentId", element: <AssignmentPage /> },
          { path: "/assignments/:assignmentId/edit", element: <EditAssignmentPage /> },
          { path: "/assignments/:assignmentId/preview", element: <PreviewPage /> },
          { path: "/assignments/:assignmentId/review", element: <ReviewQueuePage /> },
          { path: "/assignments/:assignmentId/criteria/:index", element: <CriteriaPage /> },
          { path: "/sessions", element: <OverviewPage /> },
          { path: "/new", element: <StartPage /> },
          { path: "/review/:sessionId", element: <ReviewPage /> },
          { path: "/courses/:name", element: <CoursePage /> },
        ],
      },
      { path: "/a/:assignmentId", element: <JoinPage /> },
      { path: "/s/:sessionId", element: <ExamPage /> },
      { path: "/s/:sessionId/result", element: <ResultPage /> },
      { path: "/pair/:token", element: <SideCameraPage /> },
      { path: "/lab/teach", element: <TeachLabPage /> },
      { path: "/handover/demo", element: <HandoverDemoPage /> },
      { path: "/handover/:handoverId", element: <HandoverPage /> },
      { path: "/handover/:handoverId/successor", element: <SuccessorPage /> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);

export function App({ services }: { services?: Services }) {
  const [svc] = useState(() => services ?? createBrowserServices());
  // 교수 토큰이 없거나 틀려 교수용 API가 막히면(401) 토큰 안내를 띄운다(이슈 #6).
  const [needsProfessorAuth, setNeedsProfessorAuth] = useState(false);
  // 없는 주소(404)는 다시 물어도 없다: 바로 "링크가 잘못됐을 수 있어요"를 보여 준다
  const [qc] = useState(() => createQueryClient(() => setNeedsProfessorAuth(true)));
  return (
    <ServicesProvider services={svc}>
      <QueryClientProvider client={qc}>
        <RouterProvider router={router} />
        <ProfessorAuthPrompt
          open={needsProfessorAuth}
          onSaved={() => {
            setNeedsProfessorAuth(false);
            void qc.invalidateQueries();
          }}
        />
      </QueryClientProvider>
    </ServicesProvider>
  );
}
