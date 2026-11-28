import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RecordingItem, Report, ReportItem, SessionListItem, Signal, Verdict } from "@/domain/types";
import type { Adjust } from "@/domain/basis";
import { verdictMeta } from "@/domain/verdict";
import { recordsPhotos } from "@/domain/examMode";
import { reviewNeighbors } from "@/domain/desk";
import { hasRecordings } from "@/domain/recordingTimeline";
import { useApi } from "@/services/ServicesContext";
import { AnchorView, Button, ButtonLink, Crumbs, ErrorState, Kbd, LoadError, PageSkeleton, TopBar } from "@/shared/ui";
import { CheckIcon, ChevronDownIcon } from "@/shared/ui/icons";
import { useFlash, useHotkeys, useMediaQuery, usePrefersReducedMotion } from "@/shared/lib/hooks";
import { formatDateTime } from "@/shared/lib/time";
import { cx } from "@/shared/lib/cx";
import { VerdictMark } from "@/shared/ui/VerdictMark";
import { QuestionHead } from "./components/QuestionDetail";
import { EvidencePanel } from "./components/EvidencePanel";
import { RecordingPlayer, type RecordingJump } from "./components/RecordingPlayer";
import { StudentPager, type PagerDir, type PagerEdge } from "./components/StudentPager";
import { WhyCard } from "./components/WhyCard";
import { AnswerCard, EXPAND_BUTTON_ID, type RecordingState, type SeekRequest, type SignalDot } from "./components/AnswerCard";
import { SignalCard } from "./components/SignalCard";
import { JudgeBar } from "./components/JudgeBar";
import { buildClock, signalAt, type PlayMode } from "./model/answerClock";
import { Paper } from "@/features/paper/Paper";
import type { PaperMark } from "@/features/paper/marks";
import { useSubmissionBody } from "@/features/paper/useSubmissionBody";
import { reportQuery, usePrefetchStudent } from "./usePrefetchStudent";
import s from "./components/prof.module.css";
import a from "./components/answer.module.css";

/** 학생이 바뀐 순간: 어느 쪽에서 밀려 들어오는지. 처음 들어오거나 주소로 바로 오면 "none". */
type Enter = PagerDir | "none";
/** 들어오는 움직임(0.14초)과 이름 줄 강조(0.6초)가 끝난 뒤 "none"으로 돌린다. */
const ARRIVE_MS = 650;

/** 종이가 왼쪽에 놓이는 폭. `ReviewBody`와 미리 받기가 같은 조건을 쓴다. */
const WIDE_QUERY = "(min-width: 1181px)";

/** 돌아갈 곳. 과제로 들어온 응시는 그 과제의 학생 표, 과제 없이 만든 응시는 "모든 응시". */
interface Parent {
  /** 헤더에 글자로 적을 과제 제목. 과제 없이 만든 응시는 null. */
  title: string | null;
  to: string;
  backLabel: string;
}

interface Neighbors {
  prev: SessionListItem | null;
  next: SessionListItem | null;
  /** 지금 학생을 빼고, 같은 과제에서 판단이 남은 학생 수. 목록을 아직 못 읽었으면 null. */
  remaining: number | null;
  /** 같은 과제의 할 일 순서에서 지금 학생의 자리(1부터)와 학생 수. 모르면 둘 다 0. */
  position: number;
  total: number;
}

/**
 * 한 명씩 판단. 1·2·3으로 판단하고, J·K로 다음·이전 학생, ←·→로 질문을 옮긴다.
 *
 * 주소의 학생(`sessionId`)과 화면에 보여 주는 학생(`shownId`)을 따로 든다. 학생을 넘기면 그 학생의 리포트(넓은 화면은
 * 제출물까지)가 올 때까지 앞 학생을 그대로 두고 진행 줄만 보인다. 뼈대 화면은 처음 들어올 때만 쓴다.
 * 빠르게 여러 번 넘기면 마지막에 고른 학생만 보인다(중간 학생은 준비돼도 보여 주지 않는다).
 */
export function ReviewPage() {
  const { sessionId = "" } = useParams();
  const api = useApi();
  const wide = useMediaQuery(WIDE_QUERY);
  const target = useQuery(reportQuery(api, sessionId));
  const targetBody = useSubmissionBody(sessionId);
  const ready = target.isSuccess && (!wide || !targetBody.isPending);
  const [shown, setShown] = useState<string | null>(null);
  if (ready && shown !== sessionId) setShown(sessionId);
  const shownId = ready ? sessionId : shown;
  const report = useQuery(reportQuery(api, shownId ?? sessionId));
  const list = useQuery({ queryKey: ["sessions"], queryFn: () => api.listSessions() });

  const mine = list.data?.find((r) => r.id === sessionId);
  const assignmentId = report.data?.assignment_id ?? mine?.assignment_id ?? null;
  const asg = useQuery({ queryKey: ["assignment", assignmentId], queryFn: () => api.getAssignment(assignmentId!), enabled: Boolean(assignmentId), retry: false });
  const parent: Parent = assignmentId
    ? { title: asg.data?.title ?? "", to: `/?a=${encodeURIComponent(assignmentId)}`, backLabel: "학생 목록으로" }
    : { title: null, to: "/sessions", backLabel: "모든 응시로" };
  // 다음·이전 학생은 학생 표와 같은 할 일 순서로, 같은 과제 안에서 고른다.
  const neighbors = useMemo<Neighbors>(() => {
    const n = reviewNeighbors(list.data ?? [], sessionId);
    return { prev: n.prev, next: n.next, remaining: mine ? n.remaining : null, position: n.position, total: n.total };
  }, [list.data, sessionId, mine]);

  // 지금 학생이 뜨면 다음·이전 학생을 미리 받아 둔다(J·K를 누를 때 기다리지 않게).
  // 넘기는 방향: J(다음)는 오른쪽에서, K(이전)는 왼쪽에서 들어온다. 뒤로 가기 등으로 오면 움직이지 않는다.
  const navigate = useNavigate();
  const [move, setMove] = useState<{ to: string; dir: PagerDir } | null>(null);
  // 끝에서 더 넘기려 하면 버튼 아래에 1.5초 알린다(이동하지 않는다). 목록을 아직 못 읽었으면 알 수 없으니 말하지 않는다.
  const [edgeText, flashEdge] = useFlash(1500);
  const [edgeDir, setEdgeDir] = useState<PagerDir>("next");
  const edge = edgeText ? { dir: edgeDir, text: edgeText } : null;
  const go = (dir: PagerDir) => {
    const row = dir === "next" ? neighbors.next : neighbors.prev;
    if (!row) {
      if (neighbors.total === 0) return;
      setEdgeDir(dir);
      flashEdge(edgeMessage(dir, neighbors));
      return;
    }
    setMove({ to: row.id, dir });
    navigate(`/review/${row.id}`);
  };
  const enter: Enter = move && move.to === shownId ? move.dir : "none";

  const prefetch = usePrefetchStudent(wide);
  const nextId = neighbors.next?.id;
  const prevId = neighbors.prev?.id;
  useEffect(() => {
    if (!ready) return;
    if (nextId) prefetch(nextId);
    if (prevId) prefetch(prevId);
  }, [ready, nextId, prevId, prefetch]);

  if (target.isError) {
    // 아직 끝나지 않은 응시도 404가 아니라 거절로 온다: 무엇을 하면 되는지 말한다(앞 학생 화면 위에 덮지 않고 바꾼다)
    return (
      <div className={s.page}>
        <TopBar crumb={<ReviewCrumb parent={parent} />} />
        <LoadError error={target.error} onRetry={() => void target.refetch()} />
      </div>
    );
  }
  if (shownId === null || !report.data)
    return (
      <div className={s.page}>
        <TopBar />
        <PageSkeleton variant="split" label="학생 답변을 불러오는 중이에요" />
      </div>
    );
  if (report.data.items.length === 0)
    return (
      <div className={s.page}>
        <TopBar crumb={<ReviewCrumb parent={parent} />} />
        <ErrorState title="아직 볼 답변이 없어요" message="이 학생은 답한 질문이 없어요. 응시를 마치면 여기서 볼 수 있어요." action={<ButtonLink to={parent.to}>{parent.backLabel}</ButtonLink>} />
      </div>
    );
  const arrived = report.data;
  const placeText = shownId === sessionId && neighbors.total > 0 ? `, ${neighbors.total}명 중 ${neighbors.position}번째` : "";
  return (
    <>
      {/* 읽기 프로그램에 누구로 넘어갔는지 알린다. 학생이 바뀌어도 이 자리는 그대로 있어야 읽힌다. */}
      <p className="visually-hidden" role="status" aria-live="polite">
        {enter !== "none" ? `${enter === "next" ? "다음" : "이전"} 학생: ${arrived.student_name}${placeText}` : ""}
      </p>
      <ReviewBody key={shownId} report={arrived} neighbors={neighbors} parent={parent} onWarm={prefetch} onGo={go} enter={enter} edge={edge} loading={shownId !== sessionId} />
    </>
  );
}

/**
 * 끝에서 더 넘기려 할 때 알리는 말. 이전은 순서의 맨 앞에서만 없다. 다음은 판단이 남은 다른 학생이 없을 때 없다:
 * 순서의 맨 끝이면 "마지막 학생", 아니면(뒤 학생은 모두 판단 끝) 그 사실을 그대로 말한다.
 */
export function edgeMessage(dir: PagerDir, n: Pick<Neighbors, "position" | "total">): string {
  if (dir === "prev") return "첫 학생이에요";
  return n.position >= n.total ? "마지막 학생이에요" : "판단이 남은 다른 학생이 없어요";
}

const EXAM_MODE_LABEL: Record<Report["exam_mode"], string> = {
  pc_side_camera: "PC + 측면 휴대폰",
  voice_only: "음성만",
  classroom: "강의실에서 함께",
};

/** 판단 저장 한 번: 무엇을 바꿨는지(알림 문구용)와 서버에 보낼 본문. */
interface JudgeVars {
  questionId: string;
  note: { verdict: Verdict | null; adjust: Adjust; comment: string | null };
  what: "verdict" | "adjust" | "comment";
}

function ReviewBody({
  report,
  neighbors,
  parent,
  onWarm,
  onGo,
  enter,
  edge,
  loading,
}: {
  report: Report;
  neighbors: Neighbors;
  parent: Parent;
  onWarm: (sessionId: string) => void;
  onGo: (dir: PagerDir) => void;
  /** 이 학생으로 넘어온 방향. 처음 그릴 때만 읽는다. */
  enter: Enter;
  /** 끝에서 더 넘기려 할 때의 알림("마지막 학생이에요"). */
  edge: PagerEdge | null;
  /** 다음 학생을 받는 중: 이 학생을 그대로 두고 헤더 아래 진행 줄만 보인다. */
  loading: boolean;
}) {
  const api = useApi();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const items = useMemo(() => [...report.items].sort((a, b) => a.order - b.order), [report.items]);
  const [params] = useSearchParams();
  const [idx, setIdx] = useState(() => {
    const asked = params.get("q");
    const at = asked ? items.findIndex((i) => i.question_id === asked) : -1;
    return at >= 0 ? at : Math.max(0, items.findIndex((i) => !i.professor_verdict));
  });
  const item = items[idx]!;
  // 넘어온 순간 처음 열린 질문은 패널째 밀려 들어오므로, 질문 패널의 제자리 나타나기를 겹쳐 쓰지 않는다(data-still).
  // 이 표시는 그 요소가 사라질 때까지 두어야 한다: 떼는 순간 나타나기가 뒤늦게 다시 걸린다.
  const [arrivedAt] = useState(() => (enter === "none" ? null : item.question_id));
  const { prev, next } = neighbors;

  // 넘어온 순간에만: 방향대로 밀려 들어오고 이름 줄이 잠깐 강조된다. 끝나면 지운다(영상을 닫아 종이가 다시 그려질 때 또 밀려 들어오지 않게).
  const [arrive, setArrive] = useState(enter);
  useEffect(() => {
    if (arrive === "none") return;
    const t = window.setTimeout(() => setArrive("none"), ARRIVE_MS);
    return () => window.clearTimeout(t);
    // 처음 그릴 때 한 번만 읽는다
  }, []);

  // ── 판단 저장: 판단·조정·한마디를 한 요청(judgeWithNote)으로 보낸다 ──
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedMsg, flashSaved] = useFlash(2000);
  const reportKey = ["report", report.session_id];
  const judge = useMutation({
    // 같은 학생의 판단 저장은 순서대로 보낸다(빠르게 바꿔도 마지막 선택이 서버에 남게).
    scope: { id: `judge-${report.session_id}` },
    mutationFn: (v: JudgeVars) => api.judgeWithNote(report.session_id, v.questionId, v.note),
    onMutate: async ({ questionId, note }) => {
      setSaveError(null);
      await qc.cancelQueries({ queryKey: reportKey });
      const before = qc.getQueryData<Report>(reportKey);
      qc.setQueryData<Report>(reportKey, (r) =>
        r
          ? {
              ...r,
              items: r.items.map((i) =>
                i.question_id === questionId
                  ? { ...i, professor_verdict: note.verdict, professor_adjust: note.verdict ? note.adjust : null, professor_comment: note.verdict ? note.comment : null }
                  : i,
              ),
            }
          : r,
      );
      return { before };
    },
    onSuccess: (_r, v) => {
      const order = items.find((i) => i.question_id === v.questionId)?.order ?? "";
      if (v.what === "comment") flashSaved(v.note.comment ? `질문 ${order} 한마디를 저장했어요` : `질문 ${order} 한마디를 지웠어요`);
      else if (v.what === "adjust") flashSaved(`질문 ${order} 조정을 저장했어요`);
      else flashSaved(v.note.verdict ? `질문 ${order} 판단을 저장했어요` : `질문 ${order} 판단을 지웠어요`);
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.before) qc.setQueryData(reportKey, ctx.before);
      setSaveError("판단을 저장하지 못했어요. 다시 눌러 주세요.");
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["report", report.session_id] });
      void qc.invalidateQueries({ queryKey: ["sessions"] });
    },
  });

  const check = useMutation({
    mutationFn: (status: "scheduled" | "done") => api.recordFaceCheck(report.session_id, status, ""),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["report", report.session_id] });
      void qc.invalidateQueries({ queryKey: ["sessions"] });
    },
  });

  // 한마디 초안: 질문마다 따로 든다. 판단 전에 적은 한마디는 판단을 고를 때 함께 저장된다.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draft = drafts[item.question_id] ?? item.professor_comment ?? "";
  const commentOf = (text: string) => text.trim() || null;
  const adjust: Adjust = item.professor_verdict ? (item.professor_adjust ?? 0) : 0;

  const lastPress = useRef(0);
  /** toggle=true(마우스): 같은 것을 다시 누르면 지운다. 키보드는 지우지 않는다(연타로 지워지는 사고 방지). */
  const decide = (verdict: Verdict, toggle = false) => {
    const now = performance.now();
    if (!toggle && now - lastPress.current < 300) return;
    lastPress.current = now;
    const chosen = toggle && item.professor_verdict === verdict ? null : verdict;
    if (chosen === item.professor_verdict) return;
    // 수준이 바뀌면 같은 수준 안의 조정은 "그대로"에서 다시 시작한다
    judge.mutate({ questionId: item.question_id, note: { verdict: chosen, adjust: 0, comment: chosen ? commentOf(draft) : null }, what: "verdict" });
  };
  const adjustBy = (delta: -1 | 1) => {
    const verdict = item.professor_verdict;
    if (!verdict) return;
    const to = Math.max(-1, Math.min(1, adjust + delta)) as Adjust;
    if (to === adjust) return;
    judge.mutate({ questionId: item.question_id, note: { verdict, adjust: to, comment: commentOf(draft) }, what: "adjust" });
  };
  const commitComment = () => {
    const verdict = item.professor_verdict;
    const text = commentOf(draft);
    if (!verdict || text === (item.professor_comment ?? null)) return;
    judge.mutate({ questionId: item.question_id, note: { verdict, adjust, comment: text }, what: "comment" });
  };

  // 입력 칸(한마디)에 포커스가 있으면 useHotkeys가 키를 넘기지 않는다
  useHotkeys({
    "1": () => decide("understood"),
    "2": () => decide("partial"),
    "3": () => decide("not_explained"),
    "-": () => adjustBy(-1),
    "+": () => adjustBy(1),
    "=": () => adjustBy(1),
    arrowright: () => setIdx((i) => Math.min(items.length - 1, i + 1)),
    arrowleft: () => setIdx((i) => Math.max(0, i - 1)),
    j: () => onGo("next"),
    k: () => onGo("prev"),
  });

  useEffect(() => {
    document.title = `${report.student_name} · 설명해봐`;
  }, [report.student_name]);

  // 넓은 화면에서는 학생이 낸 종이가 왼쪽에 놓인다: 깃발을 누르면 그 질문으로 간다.
  const body = useSubmissionBody(report.session_id);
  const wide = useMediaQuery(WIDE_QUERY);
  const reduced = usePrefersReducedMotion();
  const paper = wide ? body.data : undefined;
  const marks = useMemo<PaperMark[]>(
    () => items.map((i) => ({ id: i.question_id, order: i.order, anchor: i.anchor, tone: i.professor_verdict ?? i.verdict })),
    [items],
  );

  // ── 녹화: 녹화가 있는 응시는 판단 칸 안의 재생기에서 바로 보인다. 크게 보기는 종이 자리(좁은 화면은 글 사이)에 연다 ──
  const [videoGone, setVideoGone] = useState(false);
  const recAvailable = report.recordings_available && !videoGone;
  const rec = useQuery({
    queryKey: ["recordings", report.session_id],
    queryFn: () => api.getRecordings(report.session_id),
    enabled: recAvailable,
    retry: false,
    refetchInterval: (q) => (q.state.data?.items.some((i) => i.status === "processing" || i.status === "recording") ? 5000 : false),
  });
  const sources = useMemo<RecordingItem[]>(() => {
    const d = rec.data;
    if (!d || !hasRecordings(d.mode, d.items)) return [];
    const ok = d.items.filter((i) => i.url && (i.status === "ready" || i.status === "failed"));
    return [...ok].sort((x, y) => (x.source === "camera" ? -1 : y.source === "camera" ? 1 : 0));
  }, [rec.data]);
  const recording: RecordingState = !recAvailable
    ? "none"
    : rec.isPending || rec.data?.items.some((i) => i.status === "processing" || i.status === "recording")
      ? sources.length > 0
        ? "ready"
        : "loading"
      : rec.isError
        ? "error"
        : sources.length > 0
          ? "ready"
          : "none";
  const [picked, setPicked] = useState<PlayMode | null>(null);
  const mode: PlayMode = picked && (picked === "audio" || sources.some((x) => x.source === picked)) ? picked : (sources[0]?.source ?? "audio");
  const markers = rec.data?.markers ?? [];
  const durationMs = mode === "audio" ? null : (sources.find((x) => x.source === mode)?.duration_ms ?? null);
  const clock = useMemo(
    () => (mode !== "audio" ? buildClock(item, mode, markers, durationMs) : null) ?? buildClock(item, "audio")!,
    [item, mode, markers, durationMs],
  );
  const signalMs = (sg: Signal) => signalAt(clock, sg, markers, durationMs);
  const dots: SignalDot[] = item.signals.flatMap((sg, i) => {
    const ms = signalMs(sg);
    return ms === null ? [] : [{ key: `${sg.code}-${i}`, ms, label: sg.label_ko }];
  });

  // 인용·신호의 시각 칩 → 재생기가 그 자리로. 질문이 바뀌면 요청은 버린다.
  const playerRef = useRef<HTMLDivElement>(null);
  const [seek, setSeek] = useState<(SeekRequest & { questionId: string }) | null>(null);
  const onSeek = (ms: number, url?: string) => {
    setSeek((p) => ({ ms, nonce: (p?.nonce ?? 0) + 1, questionId: item.question_id, ...(url ? { url } : {}) }));
    playerRef.current?.scrollIntoView?.({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
  };

  const [bigOpen, setBigOpen] = useState(false);
  const [bigJump, setBigJump] = useState<RecordingJump | null>(null);
  const showBig = recAvailable && bigOpen;
  const big = showBig ? (
    <RecordingPlayer
      sessionId={report.session_id}
      placement={paper ? "over" : "inline"}
      jump={bigJump}
      onClose={() => {
        setBigOpen(false);
        // 닫으면 초점을 연 단추로 돌려준다
        document.getElementById(EXPAND_BUTTON_ID)?.focus({ preventScroll: true });
      }}
      onGone={() => {
        setVideoGone(true);
        setBigOpen(false);
        qc.setQueryData<Report>(reportKey, (r) => (r ? { ...r, recordings_available: false } : r));
      }}
    />
  ) : null;
  const expand = () => {
    setBigJump((j) => ({ questionId: item.question_id, nonce: (j?.nonce ?? 0) + 1 }));
    setBigOpen(true);
  };

  // 쪽 그림이 아직 안 왔으면 종이 크기의 빈 자리만 두고, 오면 나타나게 한다(다른 학생의 그림이 남아 보이지 않게).
  const reviewRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const offs: Array<() => void> = [];
    reviewRef.current?.querySelectorAll<HTMLImageElement>("[data-page] img").forEach((img) => {
      if (img.complete && img.naturalWidth > 0) return;
      img.setAttribute("data-loading", "");
      const done = () => img.removeAttribute("data-loading");
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", done, { once: true });
      offs.push(() => {
        img.removeEventListener("load", done);
        img.removeEventListener("error", done);
      });
    });
    return () => offs.forEach((off) => off());
  }, [paper, bigOpen]);

  // 학생을 넘겨 왔으면 종이를 맨 위에서 짚은 곳까지 미끄러뜨리지 않고, 처음부터 그 자리에 둔다.
  // 종이(Paper)는 짚은 곳이 이미 보이면 움직이지 않고 그 자리만 한 번 반짝인다. 자리 계산은 Paper의 glide와 같다.
  useLayoutEffect(() => {
    if (arrive === "none") return;
    const desk = reviewRef.current?.querySelector<HTMLElement>(`.${CSS.escape(s.reviewPaper!)}`);
    if (!desk || desk.scrollHeight <= desk.clientHeight) return;
    const boxes = Array.from(desk.querySelectorAll<HTMLElement>("[data-active]")).map((x) => x.getBoundingClientRect());
    if (boxes.length === 0) return;
    const view = desk.getBoundingClientRect();
    const top = Math.min(...boxes.map((b) => b.top));
    const height = Math.max(...boxes.map((b) => b.bottom)) - top;
    const startY = top - view.top + desk.scrollTop;
    desk.scrollTop = Math.max(0, height <= desk.clientHeight - 64 ? startY - (desk.clientHeight - height) / 2 : startY - desk.clientHeight * 0.12);
    // 처음 그릴 때 한 번만 읽는다
  }, []);

  // 질문을 옮기면 판단 칸 본문을 맨 위로 돌린다(앞 질문의 스크롤 자리가 남지 않게)
  const bodyRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [item.question_id]);

  const reviewedCount = items.filter((i) => i.professor_verdict).length;
  const allJudged = reviewedCount === items.length;
  const rerecords = items.flatMap((i) => i.turns).filter((t) => t.attempts.length > 1).length;
  const remaining = neighbors.remaining === null ? null : neighbors.remaining + (allJudged ? 0 : 1);

  return (
    <div className={cx(s.page, paper && s.pageFixed)}>
      <TopBar
        crumb={<ReviewCrumb parent={parent} remaining={remaining} />}
        right={
          <StudentPager
            prev={prev}
            next={next}
            position={neighbors.position}
            total={neighbors.total}
            onGo={onGo}
            onWarm={onWarm}
            edge={edge}
          />
        }
      />
      {loading && <div className={s.navLoading} role="progressbar" aria-label="학생을 불러오는 중이에요" />}
      <div ref={reviewRef} className={cx(s.review, paper && s.reviewWide, paper && a.wide)} data-enter={arrive}>
        {paper && big}
        {paper && !big && (
          <Paper
            className={s.reviewPaper}
            glide
            syntax
            spotlight
            body={paper}
            marks={marks}
            activeId={item.question_id}
            onSelect={(id) => setIdx(Math.max(0, items.findIndex((i) => i.question_id === id)))}
            byline={`${report.student_name} · ${report.submission.source_label}`}
            label={`${report.student_name}님이 낸 과제. 깃발을 누르면 그 질문으로 가요.`}
            flag={(m) => <ReviewFlag item={items.find((i) => i.question_id === m.id)!} />}
            flagState={(m) => (items.find((i) => i.question_id === m.id)?.professor_verdict ? "judged" : "ai")}
          />
        )}
        <section className={s.panel}>
          <div ref={bodyRef} className={cx(s.panelBody, paper && a.body)} tabIndex={paper ? 0 : undefined} aria-label={paper ? "판단 근거" : undefined}>
            <header className={s.student}>
              <h1 className={s.name}>{report.student_name}</h1>
              <p className={s.meta}>
                {formatDateTime(report.completed_at)} 응시 끝 · {EXAM_MODE_LABEL[report.exam_mode]}
                {rerecords > 0 ? ` · 다시 녹음 ${rerecords}번` : ""}
              </p>
              <p className={s.progress}>
                판단{" "}
                <b>
                  {reviewedCount}/{items.length}
                </b>
              </p>
            </header>

            {!paper && big}

            {report.integrity.needs_check && <CheckBand report={report} pending={check.isPending} onMark={(status) => check.mutate(status)} />}

            <div className={s.qtabs} role="tablist" aria-label="질문" onKeyDown={(e) => arrowTabs(e, items.length, idx, setIdx)}>
              {items.map((it, i) => (
                <QuestionTab key={it.question_id} item={it} on={i === idx} onClick={() => setIdx(i)} />
              ))}
            </div>

            {/* 위에서 아래로 한 줄기: 무엇을 물었나 → AI 제안과 이유 → 학생의 답(영상·문답) → 확인 신호 → (아래) 내 판단 */}
            <div key={item.question_id} role="tabpanel" id="question-panel" aria-label={`질문 ${item.order}`} className={cx(s.qSwap, a.question)} data-still={arrivedAt === item.question_id ? "" : undefined}>
              <QuestionHead item={item} withQuote={!paper} />
              {/* 종이가 옆에 없을 때(좁은 화면)만: 질문이 짚은 곳을 조각으로 보여 준다. */}
              {!paper && <AnchorView className={s.source} anchor={item.anchor} sessionId={report.session_id} />}
              <WhyCard item={item} clock={clock} onSeek={onSeek} />
              <AnswerCard
                item={item}
                clock={clock}
                mode={mode}
                sources={sources}
                recording={recording}
                onMode={setPicked}
                seek={seek && seek.questionId === item.question_id ? seek : null}
                onSeek={onSeek}
                dots={dots}
                suspended={showBig}
                onExpand={recording === "ready" ? expand : undefined}
                playerRef={playerRef}
              />
              <SignalCard signals={item.signals} at={signalMs} onSeek={onSeek}>
                {/* 사진은 PC + 측면 휴대폰 응시에만 있다. 음성만·강의실 응시는 신호가 있어도 사진 보기를 내지 않는다. */}
                {recordsPhotos(report.exam_mode) && <EvidencePanel key={item.question_id} sessionId={report.session_id} questionId={item.question_id} />}
              </SignalCard>
            </div>
          </div>

          <JudgeBar
            item={item}
            adjust={adjust}
            comment={draft}
            commentPending={!item.professor_verdict && draft.trim() !== ""}
            saved={savedMsg}
            error={saveError}
            disclaimer={report.disclaimer}
            onDecide={(v) => decide(v, true)}
            onAdjust={adjustBy}
            onComment={(text) => setDrafts((d) => ({ ...d, [item.question_id]: text }))}
            onCommentCommit={commitComment}
            next={
              allJudged &&
              (next ? (
                <Button size="sm" className={a.next} onClick={() => onGo("next")}>
                  다음 학생 · {next.student_name} <Kbd>J</Kbd>
                </Button>
              ) : (
                <Button size="sm" className={a.next} onClick={() => navigate(parent.to)}>
                  {parent.backLabel}
                </Button>
              ))
            }
          />
        </section>
      </div>
    </div>
  );
}

/** 헤더 왼쪽: 과제 제목(글자)과 그 과제에서 판단이 남은 학생 수. 뒤로 가기("학생 목록")는 틀이 그린다. */
function ReviewCrumb({ parent, remaining = null }: { parent: Parent; remaining?: number | null }) {
  return (
    <>
      {parent.title === null ? (
        <Crumbs items={[{ label: "모든 응시", to: parent.to }]} />
      ) : (
        <span className={s.crumbTitle} aria-current="page">
          {parent.title}
        </span>
      )}
      {remaining !== null && <span>판단 남음 {remaining}명</span>}
    </>
  );
}

/** 탭 줄에서 ←·→로 옆 탭을 고른다(포커스도 함께 옮긴다). */
function arrowTabs(e: KeyboardEvent<HTMLDivElement>, count: number, at: number, go: (index: number) => void) {
  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
  const to = Math.max(0, Math.min(count - 1, at + (e.key === "ArrowRight" ? 1 : -1)));
  e.preventDefault();
  if (to === at) return;
  go(to);
  e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[to]?.focus();
}

/** 관찰된 사실이 있다는 주황 점. 글자는 읽기 프로그램과 title에만 둔다. */
function FactDot({ count }: { count: number }) {
  return (
    <i className={s.factDot} title={`관찰된 사실 ${count}가지`}>
      <span className="visually-hidden">관찰된 사실 {count}가지</span>
    </i>
  );
}

/**
 * 대면 확인 권장: 한 줄 띠. "보기"를 누르면 관찰된 사실을 모두 펼친다.
 * 사실만 적고, 결론은 "대면 확인 권장"까지. 이 패널의 주 행동은 판단이라 버튼은 테두리만 둔다.
 */
function CheckBand({ report, pending, onMark }: { report: Report; pending: boolean; onMark: (status: "scheduled" | "done") => void }) {
  const [open, setOpen] = useState(false);
  const reasons = report.integrity.reasons;
  const extra = report.session_signals;
  const status = report.face_check?.status;
  return (
    <div className={s.checkBand} role="note">
      <div className={s.bandLine}>
        <p>
          <b>{report.integrity.label ?? "대면 확인 권장"}</b>
          {reasons.length > 0 && <span>관찰된 사실 {reasons.length}가지</span>}
        </p>
        {reasons.length + extra.length > 0 && (
          <button type="button" className={s.bandMore} aria-expanded={open} aria-controls="check-facts" onClick={() => setOpen((v) => !v)}>
            {open ? "접기" : "보기"}
            <ChevronDownIcon />
          </button>
        )}
        {status === "done" ? (
          <span className={s.bandDone}>
            <CheckIcon />
            대면 확인 끝
          </span>
        ) : (
          <Button size="sm" variant="outline" className={s.bandBtn} disabled={pending} onClick={() => onMark(status === "scheduled" ? "done" : "scheduled")}>
            {status === "scheduled" ? "대면 확인 끝으로 표시" : "대면 확인 예정으로 표시"}
          </Button>
        )}
      </div>
      {open && (
        <div id="check-facts" className={s.bandFacts}>
          {reasons.length > 0 && (
            <ul className={s.bandReasons}>
              {reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          )}
          {extra.length > 0 && (
            <ul className={s.sig}>
              {extra.map((sg, i) => (
                <li key={`${sg.code}-${i}`}>
                  <b>{sg.label_ko}</b>
                  {sg.detail_ko}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** 질문 고르기 한 칸: 질문 번호 + 상태 하나(교수 판단이면 채운 막대와 판정 글자, 아니면 윤곽 막대와 "AI 제안"). */
function QuestionTab({ item, on, onClick }: { item: ReportItem; on: boolean; onClick: () => void }) {
  const mine = item.professor_verdict;
  return (
    <button type="button" role="tab" aria-selected={on} aria-controls="question-panel" tabIndex={on ? 0 : -1} className={cx(s.qtab, on && s.qtabOn)} onClick={onClick}>
      <b>질문 {item.order}</b>
      {mine ? (
        <span className={s.qState} data-tone={mine}>
          <VerdictMark verdict={mine} size={11} />
          <span className="visually-hidden">교수 판단 </span>
          <span className={s.qStateText}>{verdictMeta(mine).label}</span>
        </span>
      ) : (
        <span className={cx(s.qState, s.qStateAi)} data-tone={item.verdict} title={`AI 제안 · ${verdictMeta(item.verdict).label}`}>
          <VerdictMark verdict={item.verdict} size={11} outline />
          <span className={s.qStateText}>AI 제안</span>
          <span className="visually-hidden"> {verdictMeta(item.verdict).label}</span>
        </span>
      )}
      {item.signals.length > 0 && <FactDot count={item.signals.length} />}
    </button>
  );
}

/** 종이 옆 깃발: 채운 막대 = 교수 판단, 윤곽 막대 = AI 제안. 관찰된 사실이 있으면 주황 점. */
function ReviewFlag({ item }: { item: ReportItem }) {
  const mine = item.professor_verdict;
  const v = verdictMeta(mine ?? item.verdict);
  return (
    <>
      <span>
        <VerdictMark verdict={v.value} size={11} outline={!mine} /> {v.label}
      </span>
      <small>
        {mine ? "교수 판단" : "AI 제안"}
        {item.signals.length > 0 && <FactDot count={item.signals.length} />}
      </small>
    </>
  );
}
