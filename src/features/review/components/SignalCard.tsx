import type { ReactNode } from "react";
import type { Signal } from "@/domain/types";
import { TimeChip } from "./TimeChip";
import a from "./answer.module.css";

/**
 * 확인 신호(있을 때만): 관찰된 사실 문장 + 시각 칩. 누르면 재생기가 그 장면으로 간다.
 * "부정행위"라는 말은 쓰지 않고, 결론은 "직접 만나 확인"까지. 증거 사진은 이 카드 안에서 펼친다(children).
 */
export function SignalCard({ signals, at, onSeek, children }: { signals: Signal[]; at: (s: Signal) => number | null; onSeek: (ms: number) => void; children?: ReactNode }) {
  if (signals.length === 0) return null;
  return (
    <section className={a.card} aria-label="확인 신호">
      <div className={a.cardHead}>
        <h3>
          확인 신호<span className={a.count}>{signals.length}</span>
        </h3>
        <span className={a.sub}>관찰된 사실만 적어요. 판단과는 따로, 직접 만나 확인해 보세요.</span>
      </div>
      <ul className={a.signals}>
        {signals.map((sg, i) => (
          <li key={`${sg.code}-${i}`} className={a.signal}>
            <TimeChip ms={at(sg)} onSeek={onSeek} what={sg.label_ko} fallback={sg.code.startsWith("tap") ? "손으로 답하기" : "자리 없음"} />
            <b>{sg.label_ko}</b>
            <span>{sg.detail_ko}</span>
          </li>
        ))}
      </ul>
      {children}
    </section>
  );
}
