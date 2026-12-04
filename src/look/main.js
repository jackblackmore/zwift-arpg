// Look test v2 (/look/): a hunter-seeker hero keeping on top of the mobs that corruption nests keep spawning.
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
import { rng, glowTex, glowSprite } from '../motion/lib.js';
import { LOOK as L, LOOK_RIDES } from '../data/look.js';

const q = new URLSearchParams(location.search), $ = id => document.getElementById(id);
const rand = rng(+(q.get('seed') || 777)); Math.random = () => rand();
const AX = 34, AZ = 22; // the arena's half-size

// ---- renderer, camera, bloom
const renderer = new T.WebGLRenderer({ antialias: true }); renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); $('view').appendChild(renderer.domElement);
const scene = new T.Scene(); scene.background = new T.Color(0x02030a);
const cam = new T.PerspectiveCamera(42, 1, .1, 300);
const composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, cam));
const bloom = new UnrealBloomPass(new T.Vector2(256, 256), 1.2, .55, .18); composer.addPass(bloom);
const lineMats = [];
const lmat = (c, w, o = 1) => { const m = new LineMaterial({ color: c, linewidth: w, transparent: true, opacity: o, blending: T.AdditiveBlending, depthWrite: false }); lineMats.push(m); return m; };

// ---- terrain: fixed ridges plus one that rises during a climb (shared by the shader and the code that places things)
const RIDGES = [[-16, -10, 2.2, 6], [14, -12, 1.8, 7], [20, 10, 2.4, 6], [0, 0, 0, 7]]; // the last is the climb's
const ridgeH = (x, z) => { let h = 0; for (const [rx, rz, a, r] of RIDGES) { const dx = x - rx, dz = z - rz; h += a * Math.exp(-(dx * dx + dz * dz) / (r * r)); } return h; };

// ---- the grid: corruption glows round live nests, stronger as pressure builds
const GW = AX * 2 + 24, GD = AZ * 2 + 24;
const wells = Array.from({ length: 8 }, () => new T.Vector4(0, 0, 0, 1)), ridgeU = RIDGES.map(() => new T.Vector4()), nestU = Array.from({ length: 4 }, () => new T.Vector4(0, 0, 0, 1));
const gridU = { wells: { value: wells }, ridges: { value: ridgeU }, nests: { value: nestU }, camp: { value: new T.Vector3() }, pulse: { value: 0 } };
{
  const P = [], step = 1.25, seg = .42;
  for (let x = -GW / 2; x <= GW / 2 + 1e-6; x += step) for (let z = -GD / 2; z < GD / 2 - 1e-6; z += seg) P.push(x, 0, z, x, 0, z + seg);
  for (let z = -GD / 2; z <= GD / 2 + 1e-6; z += step) for (let x = -GW / 2; x < GW / 2 - 1e-6; x += seg) P.push(x, 0, z, x + seg, 0, z);
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
  const m = new T.LineSegments(g, new T.ShaderMaterial({
    uniforms: gridU, transparent: true, blending: T.AdditiveBlending, depthWrite: false,
    vertexShader: `uniform vec4 wells[8]; uniform vec4 ridges[4]; uniform vec4 nests[4]; uniform vec3 camp;
      varying float vC; varying float vW; varying float vH; varying float vD;
      void main(){ vec3 p = position; float h = 0., w = 0., c = 0.;
        for (int i = 0; i < 4; i++) { vec4 r = ridges[i]; vec2 d = p.xz - r.xy; h += r.z * exp(-dot(d, d) / (r.w * r.w)); }
        for (int i = 0; i < 4; i++) { vec4 n = nests[i]; vec2 d = p.xz - n.xy; c += n.z * exp(-dot(d, d) / (n.w * n.w)); }
        for (int i = 0; i < 8; i++) { vec4 q = wells[i]; vec2 d = q.xy - p.xz; float f = q.z * exp(-dot(d, d) / (q.w * q.w)); w += f; p.xz += d * min(f * .35, .6); }
        p.y = h - w * 2.2; vC = clamp(c, 0., 1.); vW = w; vH = h;
        vec4 wp = modelMatrix * vec4(p, 1.); vD = length(wp.xyz - camp); gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `uniform float pulse; varying float vC; varying float vW; varying float vH; varying float vD;
      void main(){ vec3 clean = vec3(.08, .38, 1.), bad = mix(vec3(.95, .1, .62), vec3(1., .52, .1), clamp(vH / 2.4, 0., 1.));
        vec3 c = mix(clean * .55, bad * (.45 + .16 * sin(pulse + vH * 2.5)), vC) + vec3(.45, .85, 1.) * clamp(vW, 0., 1.2) * .7;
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
const sector = { n: 1, t: 0, clearT: -1, times: [] };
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
const H = { ut: 0, x: 0, z: 0, vx: 0, vz: -10, target: null, sinceHit: 0, dashT: 0, dashCd: 0, surgeArc: 0, yaw: Math.PI };
const ctl = { eff: +(q.get('eff') ?? .55), pow: +(q.get('pow') ?? 1), surge: q.get('surge') === '1', dash: false, ride: q.get('ride') || '', cam: q.get('cam') || 'fixed' };
const stats = { t: 0, kills: 0, hits: 0, stalls: 0, wall: 0, overruns: 0, climbs: 0, sprints: 0, pressSum: 0 };
const heroG = new T.Group(); scene.add(heroG);
{
  const pts3 = [[0, 1.1], [.7, -.65], [0, -.25], [-.7, -.65], [0, 1.1]].flatMap(([x, z]) => [x, 0, z]);
  const lg = new LineGeometry(); lg.setPositions(pts3); heroG.add(new Line2(lg, lmat(0xbff8ff, 3.2)));
  const sh = new T.Shape([[0, 1.1], [.7, -.65], [0, -.25], [-.7, -.65]].map(([x, z]) => new T.Vector2(x, z)));
  const f = new T.Mesh(new T.ShapeGeometry(sh), new T.MeshBasicMaterial({ color: 0x40d8ff, transparent: true, opacity: .18, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide })); f.rotation.x = Math.PI / 2; heroG.add(f);
}
const core = glowSprite(0xe8ffff, .9); scene.add(core);
const TN = 90, trailPos = new Float32Array(TN * 6), trailAlpha = new Float32Array(TN * 2), hist = [];
const trailG = new T.BufferGeometry(); trailG.setAttribute('position', new T.BufferAttribute(trailPos, 3)); trailG.setAttribute('a', new T.BufferAttribute(trailAlpha, 1));
{ const idx = []; for (let i = 0; i < TN - 1; i++) { const a = i * 2, b = a + 2; idx.push(a, b, a + 1, a + 1, b, b + 1); } trailG.setIndex(idx); }
const trailM = new T.ShaderMaterial({ uniforms: { col: { value: new T.Color(0x30b8ff) } }, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide,
  vertexShader: 'attribute float a; varying float vA; void main(){ vA = a; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: 'uniform vec3 col; varying float vA; void main(){ gl_FragColor = vec4(col * vA * 1.3, 1.); }' });
const trail = new T.Mesh(trailG, trailM); trail.frustumCulled = false; scene.add(trail);
const bolts = Array.from({ length: 10 }, () => { const g = new LineGeometry(); g.setPositions(new Array(30).fill(0)); const l = new Line2(g, lmat(0xc8f4ff, 2.2)); l.visible = false; l.frustumCulled = false; scene.add(l); return { l, g, t: 0 }; });
let boltNext = 0;
function bolt(x0, y0, z0, x1, y1, z1) {
  const b = bolts[boltNext++ % bolts.length], P = [];
  for (let i = 0; i < 10; i++) { const k = i / 9, j = i && i < 9 ? 1 : 0; P.push(x0 + (x1 - x0) * k + (Math.random() - .5) * .9 * j, y0 + (y1 - y0) * k + (Math.random() - .3) * .6 * j, z0 + (z1 - z0) * k + (Math.random() - .5) * .9 * j); }
  b.g.setPositions(P); b.l.computeLineDistances(); b.l.visible = true; b.t = .14;
}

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
    const s = Math.pow(W, P_.weightPow) / (d + P_.distAdd) * (1 + P_.ahead * (dx * fx + dz * fz) / d);
    if (s > bs) { bs = s; best = { members, cx, cz }; }
  }
  H.target = best; H.sinceHit = 0;
}
function kill(e) {
  if (e.nest) {
    e.dead = true; scene.remove(e.g); burst(e.x, ridgeH(e.x, e.z) + 2, e.z, 0xff6aa0, 90, 16, 1.3); shake = 1; say('NEST DESTROYED', 2);
    if (nests.every(n => n.dead)) { sector.clearT = sector.t; sector.times.push(sector.t); say(`SECTOR ${sector.n} PURGED<small>in ${Math.floor(sector.t / 60)}:${String(Math.floor(sector.t % 60)).padStart(2, '0')}</small>`, 4); }
    return;
  }
  e.hp = 0; stats.kills++; scene.remove(e.g); const y = ridgeH(e.x, e.z) + .9;
  burst(e.x, y, e.z, e.K.col, e.kind === 'cube' ? 36 : 16, e.kind === 'cube' ? 9 : 6, .8);
  for (let i = 0; i < 2; i++) emit(e.x, y, e.z, (Math.random() - .5) * 4, 3, (Math.random() - .5) * 4, 0x80f0ff, 2, 0, true);
}
function damage(e, d) {
  if (e.nest ? e.dead : e.hp <= 0) return; e.hp -= d; stats.hits++; H.sinceHit = 0;
  burst(e.x, ridgeH(e.x, e.z) + (e.nest ? 2 : .9), e.z, e.K.col, 6, 4, .35); if (e.hp <= 0) kill(e);
}
function hitDmg(sp) {
  const h = L.hit; let d = h.dmg * ctl.pow * (h.effortBase + h.effortMul * ctl.eff) * (sp > h.fastSpeed ? h.fastMul : 1);
  if (EV.climb) d *= L.events.climb.dmgMul; return d;
}
function step(dt) {
  stats.t += dt; sector.t += dt;
  if (ctl.ride) { const seq = LOOK_RIDES[ctl.ride], tot = seq.reduce((a, b) => a + b[0], 0); let t = stats.t % tot; for (const [d, e] of seq) { if (t < d) { ctl.eff = e; break; } t -= d; } }
  if (sector.clearT >= 0 && sector.t - sector.clearT > 4) { sector.n++; newSector(); }
  events(dt);
  const e_ = ctl.eff, surge = ctl.surge, hu = L.hunt, sprinting = !!EV.sprint;
  const vmax = (hu.speed + hu.speedPerEffort * e_) * (surge ? L.surge.speedMul : 1) * (sprinting ? L.events.sprint.speedMul : 1) * (H.dashT > 0 ? L.dash.mul : 1);
  const force = hu.steer + hu.steerPerEffort * e_;
  H.dashT = Math.max(0, H.dashT - dt); H.dashCd = Math.max(0, H.dashCd - dt); H.sinceHit += dt;
  // follow the pack's middle as it moves; once through it, carry on for a moment and then pick the next (which swings back wide)
  if (H.target) { const T_ = H.target; T_.members = T_.members.filter(m => m.nest ? !m.dead : m.hp > 0); let W = 0, cx = 0, cz = 0; for (const m of T_.members) { const w = m.w || 1; W += w; cx += m.x * w; cz += m.z * w; } if (W) { T_.cx = cx / W; T_.cz = cz / W; } }
  if (H.carry > 0) { H.carry -= dt; if (H.carry <= 0) chooseTarget(); }
  else if (!H.target || !H.target.members.length) chooseTarget();
  else if (H.sinceHit > hu.retarget) { stats.stalls++; chooseTarget(); }
  else { const tx = H.target.cx - H.x, tz = H.target.cz - H.z, td = len(tx, tz); if (td < L.pass.r || (td < L.pass.near && tx * H.vx + tz * H.vz < 0)) H.carry = L.pass.carry; }
  if (ctl.dash && H.dashCd <= 0) { ctl.dash = false; chooseTarget(); H.dashT = L.dash.time; H.dashCd = L.dash.cd; if (H.target) { H.carry = 0; const dx = H.target.cx - H.x, dz = H.target.cz - H.z, d = len(dx, dz) || 1; H.vx = dx / d * vmax; H.vz = dz / d * vmax; } burst(H.x, ridgeH(H.x, H.z) + .6, H.z, 0x80e8ff, 24, 8, .4, 1); } else ctl.dash = false;
  // seek: pull towards the target, hard enough to flick round after a strike
  let dx = 0, dz = 0; if (H.carry > 0) { dx = H.vx; dz = H.vz; } else if (H.target) { dx = H.target.cx - H.x; dz = H.target.cz - H.z; } else { dx = -H.x; dz = -H.z; }
  const fx_ = H.x + H.vx * .8, fz_ = H.z + H.vz * .8; if (Math.abs(fx_) > AX - 3 || Math.abs(fz_) > AZ - 3) { dx = -H.x; dz = -H.z; }
  let d = len(dx, dz) || 1; const vl = len(H.vx, H.vz) || 1, dot = (dx * H.vx + dz * H.vz) / (d * vl);
  if (dot < -.85 || (H.ut && dot < -.3)) { if (!H.ut) H.ut = (H.vx * dz - H.vz * dx) >= 0 ? 1 : -1; dx = H.vz * H.ut; dz = -H.vx * H.ut; d = vl; } else H.ut = 0;
  let sx = dx / d * vmax - H.vx, sz = dz / d * vmax - H.vz; const sl = len(sx, sz), fmax = force * (H.dashT > 0 ? 3 : 1);
  if (sl > fmax * dt) { sx *= fmax * dt / sl; sz *= fmax * dt / sl; }
  H.vx += sx; H.vz += sz; let sp = len(H.vx, H.vz); const smin = vmax * hu.minShare;
  if (sp > vmax) { H.vx *= vmax / sp; H.vz *= vmax / sp; sp = vmax; } else if (sp < smin) { H.vx *= smin / (sp || 1); H.vz *= smin / (sp || 1); sp = smin; }
  const px = H.x, pz = H.z; H.x += H.vx * dt; H.z += H.vz * dt;
  if (Math.abs(H.x) > AX || Math.abs(H.z) > AZ) { stats.wall++; H.x = Math.max(-AX, Math.min(AX, H.x)); H.z = Math.max(-AZ, Math.min(AZ, H.z)); }
  // strikes along the path
  const hx = H.x - px, hz = H.z - pz, hl = hx * hx + hz * hz || 1, R = L.hit.r + L.hit.perEffort * e_, dmg = hitDmg(sp), chain = e_ >= L.chain.effort || sprinting;
  for (const e of hittable()) {
    e.hitCd -= dt; if (e.hitCd > 0) continue;
    const t = Math.max(0, Math.min(1, ((e.x - px) * hx + (e.z - pz) * hz) / hl)), cx = px + hx * t - e.x, cz = pz + hz * t - e.z;
    if (cx * cx + cz * cz < (R + e.K.r) ** 2) {
      e.hitCd = .3; if (!e.nest) { const s = Math.sign((e.x - px) * hz - (e.z - pz) * hx) || 1; e.vx += -hz / Math.sqrt(hl) * s * 8; e.vz += hx / Math.sqrt(hl) * s * 8; }
      damage(e, dmg);
      if (chain && !e.nest) { let n = 0; for (const f of mobs) { if (n >= L.chain.n) break; if (f === e || f.hp <= 0 || f.rise > 0) continue; if ((f.x - e.x) ** 2 + (f.z - e.z) ** 2 < L.chain.r ** 2) { bolt(e.x, ridgeH(e.x, e.z) + .9, e.z, f.x, ridgeH(f.x, f.z) + .9, f.z); damage(f, dmg * .5); n++; } } }
    }
  }
  if (surge) { H.surgeArc -= dt; if (H.surgeArc <= 0) { H.surgeArc = L.surge.arcEvery; let best = null, bd = L.surge.arcR ** 2; for (const f of mobs) { if (f.hp <= 0 || f.rise > 0) continue; const dd = (f.x - H.x) ** 2 + (f.z - H.z) ** 2; if (dd < bd) { bd = dd; best = f; } } if (best) { bolt(H.x, ridgeH(H.x, H.z) + .7, H.z, best.x, ridgeH(best.x, best.z) + .9, best.z); damage(best, dmg * .5); } } }
  // nests: send waves on a timer; at full pressure they hold, and an overrun grows them extra waves
  const press = pressure(); stats.pressSum += press / L.pressure.cap * dt;
  if (press >= L.pressure.cap) { H.overrun = (H.overrun || 0) + dt; if (H.overrun >= L.pressure.overrunEvery) { H.overrun = 0; stats.overruns++; for (const n of nests) if (!n.dead && n.extra < L.pressure.maxExtra) { n.waves += L.pressure.overrunWaves; n.extra++; } say('OVERRUN<small>the nests grow stronger</small>', 2); } }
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
  EV.bannerT -= dt;
}

// ---- drawing
const camAt = new T.Vector3(H.x, 0, H.z); let shake = 0, lastKills = 0, camYaw = Math.PI;
function draw(dt) {
  const f = dt || 1 / 60, sp = len(H.vx, H.vz), yaw = Math.atan2(H.vx, H.vz), hy = ridgeH(H.x, H.z) + .6, e_ = ctl.eff, gold = EV.sprint || EV.climb;
  heroG.position.set(H.x, hy, H.z); heroG.rotation.y = yaw; core.position.set(H.x, hy + .1, H.z); core.scale.setScalar(.8 + e_ * .6 + (ctl.surge ? .6 : 0));
  if (dt > 0) { hist.unshift([H.x, hy - .2, H.z]); if (hist.length > TN) hist.pop(); }
  const w0 = .45 + e_ * .35 + (ctl.surge ? .1 : 0);
  for (let i = 0; i < TN; i++) {
    const p = hist[Math.min(i, hist.length - 1)] || [H.x, hy, H.z], a = hist[Math.max(0, Math.min(i, hist.length - 1) - 1)] || p, b = hist[Math.min(hist.length - 1, i + 1)] || p;
    let tx = a[0] - b[0], tz = a[2] - b[2]; const tl = Math.hypot(tx, tz) || 1, nx = -tz / tl, nz = tx / tl, k = 1 - i / TN, w = w0 * (.25 + .75 * k), o = i * 6;
    trailPos[o] = p[0] + nx * w; trailPos[o + 1] = p[1]; trailPos[o + 2] = p[2] + nz * w; trailPos[o + 3] = p[0] - nx * w; trailPos[o + 4] = p[1]; trailPos[o + 5] = p[2] - nz * w;
    trailAlpha[i * 2] = trailAlpha[i * 2 + 1] = i < hist.length ? k * k * (.55 + e_ * .3) * (ctl.surge ? .7 : 1) : 0;
  }
  trailG.attributes.position.needsUpdate = trailG.attributes.a.needsUpdate = true;
  trailM.uniforms.col.value.setHex(ctl.surge ? 0x9a70ff : gold ? 0xffc040 : 0x30b8ff);
  if (dt > 0 && Math.random() < .4 + e_ * .6) { const i = 4 + Math.floor(Math.random() * 30), p = hist[Math.min(i, hist.length - 1)]; if (p) emit(p[0], p[1] + .2, p[2], (Math.random() - .5) * 3, 1 + Math.random() * 2, (Math.random() - .5) * 3, gold ? 0xffd070 : 0x60d8ff, .6, 4); }
  for (const e of mobs) {
    const k = e.rise > 0 ? 1 - e.rise / .8 : 1; e.g.position.set(e.x, ridgeH(e.x, e.z) + .9 + Math.sin(stats.t * 2 + e.ph) * .15 - (1 - k) * 1.5, e.z);
    e.g.scale.setScalar(Math.max(.05, k)); e.g.rotation.set(stats.t * e.spin * .5, stats.t * e.spin, 0);
  }
  for (const n of nests) { n.g.position.set(n.x, ridgeH(n.x, n.z) + 2.2, n.z); n.core.rotation.set(stats.t * .4, stats.t * .7, 0); n.sh.visible = n.waves > 0; n.sh.rotation.y = -stats.t * .3; const k = n.waves > 0 ? 1 : .6 + .4 * Math.max(0, n.hp / n.maxHp); n.core.scale.setScalar(k); }
  for (const b of bolts) { if (b.t > 0) { b.t -= f; if (b.t <= 0) b.l.visible = false; } }
  for (let i = 0; i < PN; i++) { const p = PS[i], k = Math.max(0, p.l / p.ml); pPos[i * 3] = p.x; pPos[i * 3 + 1] = p.l > 0 ? p.y : -99; pPos[i * 3 + 2] = p.z; pCol[i * 3] = p.c.r * k; pCol[i * 3 + 1] = p.c.g * k; pCol[i * 3 + 2] = p.c.b * k; }
  pg.attributes.position.needsUpdate = pg.attributes.color.needsUpdate = true;
  // grid: wells, ridges, and corruption round each live nest growing with the pressure
  const wl = [[H.x, H.z, ctl.surge ? 1 : .18 + e_ * .12 + (H.dashT > 0 ? .4 : 0), ctl.surge ? 5 : 2.6]];
  for (const e of mobs) if (e.kind === 'cube' && e.rise <= 0 && wl.length < 8) wl.push([e.x, e.z, .3, 1.8]);
  for (let i = 0; i < 8; i++) { const w = wl[i]; if (w) wells[i].set(w[0], w[1], w[2], w[3]); else wells[i].set(0, 0, 0, 1); }
  RIDGES.forEach((r, i) => ridgeU[i].set(r[0], r[1], r[2], r[3]));
  const pr = Math.min(1, pressure() / L.pressure.cap);
  for (let i = 0; i < 4; i++) { const n = nests[i]; if (n && !n.dead) nestU[i].set(n.x, n.z, .55 + pr * .9, 8 + pr * 8 + (n.waves > 0 ? 2 : 0)); else nestU[i].set(0, 0, 0, 1); }
  gridU.pulse.value = stats.t * 2.5;
  // camera: fixed angle, or a gentle chase that turns slowly towards the way the hero is heading
  if (stats.kills > lastKills && e_ > .7) shake = Math.min(.5, shake + .1 * (stats.kills - lastKills)); lastKills = stats.kills; shake *= Math.exp(-f * 6);
  camAt.lerp(new T.Vector3(H.x + H.vx * .25, 0, H.z + H.vz * .25), 1 - Math.exp(-f * 2));
  if (ctl.cam === 'chase') {
    camYaw += Math.atan2(Math.sin(yaw - camYaw), Math.cos(yaw - camYaw)) * Math.min(1, f * .7);
    cam.position.set(camAt.x - Math.sin(camYaw) * 19 + (Math.random() - .5) * shake, 14, camAt.z - Math.cos(camYaw) * 19 + (Math.random() - .5) * shake);
    cam.lookAt(camAt.x + Math.sin(camYaw) * 4, 0, camAt.z + Math.cos(camYaw) * 4);
  } else {
    camAt.x = Math.max(-AX + 14, Math.min(AX - 14, camAt.x)); camAt.z = Math.max(-AZ + 6, Math.min(AZ - 4, camAt.z));
    cam.position.set(camAt.x + (Math.random() - .5) * shake, 17, camAt.z + 21 + (Math.random() - .5) * shake); cam.lookAt(camAt.x, 0, camAt.z - 2);
  }
  gridU.camp.value.copy(cam.position);
  bloom.strength = 1.05 + e_ * .45 + (ctl.surge ? .35 : 0);
  composer.render();
}

// ---- HUD and controls
const ZONES = [[.55, 'ZONE 1: EASY'], [.75, 'ZONE 2: STEADY'], [.9, 'ZONE 3: TEMPO'], [1.05, 'ZONE 4: THRESHOLD'], [9, 'ZONE 5: VO2']];
function hud() {
  const w = Math.round(70 + ctl.eff * 330), rel = w / 250, pr = pressure() / L.pressure.cap;
  $('watts').textContent = w + 'W'; $('zone').textContent = (ZONES.find(z => rel < z[0]) || ZONES[4])[1];
  const left = nests.reduce((s, n) => s + (n.dead ? 0 : n.waves), 0), alive = nests.filter(n => !n.dead).length;
  $('sector').innerHTML = `SECTOR ${sector.n} · TOUGHNESS ×${tough().toFixed(2)} · ${Math.floor(sector.t / 60)}:${String(Math.floor(sector.t % 60)).padStart(2, '0')}`;
  $('pressB').style.width = Math.min(100, pr * 100) + '%';
  $('nests').textContent = `NESTS ${alive}/${nests.length} · WAVES LEFT ${left} · ${stats.kills} KILLS`;
  $('powV').textContent = ctl.pow.toFixed(2) + '×';
  $('surgeS').textContent = ctl.surge ? 'ACTIVE' : 'READY'; $('surgeB').style.width = ctl.surge ? '100%' : '60%';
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
window.__look = { sim, ctl, H, stats: () => ({ ...stats, sector: sector.n, sectorT: sector.t, times: [...sector.times], pressure: pressure() / L.pressure.cap, avgPressure: stats.pressSum / Math.max(stats.t, .01), wavesLeft: nests.reduce((s, n) => s + (n.dead ? 0 : n.waves), 0), nestsAlive: nests.filter(n => !n.dead).length }) };
newSector(); sim(+(q.get('warm') || 0));
const paused = q.get('pause') === '1'; let last = performance.now(), acc = 0;
function frame(now) {
  const dt = Math.min(.1, (now - last) / 1000); last = now;
  if (!paused) { acc += dt; while (acc >= DT) { step(DT); acc -= DT; } }
  draw(paused ? 0 : dt); hud(); window.__lookReady = true; requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
