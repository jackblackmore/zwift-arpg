// Boss fight test (/boss/): a graphics push towards the owner's "Firewall" mock-up. The hero (a crackling cyan phage with
// a corona of spikes and electric rings) orbits an interval boss inside a wireframe shield, throwing lightning. Hold the
// interval's effort to shatter the shield, then the arcs and dives hurt the boss; each phase brings the shield back harder.
// FX levels 1-3 (?q=, the FX button) scale particles, grid density and resolution, with an FPS readout to see where it breaks.
// ?eff, ?stage=1-3, ?ride=intervals, ?q, ?pause=1. window.__boss: sim(s), stats(), ctl.
import './boss.css';
import * as T from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { mats, lmat, add, rng, sprite, glowTex, ringTex, streaks, shards, embers, lightning, ribbon, grid, crystalMat, shellMat, postShader } from '../neon/fx.js';
import { BOSS as BD, BOSS_RIDES } from '../data/boss.js';

const q = new URLSearchParams(location.search), $ = id => document.getElementById(id);
const rand = rng(+(q.get('seed') || 4242)); Math.random = () => rand();
const Q = Math.max(1, Math.min(3, +(q.get('q') || 2))), QS = [0, .35, 1, 2][Q];
const BP = new T.Vector3(-4, 6, -9), SR = 8, HP = BD.hp; // the boss's position, the shield's radius
const V = () => new T.Vector3(), tmp = V(), tmp2 = V(), tmp3 = V();
const rr = (a, b) => a + Math.random() * (b - a), runit = v => v.set(Math.random() - .5, Math.random() - .5, Math.random() - .5).normalize();

// ---- renderer and post
const renderer = new T.WebGLRenderer({ antialias: Q > 1, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, [0, 1, 1.5, 2][Q])); renderer.info.autoReset = false; $('view').appendChild(renderer.domElement);
const scene = new T.Scene(); scene.background = new T.Color(0x030208);
const cam = new T.PerspectiveCamera(48, 1, .1, 400); cam.position.set(13, 7.5, 15);
const composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, cam));
const bloom = new UnrealBloomPass(new T.Vector2(256, 256), .9, .5, .22); composer.addPass(bloom);
const post = new ShaderPass(postShader); composer.addPass(post);

// ---- world: the floor grid and the haze behind the boss
const GR = grid([0, 1.4, .95, .7][Q]); scene.add(GR.mesh);
const haze = sprite(0x5a1080, 90, glowTex, .16); haze.position.set(-8, 10, -45); scene.add(haze);
const haze2 = sprite(0x0a3060, 60, glowTex, .14); haze2.position.set(16, 0, -2); scene.add(haze2);
const fxS = streaks(scene, Math.round(3200 * QS)), fxH = shards(scene, Math.round(1600 * QS)), fxE = embers(scene, Math.round(3000 * QS)), bolts = lightning(scene, 28);

// ---- the boss: a tunnel of octagons in a heavy frame, crystals on its corners, a dark eye, inside a wireframe shield
const octPts = (r, z) => Array.from({ length: 8 }, (_, i) => { const a = i / 8 * 6.2832 + Math.PI / 8; return [Math.cos(a) * r, Math.sin(a) * r, z]; });
const loopSeg = pts => pts.flatMap((p, i) => [...p, ...pts[(i + 1) % pts.length]]);
const boss = new T.Group(); boss.position.copy(BP); scene.add(boss);
const face = new T.Group(); boss.add(face); face.lookAt(cam.position);
const rings = [];
for (let i = 0; i < 7; i++) {
  const r = 4.3 - i * .52, z = -i * .55, c = new T.Color(0xff2a9a).lerp(new T.Color(0xffa030), i / 6);
  const g = new LineSegmentsGeometry(); g.setPositions([...loopSeg(octPts(r, z)), ...loopSeg(octPts(r * .93, z - .12))]);
  const m = new LineSegments2(g, lmat(c, i < 2 ? 2.2 : 1.5, .8)); face.add(m); rings.push({ m, z, spin: (i % 2 ? -1 : 1) * (.15 + i * .07) });
}
{ // the outer frame: an octagonal prism
  const a = octPts(5.3, .5), b = octPts(5.3, -.9), g = new LineSegmentsGeometry();
  g.setPositions([...loopSeg(a), ...loopSeg(b), ...a.flatMap((p, i) => [...p, ...b[i]]), ...loopSeg(octPts(5.9, -.2))]);
  const m = new LineSegments2(g, lmat(0xff3ab0, 2.6)); face.add(m); rings.push({ m, z: 0, spin: .05, frame: true });
}
const eyeHole = new T.Mesh(new T.CircleGeometry(1.3, 32), new T.MeshBasicMaterial({ color: 0x000000 })); eyeHole.position.z = -4.2; face.add(eyeHole);
const eye = sprite(0xff9a30, 3, ringTex); eye.position.z = -3.4; face.add(eye);
const eyeGlow = sprite(0xff3a8a, 12, glowTex, .2); eyeGlow.position.z = -2; face.add(eyeGlow);
const crystGeo = new T.OctahedronGeometry(1, 0), crystEdges = new LineSegmentsGeometry().fromEdgesGeometry(new T.EdgesGeometry(crystGeo));
function crystal(col) {
  const g = new T.Group(), body = new T.Mesh(crystGeo, crystalMat(col)), e = new LineSegments2(crystEdges, lmat(col, 1.6, .9));
  body.scale.set(.55, 1.4, .55); e.scale.copy(body.scale); g.add(body, e); return g;
}
const decor = [];
for (let i = 0; i < 6; i++) { const a = i / 6 * 6.2832 + .3, g = crystal(i % 2 ? 0xff7a30 : 0xff3a8a); g.position.set(Math.cos(a) * 5.6, Math.sin(a) * 5.6, 0); g.rotation.z = a - Math.PI / 2; g.scale.setScalar(rr(.7, 1.2)); face.add(g); decor.push(g); }
const cage = new T.Group(); cage.position.copy(BP); scene.add(cage);
{
  const P = [], s = (th, ph) => [Math.sin(th) * Math.cos(ph) * SR, Math.cos(th) * SR, Math.sin(th) * Math.sin(ph) * SR];
  for (let m = 0; m < 16; m++) { const ph = m / 16 * 6.2832; for (let k = 0; k < 40; k++) P.push(...s(k / 40 * Math.PI, ph), ...s((k + 1) / 40 * Math.PI, ph)); }
  for (let p = 1; p < 12; p++) { const th = p / 12 * Math.PI; for (let k = 0; k < 64; k++) P.push(...s(th, k / 64 * 6.2832), ...s(th, (k + 1) / 64 * 6.2832)); }
  const g = new LineSegmentsGeometry(); g.setPositions(P); cage.add(new LineSegments2(g, lmat(0xff8a20, 1.5, .85)));
  cage.add(new T.Mesh(new T.SphereGeometry(SR, 48, 32), shellMat(0xff6a20, .35)));
}
// the crystals that orbit outside the shield: targets, and they shoot
const crystals = Array.from({ length: BD.crystals.n }, (_, i) => {
  const g = crystal(i % 2 ? 0xffa040 : 0xff4a9a); g.add(sprite(i % 2 ? 0xff8a30 : 0xff3a8a, 3.5, glowTex, .5)); scene.add(g);
  return { g, i, a: i / BD.crystals.n * 6.2832, alive: true, hp: BD.crystals.hp, regrow: 0, fire: rr(...BD.crystals.fireEvery), pos: V() };
});
const orbs = Array.from({ length: 24 }, () => { const s = sprite(0xffb050, 1.4); s.visible = false; scene.add(s); return { s, p: V(), v: V(), l: 0 }; });

// the laser: a fat beam (white core in pink and orange sheaths) that sweeps across the hero's path after a warning line
const beamGeo = new T.CylinderGeometry(1, 1, 1, 14, 1, true);
const beams = [[.16, 0xfff2d8, .95], [.5, 0xff3a8a, .35], [1.1, 0xff8a30, .12]].map(([r, c, o]) => { const m = new T.Mesh(beamGeo, add(c, o)); m.userData.r = r; m.visible = false; scene.add(m); return m; });
const warnG = new LineGeometry(); warnG.setPositions([0, 0, 0, 1, 1, 1]); const warn = new Line2(warnG, lmat(0xff2050, 1.6)); warn.visible = false; scene.add(warn);
const pathG = new LineGeometry(); pathG.setPositions([0, 0, 0, 1, 1, 1]); const pathL = new Line2(pathG, lmat(0xff2050, 2.5, .5)); pathL.visible = false; scene.add(pathL);
const impact = sprite(0xffa040, 4); impact.visible = false; scene.add(impact);
function orient(m, a, b, r) { tmp.subVectors(b, a); const L = tmp.length(); m.position.addVectors(a, b).multiplyScalar(.5); m.quaternion.setFromUnitVectors(tmp2.set(0, 1, 0), tmp.normalize()); m.scale.set(r, L, r); }

// ---- the hero: a white-hot core, a corona of spikes, electric rings, a long beam of a trail and swirling streaks
const heroG = new T.Group(); scene.add(heroG);
const core = sprite(0xffffff, 1.4), halo = sprite(0x30c8ff, 6, glowTex, .55), halo2 = sprite(0x1060ff, 14, glowTex, .16); heroG.add(halo2, halo, core);
const SPK = 200, spkPos = new Float32Array(SPK * 6), spkCol = new Float32Array(SPK * 6);
const spkG = new T.BufferGeometry(); spkG.setAttribute('position', new T.BufferAttribute(spkPos, 3)); spkG.setAttribute('color', new T.BufferAttribute(spkCol, 3));
const spikes = new T.LineSegments(spkG, new T.LineBasicMaterial({ vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false })); spikes.frustumCulled = false; heroG.add(spikes);
const TILT = [[.35, .2], [1.15, -.4], [-.8, .9]];
const eRings = TILT.map(([x, z], j) => {
  const grp = new T.Group(), g = new LineGeometry(); g.setPositions(new Array(65 * 3).fill(0));
  const c = new Line2(g, lmat(0xc8f8ff, 1.8, .85)), w = new Line2(g, lmat(0x30a8ff, 6, .22)); c.frustumCulled = w.frustumCulled = false; grp.add(w, c); grp.rotation.set(x, 0, z); heroG.add(grp);
  return { grp, g, r: 1.6 + j * .55, spin: 2.2 + j * .9 };
});
const trail = ribbon(scene, 150, 0x30b8ff), hist = Array.from({ length: 150 }, V);
const H = { th: 0, Rb: BD.hero.rUp, W: BD.hero.wobbleUp, pos: V(), prev: V(), vel: V(), dashT: 0, dashCd: 0, stun: 0, inv: 0, surgeT: 0, gauge: .6, combo: 1, comboT: 0, score: 0, arcAcc: 0, diveCd: 0 };
const ctl = { eff: +(q.get('eff') ?? .6), stage: Math.max(1, Math.min(3, +(q.get('stage') || 3))), ride: q.get('ride') || '', dash: false, surge: false };
const F = { hp: HP, phase: 0, shield: true, shieldK: 1, hold: 0, dead: false, deadT: 0, las: { st: 'idle', t: rr(...BD.laser.every), a: V(), b: V(), cur: V() } };
const stats = { t: 0, breaks: 0, kills: 0, crystals: 0, hits: 0, dives: 0 };
const fxv = { shake: 0, flash: 0, flashCol: new T.Color(1, 1, 1), rips: [], banner: '', bannerT: 0 };
const say = (t, s = 2.5) => { fxv.banner = t; fxv.bannerT = s; };
const ripple = (x, z, s) => { fxv.rips.push({ x, z, r: 0, s }); if (fxv.rips.length > 4) fxv.rips.shift(); };
const flash = (a, c = 0xffffff) => { fxv.flash = Math.max(fxv.flash, a); fxv.flashCol.set(c); };

// ---- effects for game events
const n = k => Math.max(1, Math.round(k * QS));
function sparks(p, col, k, sp = 8, len = .05) { for (let i = 0; i < n(k); i++) { runit(tmp); fxS.emit(p.x, p.y, p.z, tmp.x * sp * rr(.3, 1), tmp.y * sp * rr(.3, 1) + 2, tmp.z * sp * rr(.3, 1), col, rr(.3, .8), { len, grav: 6 }); } }
function shardBurst(p, cols, k, sp = 10, sc = .5) { for (let i = 0; i < n(k); i++) { runit(tmp); fxH.emit(p.x, p.y, p.z, tmp.x * sp * rr(.3, 1), tmp.y * sp * rr(.3, 1) + 3, tmp.z * sp * rr(.3, 1), cols[i % cols.length], rr(.8, 2), sc); } }
function shatter() {
  F.shield = false; F.shieldK = 0; stats.breaks++; fxv.shake = 1.3; flash(.55, 0xffc080); ripple(BP.x, BP.z, 2.2); say('SHIELD SHATTERED<small>dive in and burn it down</small>', 3);
  for (let i = 0; i < n(320); i++) { runit(tmp); tmp2.copy(tmp).multiplyScalar(SR).add(BP); const s = rr(5, 16); fxH.emit(tmp2.x, tmp2.y, tmp2.z, tmp.x * s, tmp.y * s + 2, tmp.z * s, [0xff8a20, 0xff3a8a, 0xffd060][i % 3], rr(1.2, 2.8), rr(.4, .9)); }
  for (let i = 0; i < n(360); i++) { runit(tmp); tmp2.copy(tmp).multiplyScalar(SR).add(BP); const s = rr(10, 26); fxS.emit(tmp2.x, tmp2.y, tmp2.z, tmp.x * s, tmp.y * s, tmp.z * s, i % 2 ? 0xffa040 : 0xff60b0, rr(.5, 1.4), { len: .04, drag: .94, grav: 3 }); }
}
function damageBoss(d) {
  if (F.dead || F.shield) return; F.hp -= d;
  const next = BD.phases[F.phase + 1];
  if (F.hp <= 0) die();
  else if (next && F.hp / HP <= next.at) { F.phase++; F.shield = true; F.shieldK = 0; F.hold = 0; say(`SHIELD REFORMING<small>${next.label}: hold ${next.hold} s</small>`, 3); for (let i = 0; i < n(200); i++) { runit(tmp); tmp2.copy(tmp).multiplyScalar(SR * 1.6).add(BP); fxE.emit(tmp2.x, tmp2.y, tmp2.z, -tmp.x * 8, -tmp.y * 8, -tmp.z * 8, 0xff8a30, 1.2); } }
}
function die() {
  F.dead = true; F.deadT = 0; stats.kills++; fxv.shake = 2; flash(1, 0xffffff); ripple(BP.x, BP.z, 3); say(`FIREWALL BREACHED<small>score ${Math.floor(H.score).toLocaleString('en-US')}</small>`, BD.respawn);
  for (const r of rings) { runit(r.v = V()).multiplyScalar(rr(4, 10)); r.vs = rr(-3, 3); }
  shardBurst(BP, [0xff8a20, 0xff3a8a, 0xffd060, 0xffffff], 700, 22, .9);
  for (let i = 0; i < n(900); i++) { runit(tmp); const s = rr(10, 40); fxS.emit(BP.x, BP.y, BP.z, tmp.x * s, tmp.y * s, tmp.z * s, [0xffffff, 0xffa040, 0xff3a8a][i % 3], rr(.6, 1.8), { len: .05, drag: .95, grav: 2 }); }
  for (let i = 0; i < n(600); i++) { runit(tmp); const s = rr(1, 8); fxE.emit(BP.x, BP.y, BP.z, tmp.x * s, tmp.y * s, tmp.z * s, i % 2 ? 0xff8a30 : 0xff4aa0, rr(1.5, 4)); }
  for (const c of crystals) if (c.alive) killCrystal(c);
}
function reset() {
  Object.assign(F, { hp: HP, phase: 0, shield: true, shieldK: 0, hold: 0, dead: false });
  for (const r of rings) { r.m.position.set(0, 0, 0); r.m.rotation.set(0, 0, 0); r.m.material.opacity = 1; r.v = null; }
  say(`THE FIREWALL<small>${BD.phases[0].label}: hold ${BD.phases[0].hold} s to break its shield</small>`, 3);
}
function killCrystal(c) { c.alive = false; c.regrow = BD.crystals.regrow; stats.crystals++; shardBurst(c.pos, [0xffa040, 0xff4a9a, 0xffe080], 60, 12, .6); sparks(c.pos, 0xffc060, 40, 14); fxv.shake = Math.max(fxv.shake, .4); ripple(c.pos.x, c.pos.z, .8); }
function hitHero(by) {
  if (H.dashT > 0 || H.inv > 0 || F.dead) return;
  H.combo = 1; H.stun = BD.hitStun; H.inv = 1.2; stats.hits++; fxv.shake = Math.max(fxv.shake, 1); flash(.3, 0xff2040);
  sparks(H.pos, 0xff3050, 60, 14); say(`HIT BY ${by}<small>combo lost: dash through it</small>`, 1.4);
}
function addScore(d) { H.score += d * 10 * H.combo; H.combo = Math.min(BD.combo.max, H.combo + BD.combo.per); H.comboT = 0; }

// the hero's lightning: arcs to crystals in reach, the shield's surface, or the boss itself once the shield is down
function fireArcs(st, surging, e) {
  const A = BD.arc, dmg = A.dmg * st.power * (A.effortBase + A.effortMul * e) * (surging ? BD.surge.dmg : 1), c = [];
  for (const k of crystals) if (k.alive && k.pos.distanceTo(H.pos) < A.range) c.push(k);
  const dB = H.pos.distanceTo(BP);
  if (!F.dead && F.shield && F.shieldK > .6 && dB - SR < A.range) c.push('shield');
  if (!F.dead && !F.shield && dB < A.range + 6) c.push('boss', 'boss');
  if (!c.length) return;
  for (let k = 0; k < st.arcs; k++) {
    const t = c[Math.floor(Math.random() * c.length)], to = tmp3;
    if (t === 'shield') { runit(tmp).multiplyScalar(2.5); to.subVectors(H.pos, BP).normalize().multiplyScalar(SR).add(BP).add(tmp).sub(BP).normalize().multiplyScalar(SR).add(BP); sparks(to, 0xffa040, 8, 9); fxE.emit(to.x, to.y, to.z, 0, 1, 0, 0xffc070, .5); H.score += dmg * 2 * H.combo; }
    else if (t === 'boss') { runit(to).multiplyScalar(1.6).add(BP); damageBoss(dmg); addScore(dmg); shardBurst(to, [0xff8a20, 0xff3a8a], 3, 8, .35); sparks(to, 0xfff0c0, 8, 10); }
    else { to.copy(t.pos); t.hp -= dmg; addScore(dmg); sparks(to, 0xffc060, 6, 8); if (t.hp <= 0) killCrystal(t); }
    bolts.fire(H.pos, to, surging ? 0xf0e0ff : 0xe8fcff, surging ? 0x9a60ff : 0x30c0ff, rr(.08, .16), surging ? 1.5 : 1, .1);
  }
}

// ---- simulation
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function step(dt) {
  stats.t += dt;
  if (ctl.ride) { const seq = BOSS_RIDES[ctl.ride], tot = seq.reduce((a, b) => a + b[0], 0); let t = stats.t % tot; for (const [d, e] of seq) { if (t < d) { ctl.eff = e; break; } t -= d; } }
  const e = ctl.eff, st = BD.stages[ctl.stage], hb = BD.hero;
  H.dashT = Math.max(0, H.dashT - dt); H.dashCd = Math.max(0, H.dashCd - dt); H.stun = Math.max(0, H.stun - dt); H.inv = Math.max(0, H.inv - dt); H.diveCd = Math.max(0, H.diveCd - dt);
  if (ctl.dash) { ctl.dash = false; if (H.dashCd <= 0) { H.dashT = hb.dash.time; H.dashCd = hb.dash.cd; sparks(H.pos, 0x80e8ff, 70, 14, .07); ripple(H.pos.x, H.pos.z, .8); } }
  if (H.surgeT > 0) H.surgeT -= dt; else H.gauge = Math.min(1, H.gauge + e * dt / BD.surge.fill);
  if (ctl.surge) {
    ctl.surge = false;
    if (H.gauge >= 1 && H.surgeT <= 0) { H.surgeT = BD.surge.time; H.gauge = 0; flash(.35, 0x8060ff); ripple(H.pos.x, H.pos.z, 1.6); fxv.shake = .8; say('OVERDRIVE', 1.5); for (let i = 0; i < 14; i++) { runit(tmp).multiplyScalar(rr(5, 10)).add(H.pos); tmp.y = Math.max(.2, tmp.y); bolts.fire(H.pos, tmp, 0xf0e8ff, 0x8a50ff, .3, 1.6, .2); } }
  }
  const surging = H.surgeT > 0, up = F.shield || F.dead;
  // orbit the boss: wide and outside the shield while it's up, diving through the boss once it's down
  H.Rb += ((up ? hb.rUp : hb.rDown) - H.Rb) * Math.min(1, dt * 1.2); H.W += ((up ? hb.wobbleUp : hb.wobbleDown) - H.W) * Math.min(1, dt * 1.2);
  const v = (hb.speed + hb.speedPerEffort * e) * (surging ? 1.25 : 1) * (H.dashT > 0 ? hb.dash.mul : 1) * (H.stun > 0 ? .35 : 1);
  H.th += v / Math.max(4, H.Rb + H.W * Math.sin(3 * H.th + .7)) * dt;
  const R = H.Rb + H.W * Math.sin(3 * H.th + .7);
  let y = 2.4 + 1.3 * Math.sin(2 * H.th + 1); y += (BP.y - y) * smooth(7, 3, R) * .85;
  H.prev.copy(H.pos); H.pos.set(BP.x + Math.cos(H.th) * R, y, BP.z + Math.sin(H.th) * R * .8); H.vel.subVectors(H.pos, H.prev).divideScalar(dt);
  // lightning, and dives through the boss
  H.arcAcc += BD.arc.rate * (1 + BD.arc.perEffort * e) * (surging ? BD.surge.rate : 1) * (H.stun > 0 ? 0 : 1) * dt;
  while (H.arcAcc >= 1) { H.arcAcc -= 1; fireArcs(st, surging, e); }
  if (!F.shield && !F.dead && H.diveCd <= 0 && H.pos.distanceTo(BP) < BD.arc.diveR) {
    const d = BD.arc.dive * st.power * (surging ? BD.surge.dmg : 1); H.diveCd = BD.arc.diveCd; stats.dives++; addScore(d); damageBoss(d);
    fxv.shake = Math.max(fxv.shake, 1); flash(.2, 0xffd0a0); shardBurst(BP, [0xff8a20, 0xff3a8a, 0xffe080], 90, 16, .6); sparks(BP, 0xffffff, 80, 20);
  }
  H.comboT += dt; if (H.comboT > BD.combo.decay) H.combo = Math.max(1, H.combo - dt * 2);
  // the interval: hold the effort to break the shield
  if (F.shield && !F.dead) {
    F.shieldK = Math.min(1, F.shieldK + dt / BD.shieldRegrow);
    if (F.shieldK >= 1) { const ph = BD.phases[F.phase]; F.hold = e >= ph.target ? F.hold + dt : Math.max(0, F.hold - BD.holdDecay * dt); if (F.hold >= ph.hold) shatter(); }
  }
  if (F.dead) { F.deadT += dt; if (F.deadT > BD.respawn) reset(); }
  // crystals orbit, regrow and shoot
  const C = BD.crystals;
  for (const c of crystals) {
    c.a += dt * .3; c.pos.set(BP.x + Math.cos(c.a) * C.r, BP.y - 1 + Math.sin(c.a * 1.7 + c.i) * 2.6, BP.z + Math.sin(c.a) * C.r * .85);
    if (!c.alive) { c.regrow -= dt; if (c.regrow <= 0 && !F.dead) { c.alive = true; c.hp = C.hp * (1 + F.phase * .5); sparks(c.pos, 0xffa040, 20, 6); } continue; }
    c.fire -= dt;
    if (c.fire <= 0 && !F.dead) { c.fire = rr(...C.fireEvery); const o = orbs.find(o => o.l <= 0); if (o) { o.p.copy(c.pos); o.v.subVectors(H.pos, c.pos).normalize().multiplyScalar(C.orbSpeed); o.l = 3; } }
  }
  for (const o of orbs) {
    if (o.l <= 0) continue; o.l -= dt; tmp.subVectors(H.pos, o.p).normalize().multiplyScalar(10 * dt); o.v.add(tmp).setLength(BD.crystals.orbSpeed); o.p.addScaledVector(o.v, dt);
    if (o.p.distanceTo(H.pos) < BD.crystals.orbR) { o.l = 0; sparks(o.p, 0xffa040, 20, 8); hitHero('A SHARD'); }
  }
  // the laser: warn, then sweep across where the hero is heading
  const L = F.las, LB = BD.laser;
  if (L.st === 'idle') { L.t -= dt; if (L.t <= 0 && !F.dead) { tmp.copy(H.vel).multiplyScalar(LB.warn + LB.sweep / 2).add(H.pos); tmp.y = 0; tmp2.set(-H.vel.z, 0, H.vel.x).normalize().multiplyScalar(LB.span); L.a.addVectors(tmp, tmp2); L.b.subVectors(tmp, tmp2); L.st = 'warn'; L.t = LB.warn; } }
  else if (L.st === 'warn') { L.t -= dt; if (L.t <= 0) { L.st = 'fire'; L.t = LB.sweep; fxv.shake = Math.max(fxv.shake, .5); } }
  else {
    L.t -= dt; L.cur.lerpVectors(L.a, L.b, 1 - Math.max(0, L.t) / LB.sweep);
    tmp.subVectors(L.cur, BP); const k = Math.max(0, Math.min(1, tmp2.subVectors(H.pos, BP).dot(tmp) / tmp.lengthSq())); tmp.multiplyScalar(k).add(BP);
    if (tmp.distanceTo(H.pos) < LB.hitR) hitHero('THE LASER');
    if (L.t <= 0 || F.dead) { L.st = 'idle'; L.t = rr(...LB.every) * (1 - F.phase * .2); }
  }
  fxv.bannerT -= dt;
}

// ---- drawing
const camLook = new T.Vector3().copy(BP); let fps = 60, dtV = 0;
function draw(dt) {
  const t = stats.t, e = ctl.eff, st = BD.stages[ctl.stage], surging = H.surgeT > 0;
  // hero
  heroG.position.copy(H.pos); const pul = 1 + Math.sin(t * 30) * .08;
  core.scale.setScalar((1.1 + e * .6 + (surging ? .8 : 0)) * pul); halo.scale.setScalar((4 + e * 3 + (surging ? 3 : 0)) * pul); halo2.scale.setScalar(12 + e * 6 + (surging ? 8 : 0));
  halo.material.color.set(surging ? 0x9a70ff : H.stun > 0 ? 0xff4060 : 0x30c8ff);
  const ns = Math.min(SPK, Math.round(st.spikes * (surging ? 1.5 : 1)));
  for (let i = 0; i < ns; i++) {
    runit(tmp); const L = (.5 + Math.pow(Math.random(), 3) * 2.4) * (.8 + e * .5) * (surging ? 1.6 : 1) * (.6 + .4 * ctl.stage / 3), o = i * 6, w = Math.random() < .15 ? 1 : .55;
    spkPos[o] = tmp.x * .2; spkPos[o + 1] = tmp.y * .2; spkPos[o + 2] = tmp.z * .2; spkPos[o + 3] = tmp.x * L; spkPos[o + 4] = tmp.y * L; spkPos[o + 5] = tmp.z * L;
    spkCol[o] = spkCol[o + 1] = spkCol[o + 2] = w; spkCol[o + 3] = .05; spkCol[o + 4] = .35 * w; spkCol[o + 5] = .7 * w;
  }
  spkG.setDrawRange(0, ns * 2); spkG.attributes.position.needsUpdate = spkG.attributes.color.needsUpdate = true;
  eRings.forEach((r, j) => {
    r.grp.visible = j < st.rings; if (!r.grp.visible) return; r.grp.rotation.y = t * r.spin;
    const P = [], R = r.r * (1 + e * .15) * (surging ? 1.25 : 1); for (let i = 0; i <= 64; i++) { const a = i / 64 * 6.2832, jt = i === 64 ? 0 : 1; P.push(Math.cos(a) * R * (1 + (Math.random() - .5) * .08 * jt), (Math.random() - .5) * .25 * jt, Math.sin(a) * R * (1 + (Math.random() - .5) * .08 * jt)); }
    P[192] = P[0]; P[193] = P[1]; P[194] = P[2]; r.g.setPositions(P);
  });
  if (dt > 0) { const last = hist.pop(); last.copy(H.pos); hist.unshift(last); }
  trail.U.col.value.set(surging ? 0x8a60ff : H.stun > 0 ? 0xff3050 : 0x30b8ff);
  trail.set(hist, cam.position, k => (.5 + e * .45 + (surging ? .4 : 0) + (H.dashT > 0 ? .5 : 0)) * Math.pow(1 - k, .5));
  if (dt > 0) {
    for (let i = 0; i < n(5 + e * 8) * (surging ? 2 : 1); i++) { runit(tmp); fxS.emit(H.pos.x + tmp.x * 1.2, H.pos.y + tmp.y * 1.2, H.pos.z + tmp.z * 1.2, -tmp.z * 9 + tmp.x * 3, tmp.y * 3, tmp.x * 9 + tmp.z * 3, Math.random() < .3 ? 0xffffff : surging ? 0xa080ff : 0x40d0ff, rr(.4, 1), { len: .05, drag: .97, orb: 22 }); }
    for (let i = 0; i < n(3); i++) { const h = hist[Math.floor(rr(4, 40))]; fxS.emit(h.x, h.y, h.z, rr(-2, 2), rr(-1, 2), rr(-2, 2), 0x40c0ff, rr(.4, .9), { len: .12, drag: .95 }); }
    for (let i = 0; i < n(5); i++) { runit(tmp).multiplyScalar(rr(4, 15)); fxE.emit(BP.x + tmp.x, Math.max(.3, BP.y + tmp.y), BP.z + tmp.z, rr(-.4, .4), rr(.2, 1.2), rr(-.4, .4), [0xff8a30, 0xff3a8a, 0xffd070][i % 3], rr(2, 4)); }
    for (let i = 0; i < n(2); i++) { fxE.emit(H.pos.x + rr(-14, 14), rr(.2, 5), H.pos.z + rr(-10, 10), 0, rr(.1, .5), 0, 0x3090ff, rr(2, 4)); }
  }
  // boss
  const dead = F.dead, flashB = 1 + Math.max(0, fxv.shake - .3) * .3;
  for (const r of rings) {
    if (dead && r.v) { r.m.position.addScaledVector(r.v, dt); r.m.rotation.x += r.vs * dt; r.m.rotation.y += r.vs * dt * .7; r.m.material.opacity = Math.max(0, r.m.material.opacity - dt * .35); continue; }
    r.m.rotation.z = t * r.spin; if (!r.frame) r.m.position.z = Math.sin(t * 1.5 + r.z) * .15;
  }
  face.scale.setScalar(flashB * (1 + Math.sin(t * 2) * .02)); face.visible = !(dead && F.deadT > 4);
  eye.scale.setScalar((2.6 + Math.sin(t * 6) * .3) * (F.shield ? 1 : 1.4)); eyeGlow.material.opacity = F.shield ? .18 : .32 + Math.sin(t * 12) * .1;
  decor.forEach((d, i) => { d.children[0].material.uniforms.glow.value = 1 + Math.sin(t * 3 + i) * .3; });
  cage.visible = F.shield && !dead; cage.rotation.y = t * .08; cage.rotation.x = Math.sin(t * .2) * .1;
  { const k = F.shieldK, s = k < 1 ? 1 - Math.pow(1 - k, 3) * Math.cos(k * 9) : 1; cage.scale.setScalar(Math.max(.01, s)); cage.children[0].material.opacity = .5 + .35 * Math.sin(t * 2) * .5 + (F.hold / BD.phases[F.phase].hold) * .3; }
  for (const c of crystals) { c.g.visible = c.alive && !dead; c.g.position.copy(c.pos); c.g.rotation.set(t * .7 + c.i, t * 1.3, Math.sin(t + c.i) * .4); }
  for (const o of orbs) { o.s.visible = o.l > 0; if (o.l > 0) { o.s.position.copy(o.p); o.s.scale.setScalar(1.2 + Math.sin(t * 25) * .2); if (dt > 0 && Math.random() < .5 * QS + .2) fxS.emit(o.p.x, o.p.y, o.p.z, -o.v.x * .1, -o.v.y * .1, -o.v.z * .1, 0xffa040, .3, { len: .1 }); } }
  // laser
  const L = F.las;
  warn.visible = pathL.visible = L.st === 'warn'; for (const b of beams) b.visible = L.st === 'fire'; impact.visible = L.st === 'fire';
  if (L.st === 'warn') { warnG.setPositions([BP.x, BP.y, BP.z, L.a.x, .1, L.a.z]); pathG.setPositions([L.a.x, .15, L.a.z, L.b.x, .15, L.b.z]); warn.material.opacity = pathL.material.opacity = .4 + .6 * (Math.sin(t * 40) > 0 ? 1 : 0); }
  if (L.st === 'fire') {
    for (const b of beams) orient(b, BP, L.cur, b.userData.r * (1 + Math.sin(t * 50) * .12));
    impact.position.set(L.cur.x, .4, L.cur.z); impact.scale.setScalar(rr(3.5, 5.5));
    if (dt > 0) { sparks(tmp.set(L.cur.x, .2, L.cur.z), 0xffb050, 8, 12); if (Math.random() < .6) fxH.emit(L.cur.x, .3, L.cur.z, rr(-5, 5), rr(4, 9), rr(-5, 5), 0xff8a30, 1, .4); }
  }
  // grid: wells under the hero, the boss and the laser; shockwave ripples
  const W = GR.U.wells.value;
  W[0].set(H.pos.x, H.pos.z, .55 + e * .35 + (surging ? .8 : 0) + (H.dashT > 0 ? .5 : 0), 3.8 + (surging ? 2 : 0));
  W[1].set(BP.x, BP.z, dead ? 0 : F.shield ? .45 : .9, 7.5);
  if (L.st === 'fire') W[2].set(L.cur.x, L.cur.z, .9, 2.4); else W[2].set(0, 0, 0, 1);
  crystals.forEach((c, i) => { if (i < 3) { if (c.alive && !dead) W[3 + i].set(c.pos.x, c.pos.z, .18, 2); else W[3 + i].set(0, 0, 0, 1); } });
  for (const r of fxv.rips) { r.r += dt * 18; r.s *= Math.exp(-dt * 1.1); }
  fxv.rips = fxv.rips.filter(r => r.s > .02); for (let i = 0; i < 4; i++) { const r = fxv.rips[i]; if (r) GR.U.rip.value[i].set(r.x, r.z, r.r, r.s); else GR.U.rip.value[i].set(0, 0, 0, 0); }
  GR.U.hero.value.copy(H.pos); GR.U.boss.value.copy(BP); GR.U.t.value = t;
  // particles
  fxS.update(dt, H.pos.x, H.pos.y, H.pos.z); fxH.update(dt, t); fxE.update(dt); bolts.update(dt);
  // camera: a slow cinematic drift, leaning a little towards the hero, with shake
  fxv.shake *= Math.exp(-dt * 3); const sh = fxv.shake * .5;
  camLook.lerp(tmp.set(BP.x * .55 + H.pos.x * .45, 3.6 + H.pos.y * .2, BP.z * .55 + H.pos.z * .45 + 2), 1 - Math.exp(-dt * 1.2));
  cam.position.set(13 + Math.sin(t * .1) * 2.5 + rr(-sh, sh), 7.5 + Math.sin(t * .13) * .8 + rr(-sh, sh), 15 + Math.cos(t * .08) * 1.5 + rr(-sh, sh));
  cam.lookAt(camLook); GR.U.camp.value.copy(cam.position);
  // post
  fxv.flash *= Math.exp(-dt * 5);
  post.uniforms.amt.value = .0035 + (surging ? .006 : 0) + fxv.shake * .006; post.uniforms.time.value = t; post.uniforms.flash.value = fxv.flash; post.uniforms.flashCol.value.copy(fxv.flashCol);
  bloom.strength = .8 + e * .25 + (surging ? .35 : 0) + fxv.flash * .6;
  renderer.info.reset(); composer.render();
}

// ---- HUD and controls
const fmt = x => Math.floor(x).toLocaleString('en-US'), ZN = [[.45, 'GATE: IDLE'], [.65, 'GATE: STEADY'], [.8, 'GATE: HOT'], [9, 'GATE: CRITICAL']];
function hud() {
  const e = ctl.eff, ph = BD.phases[F.phase], surging = H.surgeT > 0;
  $('score').textContent = 'SCORE: ' + fmt(H.score); $('combo').textContent = H.combo > 1.05 ? `×${H.combo.toFixed(1)} COMBO` : '';
  $('bossL').textContent = F.dead ? 'BOSS: THE FIREWALL - BREACHED' : `BOSS: THE FIREWALL - ${Math.max(0, Math.ceil(F.hp / HP * 100))}%`;
  $('perf').textContent = `${Math.round(fps)} FPS · ${renderer.info.render.calls} DRAWS · ${fmt(fxS.alive + fxH.alive + fxE.alive)} PARTICLES`;
  $('iSurge').classList.toggle('on', surging); $('iSurge').classList.toggle('ready', H.gauge >= 1 && !surging);
  $('surgeS').textContent = surging ? 'OVERDRIVE' : H.gauge >= 1 ? 'READY' : `CHARGING ${Math.floor(H.gauge * 100)}%`; $('surgeB').style.width = (surging ? H.surgeT / BD.surge.time : H.gauge) * 100 + '%';
  $('dashS').textContent = H.dashCd > 0 ? 'RECHARGING' : 'READY'; $('dashB').style.width = (1 - H.dashCd / BD.hero.dash.cd) * 100 + '%';
  $('w').textContent = Math.round(70 + e * 400) + 'W'; $('cad').textContent = `CADENCE: ${Math.round(78 + e * 32)} RPM`;
  $('gate').textContent = (ZN.find(z => e < z[0]) || ZN[3])[1]; $('gate').classList.toggle('hot', F.shield && !F.dead && e >= ph.target);
  if (F.dead) { $('ivB').style.width = '0%'; $('ivT').textContent = 'FIREWALL BREACHED'; }
  else if (F.shield) { $('ivB').style.width = F.hold / ph.hold * 100 + '%'; $('ivT').textContent = `${ph.label} - HOLD ${Math.ceil(ph.hold - F.hold)}s${e < ph.target ? ` (${Math.round(70 + ph.target * 400)}W+)` : ''}`; }
  else { const next = BD.phases[F.phase + 1], lo = next ? next.at : 0; $('ivB').style.width = Math.max(0, (F.hp / HP - lo) / (ph.at - lo)) * 100 + '%'; $('ivT').textContent = 'SHIELD DOWN - ATTACK!'; }
  $('stageN').textContent = ctl.stage; document.querySelectorAll('#stage button').forEach(b => b.classList.toggle('on', +b.dataset.s === ctl.stage));
  $('banner').innerHTML = fxv.bannerT > 0 ? fxv.banner : ''; $('eff').value = e; $('fx').textContent = 'FX: ' + ['', 'LOW', 'HIGH', 'ULTRA'][Q];
}
$('eff').oninput = ev => { ctl.eff = +ev.target.value; ctl.ride = ''; $('ride').value = ''; };
$('ride').value = ctl.ride; $('ride').onchange = ev => { ctl.ride = ev.target.value; };
$('iDash').onclick = () => { ctl.dash = true; }; $('iSurge').onclick = () => { ctl.surge = true; };
document.querySelectorAll('#stage button').forEach(b => { b.onclick = () => { ctl.stage = +b.dataset.s; }; });
const cycleFx = () => { const u = new URL(location.href); u.searchParams.set('q', Q % 3 + 1); location.href = u.toString(); }; $('fx').onclick = cycleFx;
addEventListener('keydown', ev => {
  if (ev.code === 'Space') ctl.dash = true; else if (ev.key === 'Shift') ctl.surge = true; else if ('123'.includes(ev.key)) ctl.stage = +ev.key; else if (ev.key === 'f') cycleFx();
  else if (ev.key === 'w') { ctl.eff = Math.min(1, ctl.eff + .05); ctl.ride = ''; } else if (ev.key === 's') { ctl.eff = Math.max(0, ctl.eff - .05); ctl.ride = ''; }
});
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h); composer.setSize(w, h); cam.aspect = w / h; cam.fov = w < h ? 72 : 48; cam.updateProjectionMatrix(); for (const m of mats) m.resolution.set(w, h); }
addEventListener('resize', resize); resize();

const DT = 1 / 60;
function sim(s) { for (let i = 0; i < s / DT; i++) step(DT); }
window.__boss = { sim, ctl, H, F, stats: () => ({ ...stats, hp: F.hp / HP, phase: F.phase, shield: F.shield, dead: F.dead, score: Math.floor(H.score), combo: H.combo }) };
reset(); F.shieldK = 1; sim(+(q.get('warm') || 0));
const paused = q.get('pause') === '1'; let last = performance.now(), acc = 0;
function frame(now) {
  const dt = Math.min(.1, (now - last) / 1000); last = now; if (dt > 0) fps += (1 / dt - fps) * .05;
  if (!paused) { acc += dt; while (acc >= DT) { step(DT); acc -= DT; } }
  draw(paused ? 0 : dt); hud(); window.__bossReady = true; requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
