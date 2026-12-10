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

// ---------- the Quaternius wolf (Animal Pack Vol.2, CC0): its own clips only walk, so it runs on a gallop driven in code ----------
// The bones have generic names (three.js drops the dots: Bone.001 loads as Bone001); the layout is: Bone (hips) > Bone.001 (spine) > Bone.002 (neck) > Bone.003 (head);
// front legs Bone.014-016 and Bone.017-019 off the spine; hind legs Bone.008-010 and Bone.011-013 and the tail Bone.004-007 off the hips.
// Each bone turns about the wolf's own side-to-side axis (worked out from the rest pose), so the gait reads the same as the furred wolf's.
let wolfSrc = null;
const COAT = { back: new T.Color('#4c5260'), side: new T.Color('#8a909c'), belly: new T.Color('#e2dccd'), paw: new T.Color('#3a3d45'), moss: new T.Color('#6f9e5c'), nose: new T.Color('#24262c') };
export async function loadKitWolf() {
  const gltf = await load(BASE + 'wolf_quaternius.glb');
  const wrap = new T.Group(); wrap.add(gltf.scene); wrap.updateMatrixWorld(true);
  const bone = n => gltf.scene.getObjectByName(n), P = n => bone(n).getWorldPosition(new T.Vector3());
  // turn it to face -z (head ahead of the hips), like everything else
  const d = P('Bone003').sub(P('Bone'));
  wrap.rotation.y = Math.atan2(d.x, -d.z); wrap.updateMatrixWorld(true);
  const box = new T.Box3().setFromObject(wrap), size = box.getSize(new T.Vector3());
  // the coat: a dark saddle, grey sides, a cream belly and chest, darker paws, a dark nose, a stripe of moss along the back
  const hip = P('Bone'), head = P('Bone003');
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    o.frustumCulled = false;
    const g = o.geometry, pos = g.attributes.position, nor = g.attributes.normal, n = pos.count, col = new Float32Array(n * 3);
    const nm = new T.Matrix3().getNormalMatrix(o.matrixWorld), v = new T.Vector3(), w = new T.Vector3(), c = new T.Color();
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); w.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
      const along = (v.z - hip.z) / (head.z - hip.z), hgt = (v.y - box.min.y) / size.y; // 0 at the hips, 1 at the head
      c.copy(COAT.side).lerp(COAT.back, Math.max(0, Math.min(1, (w.y - .1) / .6)));
      if (w.y < -.2 || (along > .75 && along < 1.15 && w.z < -.4 && hgt < .75)) c.lerp(COAT.belly, .85);
      if (hgt < .12) c.lerp(COAT.paw, .7);
      if (w.y > .75 && along > .05 && along < .85) c.lerp(COAT.moss, .75);
      if (along > 1.35) c.lerp(COAT.nose, .8);
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    o.material = new T.MeshLambertMaterial({ vertexColors: true, skinning: !!o.isSkinnedMesh }); // r128 needs skinning set on the material
  });
  wolfSrc = { wrap, yaw: wrap.rotation.y, h: size.y, minY: box.min.y };
  return wolfSrc;
}
export function makeKitWolf(scale = 1) {
  const g = new T.Group(); g.rotation.order = 'YXZ';
  const body = new T.Group(); g.add(body);
  const m = cloneSkinned(wolfSrc.wrap.children[0]), k = 1.45 / wolfSrc.h; // about the height of the furred wolf
  const holder = new T.Group(); holder.rotation.y = wolfSrc.yaw; holder.add(m); holder.scale.setScalar(k); holder.position.y = -wolfSrc.minY * k;
  body.add(holder); g.updateMatrixWorld(true);
  const B = n => m.getObjectByName(n);
  // each bone's rest rotation, and the wolf's side axis (and up axis) expressed in its parent's frame
  const SIDE = new T.Vector3(1, 0, 0), UP = new T.Vector3(0, 1, 0), q = new T.Quaternion();
  const rig = {};
  for (const n of ['Bone', 'Bone001', 'Bone002', 'Bone003', 'Bone004', 'Bone005', 'Bone006', 'Bone007', 'Bone008', 'Bone009', 'Bone010', 'Bone011', 'Bone012', 'Bone013', 'Bone014', 'Bone015', 'Bone016', 'Bone017', 'Bone018', 'Bone019']) {
    const b = B(n); if (!b) continue;
    const pw = b.parent.getWorldQuaternion(new T.Quaternion()), gw = g.getWorldQuaternion(new T.Quaternion());
    const inv = pw.invert().multiply(gw); // group space -> parent space
    rig[n] = { b, q0: b.quaternion.clone(), side: SIDE.clone().applyQuaternion(inv).normalize(), up: UP.clone().applyQuaternion(inv).normalize() };
  }
  const turn = (n, a, sway = 0) => { const r = rig[n]; if (!r) return; r.b.quaternion.copy(r.q0); if (sway) r.b.quaternion.premultiply(q.setFromAxisAngle(r.up, sway)); r.b.quaternion.premultiply(q.setFromAxisAngle(r.side, a)); };
  // which leg is which: front legs hang off the spine, hind legs off the hips; left or right from where they sit
  const xOf = n => B(n).getWorldPosition(new T.Vector3()).x;
  const legs = [['Bone014', 1, .45], ['Bone017', 1, .55], ['Bone008', 0, 0], ['Bone011', 0, .1]].map(([top, front, off]) => {
    const i = +top.slice(4), names = [top, 'Bone' + String(i + 1).padStart(3, '0'), 'Bone' + String(i + 2).padStart(3, '0')];
    return { names, front, off, side: Math.sign(xOf(top)), foot: B(names[2] + '_end') || B(names[2]), last: 0 };
  });
  let ph = Math.random(), tailA = 0;
  const TAU = Math.PI * 2;
  g.userData = {
    body, legs, kitWolf: true,
    anim(dt, v, amp, t, onStep) {
      ph += dt * Math.max(.35, v) / (1.9 * g.scale.x);
      const s = Math.sin(ph * TAU);
      // the spine gathers and stretches; the head stays steady; the tail streams out at speed
      turn('Bone', Math.sin(ph * TAU + .9) * .07 * amp);
      turn('Bone001', -s * .12 * amp);
      turn('Bone002', -.15 * amp + s * .05 * amp);
      turn('Bone003', .1 * amp - Math.sin(ph * TAU + .9) * .05 * amp);
      tailA += (-.5 * Math.min(1, amp) - tailA) * Math.min(1, dt * 3);
      ['Bone004', 'Bone005', 'Bone006', 'Bone007'].forEach((n, i) => turn(n, tailA * (i ? .35 : 1) + .08 * Math.sin(t * 2.4 - i * .7), .15 * Math.sin(t * 3 - i * .6) * (1 - amp * .5)));
      for (const L of legs) {
        const p = (ph + L.off) % 1, a = Math.sin(p * TAU), lift = Math.max(0, Math.sin(p * TAU + 1.6));
        if (L.front) { turn(L.names[0], a * .75 * amp); turn(L.names[1], -lift * .35 * amp + Math.max(0, -a) * .3 * amp); turn(L.names[2], -lift * 1.1 * amp); }
        else { turn(L.names[0], a * .65 * amp); turn(L.names[1], -lift * .5 * amp); turn(L.names[2], lift * .6 * amp); }
        if (L.last < .75 && p >= .75 && onStep) onStep(L);
        L.last = p;
      }
      body.position.y = Math.abs(Math.sin(ph * TAU + .6)) * .08 * amp;
    },
  };
  g.scale.setScalar(scale);
  return g;
}
export const kitWolfReady = () => !!wolfSrc;
