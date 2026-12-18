import { describe, expect, it } from "vitest";
import { toAiLevel } from "./aiLevel";

describe("toAiLevel", () => {
  it("keeps known levels", () => {
    expect(toAiLevel("beginner")).toBe("beginner");
    expect(toAiLevel("intermediate")).toBe("intermediate");
    expect(toAiLevel("advanced")).toBe("advanced");
  });

  it("falls back to intermediate for anything else", () => {
    expect(toAiLevel(null)).toBe("intermediate");
    expect(toAiLevel("expert")).toBe("intermediate");
    expect(toAiLevel(3)).toBe("intermediate");
  });
});
