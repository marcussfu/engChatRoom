// Walls fade out when they stand between the camera and your avatar
// (docs/PLAN.md "攝影機遇牆淡出"), so orbiting the camera outside the room or
// standing on the entrance walkway never hides you. Pure geometry here, no
// Babylon, so it's unit-testable; Game applies the alphas to the materials.

export interface Point3 {
  x: number;
  y: number;
  z: number;
}

/** An axis-aligned box (a wall piece). */
export interface Box3 {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

/** How see-through a wall in the way becomes (0 = invisible). */
export const FADED_ALPHA = 0.18;
/** Fade speed: higher is snappier (1/seconds). */
const FADE_RATE = 10;

/** Does the segment a→b pass through box? (Slab test.) */
export function segmentHitsBox(a: Point3, b: Point3, box: Box3): boolean {
  let t0 = 0;
  let t1 = 1;
  const axes: [number, number, number, number][] = [
    [a.x, b.x - a.x, box.minX, box.maxX],
    [a.y, b.y - a.y, box.minY, box.maxY],
    [a.z, b.z - a.z, box.minZ, box.maxZ],
  ];
  for (const [start, delta, lo, hi] of axes) {
    if (Math.abs(delta) < 1e-9) {
      if (start < lo || start > hi) return false; // parallel and outside this slab
      continue;
    }
    let near = (lo - start) / delta;
    let far = (hi - start) / delta;
    if (near > far) [near, far] = [far, near];
    t0 = Math.max(t0, near);
    t1 = Math.min(t1, far);
    if (t0 > t1) return false;
  }
  return true;
}

/** One frame of easing `current` toward `target`; lands exactly on it once close. */
export function stepAlpha(current: number, target: number, dt: number): number {
  const next = current + (target - current) * (1 - Math.exp(-FADE_RATE * dt));
  return Math.abs(next - target) < 0.01 ? target : next;
}
