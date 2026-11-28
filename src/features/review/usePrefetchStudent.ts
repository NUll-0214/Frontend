import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Report, SubmissionBody } from "@/domain/types";
import type { ExplainApi } from "@/services/api/ExplainApi";
import { useApi } from "@/services/ServicesContext";
import { pageImageUrl } from "@/shared/ui/RegionCrop";

/** 리포트를 이만큼은 새것으로 본다: 학생 사이를 왔다 갔다 해도 다시 받지 않는다. 판단을 저장하면 무효화돼 다시 받는다. */
export const REPORT_STALE_MS = 30_000;

export const reportQuery = (api: ExplainApi, sessionId: string) => ({
  queryKey: ["report", sessionId],
  queryFn: () => api.getReport(sessionId),
  staleTime: REPORT_STALE_MS,
});

/** `useSubmissionBody`와 같은 키·같은 규칙(응시 중에 바뀌지 않으니 한 번만 받는다). */
const submissionQuery = (api: ExplainApi, sessionId: string) => ({
  queryKey: ["submission", sessionId],
  queryFn: () => api.getSubmission(sessionId),
  staleTime: Infinity,
  retry: 1,
});

/**
 * 종이(`features/paper/Paper.tsx`의 `PageSheets`)가 쪽 그림에 쓰는 주소와 같은 주소. 주소가 한 글자라도 다르면
 * 미리 받은 그림을 못 쓰므로, Paper의 규칙(주소에 `?`가 없으면 `?w=1600`)을 그대로 따른다. 테스트가 둘을 맞대 본다.
 */
export function paperImageSrc(api: ExplainApi, imageUrl: string) {
  return api.assetUrl(imageUrl.includes("?") ? imageUrl : `${imageUrl}?w=1600`);
}

// 받는 중인 그림이 버려지지 않게 잡아 둔다(같은 주소는 한 번만). 오래된 것부터 놓아준다.
const warm = new Map<string, HTMLImageElement>();
function preloadImage(src: string) {
  if (warm.has(src)) return;
  const img = new Image();
  img.decoding = "async";
  img.src = src;
  img.decode?.().catch(() => undefined);
  warm.set(src, img);
  if (warm.size > 40) warm.delete(warm.keys().next().value!);
}

/** 넘어간 학생에서 처음 열리는 질문(판단 안 한 첫 질문). `ReviewBody`의 첫 질문 규칙과 같다. */
function firstOpen(report: Report) {
  const items = [...report.items].sort((a, b) => a.order - b.order);
  return items.find((i) => !i.professor_verdict) ?? items[0];
}

/**
 * 다음·이전 학생을 미리 받아 둔다: 리포트·제출물(지금 쓰는 쿼리 키 그대로)과 종이 그림.
 * 이미 받아 둔 것은 다시 받지 않는다. `wide`가 아니면 종이 대신 첫 질문이 짚은 곳의 조각 그림을 받는다.
 */
export function usePrefetchStudent(wide: boolean) {
  const api = useApi();
  const qc = useQueryClient();
  return useCallback(
    (sessionId: string) => {
      if (!sessionId) return;
      if (wide) {
        void qc.prefetchQuery(submissionQuery(api, sessionId)).then(() => {
          const body = qc.getQueryData<SubmissionBody>(["submission", sessionId]);
          if (body?.material === "pages") body.sheets.forEach((sheet) => preloadImage(paperImageSrc(api, sheet.image_url)));
        });
        void qc.prefetchQuery(reportQuery(api, sessionId));
        return;
      }
      void qc.prefetchQuery(submissionQuery(api, sessionId));
      void qc.prefetchQuery(reportQuery(api, sessionId)).then(() => {
        const report = qc.getQueryData<Report>(["report", sessionId]);
        const anchor = report && firstOpen(report)?.anchor;
        if (anchor?.kind === "region") preloadImage(api.assetUrl(pageImageUrl(sessionId, anchor.page, 1400)));
      });
    },
    [api, qc, wide],
  );
}
