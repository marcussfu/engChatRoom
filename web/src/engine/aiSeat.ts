// Where a summoned AI partner sits (docs/PLAN.md §8.2) — kept free of
// Babylon/React so it's trivially unit-testable. The server has no seat map,
// so the client picks the seat and sends it with the summon request.

import type { SeatMarker } from "./environment";

/** How far (metres) we'll look for a free seat when the one across the table
 * isn't available — further than this and the partner would be sitting
 * somewhere else entirely, not "with" you. */
export const MAX_PARTNER_SEAT_DISTANCE = 4;

export interface PartnerSeat {
  seat: SeatMarker;
  /** Yaw for the partner once seated — facing the summoner. */
  yaw: number;
}

/**
 * The seat across the table if we're sitting at one and it's free (sitting
 * there already faces us, so it keeps the seat's own yaw); otherwise the free
 * seat nearest to us within MAX_PARTNER_SEAT_DISTANCE, turned to face us.
 * Null when there's nowhere suitable.
 */
export function pickPartnerSeat(
  seats: readonly SeatMarker[],
  occupied: ReadonlySet<string>,
  me: { x: number; z: number; seatId?: string },
): PartnerSeat | null {
  const isFree = (s: SeatMarker) => s.id !== me.seatId && !occupied.has(s.id);

  const mine = me.seatId ? seats.find((s) => s.id === me.seatId) : undefined;
  if (mine && mine.role !== "sofa") {
    const across = seats.find((s) => s.table === mine.table && s.role !== mine.role && s.role !== "sofa");
    if (across && isFree(across)) return { seat: across, yaw: across.yaw };
  }

  let best: SeatMarker | null = null;
  let bestD2 = MAX_PARTNER_SEAT_DISTANCE * MAX_PARTNER_SEAT_DISTANCE;
  for (const s of seats) {
    if (!isFree(s)) continue;
    const d2 = (s.x - me.x) ** 2 + (s.z - me.z) ** 2;
    if (d2 <= bestD2) {
      best = s;
      bestD2 = d2;
    }
  }
  if (!best) return null;
  return { seat: best, yaw: Math.atan2(me.x - best.x, me.z - best.z) };
}
