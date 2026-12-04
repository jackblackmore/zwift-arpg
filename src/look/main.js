// Look test v4 (/look/): a hunter-seeker hero keeping on top of the mobs that corruption nests keep spawning.
// The hero darts from target to target (kills chain); each nest releases waves; a pressure meter shows whether you're
// keeping up. When a nest's waves are beaten its shield drops and the hero goes for it; all nests down clears the sector.
// Clear speed = effort x hero power (a slider standing in for level, gear and skills). No health: falling behind lets
// pressure build, and an overrun sector grows extra waves. Climbs and sprints are spotted from effort and pay off big.
// Fixed or gentle chase camera. ?eff, ?pow, ?ride=steady|rolling, ?surge=1, ?cam=chase, ?warm=<s>, ?pause=1.
// window.__look: sim(s), stats(), H, ctl.
import './look.css';
import * as T from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { rng, glowTex } from '../motion/lib.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { mats, lmat as fxLmat, streaks, shards, lightning, ribbon, sprite, glowTex as GT, postShader } from '../neon/fx.js';
import { LOOK as L, LOOK_RIDES } from '../data/look.js';

const q = new URLSearchParams(location.search), $ = id => document.getElementById(id);
const rand = rng(+(q.get('seed') || 777)), vrand = rng(99991), gameRnd = () => rand(), visRnd = () => vrand(); Math.random = gameRnd; // visuals draw from their own stream, so the simulation doesn't depend on the frame rate
const AX = 34, AZ = 22; // the arena's half-size

// ---- renderer, camera, bloom
const renderer = new T.WebGLRenderer({ antialias: true }); renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); $('view').appendChild(renderer.domElement);
const scene = new T.Scene(); scene.background = new T.Color(0x02030a);
const cam = new T.PerspectiveCamera(42, 1, .1, 300);
const composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, cam));
const bloom = new UnrealBloomPass(new T.Vector2(256, 256), .95, .5, .2); composer.addPass(bloom);
const post = new ShaderPass(postShader); composer.addPass(post);
const lineMats = mats, lmat = fxLmat;

// ---- terrain: fixed ridges plus one that rises during a climb (shared by the shader and the code that places things)
const RIDGES = [[-16, -10, 2.2, 6], [14, -12, 1.8, 7], [20, 10, 2.4, 6], [0, 0, 0, 7]]; // the last is the climb's
const ridgeH = (x, z) => { let h = 0; for (const [rx, rz, a, r] of RIDGES) { const dx = x - rx, dz = z - rz; h += a * Math.exp(-(dx * dx + dz * dz) / (r * r)); } return h; };

// ---- the grid: each sector starts red; blue spreads from the centre as nests and waves are beaten, and creeps back when you're overrun
const GW = AX * 2 + 24, GD = AZ * 2 + 24, MAXR = Math.hypot(AX, AZ) + 4;
const wells = Array.from({ length: 8 }, () => new T.Vector4(0, 0, 0, 1)), ridgeU = RIDGES.map(() => new T.Vector4()), nestU = Array.from({ length: 4 }, () => new T.Vector4(0, 0, 0, 1)), ripU = Array.from({ length: 3 }, () => new T.Vector4());
const gridU = { wells: { value: wells }, ridges: { value: ridgeU }, nests: { value: nestU }, rip: { value: ripU }, camp: { value: new T.Vector3() }, pulse: { value: 0 }, t: { value: 0 }, clean: { value: 0 } };
{
  const P = [], step = 1.1, seg = .4;
  for (let x = -GW / 2; x <= GW / 2 + 1e-6; x += step) for (let z = -GD / 2; z < GD / 2 - 1e-6; z += seg) P.push(x, 0, z, x, 0, z + seg);
  for (let z = -GD / 2; z <= GD / 2 + 1e-6; z += step) for (let x = -GW / 2; x < GW / 2 - 1e-6; x += seg) P.push(x, 0, z, x + seg, 0, z);
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
  const m = new T.LineSegments(g, new T.ShaderMaterial({
    uniforms: gridU, transparent: true, blending: T.AdditiveBlending, depthWrite: false,
    vertexShader: `uniform vec4 wells[8]; uniform vec4 ridges[4]; uniform vec4 nests[4]; uniform vec4 rip[3]; uniform vec3 camp; uniform float t, clean;
      varying float vC; varying float vW; varying float vH; varying float vD; varying float vF; varying float vR;
      void main(){ vec3 p = position; float h = 0., w = 0., c = 0., rr = 0.;
        float d0 = length(p.xz), an = atan(p.z, p.x), edge = clean + sin(an * 5. + t * .7) * 1.3 + sin(an * 9. - t * 1.3) * .6;
        for (int i = 0; i < 4; i++) { vec4 r = ridges[i]; vec2 d = p.xz - r.xy; h += r.z * exp(-dot(d, d) / (r.w * r.w)); }
        for (int i = 0; i < 4; i++) { vec4 n = nests[i]; vec2 d = p.xz - n.xy; c += n.z * exp(-dot(d, d) / (n.w * n.w)); }
        for (int i = 0; i < 3; i++) { vec4 r = rip[i]; float d = length(p.xz - r.xy) - r.z; rr += r.w * exp(-d * d * .35) * sin(d * 2.5); }
        for (int i = 0; i < 8; i++) { vec4 q = wells[i]; vec2 d = q.xy - p.xz; float f = q.z * exp(-dot(d, d) / (q.w * q.w)); w += f; p.xz += d * min(f * .35, .6); }
        p.y = h - w * 2.2 + rr * .8; vC = clamp(max(smoothstep(edge - 1.5, edge + 1.5, d0), c), 0., 1.); vW = w; vH = h; vR = abs(rr);
        vF = exp(-pow(d0 - edge, 2.) / 2.) * smoothstep(.5, 3., clean);
        vec4 wp = modelMatrix * vec4(p, 1.); vD = length(wp.xyz - camp); gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `uniform float pulse; varying float vC; varying float vW; varying float vH; varying float vD; varying float vF; varying float vR;
      void main(){ vec3 clean = vec3(.08, .42, 1.), bad = mix(vec3(1., .07, .22), vec3(1., .5, .1), clamp(vH / 2.4, 0., 1.));
        vec3 c = mix(clean * .5, bad * (.42 + .14 * sin(pulse + vH * 2.5)), vC) + vec3(.45, .85, 1.) * clamp(vW, 0., 1.2) * .6 + vec3(.6, .95, 1.) * vF * .8 + vec3(1., .8, .9) * min(vR, 1.) * .8;
        gl_FragColor = vec4(c * clamp(1.5 - vD / 75., 0., 1.), 1.); }`,
  }));
  m.frustumCulled = false; scene.add(m);
}


// ---- particles (sparks, shards, light motes that fly to the hero)
const PN = 1600, pPos = new Float32Array(PN * 3), pCol = new Float32Array(PN * 3), PS = [];
for (let i = 0; i < PN; i++) PS.push({ x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, l: 0, ml: 1, c: new T.Color(), g: 0, home: false });
const pg = new T.BufferGeometry(); pg.setAttribute('position', new T.BufferAttribute(pPos, 3)); pg.setAttribute('color', new T.BufferAttribute(pCol, 3));
const pts = new T.Points(pg, new T.PointsMaterial({ size: .32, map: glowTex(), vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false })); pts.frustumCulled = false; scene.add(pts);
let pNext = 0;
function emit(x, y, z, vx, vy, vz, c, life, g = 0, home = false) { const p = PS[pNext++ % PN]; Object.assign(p, { x, y, z, vx, vy, vz, l: life, ml: life, g, home }); p.c.setHex(c); }
function burst(x, y, z, c, n, sp, life, up = 3) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, s = sp * (.3 + Math.random() * .7); emit(x, y, z, Math.sin(a) * s, up * (.5 + Math.random()), Math.cos(a) * s, c, life * (.6 + Math.random() * .4), 9); } }

// ---- mobs: wireframe polyhedra (thick lines) with a faint fill
const KINDS = {
  tetra: { geo: new T.TetrahedronGeometry(.75), col: 0xff2a9a, r: .6 },
  octa: { geo: new T.OctahedronGeometry(.75), col: 0xd040ff, r: .6 },
  cube: { geo: new T.IcosahedronGeometry(1.15), col: 0xff8a20, r: 1 },
};
for (const k of Object.values(KINDS)) { k.lines = new LineSegmentsGeometry().fromEdgesGeometry(new T.EdgesGeometry(k.geo)); k.mat = lmat(k.col, k.r > .8 ? 2 : 2.6, k.r > .8 ? .75 : 1); k.fill = new T.MeshBasicMaterial({ color: k.col, transparent: true, opacity: k.r > .8 ? .04 : .08, blending: T.AdditiveBlending, depthWrite: false }); }
const mobs = [];

// ---- nests: big spinning wireframes inside a shield while they still have waves to send
const nestLines = new LineSegmentsGeometry().fromEdgesGeometry(new T.EdgesGeometry(new T.DodecahedronGeometry(2))), nestMat = lmat(0xff3a7a, 3);
const shieldLines = new LineSegmentsGeometry().fromEdgesGeometry(new T.EdgesGeometry(new T.IcosahedronGeometry(3.4, 1))), shieldMat = lmat(0xffa040, 1.5, .45);
const nests = [];
const sector = { n: 1, t: 0, clearT: -1, times: [], clean: 0 };
const tough = () => 1 + L.toughPerSector * (sector.n - 1);
function newSector() {
  for (const n of nests) scene.remove(n.g); nests.length = 0;
  for (const m of mobs) scene.remove(m.g); mobs.length = 0;
  const spots = [[-22, -12], [22, -10], [0, 13], [-24, 12], [24, 12]].sort(() => Math.random() - .5);
  for (let i = 0; i < L.nests.n; i++) {
    const [x, z] = spots[i], g = new T.Group(), core = new LineSegments2(nestLines, nestMat), sh = new LineSegments2(shieldLines, shieldMat); g.add(core, sh); scene.add(g);
    nests.push({ x, z, g, core, sh, waves: L.nests.waves, extra: 0, timer: 1 + i * 2, hp: L.nests.hp * tough(), maxHp: L.nests.hp * tough(), dead: false, nest: true, K: { r: 2.2, col: 0xff3a7a }, hitCd: 0 });
  }
  sector.t = 0; sector.clearT = -1; sector.wavesTotal = L.nests.n * L.nests.waves;
}
function spawnWave(n) {
  const cnt = L.nests.pack[0] + Math.floor(Math.random() * (L.nests.pack[1] - L.nests.pack[0] + 1));
  for (let i = 0; i < cnt; i++) {
    const kind = i === 0 && Math.random() < L.nests.cube ? 'cube' : Math.random() < .5 ? 'tetra' : 'octa', K = KINDS[kind];
    const g = new T.Group(); g.add(new LineSegments2(K.lines, K.mat), new T.Mesh(K.geo, K.fill)); scene.add(g);
    const a = Math.random() * 6.283, r = 2.5 + Math.random() * 3;
    mobs.push({ kind, K, g, x: n.x + Math.sin(a) * r, z: n.z + Math.cos(a) * r, vx: 0, vz: 0, hp: L.mobs[kind].hp * tough(), w: L.mobs[kind].w, rise: .8, hitCd: 0, spin: (Math.random() - .5) * 3, ph: Math.random() * 6.3, home: n });
  }
  n.waves--; burst(n.x, ridgeH(n.x, n.z) + 2, n.z, 0xff3a7a, 20, 6, .6);
}
const pressure = () => mobs.reduce((s, m) => s + (m.hp > 0 ? m.w : 0), 0);

// ---- the hero
const H = { flow: 1, cap: 0, arcT: 0, ut: 0, x: 0, z: 0, vx: 0, vz: -10, target: null, thru: 0, sp: 18, sinceHit: 0, dashT: 0, dashCd: 0, surgeArc: 0, yaw: Math.PI };
const ctl = { eff: +(q.get('eff') ?? .55), pow: +(q.get('pow') ?? 1), surge: q.get('surge') === '1', dash: false, ride: q.get('ride') || '', cam: q.get('cam') || 'fixed' };
const stats = { t: 0, kills: 0, hits: 0, stalls: 0, passes: 0, engaged: 0, wall: 0, overruns: 0, climbs: 0, sprints: 0, pressSum: 0 };
const heroG = new T.Group(); scene.add(heroG);
const core = sprite(0xffffff, .9), halo = sprite(0x30c8ff, 3, GT, .5), halo2 = sprite(0x1060ff, 8, GT, .14); heroG.add(halo2, halo, core);
const SPK = 160, spkPos = new Float32Array(SPK * 6), spkCol = new Float32Array(SPK * 6);
const spkG = new T.BufferGeometry(); spkG.setAttribute('position', new T.BufferAttribute(spkPos, 3)); spkG.setAttribute('color', new T.BufferAttribute(spkCol, 3));
{ const s = new T.LineSegments(spkG, new T.LineBasicMaterial({ vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false })); s.frustumCulled = false; heroG.add(s); }
const eRings = [[.35, .2], [1.15, -.4], [-.8, .9]].map(([x, z], j) => {
  const grp = new T.Group(), g = new LineGeometry(); g.setPositions(new Array(49 * 3).fill(0));
  const c = new Line2(g, lmat(0xc8f8ff, 1.6, .85)), w = new Line2(g, lmat(0x30a8ff, 5, .22)); c.frustumCulled = w.frustumCulled = false; grp.add(w, c); grp.rotation.set(x, 0, z); heroG.add(grp);
  return { grp, g, c, w, r: 1.1 + j * .4, spin: 2.2 + j * .9 };
});
const trail = ribbon(scene, 110, 0x30b8ff), hist = Array.from({ length: 110 }, () => new T.Vector3(H.x, 1, H.z));
const fxS = streaks(scene, 2400), fxH = shards(scene, 1200), zap = lightning(scene, 16), tv1 = new T.Vector3(), tv2 = new T.Vector3();
function bolt(x0, y0, z0, x1, y1, z1) { zap.fire(tv1.set(x0, y0, z0), tv2.set(x1, y1, z1), 0xe8fcff, 0x30c0ff, .14, .8, .12); }
// big moments: shards and sparks on kills, ripples through the grid, a flash
const fxv = { flash: 0, flashCol: new T.Color(1, 1, 1), rips: [] };
const ripple = (x, z, s) => { fxv.rips.push({ x, z, r: 0, s }); if (fxv.rips.length > 3) fxv.rips.shift(); };
const flash = (a, c) => { fxv.flash = Math.max(fxv.flash, a); fxv.flashCol.set(c); };
function spray(x, y, z, cols, n, sp, sc, sparksN) {
  for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, s = sp * (.3 + Math.random() * .7); fxH.emit(x, y, z, Math.sin(a) * s, 2 + Math.random() * 6, Math.cos(a) * s, cols[i % cols.length], .7 + Math.random() * .9, sc); }
  for (let i = 0; i < sparksN; i++) { const a = Math.random() * 6.283, s = sp * 1.6 * (.3 + Math.random() * .7); fxS.emit(x, y, z, Math.sin(a) * s, Math.random() * 5, Math.cos(a) * s, i % 3 ? cols[0] : 0xffffff, .3 + Math.random() * .5, { len: .05, grav: 6 }); }
}
const fxKill = (e, y) => spray(e.x, y, e.z, [e.K.col, 0xffffff], e.kind === 'cube' ? 22 : 7, e.kind === 'cube' ? 10 : 7, e.kind === 'cube' ? .45 : .3, e.kind === 'cube' ? 24 : 9);
function fxNest(n) { spray(n.x, ridgeH(n.x, n.z) + 2, n.z, [0xff3a7a, 0xffa040, 0xffe080], 90, 16, .6, 120); ripple(n.x, n.z, 1.8); flash(.35, 0xffb080); }
function fxPurge() { ripple(0, 0, 2.6); flash(.5, 0x80e0ff); spray(H.x, ridgeH(H.x, H.z) + 1, H.z, [0x40d0ff, 0xffffff], 40, 14, .4, 160); }
function fxOverrun() { for (const n of nests) if (!n.dead) ripple(n.x, n.z, 1.2); flash(.25, 0xff2040); }

// ---- ride events: climbs and sprints, spotted against a rolling average of effort
const EV = { base: ctl.eff, climbT: 0, climbGrace: 0, climb: null, sprint: null, recent: [], banner: '', bannerT: 0 };
const say = (t, s = 2.5) => { EV.banner = t; EV.bannerT = s; };
function nearestNest() { let b = null, bd = 1e9; for (const n of nests) { if (n.dead) continue; const d = (n.x - H.x) ** 2 + (n.z - H.z) ** 2; if (d < bd) { bd = d; b = n; } } return b; }
function events(dt) {
  const E = L.events, e = ctl.eff; EV.base += (e - EV.base) * Math.min(1, dt / E.baseline);
  EV.recent.push(e); if (EV.recent.length > 180) EV.recent.shift(); // the last 3 s
  // climb: held well above the average for a while
  const C = E.climb, up = e - EV.base >= C.over && e >= C.min;
  if (!EV.climb) {
    EV.climbT = up ? EV.climbT + dt : Math.max(0, EV.climbT - dt * 2);
    if (EV.climbT >= C.detect) { const n = nearestNest(); if (n) { EV.climb = { n, held: 0 }; RIDGES[3][0] = n.x; RIDGES[3][1] = n.z; stats.climbs++; say('CLIMB<small>hold the effort to break the nest\'s waves</small>', 3); } }
  } else {
    const c = EV.climb; c.held += up ? dt : 0; EV.climbGrace = up ? 0 : EV.climbGrace + dt;
    RIDGES[3][2] += (C.ridge * Math.min(1, c.held / 3) - RIDGES[3][2]) * Math.min(1, dt * 2);
    if (c.n.dead || EV.climbGrace > C.grace) { EV.climb = null; EV.climbT = 0; say('CLIMB EASED', 1.5); }
    else if (c.held >= C.hold) { // summit: the nest loses waves, and its mobs nearby are purged
      const n = c.n; n.waves = Math.max(0, n.waves - C.waves);
      for (const m of mobs) if (m.hp > 0 && (m.x - n.x) ** 2 + (m.z - n.z) ** 2 < C.purgeR ** 2) kill(m);
      burst(n.x, ridgeH(n.x, n.z) + 2, n.z, 0xffd060, 80, 14, 1.2); shake = .8; EV.climb = null; EV.climbT = 0; say(`SUMMIT!<small>${C.waves} waves purged</small>`, 3);
    }
  }
  if (!EV.climb) RIDGES[3][2] *= Math.exp(-dt * .8);
  // sprint: a sharp jump over the last few seconds
  const S = E.sprint;
  if (!EV.sprint) { if (e - EV.recent[0] >= S.jump && e - EV.base >= S.over) { EV.sprint = { t: S.time, held: 0, burst: false }; stats.sprints++; say('SPRINT!', 1.5); } }
  else {
    const s = EV.sprint; s.t -= dt; s.held = e - EV.base >= S.over ? s.held + dt : s.held;
    if (!s.burst && s.held >= S.burstAfter) { s.burst = true; let k = 0; for (const m of mobs) if (m.hp > 0 && (m.x - H.x) ** 2 + (m.z - H.z) ** 2 < S.burstR ** 2) { kill(m); k++; } burst(H.x, ridgeH(H.x, H.z) + .6, H.z, 0xffe080, 70, 16, .9); shake = .7; say(`SPRINT BURST<small>${k} cleared</small>`, 2); }
    if (s.t <= 0) EV.sprint = null;
  }
}

// ---- simulation
const len = (x, z) => Math.hypot(x, z);
const hittable = () => [...mobs.filter(m => m.hp > 0 && m.rise <= 0), ...nests.filter(n => !n.dead && n.waves <= 0)];
function chooseTarget() {
  // pick a pack, not a mob: how much is in it against how far away it is, with a bonus for being ahead
  const P_ = L.pack, sp = len(H.vx, H.vz) || 1, fx = H.vx / sp, fz = H.vz / sp, press = pressure() / L.pressure.cap; let best = null, bs = -1e9;
  for (const e of hittable()) {
    let W = 0, cx = 0, cz = 0; const members = [];
    if (e.nest) { members.push(e); W = press < .5 ? P_.nestW : 1; cx = e.x * W; cz = e.z * W; }
    else for (const f of mobs) if (f.hp > 0 && f.rise <= 0 && (f.x - e.x) ** 2 + (f.z - e.z) ** 2 < P_.r ** 2) { members.push(f); W += f.w; cx += f.x * f.w; cz += f.z * f.w; }
    cx /= W; cz /= W; const dx = cx - H.x, dz = cz - H.z, d = len(dx, dz) || 1;
    const s = Math.pow(W, P_.weightPow) / (d + P_.distAdd) * (1 + P_.ahead * (dx * fx + dz * fz) / d) * (d < L.hunt.passR ? .01 : 1); // a pack right under the hero isn't picked (taken only if nothing else is left)
    if (s > bs) { bs = s; best = { members, cx, cz, dPrev: 1e9 }; }
  }
  H.target = best; H.sinceHit = 0; H.thru = 0;
}
function kill(e) {
  if (e.nest) {
    e.dead = true; scene.remove(e.g); burst(e.x, ridgeH(e.x, e.z) + 2, e.z, 0xff6aa0, 90, 16, 1.3); shake = 1; say('NEST DESTROYED', 2); fxNest(e);
    if (nests.every(n => n.dead)) { sector.clearT = sector.t; sector.times.push(sector.t); fxPurge(); say(`SECTOR ${sector.n} PURGED<small>in ${Math.floor(sector.t / 60)}:${String(Math.floor(sector.t % 60)).padStart(2, '0')}</small>`, 4); }
    return;
  }
  e.hp = 0; stats.kills++; scene.remove(e.g); const y = ridgeH(e.x, e.z) + .9;
  burst(e.x, y, e.z, e.K.col, e.kind === 'cube' ? 36 : 16, e.kind === 'cube' ? 9 : 6, .8); fxKill(e, y);
  for (let i = 0; i < 2; i++) emit(e.x, y, e.z, (Math.random() - .5) * 4, 3, (Math.random() - .5) * 4, 0x80f0ff, 2, 0, true);
}
function damage(e, d) {
  if (e.nest ? e.dead : e.hp <= 0) return; e.hp -= d; stats.hits++; H.sinceHit = 0;
  burst(e.x, ridgeH(e.x, e.z) + (e.nest ? 2 : .9), e.z, e.K.col, 6, 4, .35); if (e.hp <= 0) kill(e);
}
function hitDmg(sp) {
  const h = L.hit; let d = h.dmg * ctl.pow * (h.effortBase + h.effortMul * ctl.eff) * (sp > h.fastSpeed ? h.fastMul : 1);
  if (EV.climb) d *= L.events.climb.dmgMul; return d * H.flow;
}
function step(dt) {
  stats.t += dt; sector.t += dt;
  if (ctl.ride) { const seq = LOOK_RIDES[ctl.ride], tot = seq.reduce((a, b) => a + b[0], 0); let t = stats.t % tot; for (const [d, e] of seq) { if (t < d) { ctl.eff = e; break; } t -= d; } }
  if (sector.clearT >= 0 && sector.t - sector.clearT > 4) { sector.n++; newSector(); }
  events(dt);
  const e_ = ctl.eff, surge = ctl.surge, hu = L.hunt, sprinting = !!EV.sprint;
  const vmax = (hu.speed + hu.speedPerEffort * e_) * (surge ? L.surge.speedMul : 1) * (sprinting ? L.events.sprint.speedMul : 1) * (H.dashT > 0 ? L.dash.mul : 1);
  H.dashT = Math.max(0, H.dashT - dt); H.dashCd = Math.max(0, H.dashCd - dt); H.sinceHit += dt;
  // ride mechanics: Flow builds while riding steadily, the Capacitor charges on hard efforts and overcharges the lightning
  const rel = e_ * L.relPerEffort, FL = L.flow, CP = L.cap;
  H.flow = rel >= FL.lo && rel <= FL.hi ? Math.min(FL.max, H.flow + FL.build * dt) : Math.max(1, H.flow - FL.decay * dt);
  H.cap = rel >= CP.at ? Math.min(1, H.cap + (rel - CP.at + .1) * CP.charge * dt) : Math.max(0, H.cap - CP.drain * dt);
  const over = H.cap > CP.on;
  // follow the target pack's middle as it moves; packs already close are left to the lightning
  if (H.target) { const T_ = H.target; T_.members = T_.members.filter(m => m.nest ? !m.dead : m.hp > 0); let W = 0, cx = 0, cz = 0; for (const m of T_.members) { const w = m.w || 1; W += w; cx += m.x * w; cz += m.z * w; } if (W) { T_.cx = cx / W; T_.cz = cz / W; } }
  // a pass: dive at the pack's middle; once through it (or past the closest point, if the turn couldn't bring it in), hold the
  // heading for `through` metres so the pass carries out the far side, then pick the next pack
  if (H.thru > 0) { H.thru -= vmax * dt; if (H.thru <= 0) chooseTarget(); }
  else if (!H.target || !H.target.members.length) chooseTarget();
  else { // a stall is no hits for a while without closing in (a long leg across the map isn't one)
    const T_ = H.target, dc = len(T_.cx - H.x, T_.cz - H.z);
    if (H.sinceHit > hu.retarget && dc >= T_.dPrev) { stats.stalls++; chooseTarget(); }
    else { if (dc < hu.passR || (T_.closing && dc < hu.skipR && dc > T_.dPrev)) { H.thru = hu.through; stats.passes++; } if (dc < T_.dPrev) T_.closing = true; T_.dPrev = dc; }
  }
  if (ctl.dash && H.dashCd <= 0) { ctl.dash = false; chooseTarget(); H.dashT = L.dash.time; H.dashCd = L.dash.cd; if (H.target) { const dx = H.target.cx - H.x, dz = H.target.cz - H.z, d = len(dx, dz) || 1; H.vx = dx / d * vmax; H.vz = dz / d * vmax; H.sp = vmax; } burst(H.x, ridgeH(H.x, H.z) + .6, H.z, 0x80e8ff, 24, 8, .4, 1); } else ctl.dash = false;
  // steer: turn the velocity smoothly towards the target with a gentle weave, pushed softly off the walls
  let dx = 0, dz = 0; if (H.thru > 0) { dx = H.vx; dz = H.vz; } else if (H.target) { dx = H.target.cx - H.x; dz = H.target.cz - H.z; } else { dx = Math.cos(stats.t * .7) * 15 - H.x; dz = Math.sin(stats.t * 1.1) * 10 - H.z; }
  let d = len(dx, dz) || 1; dx /= d; dz /= d; const wv = H.thru > 0 ? 0 : Math.sin(stats.t * 2) * hu.weave; [dx, dz] = [dx - dz * wv, dz + dx * wv];
  const wx = AX - hu.wall, wz = AZ - hu.wall;
  const ax = H.x + H.vx * .5, az = H.z + H.vz * .5; if (ax < -wx) dx += (-wx - ax) * .5; if (ax > wx) dx -= (ax - wx) * .5; if (az < -wz) dz += (-wz - az) * .5; if (az > wz) dz -= (az - wz) * .5;
  // turn the heading towards the wanted one at a limited rate (rad/s), so even a target straight behind brings it round
  const hd = Math.atan2(H.vz, H.vx), want = Math.atan2(dz, dx), turn = (hu.turn + hu.turnPerEffort * e_) * vmax / (hu.speed + hu.speedPerEffort * e_) * (H.dashT > 0 ? 1.5 : 1) * dt; // speed boosts turn faster too, so the circle stays the same
  // brake into hard turns: a target well off the nose drops the speed, and the turn rate rises as the speed drops (the same grip), so
  // it makes a tight hairpin at the pack instead of a wide loop through empty space, then accelerates out
  const diff = Math.atan2(Math.sin(want - hd), Math.cos(want - hd)), B = hu.brake, k = H.thru > 0 ? 0 : Math.max(0, Math.min(1, (Math.abs(diff) - B.from) / (B.full - B.from)));
  const spWant = vmax * (1 - (1 - B.min) * k); H.sp = Math.min(vmax, H.sp > spWant ? Math.max(spWant, H.sp - B.decel * dt) : Math.min(spWant, H.sp + B.accel * dt));
  const tr = turn * vmax / Math.max(H.sp, 1), nh = hd + Math.max(-tr, Math.min(tr, diff)); const sp = H.sp;
  H.vx = Math.cos(nh) * sp; H.vz = Math.sin(nh) * sp;
  const px = H.x, pz = H.z; H.x += H.vx * dt; H.z += H.vz * dt;
  if (Math.abs(H.x) > AX || Math.abs(H.z) > AZ) { stats.wall++; H.x = Math.max(-AX, Math.min(AX, H.x)); H.z = Math.max(-AZ, Math.min(AZ, H.z)); }
  // strikes along the path
  const hx = H.x - px, hz = H.z - pz, hl = hx * hx + hz * hz || 1, R = L.hit.r + L.hit.perEffort * e_, dmg = hitDmg(sp), chain = surge && (e_ >= L.chain.effort || sprinting); // lightning only while Surging (to be tied to power later)
  let near_ = false;
  for (const e of hittable()) {
    if (!near_ && (e.x - H.x) ** 2 + (e.z - H.z) ** 2 < (R + e.K.r + 1) ** 2) { near_ = true; stats.engaged += dt; } // time in contact range, for the readout and tests
    e.hitCd -= dt; if (e.hitCd > 0) continue;
    const t = Math.max(0, Math.min(1, ((e.x - px) * hx + (e.z - pz) * hz) / hl)), cx = px + hx * t - e.x, cz = pz + hz * t - e.z;
    if (cx * cx + cz * cz < (R + e.K.r) ** 2) {
      e.hitCd = .3; if (!e.nest) { const s = Math.sign((e.x - px) * hz - (e.z - pz) * hx) || 1; e.vx += -hz / Math.sqrt(hl) * s * 8; e.vz += hx / Math.sqrt(hl) * s * 8; }
      damage(e, dmg);
      if (chain && !e.nest) { let n = 0; for (const f of mobs) { if (n >= L.chain.n) break; if (f === e || f.hp <= 0 || f.rise > 0) continue; if ((f.x - e.x) ** 2 + (f.z - e.z) ** 2 < L.chain.r ** 2) { bolt(e.x, ridgeH(e.x, e.z) + .9, e.z, f.x, ridgeH(f.x, f.z) + .9, f.z); damage(f, dmg * .5); n++; } } }
    }
  }
  // lightning, only while Surging: strikes the nearest targets in range on a timer (faster and wider when the Capacitor is overcharged)
  H.arcT -= dt;
  if (surge && H.arcT <= 0) { // only while Surging
    H.arcT = L.arc.every / (over ? CP.rateMul : 1); const n = L.arc.n + (over ? CP.extraN : 0), R2 = (L.arc.range + L.arc.rangePerEffort * e_) ** 2, hy = ridgeH(H.x, H.z) + .8;
    const near = hittable().map(e => [e, (e.x - H.x) ** 2 + (e.z - H.z) ** 2]).filter(a => a[1] < R2).sort((a, b) => a[1] - b[1]).slice(0, n);
    for (const [e] of near) { bolt(H.x, hy, H.z, e.x, ridgeH(e.x, e.z) + (e.nest ? 2 : .9), e.z); damage(e, dmg * L.arc.dmg * (over ? CP.dmgMul : 1)); }
  }
  if (surge) { H.surgeArc -= dt; if (H.surgeArc <= 0) { H.surgeArc = L.surge.arcEvery; let best = null, bd = L.surge.arcR ** 2; for (const f of mobs) { if (f.hp <= 0 || f.rise > 0) continue; const dd = (f.x - H.x) ** 2 + (f.z - H.z) ** 2; if (dd < bd) { bd = dd; best = f; } } if (best) { bolt(H.x, ridgeH(H.x, H.z) + .7, H.z, best.x, ridgeH(best.x, best.z) + .9, best.z); damage(best, dmg * .5); } } }
  // nests: send waves on a timer; at full pressure they hold, and an overrun grows them extra waves
  const press = pressure(); stats.pressSum += press / L.pressure.cap * dt;
  if (press >= L.pressure.cap) { H.overrun = (H.overrun || 0) + dt; if (H.overrun >= L.pressure.overrunEvery) { H.overrun = 0; stats.overruns++; sector.clean = Math.max(0, sector.clean - 4); fxOverrun(); for (const n of nests) if (!n.dead && n.extra < L.pressure.maxExtra) { n.waves += L.pressure.overrunWaves; n.extra++; } say('OVERRUN<small>the nests grow stronger</small>', 2); } }
  else H.overrun = 0;
  for (const n of nests) { if (n.dead || n.waves <= 0) continue; n.timer -= dt; if (n.timer <= 0 && press < L.pressure.cap) { n.timer = L.nests.every; spawnWave(n); } }
  // mobs: rise out of the floor, hunt the hero when close, otherwise guard their nest; keep apart; Surge pulls them in
  for (const e of mobs) {
    if (e.hp <= 0) continue; if (e.rise > 0) { e.rise -= dt; continue; }
    const ex = H.x - e.x, ez = H.z - e.z, ed = len(ex, ez) || 1; let ax = 0, az = 0;
    if (ed < 14) { ax += ex / ed * 2.2; az += ez / ed * 2.2; } else { const nx = e.home.x - e.x, nz = e.home.z - e.z, nd = len(nx, nz) || 1; if (nd > 5) { ax += nx / nd * 1.5; az += nz / nd * 1.5; } }
    if (surge && ed < L.surge.pullR) { ax += ex / ed * L.surge.pull * (1 - ed / L.surge.pullR); az += ez / ed * L.surge.pull * (1 - ed / L.surge.pullR); }
    for (const f of mobs) { if (f === e || f.hp <= 0) continue; const ox = e.x - f.x, oz = e.z - f.z, o2 = ox * ox + oz * oz, m = e.K.r + f.K.r + .2; if (o2 < m * m && o2 > 1e-4) { const o = Math.sqrt(o2); ax += ox / o * 5; az += oz / o * 5; } }
    e.vx += (ax - e.vx) * Math.min(1, dt * 3); e.vz += (az - e.vz) * Math.min(1, dt * 3);
    e.x = Math.max(-AX, Math.min(AX, e.x + e.vx * dt)); e.z = Math.max(-AZ, Math.min(AZ, e.z + e.vz * dt));
  }
  for (let i = mobs.length - 1; i >= 0; i--) if (mobs[i].hp <= 0) mobs.splice(i, 1);
  for (const p of PS) {
    if (p.l <= 0) continue; p.l -= dt;
    if (p.home) { const hx_ = H.x - p.x, hy = ridgeH(H.x, H.z) + .6 - p.y, hz_ = H.z - p.z, hd = Math.hypot(hx_, hy, hz_) || 1; p.vx += hx_ / hd * 60 * dt; p.vy += hy / hd * 60 * dt; p.vz += hz_ / hd * 60 * dt; p.vx *= .95; p.vy *= .95; p.vz *= .95; if (hd < .6) p.l = 0; }
    else { p.vy -= p.g * dt; p.vx *= .97; p.vz *= .97; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; const fl = ridgeH(p.x, p.z) + .05; if (p.y < fl && !p.home) { p.y = fl; p.vy *= -.3; }
  }
  // the cleansed territory: grows from the centre with progress, creeps back under pressure, floods red at a new sector
  { let tot = 0, left = 0, dead = 0; for (const n of nests) { tot += L.nests.waves + n.extra; left += n.dead ? 0 : n.waves; dead += n.dead ? 1 : 0; }
    const prog = (tot - left + dead * 2) / (tot + nests.length * 2), pr = pressure() / L.pressure.cap;
    const tgt = sector.clearT >= 0 ? MAXR + 12 : MAXR * prog * (1 - .5 * Math.max(0, pr - .6) / .4);
    sector.clean += Math.max(-(sector.t < 3 ? 30 : 3) * dt, Math.min(5 * dt, tgt - sector.clean)); }
  EV.bannerT -= dt;
}

// ---- drawing
const camAt = new T.Vector3(H.x, 0, H.z); let shake = 0, lastKills = 0, camYaw = Math.PI;
const rr = (a, b) => a + Math.random() * (b - a), tv = new T.Vector3();
function draw(dt) { Math.random = visRnd; try { drawInner(dt); } finally { Math.random = gameRnd; } }
function drawInner(dt) {
  const f = dt || 1 / 60, yaw = Math.atan2(H.vx, H.vz), hy = ridgeH(H.x, H.z) + .8, e_ = ctl.eff, gold = EV.sprint || EV.climb, t = stats.t, surge = ctl.surge;
  const col = surge ? 0x9a70ff : gold ? 0xffc040 : 0x30c8ff, lvl = ctl.pow < .8 ? 1 : ctl.pow < 1.4 ? 2 : 3, pul = 1 + Math.sin(t * 30) * .08;
  // the hero: a white-hot core, a corona of spikes, electric rings (more as hero power grows), a beam trail and swirling streaks
  heroG.position.set(H.x, hy, H.z);
  core.scale.setScalar((.8 + e_ * .5 + (surge ? .5 : 0) + (H.cap > L.cap.on ? .5 : 0)) * pul); halo.scale.setScalar((2.6 + e_ * 2 + (surge ? 2 : 0)) * pul); halo2.scale.setScalar(7 + e_ * 4 + (surge ? 5 : 0));
  halo.material.color.set(col); halo2.material.color.set(surge ? 0x5020c0 : gold ? 0x806010 : 0x1060ff);
  const ns = Math.min(SPK, Math.round((25 + 40 * lvl) * (surge ? 1.5 : 1)));
  for (let i = 0; i < ns; i++) {
    tv.set(Math.random() - .5, Math.random() - .5, Math.random() - .5).normalize(); const Ln = (.35 + Math.pow(Math.random(), 3) * 1.8) * (.8 + e_ * .5) * (surge ? 1.5 : 1), o = i * 6, w = Math.random() < .15 ? 1 : .55;
    spkPos[o] = tv.x * .15; spkPos[o + 1] = tv.y * .15; spkPos[o + 2] = tv.z * .15; spkPos[o + 3] = tv.x * Ln; spkPos[o + 4] = tv.y * Ln; spkPos[o + 5] = tv.z * Ln;
    spkCol[o] = spkCol[o + 1] = spkCol[o + 2] = w; spkCol[o + 3] = gold ? .5 * w : .05; spkCol[o + 4] = .35 * w; spkCol[o + 5] = gold ? .05 : .7 * w;
  }
  spkG.setDrawRange(0, ns * 2); spkG.attributes.position.needsUpdate = spkG.attributes.color.needsUpdate = true;
  eRings.forEach((r, j) => {
    r.grp.visible = j < lvl; if (!r.grp.visible) return; r.grp.rotation.y = t * r.spin; r.c.material.color.set(gold ? 0xfff0b0 : 0xc8f8ff); r.w.material.color.set(col);
    const P = [], R = r.r * (1 + e_ * .15) * (surge ? 1.25 : 1); for (let i = 0; i <= 48; i++) { const a = i / 48 * 6.2832, jt = i === 48 ? 0 : 1; P.push(Math.cos(a) * R * (1 + (Math.random() - .5) * .08 * jt), (Math.random() - .5) * .18 * jt, Math.sin(a) * R * (1 + (Math.random() - .5) * .08 * jt)); }
    P[144] = P[0]; P[145] = P[1]; P[146] = P[2]; r.g.setPositions(P);
  });
  if (dt > 0) { const lst = hist.pop(); lst.set(H.x, hy - .1, H.z); hist.unshift(lst); }
  trail.U.col.value.set(col); trail.set(hist, cam.position, k => (.32 + e_ * .3 + (surge ? .2 : 0) + (H.dashT > 0 ? .3 : 0)) * Math.pow(1 - k, .5));
  if (dt > 0) {
    for (let i = 0; i < Math.round((3 + e_ * 5) * (surge ? 2 : 1)); i++) { tv.set(Math.random() - .5, Math.random() - .5, Math.random() - .5).normalize(); fxS.emit(H.x + tv.x * .8, hy + tv.y * .8, H.z + tv.z * .8, -tv.z * 7 + tv.x * 2, tv.y * 2, tv.x * 7 + tv.z * 2, Math.random() < .3 ? 0xffffff : col, rr(.3, .8), { len: .05, drag: .97, orb: 18 }); }
    if (Math.random() < .4 + e_ * .6) { const p = hist[Math.floor(rr(4, 30))]; fxS.emit(p.x, p.y, p.z, rr(-2, 2), rr(0, 2), rr(-2, 2), gold ? 0xffd070 : 0x40c0ff, rr(.4, .8), { len: .1, drag: .95 }); }
  }
  for (const e of mobs) {
    const k = e.rise > 0 ? 1 - e.rise / .8 : 1; e.g.position.set(e.x, ridgeH(e.x, e.z) + .9 + Math.sin(t * 2 + e.ph) * .15 - (1 - k) * 1.5, e.z);
    e.g.scale.setScalar(Math.max(.05, k)); e.g.rotation.set(t * e.spin * .5, t * e.spin, 0);
  }
  for (const n of nests) { n.g.position.set(n.x, ridgeH(n.x, n.z) + 2.2, n.z); n.core.rotation.set(t * .4, t * .7, 0); n.sh.visible = n.waves > 0; n.sh.rotation.y = -t * .3; const k = n.waves > 0 ? 1 : .6 + .4 * Math.max(0, n.hp / n.maxHp); n.core.scale.setScalar(k); }
  fxS.update(f, H.x, hy, H.z); fxH.update(f, t); zap.update(f);
  for (let i = 0; i < PN; i++) { const p = PS[i], k = Math.max(0, p.l / p.ml); pPos[i * 3] = p.x; pPos[i * 3 + 1] = p.l > 0 ? p.y : -99; pPos[i * 3 + 2] = p.z; pCol[i * 3] = p.c.r * k; pCol[i * 3 + 1] = p.c.g * k; pCol[i * 3 + 2] = p.c.b * k; }
  pg.attributes.position.needsUpdate = pg.attributes.color.needsUpdate = true;
  // grid: wells, ridges, the cleansed territory spreading from the centre, red halos round live nests, shockwave ripples
  const wl = [[H.x, H.z, surge ? 1 : .3 + e_ * .2 + (H.dashT > 0 ? .4 : 0), surge ? 5 : 2.8]];
  for (const e of mobs) if (e.kind === 'cube' && e.rise <= 0 && wl.length < 8) wl.push([e.x, e.z, .3, 1.8]);
  for (let i = 0; i < 8; i++) { const w = wl[i]; if (w) wells[i].set(w[0], w[1], w[2], w[3]); else wells[i].set(0, 0, 0, 1); }
  RIDGES.forEach((r, i) => ridgeU[i].set(r[0], r[1], r[2], r[3]));
  const pr = Math.min(1, pressure() / L.pressure.cap);
  for (let i = 0; i < 4; i++) { const n = nests[i]; if (n && !n.dead) nestU[i].set(n.x, n.z, 1, 4.5 + pr * 5 + (n.waves > 0 ? 1.5 : 0)); else nestU[i].set(0, 0, 0, 1); }
  for (const r of fxv.rips) { r.r += f * 20; r.s *= Math.exp(-f * 1.1); }
  fxv.rips = fxv.rips.filter(r => r.s > .02); for (let i = 0; i < 3; i++) { const r = fxv.rips[i]; if (r) ripU[i].set(r.x, r.z, r.r, r.s); else ripU[i].set(0, 0, 0, 0); }
  gridU.pulse.value = t * 2.5; gridU.t.value = t; gridU.clean.value = sector.clean;
  // camera: fixed angle, or a gentle chase that turns slowly towards the way the hero is heading
  if (stats.kills > lastKills && e_ > .7) shake = Math.min(.5, shake + .1 * (stats.kills - lastKills)); lastKills = stats.kills; shake *= Math.exp(-f * 6);
  camAt.lerp(tv.set(H.x + H.vx * .25, 0, H.z + H.vz * .25), 1 - Math.exp(-f * 2));
  if (ctl.cam === 'chase') {
    camYaw += Math.atan2(Math.sin(yaw - camYaw), Math.cos(yaw - camYaw)) * Math.min(1, f * .7);
    cam.position.set(camAt.x - Math.sin(camYaw) * 19 + (Math.random() - .5) * shake, 14, camAt.z - Math.cos(camYaw) * 19 + (Math.random() - .5) * shake);
    cam.lookAt(camAt.x + Math.sin(camYaw) * 4, 0, camAt.z + Math.cos(camYaw) * 4);
  } else {
    camAt.x = Math.max(-AX + 14, Math.min(AX - 14, camAt.x)); camAt.z = Math.max(-AZ + 6, Math.min(AZ - 4, camAt.z));
    cam.position.set(camAt.x + (Math.random() - .5) * shake, 17, camAt.z + 21 + (Math.random() - .5) * shake); cam.lookAt(camAt.x, 0, camAt.z - 2);
  }
  gridU.camp.value.copy(cam.position);
  fxv.flash *= Math.exp(-f * 5);
  post.uniforms.amt.value = .003 + (surge ? .005 : 0) + shake * .006; post.uniforms.time.value = t; post.uniforms.flash.value = fxv.flash; post.uniforms.flashCol.value.copy(fxv.flashCol);
  bloom.strength = .85 + e_ * .3 + (surge ? .3 : 0) + fxv.flash * .6;
  composer.render();
}

// ---- HUD and controls
const ZONES = [[.5, 'ZONE 1: EASY'], [.75, 'ZONE 2: ENDURANCE'], [.9, 'ZONE 3: TEMPO'], [1.05, 'ZONE 4: THRESHOLD'], [9, 'ZONE 5: VO2']];
function hud() {
  const rel = ctl.eff * L.relPerEffort, w = Math.round(rel * L.ftp), pr = pressure() / L.pressure.cap;
  $('watts').textContent = w + 'W'; $('zone').textContent = (ZONES.find(z => rel < z[0]) || ZONES[4])[1];
  const left = nests.reduce((s, n) => s + (n.dead ? 0 : n.waves), 0), alive = nests.filter(n => !n.dead).length;
  $('sector').innerHTML = `SECTOR ${sector.n} · <em>${Math.min(100, Math.round(sector.clean / MAXR * 100))}% CLEANSED</em> · TOUGHNESS ×${tough().toFixed(2)} · ${Math.floor(sector.t / 60)}:${String(Math.floor(sector.t % 60)).padStart(2, '0')}`;
  $('pressB').style.width = Math.min(100, pr * 100) + '%';
  $('nests').textContent = `NESTS ${alive}/${nests.length} · WAVES LEFT ${left} · ${stats.kills} KILLS`;
  $('powV').textContent = ctl.pow.toFixed(2) + '×';
  $('surgeS').textContent = ctl.surge ? 'ACTIVE' : 'READY'; $('surgeB').style.width = ctl.surge ? '100%' : '60%';
  $('flowS').textContent = H.flow > 1.01 ? `×${H.flow.toFixed(2)} DMG` : rel < L.flow.lo ? 'RIDE STEADY' : rel > L.flow.hi ? 'TOO HARD' : 'BUILDING'; $('flowB').style.width = (H.flow - 1) / (L.flow.max - 1) * 100 + '%';
  $('capS').textContent = H.cap > L.cap.on ? 'OVERCHARGED' : rel >= L.cap.at ? 'CHARGING' : ''; $('capB').style.width = H.cap * 100 + '%';
  $('dashS').textContent = H.dashCd > 0 ? '…' : 'READY'; $('dashB').style.width = (100 * (1 - H.dashCd / L.dash.cd)) + '%';
  let b = EV.bannerT > 0 ? EV.banner : '';
  if (!b && EV.climb) b = `CLIMBING<small>hold it: ${Math.ceil(L.events.climb.hold - EV.climb.held)} s to the summit</small>`;
  else if (!b && EV.sprint) b = 'SPRINT';
  $('banner').innerHTML = b; effEl.value = ctl.eff;
}
const effEl = $('eff'); effEl.value = ctl.eff; effEl.oninput = () => { ctl.eff = +effEl.value; ctl.ride = ''; $('ride').value = ''; };
const powEl = $('pow'); powEl.value = ctl.pow; powEl.oninput = () => { ctl.pow = +powEl.value; };
$('ride').value = ctl.ride; $('ride').onchange = e => { ctl.ride = e.target.value; };
const setCam = c => { ctl.cam = c; $('cam').textContent = 'CAM: ' + c.toUpperCase(); }; setCam(ctl.cam); $('cam').onclick = () => setCam(ctl.cam === 'fixed' ? 'chase' : 'fixed');
const setSurge = v => { ctl.surge = v; $('surge').classList.toggle('on', v); }; setSurge(ctl.surge);
$('surge').onclick = () => setSurge(!ctl.surge); $('dash').onclick = () => { ctl.dash = true; };
addEventListener('keydown', e => { if (e.code === 'Space') ctl.dash = true; if (e.key === 'Shift') setSurge(!ctl.surge); if (e.key === 'c') setCam(ctl.cam === 'fixed' ? 'chase' : 'fixed'); if (e.key === 'w') { ctl.eff = Math.min(1, ctl.eff + .1); ctl.ride = ''; } if (e.key === 's') { ctl.eff = Math.max(0, ctl.eff - .1); ctl.ride = ''; } });
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h); composer.setSize(w, h); cam.aspect = w / h; cam.fov = w < h ? 62 : 42; cam.updateProjectionMatrix(); for (const m of lineMats) m.resolution.set(w, h); }
addEventListener('resize', resize); resize();

const DT = 1 / 60;
function sim(s) { for (let i = 0; i < s / DT; i++) step(DT); }
window.__look = { sim, ctl, H, mobs, nests, step: () => step(DT), stats: () => ({ ...stats, clean: sector.clean / MAXR, sector: sector.n, sectorT: sector.t, times: [...sector.times], pressure: pressure() / L.pressure.cap, avgPressure: stats.pressSum / Math.max(stats.t, .01), wavesLeft: nests.reduce((s, n) => s + (n.dead ? 0 : n.waves), 0), nestsAlive: nests.filter(n => !n.dead).length }) };
newSector(); sim(+(q.get('warm') || 0));
const paused = q.get('pause') === '1'; let last = performance.now(), acc = 0;
function frame(now) {
  const dt = Math.min(.1, (now - last) / 1000); last = now;
  if (!paused) { acc += dt; while (acc >= DT) { step(DT); acc -= DT; } }
  draw(paused ? 0 : dt); hud(); window.__lookReady = true; requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
