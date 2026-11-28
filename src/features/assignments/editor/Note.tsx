import s from "./wizard.module.css";

/** 칸 아래 한 문장(공용 Field의 오류 문장과 같은 모양). 없으면 아무것도 그리지 않는다. */
export function Note({ text }: { text: string | null }) {
  return text ? <small className={s.note}>{text}</small> : null;
}
