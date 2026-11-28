/** 전임자 화면 (시작 설정 → 오늘의 질문 → 인수인계서). #4·#5·#6이 여기에 붙는다. */
import { useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useHandoverApi } from "@/services/ServicesContext";
import { loadHandoverToken } from "@/services/api/handoverToken";
import { handoverErrorMessage } from "@/domain/handoverErrors";

export function HandoverPage() {
  const { handoverId } = useParams<{ handoverId: string }>();
  const id = handoverId ?? "";
  const api = useHandoverApi();
  const qc = useQueryClient();

  const ownerToken = id ? (loadHandoverToken(id, "owner") ?? "") : "";

  const handover = useQuery({
    queryKey: ["handover", id],
    queryFn: () => api.getHandover(id, ownerToken),
    enabled: !!id && !!ownerToken,
    retry: 1,
  });

  const nextDay = useMutation({
    mutationFn: () => api.nextDay(id, ownerToken),
    onSuccess: (h) => {
      void qc.setQueryData(["handover", id], h);
      void qc.invalidateQueries({ queryKey: ["handover-today", id] });
    },
  });

  const h = handover.data;

  if (!ownerToken) {
    return (
      <div data-page="handover" data-id={id}>
        <p>이 인수인계에 접근할 수 없어요. 전임자 링크를 확인해 주세요.</p>
      </div>
    );
  }

  if (handover.isLoading) {
    return <div data-page="handover" data-id={id} data-loading="" />;
  }

  if (handover.isError) {
    const msg = handoverErrorMessage(
      (handover.error as { code?: string } | null)?.code ?? "",
      "인수인계를 불러오지 못했어요.",
    );
    return (
      <div data-page="handover" data-id={id}>
        <p>{msg}</p>
      </div>
    );
  }

  if (!h) return null;

  return (
    <div data-page="handover" data-id={id} data-phase={h.phase} data-demo={h.demo ? "" : undefined}>
      {/* 이슈 #4·#5·#6이 단계별 화면을 여기에 붙인다 */}

      {/* 시연용 다음 날로 넘기기 (이슈 #3) */}
      {h.demo && (
        <DemoControls
          phase={h.phase}
          dayIndex={h.day_index}
          loading={nextDay.isPending}
          error={nextDay.isError ? handoverErrorMessage((nextDay.error as { code?: string } | null)?.code ?? "", "다음 날로 넘기지 못했어요.") : null}
          onNextDay={() => nextDay.mutate()}
        />
      )}
    </div>
  );
}

function DemoControls({
  phase,
  dayIndex,
  loading,
  error,
  onNextDay,
}: {
  phase: string;
  dayIndex: number;
  loading: boolean;
  error: string | null;
  onNextDay: () => void;
}) {
  const canAdvance = phase === "interview" || phase === "review";
  return (
    <div data-demo-controls="" style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 8, background: "var(--gray-50)", borderRadius: 10, maxWidth: 320 }}>
      <span style={{ fontSize: 13, color: "var(--gray-600)" }}>시연 — {dayIndex}일차</span>
      {canAdvance && (
        <button
          type="button"
          disabled={loading}
          onClick={onNextDay}
          style={{ padding: "8px 16px", borderRadius: 8, background: "var(--blue)", color: "#fff", fontWeight: 700, fontSize: 14, border: "none", cursor: loading ? "default" : "pointer" }}
        >
          {loading ? "넘기는 중…" : "다음 날로 넘기기"}
        </button>
      )}
      {error && <p style={{ margin: 0, fontSize: 13, color: "var(--red, #e53e3e)" }}>{error}</p>}
    </div>
  );
}
