import {
  Engine,
  PointerEventTypes,
  Scene,
  Matrix,
  Vector3,
  Viewport,
  type PointerInfo,
} from "@babylonjs/core";
import "@babylonjs/core/Culling/ray"; // enables scene.pick for click-to-move

import { Media, type MediaStatus } from "../media/livekit";
import { Net, resolveRealtimeUrl, type ConnStatus } from "../net/socket";
import { fetchLiveKitToken } from "../net/tokenClient";
import type { AiFeedbackMsg, AiLevel, AiPartnerMsg, AiSayMsg, Anim, ChatMsg, DmMsg, EmoteKind, GuideMsg, PlayerStatus, SessionState, TopicCard } from "../net/types";
import { pickPartnerSeat } from "./aiSeat";
import { buildProfile, type PlayerProfile } from "./profile";
import { CameraRig } from "./cameraRig";
import { buildEnvironment, ROOM_HALF_Z, type SeatMarker, type WallGroup, type ZoneMarker } from "./environment";
import { GUIDE_MESH, GUIDE_POS, WALK_SURFACE, type GuideHandle } from "./entrance";
import { boundsOf, insideAny, walkableRects } from "./layout";
import { FADED_ALPHA, segmentHitsBox, stepAlpha } from "./wallFade";
import { homographyToCssMatrix3d, solveHomography, type Point } from "./homography";
import { LocalPlayer } from "./localPlayer";
import { onAvatarsChanged } from "./avatar";
import { characterFor } from "./characters";
import { buildNavMesh, type NavMesh2D } from "./navmesh";
import { RemotePlayers } from "./remotePlayers";
import { rotationTarget } from "./rotation";
import { SessionBoards } from "./sessionBoards";

const MOVE_KEYS = new Set([
  "KeyW", "KeyA", "KeyS", "KeyD",
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
]);
const SEND_INTERVAL_MS = 50;
const ACTIVITY_WINDOW_MS = 400;
const HEAD_Y = 1.4;

// The featured-screen embed overlay's own reference rectangle (see
// updateScreenOverlay / homography.ts) -- any size works as long as it's 16:9
// to match the screen, and bindScreenOverlay sizes the actual DOM element to
// match. Corner order mirrors sessionBoards.ts's featuredScreenCorners():
// world bottom-left, bottom-right, top-right, top-left -- but mirrored left↔
// right here, because a player facing wallN (forward ≈ -Z) has +X on their
// LEFT, not their right (see localPlayer.ts's strafe vector,
// right = (fwd.z, 0, -fwd.x): at fwd=(0,0,-1) that's (-1,0,0)). Without this
// swap the embed rendered as a mirror image (reported 2026-10-07).
const OVERLAY_BASE_W = 640;
const OVERLAY_BASE_H = 360;
const OVERLAY_REF_CORNERS: Point[] = [
  { x: OVERLAY_BASE_W, y: OVERLAY_BASE_H },
  { x: 0, y: OVERLAY_BASE_H },
  { x: 0, y: 0 },
  { x: OVERLAY_BASE_W, y: 0 },
];

/** What the UI needs to announce a new round. */
export interface RoundChangeInfo {
  round: number;
  rounds: number;
  topic: string;
  /** Set when *this* player is in a black chair: the table they could move to
   * for a new partner. A suggestion only — the player decides whether to go. */
  rotateToTable: number | null;
}

export interface HostStartConfig {
  rounds: number;
  roundSeconds: number;
  topics: string[];
  /** The AI host announces the opening, each round, a reminder, and the closing. */
  aiHost: boolean;
}

export interface GameOptions {
  name: string;
  url?: string;
  onStatus?: (s: ConnStatus) => void;
  onOnlineCount?: (n: number) => void;
  onFirstPerson?: (on: boolean) => void;
  /** Fires when the local player enters (zone id) or leaves (null) a conversation zone. */
  onZone?: (zoneId: string | null) => void;
  /** Fires when the local player enters/leaves the broadcast zone (docs/PLAN.md
   * 2026-10-01 feedback, item 6) — standing there is heard room-wide. */
  onBroadcastZone?: (on: boolean) => void;
  /** The featured big screen's embed link changed (null = none). App renders
   * the iframe overlay itself; Game only positions it (see bindScreenOverlay). */
  onFeaturedEmbed?: (url: string | null) => void;
  onChat?: (msg: ChatMsg) => void;
  /** Fires once, when the server assigns our connection id. */
  onSelfId?: (id: string) => void;
  onMediaStatus?: (s: MediaStatus) => void;
  onMicEnabled?: (on: boolean) => void;
  onCameraEnabled?: (on: boolean) => void;
  onScreenShareEnabled?: (on: boolean) => void;
  onHeadphonesMode?: (on: boolean) => void;
  /** Every session update from the server. `clockOffsetMs` is (server now −
   * client now) at receipt, for counting down against the server's clock. */
  onSession?: (state: SessionState, clockOffsetMs: number) => void;
  /** The round advanced (timer ran out or host skipped). */
  onRoundChange?: (info: RoundChangeInfo) => void;
  /** Answer to a host command we sent. */
  onHostResult?: (ok: boolean, error?: string) => void;
  /** A wall TOPIC board was clicked — open its lightbox with the full card. */
  onTopicBoardClick?: (card: TopicCard) => void;
  /** The rules guide at the entrance was clicked (entrance.ts). */
  onGuideClick?: () => void;
  /** Our feedback report (or why there isn't one). */
  onAiFeedback?: (msg: AiFeedbackMsg) => void;
  /** The guide's rules card, an answer to our question, or an error. */
  onGuide?: (msg: GuideMsg) => void;
  /** Our AI partner arrived, left, or a request about it failed (see AiPartnerMsg). */
  onAiPartner?: (msg: AiPartnerMsg) => void;
  /** Our AI partner said something (also shown as a bubble above it). */
  onAiSay?: (msg: AiSayMsg) => void;
  /** We sat down (true) or stood up (false) — summoning an AI partner needs a seat. */
  onSeated?: (seated: boolean) => void;
  /** Someone's avatar was clicked: their profile, for the people window. */
  onProfile?: (profile: PlayerProfile) => void;
  /** A private message to or from us (see DmMsg). */
  onDm?: (msg: DmMsg) => void;
  /** A player or AI partner left the room. */
  onPlayerLeave?: (id: string) => void;
  /** Everyone else in the room (people and AI partners), for the member list.
   * Fires when someone joins or leaves or their name, status, seat or owner
   * changes — not on every movement tick. */
  onRoster?: (others: PlayerProfile[]) => void;
}

const DEFAULT_STATUS: PlayerStatus = "present";

/**
 * Phase 0 game shell: Babylon scene + camera rig + local/remote avatars, wired
 * to the realtime server. Renders on demand — the scene is only drawn while
 * something is moving (local input, camera drag, or a remote still interpolating).
 */
/** The guide greets you within GUIDE_GREET_NEAR metres and stops past
 * GUIDE_GREET_FAR (the gap keeps it from flickering at the edge). */
const GUIDE_GREET_NEAR = 4;
const GUIDE_GREET_FAR = 5.5;
/** The server gives a local model up to a couple of minutes for a set of cards. */
const TOPICS_TIMEOUT_MS = 150_000;

export class Game {
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly rig: CameraRig;
  private readonly local: LocalPlayer;
  private readonly remotes: RemotePlayers;
  private readonly net: Net;
  private readonly media: Media;
  private readonly wsUrl: string;
  private readonly opts: GameOptions;
  private readonly zones: ZoneMarker[];
  private readonly seatByMesh = new Map<string, SeatMarker>();
  private readonly seatById = new Map<string, SeatMarker>();
  private readonly seats: SeatMarker[];
  private readonly tableCount: number;
  private readonly sessionBoards: SessionBoards;
  private session: SessionState | null = null;
  private clockOffsetMs = 0;
  /** Null until the async bake finishes; click-to-move falls back to a
   * direct walk until then (see moveTo). */
  private navMesh: NavMesh2D | null = null;
  private readonly broadcastZone: { minX: number; maxX: number; minZ: number; maxZ: number };

  private activityUntil = 0;
  private lastSendAt = 0;
  private lastSentAnim: Anim = "idle";
  /** What the member list last showed (see emitRoster). */
  private rosterKey = "";
  private zoneId: string | undefined;
  private seated = false;
  private inBroadcastZone = false;
  private readonly guide: GuideHandle;
  private readonly walls: WallGroup[];
  private guideGreeting = false;
  private pendingTopics: { resolve: (lines: string[]) => void; reject: (e: Error) => void; timer: number } | null = null;
  private screenOverlay: HTMLElement | null = null;
  private screenEmbedUrl: string | null = null;
  private readonly canvas: HTMLCanvasElement;
  private status: PlayerStatus = DEFAULT_STATUS;
  private raisedHand = false;
  private selfId = "";
  private forceSend = false;
  private mediaReady = false;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, opts: GameOptions) {
    this.opts = opts;
    this.canvas = canvas;
    this.engine = new Engine(canvas, true, {
      antialias: true,
      stencil: true,
      adaptToDeviceRatio: true,
      powerPreference: "high-performance",
    });
    this.scene = new Scene(this.engine);
    // Avatar models load (and one-off clips end) on their own schedule.
    onAvatarsChanged(this.scene, () => this.bump());

    const env = buildEnvironment(this.scene);
    this.rig = new CameraRig(this.scene, canvas);
    // Outside obstacles ride along with the tables (negative n: never a table you sit at).
    this.local = new LocalPlayer(
      this.scene,
      [...env.tables, ...env.obstacles.map((o, i) => ({ ...o, n: -(i + 1) }))],
      "#c8c8c8",
      env.shadows,
    );
    this.remotes = new RemotePlayers(this.scene, env.shadows);
    this.sessionBoards = new SessionBoards(this.scene);
    this.zones = env.zones;
    this.broadcastZone = env.broadcastZone;
    this.guide = env.guide;
    this.walls = env.walls;
    this.tableCount = env.tables.length;
    // Baking is async (WASM); click-to-move works immediately via the
    // straight-line fallback in moveTo() and switches to real pathing once
    // this resolves.
    // The floor is the room + doorway + walkway (layout.ts), inset like the
    // old room-only bounds; Recast then erodes it by the agent's radius too.
    const navFloor = walkableRects(0.2);
    void buildNavMesh(boundsOf(navFloor), [...env.tables, ...env.sofas, ...env.obstacles], (x, z) =>
      insideAny(navFloor, x, z),
    ).then((nav) => {
      this.navMesh = nav;
    });
    this.seats = env.seats;
    for (const seat of env.seats) {
      this.seatByMesh.set(`seat${seat.id}`, seat);
      this.seatById.set(seat.id, seat);
    }

    this.wsUrl = resolveRealtimeUrl(opts.url);
    this.media = new Media({
      onStatus: (s) => {
        this.mediaReady = s === "connected";
        this.opts.onMediaStatus?.(s);
      },
      onMicError: (msg) => {
        if (import.meta.env.DEV) console.warn("[media] mic error:", msg);
      },
      onCameraError: (msg) => {
        if (import.meta.env.DEV) console.warn("[media] camera error:", msg);
      },
      onScreenShareError: (msg) => {
        if (import.meta.env.DEV) console.warn("[media] screen share error:", msg);
      },
      onScreenShareStopped: () => this.opts.onScreenShareEnabled?.(false),
      onVideoTrack: (identity, el, source) => this.remotes.attachVideo(identity, el, source),
      onVideoTrackRemoved: (identity, source) => this.remotes.detachVideo(identity, source),
    });

    this.net = new Net(
      {
        onStatus: opts.onStatus,
        onWelcome: (id, _tick, color) => {
          this.selfId = id;
          this.remotes.setSelfId(id);
          this.local.recolor(color);
          this.local.setCharacter(characterFor(id));
          this.opts.onSelfId?.(id);
          // Tell the server where we spawned right away — otherwise our
          // authoritative state stays at the world origin until we first move,
          // and every other client draws us stacked at (0,0,0).
          this.sendInput();
          this.lastSendAt = performance.now();
          if (import.meta.env.DEV) console.info("[net] welcome", { id, color });
          this.bump();
          void this.connectMedia(id);
        },
        onSnapshot: (m) => {
          this.remotes.applySnapshot(m.players);
          this.opts.onOnlineCount?.(m.players.filter((p) => !p.ai).length);
          this.emitRoster();
          if (import.meta.env.DEV) {
            console.info(
              "[net] snapshot",
              m.players.map((p) => `${p.id}@(${p.x.toFixed(1)},${p.z.toFixed(1)})`),
            );
          }
          this.bump();
        },
        onLeave: (id) => {
          this.remotes.remove(id);
          this.opts.onPlayerLeave?.(id);
          this.opts.onOnlineCount?.(this.remotes.humanCount + 1);
          this.emitRoster();
          if (import.meta.env.DEV) console.info("[net] leave", id);
          this.bump();
        },
        onChat: (msg) => this.opts.onChat?.(msg),
        onSession: (m) => {
          const prev = this.session;
          this.session = m.session;
          this.clockOffsetMs = m.now - Date.now();
          this.opts.onSession?.(m.session, this.clockOffsetMs);
          // Only a round *advancing within a running session* rotates people. A
          // state that merely arrives (we just joined, or reconnected to the same
          // round) must not shove anyone around.
          if (prev?.active && m.session.active && m.session.round > prev.round) {
            this.onRoundAdvanced(m.session, m.session.round - prev.round);
          }
          this.bump();
        },
        onHostResult: (m) => this.opts.onHostResult?.(m.ok === true, m.error),
        onHostTopics: (m) => this.settleTopics(m.error ? new Error(m.error) : (m.lines ?? [])),
        onEmote: (m) => {
          // Our own emotes never round-trip back to us as a *visual* here —
          // sendEmote() already spawns the local burst optimistically (no
          // reason to wait a network round trip to see your own wave) — so
          // this only needs to handle everyone else's.
          if (m.id !== this.selfId) this.remotes.spawnEmote(m.id, m.emote);
          this.bump();
        },
        onAiPartner: (m) => this.opts.onAiPartner?.(m),
        onAiSay: (m) => {
          this.remotes.showSpeech(m.id, m.body);
          this.opts.onAiSay?.(m);
          this.bump();
        },
        onDm: (m) => this.opts.onDm?.(m),
        onGuide: (m) => this.opts.onGuide?.(m),
        onAiFeedback: (m) => this.opts.onAiFeedback?.(m),
      },
      this.wsUrl,
    );

    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    window.addEventListener("resize", this.onResize);
    this.scene.onPointerObservable.add(this.onPointer);

    this.bump();
    this.engine.runRenderLoop(this.frame);
    this.net.connect(opts.name);
  }

  private readonly frame = (): void => {
    if (this.disposed) return;
    const dt = Math.min(this.engine.getDeltaTime() / 1000, 0.05);
    const now = performance.now();

    const moved = this.local.update(
      dt,
      this.rig.forwardXZ(),
      this.rig.firstPerson,
      this.rig.yaw(),
    );
    const interp = this.remotes.update(dt);
    this.rig.update(
      this.local.eyePosition(),
      new Vector3(this.local.x, HEAD_Y, this.local.z),
      dt,
    );

    if (this.fadeWalls(dt)) this.bump();

    const zoneId = this.zoneAt(this.local.x, this.local.z);
    const zoneChanged = zoneId !== this.zoneId;
    if (zoneChanged) {
      this.zoneId = zoneId;
      this.opts.onZone?.(zoneId ?? null);
    }
    const seated = this.local.seatId !== undefined;
    if (seated !== this.seated) {
      this.seated = seated;
      this.opts.onSeated?.(seated);
    }
    // The guide says hi when we come near, and stops once we've walked on.
    const guideDist = Math.hypot(this.local.x - GUIDE_POS.x, this.local.z - GUIDE_POS.z);
    const greet = guideDist < GUIDE_GREET_NEAR || (this.guideGreeting && guideDist < GUIDE_GREET_FAR);
    if (greet !== this.guideGreeting) {
      this.guideGreeting = greet;
      this.guide.showGreeting(greet);
      this.bump();
    }
    const inBroadcast = this.isInBroadcastZone(this.local.x, this.local.z);
    if (inBroadcast !== this.inBroadcastZone) {
      this.inBroadcastZone = inBroadcast;
      this.opts.onBroadcastZone?.(inBroadcast);
    }
    const mustSend = zoneChanged || this.forceSend;
    this.forceSend = false;

    if (moved || mustSend) {
      this.bump();
      const animChanged = this.local.animation !== this.lastSentAnim;
      if (mustSend || animChanged || now - this.lastSendAt > SEND_INTERVAL_MS) {
        this.sendInput();
        this.lastSendAt = now;
      }
    } else if (this.lastSentAnim === "walk") {
      this.sendInput(); // one final frame so others see us stop promptly
    }

    if (interp) this.bump();

    // Audio volume needs to track avatar movement even while the 3D scene
    // itself is between render-on-demand windows, so this runs unconditionally.
    const remotePositions = this.remotes.positions();
    const broadcasters = new Set<string>();
    for (const [id, pos] of remotePositions) {
      if (this.isInBroadcastZone(pos.x, pos.z)) broadcasters.add(id);
    }
    this.media.updateProximity(this.local.x, this.local.z, remotePositions, broadcasters);

    this.sessionBoards.update(this.session, this.clockOffsetMs, Date.now());
    this.syncFeaturedEmbed();
    this.updateScreenOverlay();
    // A running round's countdown needs to keep visibly ticking even when
    // nobody's moving and the camera is still — treat it like remote
    // interpolation and keep the render-on-demand window open for as long as
    // the round is live.
    if (this.session?.active) this.bump();

    if (now < this.activityUntil || interp) {
      this.scene.render();
    }
  };

  private async connectMedia(identity: string): Promise<void> {
    const result = await fetchLiveKitToken(this.wsUrl, identity, this.opts.name);
    if (this.disposed) return;
    if (!result.ok) {
      this.opts.onMediaStatus?.(result.reason);
      if (import.meta.env.DEV) console.info("[media] token unavailable:", result.reason);
      return;
    }
    await this.media.connect(result.url, result.token);
  }

  /** Flip the mic; no-op until LiveKit is actually connected. */
  toggleMic(): void {
    if (!this.mediaReady) return;
    void this.setMic(!this.media.isMicEnabled);
  }

  private async setMic(enabled: boolean): Promise<void> {
    await this.media.setMicEnabled(enabled);
    this.opts.onMicEnabled?.(this.media.isMicEnabled);
  }

  /** Flip the camera; no-op until LiveKit is actually connected. */
  toggleCamera(): void {
    if (!this.mediaReady) return;
    void this.setCamera(!this.media.isCameraEnabled);
  }

  private async setCamera(enabled: boolean): Promise<void> {
    await this.media.setCameraEnabled(enabled);
    this.opts.onCameraEnabled?.(this.media.isCameraEnabled);
  }

  /** Flip screen share; no-op until LiveKit is actually connected. Starting
   * a share prompts the browser's own picker. */
  toggleScreenShare(): void {
    if (!this.mediaReady) return;
    void this.setScreenShare(!this.media.isScreenShareEnabled);
  }

  private async setScreenShare(enabled: boolean): Promise<void> {
    await this.media.setScreenShareEnabled(enabled);
    this.opts.onScreenShareEnabled?.(this.media.isScreenShareEnabled);
  }

  /** Mute everyone regardless of distance — doesn't require a live LiveKit
   * connection, it's a pure playback flag applied whenever audio elements exist. */
  toggleHeadphones(): void {
    this.media.setHeadphonesMode(!this.media.isHeadphonesMode);
    this.opts.onHeadphonesMode?.(this.media.isHeadphonesMode);
  }

  listAudioInputs(): Promise<MediaDeviceInfo[]> {
    return this.media.listInputDevices("audioinput");
  }

  listVideoInputs(): Promise<MediaDeviceInfo[]> {
    return this.media.listInputDevices("videoinput");
  }

  setAudioInputDevice(deviceId: string): void {
    void this.media.setAudioInputDevice(deviceId);
  }

  setVideoInputDevice(deviceId: string): void {
    void this.media.setVideoInputDevice(deviceId);
  }

  private sendInput(): void {
    this.lastSentAnim = this.local.animation;
    this.net.sendInput({
      x: round(this.local.x),
      z: round(this.local.z),
      yaw: round(this.local.heading),
      anim: this.local.animation,
      zoneId: this.zoneId,
      seatId: this.local.seatId,
      status: this.status,
      raisedHand: this.raisedHand,
    });
  }

  sendChat(body: string): void {
    this.net.sendChat(body);
  }

  // --- Status / emote / raised hand ---------------------------------------

  setStatus(status: PlayerStatus): void {
    if (status === this.status) return;
    this.status = status;
    this.forceSend = true;
    this.bump();
  }

  toggleRaisedHand(): boolean {
    this.raisedHand = !this.raisedHand;
    this.forceSend = true;
    this.bump();
    return this.raisedHand;
  }

  /** Emotes are transient, not part of our continuous state — sent as their
   * own message (see sendInput for status/raisedHand instead). Spawns our own
   * burst immediately rather than waiting for it to round-trip back from the
   * server. */
  sendEmote(emote: EmoteKind): void {
    this.net.sendEmote(emote);
    this.remotes.spawnEmoteAt(new Vector3(this.local.x, 0, this.local.z), emote);
    this.local.avatar.cheer();
    this.bump();
  }

  // --- AI partner (docs/PLAN.md §8.2) -------------------------------------

  /** Ask the server for an AI partner, seated across the table from us (or
   * at the nearest free seat — see pickPartnerSeat). Returns an error message
   * when there's nowhere for it to sit; the server's answer otherwise arrives
   * via onAiPartner. */
  summonAiPartner(level: AiLevel): string | null {
    // The server enforces this too; checking here just answers instantly.
    if (!this.local.seatId) return "先坐到座位上，才能呼叫 AI 夥伴";
    const pick = pickPartnerSeat(this.seats, this.remotes.occupiedSeats(), {
      x: this.local.x,
      z: this.local.z,
      seatId: this.local.seatId,
    });
    if (!pick) return "附近沒有空位 — 先坐到有空位的桌子旁再呼叫";
    this.net.sendAi({
      t: "ai",
      action: "summon",
      seatId: pick.seat.id,
      x: round(pick.seat.x),
      z: round(pick.seat.z),
      yaw: round(pick.yaw),
      level,
    });
    return null;
  }

  setAiLevel(level: AiLevel): void {
    this.net.sendAi({ t: "ai", action: "level", level });
  }

  sayToAiPartner(body: string): void {
    const trimmed = body.trim();
    if (trimmed) this.net.sendAi({ t: "ai", action: "say", body: trimmed });
  }

  dismissAiPartner(): void {
    this.net.sendAi({ t: "ai", action: "dismiss" });
  }

  /** Ask for a feedback report on our AI chat; it arrives via onAiFeedback. */
  requestFeedback(): void {
    this.net.sendAi({ t: "ai", action: "feedback" });
  }

  /** Ask the entrance guide for its rules card; it arrives via onGuide. */
  guideRules(): void {
    this.net.sendGuide({ t: "guide", action: "rules" });
  }

  /** Ask the entrance guide a question; the answer arrives via onGuide. */
  askGuide(body: string): void {
    const trimmed = body.trim();
    if (trimmed) this.net.sendGuide({ t: "guide", action: "ask", body: trimmed });
  }

  /** A private message to player `to`; our copy comes back via onDm. */
  sendDm(to: string, body: string): void {
    this.net.sendDm(to, body);
  }

  /** Tell onRoster about everyone else, if what the member list shows changed. */
  private emitRoster(): void {
    if (!this.opts.onRoster) return;
    const others = this.remotes.all().map((p) => this.profileOf(p.id)).filter((p): p is PlayerProfile => p !== null);
    const key = others.map((p) => `${p.id}|${p.name}|${p.status}|${p.raisedHand}|${p.place}|${p.ownerName ?? ""}`).join("\n");
    if (key === this.rosterKey) return;
    this.rosterKey = key;
    this.opts.onRoster(others);
  }

  /** The current profile of player `id`, or null if they aren't here. */
  profileOf(id: string): PlayerProfile | null {
    const p = this.remotes.player(id);
    if (!p) return null;
    return buildProfile(
      p,
      this.selfId,
      (seatId) => this.seatById.get(seatId),
      (pid) => this.remotes.player(pid),
    );
  }

  // --- Language-exchange session ------------------------------------------

  /** A new round began. This only ever *suggests* a move — a black-chair
   * (rotator) player currently seated gets told which table to try next for a
   * new partner, but nobody is walked there automatically; moving is always
   * their own click. The server doesn't know about seats — the suggestion is
   * derived purely from the round number. */
  private onRoundAdvanced(s: SessionState, steps: number): void {
    const targetId = rotationTarget(this.local.seatId, this.tableCount, steps);
    const target = targetId ? this.seatById.get(targetId) : undefined;
    this.opts.onRoundChange?.({
      round: s.round,
      rounds: s.rounds,
      topic: s.topic,
      rotateToTable: target ? target.table : null,
    });
  }

  /** AI-written topic cards as topics-box lines. Rejects with the server's
   * reason (no AI, wrong key, quota…) or after TOPICS_TIMEOUT_MS. One at a
   * time: a new request replaces a pending one. */
  hostTopics(key: string, level: AiLevel, theme: string, count: number): Promise<string[]> {
    this.settleTopics(new Error("replaced by a newer request"));
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => this.settleTopics(new Error("AI 太久沒回應，請再試一次")), TOPICS_TIMEOUT_MS);
      this.pendingTopics = { resolve, reject, timer };
      this.net.sendHost({ t: "host", action: "topics", key, level, body: theme, rounds: count });
    });
  }

  private settleTopics(result: string[] | Error): void {
    const p = this.pendingTopics;
    if (!p) return;
    this.pendingTopics = null;
    window.clearTimeout(p.timer);
    if (result instanceof Error) p.reject(result);
    else p.resolve(result);
  }

  hostStart(key: string, cfg: HostStartConfig): void {
    this.net.sendHost({ t: "host", action: "start", key, ...cfg });
  }

  hostNext(key: string): void {
    this.net.sendHost({ t: "host", action: "next", key });
  }

  hostExtend(key: string, seconds: number): void {
    this.net.sendHost({ t: "host", action: "extend", key, seconds });
  }

  hostEnd(key: string): void {
    this.net.sendHost({ t: "host", action: "end", key });
  }

  /** Puts TOPIC `index` (1-3) up on the wall's big board, or clears it with 0. */
  hostFeature(key: string, index: number): void {
    this.net.sendHost({ t: "host", action: "feature", key, index });
  }

  private zoneAt(x: number, z: number): string | undefined {
    for (const zone of this.zones) {
      const dx = x - zone.x;
      const dz = z - zone.z;
      if (dx * dx + dz * dz <= zone.radius * zone.radius) return zone.id;
    }
    return undefined;
  }

  /** Hands the React layer the DOM element that should show the featured
   * screen's embed (App renders the iframe inside it; Game positions it).
   * Sets a fixed base size/origin once — updateScreenOverlay only ever sets
   * `transform`, warping from this same rectangle (OVERLAY_REF_CORNERS) each
   * frame, so the base size and the homography's reference corners must
   * stay in sync. */
  bindScreenOverlay(el: HTMLElement | null): void {
    this.screenOverlay = el;
    if (!el) return;
    el.style.position = "fixed";
    el.style.left = "0";
    el.style.top = "0";
    el.style.width = `${OVERLAY_BASE_W}px`;
    el.style.height = `${OVERLAY_BASE_H}px`;
    el.style.transformOrigin = "0 0";
  }

  /** Emits onFeaturedEmbed whenever the featured TOPIC's embed link changes. */
  private syncFeaturedEmbed(): void {
    const idx = this.session?.featuredTopic ?? 0;
    const url = idx > 0 ? (this.session?.topics?.[idx - 1]?.embedUrl ?? null) : null;
    if (url !== this.screenEmbedUrl) {
      this.screenEmbedUrl = url;
      this.opts.onFeaturedEmbed?.(url);
    }
  }

  /** Lays the overlay over the featured screen by warping it to match: the
   * plane's four world corners are projected to canvas pixels, then a planar
   * homography (homography.ts) maps the overlay's own rectangle onto that
   * quad via a CSS matrix3d — so it skews with the wall as the camera moves
   * instead of always facing the camera like a billboard (2026-10-07
   * feedback: the previous axis-aligned-bounding-box version did exactly
   * that). Hidden when the camera is behind the wall, the screen is outside
   * the view frustum, or (2026-10-07 feedback: the overlay was showing
   * "through" the wall) something is actually in front of the screen from
   * the camera's current position -- a ray-pick at the quad's centre must
   * land on the screen mesh itself, otherwise some nearer geometry (the
   * wall, most likely) is blocking the real 3D view of it. This is a
   * best-effort check (centre point only, so partial occlusion by a small
   * object isn't caught), not full per-pixel depth compositing, which a DOM
   * overlay can't do. */
  private updateScreenOverlay(): void {
    const el = this.screenOverlay;
    if (!el) return;
    const cam = this.scene.activeCamera;
    if (!cam || !this.screenEmbedUrl || cam.position.z < -ROOM_HALF_Z + 0.18) {
      el.style.display = "none";
      return;
    }
    const viewport = new Viewport(0, 0, this.canvas.clientWidth, this.canvas.clientHeight);
    const transform = this.scene.getTransformMatrix();
    const pts = this.sessionBoards
      .featuredScreenCorners()
      .map((c) => Vector3.Project(c, Matrix.Identity(), transform, viewport));
    if (pts.some((p) => p.z < 0 || p.z > 1)) {
      el.style.display = "none";
      return;
    }
    const dst = pts.map((p) => ({ x: p.x, y: p.y }));
    const centerX = (dst[0].x + dst[1].x + dst[2].x + dst[3].x) / 4;
    const centerY = (dst[0].y + dst[1].y + dst[2].y + dst[3].y) / 4;
    // scene.pick's (x, y) are in the engine's actual render-buffer pixels,
    // which can differ from canvas.clientWidth/Height (CSS pixels, used
    // above for the DOM overlay/viewport) when devicePixelRatio != 1.
    const engine = this.scene.getEngine();
    const pickX = (centerX * engine.getRenderWidth()) / this.canvas.clientWidth;
    const pickY = (centerY * engine.getRenderHeight()) / this.canvas.clientHeight;
    const pick = this.scene.pick(pickX, pickY);
    const hitMesh = pick?.hit ? pick.pickedMesh?.name : undefined;
    if (!hitMesh || !this.sessionBoards.isFeaturedBoardMesh(hitMesh)) {
      el.style.display = "none";
      return;
    }
    const homography = solveHomography(OVERLAY_REF_CORNERS, dst);
    el.style.display = "block";
    el.style.transform = homographyToCssMatrix3d(homography);
  }

  private isInBroadcastZone(x: number, z: number): boolean {
    const b = this.broadcastZone;
    return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
  }

  /** Stand up if already sitting at `seat`; otherwise walk over to it like any
   * other click-to-move destination (LocalPlayer snaps into the seat pose on
   * arrival). No-op if someone else is already sitting there. */
  private trySit(seat: SeatMarker): void {
    if (this.local.seatId === seat.id) {
      this.local.standUp();
      this.forceSend = true;
      return;
    }
    if (this.remotes.occupiedSeats().has(seat.id)) return;
    this.moveTo(seat.x, seat.z, seat);
  }

  /** Route the local player to (x, z) around tables via the navmesh, or walk
   * there directly if it hasn't finished baking yet (or failed) — either way
   * LocalPlayer just follows whatever waypoints it's given. `seat` carries
   * through so arrival snaps into that seat's pose. */
  private moveTo(x: number, z: number, seat: SeatMarker | null = null): void {
    const path = this.navMesh?.findPath({ x: this.local.x, z: this.local.z }, { x, z }) ?? [{ x, z }];
    this.local.setPath(path, seat);
  }

  /** Fade the walls between the camera and our head (wallFade.ts); true
   * while any is still changing, so the scene keeps rendering. In first
   * person the camera is our eye, so nothing is ever in the way. */
  private fadeWalls(dt: number): boolean {
    const cam = this.rig.position();
    const head = { x: this.local.x, y: HEAD_Y, z: this.local.z };
    let changing = false;
    for (const w of this.walls) {
      const blocked = !this.rig.firstPerson && w.boxes.some((b) => segmentHitsBox(cam, head, b));
      const target = blocked ? FADED_ALPHA : 1;
      const a = w.material.alpha;
      if (a === target) continue;
      w.material.alpha = stepAlpha(a, target, dt);
      changing = true;
    }
    return changing;
  }

  private bump(): void {
    this.activityUntil = performance.now() + ACTIVITY_WINDOW_MS;
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (isTypingTarget(e.target)) return;
    if (e.code === "KeyV") {
      const on = !this.rig.firstPerson;
      this.rig.setFirstPerson(on);
      this.local.setBodyVisible(!on);
      this.opts.onFirstPerson?.(on);
      this.bump();
      return;
    }
    if (MOVE_KEYS.has(e.code)) {
      this.local.setKey(e.code, true);
      this.bump();
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (MOVE_KEYS.has(e.code)) this.local.setKey(e.code, false);
  };

  private readonly onBlur = (): void => this.local.clearKeys();

  private readonly onResize = (): void => {
    this.engine.resize();
    this.bump();
  };

  private readonly onPointer = (info: PointerInfo): void => {
    if (
      info.type === PointerEventTypes.POINTERDOWN ||
      info.type === PointerEventTypes.POINTERWHEEL
    ) {
      this.bump();
    }
    if (info.type === PointerEventTypes.POINTERPICK && !this.rig.firstPerson) {
      const pick = info.pickInfo;
      const mesh = pick?.hit ? pick.pickedMesh : null;

      const clickedId = this.remotes.idForMesh(mesh);
      const profile = clickedId ? this.profileOf(clickedId) : null;
      if (profile) {
        this.opts.onProfile?.(profile);
        return;
      }

      const topicIndex = mesh ? this.sessionBoards.topicIndexForMesh(mesh.name) : null;
      const isFeaturedBoard = mesh ? this.sessionBoards.isFeaturedBoardMesh(mesh.name) : false;
      const topic =
        topicIndex !== null
          ? this.session?.topics?.[topicIndex]
          : isFeaturedBoard && this.session?.featuredTopic
            ? this.session.topics?.[this.session.featuredTopic - 1]
            : undefined;
      if (topic) {
        this.opts.onTopicBoardClick?.(topic);
        return;
      }

      if (mesh?.name === GUIDE_MESH) {
        this.opts.onGuideClick?.();
        return;
      }

      const seat = mesh ? this.seatByMesh.get(mesh.name) : undefined;
      if (seat) {
        this.trySit(seat);
        this.bump();
      } else if (mesh?.name === WALK_SURFACE && pick?.pickedPoint) {
        if (this.local.seatId) {
          this.local.standUp();
          this.forceSend = true;
        } else {
          this.moveTo(pick.pickedPoint.x, pick.pickedPoint.z);
        }
        this.bump();
      }
    }
  };

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    window.removeEventListener("resize", this.onResize);
    this.net.close();
    this.media.disconnect();
    this.engine.stopRenderLoop();
    this.remotes.dispose();
    this.sessionBoards.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function isTypingTarget(t: EventTarget | null): boolean {
  return (
    t instanceof HTMLInputElement ||
    t instanceof HTMLTextAreaElement ||
    (t instanceof HTMLElement && t.isContentEditable)
  );
}
