// Wire messages shared with the Go realtime server.
// Keep in sync with realtime/internal/protocol/protocol.go.

export type Anim = "idle" | "walk";

/** "present" (the default) is never sent over the wire — a missing `status`
 * on PlayerState means present. */
export type PlayerStatus = "present" | "meeting" | "lunch" | "focus";

/** A transient action, not part of PlayerState — see EmoteMsg. */
export type EmoteKind = "wave" | "clap" | "heart" | "laugh";

export interface PlayerState {
  id: string;
  name: string;
  x: number;
  z: number;
  yaw: number;
  anim: Anim;
  color: string;
  zoneId?: string;
  seatId?: string;
  status?: PlayerStatus;
  raisedHand?: boolean;
  /** A summoned AI partner (docs/PLAN.md §8.2) rather than a person. */
  ai?: boolean;
  /** AI partners only: the player id of whoever summoned it. */
  owner?: string;
  /** AI partners only: its persona, e.g. "From Canada · likes hiking, jazz". */
  blurb?: string;
}

export interface WelcomeMsg {
  t: "welcome";
  id: string;
  tickRate: number;
  color: string;
}

export interface SnapshotMsg {
  t: "snapshot";
  players: PlayerState[];
}

export interface LeaveMsg {
  t: "leave";
  id: string;
}

/** Room chat sender id of the AI host's announcements (realtime game.HostID). */
export const AI_HOST_ID = "ai-host";

export interface ChatMsg {
  t: "chat";
  id: string;
  name: string;
  body: string;
  ts: number;
}

/** The language-exchange session as every client sees it — mirrors
 * protocol.SessionState in realtime/internal/protocol/protocol.go. */
export interface SessionState {
  active: boolean;
  finished: boolean;
  /** 1-based; `rounds` is the total for this session. */
  round: number;
  rounds: number;
  /** Unix ms on the SERVER's clock — correct for skew with SessionMsg.now. */
  roundEndsAt: number;
  /** Nominal round length; a host extension moves roundEndsAt but not this. */
  roundMs: number;
  topic: string;
  /** The host's own topic list (pre-cycling), capped to a handful — for a
   * *fixed* "today's topics" display (the wall TOPIC 1/2/3 boards), separate
   * from `topic`'s per-round rotation which drives the HUD instead. */
  topics?: TopicCard[];
  /** Which of `topics` (1-based) the host has put up on the wall's big board;
   * 0 means none featured. */
  featuredTopic: number;
}

/** One topic's full content — mirrors protocol.TopicCard. `article`/
 * `questions`/`embedUrl` are empty for a bare custom topic the host typed
 * without the "|"-delimited rich-content syntax; the lightbox just shows the
 * title then. */
export interface TopicCard {
  title: string;
  article?: string;
  /** A link the host included (e.g. a YouTube video related to the topic) —
   * shown as an iframe in the lightbox. Many non-YouTube sites refuse to be
   * embedded (X-Frame-Options/CSP), so this isn't guaranteed to render. */
  embedUrl?: string;
  questions?: string[];
}

export interface SessionMsg {
  t: "session";
  session: SessionState;
  /** Server unix ms when this message was built. */
  now: number;
}

/** Answer to a host command; only the sender receives it. `ok` is omitted by
 * the server when false, so treat "no ok" as failure and read `error`. */
/** One sentence the learner said, a better version, and why (in Chinese). */
export interface Correction {
  said: string;
  better: string;
  why: string;
}

/** An English phrase or word with its meaning in Chinese. */
export interface Gloss {
  text: string;
  meaning: string;
}

/** The after-chat feedback report (protocol.Feedback). Lists may be empty or absent. */
export interface Feedback {
  summary: string;
  corrections?: Correction[] | null;
  phrases?: Gloss[] | null;
  vocabulary?: Gloss[] | null;
  tip: string;
}

export interface AiFeedbackMsg {
  t: "aiFeedback";
  feedback?: Feedback;
  error?: string;
}

/** AI-written topic cards for the host who asked, as topics-box lines. */
export interface HostTopicsMsg {
  t: "hostTopics";
  lines?: string[];
  error?: string;
}

export interface HostResultMsg {
  t: "hostResult";
  ok?: boolean;
  error?: string;
}

/** A one-shot action from `id` — unlike status/raisedHand, this isn't state
 * that persists; it fires once and every client shows a transient reaction. */
export interface EmoteMsg {
  t: "emote";
  id: string;
  emote: EmoteKind;
  ts: number;
}

/** Our AI partner's status; only its owner receives these. With `error` set,
 * a request failed and the partner state is unchanged. Otherwise `id` present
 * means a partner is with us (`name`, plus a persona blurb in `body`), absent
 * means it's gone — and if it left on its own, `body` says why ("farewell":
 * it said goodbye; "idle": we were away from it too long). */
export interface AiPartnerMsg {
  t: "aiPartner";
  id?: string;
  name?: string;
  body?: string;
  error?: string;
}

/** A line our AI partner said — owner only, like AiPartnerMsg. */
export interface AiSayMsg {
  t: "aiSay";
  id: string;
  name: string;
  body: string;
  ts: number;
}

/** A private message. The recipient gets it and the sender gets it echoed
 * back (`id`/`name` = sender, `to` = recipient). With `error` set, only the
 * sender receives it: the send to `to` failed. */
export interface DmMsg {
  t: "dm";
  id?: string;
  name?: string;
  to: string;
  body?: string;
  ts?: number;
  error?: string;
}

/** One line of the entrance guide's rules card (protocol.GuideRule). */
export interface GuideRule {
  icon: string;
  zh: string;
  en: string;
}

/** The entrance guide's private reply: the rules card, an answer, or an error. */
export interface GuideMsg {
  t: "guide";
  rules?: GuideRule[];
  body?: string;
  ts?: number;
  error?: string;
}

export type ServerMsg =
  | GuideMsg
  | AiFeedbackMsg
  | HostTopicsMsg
  | WelcomeMsg
  | DmMsg
  | SnapshotMsg
  | LeaveMsg
  | ChatMsg
  | SessionMsg
  | HostResultMsg
  | EmoteMsg
  | AiPartnerMsg
  | AiSayMsg;

export interface JoinMsg {
  t: "join";
  name: string;
}

export interface InputMsg {
  t: "input";
  x: number;
  z: number;
  yaw: number;
  anim: Anim;
  zoneId?: string;
  seatId?: string;
  status?: PlayerStatus;
  raisedHand?: boolean;
}

export interface SendChatMsg {
  t: "chat";
  body: string;
}

export interface SendEmoteMsg {
  t: "emote";
  emote: EmoteKind;
}

/** A host-console command. Every one carries the shared secret (HOST_KEY on the
 * server). */
export type HostMsg =
  | {
      t: "host";
      action: "start";
      key: string;
      rounds: number;
      roundSeconds: number;
      topics: string[];
    }
  | { t: "host"; action: "next" | "end"; key: string }
  | { t: "host"; action: "extend"; key: string; seconds: number }
  /** index 1-3 features that TOPIC board on the wall's big board; 0 clears it. */
  | { t: "host"; action: "feature"; key: string; index: number }
  /** Ask the AI for `rounds` topic cards (max 8) at `level`, about `body` (optional theme). */
  | { t: "host"; action: "topics"; key: string; level: AiLevel; body: string; rounds: number };

/** The learner's English level; the AI partner talks to match it (M4). */
export type AiLevel = "beginner" | "intermediate" | "advanced";

/** AI partner commands. The server has no seat map, so "summon" carries the
 * seat (and the pose to sit in) the client picked — see engine/aiSeat.ts.
 * "level" changes how the partner talks from its next line on. */
export type AiMsg =
  | { t: "ai"; action: "summon"; seatId: string; x: number; z: number; yaw: number; level: AiLevel }
  | { t: "ai"; action: "say"; body: string }
  | { t: "ai"; action: "level"; level: AiLevel }
  | { t: "ai"; action: "dismiss" }
  /** A feedback report on the chat with the current (or just-departed) partner. */
  | { t: "ai"; action: "feedback" };

export interface SendDmMsg {
  t: "dm";
  to: string;
  body: string;
}

export type SendGuideMsg = { t: "guide"; action: "rules" } | { t: "guide"; action: "ask"; body: string };

/** Keep-alive: a free host (Render) puts the server to sleep after 15 minutes
 * without a message *from* a browser, even with sockets open — e.g. a table
 * just talking over voice. The server ignores it. */
export interface PingMsg {
  t: "ping";
}

export type ClientMsg = PingMsg | JoinMsg | InputMsg | SendChatMsg | SendEmoteMsg | HostMsg | AiMsg | SendDmMsg | SendGuideMsg;
