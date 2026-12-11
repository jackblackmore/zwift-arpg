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

// ---------- the Quaternius wolf (Animal Pack Vol.2, CC0): its own clips only walk, so it gallops on key poses and IK written in code ----------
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
  // ---- the gallop: a dog's rotary gallop (after Muybridge), with the feet planned and the legs solved by IK ----
  // Work in the wolf's side plane, in model units: f forward, y up. Each foot follows a path: planted and sliding back under the
  // body while it bears weight (stance), then lifted, tucked and swung forward to land (swing). Two-bone IK turns the foot's
  // place into the two leg angles; angles are measured from straight down, forward positive. The spine gathers and stretches
  // between the two flights (gathered: legs under the body; extended: fore legs reaching, hind legs trailing).
  const fy = n => { const p = B(n).getWorldPosition(new T.Vector3()); body.worldToLocal(p); return p.divideScalar(k); }; // model units, facing -z, from the body
  const pl = n => { const p = fy(n); return { f: -p.z, y: p.y }; };
  const angOf = (a, b) => Math.atan2(b.f - a.f, -(b.y - a.y));
  const hip = pl('Bone'), chest = pl('Bone001'), ground = Math.min(pl('Bone016').y, pl('Bone010').y);
  const GAIT = { hind: [['Bone011', 0], ['Bone008', .14]], fore: [['Bone017', .46], ['Bone014', .62]] }; // trailing then leading foot of each pair, spread out so the feet roll 1-2-3-4 rather than land in pairs
  for (const L of legs) {
    const [a, b, c] = L.names.map(pl);
    Object.assign(L, { j0: a, L1: Math.hypot(b.f - a.f, b.y - a.y), L2: Math.hypot(c.f - b.f, c.y - b.y), A10: angOf(a, b), A20: angOf(b, c), home: c.f });
    L.off = (L.front ? GAIT.fore : GAIT.hind).find(x => x[0] === L.names[0])[1];
  }
  const STRIDE = 3.6, DUTY = { fore: .34, hind: .36 }; // metres per stride at scale 1; share of the stride each foot is down
  const rot = (P, C, a) => { const c = Math.cos(a), s = Math.sin(a), df = P.f - C.f, dy = P.y - C.y; return { f: C.f + c * df - s * dy, y: C.y + s * df + c * dy }; };
  const ss = x => x * x * (3 - 2 * x);
  let ph = Math.random(), tailA = 0, ampS = 0;
  const TAU = Math.PI * 2;
  g.userData = {
    body, legs, kitWolf: true,
    anim(dt, v, amp, t, onStep) {
      if (!g.userData.k) { g.userData.k = k; if (typeof window !== 'undefined') window.__wolfK = k; }
      ph = (ph + dt * Math.max(.6, v) / (STRIDE * g.scale.x)) % 1;
      if (typeof window !== 'undefined' && window.__wolfPose != null) { ph = window.__wolfPose; amp = 1; }
      ampS += (Math.min(1, amp) - ampS) * Math.min(1, dt * 2 + (window.__wolfPose != null ? 1 : 0)); const A = ampS;
      const unit = k; // one model unit, in the group's own (scaled) frame
      // the body: two flights a stride, so it rises twice; the spine gathers (arches) before the hind feet land, stretches after they push off
      const c = Math.cos(TAU * (ph - .93));
      const pitch = .06 * A * Math.sin(TAU * ph), theta = pitch + .1 * A * c, phi = -.27 * A * c;
      const bob = (.07 * Math.cos(2 * TAU * (ph - .43)) - .05) * A;
      turn('Bone', theta); turn('Bone001', phi);
      turn('Bone002', -(theta + phi) * .9 - .12 * A); turn('Bone003', .06 * A * Math.sin(TAU * ph + 1));
      tailA += (-.45 * A - tailA) * Math.min(1, dt * 3);
      ['Bone004', 'Bone005', 'Bone006', 'Bone007'].forEach((n, i) => turn(n, (i ? .25 : 1) * tailA - theta * (i ? 0 : 1) + .12 * A * Math.sin(TAU * ph - 1.2 - i * .8) + .05 * Math.sin(t * 2.4 - i * .7), .12 * Math.sin(t * 3 - i * .6) * (1 - A * .6)));
      body.position.y = bob * unit;
      for (const L of legs) {
        const D = L.front ? DUTY.fore : DUTY.hind, p = (ph - L.off + 1) % 1;
        const S = Math.min(1.25, STRIDE * D / (2 * unit)) * (.4 + .6 * A); // wide, so the swing comes from the hip and shoulder // half the distance the planted foot slides under the body
        // where the shoulder or hip is now
        let J = rot(L.j0, hip, theta); if (L.front) J = rot(J, rot(chest, hip, theta), phi); J.y += bob;
        // two-bone IK, the middle joint bending forward (it does on both legs of this rig): the angles that put the paw at F
        const ik = F => {
          const df = F.f - J.f, dy = F.y - J.y, d = Math.min(L.L1 + L.L2 - 1e-3, Math.max(Math.abs(L.L1 - L.L2) + 1e-3, Math.hypot(df, dy)));
          const base = Math.atan2(df, -dy);
          const a1 = Math.acos((L.L1 * L.L1 + d * d - L.L2 * L.L2) / (2 * L.L1 * d)), a2 = Math.acos((L.L2 * L.L2 + d * d - L.L1 * L.L1) / (2 * L.L2 * d));
          return [base + a1, base - a2];
        };
        let A1, A2, u = 0; const down = p < D;
        if (down) { u = p / D; [A1, A2] = ik({ f: L.home + S * (1 - 2 * u), y: ground }); } // planted: the paw stays put while the body passes over it
        else {
          // swinging, keyed like an animator would: the whole leg swings from where it pushed off to where it will land, while the lower
          // leg folds back (the paw flicks up behind, at the wrist or the hock) and then straightens to reach out and land
          u = (p - D) / (1 - D);
          const cl = x => Math.max(0, Math.min(1, x));
          const [s1, s2] = ik({ f: L.home - S, y: ground }), [l1, l2] = ik({ f: L.home + S, y: ground });
          const e = ss(cl((u - .05) / .8)), reach = (L.front ? .38 : .2) * A * Math.sin(Math.PI * cl((u - .4) / .6));
          const fold = (L.front ? .85 : .55) * A * Math.sin(Math.PI * cl(u / .7)) ** 1.5; // a light fold: the hip and shoulder do the work
          A1 = s1 + (l1 - s1) * e + reach + (L.front ? 0 : .25 * fold); // the hind knee comes forward as the hock folds
          A2 = s2 + (l2 - s2) * e + reach - fold;
        }
        const anc = L.front ? theta + phi : theta;
        turn(L.names[0], A1 - L.A10 - anc);
        turn(L.names[1], (A2 - L.A20) - (A1 - L.A10));
        const curl = down ? 0 : (L.front ? -.35 : -.2) * A * Math.sin(Math.PI * Math.min(1, u / .7)); // folded early in the swing, straight again before it lands
        turn(L.names[2], -(A2 - L.A20) + curl); // keep the paw flat on the ground; curl it while the leg swings
        if (!L.down && down && onStep) onStep(L);
        L.down = down;
      }
    },
  };
  g.scale.setScalar(scale);
  return g;
}
export const kitWolfReady = () => !!wolfSrc;
