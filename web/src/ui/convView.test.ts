import { describe, expect, it } from "vitest";
import { sameView, viewedPerson } from "./convView";

describe("sameView", () => {
  it("compares kinds, and ids for private chats", () => {
    expect(sameView({ kind: "room" }, { kind: "room" })).toBe(true);
    expect(sameView({ kind: "ai" }, { kind: "room" })).toBe(false);
    expect(sameView({ kind: "person", id: "a" }, { kind: "person", id: "a" })).toBe(true);
    expect(sameView({ kind: "person", id: "a" }, { kind: "person", id: "b" })).toBe(false);
    expect(sameView(null, null)).toBe(true);
    expect(sameView(null, { kind: "room" })).toBe(false);
  });
});

describe("viewedPerson", () => {
  it("is the id of an open private chat only", () => {
    expect(viewedPerson({ kind: "person", id: "a" })).toBe("a");
    expect(viewedPerson({ kind: "room" })).toBeNull();
    expect(viewedPerson(null)).toBeNull();
  });
});
