import "@babylonjs/loaders/glTF";
import { LoadAssetContainerAsync, type AssetContainer, type Scene } from "@babylonjs/core";

// The avatar models (docs/PLAN.md "真角色模型"): Kenney's "Mini Characters"
// (CC0), slimmed by scripts/build-characters.mjs into public/models/characters/.
// Every character shares one 7-bone rig (root, legs, torso, arms, head) and
// the same clips, so any of them plays the same poses.

/** Everyday people a player can be. Keep in step with build-characters.mjs. */
export const PLAYER_CHARACTERS = [
  "female-a", "female-b", "female-c", "female-d", "female-e", "female-f",
  "male-a", "male-b", "male-c", "male-d", "male-e", "male-f", "male-g",
] as const;

export type CharacterName = (typeof PLAYER_CHARACTERS)[number] | "robot" | "worker";

/** AI partners are robots: an AI at a glance, and no guessing a gender for a persona. */
export const AI_CHARACTER: CharacterName = "robot";
/** The entrance guide wears a hard hat. */
export const GUIDE_CHARACTER: CharacterName = "worker";

/** The models are ~0.67 m tall; this makes them ~1.55 m, about the old capsule. */
export const MODEL_SCALE = 2.3;
/** The "sit" clip drops the hips to the floor (sitting on the ground); lifting
 * the model this much puts them on a chair's seat pad (top at 0.46 m). */
export const SIT_LIFT = 0.4;

/** Clip names in the models. */
export const CLIPS = { idle: "idle", walk: "walk", sit: "sit", cheer: "emote-yes" } as const;

/** Until players can pick (avatar customisation), everyone gets a character
 * from their id — the same on every client, so all see the same person. */
export function characterFor(id: string): CharacterName {
  // FNV-1a: cheap, and spreads short hex ids evenly.
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return PLAYER_CHARACTERS[(h >>> 0) % PLAYER_CHARACTERS.length];
}

export function characterUrl(name: CharacterName): string {
  return `${import.meta.env.BASE_URL}models/characters/${name}.glb`;
}

const cache = new WeakMap<Scene, Map<CharacterName, Promise<AssetContainer>>>();

/** Loads a character once per scene; every avatar of it instantiates a copy
 * (own skeleton and clips) from the same container. */
export function loadCharacter(scene: Scene, name: CharacterName): Promise<AssetContainer> {
  let byName = cache.get(scene);
  if (!byName) {
    byName = new Map();
    cache.set(scene, byName);
  }
  let p = byName.get(name);
  if (!p) {
    p = LoadAssetContainerAsync(characterUrl(name), scene);
    // A failed load (offline, missing file) may be retried by a later avatar.
    p.catch(() => byName.delete(name));
    byName.set(name, p);
  }
  return p;
}
