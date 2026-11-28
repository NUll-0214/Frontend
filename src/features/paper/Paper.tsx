import { memo, useEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import type { SubmissionBody } from "@/domain/types";
import { useApi } from "@/services/ServicesContext";
import { cx } from "@/shared/lib/cx";
import { usePrefersReducedMotion } from "@/shared/lib/hooks";
import { markForLine, markForParagraph, visibleLines, type PaperMark } from "./marks";
import { tokenizeLine } from "./syntax";
import s from "./paper.module.css";

/** 종이 위에서 직접 한 곳을 고르게 할 때. 고를 수 있는 곳만 또렷하고 나머지는 물러난다. */
export interface PaperPick {
  kind: "line" | "paragraph" | "region";
  /** 고를 수 있는 곳. 문단은 "쪽-문단", 줄은 줄 번호. */
  ids: string[];
  /** 줄을 고를 때 그 줄이 있는 파일. */
  path?: string;
  picked: string | null;
  onPick: (id: string) => void;
}

export interface PaperProps {
  body: SubmissionBody;
  marks: PaperMark[];
  activeId?: string | null;
  onSelect?: (id: string) => void;
  /** 종이 옆으로 나온 깃발에 적을 내용. 없으면 깃발을 달지 않고 번호만 둔다. */
  flag?: (mark: PaperMark) => ReactNode;
  /** 지금 짚은 곳만 또렷하게 두고 나머지 글은 물러나게 한다. */
  spotlight?: boolean;
  /** 처음 뜰 때 읽는 빛이 한 번 지나가고, 표시가 차례로 내려앉는다. */
  reveal?: boolean;
  /** 쪽을 옆으로 나란히 펼쳐 전체를 한눈에 보여 준다(글자는 작아진다). */
  spread?: boolean;
  /** 종이 위의 한 곳을 눌러 고르게 한다. */
  pick?: PaperPick | null;
  /** 제목 아래 한 줄(예: 낸 사람). */
  byline?: string;
  className?: string;
  label?: string;
  /** 코드에 색을 입힌다(예약어·문자열·주석·숫자·함수 이름). 교수 심사 화면에서만 켠다. */
  syntax?: boolean;
  /** 짚은 곳이 바뀔 때 종이가 빠르게 넘어가다 그 자리에서 멈추고 한 번 반짝인다(교수 심사 화면에서만 켠다). */
  glide?: boolean;
  /** 깃발에 붙일 상태 이름(`data-paper-flag`). 교수 심사 화면이 "교수 판단 / AI 제안" 깃발 모양을 가르는 데만 쓴다. */
  flagState?: (mark: PaperMark) => string | undefined;
}

/**
 * 학생이 낸 과제 그대로의 종이. 질문이 짚은 곳을 형광펜과 깃발로 표시한다.
 * 질문을 만들 때, 응시할 때, 교수가 검토할 때 모두 이 종이 하나를 쓴다.
 */
/**
 * 종이를 짚은 곳까지 미끄러뜨린다(멀수록 조금 더 오래, 끝에서 부드럽게 멈춤). 닿으면 종이에 `data-landing`을 잠깐 붙여
 * 지금 자리(`[data-active]`)가 반짝이게 한다. 사용자가 직접 휠·터치로 움직이면 바로 멈춘다. 돌려주는 함수로 취소한다.
 */
function glideTo(desk: HTMLElement, target: number): () => void {
  const from = desk.scrollTop;
  const max = Math.max(0, desk.scrollHeight - desk.clientHeight);
  const to = Math.min(max, target);
  const dist = Math.abs(to - from);
  let raf = 0;
  let timer = 0;
  const land = () => {
    desk.setAttribute("data-landing", "");
    timer = window.setTimeout(() => desk.removeAttribute("data-landing"), 900);
  };
  if (dist < 4) {
    land();
    return () => {
      window.clearTimeout(timer);
      desk.removeAttribute("data-landing");
    };
  }
  const duration = Math.min(1100, 420 + dist * 0.28);
  const t0 = performance.now();
  // 처음에 빠르게 지나가고 끝에서 천천히 멈춘다.
  const ease = (t: number) => 1 - Math.pow(1 - t, 4);
  let stopped = false;
  const stop = () => {
    stopped = true;
    cancelAnimationFrame(raf);
  };
  desk.addEventListener("wheel", stop, { passive: true, once: true });
  desk.addEventListener("touchstart", stop, { passive: true, once: true });
  desk.setAttribute("data-gliding", "");
  const tick = (now: number) => {
    if (stopped) return;
    const t = Math.min(1, (now - t0) / duration);
    desk.scrollTop = from + (to - from) * ease(t);
    if (t < 1) raf = requestAnimationFrame(tick);
    else {
      desk.removeAttribute("data-gliding");
      land();
    }
  };
  raf = requestAnimationFrame(tick);
  return () => {
    stop();
    window.clearTimeout(timer);
    desk.removeEventListener("wheel", stop);
    desk.removeEventListener("touchstart", stop);
    desk.removeAttribute("data-gliding");
    desk.removeAttribute("data-landing");
  };
}

export const Paper = memo(function Paper({ body, marks, activeId = null, onSelect, flag, spotlight, reveal, spread, pick = null, byline, className, label, glide, syntax, flagState }: PaperProps) {
  const deskRef = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();

  // 짚은 곳이 바뀌면 종이 안에서만 그곳으로 옮긴다(페이지 전체를 움직이지 않는다).
  useEffect(() => {
    const desk = deskRef.current;
    if (!desk || !activeId) return;
    const el = desk.querySelector<HTMLElement>(`[data-mark-id="${CSS.escape(activeId)}"]`);
    if (!el || desk.scrollHeight <= desk.clientHeight) return;
    const top = el.getBoundingClientRect().top - desk.getBoundingClientRect().top + desk.scrollTop;
    const target = Math.max(0, top - desk.clientHeight * 0.26);
    if (!glide || reduced) {
      desk.scrollTo({ top: target, behavior: reduced ? "auto" : "smooth" });
      return;
    }
    // 교수 심사 화면: 종이가 빠르게 넘어가다 짚은 곳에서 멈추고, 그 자리가 한 번 반짝인다.
    // 짚은 곳 "전체"(여러 줄·여러 칸일 수 있다)가 이미 화면 안에 다 보일 때만 종이를 그대로 둔다.
    // 일부만 보이면 올린다: 다 들어가는 크기면 가운데로, 화면보다 길면 첫머리가 위쪽에 오게.
    const parts = Array.from(desk.querySelectorAll<HTMLElement>("[data-active]"));
    const boxes = (parts.length ? parts : [el]).map((x) => x.getBoundingClientRect());
    const regionTop = Math.min(...boxes.map((b) => b.top));
    const regionBottom = Math.max(...boxes.map((b) => b.bottom));
    const view = desk.getBoundingClientRect();
    const margin = 32;
    const visible = regionTop >= view.top + margin && regionBottom <= view.bottom - margin;
    if (visible) return glideTo(desk, desk.scrollTop);
    const height = regionBottom - regionTop;
    const startY = regionTop - view.top + desk.scrollTop;
    const fits = height <= desk.clientHeight - margin * 2;
    return glideTo(desk, Math.max(0, fits ? startY - (desk.clientHeight - height) / 2 : startY - desk.clientHeight * 0.12));
  }, [activeId, reduced, body, glide]);

  // 고르기가 시작되면 고를 수 있는 곳들이 한눈에 들어오게 옮기고, 키보드로 바로 고를 수 있게 첫 곳에 포커스를 둔다.
  const picking = pick !== null;
  const pickKey = pick ? `${pick.kind}:${pick.path ?? ""}:${pick.ids.join(",")}` : "";
  useEffect(() => {
    const desk = deskRef.current;
    if (!desk || !pickKey) return;
    const els = Array.from(desk.querySelectorAll<HTMLElement>("[data-pick]"));
    const first = els[0];
    const last = els.at(-1);
    if (!first || !last) return;
    first.focus({ preventScroll: true });
    if (desk.scrollHeight <= desk.clientHeight) return;
    const base = desk.getBoundingClientRect().top - desk.scrollTop;
    const a = first.getBoundingClientRect().top - base;
    const b = last.getBoundingClientRect().bottom - base;
    const fits = b - a < desk.clientHeight - 48;
    desk.scrollTo({ top: Math.max(0, fits ? (a + b) / 2 - desk.clientHeight / 2 : a - 32), behavior: reduced ? "auto" : "smooth" });
  }, [pickKey, reduced]);

  const shared = { marks, activeId, onSelect, flag, flagState, pick };
  return (
    <div
      ref={deskRef}
      className={cx(
        s.desk,
        body.material === "code" && s.deskCode,
        flag && s.withFlags,
        reveal && s.reveal,
        spread && s.spread,
        spotlight && activeId && !picking && s.spot,
        picking && s.picking,
        "no-copy",
        className,
      )}
      role={picking ? "listbox" : undefined}
      data-material={body.material}
      aria-label={label ?? `제출물: ${body.title}`}
    >
      {body.material === "pages" ? (
        <PageSheets body={body} {...shared} />
      ) : body.material === "document" ? (
        <DocumentSheets body={body} byline={byline} {...shared} />
      ) : (
        <CodeSheets body={body} syntax={syntax} {...shared} />
      )}
    </div>
  );
});

interface SheetProps {
  body: SubmissionBody;
  marks: PaperMark[];
  activeId: string | null;
  onSelect?: (id: string) => void;
  flag?: (mark: PaperMark) => ReactNode;
  flagState?: (mark: PaperMark) => string | undefined;
  pick: PaperPick | null;
}

function DocumentSheets({ body, marks, activeId, onSelect, flag, flagState, pick, byline }: SheetProps & { byline?: string }) {
  return (
    <>
      {body.pages.map((page) => (
        <article key={page.page} className={s.sheet}>
          <span className={s.sweep} aria-hidden />
          {page.page === body.pages[0]?.page && (
            <header className={s.head}>
              <h2>{body.title}</h2>
              {byline && <p>{byline}</p>}
            </header>
          )}
          {page.paragraphs.map((p) => {
            const mark = pick ? undefined : markForParagraph(marks, page.page, p.paragraph);
            const pickId = `${page.page}-${p.paragraph}`;
            return (
              <div
                key={p.paragraph}
                className={s.row}
                {...markAttrs(mark, activeId)}
                {...pickAttrs(pick, pick?.kind === "paragraph" && pick.ids.includes(pickId) ? pickId : null, `${page.page}쪽 ${p.paragraph}문단`)}
              >
                {mark && <MarkNumber mark={mark} />}
                <p className={s.para} data-text="">
                  <span className={s.ink}>{p.text}</span>
                </p>
                {mark && <Flag mark={mark} active={mark.id === activeId} onSelect={onSelect} flag={flag} flagState={flagState} />}
              </div>
            );
          })}
          <footer className={s.pageNo} aria-hidden>
            {page.page}
          </footer>
        </article>
      ))}
    </>
  );
}

function CodeSheets({ body, marks, activeId, onSelect, flag, flagState, pick, syntax }: SheetProps & { syntax?: boolean }) {
  return (
    <>
      {body.files.map((file) => {
        const here = pick?.kind === "line" && (!pick.path || pick.path === file.path) ? pick : null;
        const numbers = visibleLines(file, marks, here ? here.ids.map(Number) : []);
        return (
          <article key={file.path} className={cx(s.sheet, s.codeSheet)}>
            <span className={s.sweep} aria-hidden />
            <header className={s.codeHead}>{file.path}</header>
            <div className={s.codeScroll}>
              <div className={s.codeLines}>
                {numbers.map((n, i) => {
                  const mark = pick ? undefined : markForLine(marks, file.path, n);
                  const opens = mark && mark.anchor.kind === "code" && mark.anchor.line_start === n;
                  const skipped = i > 0 && n - numbers[i - 1]! > 1;
                  const text = file.lines[n - file.first_line] || " ";
                  return (
                    <div
                      key={n}
                      className={cx(s.line, skipped && s.lineAfterGap)}
                      {...markAttrs(mark, activeId, !opens)}
                      {...pickAttrs(pick, here?.ids.includes(String(n)) ? String(n) : null, `${n}행 ${text.trim()}`)}
                    >
                      <span className={s.num} aria-hidden>
                        {n}
                      </span>
                      <span className={s.codeText} data-text="">
                        {syntax
                          ? tokenizeLine(text, file.path).map((t, ti) =>
                              t.kind === "plain" ? (
                                t.text
                              ) : (
                                <span key={ti} data-syn={t.kind}>
                                  {t.text}
                                </span>
                              ),
                            )
                          : text}
                      </span>
                      {mark &&
                        opens &&
                        (flag ? (
                          <Flag mark={mark} active={mark.id === activeId} onSelect={onSelect} flag={flag} flagState={flagState} />
                        ) : (
                          <span className={s.lineNo} aria-hidden>
                            {mark.order}
                          </span>
                        ))}
                    </div>
                  );
                })}
              </div>
            </div>
          </article>
        );
      })}
    </>
  );
}

/**
 * 쪽 그림 그대로의 종이. 학생이 낸 파일의 모양(표·그래프·슬라이드·손글씨)을 그대로 두고,
 * 질문이 짚은 블록 위에 상자와 깃발을 얹는다. 스포트라이트는 상자 밖을 어둡게 덮는다.
 */
function PageSheets({ body, marks, activeId, onSelect, flag, flagState, pick }: SheetProps) {
  const api = useApi();
  // 짚은 곳이 있으면 다른 쪽도 함께 물러나게 한다.
  const spotting = marks.some((m) => m.id === activeId && m.anchor.kind === "region");
  return (
    <>
      {body.sheets.map((sheet) => {
        const here = marks.filter((m) => m.anchor.kind === "region" && m.anchor.page === sheet.page);
        const active = here.find((m) => m.id === activeId);
        const activeBox = active && active.anchor.kind === "region" ? active.anchor.box : null;
        const landscape = sheet.width > sheet.height;
        const pickable = pick ? sheet.blocks.filter((b) => pick.kind === "region" && pick.ids.includes(`${sheet.page}-${b.block}`)) : [];
        const holes = pick ? pickable.map((b) => b.box) : activeBox ? [activeBox] : [];
        return (
          <article
            key={sheet.page}
            className={cx(s.sheet, s.pageSheet, landscape && s.pageWide)}
            style={{ aspectRatio: `${sheet.width} / ${sheet.height}` }}
            data-page={sheet.page}
          >
            <img className={s.pageImg} src={api.assetUrl(withWidth(sheet.image_url, 1600))} alt={`${sheet.page}쪽`} draggable={false} loading="lazy" />
            <span className={s.sweep} aria-hidden />
            <svg className={cx(s.dim, spotting && !pick && s.dimOn, pick && s.dimPick)} data-dim="" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden>
              <path fillRule="evenodd" d={holePath(holes)} />
            </svg>
            {pick
              ? pickable.map((b) => (
                    <div key={b.block} className={s.pickBox} style={boxStyle(b.box)} {...pickAttrs(pick, `${sheet.page}-${b.block}`, b.label)} />
                  ))
              : here.map((m) => {
                  if (m.anchor.kind !== "region") return null;
                  const [, y0, , y1] = m.anchor.box;
                  return (
                    <div key={m.id} className={s.markLayer} {...markAttrs(m, activeId)} style={{ "--i": m.order - 1, top: `${y0 * 100}%`, height: `${(y1 - y0) * 100}%` } as CSSProperties}>
                      <span className={s.markBox} style={{ left: `${m.anchor.box[0] * 100}%`, width: `${(m.anchor.box[2] - m.anchor.box[0]) * 100}%` }}>
                        <span className={s.markNo} aria-hidden>
                          {m.order}
                        </span>
                      </span>
                      <Flag mark={m} active={m.id === activeId} onSelect={onSelect} flag={flag} flagState={flagState} />
                    </div>
                  );
                })}
          </article>
        );
      })}
    </>
  );
}

function withWidth(url: string, w: number) {
  return url.includes("?") ? url : `${url}?w=${w}`;
}

function boxStyle([x0, y0, x1, y1]: [number, number, number, number]): CSSProperties {
  return { left: `${x0 * 100}%`, top: `${y0 * 100}%`, width: `${(x1 - x0) * 100}%`, height: `${(y1 - y0) * 100}%` };
}

/** 쪽 전체를 덮고 상자 자리만 뚫는 경로(0~1 좌표). 상자가 없으면 구멍 없이 덮는다. */
function holePath(boxes: Array<[number, number, number, number]>) {
  const p = 0.006;
  return ["M-1 -1H2V2H-1Z", ...boxes.map(([x0, y0, x1, y1]) => `M${x0 - p} ${y0 - p}V${y1 + p}H${x1 + p}V${y0 - p}Z`)].join(" ");
}

/** 표시가 있는 줄·문단에 붙는 속성. 같은 표시의 둘째 줄부터는 스크롤 대상에서 뺀다. */
function markAttrs(mark: PaperMark | undefined, activeId: string | null, continuation = false) {
  if (!mark) return {};
  return {
    "data-tone": mark.tone,
    "data-active": mark.id === activeId ? "" : undefined,
    "data-mark-id": continuation ? undefined : mark.id,
    style: { "--i": mark.order - 1 } as CSSProperties,
  };
}

/** 고르는 중일 때 붙는 속성. 고를 수 없는 곳은 물러나고, 고를 수 있는 곳은 누르거나 Enter로 고른다. */
function pickAttrs(pick: PaperPick | null, id: string | null, label: string) {
  if (!pick) return {};
  if (id === null) return { "data-off": "" };
  const picked = pick.picked === id;
  return {
    role: "option",
    tabIndex: 0,
    "aria-selected": picked,
    "aria-label": label,
    "data-pick": "",
    "data-picked": picked ? "" : undefined,
    onClick: () => pick.onPick(id),
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      // 키를 누르고 있어 반복 입력이 다음 화면의 버튼까지 누르는 일을 막는다.
      if (e.repeat) return e.preventDefault();
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        pick.onPick(id);
        return;
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      // 시간 제한이 있어 Tab 순회는 느리다: 화살표로 옮긴다.
      const all = Array.from(e.currentTarget.closest("[role=listbox]")?.querySelectorAll<HTMLElement>("[data-pick]") ?? []);
      const next = all[Math.max(0, Math.min(all.length - 1, all.indexOf(e.currentTarget) + (e.key === "ArrowDown" ? 1 : -1)))];
      next?.focus();
      e.preventDefault();
    },
  };
}

function MarkNumber({ mark }: { mark: PaperMark }) {
  return (
    <span className={s.no} aria-hidden>
      {mark.order}
    </span>
  );
}

function Flag({
  mark,
  active,
  onSelect,
  flag,
  flagState,
}: {
  mark: PaperMark;
  active: boolean;
  onSelect?: (id: string) => void;
  flag?: (mark: PaperMark) => ReactNode;
  flagState?: (mark: PaperMark) => string | undefined;
}) {
  if (!flag) return null;
  const content = flag(mark);
  const state = flagState?.(mark);
  if (!onSelect)
    return (
      <span className={s.flag} data-paper-flag={state ?? ""}>
        {content}
      </span>
    );
  return (
    <button type="button" className={s.flag} data-paper-flag={state ?? ""} aria-pressed={active} onClick={() => onSelect(mark.id)}>
      {content}
    </button>
  );
}
