/** 가르치기 한 판의 계획. 실제 서비스에서는 서버가 제출물을 읽고 만들어 준다(지금은 예시 한 편). */

export interface Sentence {
  id: string;
  text: string;
}

export interface Paragraph {
  id: string;
  sentences: Sentence[];
}

/** 학생이 말로 설명해야 하는 개념 하나. triggers 중 하나가 들리면 "들었다"로 친다. */
export interface Concept {
  id: string;
  triggers: string[];
  /** 설명되면 잉크가 진해질 문장들 */
  lights: string[];
  /** 쫑이가 여백에 받아 적을 말 */
  note: string;
  /** 끝내 듣지 못했을 때 빈칸에 남길 말 */
  blankNote: string;
}

interface StepBase {
  id: string;
  /** 쫑이가 소리 내어 하는 말 */
  ask: string;
  /** 필기가 붙을 문단 */
  row: string;
  timeLimitSec: number;
}

/** 학생에게 설명을 청하는 단계 */
export interface ExplainStep extends StepBase {
  kind: "explain";
  /** 형광펜으로 짚을 문장 */
  anchor: string;
  concepts: Concept[];
}

/**
 * 쫑이가 알아들은 대로 되묻는 단계. 맞게 되묻기도 하고 일부러 틀리게 되묻기도 한다.
 * (항상 틀리면 "아니"만 하면 통과되므로 섞는다)
 */
export interface CheckStep extends StepBase {
  kind: "check";
  isWrong: boolean;
  /** 쫑이가 알아들은 내용(여백 메모) */
  note: string;
  /** 틀린 되묻기를 학생이 바로잡았을 때 고쳐 적을 말 */
  fixedNote?: string;
  /** 학생이 "아니"라고 할 때 나올 법한 말 */
  denyTriggers: string[];
  lights: string[];
}

export type TeachStep = ExplainStep | CheckStep;

export interface TeachPlan {
  course: string;
  title: string;
  student: string;
  pageLabel: string;
  heading: string;
  paragraphs: Paragraph[];
  steps: TeachStep[];
}

export const DENY_WORDS = ["아니", "아닌", "아냐", "아뇨", "틀렸", "그게아니", "정도가아니"];
export const AGREE_WORDS = ["네", "예", "맞", "응", "그렇", "그럼요", "그쵸"];
export const GIVE_UP_WORDS = ["모르겠", "잘모르", "기억이안", "생각이안"];

/** 예시: 간호학과 사례 보고서 3쪽 */
export const NURSING_PLAN: TeachPlan = {
  course: "성인간호학 실습 Ⅱ",
  title: "간호과정 사례 보고서",
  student: "김하늘",
  pageLabel: "3쪽",
  heading: "Ⅲ. 간호진단 및 우선순위",
  paragraphs: [
    { id: "p1", sentences: [{ id: "s0", text: "수술 후 2일째 대상자의 주관적·객관적 자료를 종합하여 두 가지 간호진단을 도출하였다." }] },
    {
      id: "p2",
      sentences: [
        { id: "s1", text: "우선순위는 ① 수술 부위 절개와 관련된 급성 통증, ② 침습적 처치와 관련된 감염 위험으로 정하였다." },
        { id: "s2", text: "급성 통증은 대상자가 직접 호소하고 있는 실제 문제이며(NRS 7점)," },
        { id: "s3", text: "감염 위험은 아직 발생하지 않은 잠재적 문제이기 때문이다." },
      ],
    },
    { id: "p3", sentences: [{ id: "s4", text: "감염 위험의 근거로는 정맥 카테터와 배액관의 유지, 수술 부위 삼출물에 대한 지속적 관찰 필요성을 들 수 있다." }] },
    { id: "p4", sentences: [{ id: "s5", text: "이에 따라 통증 조절을 위한 중재를 우선 계획하고, 감염 예방을 위한 무균술과 활력징후 관찰을 병행하기로 하였다." }] },
  ],
  steps: [
    {
      kind: "explain",
      id: "why-first",
      ask: "여기 3쪽이요! 왜 통증이 감염 위험보다 먼저예요? 저한테 설명해 주세요.",
      row: "p2",
      anchor: "s1",
      timeLimitSec: 30,
      concepts: [
        {
          id: "actual-problem",
          triggers: ["실제", "호소", "직접", "아프다고", "7점", "지금있는", "통증점수"],
          lights: ["s2"],
          note: "지금 있는 문제가 먼저!",
          blankNote: "왜 통증이 먼저…?",
        },
      ],
    },
    {
      kind: "check",
      id: "most-painful",
      ask: "아하! 그럼 제일 아픈 게 1순위라는 거죠? 제가 맞게 이해했어요?",
      row: "p2",
      isWrong: true,
      note: "제일 아픈 게 1순위?",
      fixedNote: "아픈 정도 ✕  실제냐 위험이냐 ○",
      denyTriggers: DENY_WORDS,
      lights: [],
      timeLimitSec: 25,
    },
    {
      kind: "check",
      id: "not-yet",
      ask: "아, 감염은 아직 안 생긴 일이라서 두 번째인 거군요. 맞아요?",
      row: "p2",
      isWrong: false,
      note: "감염은 아직 안 생긴 일 → 두 번째",
      denyTriggers: DENY_WORDS,
      lights: ["s3"],
      timeLimitSec: 20,
    },
    {
      kind: "explain",
      id: "infection-basis",
      ask: "이제 알겠어요! 그럼 감염 위험은 뭘 보고 알았어요?",
      row: "p3",
      anchor: "s4",
      timeLimitSec: 25,
      concepts: [
        {
          id: "lines-and-drain",
          triggers: ["카테터", "배액관", "삼출물", "주사", "수액", "관이"],
          lights: ["s4"],
          note: "몸에 관이 들어가 있어서!",
          blankNote: "감염 위험은 뭘 보고…?",
        },
      ],
    },
  ],
};

/** 대본 모드에서 학생 역할이 하는 말 */
export const NURSING_SCRIPT: Record<string, string> = {
  "why-first": "어… 환자분이 직접 아프다고 하셨고, 통증 점수가 7점이었거든요. 지금 실제로 있는 문제라서 먼저 봤어요.",
  "most-painful": "아니, 아픈 정도가 기준이 아니라… 지금 실제로 있는 문제냐, 생길 수 있는 문제냐예요.",
  "not-yet": "네, 맞아요. 감염은 아직 안 생겼으니까요.",
  "infection-basis": "음… 그건… 수술을 했으니까… 잘 모르겠어요.",
};
