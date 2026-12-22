import { describe, expect, it } from "vitest";
import { FADED_ALPHA, segmentHitsBox, stepAlpha, type Box3 } from "./wallFade";

// The east wall's north piece, roughly as environment.ts builds it.
const wallE: Box3 = { minX: 13.85, maxX: 14.15, minY: 0, maxY: 6, minZ: 1.3, maxZ: 10.15 };
const head = { x: 10, y: 1.5, z: 5 };

describe("segmentHitsBox", () => {
  it("a camera outside, behind the wall, is blocked", () => {
    expect(segmentHitsBox({ x: 20, y: 6, z: 5 }, head, wallE)).toBe(true);
  });

  it("a camera inside the room isn't", () => {
    expect(segmentHitsBox({ x: 4, y: 6, z: 5 }, head, wallE)).toBe(false);
  });

  it("looking over the wall's top isn't blocked", () => {
    expect(segmentHitsBox({ x: 18, y: 12, z: 5 }, { x: 15, y: 7, z: 5 }, wallE)).toBe(false);
  });

  it("looking through the doorway (beside the piece) isn't blocked", () => {
    expect(segmentHitsBox({ x: 20, y: 1.5, z: 0 }, { x: 10, y: 1.5, z: 0 }, wallE)).toBe(false);
  });

  it("handles a segment parallel to an axis", () => {
    expect(segmentHitsBox({ x: 14, y: 1, z: 0 }, { x: 14, y: 1, z: 5 }, wallE)).toBe(true);
    expect(segmentHitsBox({ x: 12, y: 1, z: 0 }, { x: 12, y: 1, z: 9 }, wallE)).toBe(false);
  });
});

describe("stepAlpha", () => {
  it("eases toward the target and then lands on it", () => {
    let a = 1;
    a = stepAlpha(a, FADED_ALPHA, 1 / 60);
    expect(a).toBeLessThan(1);
    expect(a).toBeGreaterThan(FADED_ALPHA);
    for (let i = 0; i < 120; i++) a = stepAlpha(a, FADED_ALPHA, 1 / 60);
    expect(a).toBe(FADED_ALPHA);
  });

  it("stays put at the target", () => {
    expect(stepAlpha(1, 1, 1 / 60)).toBe(1);
  });
});
