import type { Question, Session, Turn } from "@/domain/types";

export function turn(id: string, over: Partial<Turn> = {}): Turn {
  return { id, kind: "main", prompt: `${id} 질문`, time_limit_sec: 90, status: "pending", attempts_used: 0, transcript: null, ...over };
}

export function question(id: string, order: number, over: Partial<Question> = {}): Question {
  return {
    id,
    order,
    prompt: `질문 ${order}`,
    topic: `주제 ${order}`,
    intent: "의도",
    anchor: {
      kind: "code",
      path: "main.py",
      line_start: 40,
      line_end: 45,
      highlight_line: 42,
      label: "42행",
      snippet_lines: [{ number: 42, text: "    freq = {}" }],
    },
    status: "pending",
    turns: [turn(`${id}-t1`)],
    current_turn_id: `${id}-t1`,
    rerecords_left: 1,
    rerecordable_turn_id: null,
    tap_task: {
      prompt: "줄을 누르세요",
      time_limit_sec: 20,
      choice_kind: "line",
      choices: [{ id: "44", label: "44행", text: "freq[w] = ...", page: null, box: null }],
      done: false,
    },
    interjections: [],
    goal_index: null,
    goal: null,
    lens: null,
    review: { flags: [], approved: true },
    evidence: [],
    edits: [],
    ...over,
  };
}

export function session(over: Partial<Session> = {}): Session {
  return {
    id: "s1",
    assignment_id: null,
    student_name: "김민준",
    status: "in_progress",
    preview: false,
    mode: "demo",
    exam_mode: "voice_only",
    scenario: null,
    created_at: "2026-11-26T06:00:00Z",
    submission: { title: "단어 빈도 세기", source_kind: "sample", source_label: "예시", material: "code" },
    rules: {
      main_time_limit_sec: 90,
      follow_up_time_limit_sec: 60,
      max_rerecords_per_question: 1,
      min_follow_ups: 1,
      max_follow_ups: 2,
      tap_time_limit_sec: 20,
    },
    channels: {
      screen: { status: "missing", required: false, last_seen_at: null },
      webcam: { status: "missing", required: false, last_seen_at: null },
      side_camera: { status: "missing", required: false, last_seen_at: null },
      screen_surface: null,
      last_seen_at: null,
    },
    typed_answers_allowed: true,
    progress: { done: 0, total: 2 },
    current_question_id: "q1",
    current_turn_id: "q1-t1",
    can_complete: false,
    questions: [question("q1", 1), question("q2", 2)],
    recording: { mode: "evidence", sources: [], retention_days: 30 },
    recording_consent_at: null,
    ...over,
  };
}
