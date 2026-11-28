import type { ReactNode } from "react";

// 교수 화면에서 쓰는 선 그림(16px, 글자색을 따른다). 모두 장식이라 화면 읽기 프로그램에는 숨긴다.

function Icon({ children, size = 16 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
    >
      {children}
    </svg>
  );
}

export const ChevronDownIcon = () => (
  <Icon>
    <path d="M4 6l4 4 4-4" />
  </Icon>
);

export const CheckIcon = () => (
  <Icon>
    <path d="M3.5 8.5l3 3 6-7" />
  </Icon>
);

export const PlusIcon = () => (
  <Icon>
    <path d="M8 3.5v9M3.5 8h9" />
  </Icon>
);

export const SearchIcon = () => (
  <Icon>
    <circle cx="7" cy="7" r="4.25" />
    <path d="M10.2 10.2L13.5 13.5" />
  </Icon>
);

export const MenuIcon = () => (
  <Icon size={18}>
    <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />
  </Icon>
);

export const ArrowRightIcon = () => (
  <Icon>
    <path d="M3 8h10M9 4l4 4-4 4" />
  </Icon>
);

// ── 사이드바 메뉴 ──
export const HomeIcon = () => (
  <Icon>
    <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" />
    <rect x="9" y="2.5" width="4.5" height="4.5" rx="1" />
    <rect x="2.5" y="9" width="4.5" height="4.5" rx="1" />
    <rect x="9" y="9" width="4.5" height="4.5" rx="1" />
  </Icon>
);

export const JudgeIcon = () => (
  <Icon>
    <rect x="3" y="2.8" width="10" height="11" rx="1.6" />
    <path d="M6 2.8V2h4v.8M5.8 8.6l1.6 1.6 2.9-3.2" />
  </Icon>
);

export const PersonCheckIcon = () => (
  <Icon>
    <circle cx="6.2" cy="5.2" r="2.4" />
    <path d="M2 13c.4-2.3 2-3.6 4.2-3.6 1 0 1.9.3 2.6.8M10.2 11.4l1.4 1.4 2.6-3" />
  </Icon>
);

export const LiveIcon = () => (
  <Icon>
    <path d="M1.8 8h2.6l1.6-4 2.6 8 1.6-4h4" />
  </Icon>
);

export const ChecklistIcon = () => (
  <Icon>
    <path d="M2.4 4.2l1 1 1.8-2M2.4 9l1 1 1.8-2M7.6 4.4h6M7.6 9.2h6M2.6 13h10.8" />
  </Icon>
);

/** 과목 추가: 폴더 + 더하기(과목이 사이드바의 폴더라서). */
export const FolderPlusIcon = () => (
  <Icon>
    <path d="M2 4.2c0-.6.4-1 1-1h3l1.4 1.6H13c.6 0 1 .4 1 1v6.4c0 .6-.4 1-1 1H3c-.6 0-1-.4-1-1z" />
    <path d="M8 7.2v3.6M6.2 9h3.6" />
  </Icon>
);

export const DocIcon = () => (
  <Icon>
    <path d="M4 1.8h5.2L12.4 5v8.4a.8.8 0 0 1-.8.8H4a.8.8 0 0 1-.8-.8V2.6a.8.8 0 0 1 .8-.8zM9 1.8V5.2h3.4M5.6 8.4h4.8M5.6 11h4.8" />
  </Icon>
);

export const BackIcon = () => (
  <Icon>
    <path d="M8.5 3.5L4 8l4.5 4.5M13 3.5L8.5 8l4.5 4.5" />
  </Icon>
);

/** 설정: 조절 막대 두 줄(해 모양의 톱니는 밝기 전환처럼 보여서 쓰지 않는다). */
export const GearIcon = () => (
  <Icon>
    <path d="M2.5 5h5M11.5 5h2M2.5 11h2M8.5 11h5" />
    <circle cx="9.5" cy="5" r="1.9" />
    <circle cx="6.5" cy="11" r="1.9" />
  </Icon>
);

export const CloseIcon = () => (
  <Icon>
    <path d="M4 4l8 8M12 4l-8 8" />
  </Icon>
);

export const LogoutIcon = () => (
  <Icon>
    <path d="M6.2 2.6H3.6a.9.9 0 0 0-.9.9v9a.9.9 0 0 0 .9.9h2.6M10.2 5.2L13 8l-2.8 2.8M13 8H6.4" />
  </Icon>
);

export const ChevronRightIcon = () => (
  <Icon>
    <path d="M6 3.5l4.5 4.5L6 12.5" />
  </Icon>
);

export const PlayIcon = () => (
  <Icon>
    <path d="M5 3.5v9l7-4.5z" fill="currentColor" />
  </Icon>
);

export const StopIcon = () => (
  <Icon>
    <rect x="4" y="4" width="8" height="8" rx="1.5" fill="currentColor" />
  </Icon>
);
