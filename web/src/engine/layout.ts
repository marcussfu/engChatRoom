// Where people can walk (docs/PLAN.md 2026-12-21): the cafe room, a door in
// its east wall, and the entrance walkway outside it where everyone arrives
// (the rules guide stands there — see entrance.ts). Kept free of Babylon so
// movement clamping, the navmesh, and their tests share one definition.

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Inner half-size of the cafe room (the walls' inner faces). The realtime
 * server mirrors these (client.go roomHalfX/Z) — change both together. */
export const ROOM_HALF_X = 14;
export const ROOM_HALF_Z = 10;
export const WALL_T = 0.3;

/** The door opening in the east wall, centred on z = 0. */
export const DOOR_HALF_W = 1.3;
export const DOOR_H = 2.7;

/** The entrance walkway outside the door (its open floor, edge to edge). */
export const ENTRANCE: Rect = { minX: ROOM_HALF_X + WALL_T / 2, maxX: 26, minZ: -3, maxZ: 3 };

/** Where everyone arrives: the far end of the walkway, facing the door.
 * The realtime server mirrors this (client.go spawnX/spawnZ). */
export const SPAWN = { x: 23.5, z: 0 };

/** The open floor, as overlapping rectangles. The doorway reaches well past
 * the wall on both sides, so even after insetting (walkableRects) it still
 * overlaps the room and the walkway and the union stays connected. */
export const OPEN_FLOOR: Rect[] = [
  { minX: -ROOM_HALF_X, maxX: ROOM_HALF_X, minZ: -ROOM_HALF_Z, maxZ: ROOM_HALF_Z },
  { minX: ROOM_HALF_X - 1.5, maxX: ROOM_HALF_X + 2, minZ: -DOOR_HALF_W, maxZ: DOOR_HALF_W },
  ENTRANCE,
];

/** OPEN_FLOOR shrunk by `inset` on every side — e.g. by an avatar's radius
 * plus a margin, to get where its centre may go. */
export function walkableRects(inset: number): Rect[] {
  return OPEN_FLOOR.map((r) => ({
    minX: r.minX + inset,
    maxX: r.maxX - inset,
    minZ: r.minZ + inset,
    maxZ: r.maxZ - inset,
  }));
}

export function insideAny(rects: Rect[], x: number, z: number): boolean {
  return rects.some((r) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ);
}

/** (x, z) if it's inside one of rects, else the nearest point that is — so
 * walking into a wall slides along it, and walking through the doorway
 * works from any angle. */
export function clampToRects(rects: Rect[], x: number, z: number): { x: number; z: number } {
  if (insideAny(rects, x, z)) return { x, z };
  let best = { x, z };
  let bestD = Infinity;
  for (const r of rects) {
    const cx = Math.min(Math.max(x, r.minX), r.maxX);
    const cz = Math.min(Math.max(z, r.minZ), r.maxZ);
    const d = (cx - x) ** 2 + (cz - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = { x: cx, z: cz };
    }
  }
  return best;
}

/** The bounding box of rects. */
export function boundsOf(rects: Rect[]): Rect {
  return {
    minX: Math.min(...rects.map((r) => r.minX)),
    maxX: Math.max(...rects.map((r) => r.maxX)),
    minZ: Math.min(...rects.map((r) => r.minZ)),
    maxZ: Math.max(...rects.map((r) => r.maxZ)),
  };
}
