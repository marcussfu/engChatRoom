import type { AiMsg, ClientMsg, EmoteKind, HostMsg, InputMsg, ServerMsg } from "./types";

export type ConnStatus = "connecting" | "open" | "closed";

export interface NetHandlers {
  onStatus?: (s: ConnStatus) => void;
  onWelcome?: (id: string, tickRate: number, color: string) => void;
  onSnapshot?: (msg: Extract<ServerMsg, { t: "snapshot" }>) => void;
  onLeave?: (id: string) => void;
  onChat?: (msg: Extract<ServerMsg, { t: "chat" }>) => void;
  onSession?: (msg: Extract<ServerMsg, { t: "session" }>) => void;
  onHostResult?: (msg: Extract<ServerMsg, { t: "hostResult" }>) => void;
  onHostTopics?: (msg: Extract<ServerMsg, { t: "hostTopics" }>) => void;
  onAiFeedback?: (msg: Extract<ServerMsg, { t: "aiFeedback" }>) => void;
  onEmote?: (msg: Extract<ServerMsg, { t: "emote" }>) => void;
  onAiPartner?: (msg: Extract<ServerMsg, { t: "aiPartner" }>) => void;
  onAiSay?: (msg: Extract<ServerMsg, { t: "aiSay" }>) => void;
  onDm?: (msg: Extract<ServerMsg, { t: "dm" }>) => void;
  onGuide?: (msg: Extract<ServerMsg, { t: "guide" }>) => void;
}

const DEFAULT_URL = "ws://localhost:8787/ws";
/** How often an open socket sends a keep-alive ping (see PingMsg). */
const PING_MS = 4 * 60_000;

/** Resolve the realtime server's WebSocket URL the same way everywhere:
 * an explicit override, else VITE_REALTIME_URL, else — in dev — the local
 * server, and in a production build the site that served this page (the
 * deployed realtime server serves the web app too: one origin).
 * Exported so other callers (e.g. the LiveKit token fetch, which needs the
 * realtime server's HTTP origin) derive from the same value Net actually uses. */
export function resolveRealtimeUrl(explicit?: string): string {
  return explicit ?? import.meta.env.VITE_REALTIME_URL ?? (import.meta.env.DEV ? DEFAULT_URL : sameSiteUrl());
}

function sameSiteUrl(): string {
  const scheme = window.location.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${window.location.host}/ws`;
}

/**
 * Net owns a single WebSocket to the realtime server, reconnecting with a
 * capped backoff. Outbound input is rate-limited by the caller (Game loop);
 * this class just serializes and ships.
 */
export class Net {
  private ws?: WebSocket;
  private readonly url: string;
  private readonly h: NetHandlers;
  private name = "guest";
  private closedByUs = false;
  private backoffMs = 1000;
  private pingTimer?: number;

  constructor(handlers: NetHandlers, url?: string) {
    this.h = handlers;
    this.url = resolveRealtimeUrl(url);
  }

  connect(name: string): void {
    this.name = name;
    this.closedByUs = false;
    this.open();
  }

  private open(): void {
    this.h.onStatus?.("connecting");
    const ws = new WebSocket(this.url);
    this.ws = ws;

    ws.onopen = () => {
      this.backoffMs = 1000;
      this.h.onStatus?.("open");
      this.send({ t: "join", name: this.name });
      window.clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => this.send({ t: "ping" }), PING_MS);
    };

    ws.onmessage = (ev) => {
      let msg: ServerMsg;
      try {
        msg = JSON.parse(ev.data as string) as ServerMsg;
      } catch {
        return;
      }
      switch (msg.t) {
        case "welcome":
          this.h.onWelcome?.(msg.id, msg.tickRate, msg.color);
          break;
        case "snapshot":
          this.h.onSnapshot?.(msg);
          break;
        case "leave":
          this.h.onLeave?.(msg.id);
          break;
        case "chat":
          this.h.onChat?.(msg);
          break;
        case "session":
          this.h.onSession?.(msg);
          break;
        case "hostResult":
          this.h.onHostResult?.(msg);
          break;
        case "hostTopics":
          this.h.onHostTopics?.(msg);
          break;
        case "aiFeedback":
          this.h.onAiFeedback?.(msg);
          break;
        case "emote":
          this.h.onEmote?.(msg);
          break;
        case "aiPartner":
          this.h.onAiPartner?.(msg);
          break;
        case "aiSay":
          this.h.onAiSay?.(msg);
          break;
        case "dm":
          this.h.onDm?.(msg);
          break;
        case "guide":
          this.h.onGuide?.(msg);
          break;
      }
    };

    ws.onclose = () => {
      window.clearInterval(this.pingTimer);
      this.h.onStatus?.("closed");
      if (this.closedByUs) return;
      window.setTimeout(() => this.open(), this.backoffMs);
      this.backoffMs = Math.min(this.backoffMs * 1.6, 5000);
    };

    ws.onerror = () => ws.close();
  }

  sendInput(i: Omit<InputMsg, "t">): void {
    this.send({ t: "input", ...i });
  }

  sendChat(body: string): void {
    const trimmed = body.trim();
    if (!trimmed) return;
    this.send({ t: "chat", body: trimmed });
  }

  sendHost(msg: HostMsg): void {
    this.send(msg);
  }

  sendEmote(emote: EmoteKind): void {
    this.send({ t: "emote", emote });
  }

  sendAi(msg: AiMsg): void {
    this.send(msg);
  }

  sendDm(to: string, body: string): void {
    const trimmed = body.trim();
    if (!trimmed) return;
    this.send({ t: "dm", to, body: trimmed });
  }

  sendGuide(msg: Extract<ClientMsg, { t: "guide" }>): void {
    this.send(msg);
  }

  private send(msg: ClientMsg): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  close(): void {
    this.closedByUs = true;
    this.ws?.close();
  }
}
