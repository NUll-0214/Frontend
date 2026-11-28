import { describe, expect, it } from "vitest";
import { NURSING_PLAN, NURSING_SCRIPT } from "./plan";
import { countsOf, createTeachState, startsWithAgreement, teachReducer, type TeachEvent, type TeachState } from "./teachMachine";

const run = (s: TeachState, ...events: TeachEvent[]) => events.reduce(teachReducer, s);
const said = (text: string): TeachEvent[] => [{ type: "SPOKEN" }, { type: "HEARD", text }, { type: "PAUSE" }];
const start = () => run(createTeachState(NURSING_PLAN), { type: "START" });

describe("teachMachine", () => {
  it("시작하면 쫑이가 먼저 묻고, 짚은 문장에 형광펜이 간다", () => {
    const s = start();
    expect(s.phase).toBe("speaking");
    expect(s.anchor).toBe("s1");
    expect(s.notes).toEqual([]);
  });

  it("개념이 들리면 받아 적고 그 문장의 잉크가 진해진다", () => {
    const s = run(start(), { type: "SPOKEN" }, { type: "HEARD", text: "환자분이 직접 아프다고 하셨어요" });
    expect(s.notes.map((n) => [n.kind, n.text])).toEqual([["taught", "지금 있는 문제가 먼저!"]]);
    expect(s.lit).toEqual(["s2"]);
    expect(s.phase).toBe("listening");
  });

  it("쫑이가 말하는 동안 들린 소리는 무시한다(자기 목소리를 듣지 않게)", () => {
    const s = run(start(), { type: "HEARD", text: "직접 호소" });
    expect(s.notes).toEqual([]);
  });

  it("설명이 끝나고 말이 멈추면 되묻기로 넘어가고, 되묻는 말이 여백에 적힌다", () => {
    const s = run(start(), ...said(NURSING_SCRIPT["why-first"]!));
    expect(s.stepIndex).toBe(1);
    expect(s.phase).toBe("speaking");
    expect(s.notes.at(-1)).toMatchObject({ kind: "check", status: "asked", text: "제일 아픈 게 1순위?" });
  });

  it("틀린 되묻기를 바로잡으면 고쳐 적는다", () => {
    const s = run(start(), ...said(NURSING_SCRIPT["why-first"]!), ...said(NURSING_SCRIPT["most-painful"]!));
    expect(s.notes.find((n) => n.id === "most-painful")).toMatchObject({ status: "corrected", fixedText: "아픈 정도 ✕  실제냐 위험이냐 ○" });
    expect(s.stepIndex).toBe(2);
  });

  it("틀린 되묻기에 그렇다고 하면 '바로잡지 않음'이라는 사실만 남긴다", () => {
    const s = run(start(), ...said(NURSING_SCRIPT["why-first"]!), ...said("네 맞아요"));
    const note = s.notes.find((n) => n.id === "most-painful");
    expect(note?.status).toBe("accepted");
    expect(note?.fixedText).toBeUndefined();
  });

  it("'네… 아니 그게 아니라'처럼 말을 고치면 바로잡은 것으로 본다", () => {
    const s = run(start(), ...said(NURSING_SCRIPT["why-first"]!), { type: "SPOKEN" }, { type: "HEARD", text: "네" }, { type: "HEARD", text: "네 아니 그게 아니라" });
    expect(s.notes.find((n) => n.id === "most-painful")?.status).toBe("corrected");
  });

  it("맞는 되묻기에는 그렇다고 해야 한다: 무조건 '아니'라고 하면 통하지 않는다", () => {
    const base = run(start(), ...said(NURSING_SCRIPT["why-first"]!), ...said(NURSING_SCRIPT["most-painful"]!));
    expect(run(base, ...said("네, 맞아요")).notes.find((n) => n.id === "not-yet")?.status).toBe("confirmed");
    const denied = run(base, ...said("아니요"));
    expect(denied.notes.find((n) => n.id === "not-yet")?.status).toBe("disputed");
    expect(denied.lit).not.toContain("s3");
  });

  it("'모르겠다'고 하고 멈추면 빈칸을 남기고 끝난다", () => {
    const s = run(
      start(),
      ...said(NURSING_SCRIPT["why-first"]!),
      ...said(NURSING_SCRIPT["most-painful"]!),
      ...said(NURSING_SCRIPT["not-yet"]!),
      ...said(NURSING_SCRIPT["infection-basis"]!),
    );
    expect(s.phase).toBe("done");
    expect(s.notes.at(-1)).toMatchObject({ kind: "blank", row: "p3" });
    expect(s.gaps).toEqual(["s4"]);
    expect(s.marked).toEqual(["s1", "s4"]);
    expect(countsOf(s)).toEqual({ taught: 3, corrected: 1, blanks: 1 });
  });

  it("아무 말도 못 한 채 시간이 지나면 빈칸으로 닫는다", () => {
    const s = run(start(), { type: "SPOKEN" }, { type: "TIMEOUT" });
    expect(s.notes[0]).toMatchObject({ kind: "blank", text: "왜 통증이 먼저…?" });
    expect(s.stepIndex).toBe(1);
  });

  it("아직 설명이 안 끝났으면 잠깐 멈춰도 기다린다(침묵은 생각하는 시간)", () => {
    const s = run(start(), { type: "SPOKEN" }, { type: "HEARD", text: "음 그러니까" }, { type: "PAUSE" });
    expect(s.stepIndex).toBe(0);
    expect(s.phase).toBe("listening");
  });

  it("말끝의 '네요'는 동의로 치지 않는다", () => {
    expect(startsWithAgreement("네 맞아요")).toBe(true);
    expect(startsWithAgreement("그건 좀 다른 거네요")).toBe(false);
  });
});
