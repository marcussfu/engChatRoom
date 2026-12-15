import type { PlayerState, PlayerStatus } from "../net/types";
import type { SeatMarker } from "./environment";

/** What a profile card shows when someone's avatar is clicked (2026-12-15
 * feedback). Built from their latest snapshot entry; a still picture, not
 * live — clicking again refreshes it. */
export interface PlayerProfile {
  id: string;
  name: string;
  color: string;
  ai: boolean;
  /** "present" when they haven't set one. */
  status: PlayerStatus;
  raisedHand: boolean;
  /** Where they are, e.g. "坐在桌 3", "坐在沙發", "走動中". */
  place: string;
  /** AI partners only: their persona. */
  blurb?: string;
  /** AI partners only: who summoned it ("你" when it was us). */
  ownerName?: string;
  /** AI partners only: true when it's ours — its conversation is ours to open. */
  ownedByMe: boolean;
}

export function placeLabel(seat: SeatMarker | undefined): string {
  if (!seat) return "走動中";
  return seat.role === "sofa" ? "坐在沙發" : `坐在桌 ${seat.table}`;
}

export function buildProfile(
  p: PlayerState,
  selfId: string,
  seatById: (id: string) => SeatMarker | undefined,
  playerById: (id: string) => PlayerState | undefined,
): PlayerProfile {
  const ai = p.ai === true;
  const ownedByMe = ai && p.owner === selfId;
  let ownerName: string | undefined;
  if (ai && p.owner) {
    ownerName = ownedByMe ? "你" : (playerById(p.owner)?.name ?? "某位玩家");
  }
  return {
    id: p.id,
    name: p.name,
    color: p.color,
    ai,
    status: p.status ?? "present",
    raisedHand: p.raisedHand === true,
    place: placeLabel(p.seatId ? seatById(p.seatId) : undefined),
    blurb: ai ? p.blurb : undefined,
    ownerName,
    ownedByMe,
  };
}
