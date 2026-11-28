import { createContext } from "react";

/**
 * 교수 화면 앱 틀(AppShell)의 헤더 자리. 틀 안에서 그려지는 화면은 자기 윗줄을 따로 그리지 않고
 * 이 자리로 보낸다(createPortal): left = 빵부스러기 또는 제목, right = 그 화면의 버튼("테스트" 앞).
 * 틀 밖(학생 화면 등)에서는 null이라 화면이 예전처럼 자기 윗줄을 그린다.
 */
export interface ShellSlots {
  left: HTMLElement | null;
  right: HTMLElement | null;
}

export const ShellSlotsContext = createContext<ShellSlots | null>(null);
