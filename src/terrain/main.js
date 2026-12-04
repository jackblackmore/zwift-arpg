// Terrain test (/terrain/): power is thrust and mobs are gradient. The rider sets the effort; the flyer's speed follows it like a bike
// (coasting glides), and the mobs just ahead set the gradient a smart trainer would hold, so a group is a climb you carry speed into and
// punch through, with a short descent on the far side. Drifts are loose and slow (flat road), shoals are tight roaming schools that
// scatter when hit and regroup (punchy kickers). The autopilot only steers. Courses (easy, rolling, punchy) set the ride's character.
// Practice fields (line, ring, scatter, clumps) judge the flyer on its own; TRACK draws the last 20 s top-down with near misses.
// Visuals from the look test. ?eff, ?pow, ?course=easy|rolling|punchy|field_line|field_ring|field_scatter|field_clump, ?track=1, ?ride=steady|easy|intervals|responsive, ?surge=1, ?cam=chase, ?pause=1.
// window.__terrain: sim(s), step(), stats(), H, ctl, mobs, forms.
import '../look/look.css';
import './terrain.css';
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
import { TERRAIN as L, COURSES, TERRAIN_RIDES, FIELDS, TRACK } from '../data/terrain.js';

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

// ---- terrain: fixed ridges plus one that rises under the hero with the gradient (shared by the shader and the code that places things)
const RIDGES = [[-16, -10, 2.2, 6], [14, -12, 1.8, 7], [20, 10, 2.4, 6], [0, 0, 0, 7]]; // the last is the climb's
const ridgeH = (x, z) => { let h = 0; for (const [rx, rz, a, r] of RIDGES) { const dx = x - rx, dz = z - rz; h += a * Math.exp(-(dx * dx + dz * dz) / (r * r)); } return h; };

// ---- the grid: blue spreads from the centre while you keep on top of the spawns, red creeps back as pressure builds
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

// ---- formations: drifts (loose, slow) and shoals (tight schools that roam, scatter when hit and regroup); they come in from the edges
const forms = [], mobs = [];
const sector = { t: 0, clean: MAXR * .5 };
const RIFTS = [[-AX + 3, -AZ + 3], [AX - 3, -AZ + 3], [-AX + 3, AZ - 3], [AX - 3, AZ - 3], [0, -AZ + 2], [0, AZ - 2], [-AX + 2, 0], [AX - 2, 0]];
function addMob(f, kind, ox, oz, hp, w, x, z) {
  const K = KINDS[kind], g = new T.Group(); g.add(new LineSegments2(K.lines, K.mat), new T.Mesh(K.geo, K.fill)); scene.add(g);
  mobs.push({ kind, K, g, form: f, ox, oz, x, z, vx: 0, vz: 0, hp, w, rise: .8, hitCd: 0, scat: 0, ap: null, spin: (Math.random() - .5) * 3, ph: Math.random() * 6.3 });
}
// a practice field: a fixed layout (one formation that never moves); dead mobs come back at their spots
const respawns = [];
function buildField(name) {
  const FD = FIELDS, D = FD[name], f = { kind: 'field', x: 0, z: 0 }, P = []; forms.push(f);
  if (name === 'line') for (let i = 0; i < D.n; i++) { const k = i / (D.n - 1); P.push([D.from[0] + (D.to[0] - D.from[0]) * k, D.from[1] + (D.to[1] - D.from[1]) * k]); }
  if (name === 'ring') for (let i = 0; i < D.n; i++) { const a = i / D.n * 6.283; P.push([Math.cos(a) * D.r, Math.sin(a) * D.r]); }
  if (name === 'scatter') for (let i = 0; i < D.n; i++) P.push([(Math.random() * 2 - 1) * (AX - D.inset), (Math.random() * 2 - 1) * (AZ - D.inset)]);
  if (name === 'clump') for (const [cx, cz] of D.at) for (let i = 0; i < D.per; i++) { const a = Math.random() * 6.283, r = D.r * Math.sqrt(Math.random()); P.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); }
  for (const [x, z] of P) addMob(f, 'tetra', x, z, FD.hp, 1, x, z);
}
function spawn(kind) {
  const F = L[kind], spots = RIFTS.map(p => [p, (p[0] - H.x) ** 2 + (p[1] - H.z) ** 2]).sort((a, b) => b[1] - a[1]), [x, z] = spots[Math.floor(Math.random() * 3)][0];
  const a = Math.atan2(-z, -x) + (Math.random() - .5), f = { kind, x, z, hd: a, gx: (Math.random() - .5) * AX, gz: (Math.random() - .5) * AZ, gt: 6 };
  forms.push(f);
  const n = F.n[0] + Math.floor(Math.random() * (F.n[1] - F.n[0] + 1)), K = KINDS[kind === 'shoal' ? 'octa' : 'tetra'];
  for (let i = 0; i < n; i++) { const sa = Math.random() * 6.283, sr = F.r * Math.sqrt(Math.random()), ox = Math.sin(sa) * sr, oz = Math.cos(sa) * sr; addMob(f, kind === 'shoal' ? 'octa' : 'tetra', ox, oz, F.hp, F.w, x + ox * .3, z + oz * .3); }
  burst(x, 1, z, kind === 'shoal' ? 0xd040ff : 0xff2a9a, 30, 8, .7);
}
const pressure = () => mobs.reduce((s, m) => s + (m.hp > 0 ? m.w : 0), 0);
const massNear = (x, z, r) => { let s = 0; for (const m of mobs) if (m.hp > 0 && m.rise <= 0 && (m.x - x) ** 2 + (m.z - z) ** 2 < r * r) s += m.w; return s; };

// ---- the hero: the rider sets the speed (power is thrust), the autopilot only steers
// the track overlay's record: the path (every 0.1 s), hits and near misses, kept for TRACK.secs
const TR = { path: [], hits: [], miss: [], next: 0 };
const H = { flow: 1, x: 0, z: 0, hd: -Math.PI / 2, sp: 14, vx: 0, vz: -14, grade: 0, climbT: 0, descT: 0, target: null, thru: 0, sinceHit: 0, surgeArc: 0, dashT: 0 };
const ctl = { track: q.get('track') === '1', eff: +(q.get('eff') ?? .55), pow: +(q.get('pow') ?? 1), surge: q.get('surge') === '1', ride: q.get('ride') || '', course: q.get('course') || 'rolling', cam: q.get('cam') || 'fixed' };
const stats = { t: 0, kills: 0, hits: 0, passes: 0, stalls: 0, engaged: 0, wall: 0, speedSum: 0, gradeSum: 0, gradeMax: 0, gradeMin: 0, descents: 0, pressSum: 0, effSum: 0, magnet: 0, nearMiss: 0 };
let spawns = [];
function startCourse() {
  for (const m of mobs) scene.remove(m.g); mobs.length = 0; forms.length = 0; respawns.length = 0;
  spawns = COURSES[ctl.course].spawn.map(([kind, every], i) => ({ kind, every, t: 1 + i * 2 }));
  for (const s of spawns) spawn(s.kind); // something to ride at straight away
  if (COURSES[ctl.course].field) buildField(COURSES[ctl.course].field);
}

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
function fxPurge() { ripple(0, 0, 2.6); flash(.5, 0x80e0ff); spray(H.x, ridgeH(H.x, H.z) + 1, H.z, [0x40d0ff, 0xffffff], 40, 14, .4, 160); }
// ---- simulation
const len = (x, z) => Math.hypot(x, z);
const say = (t, s = 2.5) => { banner.text = t; banner.t = s; }, banner = { text: '', t: 0 };
const hittable = () => mobs.filter(m => m.hp > 0 && m.rise <= 0);
function chooseTarget() {
  // pick a pack (mobs within packR of each other) by how much is in it against how far away it is
  const S_ = L.steer; let best = null, bs = -1e9;
  for (const e of hittable()) {
    let W = 0, cx = 0, cz = 0; const members = [];
    for (const f of mobs) if (f.hp > 0 && f.rise <= 0 && (f.x - e.x) ** 2 + (f.z - e.z) ** 2 < S_.packR ** 2) { members.push(f); W += f.w; cx += f.x * f.w; cz += f.z * f.w; }
    cx /= W; cz /= W; const d = len(cx - H.x, cz - H.z);
    const s = Math.pow(W, S_.weightPow) / (d + S_.distAdd) * (d < S_.passR ? .01 : 1);
    if (s > bs) { bs = s; best = { members, cx, cz, vx: 0, vz: 0, dPrev: 1e9, closing: false }; }
  }
  H.target = best; H.sinceHit = 0; H.thru = 0;
}
function kill(e) {
  if (e.form.kind === 'field') respawns.push({ f: e.form, ox: e.ox, oz: e.oz, t: FIELDS.respawn });
  e.hp = 0; stats.kills++; scene.remove(e.g); const y = ridgeH(e.x, e.z) + .9;
  burst(e.x, y, e.z, e.K.col, 16, 6, .8); fxKill(e, y);
  for (let i = 0; i < 2; i++) emit(e.x, y, e.z, (Math.random() - .5) * 4, 3, (Math.random() - .5) * 4, 0x80f0ff, 2, 0, true);
}
function damage(e, d) { if (e.hp <= 0) return; e.hp -= d; stats.hits++; TR.hits.push({ x: e.x, z: e.z, t: stats.t }); if (e.ap) e.ap.hit = true; H.sinceHit = 0; burst(e.x, ridgeH(e.x, e.z) + .9, e.z, e.K.col, 6, 4, .35); if (e.hp <= 0) kill(e); }
function step(dt) {
  stats.t += dt; sector.t += dt;
  const C = COURSES[ctl.course], B = L.bike, G = L.grade, S_ = L.steer, surge = ctl.surge;
  // the rider: the slider, a scripted ride, or a responsive rider who pushes as a group comes up ahead
  const R_ = TERRAIN_RIDES[ctl.ride];
  if (ctl.ride === 'responsive') { const k = R_.look / Math.max(H.sp, 1); ctl.eff = Math.min(R_.max, R_.base + R_.perWeight * massNear(H.x + H.vx * k * .6, H.z + H.vz * k * .6, 6)); }
  else if (R_) { const tot = R_.reduce((a, b) => a + b[0], 0); let t = stats.t % tot; for (const [d, e] of R_) { if (t < d) { ctl.eff = e; break; } t -= d; } }
  const e_ = ctl.eff, rel = e_ * L.relPerEffort, FL = L.flow;
  H.flow = rel >= FL.lo && rel <= FL.hi ? Math.min(FL.max, H.flow + FL.build * dt) : rel < FL.lo ? Math.max(1, H.flow - FL.decay * dt) : H.flow; // pushing harder holds it
  stats.effSum += e_ * dt;
  // spawning: each course sends its formations in on timers; at full pressure it holds
  const press = pressure(); stats.pressSum += press / L.pressure.cap * dt;
  for (const s of spawns) { s.t -= dt; if (s.t <= 0 && press < L.pressure.cap) { s.t = s.every; spawn(s.kind); } }
  // the gradient a smart trainer would set: the mobs just ahead, capped by the course; a descent after breaking through a group
  const fx = Math.cos(H.hd), fz = Math.sin(H.hd), want0 = Math.min(C.maxGrade, massNear(H.x + fx * G.ahead, H.z + fz * G.ahead, G.r) * G.perWeight);
  if (want0 > G.crest) H.climbT += dt;
  else { if (H.climbT > G.minClimb) { H.descT = Math.min(G.descentTime, 1 + G.descentPerClimb * H.climbT); stats.descents++; } H.climbT = 0; }
  H.descT = Math.max(0, H.descT - dt);
  const want = H.descT > 0 && want0 <= G.crest ? G.descent : want0;
  H.grade += Math.max(-G.rate * dt, Math.min(G.rate * dt, want - H.grade));
  stats.gradeMax = Math.max(stats.gradeMax, H.grade); stats.gradeMin = Math.min(stats.gradeMin, H.grade); stats.gradeSum += Math.max(0, H.grade) * dt;
  RIDGES[3][0] = H.x + fx * G.ahead; RIDGES[3][1] = H.z + fz * G.ahead; RIDGES[3][2] += (H.grade * 30 - RIDGES[3][2]) * Math.min(1, dt * 3); // the ground rises under you in a group
  // steering: a pass at a time (dive at the pack's middle, leading it if it moves; carry on through, then pick again)
  if (H.target) { const T_ = H.target; T_.members = T_.members.filter(m => m.hp > 0); let W = 0, cx = 0, cz = 0, vx = 0, vz = 0; for (const m of T_.members) { W += m.w; cx += m.x * m.w; cz += m.z * m.w; vx += m.vx * m.w; vz += m.vz * m.w; } if (W) { T_.cx = cx / W; T_.cz = cz / W; T_.vx = vx / W; T_.vz = vz / W; } }
  if (H.thru > 0) { H.thru -= H.sp * dt; if (H.thru <= 0) chooseTarget(); }
  else if (!H.target || !H.target.members.length) chooseTarget();
  else { const T_ = H.target, dc = len(T_.cx - H.x, T_.cz - H.z);
    if (H.sinceHit > 4 && dc >= T_.dPrev) { stats.stalls++; chooseTarget(); }
    else { if (dc < S_.passR || (T_.closing && dc < S_.skipR && dc > T_.dPrev)) { H.thru = S_.through; stats.passes++; } if (dc < T_.dPrev) T_.closing = true; T_.dPrev = dc; } }
  let dx = 0, dz = 0;
  if (H.thru > 0) { dx = fx; dz = fz; }
  else if (H.target) { const T_ = H.target, k = len(T_.cx - H.x, T_.cz - H.z) / Math.max(H.sp, 1) * S_.lead; dx = T_.cx + T_.vx * k - H.x; dz = T_.cz + T_.vz * k - H.z; }
  else { dx = Math.cos(stats.t * .3) * 15 - H.x; dz = Math.sin(stats.t * .45) * 9 - H.z; }
  // the magnet: a mob ahead that a small course correction would reach gets steered at, rather than threading the gap to the pack's middle
  { const M = S_.magnet; let best = null, bs = 1e9; for (const e of hittable()) { const ox = e.x - H.x, oz = e.z - H.z, o = len(ox, oz); if (o > M.r || o < .5) continue; const an = Math.abs(Math.atan2(Math.sin(Math.atan2(oz, ox) - H.hd), Math.cos(Math.atan2(oz, ox) - H.hd))); if (an > M.angle) continue; const sc = an + o * M.perDist; if (sc < bs) { bs = sc; best = e; } }
    if (best) { // in a tight group, aim towards the group's middle rather than the mob on its edge (the tighter, the stronger the pull)
      const TG = M.tight; let n = 0, cx = 0, cz = 0; for (const e of hittable()) if ((e.x - best.x) ** 2 + (e.z - best.z) ** 2 < TG.r * TG.r) { n++; cx += e.x; cz += e.z; }
      const k = TG.pull * Math.max(0, Math.min(1, (n - 1) / (TG.full - 1))), ax = best.x + (cx / n - best.x) * k, az = best.z + (cz / n - best.z) * k;
      dx = ax - H.x; dz = az - H.z; stats.magnet += dt; } }
  let d = len(dx, dz) || 1; dx /= d; dz /= d; const wv = H.thru > 0 ? 0 : Math.sin(stats.t * 1.7) * S_.weave; [dx, dz] = [dx - dz * wv, dz + dx * wv];
  const wx = AX - S_.wall, wz = AZ - S_.wall, la = Math.min(1, H.sp / 25) * .6, ax_ = H.x + fx * H.sp * la, az_ = H.z + fz * H.sp * la;
  if (ax_ < -wx) dx += (-wx - ax_) * .3; if (ax_ > wx) dx -= (ax_ - wx) * .3; if (az_ < -wz) dz += (-wz - az_) * .3; if (az_ > wz) dz -= (az_ - wz) * .3;
  const diff = Math.atan2(Math.sin(Math.atan2(dz, dx) - H.hd), Math.cos(Math.atan2(dz, dx) - H.hd));
  const tr = S_.turn * Math.min(S_.slowTurn, Math.max(1, S_.refSpeed / H.sp)) * dt, turned = Math.max(-tr, Math.min(tr, diff)); H.hd += turned;
  // speed: power is thrust; drag, the gradient and turning take it away; easing off glides
  const acc = B.thrust * e_ / Math.max(H.sp, B.minSpeed) - B.drag * H.sp - B.climb * H.grade - S_.turnCost * Math.abs(turned / dt) * H.sp;
  H.sp = Math.max(B.minSpeed, Math.min(B.maxSpeed, H.sp + acc * dt)); stats.speedSum += H.sp * dt;
  H.vx = Math.cos(H.hd) * H.sp; H.vz = Math.sin(H.hd) * H.sp;
  const px = H.x, pz = H.z; H.x += H.vx * dt; H.z += H.vz * dt;
  if (Math.abs(H.x) > AX || Math.abs(H.z) > AZ) { stats.wall++; H.x = Math.max(-AX, Math.min(AX, H.x)); H.z = Math.max(-AZ, Math.min(AZ, H.z)); }
  // contact hits along the path: damage from speed; each hit costs speed and scatters the mobs nearby (a shoal splashes, then regroups)
  const hx = H.x - px, hz = H.z - pz, hl = hx * hx + hz * hz || 1, Hi = L.hit, dmg = H.sp * Hi.perSpeed * ctl.pow * H.flow;
  let near_ = false;
  for (const e of hittable()) {
    if (!near_ && (e.x - H.x) ** 2 + (e.z - H.z) ** 2 < (Hi.r + e.K.r + 1) ** 2) { near_ = true; stats.engaged += dt; }
    { const dd = len(e.x - H.x, e.z - H.z), reach = Hi.r + e.K.r; // near misses: came close, went away unhit
      if (dd < reach + TRACK.nearR) { if (!e.ap) e.ap = { min: dd, hit: false }; else e.ap.min = Math.min(e.ap.min, dd); }
      else if (e.ap) { if (!e.ap.hit && e.ap.min > reach) { stats.nearMiss++; TR.miss.push({ x: e.x, z: e.z, t: stats.t }); } e.ap = null; } }
    e.hitCd -= dt; if (e.hitCd > 0) continue;
    const t = Math.max(0, Math.min(1, ((e.x - px) * hx + (e.z - pz) * hz) / hl)), cx = px + hx * t - e.x, cz = pz + hz * t - e.z;
    if (cx * cx + cz * cz < (Hi.r + e.K.r) ** 2) {
      e.hitCd = Hi.cd; damage(e, dmg); H.sp = Math.max(B.minSpeed, H.sp - B.hitCost);
      for (const f of mobs) { if (f.hp <= 0 || f.rise > 0) continue; const ox = f.x - H.x, oz = f.z - H.z, o = len(ox, oz) || 1; if (o < Hi.scatterR) { const sc = f.form.kind === 'shoal' ? L.shoal.scatter : 4; f.vx += ox / o * sc; f.vz += oz / o * sc; f.scat = L.shoal.regroup; } }
    }
  }
  // lightning, only while Surging
  if (surge) { H.surgeArc -= dt; if (H.surgeArc <= 0) { H.surgeArc = L.surge.arcEvery; let best = null, bd = L.surge.arcR ** 2; for (const f of hittable()) { const dd = (f.x - H.x) ** 2 + (f.z - H.z) ** 2; if (dd < bd) { bd = dd; best = f; } } if (best) { bolt(H.x, ridgeH(H.x, H.z) + .7, H.z, best.x, ridgeH(best.x, best.z) + .9, best.z); damage(best, dmg * L.surge.dmg); } } }
  // formations move: drifts amble between goals, shoals roam on a wandering heading and turn away from the edges
  for (let i = respawns.length - 1; i >= 0; i--) { const r = respawns[i]; r.t -= dt; if (r.t <= 0) { addMob(r.f, 'tetra', r.ox, r.oz, FIELDS.hp, 1, r.ox, r.oz); respawns.splice(i, 1); } }
  if (stats.t >= TR.next) { TR.next = stats.t + .1; TR.path.push({ x: H.x, z: H.z, sp: H.sp, t: stats.t }); const old = stats.t - TRACK.secs; for (const k of ['path', 'hits', 'miss']) { const a = TR[k]; let n = 0; while (n < a.length && a[n].t < old) n++; if (n) a.splice(0, n); } }
  for (const f of forms) {
    if (f.kind === 'field') continue;
    const F = L[f.kind];
    if (f.kind === 'drift') { f.gt -= dt; if (f.gt <= 0) { f.gt = 6 + Math.random() * 4; f.gx = (Math.random() - .5) * AX * 1.4; f.gz = (Math.random() - .5) * AZ * 1.4; } const gx = f.gx - f.x, gz = f.gz - f.z, g = len(gx, gz) || 1; f.x += gx / g * F.speed * dt; f.z += gz / g * F.speed * dt; }
    else { f.hd += (Math.random() - .5) * F.wander * 6 * dt; const m = 8; if (Math.abs(f.x) > AX - m || Math.abs(f.z) > AZ - m) { const to = Math.atan2(-f.z, -f.x), df = Math.atan2(Math.sin(to - f.hd), Math.cos(to - f.hd)); f.hd += Math.sign(df) * Math.min(Math.abs(df), 1.2 * dt); } f.x += Math.cos(f.hd) * F.speed * dt; f.z += Math.sin(f.hd) * F.speed * dt; }
  }
  for (const e of mobs) {
    if (e.hp <= 0) continue; if (e.rise > 0) { e.rise -= dt; continue; }
    let ax = 0, az = 0; const ex = H.x - e.x, ez = H.z - e.z, ed = len(ex, ez) || 1;
    if (e.scat > 0) e.scat -= dt; else { const tx = e.form.x + e.ox - e.x, tz = e.form.z + e.oz - e.z; ax += tx * 1.5; az += tz * 1.5; }
    if (surge && ed < L.surge.pullR) { ax += ex / ed * L.surge.pull * (1 - ed / L.surge.pullR); az += ez / ed * L.surge.pull * (1 - ed / L.surge.pullR); }
    for (const f of mobs) { if (f === e || f.hp <= 0) continue; const ox = e.x - f.x, oz = e.z - f.z, o2 = ox * ox + oz * oz, m = e.K.r + f.K.r + .15; if (o2 < m * m && o2 > 1e-4) { const o = Math.sqrt(o2); ax += ox / o * 5; az += oz / o * 5; } }
    e.vx += (ax - e.vx * 1.2) * Math.min(1, dt * 3); e.vz += (az - e.vz * 1.2) * Math.min(1, dt * 3);
    e.x = Math.max(-AX, Math.min(AX, e.x + e.vx * dt)); e.z = Math.max(-AZ, Math.min(AZ, e.z + e.vz * dt));
  }
  for (let i = mobs.length - 1; i >= 0; i--) if (mobs[i].hp <= 0) mobs.splice(i, 1);
  for (let i = forms.length - 1; i >= 0; i--) if (forms[i].kind !== 'field' && !mobs.some(m => m.form === forms[i])) forms.splice(i, 1);
  for (const p of PS) {
    if (p.l <= 0) continue; p.l -= dt;
    if (p.home) { const hx_ = H.x - p.x, hy = ridgeH(H.x, H.z) + .6 - p.y, hz_ = H.z - p.z, hd = Math.hypot(hx_, hy, hz_) || 1; p.vx += hx_ / hd * 60 * dt; p.vy += hy / hd * 60 * dt; p.vz += hz_ / hd * 60 * dt; p.vx *= .95; p.vy *= .95; p.vz *= .95; if (hd < .6) p.l = 0; }
    else { p.vy -= p.g * dt; p.vx *= .97; p.vz *= .97; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; const fl = ridgeH(p.x, p.z) + .05; if (p.y < fl && !p.home) { p.y = fl; p.vy *= -.3; }
  }
  // the cleansed territory: blue when you're on top of the spawns, red creeping in as pressure builds
  sector.clean += Math.max(-4 * dt, Math.min(4 * dt, MAXR * (1 - Math.min(1, press / L.pressure.cap)) - sector.clean));
  banner.t -= dt;
}

// ---- drawing
const camAt = new T.Vector3(H.x, 0, H.z); let shake = 0, lastKills = 0, camYaw = Math.PI;
const rr = (a, b) => a + Math.random() * (b - a), tv = new T.Vector3();
function draw(dt) { Math.random = visRnd; try { drawInner(dt); } finally { Math.random = gameRnd; } }
function drawInner(dt) {
  const f = dt || 1 / 60, yaw = Math.atan2(H.vx, H.vz), hy = ridgeH(H.x, H.z) + .8, e_ = ctl.eff, gold = H.descT > 0, t = stats.t, surge = ctl.surge;
  const col = surge ? 0x9a70ff : gold ? 0xffc040 : 0x30c8ff, lvl = ctl.pow < .8 ? 1 : ctl.pow < 1.4 ? 2 : 3, pul = 1 + Math.sin(t * 30) * .08;
  // the hero: a white-hot core, a corona of spikes, electric rings (more as hero power grows), a beam trail and swirling streaks
  heroG.position.set(H.x, hy, H.z);
  core.scale.setScalar((.8 + e_ * .5 + (surge ? .5 : 0) + (H.descT > 0 ? .4 : 0)) * pul); halo.scale.setScalar((2.6 + e_ * 2 + (surge ? 2 : 0)) * pul); halo2.scale.setScalar(7 + e_ * 4 + (surge ? 5 : 0));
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
  fxS.update(f, H.x, hy, H.z); fxH.update(f, t); zap.update(f);
  for (let i = 0; i < PN; i++) { const p = PS[i], k = Math.max(0, p.l / p.ml); pPos[i * 3] = p.x; pPos[i * 3 + 1] = p.l > 0 ? p.y : -99; pPos[i * 3 + 2] = p.z; pCol[i * 3] = p.c.r * k; pCol[i * 3 + 1] = p.c.g * k; pCol[i * 3 + 2] = p.c.b * k; }
  pg.attributes.position.needsUpdate = pg.attributes.color.needsUpdate = true;
  // grid: wells, ridges (one rising with the gradient), the cleansed territory, red glows under shoals, shockwave ripples
  const wl = [[H.x, H.z, surge ? 1 : .3 + e_ * .2 + (H.dashT > 0 ? .4 : 0), surge ? 5 : 2.8]];
  for (const e of mobs) if (e.kind === 'cube' && e.rise <= 0 && wl.length < 8) wl.push([e.x, e.z, .3, 1.8]);
  for (let i = 0; i < 8; i++) { const w = wl[i]; if (w) wells[i].set(w[0], w[1], w[2], w[3]); else wells[i].set(0, 0, 0, 1); }
  RIDGES.forEach((r, i) => ridgeU[i].set(r[0], r[1], r[2], r[3]));
  const pr = Math.min(1, pressure() / L.pressure.cap);
  const sh = forms.filter(f => f.kind === 'shoal'); for (let i = 0; i < 4; i++) { const f = sh[i]; if (f) nestU[i].set(f.x, f.z, .6, 3.5 + pr * 3); else nestU[i].set(0, 0, 0, 1); } // a red glow under each shoal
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
// ---- the track overlay: a top-down map of the last TRACK.secs: the path (brighter = later, wider = faster), hits (white), near misses (red x)
const trk = $('track'), tcx = trk.getContext('2d');
function drawTrack() {
  trk.style.display = ctl.track ? 'block' : 'none'; if (!ctl.track) return;
  const W = innerWidth, Hh = innerHeight; if (trk.width !== W || trk.height !== Hh) { trk.width = W; trk.height = Hh; }
  const m = 40, sc = Math.min((W - 2 * m) / (AX * 2), (Hh - 2 * m) / (AZ * 2)), P = (x, z) => [W / 2 + x * sc, Hh / 2 + z * sc], now = stats.t, age = t => 1 - (now - t) / TRACK.secs;
  tcx.clearRect(0, 0, W, Hh); tcx.fillStyle = 'rgba(0,4,14,.72)'; tcx.fillRect(0, 0, W, Hh);
  tcx.strokeStyle = 'rgba(80,160,255,.35)'; tcx.lineWidth = 1; tcx.strokeRect(W / 2 - AX * sc, Hh / 2 - AZ * sc, AX * 2 * sc, AZ * 2 * sc);
  tcx.fillStyle = '#ff3a8a'; for (const e of mobs) { if (e.hp <= 0) continue; const [x, y] = P(e.x, e.z); tcx.globalAlpha = e.rise > 0 ? .35 : 1; tcx.beginPath(); tcx.arc(x, y, 3.5, 0, 6.283); tcx.fill(); }
  tcx.globalAlpha = 1; tcx.lineCap = 'round';
  for (let i = 1; i < TR.path.length; i++) { const a = TR.path[i - 1], b = TR.path[i], [x1, y1] = P(a.x, a.z), [x2, y2] = P(b.x, b.z); tcx.strokeStyle = `rgba(80,230,255,${(.15 + .85 * age(b.t)).toFixed(2)})`; tcx.lineWidth = 1 + b.sp / 8; tcx.beginPath(); tcx.moveTo(x1, y1); tcx.lineTo(x2, y2); tcx.stroke(); }
  tcx.fillStyle = '#fff'; for (const h of TR.hits) { const [x, y] = P(h.x, h.z); tcx.globalAlpha = .3 + .7 * age(h.t); tcx.beginPath(); tcx.arc(x, y, 2.5, 0, 6.283); tcx.fill(); }
  tcx.strokeStyle = '#ff4040'; tcx.lineWidth = 2.5; for (const h of TR.miss) { const [x, y] = P(h.x, h.z); tcx.globalAlpha = .3 + .7 * age(h.t); tcx.beginPath(); tcx.moveTo(x - 6, y - 6); tcx.lineTo(x + 6, y + 6); tcx.moveTo(x + 6, y - 6); tcx.lineTo(x - 6, y + 6); tcx.stroke(); }
  tcx.globalAlpha = 1; const [hx, hy] = P(H.x, H.z); tcx.fillStyle = '#fff'; tcx.beginPath(); tcx.arc(hx, hy, 6, 0, 6.283); tcx.fill();
  tcx.strokeStyle = '#fff'; tcx.lineWidth = 2; tcx.beginPath(); tcx.moveTo(hx, hy); tcx.lineTo(hx + Math.cos(H.hd) * 18, hy + Math.sin(H.hd) * 18); tcx.stroke();
  const sp = TR.path.reduce((a, p) => a + p.sp, 0) / Math.max(1, TR.path.length);
  tcx.font = '14px ui-monospace,monospace'; tcx.fillStyle = '#bdf'; tcx.fillText(`LAST ${TRACK.secs} S · ${TR.hits.length} HITS · ${TR.miss.length} NEAR MISSES · AVG ${(sp * 2).toFixed(0)} KM/H`, W / 2 - AX * sc + 10, Hh / 2 - AZ * sc + 22);
}

// ---- HUD and controls
const ZONES = [[.5, 'ZONE 1: EASY'], [.75, 'ZONE 2: ENDURANCE'], [.9, 'ZONE 3: TEMPO'], [1.05, 'ZONE 4: THRESHOLD'], [9, 'ZONE 5: VO2']];
function hud() {
  const rel = ctl.eff * L.relPerEffort, w = Math.round(rel * L.ftp), pr = pressure() / L.pressure.cap, g = H.grade * 100;
  $('watts').textContent = w + 'W'; $('zone').textContent = (ZONES.find(z => rel < z[0]) || ZONES[4])[1];
  $('grade').textContent = (g >= 0 ? '+' : '') + g.toFixed(1) + '%'; $('grade').className = g > 1.5 ? 'up' : g < -.5 ? 'down' : '';
  $('sector').innerHTML = `${COURSES[ctl.course].name} · <em>${Math.min(100, Math.round(sector.clean / MAXR * 100))}% CLEANSED</em> · ${Math.floor(sector.t / 60)}:${String(Math.floor(sector.t % 60)).padStart(2, '0')}`;
  $('pressB').style.width = Math.min(100, pr * 100) + '%';
  $('nests').textContent = COURSES[ctl.course].field ? `${mobs.filter(m => m.hp > 0).length} MOBS · ${stats.kills} KILLS · ${stats.nearMiss} NEAR MISSES` : `${forms.filter(f => f.kind === 'shoal').length} SHOALS · ${forms.filter(f => f.kind === 'drift').length} DRIFTS · ${stats.kills} KILLS`;
  $('powV').textContent = ctl.pow.toFixed(2) + '×';
  $('spdS').textContent = (H.sp * 2).toFixed(0) + ' KM/H'; $('spdB').style.width = Math.min(100, H.sp / 30 * 100) + '%';
  $('surgeS').textContent = ctl.surge ? 'ACTIVE' : 'READY'; $('surgeB').style.width = ctl.surge ? '100%' : '60%';
  $('flowS').textContent = H.flow > 1.01 ? `×${H.flow.toFixed(2)} DMG` : rel < L.flow.lo ? 'RIDE STEADY' : rel > L.flow.hi ? 'PUSHING' : 'BUILDING'; $('flowB').style.width = (H.flow - 1) / (L.flow.max - 1) * 100 + '%';
  let b = banner.t > 0 ? banner.text : '';
  if (!b && H.descT > 0) b = 'DESCENT'; else if (!b && H.grade > .03) b = 'CLIMB<small>push through</small>';
  $('banner').innerHTML = b; effEl.value = ctl.eff;
}
const effEl = $('eff'); effEl.value = ctl.eff; effEl.oninput = () => { ctl.eff = +effEl.value; ctl.ride = ''; $('ride').value = ''; };
const powEl = $('pow'); powEl.value = ctl.pow; powEl.oninput = () => { ctl.pow = +powEl.value; };
$('ride').value = ctl.ride; $('ride').onchange = e => { ctl.ride = e.target.value; };
const setTrack = v => { ctl.track = v; $('trk').classList.toggle('on', v); }; setTrack(ctl.track); $('trk').onclick = () => setTrack(!ctl.track);
$('course').value = ctl.course; $('course').onchange = e => { ctl.course = e.target.value; sector.t = 0; startCourse(); say(COURSES[ctl.course].name, 2); };
const setCam = c => { ctl.cam = c; $('cam').textContent = 'CAM: ' + c.toUpperCase(); }; setCam(ctl.cam); $('cam').onclick = () => setCam(ctl.cam === 'fixed' ? 'chase' : 'fixed');
const setSurge = v => { ctl.surge = v; $('surge').classList.toggle('on', v); }; setSurge(ctl.surge);
$('surge').onclick = () => setSurge(!ctl.surge);
addEventListener('keydown', e => { if (e.key === 'Shift') setSurge(!ctl.surge); if (e.key === 't') setTrack(!ctl.track); if (e.key === 'c') setCam(ctl.cam === 'fixed' ? 'chase' : 'fixed'); if (e.key === 'w') { ctl.eff = Math.min(1, ctl.eff + .1); ctl.ride = ''; } if (e.key === 's') { ctl.eff = Math.max(0, ctl.eff - .1); ctl.ride = ''; } });
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h); composer.setSize(w, h); cam.aspect = w / h; cam.fov = w < h ? 62 : 42; cam.updateProjectionMatrix(); for (const m of lineMats) m.resolution.set(w, h); }
addEventListener('resize', resize); resize();

const DT = 1 / 60;
function sim(s) { for (let i = 0; i < s / DT; i++) step(DT); }
window.__terrain = { sim, ctl, H, mobs, forms, step: () => step(DT), track: TR, stats: () => ({ ...stats, avgSpeed: stats.speedSum / Math.max(stats.t, .01), avgEff: stats.effSum / Math.max(stats.t, .01), avgPressure: stats.pressSum / Math.max(stats.t, .01), pressure: pressure() / L.pressure.cap }) };
startCourse(); sim(+(q.get('warm') || 0));
const paused = q.get('pause') === '1'; let last = performance.now(), acc = 0;
function frame(now) {
  const dt = Math.min(.1, (now - last) / 1000); last = now;
  if (!paused) { acc += dt; while (acc >= DT) { step(DT); acc -= DT; } }
  draw(paused ? 0 : dt); hud(); drawTrack(); window.__terrainReady = true; requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
