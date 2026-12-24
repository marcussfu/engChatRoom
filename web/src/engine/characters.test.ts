import { describe, expect, it } from "vitest";
import { PLAYER_CHARACTERS, characterFor } from "./characters";

describe("characterFor", () => {
  it("gives an id the same character every time (so every client agrees)", () => {
    expect(characterFor("97234ea7f17c")).toBe(characterFor("97234ea7f17c"));
    expect(PLAYER_CHARACTERS).toContain(characterFor("97234ea7f17c"));
  });

  it("spreads ids over the characters", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 400; i++) seen.add(characterFor(Math.floor(Math.random() * 2 ** 48).toString(16)));
    expect(seen.size).toBe(PLAYER_CHARACTERS.length);
  });
});
