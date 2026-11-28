import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { EvidenceFrame, EvidenceWindow } from "@/domain/types";
import { ApiError } from "@/services/api/ExplainApi";
import { useApi } from "@/services/ServicesContext";
import { Button } from "@/shared/ui";
import { formatSeconds } from "@/shared/lib/time";
import s from "./prof.module.css";

/**
 * 3채널 근거: 확인이 필요한 구간(앞뒤 10초)만, 화면 공유·정면·측면 사진을 같은 시각으로 나란히.
 * 교수가 전체 영상을 볼 필요가 없게 한다.
 */
export function EvidencePanel({ sessionId, questionId }: { sessionId: string; questionId: string }) {
  const api = useApi();
  const [open, setOpen] = useState(false);
  const q = useQuery({
    queryKey: ["evidence", sessionId, questionId],
    queryFn: () => api.getEvidence(sessionId, questionId),
    enabled: open,
    retry: false,
  });
  if (!open)
    return (
      <div style={{ marginTop: 14 }}>
        <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
          이 구간의 화면·정면·측면 사진 보기
        </Button>
      </div>
    );
  if (q.isPending) return <p className={s.calm} style={{ marginTop: 14 }}>사진을 불러오는 중이에요</p>;
  if (q.isError)
    return (
      <p className={s.calm} style={{ marginTop: 14 }}>
        {q.error instanceof ApiError && q.error.isNotFound ? "이 응시는 카메라 없이 진행돼 사진이 없어요." : "사진을 불러오지 못했어요."}
      </p>
    );
  if (q.data.length === 0) return <p className={s.calm} style={{ marginTop: 14 }}>이 질문에는 따로 모아 둔 사진이 없어요.</p>;
  return (
    <>
      {q.data.map((w) => (
        <WindowView key={`${w.start_ms}-${w.end_ms}`} w={w} />
      ))}
    </>
  );
}

function WindowView({ w }: { w: EvidenceWindow }) {
  const api = useApi();
  const [t, setT] = useState(Math.round((w.start_ms + w.end_ms) / 2));
  const pick = (frames: EvidenceFrame[]) =>
    frames.reduce<EvidenceFrame | null>((best, f) => (!best || Math.abs(f.at_ms - t) < Math.abs(best.at_ms - t) ? f : best), null);
  const rel = (ms: number) => formatSeconds((ms - w.start_ms) / 1000);
  const panes: Array<[string, EvidenceFrame | null]> = [
    ["화면 공유", pick(w.frames.screen)],
    ["정면 카메라", pick(w.frames.webcam)],
    ["측면 휴대폰", pick(w.frames.side)],
  ];
  return (
    <div style={{ marginTop: 14 }}>
      <p className={s.calm}>
        <b>{w.reason_labels_ko.join(" · ")}</b> 구간 {Math.round((w.end_ms - w.start_ms) / 1000)}초
      </p>
      <div className={s.three}>
        {panes.map(([label, f]) => (
          <div key={label} className={s.pane}>
            {f ? <img src={api.assetUrl(f.url)} alt={`${label} 구간 ${rel(f.at_ms)} 시점`} /> : <div className={s.paneEmpty}>사진 없음</div>}
            <em>{label}</em>
          </div>
        ))}
      </div>
      <label className={s.scrub}>
        <span>{rel(t)}</span>
        <input type="range" min={w.start_ms} max={w.end_ms} step={500} value={t} onChange={(e) => setT(Number(e.target.value))} aria-label="시점 고르기" />
        <span>{rel(w.end_ms)}</span>
      </label>
    </div>
  );
}
