/** 전임자 화면 (시작 설정 → 오늘의 질문 → 인수인계서). #4·#5·#6이 여기에 붙는다. */
import { useParams } from "react-router";

export function HandoverPage() {
  const { handoverId } = useParams<{ handoverId: string }>();
  return <div data-page="handover" data-id={handoverId} />;
}
