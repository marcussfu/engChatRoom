import { describe, expect, it } from "vitest";
import { wrapText } from "./textWrap";

// One unit per character keeps the expectations readable.
const len = (s: string) => s.length;

describe("wrapText", () => {
  it("keeps short text on one line", () => {
    expect(wrapText(len, "Hi there", 20, 3)).toEqual(["Hi there"]);
  });

  it("breaks between words at the width", () => {
    expect(wrapText(len, "one two three four", 9, 5)).toEqual(["one two", "three", "four"]);
  });

  it("caps the line count and marks the cut with an ellipsis", () => {
    expect(wrapText(len, "aa bb cc dd ee", 2, 2)).toEqual(["aa", "bb …"]);
  });

  it("gives an over-wide word its own line instead of splitting it", () => {
    expect(wrapText(len, "a supercalifragilistic b", 5, 5)).toEqual(["a", "supercalifragilistic", "b"]);
  });

  it("collapses extra whitespace and handles empty input", () => {
    expect(wrapText(len, "  hi   there  ", 20, 3)).toEqual(["hi there"]);
    expect(wrapText(len, "   ", 20, 3)).toEqual([]);
  });
});
