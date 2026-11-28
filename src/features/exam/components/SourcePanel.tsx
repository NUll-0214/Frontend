import type { Anchor } from "@/domain/types";
import { CodeView } from "@/shared/ui";
import { RegionCrop, pageImageUrl } from "@/shared/ui/RegionCrop";
import s from "./exam.module.css";

/** 좁은 화면용: 질문 바로 아래에 짚은 곳만 종이 조각처럼 붙인다(전체는 좁은 화면에서 읽기 어렵다). */
export function InlineSource({ anchor, sessionId, context = 3 }: { anchor: Anchor; sessionId: string; context?: number }) {
  if (anchor.kind === "region") {
    return (
      <figure className={s.inlineRegion}>
        <RegionCrop src={pageImageUrl(sessionId, anchor.page, 1400)} box={anchor.box} label={anchor.label} />
      </figure>
    );
  }
  if (anchor.kind === "document") {
    return (
      <div className={`${s.inlineDoc} no-copy`}>
        <span className={s.paraMeta}>{anchor.label}</span>
        <span className={s.inlineInk}>{anchor.excerpt}</span>
      </div>
    );
  }
  const lines = anchor.snippet_lines.filter((l) => Math.abs(l.number - anchor.highlight_line) <= context);
  return (
    <div className={s.inlineCode}>
      <div className={s.inlineHead}>
        <span>{anchor.path}</span>
        <span>{anchor.label}</span>
      </div>
      <CodeView className={s.inlineCodeBody} lines={lines} focus={anchor.highlight_line} label={`${anchor.path} ${anchor.label}`} />
    </div>
  );
}
