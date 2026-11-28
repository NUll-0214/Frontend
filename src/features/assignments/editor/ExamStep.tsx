import type { ReactNode } from "react";
import type { FieldError } from "@/domain/limits";
import type { ExamMode, RecordingMode, RecordingSetting, ReviewMode } from "@/domain/types";
import type { ExamPreset } from "@/domain/examPreset";
import { cx } from "@/shared/lib/cx";
import { RECORDING_LABELS, recordingNote } from "./fields";
import { retentionChoices, screenAllowed, screenOn, withRecordingMode, withRetention, withScreen } from "./recordingSetting";
import s from "./wizard.module.css";

/** 응시 방식 카드. "휴대폰 하나로"는 음성만 + 전체 녹화(카메라만)의 화면 이름이다(`@/domain/examPreset`). */
const EXAM_PRESETS: Array<{ value: ExamPreset; title: string; desc: string }> = [
  { value: "voice_only", title: "음성만", desc: "QR 하나로 바로 시작" },
  { value: "classroom", title: "강의실에서 함께", desc: "수업 중 모두 동시에" },
  { value: "pc_side_camera", title: "PC + 측면 휴대폰", desc: "원격 평가, 화면·카메라 기록" },
  { value: "phone_camera", title: "휴대폰 하나로", desc: "원격 평가, 전면 카메라로 얼굴·목소리 기록" },
];

const RECORDING_MODES: Array<{ value: RecordingMode; title: string }> = [
  { value: "evidence", title: "근거 사진만" },
  { value: "full", title: "전체 녹화" },
];

/**
 * 응시 방식에 따라 기록 방식이 정해져 있으면 그 값과, 고를 수 없는 쪽의 이유(이슈 #31: 선택이 말없이 바뀌지 않게).
 * - 음성만: 영상을 남기지 않는다(전체 녹화를 켜면 "휴대폰 하나로"가 되므로 여기서는 고를 수 없게 둔다).
 * - 휴대폰 하나로: 얼굴·목소리를 영상으로 남기는 방식이라 늘 전체 녹화다.
 */
export function lockedRecording(preset: ExamPreset): { mode: RecordingMode; why: string } | null {
  if (preset === "voice_only") return { mode: "evidence", why: "음성만은 영상을 남기지 않아요. 영상을 남기려면 '휴대폰 하나로'나 'PC + 측면 휴대폰'을 골라 주세요." };
  if (preset === "phone_camera") return { mode: "full", why: "휴대폰 하나로는 얼굴과 목소리를 영상으로 남기는 방식이에요." };
  return null;
}

const SCREEN_WHY = "화면 녹화는 'PC + 측면 휴대폰'에서만 돼요.";

const DEVICES: Record<ExamPreset, string> = {
  voice_only: "휴대폰 하나(QR로 들어와요)",
  classroom: "휴대폰 하나(강의실에서 다 함께)",
  pc_side_camera: "PC 한 대 + 옆에서 비추는 휴대폰",
  phone_camera: "휴대폰 하나(전면 카메라)",
};

/** 고른 결과 요약: 학생이 준비할 것 · 응시 순서 · 남는 기록 · 보관 기간. */
export function examSummary(preset: ExamPreset, reviewMode: ReviewMode, recording: RecordingSetting, examMode: ExamMode): Array<{ label: string; value: string }> {
  const full = recording.mode === "full";
  const kept = full
    ? `말한 답 + 응시 영상(카메라와 목소리${screenOn(recording, examMode) ? " · 화면" : ""})`
    : examMode === "pc_side_camera"
      ? "말한 답 + 근거 사진(화면·카메라)"
      : "말한 답(녹음)";
  return [
    { label: "학생이 준비할 것", value: DEVICES[preset] },
    { label: "응시 순서", value: reviewMode === "review" ? "제출 → 교수님 확인 → 응시" : "제출 → 응시" },
    { label: "남는 기록", value: kept },
    { label: "보관 기간", value: full ? `${recording.retention_days}일 뒤 자동으로 지워져요` : "영상을 남기지 않아요" },
  ];
}

/**
 * 응시 방식 단계(이슈 #31): ① 언제 응시하나요 ② 어디서 응시하나요 ③ 무엇을 남기나요를 차례로.
 * 고를 수 없는 것은 흐리게 두고 이유를 한 줄로 적는다. 옆(좁은 화면은 아래)에 고른 결과 요약.
 * 전체 녹화 옵션은 ③의 맨 아래에 펼쳐져서 위쪽 배치가 움직이지 않는다.
 */
export function ExamStep({
  reviewMode,
  onReviewMode,
  preset,
  onPreset,
  examMode,
  recording,
  onRecording,
  errors,
}: {
  reviewMode: ReviewMode;
  onReviewMode: (m: ReviewMode) => void;
  preset: ExamPreset;
  onPreset: (p: ExamPreset) => void;
  examMode: ExamMode;
  recording: RecordingSetting;
  onRecording: (update: (r: RecordingSetting) => RecordingSetting) => void;
  errors: ReadonlyMap<string, FieldError>;
}) {
  const locked = lockedRecording(preset);
  const canScreen = screenAllowed(examMode);
  return (
    <div className={s.examStep}>
      <div className={s.examQs}>
        <Question no={1} title="언제 응시하나요" sub="성적에 쓰는 평가라면 질문을 확인한 뒤 응시를 여는 게 좋아요.">
          <div className={s.modes}>
            <ModeCard on={reviewMode === "review"} onClick={() => onReviewMode("review")} title="검수 후 응시" desc="학생이 내면 질문이 준비되고, 교수님이 확인하면 응시가 열려요." flow={["학생 제출", "교수님 확인", "응시"]} badge="성적 평가에 추천" />
            <ModeCard on={reviewMode === "auto"} onClick={() => onReviewMode("auto")} title="바로 응시" desc="내자마자 시작해요. 질문은 정한 틀 안에서만 나가요." flow={["학생 제출", "응시"]} badge="연습·점검에 추천" />
          </div>
        </Question>

        <Question no={2} title="어디서 응시하나요">
          <div className={cx(s.exam, s.examFour)}>
            {EXAM_PRESETS.map((m) => (
              <button key={m.value} type="button" aria-pressed={preset === m.value} onClick={() => onPreset(m.value)}>
                <b>{m.title}</b>
                <small>{m.desc}</small>
              </button>
            ))}
          </div>
        </Question>

        <Question no={3} title="무엇을 남기나요">
          <p className={s.subLabel} id="recording-mode">
            {RECORDING_LABELS.mode}
          </p>
          <div className={s.exam} role="radiogroup" aria-labelledby="recording-mode" aria-invalid={recordingNote("mode", errors) ? true : undefined}>
            {RECORDING_MODES.map((m) => {
              const off = locked !== null && locked.mode !== m.value;
              return (
                <button
                  key={m.value}
                  type="button"
                  role="radio"
                  aria-checked={recording.mode === m.value}
                  aria-disabled={off || undefined}
                  aria-describedby={off ? "recording-locked" : undefined}
                  onClick={off ? undefined : () => onRecording((r) => withRecordingMode(r, m.value))}
                >
                  <b>{m.title}</b>
                </button>
              );
            })}
          </div>
          {locked && (
            <p className={s.lockWhy} id="recording-locked">
              {locked.why}
            </p>
          )}
          <RecordingNote text={recordingNote("mode", errors)} />
          {recording.mode === "full" && (
            <>
              <div className={s.exam} role="group" aria-label={RECORDING_LABELS.sources} aria-invalid={recordingNote("sources", errors) ? true : undefined}>
                {/* 카메라와 목소리는 전체 녹화에서 항상 켜져 있다(끌 수 없음) */}
                <button type="button" role="checkbox" aria-checked aria-disabled>
                  <b>카메라와 목소리</b>
                </button>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={screenOn(recording, examMode)}
                  aria-disabled={!canScreen || undefined}
                  aria-describedby={canScreen ? undefined : "screen-locked"}
                  data-off={!canScreen || undefined}
                  onClick={canScreen ? () => onRecording((r) => withScreen(r, !screenOn(r, examMode), examMode)) : undefined}
                >
                  <b>화면</b>
                </button>
              </div>
              {!canScreen && (
                <p className={s.lockWhy} id="screen-locked">
                  {SCREEN_WHY}
                </p>
              )}
              <RecordingNote text={recordingNote("sources", errors)} />
              <p className={s.subLabel} id="recording-retention">
                {RECORDING_LABELS.retention_days}
              </p>
              <div className={s.exam} role="radiogroup" aria-labelledby="recording-retention" aria-invalid={recordingNote("retention_days", errors) ? true : undefined}>
                {retentionChoices(recording.retention_days).map((days) => (
                  <button key={days} type="button" role="radio" aria-checked={recording.retention_days === days} onClick={() => onRecording((r) => withRetention(r, days))}>
                    <b>{days}일</b>
                  </button>
                ))}
              </div>
              <RecordingNote text={recordingNote("retention_days", errors)} />
              <p className={s.recordHint}>응시하는 동안 학생의 카메라와 목소리를 영상으로 남겨요. 학생에게 미리 알리고 동의를 받아요. 보관 기간이 지나면 자동으로 지워져요. 교수님만 볼 수 있어요.</p>
            </>
          )}
        </Question>
      </div>

      {/* 묻는 방식의 "학생에게는 이렇게 보여요"와 같은 자리·같은 모양 */}
      <figure className={cx(s.bpPreview, s.examSummary)} aria-label="고른 결과 요약">
        <figcaption>고른 결과</figcaption>
        <dl>
          {examSummary(preset, reviewMode, recording, examMode).map((row) => (
            <div key={row.label}>
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
      </figure>
    </div>
  );
}

function Question({ no, title, sub, children }: { no: number; title: string; sub?: string; children: ReactNode }) {
  return (
    <section className={s.examQ} aria-labelledby={`exam-q-${no}`}>
      <h2 id={`exam-q-${no}`} className={s.examQHead}>
        <span aria-hidden>{no}</span>
        {title}
      </h2>
      {sub && <p className={s.examQSub}>{sub}</p>}
      {children}
    </section>
  );
}

/** 기록 방식 묶음에서 서버가 막은 부분 아래의 한 문장(칸 아래 문장과 같은 모양). */
function RecordingNote({ text }: { text: string | null }) {
  return text ? <small className={s.note}>{text}</small> : null;
}

function ModeCard({ on, onClick, title, desc, flow, badge }: { on: boolean; onClick: () => void; title: string; desc: string; flow: string[]; badge: string }) {
  return (
    <button type="button" className={cx(s.mode, on && s.modeOn)} aria-pressed={on} onClick={onClick}>
      <em>{badge}</em>
      <b>{title}</b>
      <span className={s.flow} aria-hidden>
        {flow.map((f, i) => (
          <span key={f} className={cx(s.flowStep, f.includes("교수") && s.flowProf)}>
            {f}
            {i < flow.length - 1 && <i />}
          </span>
        ))}
      </span>
      <small>{desc}</small>
    </button>
  );
}
