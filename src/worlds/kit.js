// Model files for the world tests: the nature kit (public/models/nature.glb, Quaternius Stylized Nature MegaKit, CC0, made by
// scripts/prep-nature.mjs) and the Quaternius low-poly wolf (wolf_quaternius.glb, CC0), for comparing with the shapes made in code.
// Each kit model becomes one or more instanced "kinds" (one per material), so scatter code places a model with addModel().
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SkeletonUtils } from 'three/examples/jsm/utils/SkeletonUtils.js'; // r128 exports it as one object
const cloneSkinned = o => SkeletonUtils.clone(o);

const BASE = '../models/'; // this page lives one folder down (/worlds/), the models at the site root
const loader = new GLTFLoader();
const load = url => new Promise((ok, no) => loader.load(url, ok, undefined, no));

// r128's BufferAttribute doesn't denormalize, and the kit's geometry is quantized: copy attributes out as plain floats.
function toFloat(a) {
  if (a.isInterleavedBufferAttribute || !(a.array instanceof Float32Array) || a.normalized) {
    const n = a.count, k = a.itemSize, out = new Float32Array(n * k), arr = a.isInterleavedBufferAttribute ? a.data.array : a.array;
    const div = !a.normalized ? 1 : arr instanceof Int8Array ? 127 : arr instanceof Uint8Array ? 255 : arr instanceof Int16Array ? 32767 : arr instanceof Uint16Array ? 65535 : 1;
    const get = [a.getX, a.getY, a.getZ, a.getW];
    for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) out[i * k + j] = Math.max(-1, get[j].call(a, i) / div);
    return new T.BufferAttribute(out, k);
  }
  return a;
}
// a flat, light-cheap material that keeps the kit's painted textures (raw colours, like the rest of the world)
function kitMaterial(m) {
  const map = m.map || null; if (map) map.encoding = T.LinearEncoding;
  const cut = m.alphaTest > 0 || m.transparent;
  return new T.MeshLambertMaterial({ map, color: m.color ? m.color.clone() : 0xffffff, alphaTest: cut ? .5 : 0, side: cut ? T.DoubleSide : T.FrontSide });
}

// name -> [{ geo, mat }]: each model's meshes with their node transforms baked in
export async function loadNature() {
  const gltf = await load(BASE + 'nature.glb'), out = {}, mats = new Map();
  gltf.scene.updateMatrixWorld(true);
  for (const top of gltf.scene.children) {
    const inv = new T.Matrix4().copy(top.matrixWorld).invert(), parts = [];
    top.traverse(o => {
      if (!o.isMesh) return;
      const g = new T.BufferGeometry();
      for (const k of ['position', 'normal', 'uv']) if (o.geometry.attributes[k]) g.setAttribute(k, toFloat(o.geometry.attributes[k]));
      if (o.geometry.index) g.setIndex(o.geometry.index.clone());
      g.applyMatrix4(new T.Matrix4().multiplyMatrices(inv, o.matrixWorld));
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!mats.has(o.material)) mats.set(o.material, kitMaterial(o.material));
      parts.push({ geo: g, mat: mats.get(o.material) });
    });
    out[top.name] = parts;
  }
  return out;
}
// register a loaded kit's models as instanced kinds: "<model>#<part>"; grow(name) picks each model's grow rule
export function kitKinds(nature, grow) {
  const kinds = {};
  for (const name in nature) nature[name].forEach((p, i) => { kinds[name + '#' + i] = { geo: p.geo, mat: p.mat, grow: grow(name) }; });
  return kinds;
}
// place a whole model (all its parts share the placement)
export function addModel(nature, add, name, x, s, o) { const parts = nature[name] || []; for (let i = 0; i < parts.length; i++) add(name + '#' + i, x, s, o); }

// ---------- the Quaternius wolf: a skinned, animated low-poly wolf (Idle and Walking; the walk is sped up to run) ----------
let wolfSrc = null;
export async function loadKitWolf() {
  const gltf = await load(BASE + 'wolf_quaternius.glb');
  gltf.scene.traverse(o => { if (o.isMesh) { o.material = kitMaterial(o.material); o.frustumCulled = false; } });
  const box = new T.Box3().setFromObject(gltf.scene), size = box.getSize(new T.Vector3());
  wolfSrc = { scene: gltf.scene, clips: gltf.animations, h: size.y, len: Math.max(size.x, size.z), lenAxis: size.x > size.z ? 'x' : 'z', minY: box.min.y };
  return wolfSrc;
}
export function makeKitWolf(scale = 1) {
  const g = new T.Group(); g.rotation.order = 'YXZ';
  const body = new T.Group(); g.add(body);
  const m = cloneSkinned(wolfSrc.scene); body.add(m);
  const k = 1.45 / wolfSrc.h; // about the same height as the furred wolf
  m.scale.setScalar(k); m.position.y = -wolfSrc.minY * k;
  if (wolfSrc.lenAxis === 'x') m.rotation.y = Math.PI / 2; // face -z like everything else (checked by eye: see the side camera)
  const mixer = new T.AnimationMixer(m);
  const clip = n => wolfSrc.clips.find(c => new RegExp(n, 'i').test(c.name));
  const walk = mixer.clipAction(clip('walk') || wolfSrc.clips[0]), idle = clip('idle') ? mixer.clipAction(clip('idle')) : null;
  walk.play(); if (idle) { idle.play(); idle.weight = 0; }
  // footfalls for the flowers: the clip has no feet we can find by name, so four markers under the body take turns
  const feet = [[-.15, -.5], [.15, -.45], [-.15, .45], [.15, .5]].map(([x, z]) => { const o = new T.Object3D(); o.position.set(x, 0, z); body.add(o); return { foot: o }; });
  let ph = 0, last = 0;
  g.userData = {
    body, legs: feet, kitWolf: true,
    anim(dt, v, amp, t, onStep) {
      walk.timeScale = .6 + v * .32; walk.weight = Math.min(1, v / 1.5); if (idle) idle.weight = 1 - walk.weight;
      mixer.update(dt);
      ph += dt * v / (1.6 * g.scale.x); const p = ph % 1, step = Math.floor(p * 4);
      if (step !== last && onStep) onStep(feet[step]); last = step;
    },
  };
  g.scale.setScalar(scale);
  return g;
}
export const kitWolfReady = () => !!wolfSrc;
