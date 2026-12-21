import { describe, expect, it } from "vitest";
import { clampToRects, DOOR_HALF_W, insideAny, ROOM_HALF_X, SPAWN, walkableRects } from "./layout";

const rects = walkableRects(0.47); // avatar radius + margin, as LocalPlayer uses

describe("walkable layout", () => {
  it("spawn is on the walkway, outside the room", () => {
    expect(insideAny(rects, SPAWN.x, SPAWN.z)).toBe(true);
    expect(SPAWN.x).toBeGreaterThan(ROOM_HALF_X);
  });

  it("the doorway connects the room and the walkway", () => {
    // Walk along z = 0 from inside the room to the spawn: never off the floor.
    for (let x = 10; x <= SPAWN.x; x += 0.1) {
      expect(insideAny(rects, x, 0), `x=${x.toFixed(1)}`).toBe(true);
    }
  });

  it("the wall beside the door blocks", () => {
    expect(insideAny(rects, ROOM_HALF_X, DOOR_HALF_W + 1)).toBe(false);
    const p = clampToRects(rects, ROOM_HALF_X + 0.5, 5); // trying to walk through the wall
    expect(insideAny(rects, p.x, p.z)).toBe(true);
    expect(Math.abs(p.x - ROOM_HALF_X) > 0.3 || Math.abs(p.z) < DOOR_HALF_W).toBe(true);
  });

  it("clamping leaves points that are already inside alone", () => {
    expect(clampToRects(rects, 0, 0)).toEqual({ x: 0, z: 0 });
    expect(clampToRects(rects, 20, 1)).toEqual({ x: 20, z: 1 });
  });

  it("clamps a point past the room's far wall back inside", () => {
    const p = clampToRects(rects, -20, 0);
    expect(p.x).toBeCloseTo(-ROOM_HALF_X + 0.47);
    expect(p.z).toBe(0);
  });
});
