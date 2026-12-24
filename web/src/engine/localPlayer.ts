import { Vector3, type Scene, type ShadowGenerator } from "@babylonjs/core";
import type { Anim } from "../net/types";
import { AVATAR_RADIUS, EYE_HEIGHT, createAvatar, type AvatarHandle } from "./avatar";
import type { CharacterName } from "./characters";
import type { SeatMarker, TableMarker } from "./environment";
import { clampToRects, SPAWN, walkableRects } from "./layout";
import { shortestAngle } from "./mathUtils";

const SPEED = 3.4; // m/s
const TURN_RATE = 12; // rad/s (yaw lerp toward heading)
const ARRIVE_EPS = 0.12;
const MOVE_EPS = 0.0004;
/** Where the avatar's centre may go: the open floor minus its radius and a margin. */
const WALKABLE = walkableRects(AVATAR_RADIUS + 0.15);

const FORWARD_KEYS = new Set(["KeyW", "ArrowUp"]);
const BACK_KEYS = new Set(["KeyS", "ArrowDown"]);
const LEFT_KEYS = new Set(["KeyA", "ArrowLeft"]);
const RIGHT_KEYS = new Set(["KeyD", "ArrowRight"]);

export class LocalPlayer {
  readonly avatar: AvatarHandle;
  readonly root: AvatarHandle["root"];

  private readonly keys = new Set<string>();
  /** Remaining waypoints to walk through, in order — a direct click-to-move
   * target is just a one-element path; a navmesh route (see Game.ts's
   * moveTo) is however many waypoints Recast/Detour returned. */
  private path: Vector3[] = [];
  private yaw = 0;
  private anim: Anim = "idle";
  private bodyVisible = true;
  private seat: SeatMarker | null = null;
  /** Seat we're walking toward — set the pose once the whole path arrives. */
  private pendingSeat: SeatMarker | null = null;

  constructor(
    private readonly scene: Scene,
    private readonly tables: TableMarker[],
    color: string,
    shadows?: ShadowGenerator,
  ) {
    this.avatar = createAvatar(scene, color, shadows);
    this.root = this.avatar.root;
    this.root.position.set(SPAWN.x, 0, SPAWN.z);
    this.yaw = -Math.PI / 2; // face west: down the walkway, toward the door
    this.root.rotation.y = this.yaw;
  }

  get x(): number {
    return this.root.position.x;
  }
  get z(): number {
    return this.root.position.z;
  }
  get heading(): number {
    return this.yaw;
  }
  get animation(): Anim {
    return this.anim;
  }
  get seatId(): string | undefined {
    return this.seat?.id;
  }

  eyePosition(): Vector3 {
    return new Vector3(this.root.position.x, EYE_HEIGHT, this.root.position.z);
  }

  setKey(code: string, down: boolean): void {
    if (down) {
      this.keys.add(code);
      this.path = []; // keyboard cancels click-to-move
      this.pendingSeat = null;
    } else {
      this.keys.delete(code);
    }
  }

  clearKeys(): void {
    this.keys.clear();
  }

  /** Replace the current route with a new one — a single point for a direct
   * walk (no navmesh yet, or Game.ts chose not to path it), or a full set of
   * waypoints from a navmesh query. An empty array stops movement. `seat` is
   * set only when this route ends at a seat, so arrival snaps into its pose
   * (see finishSit) rather than just stopping. */
  setPath(points: { x: number; z: number }[], seat: SeatMarker | null = null): void {
    this.path = points.map((p) => new Vector3(p.x, 0, p.z));
    this.pendingSeat = seat;
  }

  standUp(): void {
    this.seat = null;
    this.avatar.setPose("idle");
  }

  setBodyVisible(visible: boolean): void {
    if (visible === this.bodyVisible) return;
    this.bodyVisible = visible;
    this.avatar.setVisible(visible);
  }

  recolor(color: string): void {
    this.avatar.setColor(color);
  }

  setCharacter(name: CharacterName): void {
    this.avatar.setCharacter(name);
  }

  /**
   * Advance one frame. `forwardXZ` is the active camera's forward projected onto
   * the ground plane (normalised). When `lockYawToCamera` is true (first-person)
   * the body faces `cameraYaw` instead of the movement heading.
   * Returns true if position or yaw changed meaningfully.
   */
  update(
    dt: number,
    forwardXZ: Vector3,
    lockYawToCamera: boolean,
    cameraYaw: number,
  ): boolean {
    if (this.seat) return false; // seated: ignore movement input entirely

    const f =
      (anyOf(this.keys, FORWARD_KEYS) ? 1 : 0) - (anyOf(this.keys, BACK_KEYS) ? 1 : 0);
    const r =
      (anyOf(this.keys, RIGHT_KEYS) ? 1 : 0) - (anyOf(this.keys, LEFT_KEYS) ? 1 : 0);

    const fwd = new Vector3(forwardXZ.x, 0, forwardXZ.z);
    if (fwd.lengthSquared() < 1e-6) fwd.set(0, 0, 1);
    fwd.normalize();
    const right = new Vector3(fwd.z, 0, -fwd.x);

    let move = fwd.scale(f).add(right.scale(r));
    const usingKeys = move.lengthSquared() > 1e-6;

    if (usingKeys) {
      move.normalize();
    } else if (this.path.length > 0) {
      const to = this.path[0].subtract(this.root.position);
      to.y = 0;
      if (to.length() <= ARRIVE_EPS) {
        this.path.shift();
        if (this.path.length > 0) {
          // Carry straight into the next waypoint this same frame instead of
          // losing a frame to idle at every corner of the route.
          const next = this.path[0].subtract(this.root.position);
          next.y = 0;
          move = next.lengthSquared() > 1e-6 ? next.normalize() : Vector3.Zero();
        } else {
          move = Vector3.Zero();
          if (this.pendingSeat) {
            this.finishSit(this.pendingSeat);
            this.pendingSeat = null;
          }
        }
      } else {
        move = to.normalize();
      }
    } else {
      move = Vector3.Zero();
    }

    const moving = move.lengthSquared() > 1e-6;
    const prev = this.root.position.clone();

    if (moving) {
      const next = this.root.position.add(move.scale(SPEED * dt));
      // While walking the final stretch onto a seat, don't let that table's
      // own keep-out radius push us back out — the seat sits inside it.
      this.resolveCollisions(next, this.pendingSeat?.table);
      this.root.position.copyFrom(next);
    }

    // Yaw
    let yawChanged = false;
    if (lockYawToCamera) {
      if (Math.abs(shortestAngle(this.yaw, cameraYaw)) > 1e-4) {
        this.yaw = cameraYaw;
        yawChanged = true;
      }
    } else if (moving) {
      const desired = Math.atan2(move.x, move.z);
      const delta = shortestAngle(this.yaw, desired);
      const step = Math.sign(delta) * Math.min(Math.abs(delta), TURN_RATE * dt);
      if (Math.abs(step) > 1e-4) {
        this.yaw += step;
        yawChanged = true;
      }
    }
    this.root.rotation.y = this.yaw;

    this.anim = moving ? "walk" : "idle";
    this.avatar.setPose(this.anim);

    const posChanged = Vector3.DistanceSquared(prev, this.root.position) > MOVE_EPS;
    return posChanged || yawChanged;
  }

  /** Snap position/yaw onto `seat` and lock movement until `standUp()`. */
  private finishSit(seat: SeatMarker): void {
    this.seat = seat;
    this.root.position.set(seat.x, 0, seat.z);
    this.yaw = seat.yaw;
    this.root.rotation.y = this.yaw;
    this.anim = "idle";
    this.avatar.setPose("sit");
  }

  private resolveCollisions(pos: Vector3, exemptTable?: number): void {
    // Walls: the room, the doorway, the walkway outside (layout.ts)
    const p = clampToRects(WALKABLE, pos.x, pos.z);
    pos.x = p.x;
    pos.z = p.z;

    // Table keep-out (push radially out) — skipped for the table we're
    // walking onto a seat at, since the seat sits inside its keep-out radius.
    for (const t of this.tables) {
      if (t.n === exemptTable) continue;
      const dx = pos.x - t.x;
      const dz = pos.z - t.z;
      const minDist = t.radius + AVATAR_RADIUS;
      const d2 = dx * dx + dz * dz;
      if (d2 < minDist * minDist && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        pos.x = t.x + (dx / d) * minDist;
        pos.z = t.z + (dz / d) * minDist;
      }
    }
  }

  dispose(): void {
    this.root.dispose();
    void this.scene;
  }
}

function anyOf(have: Set<string>, want: Set<string>): boolean {
  for (const k of want) if (have.has(k)) return true;
  return false;
}
