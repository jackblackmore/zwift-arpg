// Builds public/models/nature.glb, the nature kit for the world tests (/worlds/), from Quaternius's Stylized Nature MegaKit (CC0).
// Keeps only the models the worlds use, simplifies what it can (the leaves are separate cards, so trees stay 3-9k triangles),
// drops the normal maps, shrinks the textures to 512 px (JPEG where there's no cut-out) and quantizes the geometry: a few MB instead of 100.
// Also copies a converted Quaternius wolf (Animal Pack Vol.2, CC0) to public/models/wolf_quaternius.glb for comparison.
//
// Usage: download and unzip https://opengameart.org/content/stylized-nature-megakit (stylized_nature_megakitstandard.zip), then
//   MEGAKIT=/path/to/unzipped node scripts/prep-nature.mjs
// The wolf: unzip "Animal Pack Vol.2 by @Quaternius" from https://opengameart.org/content/animated-animales-low-poly and convert
// its FBX with FBX2glTF (npx fbx2gltf --binary --input Wolf.fbx --output wolf), then pass WOLF=/path/to/wolf.glb.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { simplify, weld, textureCompress, prune, dedup, quantize } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mergeModels, kb } from './gltf-lib.mjs';

const SRC = join(process.env.MEGAKIT || '/tmp/megakit', 'glTF');
const OUT = 'public/models', TMP = join(tmpdir(), 'prep-nature');
mkdirSync(OUT, { recursive: true }); mkdirSync(TMP, { recursive: true });
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS); // quantize() writes KHR_mesh_quantization

// what the worlds use, and how far to simplify each (fraction of triangles kept)
const KEEP = {
  CommonTree_1: .3, CommonTree_2: .3, CommonTree_3: .35, CommonTree_4: .35, CommonTree_5: .4,
  Pine_1: .35, Pine_2: .35, Pine_3: .3, Pine_4: .35, Pine_5: .5,
  TwistedTree_1: .2,
  DeadTree_1: .25, DeadTree_2: .25,
  Bush_Common: .6, Bush_Common_Flowers: .6,
  Flower_3_Group: 1, Flower_4_Group: .7, Flower_3_Single: 1, Flower_4_Single: 1,
  Fern_1: 1, Plant_1_Big: 1, Plant_7_Big: 1, Clover_1: 1,
  Grass_Common_Tall: 1, Grass_Wispy_Tall: 1, Grass_Common_Short: 1,
  Mushroom_Common: .6,
  Rock_Medium_1: 1, Rock_Medium_2: 1, Rock_Medium_3: 1, Pebble_Round_1: 1, Pebble_Round_3: 1,
};

await MeshoptSimplifier.ready;
const files = [];
for (const [name, ratio] of Object.entries(KEEP)) {
  const doc = await io.read(join(SRC, name + '.gltf'));
  for (const m of doc.getRoot().listMaterials()) { m.setNormalTexture(null); m.setMetallicFactor(0); m.setRoughnessFactor(1); if (/Bark/.test(m.getName())) m.setAlphaMode('OPAQUE'); } // bark is solid (lets it go to JPEG)
  if (ratio < 1) await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error: .06 }));
  const out = join(TMP, name + '.glb'); await io.write(out, doc); files.push(out);
}
const merged = join(TMP, 'nature-merged.glb');
await mergeModels(files, merged);
const doc = await io.read(merged);
// opaque textures (bark, rock, mushroom) as JPEG; leaves, grass and flowers keep PNG for their cut-out edges
await doc.transform(prune(), dedup(), quantize(),
  textureCompress({ encoder: sharp, resize: [512, 512], targetFormat: 'jpeg', quality: 82, pattern: /Bark|Rock|Mushroom/ }),
  textureCompress({ encoder: sharp, resize: [512, 512], targetFormat: 'png', pattern: /Leaves|Leaf|Grass|Flowers/ }));
await io.write(join(OUT, 'nature.glb'), doc);
console.log('nature.glb', Object.keys(KEEP).length, 'models', kb(join(OUT, 'nature.glb')));

if (process.env.WOLF && existsSync(process.env.WOLF)) { copyFileSync(process.env.WOLF, join(OUT, 'wolf_quaternius.glb')); console.log('wolf_quaternius.glb', kb(join(OUT, 'wolf_quaternius.glb'))); }
