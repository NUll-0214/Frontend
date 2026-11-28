import { createContext, useContext, type ReactNode } from "react";
import type { ExplainApi } from "./api/ExplainApi";
import { HttpExplainApi } from "./api/HttpExplainApi";
import { HandoverApi } from "./api/HandoverApi";
import {
  MediaRecorderAudioRecorder,
  MediaRecorderChunkRecorder,
  WebAudioVoiceTracker,
  canRecordVideo,
  openCamera,
  openMicrophone,
  openRecordingCamera,
  openScreenShare,
} from "./media/browserMedia";
import type { AudioRecorder, ChunkRecorder, ChunkRecorderKind, FrameSource, KeywordSpotter, VoiceActivityTracker } from "./media/ports";
import { NoopKeywordSpotter, WebSpeechKeywordSpotter } from "./speech/keywordSpotter";
import { WebSpeechSpeaker, WebSpeechTranscriber, type LiveTranscriber, type Speaker } from "./speech/liveSpeech";
import { HtmlAudioQuestionSpeaker, SILENT_QUESTION_SPEAKER, type QuestionSpeaker } from "./speech/questionSpeech";

/** 조립 루트. 화면은 이 인터페이스만 알고, 구체 구현은 여기서 한 번만 고른다. */
export interface Services {
  api: ExplainApi;
  handoverApi: HandoverApi;
  media: {
    openMicrophone(): Promise<MediaStream>;
    createRecorder(stream: MediaStream): AudioRecorder;
    createVoiceTracker(stream: MediaStream): VoiceActivityTracker;
    openScreenShare(): Promise<{ source: FrameSource; surface: string }>;
    openCamera(facing: "user" | "environment"): Promise<FrameSource>;
    /** 전체 녹화(과제에서 켠 경우만): 녹화할 수 있는 브라우저인지, 카메라+목소리 스트림, 조각 녹화기. */
    canRecordVideo(): boolean;
    openRecordingCamera(): Promise<MediaStream>;
    createChunkRecorder(stream: MediaStream, kind: ChunkRecorderKind): ChunkRecorder;
  };
  createKeywordSpotter(): KeywordSpotter;
  /** 실시간 대화(가르치기)용: 말을 글자로, 글자를 말로 */
  createTranscriber(): LiveTranscriber;
  createSpeaker(): Speaker;
  /** 면접관이 질문을 읽어 주는 소리(서버가 만든 MP3). 응시 내내 하나를 쓴다. 없으면 글로만 진행한다. */
  questionSpeaker?: QuestionSpeaker;
}

export function createBrowserServices(): Services {
  const api = new HttpExplainApi(import.meta.env.VITE_API_BASE ?? "");
  const handoverApi = new HandoverApi(import.meta.env.VITE_API_BASE ?? "");
  return {
    api,
    handoverApi,
    media: {
      openMicrophone,
      createRecorder: (s) => new MediaRecorderAudioRecorder(s),
      createVoiceTracker: (s) => new WebAudioVoiceTracker(s),
      openScreenShare,
      openCamera,
      canRecordVideo,
      openRecordingCamera,
      createChunkRecorder: (s, kind) => new MediaRecorderChunkRecorder(s, kind),
    },
    createKeywordSpotter: () => {
      const s = new WebSpeechKeywordSpotter();
      return s.supported ? s : new NoopKeywordSpotter();
    },
    createTranscriber: () => new WebSpeechTranscriber(),
    createSpeaker: () => new WebSpeechSpeaker(),
    questionSpeaker: new HtmlAudioQuestionSpeaker((url) => api.assetUrl(url)),
  };
}

const Ctx = createContext<Services | null>(null);

export function ServicesProvider({ services, children }: { services: Services; children: ReactNode }) {
  return <Ctx.Provider value={services}>{children}</Ctx.Provider>;
}

export function useServices(): Services {
  const s = useContext(Ctx);
  if (!s) throw new Error("ServicesProvider 밖에서 useServices를 호출했습니다");
  return s;
}

export function useApi() {
  return useServices().api;
}

export function useHandoverApi() {
  return useServices().handoverApi;
}

/** 질문을 읽어 주는 소리. 조립에 없으면(테스트 등) 아무 소리도 내지 않는 것을 준다 — 화면은 글로만 진행한다. */
export function useQuestionSpeaker(): QuestionSpeaker {
  return useServices().questionSpeaker ?? SILENT_QUESTION_SPEAKER;
}
