import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  type Scene,
  type ShadowGenerator,
} from "@babylonjs/core";
import { AVATAR_HEIGHT, createAvatar } from "./avatar";
import { DOOR_H, DOOR_HALF_W, ENTRANCE, ROOM_HALF_X, SPAWN, WALL_T } from "./layout";

// The entrance outside the cafe's east door (docs/PLAN.md 2026-12-21, after
// the user's reference screenshot): a wooden walkway where everyone arrives,
// floor signs on how to get around, two standing boards, a few trees, and the
// rules guide (§8.3) by the door. Everything here is static scenery; only the
// guide is clickable (GUIDE_MESH, handled in Game.ts).

/** Mesh name shared by every part of the guide, so a click anywhere on it hits. */
export const GUIDE_MESH = "guide";
export const GUIDE_NAME = "Guide";
export const GUIDE_POS = { x: ROOM_HALF_X + 2.6, z: -1.9 };

/** Every surface you can click to walk to is named this (see Game.ts). */
export const WALK_SURFACE = "floor";

// Readable faces of a CreatePlane point -Z; -90° about Y turns them to +X,
// toward someone arriving from the spawn (same convention as sessionBoards.ts).
const FACE_EAST = -Math.PI / 2;

/** Things on the walkway you can't walk through (the guide, the board
 * stands) — for movement and the navmesh, like tables. */
export const ENTRANCE_OBSTACLES = [
  { x: GUIDE_POS.x, z: GUIDE_POS.z, radius: 0.4 },
  { x: ROOM_HALF_X + 4, z: -2.45, radius: 0.5 },
  { x: ROOM_HALF_X + 4, z: 2.45, radius: 0.5 },
];

/** What Game can do with the guide once it's built. */
export interface GuideHandle {
  /** Show or hide the guide's "hi, click me" bubble (when someone comes near). */
  showGreeting(on: boolean): void;
}

/** The guide's walk-up line: fixed, so greeting costs no model call. */
export const GUIDE_GREETING = "Hi, welcome! 👋 I'm the Guide. Click me to see the rules or ask me anything about the cafe.";

export function buildEntrance(scene: Scene, shadows: ShadowGenerator): GuideHandle {
  buildGround(scene);
  buildWalkway(scene);
  buildDoor(scene, shadows);
  buildFloorSigns(scene);
  buildBoards(scene, shadows);
  buildTrees(scene, shadows);
  return buildGuide(scene, shadows);
}

/** Grass around the building — scenery only, not pickable, so a click on it
 * doesn't send you walking into a wall. */
function buildGround(scene: Scene): void {
  const mat = new StandardMaterial("grass", scene);
  mat.diffuseColor = new Color3(0.56, 0.7, 0.46);
  mat.specularColor = Color3.Black();
  const grass = MeshBuilder.CreateGround("grass", { width: 140, height: 140 }, scene);
  grass.material = mat;
  grass.position.set(8, -0.02, 0);
  grass.receiveShadows = true;
  grass.isPickable = false;
}

function buildWalkway(scene: Scene): void {
  const w = ENTRANCE.maxX - ENTRANCE.minX;
  const d = ENTRANCE.maxZ - ENTRANCE.minZ;
  const tex = new DynamicTexture("planks", { width: 1024, height: 256 }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = "#c9a477";
  ctx.fillRect(0, 0, 1024, 256);
  // Planks run along the walkway (canvas x = world x).
  const rows = 8;
  for (let r = 0; r < rows; r++) {
    const y = (r * 256) / rows;
    ctx.fillStyle = r % 2 ? "#c29c6e" : "#cfab80";
    ctx.fillRect(0, y + 2, 1024, 256 / rows - 4);
    ctx.fillStyle = "#9c7a52";
    ctx.fillRect(0, y, 1024, 2);
    for (let x = (r * 173) % 260; x < 1024; x += 260) ctx.fillRect(x, y, 3, 256 / rows);
  }
  tex.update();
  const mat = new StandardMaterial("walkway", scene);
  mat.diffuseTexture = tex;
  mat.specularColor = new Color3(0.05, 0.05, 0.05);
  const deck = MeshBuilder.CreateGround(WALK_SURFACE, { width: w, height: d }, scene);
  deck.material = mat;
  deck.position.set((ENTRANCE.minX + ENTRANCE.maxX) / 2, 0.005, 0);
  deck.receiveShadows = true;

  // The doorway's own floor, so there's no grass gap under the door.
  const sill = MeshBuilder.CreateGround(WALK_SURFACE, { width: WALL_T + 0.1, height: DOOR_HALF_W * 2 }, scene);
  sill.material = mat;
  sill.position.set(ROOM_HALF_X, 0.006, 0);
}

/** A white frame in the wall's opening and the door itself, swung open
 * against the outside wall. */
function buildDoor(scene: Scene, shadows: ShadowGenerator): void {
  const frameMat = new StandardMaterial("doorFrame", scene);
  frameMat.diffuseColor = new Color3(0.95, 0.95, 0.93);
  const depth = WALL_T + 0.08;
  const post = (z: number) => {
    const m = MeshBuilder.CreateBox("doorFrame", { width: depth, height: DOOR_H, depth: 0.12 }, scene);
    m.material = frameMat;
    m.position.set(ROOM_HALF_X, DOOR_H / 2, z);
    m.isPickable = false;
  };
  post(-DOOR_HALF_W - 0.06);
  post(DOOR_HALF_W + 0.06);
  const top = MeshBuilder.CreateBox("doorFrame", { width: depth, height: 0.14, depth: DOOR_HALF_W * 2 + 0.24 }, scene);
  top.material = frameMat;
  top.position.set(ROOM_HALF_X, DOOR_H + 0.07, 0);
  top.isPickable = false;

  const leafMat = new StandardMaterial("doorLeaf", scene);
  leafMat.diffuseColor = new Color3(0.86, 0.88, 0.9);
  const leafW = DOOR_HALF_W * 2 - 0.1;
  const leaf = MeshBuilder.CreateBox("doorLeaf", { width: 0.06, height: DOOR_H - 0.05, depth: leafW }, scene);
  leaf.material = leafMat;
  // Hinged at the opening's south edge and swung outward almost flat against
  // the outside wall, so it never stands in anyone's way.
  const hingeZ = DOOR_HALF_W;
  const angle = (170 * Math.PI) / 180;
  leaf.rotation.y = -angle;
  leaf.position.set(
    ROOM_HALF_X + WALL_T / 2 + 0.04 + Math.sin(angle) * (leafW / 2),
    (DOOR_H - 0.05) / 2,
    hingeZ - Math.cos(angle) * (leafW / 2),
  );
  leaf.isPickable = false;
  shadows.addShadowCaster(leaf);
}

/** A flat-lying canvas, readable for someone walking from the spawn toward
 * the door (text "up" points west, into the cafe). */
function floorText(scene: Scene, name: string, lines: string[], x: number, width: number): void {
  const texW = 1024;
  const texH = Math.round(128 * lines.length);
  const tex = new DynamicTexture(name, { width: texW, height: texH }, scene, true);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, texW, texH);
  ctx.fillStyle = "rgba(20, 20, 24, 0.82)";
  ctx.fillRect(0, 0, texW, texH);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach((line, i) => {
    ctx.font = `${i === 0 ? 700 : 500} ${i === 0 ? 66 : 50}px "Microsoft JhengHei", "Segoe UI", sans-serif`;
    ctx.fillText(line, texW / 2, 64 + i * 128, texW - 40);
  });
  tex.update();
  const mat = new StandardMaterial(name, scene);
  mat.diffuseTexture = tex;
  mat.opacityTexture = tex;
  mat.emissiveColor = new Color3(0.35, 0.35, 0.35);
  mat.specularColor = Color3.Black();
  const plane = MeshBuilder.CreatePlane(name, { width, height: (width * texH) / texW }, scene);
  plane.material = mat;
  plane.rotation.x = Math.PI / 2; // lie flat, readable face up
  plane.rotation.y = FACE_EAST;
  plane.position.set(x, 0.02, 0);
  plane.isPickable = false;
}

function buildFloorSigns(scene: Scene): void {
  floorText(scene, "signMove", ["歡迎！Welcome!", "WASD / 方向鍵走路，或點地板走過去"], SPAWN.x - 2.2, 4.4);
  floorText(scene, "signSit", ["進門後點一張椅子坐下", "坐下就能跟同桌的人說話 · 等活動開始"], ROOM_HALF_X + 5.6, 4.4);
}

/** A board on a stand, facing arrivals. */
function standBoard(
  scene: Scene,
  shadows: ShadowGenerator,
  name: string,
  z: number,
  title: string,
  lines: string[],
  bg: string,
): void {
  const x = ROOM_HALF_X + 4;
  const w = 1.7;
  const h = 1.1;
  const standMat = new StandardMaterial(`${name}Stand`, scene);
  standMat.diffuseColor = new Color3(0.55, 0.58, 0.62);
  const pole = MeshBuilder.CreateCylinder(`${name}Pole`, { diameter: 0.07, height: 1.2 }, scene);
  pole.material = standMat;
  pole.position.set(x, 0.6, z);
  pole.isPickable = false;
  const foot = MeshBuilder.CreateBox(`${name}Foot`, { width: 0.5, height: 0.05, depth: 0.8 }, scene);
  foot.material = standMat;
  foot.position.set(x, 0.025, z);
  foot.isPickable = false;
  const back = MeshBuilder.CreateBox(`${name}Back`, { width: 0.06, height: h + 0.08, depth: w + 0.08 }, scene);
  back.material = standMat;
  back.position.set(x - 0.04, 1.2 + h / 2, z);
  back.isPickable = false;
  shadows.addShadowCaster(back);

  const texW = 768;
  const texH = Math.round((texW * h) / w);
  const tex = new DynamicTexture(name, { width: texW, height: texH }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, texW, texH);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 64px "Microsoft JhengHei", "Segoe UI", sans-serif`;
  ctx.fillText(title, texW / 2, 80, texW - 40);
  ctx.font = `500 38px "Microsoft JhengHei", "Segoe UI", sans-serif`;
  lines.forEach((line, i) => ctx.fillText(line, texW / 2, 175 + i * 62, texW - 50));
  tex.update();
  const mat = new StandardMaterial(name, scene);
  mat.diffuseTexture = tex;
  mat.emissiveColor = new Color3(0.4, 0.4, 0.4);
  mat.specularColor = Color3.Black();
  const face = MeshBuilder.CreatePlane(name, { width: w, height: h }, scene);
  face.material = mat;
  face.rotation.y = FACE_EAST;
  face.position.set(x + 0.005, 1.2 + h / 2, z);
  face.isPickable = false;
}

function buildBoards(scene: Scene, shadows: ShadowGenerator): void {
  standBoard(scene, shadows, "boardWelcome", -2.45, "英語咖啡廳", ["English Speaking Cafe", "只講英文、慢慢說沒關係", "Speak English, take your time"], "#1f5c45");
  standBoard(scene, shadows, "boardHelp", 2.45, "第一次來？", ["點門口的 Guide 看規則", "New here? Click the Guide", "to learn how it works"], "#2d3e70");
}

/** A few low-poly trees around the building. */
function buildTrees(scene: Scene, shadows: ShadowGenerator): void {
  const trunkMat = new StandardMaterial("trunk", scene);
  trunkMat.diffuseColor = new Color3(0.42, 0.3, 0.2);
  const leafMat = new StandardMaterial("leaves", scene);
  leafMat.diffuseColor = new Color3(0.27, 0.5, 0.3);
  leafMat.specularColor = Color3.Black();
  const spots: [number, number, number][] = [
    [19, -6.5, 1.1], [23, 7, 1.3], [28.5, -4.5, 1], [29, 4, 1.2], [17.5, 7.5, 0.9],
    [25, -9, 1.4], [10, 14, 1.2], [-4, 14.5, 1], [2, -14, 1.3], [-12, -14, 1.1], [-18, 4, 1.2], [-18, -6, 1],
  ];
  for (const [x, z, s] of spots) {
    const trunk = MeshBuilder.CreateCylinder("trunk", { diameter: 0.3 * s, height: 1.2 * s, tessellation: 6 }, scene);
    trunk.material = trunkMat;
    trunk.position.set(x, 0.6 * s, z);
    trunk.isPickable = false;
    const crown = MeshBuilder.CreateCylinder(
      "leaves",
      { diameterTop: 0, diameterBottom: 2.2 * s, height: 3 * s, tessellation: 7 },
      scene,
    );
    crown.material = leafMat;
    crown.position.set(x, 1.2 * s + 1.5 * s, z);
    crown.isPickable = false;
    shadows.addShadowCaster(crown);
  }
}

/** The rules guide: an avatar with a cap and a name tag, standing by the
 * door, facing arrivals. Every mesh is named GUIDE_MESH so it clicks as one. */
function buildGuide(scene: Scene, shadows: ShadowGenerator): GuideHandle {
  const root = createAvatar(scene, "#f2a93b", shadows);
  root.position.set(GUIDE_POS.x, 0, GUIDE_POS.z);
  root.rotation.y = Math.PI / 2 - 0.35; // facing east, turned a little toward the walkway's middle

  const capMat = new StandardMaterial("guideCap", scene);
  capMat.diffuseColor = new Color3(0.15, 0.32, 0.6);
  const cap = MeshBuilder.CreateCylinder("guideCap", { diameter: 0.5, height: 0.16, tessellation: 16 }, scene);
  cap.material = capMat;
  cap.position.y = AVATAR_HEIGHT - 0.02;
  cap.parent = root;
  const brim = MeshBuilder.CreateBox("guideCap", { width: 0.4, height: 0.03, depth: 0.26 }, scene);
  brim.material = capMat;
  brim.position.set(0, AVATAR_HEIGHT - 0.08, 0.3);
  brim.parent = root;

  const tagW = 1.15;
  const tagH = 0.25;
  const texW = 360;
  const texH = Math.round((texW * tagH) / tagW);
  const tex = new DynamicTexture("guideTag", { width: texW, height: texH }, scene, false);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, texW, texH);
  ctx.fillStyle = "rgba(37, 84, 160, 0.92)";
  ctx.beginPath();
  ctx.roundRect(2, 2, texW - 4, texH - 4, texH / 2 - 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.font = `600 ${Math.round(texH * 0.5)}px "Segoe UI Emoji", "Microsoft JhengHei", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(`ℹ️ ${GUIDE_NAME} · 點我看規則`, texW / 2, texH / 2 + 2, texW - 24);
  tex.update();
  const tagMat = new StandardMaterial("guideTag", scene);
  tagMat.disableLighting = true;
  tagMat.emissiveTexture = tex;
  tagMat.opacityTexture = tex;
  tagMat.backFaceCulling = false;
  const tag = MeshBuilder.CreatePlane("guideTag", { width: tagW, height: tagH }, scene);
  tag.material = tagMat;
  tag.billboardMode = Mesh.BILLBOARDMODE_ALL;
  tag.position.y = AVATAR_HEIGHT + 0.35;
  tag.parent = root;

  const bubble = speechBubble(scene, GUIDE_GREETING);
  bubble.parent = root;
  bubble.position.y = AVATAR_HEIGHT + 0.95;
  bubble.setEnabled(false);

  for (const m of root.getChildMeshes()) m.name = GUIDE_MESH;
  tag.isPickable = true;
  return { showGreeting: (on) => bubble.setEnabled(on) };
}

/** A white rounded speech bubble that always faces the camera. */
function speechBubble(scene: Scene, text: string): Mesh {
  const w = 2.2;
  const h = 0.7;
  const texW = 704;
  const texH = Math.round((texW * h) / w);
  const tex = new DynamicTexture("guideBubble", { width: texW, height: texH }, scene, false);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, texW, texH);
  const tail = 22;
  ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
  ctx.beginPath();
  ctx.roundRect(4, 4, texW - 8, texH - 8 - tail, 26);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(texW / 2 - 18, texH - 4 - tail);
  ctx.lineTo(texW / 2, texH - 4);
  ctx.lineTo(texW / 2 + 18, texH - 4 - tail);
  ctx.fill();
  ctx.fillStyle = "#1d2433";
  ctx.font = `500 30px "Segoe UI Emoji", "Segoe UI", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  // Two lines, split at the sentence nearest the middle.
  const cut = text.indexOf(". ", Math.floor(text.length / 3));
  const lines = cut > 0 ? [text.slice(0, cut + 1), text.slice(cut + 2)] : [text];
  const boxH = texH - 8 - tail;
  lines.forEach((l, i) => ctx.fillText(l, texW / 2, 4 + (boxH * (i + 1)) / (lines.length + 1), texW - 40));
  tex.update();
  const mat = new StandardMaterial("guideBubble", scene);
  mat.disableLighting = true;
  mat.emissiveTexture = tex;
  mat.opacityTexture = tex;
  mat.backFaceCulling = false;
  const plane = MeshBuilder.CreatePlane("guideBubble", { width: w, height: h }, scene);
  plane.material = mat;
  plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
  plane.isPickable = false;
  return plane;
}
