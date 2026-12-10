// The forest spirit: a great running animal (a stag or a wolf) that brings the land back to life.
// The ground greens and trees rise where it runs, flowers open in its hoof- or paw-prints, and over the journey
// it grows larger and gathers companions: fawns and wisps for the stag, a pack for the wolf.
// In the real game the growth would build up over many rides; here it's squeezed into a few kilometres (?grow=<metres> skips ahead).
import * as T from 'three';
import seeds from './seeds.js';
import { smooth, propMat, merge, glowSprite, clamp, lerp } from './common.js';
import { makeWolf } from './wolfmodel.js';
import { loadNature, kitKinds, addModel, loadKitWolf, makeKitWolf } from './kit.js';
let LIGHT = null; // the engine's light and fog uniforms, for the wolf's fur
let KIT_WOLF = false; // the Quaternius low-poly wolf (the owner's favourite; the default), or ?wolf=code for the furred one

// ?kit=kit: the Quaternius nature kit instead of the shapes made in code. Some trees stand dead in the dry land ahead and are
// reborn as you pass: the dead one sinks away and a living one grows in its place.
const KIT = {
  trees: ['CommonTree_1', 'CommonTree_2', 'CommonTree_3', 'CommonTree_4', 'CommonTree_5', 'Pine_1', 'Pine_2', 'Pine_3', 'Pine_4', 'Pine_5', 'TwistedTree_1'],
  dead: ['DeadTree_1', 'DeadTree_2'],
  under: [['Bush_Common', .55], ['Bush_Common_Flowers', .55], ['Fern_1', .45], ['Plant_1_Big', .35], ['Plant_7_Big', .6], ['Clover_1', .45], ['Flower_3_Group', .3], ['Flower_4_Group', .28], ['Flower_3_Single', .3], ['Flower_4_Single', .28], ['Grass_Common_Tall', .4], ['Grass_Wispy_Tall', .4], ['Grass_Common_Short', .45], ['Mushroom_Common', .9]],
  rocks: [['Rock_Medium_1', .5], ['Rock_Medium_2', .6], ['Rock_Medium_3', .45], ['Pebble_Round_1', 1.4], ['Pebble_Round_3', 1.4]],
  grow: name => /Dead/.test(name) ? (b, it) => (it.dx < 42 ? 1 - smooth(0, 5, b - it.d) : 1)
    : /Tree|Pine/.test(name) ? (b, it) => smooth(0, 9, b - it.d)
      : /Rock|Pebble/.test(name) ? null : (b, it) => smooth(0, 4, b - it.d),
};
function kitScatter(N, px, s0, s1, r, add) {
  const pick = a => a[Math.floor(r() * a.length)];
  for (let i = 0; i < 14; i++) {
    const s = s0 + r() * (s1 - s0), dx = (r() < .5 ? -1 : 1) * (5 + r() * 32), x = px(s) + dx, rot = r() * 6.3, sc = .8 + r() * .35;
    const d = -14 + Math.abs(dx) * .25 + r() * 8, live = pick(KIT.trees);
    addModel(N, add, live, x, s, { rot, sc: sc * (live === 'TwistedTree_1' ? .5 : 1), d });
    if (r() < .5) addModel(N, add, pick(KIT.dead), x + .3, s, { rot: rot + 1, sc: sc * .75, d: d - 6 });
  }
  for (let i = 0; i < 4; i++) { const s = s0 + r() * (s1 - s0), dx = (r() < .5 ? -1 : 1) * (46 + r() * 110); addModel(N, add, pick(KIT.dead), px(s) + dx, s, { rot: r() * 6.3, sc: .7 + r() * .4 }); }
  for (let i = 0; i < 34; i++) {
    const s = s0 + r() * (s1 - s0), dx = (r() - .5) * 2 * (3 + r() * 28), [name, k] = pick(KIT.under);
    addModel(N, add, name, px(s) + dx, s, { rot: r() * 6.3, sc: k * (.8 + r() * .5), d: -12 + Math.abs(dx) * .3 + r() * 6 });
  }
  for (let i = 0; i < 6; i++) { const s = s0 + r() * (s1 - s0), dx = (r() < .5 ? -1 : 1) * (4 + r() * 120), [name, k] = pick(KIT.rocks); addModel(N, add, name, px(s) + dx, s, { rot: r() * 6.3, sc: k * (.6 + r() * .9), tilt: r() * .2 }); }
}

const q = new URLSearchParams(location.search);
const GROW = { full: 4000, size: [1, 1.9], width: [26, 46], join: [250, 650, 1150, 1700, 2300, 3000, 3800] };

// ---------- the animal: a low-poly body on four two-part legs, animated procedurally ----------
function antlers(mat, tipMat) {
  // branching tines, mirrored left and right; blossoms on the tips
  const parts = [], tips = [];
  const branch = (o, dir, len, r, depth) => {
    const end = o.clone().addScaledVector(dir, len);
    const g = new T.CylinderGeometry(r * .7, r, len, 4); g.translate(0, len / 2, 0);
    g.applyMatrix4(new T.Matrix4().makeRotationFromQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), dir))); g.translate(o.x, o.y, o.z);
    parts.push(g);
    if (depth === 0) { tips.push(new T.IcosahedronGeometry(.07, 0).translate(end.x, end.y, end.z)); return; }
    branch(end, dir.clone().add(new T.Vector3(.25, .3, -.15)).normalize(), len * .78, r * .75, depth - 1);
    branch(end, dir.clone().add(new T.Vector3(-.15, .45, .35)).normalize(), len * .6, r * .7, depth - 1);
  };
  for (const sx of [-1, 1]) branch(new T.Vector3(sx * .08, 0, 0), new T.Vector3(sx * .6, 1, .15).normalize(), .32, .035, 3);
  const g = new T.Group();
  g.add(new T.Mesh(merge(parts), mat), new T.Mesh(merge(tips), tipMat));
  return g;
}

function beast(kind, scale = 1) {
  const wolfy = kind === 'wolf' || kind === 'pup';
  if (wolfy && KIT_WOLF) return makeKitWolf(scale * (kind === 'pup' ? .65 : 1));
  if (wolfy && LIGHT) { const w = makeWolf({ kind, lightU: LIGHT, layers: kind === 'pup' ? 6 : 10 }); w.scale.setScalar(scale); return w; } // the detailed wolf
  const P = {
    stag: { body: 0xefe6d6, leg: 0x6e5a4a, accent: 0xa8d890, len: 1.5, up: .5, low: .6, hipY: 1.05, w: .5, h: .62 },
    fawn: { body: 0xc89a6a, leg: 0x7a5a40, accent: 0xfff2dc, len: 1.0, up: .34, low: .4, hipY: .72, w: .34, h: .42 },
    wolf: { body: 0x7d8aa0, leg: 0x56627a, accent: 0x9be0a0, len: 1.55, up: .42, low: .45, hipY: .85, w: .5, h: .58 },
    pup: { body: 0x9aa4b4, leg: 0x6a7488, accent: 0xb8e8b0, len: 1.1, up: .3, low: .32, hipY: .6, w: .36, h: .42 },
  }[kind];
  const g = new T.Group(); g.rotation.order = 'YXZ';
  const body = new T.Group(); body.position.y = P.hipY; g.add(body);
  const bodyM = propMat({ color: P.body }), legM = propMat({ color: P.leg }), accM = propMat({ color: P.accent, emissive: P.accent, emissiveIntensity: .35 });
  const torso = new T.Mesh(new T.IcosahedronGeometry(.5, 1).scale(P.w * 1.1, P.h * 1.1, P.len * 1.15), bodyM); torso.position.y = .05; body.add(torso);
  const chest = new T.Mesh(new T.IcosahedronGeometry(.5, 1).scale(P.w * 1.25, P.h * 1.35, P.len * .55), bodyM); chest.position.set(0, .1, -P.len * .32); body.add(chest);
  // neck and head
  const neck = new T.Group(); neck.position.set(0, P.h * .45, -P.len * .45); body.add(neck);
  const nl = wolfy ? .35 : .7;
  const neckM = new T.Mesh(new T.CylinderGeometry(P.w * .45, P.w * .6, nl, 6).translate(0, nl / 2, 0), bodyM); neckM.rotation.x = wolfy ? -1.1 : -.45; neck.add(neckM);
  const head = new T.Group(); neck.add(head);
  if (wolfy) {
    head.position.set(0, nl * .45, -nl * .8);
    head.add(new T.Mesh(new T.IcosahedronGeometry(.22, 0).scale(1.1, .95, 1.1), bodyM));
    head.add((new T.Mesh(new T.BoxGeometry(.16, .14, .34).translate(0, -.05, -.28), bodyM)));
    head.add((new T.Mesh(new T.BoxGeometry(.07, .06, .06).translate(0, -.0, -.46), legM)));
    for (const sx of [-1, 1]) head.add(new T.Mesh(new T.ConeGeometry(.07, .2, 4).translate(sx * .12, .24, .02), bodyM));
    for (const sx of [-1, 1]) head.add(new T.Mesh(new T.SphereGeometry(.03, 5, 4).translate(sx * .1, .06, -.17), new T.MeshBasicMaterial({ color: P.accent })));
    const ruff = new T.Mesh(new T.IcosahedronGeometry(.42, 0).scale(1.2, 1.1, .8), bodyM); ruff.position.set(0, P.h * .35, -P.len * .42); body.add(ruff);
  } else {
    head.position.set(0, nl * .95, -nl * .4);
    head.add(new T.Mesh(new T.IcosahedronGeometry(.17, 0).scale(1, 1, 1.2), bodyM));
    head.add(new T.Mesh(new T.ConeGeometry(.12, .36, 5).rotateX(-Math.PI / 2).translate(0, -.05, -.26), bodyM));
    for (const sx of [-1, 1]) head.add((new T.Mesh(new T.ConeGeometry(.06, .22, 4).rotateZ(sx * -1.1).translate(sx * .2, .08, .05), bodyM)));
    for (const sx of [-1, 1]) head.add(new T.Mesh(new T.SphereGeometry(.025, 5, 4).translate(sx * .1, .04, -.12), new T.MeshBasicMaterial({ color: 0x1a1612 })));
    if (kind === 'stag') { const a = antlers(propMat({ color: 0xe8d8a8, emissive: 0x6a6030 }), new T.MeshBasicMaterial({ color: 0xffd0e0 })); a.position.set(0, .14, .05); head.add(a); g.userData.antlers = a; }
    // a mane of moss and small flowers along the neck
    const mane = new T.Mesh(new T.IcosahedronGeometry(.2, 0).scale(.8, 1.4, 1.2), accM); mane.position.set(0, nl * .55, -nl * .05); neck.add(mane);
  }
  // tail
  const tail = new T.Group(); tail.position.set(0, P.h * .4, P.len * .48); body.add(tail);
  tail.add(wolfy ? new T.Mesh(new T.ConeGeometry(.13, .7, 5).rotateX(Math.PI / 2 + .3).translate(0, -.1, .32), bodyM) : new T.Mesh(new T.ConeGeometry(.08, .22, 4).rotateX(Math.PI / 2 + .6).translate(0, 0, .08), propMat({ color: 0xffffff })));
  // markings that glow: a stripe of moss on the back (the stag), green flanks (the wolf)
  const mark = new T.Mesh(new T.IcosahedronGeometry(.3, 0).scale(P.w * .9, .3, P.len * 1.3), accM); mark.position.y = P.h * .42; body.add(mark);
  // legs: hip (swings), knee (bends), hoof or paw
  const legs = [];
  for (const [front, sx, off] of [[1, -1, .5], [1, 1, .62], [0, -1, 0], [0, 1, .12]]) {
    const hip = new T.Group(); hip.position.set(sx * P.w * .4, -P.h * .15, (front ? -1 : 1) * P.len * .36); body.add(hip);
    hip.add(new T.Mesh(new T.CylinderGeometry(front ? .08 : .11, .06, P.up, 5).translate(0, -P.up / 2, 0), front ? legM : bodyM));
    const knee = new T.Group(); knee.position.y = -P.up; hip.add(knee);
    knee.add(new T.Mesh(new T.CylinderGeometry(.05, .04, P.low, 5).translate(0, -P.low / 2, 0), legM));
    const foot = new T.Mesh(new T.BoxGeometry(.09, .07, .13).translate(0, -P.low, -.02), propMat({ color: 0x3a302a })); knee.add(foot);
    legs.push({ hip, knee, foot, front, off, last: 0 });
  }
  g.scale.setScalar(scale);
  g.userData = { ...g.userData, body, legs, head, tail, neck, P, ph: Math.random(), kind };
  return g;
}

// Gallop (a rotary bound): hind legs then front legs; the body pitches and bobs. amp 0 = standing, 1 = full stride.
function animate(b, dt, v, amp, t, onStep) {
  if (b.userData.anim) return b.userData.anim(dt, v, amp, t, onStep);
  const u = b.userData, P = u.P, stride = (P.up + P.low) * 2.6 * b.scale.x;
  u.ph += dt * Math.max(.4, v) / stride;
  const TAU = Math.PI * 2;
  for (const L of u.legs) {
    const p = (u.ph + L.off) % 1, a = Math.sin(p * TAU);
    L.hip.rotation.x = a * .75 * amp;
    L.knee.rotation.x = (L.front ? 1 : -1) * (.5 + .5 * Math.sin(p * TAU + 1.3)) * .9 * amp;
    if (L.last < .75 && p >= .75 && onStep) onStep(L); // the foot comes down
    L.last = p;
  }
  u.body.position.y = P.hipY + Math.abs(Math.sin(u.ph * TAU)) * .1 * amp;
  u.body.rotation.x = Math.sin(u.ph * TAU + .8) * .08 * amp;
  u.head.rotation.x = Math.sin(u.ph * TAU + 2) * .1 * amp;
  u.tail.rotation.x = .3 + Math.sin(u.ph * TAU) * .25 * amp + .1 * Math.sin(t * 2);
}

function spiritWorld(kind) {
  const isStag = kind === 'stag';
  return {
    ...seeds,
    id: kind, name: isStag ? 'Forest stag' : 'Forest wolf',
    who: isStag ? 'A great white stag, its antlers in blossom.' : 'A great wolf with moss along its flanks.',
    blurb: (isStag ? 'Wherever the stag runs, the hills turn green, trees rise and flowers open in its hoofprints. ' : 'Wherever the wolf runs, the hills turn green, trees rise and flowers open in its pawprints. ')
      + 'Over the journey it grows, its trail widens and others join it' + (isStag ? ': fawns and drifting wisps.' : ': its pack.') + ' (?grow=3000 skips ahead.)',
    tod: isStag ? .2 : .5, bloom: { width: GROW.width[0], ramp: 10, glow: 8, lead: 12 },
    cam: { back: 5.5, up: 2.6, side: 4.6, look: 14, lookUp: .4 }, // a three-quarter chase view, so the animal reads as an animal
    options: [{ key: 'kit', label: 'WORLD', values: [['code', 'MADE IN CODE'], ['kit', 'NATURE KIT']] }, ...(isStag ? [] : [{ key: 'wolf', label: 'WOLF', values: [['kit', 'LOW-POLY'], ['code', 'FURRED']] }])],
    smooth: q.get('kit') === 'kit', // the kit's models are smooth-shaded, so the ground is too
    scatter(s0, s1, r, add, ctx) { return this._nature ? kitScatter(this._nature, this._px, s0, s1, r, add) : seeds.scatter.call(this, s0, s1, r, add, ctx); },

    build(ctx) {
      LIGHT = ctx.lightU;
      const base = seeds.build.call(this, ctx); // the land, the growing trees and flowers (its spirit rider is hidden)
      for (const o of ctx.scene.children.slice()) if (o.isGroup || o.isPoints) o.visible = false;
      const W = this;
      let lead = null, glow = null;
      // flowers that open in the footprints (a ring buffer of instances)
      const FN = 500, fGeo = merge([0, 1, 2, 3, 4].map(i => new T.IcosahedronGeometry(.08, 0).translate(Math.cos(i * 1.26) * .12, .05, Math.sin(i * 1.26) * .12)));
      const fl = new T.InstancedMesh(fGeo, propMat(), FN); fl.frustumCulled = false; ctx.scene.add(fl);
      const prints = Array.from({ length: FN }, () => ({ x: 0, y: -999, z: 0, t: 0, s: 1 })); let fi = 0;
      const FC = isStag ? ['#ffffff', '#ffd0e0', '#fff1a0', '#d8f0ff'] : ['#c8f0a0', '#ffffff', '#b0e0ff', '#ffe08a'];
      const C = new T.Color(), M = new T.Matrix4(), Q = new T.Quaternion(), V = new T.Vector3(), S = new T.Vector3(), WP = new T.Vector3();
      for (let i = 0; i < FN; i++) { M.makeScale(0, 0, 0); fl.setMatrixAt(i, M); fl.setColorAt(i, C.set(FC[i % 4])); }
      const step = (L, sc) => {
        L.foot.getWorldPosition(WP);
        const p = prints[fi++ % FN]; p.x = WP.x + (Math.random() - .5) * .2; p.z = WP.z; p.y = ctx.H(p.x, -p.z) + .02; p.t = 0; p.s = sc * (.8 + Math.random() * .5);
      };
      // companions join at milestones and run in a loose formation behind
      const joined = [];
      const slots = [[-3, -.6], [3.4, .2], [-5.6, 1], [6, .8], [-2.4, 2.6], [-8, 2.2], [3, 2.8]]; // alongside, not trailing behind the camera
      let note = '', noteT = 0;
      const start = () => { lead = beast(kind); ctx.scene.add(lead); glow = isStag ? glowSprite(0xe8ffd0, 3, .45) : glowSprite(0xc8ffd8, 1.6, .22); lead.userData.body.add(glow); if (!isStag) glow.position.set(0, .5, .1); ret.lamp.obj = glow; }; // the wolf's aura sits above its back, not inside it
      let size = 1;
      const ret = {
        kinds: base.kinds,
        lamp: { obj: null, col: 0xd8ffc0, r: 8, k: .6 },
        camScale: 1,
        note: () => (noteT > 0 ? note : ''), joined,
        update(rd, dt, wx, t) {
          if (!lead) return;
          const dist = rd.dist + (+q.get('grow') || 0);
          const g = smooth(0, GROW.full, dist); size = lerp(GROW.size[0], GROW.size[1], g);
          W.bloom.width = lerp(GROW.width[0], GROW.width[1], g); W.bloom.glow = 8 * size;
          this.camScale = .55 + .45 * size + .05 * joined.length; this.lamp.r = 8 * size;
          lead.scale.setScalar(size);
          lead.position.set(rd.x, rd.y, -rd.s);
          lead.rotation.set(rd.air ? rd.pitch * .6 : 0, -rd.yaw, rd.bank * .3);
          const amp = clamp(rd.v / 7, .35, 1.1) * (rd.air ? .4 : 1);
          animate(lead, dt, rd.v, amp, t, L => step(L, size));
          if (lead.userData.antlers) lead.userData.antlers.children[1].material.color.setHSL(.93, .7, .85 + .1 * Math.sin(t * 2));
          // someone new joins at each milestone
          while (joined.length < GROW.join.length && dist >= GROW.join[joined.length]) {
            const n = joined.length, wisp = isStag && n % 2 === 1;
            let c;
            if (wisp) { c = new T.Group(); c.add(glowSprite(0xd8ffb0, .9, .6)); c.add(new T.Mesh(new T.IcosahedronGeometry(.12, 1), new T.MeshBasicMaterial({ color: 0xf4ffe0 }))); c.userData = { wisp: true }; }
            else c = beast(isStag ? 'fawn' : n === 0 ? 'wolf' : 'pup', isStag ? 1 : n === 0 ? .8 : 1);
            c.userData.slot = slots[n]; c.userData.p = new T.Vector3(rd.x + (n % 2 ? 6 : -6), rd.y, -rd.s + 14); c.userData.prev = c.userData.p.clone(); c.userData.wob = Math.random() * 6;
            ctx.scene.add(c); joined.push(c);
            note = wisp ? 'A wisp drifts in beside you.' : isStag ? 'A fawn has joined you.' : n === 0 ? 'A wolf runs at your side now.' : 'A pup has joined the pack.'; noteT = 5;
          }
          noteT -= dt;
          const fx = Math.sin(rd.yaw), fz = -Math.cos(rd.yaw);
          const mdx = rd.x - (this._lx ?? rd.x), mdz = -rd.s - (this._lz ?? -rd.s); this._lx = rd.x; this._lz = -rd.s; // move with the leader, then ease into place
          for (const c of joined) {
            const u = c.userData, [sx, sz] = u.slot, k = size * .9;
            const tx = rd.x - fz * sx * k - fx * sz * k + Math.sin(t * .4 + u.wob) * .8, tz = -rd.s + fz * sz * k * -1 + fx * sx * k;
            u.prev.copy(u.p);
            u.p.x = lerp(u.p.x + mdx, tx, Math.min(1, dt * 1.2)); u.p.z = lerp(u.p.z + mdz, tz, Math.min(1, dt * 1.2));
            const gy = ctx.H(u.p.x, -u.p.z);
            if (u.wisp) { u.p.y = gy + 1.6 * size + .4 * Math.sin(t * 1.7 + u.wob); c.position.copy(u.p); continue; }
            u.p.y = gy; c.position.copy(u.p);
            const dx = u.p.x - u.prev.x, dz = u.p.z - u.prev.z, sp = Math.hypot(dx, dz) / Math.max(dt, 1e-4);
            if (sp > .3) c.rotation.y = Math.atan2(-dx, -dz);
            animate(c, dt, sp, clamp(sp / 7, .3, 1.1), t, L => step(L, .6));
          }
          // the footprint flowers open over half a second and stay
          for (let i = 0; i < FN; i++) {
            const p = prints[i]; if (p.y < -900) continue;
            if (p.t < 1) { p.t = Math.min(1, p.t + dt * 2); const k = p.s * (p.t < .7 ? p.t / .7 * 1.15 : 1.15 - (p.t - .7) / .3 * .15); M.compose(V.set(p.x, p.y, p.z), Q, S.setScalar(k)); fl.setMatrixAt(i, M); fl.instanceMatrix.needsUpdate = true; }
          }
        },
      };
      // load the model files this page asked for, then make the animal (a failed load falls back to the shapes made in code)
      ret.ready = (async () => {
        try {
          if (q.get('kit') === 'kit') { const N = await loadNature(); Object.assign(ret.kinds, kitKinds(N, KIT.grow)); W._nature = N; }
          if (!isStag && (q.get('wolf') || 'kit') === 'kit') { await loadKitWolf(); KIT_WOLF = true; }
        } catch (e) { console.warn('kit failed to load; using the shapes made in code', e); }
        start();
      })();
      return ret;
    },
  };
}

export const stag = spiritWorld('stag');
export const wolf = spiritWorld('wolf');
