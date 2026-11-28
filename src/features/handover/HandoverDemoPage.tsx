/**
 * 넘겨줘 시연 시작 화면 (이슈 #3).
 * /handover/demo 경로에서 열리며:
 * - 처음: "시연 시작" 버튼 → POST /api/demo/handover-seed → 전임자 화면으로 이동
 * - 이미 시드가 있으면 기존 인수인계 화면으로 이동
 */
import { useState } from "react";
import { useNavigate } from "react-router";
import { useHandoverApi } from "@/services/ServicesContext";
import { loadHandoverToken } from "@/services/api/handoverToken";

export function HandoverDemoPage() {
  const api = useHandoverApi();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async (reset = false) => {
    setLoading(true);
    setError(null);
    try {
      const h = await api.seedHandover(reset);
      void navigate(`/handover/${h.id}`);
    } catch (e) {
      const code = (e as { code?: string } | null)?.code ?? "";
      setError(code ? `오류: ${code}` : "시연을 시작하지 못했어요. 서버가 켜져 있는지 확인해 주세요.");
    } finally {
      setLoading(false);
    }
  };

  // localStorage에 이미 저장된 시연 인수인계가 있으면 직접 이동할 수 있게 ID를 보여준다.
  const knownIds = findKnownHandoverIds();

  return (
    <div data-page="handover-demo" style={{ padding: "32px 24px", display: "flex", flexDirection: "column", gap: 16, maxWidth: 400 }}>
      <h1 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>넘겨줘 시연</h1>
      <p style={{ margin: 0, fontSize: 14, color: "var(--gray-600)", lineHeight: 1.6 }}>
        가상의 "○○구청 건축과 · 위반건축물 민원" 인수인계로 시연을 시작합니다.
        실존 기관·인물이 아닙니다.
      </p>
      <div style={{ display: "flex", gap: 8 }}>
        <button
          type="button"
          disabled={loading}
          onClick={() => start(false)}
          style={{ flex: 1, padding: "10px 16px", borderRadius: 10, background: "var(--blue)", color: "#fff", fontWeight: 700, fontSize: 15, border: "none", cursor: loading ? "default" : "pointer" }}
        >
          {loading ? "문서를 읽고 있어요…" : "시연 시작"}
        </button>
        <button
          type="button"
          disabled={loading}
          onClick={() => start(true)}
          style={{ padding: "10px 14px", borderRadius: 10, background: "var(--gray-100)", color: "var(--gray-700)", fontWeight: 600, fontSize: 14, border: "none", cursor: loading ? "default" : "pointer" }}
          title="시드가 만든 인수인계를 초기화합니다"
        >
          초기화
        </button>
      </div>
      {error && <p style={{ margin: 0, fontSize: 13, color: "var(--red, #e53e3e)" }}>{error}</p>}
      {knownIds.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <p style={{ margin: "0 0 6px", fontSize: 12, color: "var(--gray-500)" }}>이전에 시작한 인수인계</p>
          {knownIds.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => navigate(`/handover/${id}`)}
              style={{ display: "block", padding: "6px 10px", borderRadius: 8, background: "var(--gray-50)", border: "1px solid var(--gray-200)", fontSize: 13, cursor: "pointer", width: "100%", textAlign: "left", marginBottom: 4 }}
            >
              {id}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function findKnownHandoverIds(): string[] {
  try {
    const ids: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith("handover_token_owner_")) {
        const id = k.replace("handover_token_owner_", "");
        // 실제로 토큰이 있는지 확인
        if (loadHandoverToken(id, "owner")) ids.push(id);
      }
    }
    return ids;
  } catch {
    return [];
  }
}
