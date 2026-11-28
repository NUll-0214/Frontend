import { ApiError } from "@/services/api/ExplainApi";

/**
 * 화면을 처음 불러오다 실패했을 때 "무엇이 일어났고 무엇을 하면 되는지"를 한 문장으로.
 *
 * - missing: 주소에 해당하는 것이 서버에 없다(404) → 다시 시도는 소용없다. 교수는 현황으로, 학생은 받은 링크를 다시.
 * - retry: 연결·서버 문제 → 다시 시도.
 */
export type LoadErrorKind = "missing" | "retry";
export type Viewer = "professor" | "student";

export interface LoadErrorView {
  kind: LoadErrorKind;
  title: string;
  message: string;
}

export function loadErrorView(e: unknown, viewer: Viewer): LoadErrorView {
  if (e instanceof ApiError && e.isNotFound)
    return viewer === "student"
      ? { kind: "missing", title: "과제를 찾지 못했어요", message: "링크가 잘못됐을 수 있어요. 교수님께 받은 링크를 다시 열어 주세요." }
      : { kind: "missing", title: "찾을 수 없는 주소예요", message: "링크가 잘못됐거나 지워졌을 수 있어요. 현황에서 다시 골라 주세요." };
  if (e instanceof ApiError && e.code !== "network" && e.code !== "timeout" && e.status < 500 && e.status > 0)
    return { kind: "retry", title: "불러오지 못했어요", message: `${e.message} 잠시 뒤 다시 시도해 주세요.`.replace(/\s+/g, " ").trim() };
  if (e instanceof ApiError && (e.code === "timeout" || e.status >= 500))
    return { kind: "retry", title: "서버 응답이 늦어요", message: "잠깐 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요." };
  return { kind: "retry", title: "연결하지 못했어요", message: "인터넷 연결을 확인한 뒤 다시 시도해 주세요." };
}
