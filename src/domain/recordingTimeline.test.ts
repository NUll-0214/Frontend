import { describe, expect, it } from "vitest";
import type { RecordingItem, RecordingMarker } from "./types";
import {
  activeRowIndex,
  adjacentOffsetMs,
  formatClock,
  hasRecordings,
  markerOffsetMs,
  questionOffsetMs,
  switchSourceMs,
  tickPercent,
  timelineRows,
} from "./recordingTimeline";

const marker = (at_ms: number, over: Partial<RecordingMarker> = {}): RecordingMarker => ({
  at_ms,
  source_offset_ms: { camera: at_ms },
  kind: "question",
  question_id: null,
  turn_id: null,
  label: `지점 ${at_ms}`,
  detail: null,
  ...over,
});

const item = (source: "camera" | "screen", over: Partial<RecordingItem> = {}): RecordingItem => ({
  source,
  status: "ready",
  mime: "video/webm",
  duration_ms: 60_000,
  size_bytes: 1000,
  started_at: "2026-11-26T10:00:00Z",
  url: `/api/sessions/s1/recordings/${source}/media`,
  ...over,
});

describe("formatClock — 시각 표기", () => {
  it("12초는 0:12, 1분 5초는 1:05", () => {
    expect(formatClock(12_000)).toBe("0:12");
    expect(formatClock(65_400)).toBe("1:05");
  });

  it("초는 내림하고 음수는 0:00", () => {
    expect(formatClock(12_999)).toBe("0:12");
    expect(formatClock(-500)).toBe("0:00");
  });

  it("한 시간이 넘으면 1:02:03", () => {
    expect(formatClock(3_723_000)).toBe("1:02:03");
  });
});

describe("markerOffsetMs — 지점의 그 영상 위치", () => {
  it("그 영상의 source_offset_ms를 그대로 쓴다(at_ms가 아니다)", () => {
    const m = marker(20_000, { source_offset_ms: { camera: 12_000, screen: 9_000 } });
    expect(markerOffsetMs(m, "camera", 60_000)).toBe(12_000);
    expect(markerOffsetMs(m, "screen", 60_000)).toBe(9_000);
  });

  it("그 영상에 값이 없거나 음수이거나 영상 길이를 1초 넘게 넘으면 null(범위 밖)", () => {
    expect(markerOffsetMs(marker(5_000, { source_offset_ms: { camera: 5_000 } }), "screen", 60_000)).toBeNull();
    expect(markerOffsetMs(marker(5_000, { source_offset_ms: { camera: -1 } }), "camera", 60_000)).toBeNull();
    expect(markerOffsetMs(marker(5_000, { source_offset_ms: { camera: 61_001 } }), "camera", 60_000)).toBeNull();
  });

  it("영상 끝을 1초 이내로 넘는 값은 영상 끝으로 맞춘다(서버 값: 위치 408400, 길이 408390)", () => {
    expect(markerOffsetMs(marker(408_400, { kind: "complete" }), "camera", 408_390)).toBe(408_390);
    expect(markerOffsetMs(marker(5_000, { source_offset_ms: { camera: 60_001 } }), "camera", 60_000)).toBe(60_000);
    expect(markerOffsetMs(marker(5_000, { source_offset_ms: { camera: 61_000 } }), "camera", 60_000)).toBe(60_000);
    // 영상 끝과 같은 값은 그대로
    expect(markerOffsetMs(marker(5_000, { source_offset_ms: { camera: 60_000 } }), "camera", 60_000)).toBe(60_000);
  });

  it("영상 끝에 맞춘 지점은 목록에서 갈 수 있는 줄이 되고 눈금은 맨 끝에 놓인다", () => {
    const rows = timelineRows([marker(408_400, { kind: "complete" })], "camera", 408_390);
    expect(rows[0]!.offsetMs).toBe(408_390);
    expect(tickPercent(rows[0]!.offsetMs!, 408_390)).toBe(100);
  });

  it("영상 길이를 모르면 음수만 걸러 낸다", () => {
    expect(markerOffsetMs(marker(5_000, { source_offset_ms: { camera: 999_000 } }), "camera", null)).toBe(999_000);
    expect(markerOffsetMs(marker(5_000, { source_offset_ms: { camera: -10 } }), "camera", null)).toBeNull();
  });

  it("영상의 끝과 같은 위치는 범위 안이다", () => {
    expect(markerOffsetMs(marker(60_000), "camera", 60_000)).toBe(60_000);
  });
});

describe("timelineRows — 지점 목록", () => {
  it("at_ms 시간순으로 놓고, 범위 밖 지점은 빼지 않고 위치만 null로 둔다", () => {
    const rows = timelineRows([marker(30_000), marker(70_000), marker(10_000), marker(20_000, { source_offset_ms: { screen: 1_000 } })], "camera", 60_000);
    expect(rows.map((r) => r.marker.at_ms)).toEqual([10_000, 20_000, 30_000, 70_000]);
    expect(rows.map((r) => r.offsetMs)).toEqual([10_000, null, 30_000, null]);
  });

  it("같은 시각이면 서버가 준 순서를 지키고, key는 서로 다르다", () => {
    const rows = timelineRows([marker(10_000, { label: "가" }), marker(10_000, { label: "나" })], "camera", 60_000);
    expect(rows.map((r) => r.marker.label)).toEqual(["가", "나"]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(2);
  });
});

describe("tickPercent — 눈금 위치", () => {
  it("위치 / 영상 길이의 백분율", () => {
    expect(tickPercent(15_000, 60_000)).toBe(25);
    expect(tickPercent(0, 60_000)).toBe(0);
    expect(tickPercent(60_000, 60_000)).toBe(100);
  });

  it("영상 길이를 모르거나 0이면 눈금을 그리지 않는다", () => {
    expect(tickPercent(15_000, null)).toBeNull();
    expect(tickPercent(15_000, 0)).toBeNull();
  });
});

describe("activeRowIndex — 지금 위치의 줄", () => {
  const rows = timelineRows([marker(10_000), marker(20_000, { source_offset_ms: {} }), marker(30_000), marker(50_000)], "camera", 60_000);

  it("첫 지점 전이면 강조할 줄이 없다", () => {
    expect(activeRowIndex(rows, 9_999)).toBe(-1);
  });

  it("지나온 지점 가운데 가장 뒤의 줄", () => {
    expect(activeRowIndex(rows, 10_000)).toBe(0);
    expect(activeRowIndex(rows, 29_999)).toBe(0);
    expect(activeRowIndex(rows, 30_000)).toBe(2);
    expect(activeRowIndex(rows, 59_000)).toBe(3);
  });

  it("영상에 없는 지점은 강조하지 않는다", () => {
    expect(activeRowIndex(rows, 25_000)).toBe(0);
  });

  it("같은 위치의 지점이 둘이면 뒤의 줄", () => {
    const same = timelineRows([marker(10_000), marker(10_000)], "camera", 60_000);
    expect(activeRowIndex(same, 12_000)).toBe(1);
  });
});

describe("adjacentOffsetMs — [ ] 앞·뒤 지점", () => {
  const rows = timelineRows([marker(10_000), marker(30_000), marker(50_000), marker(99_000)], "camera", 60_000);

  it("]는 지금보다 뒤의 첫 지점, 더 없으면 null", () => {
    expect(adjacentOffsetMs(rows, 0, 1)).toBe(10_000);
    expect(adjacentOffsetMs(rows, 10_000, 1)).toBe(30_000);
    expect(adjacentOffsetMs(rows, 50_000, 1)).toBeNull();
  });

  it("[는 지점에서 조금 지났으면 그 지점의 처음, 막 도착했으면 그 앞 지점", () => {
    expect(adjacentOffsetMs(rows, 40_000, -1)).toBe(30_000);
    expect(adjacentOffsetMs(rows, 30_500, -1)).toBe(10_000);
  });

  it("첫 지점 바로 뒤에서 [는 첫 지점, 첫 지점 전이면 null", () => {
    expect(adjacentOffsetMs(rows, 10_400, -1)).toBe(10_000);
    expect(adjacentOffsetMs(rows, 3_000, -1)).toBeNull();
  });
});

describe("questionOffsetMs — 이 질문 부분 보기", () => {
  const markers = [
    marker(5_000, { kind: "signal", question_id: "q2", label: "신호" }),
    marker(40_000, { kind: "follow_up", question_id: "q2" }),
    marker(30_000, { kind: "question", question_id: "q2" }),
    marker(10_000, { kind: "question", question_id: "q1" }),
  ];

  it("그 질문의 첫 question 지점(꼬리질문·신호는 아니다)", () => {
    expect(questionOffsetMs(markers, "camera", "q2", 60_000)).toBe(30_000);
    expect(questionOffsetMs(markers, "camera", "q1", 60_000)).toBe(10_000);
  });

  it("그 질문의 지점이 없거나 영상 밖이면 null", () => {
    expect(questionOffsetMs(markers, "camera", "q9", 60_000)).toBeNull();
    expect(questionOffsetMs(markers, "screen", "q2", 60_000)).toBeNull();
    expect(questionOffsetMs(markers, "camera", "q2", 20_000)).toBeNull();
  });
});

describe("switchSourceMs — 탭을 바꿀 때 같은 시각 맞추기", () => {
  const items = [item("camera"), item("screen", { duration_ms: 50_000, started_at: "2026-11-26T10:00:04Z" })];
  // 화면 녹화는 카메라보다 4초 늦게 시작했다
  const markers = [
    marker(10_000, { source_offset_ms: { camera: 10_000, screen: 6_000 } }),
    marker(30_000, { source_offset_ms: { camera: 30_000, screen: 26_100 } }),
  ];

  it("가장 가까운 앞 지점의 새 영상 위치 + 그 지점에서 흐른 시간", () => {
    expect(switchSourceMs(markers, items, "camera", "screen", 15_000)).toBe(11_000);
    expect(switchSourceMs(markers, items, "camera", "screen", 32_000)).toBe(28_100);
    expect(switchSourceMs(markers, items, "screen", "camera", 11_000)).toBe(15_000);
  });

  it("앞 지점이 없으면 두 영상에 모두 있는 첫 지점으로 맞춘다", () => {
    expect(switchSourceMs(markers, items, "camera", "screen", 7_000)).toBe(3_000);
  });

  it("새 영상이 아직 시작하지 않은 시각이면 0, 끝난 뒤면 영상의 끝", () => {
    expect(switchSourceMs(markers, items, "camera", "screen", 1_000)).toBe(0);
    expect(switchSourceMs(markers, items, "camera", "screen", 59_000)).toBe(50_000);
  });

  it("한쪽 영상에만 있는 지점은 기준으로 쓰지 않는다", () => {
    const partial = [marker(12_000, { source_offset_ms: { camera: 12_000 } }), ...markers];
    expect(switchSourceMs(partial, items, "camera", "screen", 15_000)).toBe(11_000);
  });

  it("두 영상에 함께 있는 지점이 없으면 녹화를 시작한 시각의 차이로 맞춘다", () => {
    expect(switchSourceMs([], items, "camera", "screen", 15_000)).toBe(11_000);
    expect(switchSourceMs([], items, "screen", "camera", 11_000)).toBe(15_000);
  });

  it("같은 영상이면 그대로", () => {
    expect(switchSourceMs(markers, items, "camera", "camera", 15_000)).toBe(15_000);
  });
});

describe("hasRecordings — 재생기를 보여 줄지", () => {
  it("전체 녹화이고 영상이 하나라도 있을 때만", () => {
    expect(hasRecordings("full", [item("camera")])).toBe(true);
    expect(hasRecordings("full", [])).toBe(false);
    expect(hasRecordings("evidence", [item("camera")])).toBe(false);
  });
});
