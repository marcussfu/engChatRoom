/** Which conversation the right sidebar shows: the room's chat, a private
 * chat with someone (or the profile of someone else's AI partner), or our
 * own AI partner. */
export type ConvView = { kind: "room" } | { kind: "person"; id: string } | { kind: "ai" };

export function sameView(a: ConvView | null, b: ConvView | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind !== b.kind) return false;
  return a.kind !== "person" || (b.kind === "person" && a.id === b.id);
}

/** The person whose private chat is on screen, if any — a message from them
 * isn't unread. */
export function viewedPerson(view: ConvView | null): string | null {
  return view?.kind === "person" ? view.id : null;
}
