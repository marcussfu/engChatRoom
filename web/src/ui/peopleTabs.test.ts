import { describe, expect, it } from "vitest";
import type { PlayerProfile } from "../engine/profile";
import type { DmMsg } from "../net/types";
import {
  addPending,
  bareProfile,
  closeTab,
  failPending,
  markAllGone,
  markGone,
  MAX_DM_LINES,
  openTab,
  receiveDm,
  totalUnread,
} from "./peopleTabs";

const bob: PlayerProfile = { ...bareProfile("bob", "Bob"), color: "#0090ff", place: "坐在桌 3" };
const cat: PlayerProfile = bareProfile("cat", "Cat");
const fromBob = (body: string): DmMsg => ({ t: "dm", id: "bob", name: "Bob", to: "me", body, ts: 1 });
const echoToBob = (body: string): DmMsg => ({ t: "dm", id: "me", name: "Me", to: "bob", body, ts: 9 });
const profileOf = (id: string) => (id === "bob" ? bob : null);

describe("people tabs", () => {
  it("opens one tab per person, in click order, and refreshes on a re-click", () => {
    let t = openTab([], bob);
    t = openTab(t, cat);
    t = openTab(t, { ...bob, place: "走動中" });
    expect(t.map((x) => x.id)).toEqual(["bob", "cat"]);
    expect(t[0].profile.place).toBe("走動中");
    expect(closeTab(t, "bob").map((x) => x.id)).toEqual(["cat"]);
  });

  it("creates a tab for a new sender from their profile and counts it unread", () => {
    const t = receiveDm([], fromBob("hi"), "me", null, profileOf);
    expect(t).toHaveLength(1);
    expect(t[0].profile).toBe(bob);
    expect(t[0].lines).toEqual([{ fromMe: false, text: "hi", ts: 1, state: "sent" }]);
    expect(totalUnread(t)).toBe(1);
  });

  it("falls back to the name in the message for an unknown sender", () => {
    const m: DmMsg = { t: "dm", id: "zed", name: "Zed", to: "me", body: "yo", ts: 1 };
    expect(receiveDm([], m, "me", null, profileOf)[0].profile.name).toBe("Zed");
  });

  it("doesn't count a message unread while its tab is on screen", () => {
    expect(receiveDm([], fromBob("hi"), "me", "bob", profileOf)[0].unread).toBe(0);
  });

  it("confirms a pending message when its echo arrives", () => {
    let t = addPending(openTab([], bob), "bob", "hey", 5);
    expect(t[0].lines[0].state).toBe("pending");
    t = receiveDm(t, echoToBob("hey"), "me", null, profileOf);
    expect(t[0].lines).toEqual([{ fromMe: true, text: "hey", ts: 9, state: "sent" }]);
    expect(t[0].unread).toBe(0);
  });

  it("marks a message failed when no echo comes", () => {
    let t = addPending(openTab([], bob), "bob", "a", 5);
    t = addPending(t, "bob", "b", 6);
    t = failPending(t, "bob", 5);
    expect(t[0].lines.map((l) => l.state)).toEqual(["failed", "pending"]);
    t = failPending(t, "bob"); // an error reply fails everything still pending
    expect(t[0].lines.map((l) => l.state)).toEqual(["failed", "failed"]);
    // A late failure for an already-confirmed message changes nothing.
    const sent = receiveDm(addPending(openTab([], bob), "bob", "c", 7), echoToBob("c"), "me", null, profileOf);
    expect(failPending(sent, "bob", 7)).toEqual(sent);
  });

  it("ignores error replies (they carry no sender)", () => {
    const err: DmMsg = { t: "dm", to: "bob", error: "that person has left" };
    expect(receiveDm([], err, "me", null, profileOf)).toEqual([]);
  });

  it("caps a conversation's history", () => {
    let t = openTab([], bob);
    for (let i = 0; i < MAX_DM_LINES + 5; i++) t = receiveDm(t, fromBob(String(i)), "me", "bob", profileOf);
    expect(t[0].lines).toHaveLength(MAX_DM_LINES);
    expect(t[0].lines[0].text).toBe("5");
  });

  it("marks people gone, one or all", () => {
    let t = openTab(openTab([], bob), cat);
    t = markGone(t, "bob");
    expect(t.map((x) => x.gone)).toEqual([true, false]);
    expect(markAllGone(t).every((x) => x.gone)).toBe(true);
    expect(markGone(t, "nobody")).toBe(t);
  });
});
