import { useEffect, useRef, useState } from "react";
import { formatDuration, formatScore, type ResultAnswer, type ResultItem, type StudentResult } from "@/domain/results";
import { VerdictMark } from "@/shared/ui/VerdictMark";
import { Zzong } from "@/shared/ui/Zzong";
import { cx } from "@/shared/lib/cx";
import s from "./results.module.css";

/**
 * 학생이 보는 결과. 학생 화면(`/s/:id/result`)과 교수의 미리 보기가 같은 컴포넌트를 쓴다.
 * 그리는 것은 교수가 판단하고 켠 것뿐이다. "AI", 확인 신호, 다른 학생 정보는 이 컴포넌트에 들어오지 않는다.
 * `ready`가 아니면 판정을 한 글자도 그리지 않는다(쫑이와 한 문장만).
 */
export function ResultView({
  result,
  preview = false,
  audioSrc = (path) => path,
}: {
  result: StudentResult;
  /** 교수 미리 보기: 제목 단계를 낮추고 녹음 단추를 끈다. */
  preview?: boolean;
  /** 응답의 `audio_url`을 `<audio>`가 열 주소로(학생 방식, 교수 토큰 없음). */
  audioSrc?: (path: string) => string;
}) {
  if (result.status !== "ready") return <ResultWaiting preview={preview} />;
  const H = preview ? "h3" : "h1";
  const { score } = result;
  return (
    <article className={s.result} aria-label="결과">
      <header className={s.top}>
        <p className={s.course}>{result.assignment.course}</p>
        <H className={s.title}>{result.assignment.title}</H>
        {score && (
          <p className={s.score}>
            <b>{formatScore(score.value)}</b>
            <span className={s.scoreMax}>/ {score.max}점</span>
            <span className={s.rank}>
              {score.total}명 중 {score.rank}등
            </span>
          </p>
        )}
        <p className={s.by}>
          <b>{professorTitle(result.professor_name)}이 확인했어요</b>
          {result.student_name} 님이 말로 설명한 것을 듣고 판단한 결과예요.
        </p>
      </header>
      <ol className={s.items}>
        {result.items.map((it) => (
          <ItemCard key={it.order} item={it} preview={preview} audioSrc={audioSrc} />
        ))}
      </ol>
      <p className={s.foot}>궁금한 점은 수업 시간에 교수님께 물어보세요.</p>
    </article>
  );
}

function ResultWaiting({ preview }: { preview: boolean }) {
  const H = preview ? "h3" : "h1";
  return (
    <div className={s.wait} role="status">
      <Zzong mood="idle" size="big" className={s.waitZz} />
      <H className={s.waitTitle}>교수님이 확인 중이에요</H>
      <p className={s.waitBody}>결과가 나오면 이 링크에서 볼 수 있어요. 나중에 다시 열어 주세요.</p>
    </div>
  );
}

function ItemCard({ item, preview, audioSrc }: { item: ResultItem; preview: boolean; audioSrc: (path: string) => string }) {
  const H = preview ? "h4" : "h2";
  const points = item.review_points?.filter((p) => p.trim()) ?? [];
  return (
    <li className={s.card} data-tone={item.verdict}>
      <div className={s.r1}>
        <b className={s.no} aria-hidden>
          {item.order}
        </b>
        <H className={s.ct}>{item.criterion_title}</H>
      </div>
      <span className={s.lvl}>
        <VerdictMark verdict={item.verdict} size={12} />
        {item.verdict_label_ko}
      </span>
      {item.comment && <p className={s.say}>{item.comment}</p>}
      {item.answers?.map((a) => <AnswerRow key={a.turn_id} answer={a} preview={preview} audioSrc={audioSrc} />)}
      {points.length > 0 && (
        <p className={s.again}>
          다시 볼 곳 <b>{points.join(" · ")}</b>
        </p>
      )}
    </li>
  );
}

function AnswerRow({ answer, preview, audioSrc }: { answer: ResultAnswer; preview: boolean; audioSrc: (path: string) => string }) {
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const src = !preview && answer.audio_url ? audioSrc(answer.audio_url) : null;
  const label = answer.kind === "follow_up" ? "꼬리질문 답 다시 듣기" : "내 답 다시 듣기";

  // 화면을 떠나면 소리도 멈춘다.
  useEffect(() => () => audio.current?.pause(), []);

  const toggle = () => {
    const el = audio.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => setPlaying(false));
    else el.pause();
  };

  return (
    <div className={s.answer}>
      <div className={s.mine}>
        <button type="button" className={cx(s.play, playing && s.playOn)} onClick={toggle} disabled={!src} aria-label={playing ? `${label} 멈추기` : label} />
        <span className={s.mineText}>
          <b>{label}</b> · {formatDuration(answer.duration_sec)}
        </span>
        <button type="button" className={s.more} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          받아쓴 글 {open ? "접기" : "보기"}
        </button>
        {src && <audio ref={audio} src={src} preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />}
      </div>
      {open && (
        <div className={s.transcript}>
          {answer.prompt && <p className={s.prompt}>받은 질문 · {answer.prompt}</p>}
          <p>{(answer.transcript ?? "").trim() || "받아쓴 글이 없어요."}</p>
        </div>
      )}
    </div>
  );
}

/** 프로필 이름에 이미 "교수"가 붙어 있으면("김지원 교수") 겹쳐 쓰지 않는다. 이름이 비면 "교수님". */
export function professorTitle(name: string): string {
  const bare = name.trim().replace(/\s*교수(님)?$/, "");
  return bare ? `${bare} 교수님` : "교수님";
}
