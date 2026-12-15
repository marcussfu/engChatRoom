import { describe, expect, it } from "vitest";
import type { PlayerState } from "../net/types";
import type { SeatMarker } from "./environment";
import { buildProfile, placeLabel } from "./profile";

const seats: Record<string, SeatMarker> = {
  "3w": { id: "3w", table: 3, role: "anchor", x: 0, z: 0, yaw: 0 },
  "sofa1-0": { id: "sofa1-0", table: 1, role: "sofa", x: 0, z: 0, yaw: 0 },
};
const seatById = (id: string) => seats[id];

const human: PlayerState = { id: "h1", name: "marcus", x: 0, z: 0, yaw: 0, anim: "idle", color: "#0090ff" };
const players: Record<string, PlayerState> = { h1: human };
const playerById = (id: string) => players[id];

describe("placeLabel", () => {
  it("names the table, the sofa, or no seat", () => {
    expect(placeLabel(seats["3w"])).toBe("坐在桌 3");
    expect(placeLabel(seats["sofa1-0"])).toBe("坐在沙發");
    expect(placeLabel(undefined)).toBe("走動中");
  });
});

describe("buildProfile", () => {
  it("describes a person with defaults filled in", () => {
    const p = buildProfile({ ...human, seatId: "3w" }, "me", seatById, playerById);
    expect(p).toMatchObject({ id: "h1", name: "marcus", ai: false, status: "present", raisedHand: false, place: "坐在桌 3", ownedByMe: false });
    expect(p.blurb).toBeUndefined();
    expect(p.ownerName).toBeUndefined();
  });

  it("names another player's AI partner by its owner", () => {
    const bot: PlayerState = { ...human, id: "a1", name: "Emma", ai: true, owner: "h1", blurb: "From Canada · likes jazz", seatId: "3w" };
    const p = buildProfile(bot, "me", seatById, playerById);
    expect(p).toMatchObject({ ai: true, blurb: "From Canada · likes jazz", ownerName: "marcus", ownedByMe: false });
  });

  it("recognises our own AI partner", () => {
    const bot: PlayerState = { ...human, id: "a1", name: "Emma", ai: true, owner: "me" };
    expect(buildProfile(bot, "me", seatById, playerById)).toMatchObject({ ownerName: "你", ownedByMe: true });
  });

  it("copes with an owner that's no longer known", () => {
    const bot: PlayerState = { ...human, id: "a1", ai: true, owner: "gone" };
    expect(buildProfile(bot, "me", seatById, playerById).ownerName).toBe("某位玩家");
  });
});
