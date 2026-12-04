import { describe, expect, it } from "vitest";
import type { SeatMarker } from "./environment";
import { MAX_PARTNER_SEAT_DISTANCE, pickPartnerSeat } from "./aiSeat";

// Two tables 4m apart on X, laid out like environment.ts (white +0.95, black
// -0.95, each facing its table), plus one sofa seat facing +X.
const seats: SeatMarker[] = [
  { id: "1w", table: 1, role: "anchor", x: 0.95, z: 0, yaw: -Math.PI / 2 },
  { id: "1b", table: 1, role: "rotator", x: -0.95, z: 0, yaw: Math.PI / 2 },
  { id: "2w", table: 2, role: "anchor", x: 4.95, z: 0, yaw: -Math.PI / 2 },
  { id: "2b", table: 2, role: "rotator", x: 3.05, z: 0, yaw: Math.PI / 2 },
  { id: "sofa1-0", table: 0, role: "sofa", x: -2, z: 3, yaw: Math.PI / 2 },
];
const none = new Set<string>();

describe("pickPartnerSeat", () => {
  it("takes the seat across the table, keeping its yaw", () => {
    const got = pickPartnerSeat(seats, none, { x: 0.95, z: 0, seatId: "1w" });
    expect(got?.seat.id).toBe("1b");
    expect(got?.yaw).toBe(Math.PI / 2);
  });

  it("works from either side of the table", () => {
    expect(pickPartnerSeat(seats, none, { x: -0.95, z: 0, seatId: "1b" })?.seat.id).toBe("1w");
  });

  it("falls back to the nearest free seat when across is taken, facing us", () => {
    const got = pickPartnerSeat(seats, new Set(["1b"]), { x: 0.95, z: 0, seatId: "1w" });
    expect(got?.seat.id).toBe("2b"); // 2.1m away, nearer than the sofa
    // 2b is at +X from us, so facing us means looking toward -X.
    expect(got?.yaw).toBeCloseTo(-Math.PI / 2);
  });

  it("never picks our own seat", () => {
    const got = pickPartnerSeat(seats, new Set(["1b", "2b", "2w", "sofa1-0"]), { x: 0.95, z: 0, seatId: "1w" });
    expect(got).toBeNull();
  });

  it("picks the nearest free seat when we're standing", () => {
    expect(pickPartnerSeat(seats, none, { x: 3.5, z: 0.5 })?.seat.id).toBe("2b");
  });

  it("doesn't treat a sofa as having an 'across' seat", () => {
    const got = pickPartnerSeat(seats, none, { x: -2, z: 3, seatId: "sofa1-0" });
    expect(got?.seat.id).toBe("1b"); // just the nearest
  });

  it("gives up when nothing free is close enough", () => {
    const far = { x: 0, z: MAX_PARTNER_SEAT_DISTANCE + 5 };
    expect(pickPartnerSeat(seats, none, far)).toBeNull();
  });
});
