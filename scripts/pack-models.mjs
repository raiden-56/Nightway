// Welds, quantises and compresses the Blender exports.  node scripts/pack-models.mjs <glb dir>
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, weld } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";
import { copyFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const src = process.argv[2], out = "public/models";
await MeshoptEncoder.ready;
await Promise.all(readdirSync(src).map(async (f) => {
  if (f.endsWith(".json")) return copyFileSync(join(src, f), join(out, f));
  if (!f.endsWith(".glb")) return;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
  const doc = await io.read(join(src, f));
  await doc.transform(dedup(), weld(), prune({ keepLeaves: true, keepExtras: true, keepAttributes: true }), meshopt({ encoder: MeshoptEncoder, level: "medium", quantizePosition: 16, quantizeNormal: 10, quantizeTexcoord: 14 }));
  await io.write(join(out, f), doc);
  console.log(f, (statSync(join(src, f)).size / 1024) | 0, "KB ->", (statSync(join(out, f)).size / 1024) | 0, "KB");
}));
