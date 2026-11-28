import { Fragment, useContext, useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { useApi } from "@/services/ServicesContext";
import type { Anchor, Verdict } from "@/domain/types";
import { verdictMeta } from "@/domain/verdict";
import { cx } from "@/shared/lib/cx";
import { loadErrorView, type Viewer } from "@/shared/lib/loadError";
import { LogoLockup } from "./Logo";
import { RegionCrop, pageImageUrl } from "./RegionCrop";
import { ShellSlotsContext } from "./shellSlots";
import s from "./ui.module.css";
import { VerdictMark } from "./VerdictMark";

// ── 버튼 ──────────────────────────────────────────────
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "outline" | "ghost";
  size?: "sm" | "md" | "lg";
  block?: boolean;
};

export function Button({ variant = "primary", size = "md", block, className, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={cx(s.btn, s[variant], size !== "md" && s[size], block && s.block, className)}
      {...rest}
    />
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className={s.kbd}>{children}</kbd>;
}

// ── 판정 ──────────────────────────────────────────────
export function VerdictBadge({ verdict, small }: { verdict: Verdict; small?: boolean }) {
  const m = verdictMeta(verdict);
  return (
    <span className={cx(s.badge, s[verdict], small && s.badgeSm)}>
      <VerdictMark verdict={verdict} size={small ? 10 : 12} />
      {m.label}
    </span>
  );
}

export function Badge({ tone = "neutral", children }: { tone?: "neutral" | "check"; children: ReactNode }) {
  return <span className={cx(s.badge, s[tone])}>{children}</span>;
}

// ── 코드·글 위치 ──────────────────────────────────────
export interface CodeLineView {
  number: number;
  text: string;
}

export function CodeView({
  lines,
  focus,
  picked,
  onPick,
  className,
  label,
}: {
  lines: CodeLineView[];
  focus?: number | null;
  picked?: number | null;
  onPick?: (line: number) => void;
  className?: string;
  label?: string;
}) {
  const focusRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    focusRef.current?.scrollIntoView({ block: "nearest" });
  }, [focus]);
  const listRef = useRef<HTMLDivElement>(null);
  // 고르는 목록이면 첫 줄에 포커스를 두고, 화살표로 줄을 옮긴다(시간 제한이 있어 Tab 순회는 느리다).
  useEffect(() => {
    if (onPick) listRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    // 목록이 처음 뜰 때만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!onPick || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
    const buttons = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = buttons[Math.max(0, Math.min(buttons.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))];
    next?.focus();
    e.preventDefault();
  };
  return (
    <div
      ref={listRef}
      className={cx(s.code, "no-copy", className)}
      role={onPick ? "listbox" : undefined}
      aria-label={label}
      onKeyDown={onPick ? onKeyDown : undefined}
    >
      {lines.map((l, i) => {
        // 줄 번호가 건너뛰면 사이에 생략 표시를 넣는다(이어진 코드로 오해하지 않게).
        const gap = i > 0 && l.number - lines[i - 1]!.number > 1;
        const cls = cx(s.codeLine, l.number === focus && s.codeFocus, l.number === picked && s.codePicked);
        const body = (
          <>
            <span className={s.codeNum} aria-hidden>
              {l.number}
            </span>
            <span>{l.text || " "}</span>
          </>
        );
        const row = onPick ? (
          <button
            key={l.number}
            type="button"
            role="option"
            aria-selected={l.number === picked}
            aria-label={`${l.number}행 ${l.text.trim()}`}
            className={cls}
            onClick={() => onPick(l.number)}
          >
            {body}
          </button>
        ) : (
          <div
            key={l.number}
            className={cls}
            ref={l.number === focus ? (el) => void (focusRef.current = el) : undefined}
          >
            {body}
          </div>
        );
        return gap ? (
          <Fragment key={l.number}>
            <div className={s.codeGap} aria-hidden>
              ⋯
            </div>
            {row}
          </Fragment>
        ) : (
          row
        );
      })}
    </div>
  );
}

export function AnchorView({ anchor, className, sessionId }: { anchor: Anchor; className?: string; sessionId?: string }) {
  if (anchor.kind === "region") {
    if (!sessionId) return <div className={cx(s.doc, "no-copy", className)}><p className={s.docMeta}>{anchor.label}</p><p>{anchor.excerpt}</p></div>;
    return <RegionCrop className={className} src={pageImageUrl(sessionId, anchor.page, 1400)} box={anchor.box} label={anchor.label} />;
  }
  if (anchor.kind === "code") {
    return (
      <CodeView
        className={className}
        lines={anchor.snippet_lines}
        focus={anchor.highlight_line}
        label={`${anchor.path} ${anchor.label}`}
      />
    );
  }
  return (
    <div className={cx(s.doc, "no-copy", className)}>
      <p className={s.docMeta}>{anchor.label}</p>
      <p>{anchor.excerpt}</p>
    </div>
  );
}

// ── 대화 ──────────────────────────────────────────────
export function Interviewer() {
  return (
    <div className={s.who}>
      <span className={s.avatar} aria-hidden>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          <path d="M5 9h14M5 15h9" />
        </svg>
      </span>
      면접관
    </div>
  );
}

export function Bubble({ size = "lg", children, className }: { size?: "lg" | "md" | "sm"; children: ReactNode; className?: string }) {
  const sizeCls = size === "lg" ? s.bubbleLg : size === "md" ? s.bubbleMd : s.bubbleSm;
  return <div className={cx(s.bubble, sizeCls, "no-copy", className)}>{children}</div>;
}

export function MyBubble({ meta, children }: { meta?: ReactNode; children: ReactNode }) {
  return (
    <div className={s.mine}>
      {meta && <div className={s.mineMeta}>{meta}</div>}
      {children}
    </div>
  );
}

export function SystemNote({ children }: { children: ReactNode }) {
  return <p className={s.sys}>{children}</p>;
}

// ── 진행·채널 ────────────────────────────────────────
export function ProgressSegments({ total, current, done }: { total: number; current: number; done: number }) {
  return (
    <div className={s.prog} role="img" aria-label={`질문 ${total}개 중 ${current + 1}번째`}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={cx(i === current ? s.progOn : i < done ? s.progDone : undefined)} />
      ))}
    </div>
  );
}

export function ChannelChip({ state, children }: { state: "on" | "off" | "rec"; children: ReactNode }) {
  return (
    <span className={cx(s.chan, state === "off" && s.chanOff, state === "rec" && s.chanRec)}>
      <i aria-hidden />
      {children}
      <span className="visually-hidden">{state === "off" ? " 연결 안 됨" : state === "rec" ? " 진행 중" : " 연결됨"}</span>
    </span>
  );
}

// ── 상태 ──────────────────────────────────────────────
export function Loading({ label = "불러오는 중이에요" }: { label?: string }) {
  return (
    <div className={s.state} role="status">
      <div>
        <div className={s.spinner} />
        <p>{label}</p>
      </div>
    </div>
  );
}

/** 불러오는 동안 자리를 잡아 두는 회색 막대(빈 상자 대신). */
export function Skeleton({ h = 16, w = "100%", r = 10, className }: { h?: number | string; w?: number | string; r?: number; className?: string }) {
  return <span className={cx(s.skel, className)} style={{ height: h, width: w, borderRadius: r }} aria-hidden />;
}

/**
 * 화면 모양대로 자리를 잡아 두는 불러오는 중 화면(빈 상자·맨 스피너 대신).
 * list: 제목 + 줄 여러 개 / split: 왼쪽 종이 + 오른쪽 판단 칸 / form: 가운데 좁은 입력 칸
 */
export function PageSkeleton({ variant = "list", label = "불러오는 중이에요" }: { variant?: "list" | "split" | "form"; label?: string }) {
  return (
    <div className={cx(s.pskel, s[`pskel_${variant}`])} role="status" aria-busy="true">
      <span className="visually-hidden">{label}</span>
      {variant === "split" ? (
        <>
          <div className={s.pskelPaper}>
            <Skeleton h="100%" r={6} />
          </div>
          <div className={s.pskelCol}>
            <Skeleton h={30} w="40%" />
            <Skeleton h={14} w="60%" />
            <div className={s.pskelRow}>
              <Skeleton h={58} r={14} />
              <Skeleton h={58} r={14} />
              <Skeleton h={58} r={14} />
            </div>
            <Skeleton h={160} r={16} />
            <Skeleton h={120} r={16} />
          </div>
        </>
      ) : variant === "form" ? (
        <div className={s.pskelCol}>
          <Skeleton h={14} w="30%" />
          <Skeleton h={30} w="80%" />
          <Skeleton h={14} w="65%" />
          <Skeleton h={50} r={14} />
          <Skeleton h={150} r={18} />
          <Skeleton h={54} r={14} />
        </div>
      ) : (
        <div className={s.pskelCol}>
          <Skeleton h={14} w={120} />
          <Skeleton h={34} w="55%" />
          <Skeleton h={14} w="40%" />
          <Skeleton h={90} r={16} />
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} h={44} r={12} />
          ))}
        </div>
      )}
    </div>
  );
}

/** 버튼처럼 보이는 링크(다른 화면으로 가는 한 가지 행동). */
export function ButtonLink({ to, variant = "primary", children }: { to: string; variant?: "primary" | "secondary"; children: ReactNode }) {
  return (
    <Link to={to} className={cx(s.btn, s[variant])}>
      {children}
    </Link>
  );
}

/**
 * 처음 불러오다 실패했을 때. 없는 주소면 갈 곳(교수: 현황, 학생: 받은 링크 안내),
 * 연결 문제면 다시 시도 하나만 준다.
 */
export function LoadError({ error, viewer = "professor", onRetry }: { error: unknown; viewer?: Viewer; onRetry?: () => void }) {
  const v = loadErrorView(error, viewer);
  const action =
    v.kind === "retry" && onRetry ? (
      <Button onClick={onRetry}>다시 시도</Button>
    ) : viewer === "professor" ? (
      <ButtonLink to="/">현황으로</ButtonLink>
    ) : undefined;
  return <ErrorState title={v.title} message={v.message} action={action} />;
}

/** 동작이 끝났다는 짧은 확인("저장했어요"). useFlash와 함께 쓴다. 자리는 늘 잡혀 있어 화면이 흔들리지 않는다. */
export function StatusFlash({ message, className }: { message: string | null; className?: string }) {
  return (
    <p className={cx(s.flash, message && s.flashOn, className)} role="status" aria-live="polite">
      {message && (
        <>
          <span aria-hidden>✓</span> {message}
        </>
      )}
    </p>
  );
}

/** 윗줄 위치 표시. 마지막 항목은 지금 화면(링크 아님). 휴대폰에서는 바로 위 화면으로 가는 링크 하나만 남긴다. */
export function Crumbs({ items }: { items: Array<{ label: string; to?: string }> }) {
  const lastLink = items.map((x) => Boolean(x.to)).lastIndexOf(true);
  return (
    <>
      {items.map((it, i) =>
        it.to ? (
          <Link key={i} to={it.to} className={s.crumbLink} data-back={i === lastLink ? "" : undefined}>
            {it.label}
          </Link>
        ) : (
          <span key={i} aria-current="page">
            {it.label}
          </span>
        ),
      )}
    </>
  );
}

export function ErrorState({ title, message, action }: { title: string; message: string; action?: ReactNode }) {
  return (
    <div className={s.state} role="alert">
      <div>
        <h2>{title}</h2>
        <p>{message}</p>
        {action}
      </div>
    </div>
  );
}

// ── 입력 ──────────────────────────────────────────────
export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: ReactNode }) {
  return (
    <label className={s.field}>
      <span className={s.fieldLabel}>{label}</span>
      {children}
      {error ? <span className={s.fieldError}>{error}</span> : hint ? <span className={s.fieldHint}>{hint}</span> : null}
    </label>
  );
}

export const inputClass = s.input;

// ── 상단 바 ───────────────────────────────────────────
/** brandLink=false: 시험 화면처럼 실수로 나가면 안 되는 곳에서는 로고를 링크로 만들지 않는다. */
/** 교수 화면 윗줄의 학교 이름. 프로필이 비었거나 못 불러오면 아무것도 그리지 않는다. */
function SchoolTag() {
  const api = useApi();
  const profile = useQuery({ queryKey: ["profile"], queryFn: () => api.getProfile(), staleTime: 60_000, retry: false });
  const school = profile.data?.school;
  if (!school) return null;
  return <span className={s.school}>{school}</span>;
}

/**
 * 화면 윗줄. 교수 화면 앱 틀(AppShell) 안에서는 자기 자리에 그리지 않고 틀의 헤더로 보낸다:
 * crumb은 헤더 왼쪽, right는 헤더 오른쪽("테스트" 앞). 로고와 학교 이름은 사이드바에 있으므로 그리지 않고,
 * 원래 자리에는 헤더 높이만큼의 빈칸만 남긴다(화면이 윗줄 높이를 전제로 잡은 배치가 그대로 맞는다).
 */
export function TopBar({ crumb, right, brandLink = true }: { crumb?: ReactNode; right?: ReactNode; brandLink?: boolean }) {
  const slots = useContext(ShellSlotsContext);
  if (slots)
    return (
      <>
        <div className={s.shellSpacer} data-shell-spacer aria-hidden />
        {slots.left && crumb ? createPortal(<div className={s.crumb}>{crumb}</div>, slots.left) : null}
        {slots.right && right ? createPortal(right, slots.right) : null}
      </>
    );
  return (
    <header className={s.topbar}>
      <div className={s.crumb}>
        {brandLink ? (
          <Link to="/" className={s.brand}>
            <LogoLockup />
          </Link>
        ) : (
          <span className={s.brand}>
            <LogoLockup />
          </span>
        )}
        {brandLink && <SchoolTag />}
        {crumb}
      </div>
      {right}
    </header>
  );
}

export { EvidenceLine, FlagNotes } from "./Grounding";
