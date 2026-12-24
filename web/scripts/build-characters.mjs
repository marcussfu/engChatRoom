// Builds the avatar models in public/models/characters/ from Kenney's
// "Mini Characters" pack (CC0, https://kenney.nl/assets/mini-characters).
//
//   node scripts/build-characters.mjs "<pack>/Models/GLB format"
//
// Each character ships with 32 animations; we keep only the ones the cafe
// plays, drop vertex tangents (the colormap material has no normal map), and
// embed the shared 10 KB colormap. The raw pack stays out of git.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, prune } from "@gltf-transform/functions";

/** Everyday people for players, plus the robot (AI partners) and the worker
 * (the entrance guide). Keep in step with src/engine/characters.ts. */
const CHARACTERS = [
  "female-a", "female-b", "female-c", "female-d", "female-e", "female-f",
  "male-a", "male-b", "male-c", "male-d", "male-e", "male-f", "male-g",
  "robot", "worker",
];
const KEEP_ANIMATIONS = new Set(["idle", "walk", "sit", "emote-yes"]);

const src = process.argv[2];
if (!src) {
  console.error('usage: node scripts/build-characters.mjs "<pack>/Models/GLB format"');
  process.exit(1);
}
const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, "..", "public", "models", "characters");
await mkdir(outDir, { recursive: true });

// The pack uses KHR_texture_transform (colormap UVs): it must be read, not dropped.
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
let total = 0;
for (const name of CHARACTERS) {
  const doc = await io.read(path.join(src, `character-${name}.glb`));
  const root = doc.getRoot();
  for (const anim of root.listAnimations()) {
    if (!KEEP_ANIMATIONS.has(anim.getName())) anim.dispose();
  }
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const tangent = prim.getAttribute("TANGENT");
      if (tangent) {
        prim.setAttribute("TANGENT", null);
        tangent.dispose();
      }
    }
  }
  await doc.transform(prune(), dedup());
  const kept = root.listAnimations().map((a) => a.getName()).sort();
  if (kept.length !== KEEP_ANIMATIONS.size) {
    throw new Error(`${name}: expected animations ${[...KEEP_ANIMATIONS]}, got ${kept}`);
  }
  const bytes = await io.writeBinary(doc);
  await writeFile(path.join(outDir, `${name}.glb`), bytes);
  total += bytes.byteLength;
  console.log(`${name}.glb  ${(bytes.byteLength / 1024).toFixed(1)} KB`);
}
console.log(`total ${(total / 1024).toFixed(1)} KB for ${CHARACTERS.length} characters`);
