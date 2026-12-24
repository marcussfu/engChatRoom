import {
  Color3,
  MeshBuilder,
  StandardMaterial,
  TransformNode,
  Vector3,
  type AnimationGroup,
  type Scene,
  type ShadowGenerator,
  type Skeleton,
} from "@babylonjs/core";
import { CLIPS, MODEL_SCALE, SIT_LIFT, loadCharacter, type CharacterName } from "./characters";

export const AVATAR_HEIGHT = 1.7;
export const AVATAR_RADIUS = 0.32;
export const EYE_HEIGHT = 1.5;

export type Pose = "idle" | "walk" | "sit";

/** The walk clip's stride is short for our walking speed (3.4 m/s); playing
 * it faster keeps the feet from sliding much. */
const WALK_SPEED = 1.6;

/**
 * One avatar in the scene. `root` sits on the floor at the avatar's position
 * and faces +Z; move and turn it freely. Until (or unless) its character model
 * loads, it shows the old placeholder: a coloured capsule with a "nose" box.
 */
export interface AvatarHandle {
  readonly root: TransformNode;
  setPose(pose: Pose): void;
  /** Hide the body (first person) — remembered across a model swap. */
  setVisible(visible: boolean): void;
  /** Swap in another character model (e.g. once our id, and so our character, is known). */
  setCharacter(name: CharacterName): void;
  /** Re-tint the placeholder (the model has its own colours). */
  setColor(color: string): void;
  /** Play the cheer clip once, then return to the current pose. */
  cheer(): void;
}

export interface AvatarOptions {
  ai?: boolean;
  character?: CharacterName;
  /** Name every body mesh this (e.g. the guide's, so it clicks as one). */
  meshName?: string;
}

const redrawHooks = new WeakMap<Scene, () => void>();

/** Called whenever an avatar changes on its own (a model finished loading, a
 * one-off clip ended) — the render-on-demand loop needs a few frames then. */
export function onAvatarsChanged(scene: Scene, fn: () => void): void {
  redrawHooks.set(scene, fn);
}

export function createAvatar(
  scene: Scene,
  color: string,
  shadows?: ShadowGenerator,
  opts: AvatarOptions = {},
): AvatarHandle {
  const root = new TransformNode("avatar", scene);
  const placeholder = buildPlaceholder(scene, root, color, shadows, opts.meshName);
  if (opts.ai) addHalo(root, Color3.FromHexString(color), scene);

  let pose: Pose = "idle";
  let visible = true;
  let model: Loaded | null = null;
  let wanted: CharacterName | undefined;
  let cheering = false;

  const redraw = () => redrawHooks.get(scene)?.();

  const playPose = () => {
    if (!model || cheering) return;
    const clip = pose === "walk" ? CLIPS.walk : pose === "sit" ? CLIPS.sit : CLIPS.idle;
    for (const g of model.groups.values()) if (g.name !== clip) g.stop();
    const g = model.groups.get(clip);
    if (g && !g.isPlaying) g.start(true, pose === "walk" ? WALK_SPEED : 1);
    model.node.position.y = pose === "sit" ? SIT_LIFT : 0;
  };

  const handle: AvatarHandle = {
    root,
    setPose(p) {
      if (p === pose) return;
      pose = p;
      playPose();
    },
    setVisible(v) {
      visible = v;
      for (const m of root.getChildMeshes()) m.isVisible = v;
    },
    setCharacter(name) {
      if (name === wanted) return;
      wanted = name;
      loadCharacter(scene, name).then(
        (container) => {
          if (root.isDisposed() || wanted !== name) return;
          model?.dispose();
          model = instantiate(container, root, shadows, opts.meshName);
          placeholder.setEnabled(false);
          for (const m of root.getChildMeshes()) m.isVisible = visible;
          cheering = false;
          playPose();
          redraw();
        },
        (err: unknown) => {
          if (import.meta.env.DEV) console.warn(`[avatar] ${name} failed to load; keeping the capsule`, err);
        },
      );
    },
    setColor(c) {
      recolorPlaceholder(placeholder, c);
    },
    cheer() {
      const g = model?.groups.get(CLIPS.cheer);
      if (!model || !g || pose === "walk") return;
      cheering = true;
      for (const other of model.groups.values()) if (other !== g) other.stop();
      g.start(false, 1);
      g.onAnimationGroupEndObservable.addOnce(() => {
        cheering = false;
        playPose();
        redraw();
      });
    },
  };

  root.onDisposeObservable.addOnce(() => model?.dispose());
  if (opts.character) handle.setCharacter(opts.character);
  return handle;
}

interface Loaded {
  node: TransformNode;
  groups: Map<string, AnimationGroup>;
  dispose(): void;
}

function instantiate(
  container: Awaited<ReturnType<typeof loadCharacter>>,
  root: TransformNode,
  shadows: ShadowGenerator | undefined,
  meshName: string | undefined,
): Loaded {
  // Keep the names as they are: clips are looked up by name.
  const inst = container.instantiateModelsToScene((n) => n, false, { doNotInstantiate: true });
  const node = new TransformNode("avatarModel", root.getScene());
  node.parent = root;
  node.scaling.setAll(MODEL_SCALE);
  for (const n of inst.rootNodes) n.parent = node;

  for (const m of node.getChildMeshes()) {
    if (meshName) m.name = meshName;
    m.receiveShadows = true;
    shadows?.addShadowCaster(m);
  }
  const groups = new Map<string, AnimationGroup>();
  for (const g of inst.animationGroups) {
    g.stop();
    groups.set(g.name, g);
  }
  const skeletons: Skeleton[] = inst.skeletons;
  return {
    node,
    groups,
    dispose() {
      for (const g of groups.values()) g.dispose();
      for (const s of skeletons) s.dispose();
      for (const m of node.getChildMeshes()) shadows?.removeShadowCaster(m);
      node.dispose();
    },
  };
}

/** The Phase 0 capsule, kept as the stand-in while a model loads (or if it can't). */
function buildPlaceholder(
  scene: Scene,
  root: TransformNode,
  color: string,
  shadows: ShadowGenerator | undefined,
  meshName: string | undefined,
): TransformNode {
  const holder = new TransformNode("avatarPlaceholder", scene);
  holder.parent = root;
  const c = Color3.FromHexString(color);

  const bodyMat = new StandardMaterial("avatarBody", scene);
  bodyMat.diffuseColor = c;
  bodyMat.specularColor = new Color3(0.1, 0.1, 0.1);
  const body = MeshBuilder.CreateCapsule(
    meshName ?? "avatarBody",
    { height: AVATAR_HEIGHT, radius: AVATAR_RADIUS, tessellation: 12, subdivisions: 1 },
    scene,
  );
  body.material = bodyMat;
  body.position.y = AVATAR_HEIGHT / 2;
  body.parent = holder;

  const noseMat = new StandardMaterial("avatarNose", scene);
  noseMat.diffuseColor = c.scale(0.55);
  const nose = MeshBuilder.CreateBox(meshName ?? "avatarNose", { width: 0.18, height: 0.18, depth: 0.22 }, scene);
  nose.material = noseMat;
  nose.position = new Vector3(0, AVATAR_HEIGHT * 0.72, AVATAR_RADIUS + 0.05);
  nose.parent = holder;

  if (shadows) {
    shadows.addShadowCaster(body);
    shadows.addShadowCaster(nose);
  }
  return holder;
}

function recolorPlaceholder(holder: TransformNode, color: string): void {
  const c = Color3.FromHexString(color);
  for (const m of holder.getChildMeshes()) {
    const mat = m.material;
    if (mat instanceof StandardMaterial) {
      mat.diffuseColor = mat.name === "avatarNose" ? c.scale(0.55) : c;
    }
  }
}

/** A softly glowing ring floating over an AI partner's head (M4), so it
 * reads as an AI at a glance, even from behind or without its name tag in
 * view. Unlit (emissive only) and shadowless: a marker, not part of the body. */
function addHalo(root: TransformNode, c: Color3, scene: Scene): void {
  const mat = new StandardMaterial("avatarHalo", scene);
  mat.disableLighting = true;
  mat.emissiveColor = Color3.Lerp(c, Color3.White(), 0.45);
  mat.alpha = 0.9;
  const halo = MeshBuilder.CreateTorus(
    "avatarHalo",
    { diameter: 0.44, thickness: 0.05, tessellation: 24 },
    scene,
  );
  halo.material = mat;
  halo.position.y = AVATAR_HEIGHT + 0.1;
  halo.parent = root;
}
