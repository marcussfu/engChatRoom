import type { PlayerProfile } from "../engine/profile";
import type { DmMsg } from "../net/types";

export const MAX_DM_LINES = 100;
/** How long a sent message may wait for the server's echo before it's
 * marked as not sent. */
export const DM_ACK_TIMEOUT_MS = 5000;

export type DmLineState = "sent" | "pending" | "failed";

export interface DmLine {
  fromMe: boolean;
  text: string;
  ts: number;
  state: DmLineState;
}

/** One person in the people window (2026-12-15 feedback: every avatar you
 * click gets a tab in the same window). For a person the tab also holds the
 * private chat with them; an AI partner's tab is just its profile. */
export interface PersonTab {
  id: string;
  profile: PlayerProfile;
  lines: DmLine[];
  unread: number;
  /** They left — the tab stays readable but can't be sent to. */
  gone: boolean;
}

/** A stand-in profile for someone we only know from a message. */
export function bareProfile(id: string, name: string): PlayerProfile {
  return { id, name, color: "#888888", ai: false, status: "present", raisedHand: false, place: "", ownedByMe: false };
}

/** Add a tab for `profile` (new ones go last) or refresh its profile, and mark
 * it read. */
export function openTab(tabs: PersonTab[], profile: PlayerProfile): PersonTab[] {
  const i = tabs.findIndex((t) => t.id === profile.id);
  if (i < 0) return [...tabs, { id: profile.id, profile, lines: [], unread: 0, gone: false }];
  return tabs.map((t, j) => (j === i ? { ...t, profile, unread: 0 } : t));
}

export function closeTab(tabs: PersonTab[], id: string): PersonTab[] {
  return tabs.filter((t) => t.id !== id);
}

/** Show a message we just sent, pending until the server echoes it back. */
export function addPending(tabs: PersonTab[], peerId: string, text: string, ts: number): PersonTab[] {
  return tabs.map((t) =>
    t.id === peerId
      ? { ...t, lines: [...t.lines, { fromMe: true, text, ts, state: "pending" as const }].slice(-MAX_DM_LINES) }
      : t,
  );
}

/** The message sent to `peerId` at `ts` never got its echo. */
export function failPending(tabs: PersonTab[], peerId: string, ts?: number): PersonTab[] {
  return tabs.map((t) =>
    t.id === peerId && t.lines.some((l) => l.state === "pending" && (ts === undefined || l.ts === ts))
      ? {
          ...t,
          lines: t.lines.map((l) =>
            l.state === "pending" && (ts === undefined || l.ts === ts) ? { ...l, state: "failed" as const } : l,
          ),
        }
      : t,
  );
}

/** File a delivered message (not an error reply) under the other person's
 * tab. Our own echo confirms the oldest matching pending line. `viewing` is
 * the tab on screen right now, if any — a message landing there isn't unread.
 * `profileOf` describes a sender we have no tab for yet. */
export function receiveDm(
  tabs: PersonTab[],
  m: DmMsg,
  selfId: string,
  viewing: string | null,
  profileOf: (id: string) => PlayerProfile | null,
): PersonTab[] {
  if (!m.id || m.body === undefined) return tabs;
  const fromMe = m.id === selfId;
  const peerId = fromMe ? m.to : m.id;
  const ts = m.ts ?? Date.now();
  const i = tabs.findIndex((t) => t.id === peerId);

  if (fromMe) {
    if (i < 0) return tabs; // we closed the tab before the echo came back
    return tabs.map((t, j) => {
      if (j !== i) return t;
      const k = t.lines.findIndex((l) => l.state === "pending" && l.text === m.body);
      const lines =
        k >= 0
          ? t.lines.map((l, n) => (n === k ? { ...l, ts, state: "sent" as const } : l))
          : [...t.lines, { fromMe: true, text: m.body ?? "", ts, state: "sent" as const }].slice(-MAX_DM_LINES);
      return { ...t, lines };
    });
  }

  const line: DmLine = { fromMe: false, text: m.body, ts, state: "sent" };
  const unread = viewing === peerId ? 0 : 1;
  if (i < 0) {
    const profile = profileOf(peerId) ?? bareProfile(peerId, m.name ?? peerId);
    return [...tabs, { id: peerId, profile, lines: [line], unread, gone: false }];
  }
  return tabs.map((t, j) =>
    j === i ? { ...t, lines: [...t.lines, line].slice(-MAX_DM_LINES), unread: t.unread + unread } : t,
  );
}

/** `id` left the room. */
export function markGone(tabs: PersonTab[], id: string): PersonTab[] {
  return tabs.some((t) => t.id === id && !t.gone) ? tabs.map((t) => (t.id === id ? { ...t, gone: true } : t)) : tabs;
}

/** We lost the connection: every id we knew is stale (a reconnect gets new
 * ids on both sides), so nobody in any tab can be reached any more. */
export function markAllGone(tabs: PersonTab[]): PersonTab[] {
  return tabs.some((t) => !t.gone) ? tabs.map((t) => ({ ...t, gone: true })) : tabs;
}

export function totalUnread(tabs: PersonTab[]): number {
  return tabs.reduce((n, t) => n + t.unread, 0);
}
