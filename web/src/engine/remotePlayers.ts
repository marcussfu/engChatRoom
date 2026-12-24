import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  type Node,
  StandardMaterial,
  TransformNode,
  Vector3,
  VideoTexture,
  type Scene,
  type ShadowGenerator,
} from "@babylonjs/core";
import type { EmoteKind, PlayerState, PlayerStatus } from "../net/types";
import type { VideoSource } from "../media/livekit";
import { AVATAR_HEIGHT, createAvatar, type AvatarHandle } from "./avatar";
import { AI_CHARACTER, characterFor } from "./characters";
import { dampFactor, shortestAngle } from "./mathUtils";
import { wrapText } from "./textWrap";

const SMOOTH_K = 14; // exponential catch-up rate
const SETTLE_EPS = 0.0008;

// Status/emote badges (docs/PLAN.md §一.B.8 "狀態" / "Emote / 舉手"). Placeholder
// avatars have no face or rig to animate, so both are drawn as an emoji on a
// small unlit canvas-textured plane rather than a real gesture — swap for
// actual animation once rigged avatars land (§一.A).
const BADGE_SIZE = 0.32;
const BADGE_Y = AVATAR_HEIGHT + 0.75; // clears the video billboard's top edge
const STATUS_ICON: Partial<Record<PlayerStatus, string>> = {
  meeting: "📅",
  lunch: "🍔",
  focus: "🎯",
  // "present" (the default) shows nothing — the common case shouldn't add clutter.
};

const EMOTE_ICON: Record<EmoteKind, string> = {
  wave: "👋",
  clap: "👏",
  heart: "❤️",
  laugh: "😂",
};
const EMOTE_SIZE = 0.5;
const EMOTE_BASE_Y = AVATAR_HEIGHT + 0.9;
const EMOTE_RISE = 0.5; // metres climbed over its lifetime
const EMOTE_LIFETIME_MS = 2000;

interface EmoteBurst {
  plane: Mesh;
  texture: DynamicTexture;
  ageMs: number;
}

// AI partners (docs/PLAN.md §8.2): a name tag so nobody mistakes one for a
// person, and — for the owner only, since only they receive its lines — a
// speech bubble with what it last said. Both sit above where a person's video
// billboard would go; a partner never has video.
const NAME_TAG_W = 1.0;
const NAME_TAG_H = 0.22;
const NAME_TAG_Y = AVATAR_HEIGHT + 0.32; // above an AI's halo (avatar.ts)
const BUBBLE_W = 1.8;
const BUBBLE_H = 0.8;
const BUBBLE_Y = AVATAR_HEIGHT + 0.85;
const BUBBLE_MS = 9000;
const BUBBLE_TEX_W = 768;
const BUBBLE_TEX_H = Math.round((BUBBLE_TEX_W * BUBBLE_H) / BUBBLE_W);
const BUBBLE_FONT_PX = 40;
const BUBBLE_MAX_LINES = 4;

interface SpeechBubble {
  plane: Mesh;
  texture: DynamicTexture;
  ageMs: number;
}

function makeTextPlane(scene: Scene, width: number, height: number): Mesh {
  const plane = MeshBuilder.CreatePlane("text", { width, height }, scene);
  plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
  plane.isPickable = false;
  const mat = new StandardMaterial("textMat", scene);
  mat.disableLighting = true;
  mat.backFaceCulling = false;
  mat.diffuseColor = Color3.Black();
  plane.material = mat;
  return plane;
}

/** A fresh DynamicTexture wired up as `plane`'s emissive + opacity source;
 * `draw` paints onto its 2D context. */
function paintCanvas(
  scene: Scene,
  plane: Mesh,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): DynamicTexture {
  const texture = new DynamicTexture("text", { width: w, height: h }, scene, false);
  texture.hasAlpha = true;
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, w, h);
  draw(ctx);
  texture.update();
  const mat = plane.material as StandardMaterial;
  mat.emissiveTexture = texture;
  mat.opacityTexture = texture;
  return texture;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Draws `icon` centred on a fresh square DynamicTexture and wires it up as
 * both the emissive and opacity source of an unlit, backface-visible plane —
 * the shared recipe behind both the status badge and the emote burst. */
function paintIcon(scene: Scene, plane: Mesh, icon: string, texturePx: number, fontPx: number): DynamicTexture {
  const texture = new DynamicTexture("icon", { width: texturePx, height: texturePx }, scene, false);
  texture.hasAlpha = true;
  const ctx = texture.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, texturePx, texturePx);
  ctx.font = `${fontPx}px "Segoe UI Emoji", "Noto Color Emoji", "Apple Color Emoji", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(icon, texturePx / 2, texturePx / 2 + fontPx * 0.05); // nudge for emoji glyph baseline
  texture.update();

  const mat = plane.material as StandardMaterial;
  mat.emissiveTexture = texture;
  mat.opacityTexture = texture;
  return texture;
}

function makeIconPlane(scene: Scene, size: number): Mesh {
  const plane = MeshBuilder.CreatePlane("icon", { size }, scene);
  plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
  const mat = new StandardMaterial("iconMat", scene);
  mat.disableLighting = true;
  mat.backFaceCulling = false;
  mat.diffuseColor = Color3.Black();
  plane.material = mat;
  return plane;
}

// Video billboard (docs/PLAN.md §一.B.4 "視訊以 billboard 貼圖平面顯示在 avatar 上方").
// Screen share reuses the same billboard as camera (whichever is active; screen
// share wins if both are) rather than a dedicated wall screen mesh — there's no
// wall-mounted screen geometry yet (Phase 0's Cafe is still placeholder boxes),
// so a real "stick it on the wall" anchor is Phase 2 work once real scene
// assets exist.
const VIDEO_PLANE_WIDTH = 0.9;
const VIDEO_PLANE_HEIGHT = 0.68; // ~4:3, a reasonable webcam/screen default
const VIDEO_PLANE_Y = AVATAR_HEIGHT + 0.35;

/** Squared distance (m²) from where the server says a remote is beyond which
 * it's drawn walking, even if its last state already said "idle". */
const WALK_EPS = 0.05 * 0.05;

interface Remote {
  /** The latest snapshot entry — what the profile card shows. */
  state: PlayerState;
  node: TransformNode;
  avatar: AvatarHandle;
  tx: number;
  tz: number;
  tyaw: number;
  dyaw: number;
  seatId?: string;
  cameraEl?: HTMLVideoElement;
  screenEl?: HTMLVideoElement;
  videoPlane?: Mesh;
  videoTexture?: VideoTexture;
  status?: PlayerStatus;
  raisedHand?: boolean;
  badgePlane?: Mesh;
  badgeTexture?: DynamicTexture;
  ai?: boolean;
  nameTag?: Mesh;
  nameTexture?: DynamicTexture;
  bubble?: SpeechBubble;
}

/** Other players: created/destroyed from snapshots, smoothed toward the latest
 * server position each frame (framerate-independent exponential interpolation). */
export class RemotePlayers {
  private selfId = "";
  private readonly map = new Map<string, Remote>();
  private readonly bursts: EmoteBurst[] = [];
  /** Lines for avatars that don't exist yet — a partner's greeting reaches us
   * a tick before the snapshot that first contains the partner itself. */
  private readonly pendingSpeech = new Map<string, string>();

  constructor(
    private readonly scene: Scene,
    private readonly shadows?: ShadowGenerator,
  ) {}

  setSelfId(id: string): void {
    this.selfId = id;
  }

  /** Other people in the room — AI partners don't count. */
  get humanCount(): number {
    let n = 0;
    for (const r of this.map.values()) if (!r.ai) n++;
    return n;
  }

  /** Everyone else in the room, in the order they first appeared. */
  all(): PlayerState[] {
    return [...this.map.values()].map((r) => r.state);
  }

  /** The latest state of another player (or AI partner), if they're here. */
  player(id: string): PlayerState | undefined {
    return this.map.get(id)?.state;
  }

  /** Which player a picked mesh belongs to — any part of their avatar,
   * including the badge or video billboard above it. Null for anything else. */
  idForMesh(mesh: Node | null): string | null {
    for (let n: Node | null = mesh; n; n = n.parent) {
      for (const [id, r] of this.map) if (r.node === n) return id;
    }
    return null;
  }

  /** Seat ids currently taken by other players — for the local click-to-sit
   * occupancy check. */
  occupiedSeats(): Set<string> {
    const taken = new Set<string>();
    for (const r of this.map.values()) {
      if (r.seatId) taken.add(r.seatId);
    }
    return taken;
  }

  /** Current ground position of every remote, keyed by player id — for
   * distance-based proximity audio (see media/livekit.ts). */
  positions(): Map<string, { x: number; z: number }> {
    const out = new Map<string, { x: number; z: number }>();
    for (const [id, r] of this.map) {
      out.set(id, { x: r.node.position.x, z: r.node.position.z });
    }
    return out;
  }

  /** Show `id`'s camera or screen-share video on a billboard above their
   * avatar. No-op if `id` isn't a known remote (e.g. a track arriving just
   * after they left). */
  attachVideo(id: string, el: HTMLVideoElement, source: VideoSource): void {
    const r = this.map.get(id);
    if (!r) return;
    if (source === "camera") r.cameraEl = el;
    else r.screenEl = el;
    this.refreshVideo(r);
  }

  detachVideo(id: string, source: VideoSource): void {
    const r = this.map.get(id);
    if (!r) return;
    if (source === "camera") r.cameraEl = undefined;
    else r.screenEl = undefined;
    this.refreshVideo(r);
  }

  /** Rebuild the billboard for whichever video (screen share, else camera,
   * else none) `r` currently has. Babylon's VideoTexture is bound to its
   * source element at construction, so "switching" means dispose + recreate
   * rather than mutating in place. */
  private refreshVideo(r: Remote): void {
    const el = r.screenEl ?? r.cameraEl;

    r.videoTexture?.dispose();
    r.videoTexture = undefined;

    if (!el) {
      r.videoPlane?.dispose();
      r.videoPlane = undefined;
      return;
    }

    if (!r.videoPlane) {
      const plane = MeshBuilder.CreatePlane(
        "video",
        { width: VIDEO_PLANE_WIDTH, height: VIDEO_PLANE_HEIGHT },
        this.scene,
      );
      plane.billboardMode = Mesh.BILLBOARDMODE_ALL; // always faces the viewer
      plane.parent = r.node;
      plane.position.set(0, VIDEO_PLANE_Y, 0);
      const mat = new StandardMaterial("videoMat", this.scene);
      mat.backFaceCulling = false;
      mat.disableLighting = true; // unlit: full brightness regardless of scene lighting
      mat.diffuseColor = Color3.Black();
      plane.material = mat;
      r.videoPlane = plane;
    }

    const texture = new VideoTexture("videoTex", el, this.scene, true, true);
    const mat = r.videoPlane.material as StandardMaterial;
    mat.emissiveTexture = texture;
    r.videoTexture = texture;
  }

  /** Rebuild `r`'s status badge — a raised hand takes priority over a status
   * icon (it's the more time-sensitive of the two); "present" and no raised
   * hand show nothing. */
  private refreshBadge(r: Remote): void {
    const icon = r.raisedHand ? "✋" : r.status ? STATUS_ICON[r.status] : undefined;

    r.badgeTexture?.dispose();
    r.badgeTexture = undefined;

    if (!icon) {
      r.badgePlane?.dispose();
      r.badgePlane = undefined;
      return;
    }

    if (!r.badgePlane) {
      const plane = makeIconPlane(this.scene, BADGE_SIZE);
      plane.parent = r.node;
      plane.position.set(0, BADGE_Y, 0);
      r.badgePlane = plane;
    }
    r.badgeTexture = paintIcon(this.scene, r.badgePlane, icon, 64, 48);
  }

  /** "🤖 Emma" above an AI partner, on a pill of its own colour (M4: each
   * partner has its own), drawn once when it first appears. */
  private addNameTag(r: Remote, name: string, color: string): void {
    const plane = makeTextPlane(this.scene, NAME_TAG_W, NAME_TAG_H);
    plane.parent = r.node;
    plane.position.set(0, NAME_TAG_Y, 0);
    const w = 320;
    const h = Math.round((w * NAME_TAG_H) / NAME_TAG_W);
    r.nameTag = plane;
    r.nameTexture = paintCanvas(this.scene, plane, w, h, (ctx) => {
      ctx.globalAlpha = 0.88;
      ctx.fillStyle = color;
      roundRect(ctx, 2, 2, w - 4, h - 4, h / 2 - 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#fff";
      ctx.font = `600 ${Math.round(h * 0.55)}px "Segoe UI Emoji", "Segoe UI", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`🤖 ${name}`, w / 2, h / 2 + 2, w - 24);
    });
  }

  /** Show `text` in a speech bubble above `id` for a few seconds, replacing
   * any bubble already there. No-op for an unknown id. */
  showSpeech(id: string, text: string): void {
    const r = this.map.get(id);
    if (!r) {
      this.pendingSpeech.set(id, text);
      return;
    }
    this.clearBubble(r);
    const plane = makeTextPlane(this.scene, BUBBLE_W, BUBBLE_H);
    plane.parent = r.node;
    plane.position.set(0, BUBBLE_Y, 0);
    const w = BUBBLE_TEX_W;
    const h = BUBBLE_TEX_H;
    const texture = paintCanvas(this.scene, plane, w, h, (ctx) => {
      ctx.font = `${BUBBLE_FONT_PX}px "Segoe UI", sans-serif`;
      const pad = 28;
      const lines = wrapText((s) => ctx.measureText(s).width, text, w - pad * 2, BUBBLE_MAX_LINES);
      const lineH = BUBBLE_FONT_PX * 1.25;
      const boxH = Math.min(h - 4, lines.length * lineH + pad * 1.5);
      const top = h - boxH - 2; // grow upward from the bottom edge, toward the head
      ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
      roundRect(ctx, 2, top, w - 4, boxH, 24);
      ctx.fill();
      ctx.fillStyle = "#1c1c1c";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      lines.forEach((ln, i) => ctx.fillText(ln, pad, top + pad * 0.75 + i * lineH));
    });
    r.bubble = { plane, texture, ageMs: 0 };
  }

  private clearBubble(r: Remote): void {
    r.bubble?.texture.dispose();
    r.bubble?.plane.dispose();
    r.bubble = undefined;
  }

  /** Show a transient emote above `id`'s avatar. No-op for an unknown id (e.g.
   * it arriving just after they left). */
  spawnEmote(id: string, emote: EmoteKind): void {
    const r = this.map.get(id);
    if (!r) return;
    this.spawnEmoteAt(r.node.position, emote);
    r.avatar.cheer();
  }

  /** Same as spawnEmote, but at a world position rather than a tracked remote —
   * for the local player's own emotes, which this class doesn't otherwise know
   * about. The burst doesn't track a moving target afterward; over its ~2s
   * lifetime that's not worth the extra bookkeeping. */
  spawnEmoteAt(position: Vector3, emote: EmoteKind): void {
    const plane = makeIconPlane(this.scene, EMOTE_SIZE);
    plane.position.copyFrom(position);
    plane.position.y = EMOTE_BASE_Y;
    const texture = paintIcon(this.scene, plane, EMOTE_ICON[emote], 128, 96);
    this.bursts.push({ plane, texture, ageMs: 0 });
  }

  applySnapshot(players: PlayerState[]): void {
    const seen = new Set<string>();
    for (const p of players) {
      if (p.id === this.selfId) continue;
      seen.add(p.id);

      let r = this.map.get(p.id);
      if (!r) {
        const avatar = createAvatar(this.scene, p.color, this.shadows, {
          ai: p.ai,
          character: p.ai ? AI_CHARACTER : characterFor(p.id),
        });
        const node = avatar.root;
        node.position.set(p.x, 0, p.z);
        node.rotation.y = p.yaw;
        r = {
          state: p, node, avatar, tx: p.x, tz: p.z, tyaw: p.yaw, dyaw: p.yaw, seatId: p.seatId,
          status: p.status, raisedHand: p.raisedHand, ai: p.ai,
        };
        this.map.set(p.id, r);
        this.refreshBadge(r);
        if (p.ai) this.addNameTag(r, p.name, p.color);
        const pending = this.pendingSpeech.get(p.id);
        if (pending !== undefined) {
          this.pendingSpeech.delete(p.id);
          this.showSpeech(p.id, pending);
        }
      } else {
        r.state = p;
        r.tx = p.x;
        r.tz = p.z;
        r.tyaw = p.yaw;
        r.seatId = p.seatId;
        const badgeChanged = r.status !== p.status || !!r.raisedHand !== !!p.raisedHand;
        r.status = p.status;
        r.raisedHand = p.raisedHand;
        if (badgeChanged) this.refreshBadge(r);
      }
    }

    for (const [id, r] of this.map) {
      if (!seen.has(id)) {
        this.disposeRemote(r);
        this.map.delete(id);
      }
    }
  }

  remove(id: string): void {
    this.pendingSpeech.delete(id);
    const r = this.map.get(id);
    if (r) {
      this.disposeRemote(r);
      this.map.delete(id);
    }
  }

  private disposeRemote(r: Remote): void {
    r.videoTexture?.dispose();
    r.videoPlane?.dispose();
    r.badgeTexture?.dispose();
    r.badgePlane?.dispose();
    r.nameTexture?.dispose();
    r.nameTag?.dispose();
    this.clearBubble(r);
    r.node.dispose();
  }

  /** Returns true while at least one avatar is still visibly catching up, or
   * an emote burst is still animating — either way the caller (render-on-demand)
   * needs to keep drawing frames. */
  update(dt: number): boolean {
    let moving = false;
    const a = dampFactor(SMOOTH_K, dt);

    for (const r of this.map.values()) {
      const p = r.node.position;
      const nx = p.x + (r.tx - p.x) * a;
      const nz = p.z + (r.tz - p.z) * a;
      if (Vector3.DistanceSquared(p, new Vector3(nx, 0, nz)) > SETTLE_EPS) moving = true;
      p.x = nx;
      p.z = nz;
      // Pose: seated once settled on a seat; walking while the server says so
      // or we're still catching up to where it says they are.
      const far = (r.tx - nx) ** 2 + (r.tz - nz) ** 2 > WALK_EPS;
      r.avatar.setPose(r.seatId && !far ? "sit" : r.state.anim === "walk" || far ? "walk" : "idle");

      const delta = shortestAngle(r.dyaw, r.tyaw);
      if (Math.abs(delta) > 1e-3) {
        r.dyaw += delta * a;
        r.node.rotation.y = r.dyaw;
        moving = true;
      }

      // A bubble needs no animation, just one more frame when it expires.
      if (r.bubble) {
        r.bubble.ageMs += dt * 1000;
        if (r.bubble.ageMs >= BUBBLE_MS) {
          this.clearBubble(r);
          moving = true;
        }
      }
    }

    if (this.bursts.length > 0) {
      moving = true;
      const dtMs = dt * 1000;
      for (const b of this.bursts) {
        b.ageMs += dtMs;
        const t = Math.min(1, b.ageMs / EMOTE_LIFETIME_MS);
        b.plane.position.y = EMOTE_BASE_Y + EMOTE_RISE * t;
        b.plane.visibility = 1 - t;
      }
      for (let i = this.bursts.length - 1; i >= 0; i--) {
        if (this.bursts[i].ageMs >= EMOTE_LIFETIME_MS) {
          const [done] = this.bursts.splice(i, 1);
          done.texture.dispose();
          done.plane.dispose();
        }
      }
    }

    return moving;
  }

  dispose(): void {
    for (const r of this.map.values()) this.disposeRemote(r);
    this.map.clear();
    for (const b of this.bursts) {
      b.texture.dispose();
      b.plane.dispose();
    }
    this.bursts.length = 0;
  }
}
