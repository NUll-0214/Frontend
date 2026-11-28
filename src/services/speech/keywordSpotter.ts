import type { KeywordSpotter } from "@/services/media/ports";

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
};

function recognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as (new () => SpeechRecognitionLike) | null;
}

export function normalizeForMatch(s: string) {
  return s.toLowerCase().replace(/\s+/g, "");
}

/**
 * 브라우저 음성 인식으로 용어만 찾는다. 서버를 거치지 않으므로 지연이 거의 없다.
 * 끼어들기 문장은 질문을 만들 때 서버가 미리 만들어 두므로, 여기서는 "들렸는지"만 판단한다.
 */
export class WebSpeechKeywordSpotter implements KeywordSpotter {
  private rec: SpeechRecognitionLike | null = null;
  private running = false;
  readonly supported = recognitionCtor() !== null;

  start(terms: string[], onHit: (term: string) => void) {
    const Ctor = recognitionCtor();
    if (!Ctor || terms.length === 0) return;
    const wanted = terms.map((t) => ({ t, n: normalizeForMatch(t) })).filter((x) => x.n.length > 0);
    const rec = new Ctor();
    rec.lang = "ko-KR";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const text = normalizeForMatch(e.results[i]?.[0]?.transcript ?? "");
        const hit = wanted.find((w) => text.includes(w.n));
        if (hit) {
          onHit(hit.t);
          return;
        }
      }
    };
    // 크롬은 몇 초 침묵하면 스스로 끝나므로, 멈추라고 하기 전까지 다시 켠다.
    rec.onend = () => {
      if (this.running) {
        try {
          rec.start();
        } catch {
          /* 이미 켜져 있으면 무시 */
        }
      }
    };
    rec.onerror = () => undefined;
    this.rec = rec;
    this.running = true;
    try {
      rec.start();
    } catch {
      this.running = false;
    }
  }

  stop() {
    this.running = false;
    try {
      this.rec?.stop();
    } catch {
      /* 무시 */
    }
    this.rec = null;
  }
}

export class NoopKeywordSpotter implements KeywordSpotter {
  readonly supported = false;
  start() {}
  stop() {}
}
