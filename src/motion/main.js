// Movement demos (/motion/): the hero never stops. The autopilot dives through the pack along the line that hits the most,
// overshoots, loops back and dives again. Effort is thrust (speed, and so damage and wider loops). Dash snaps onto the best
// line at double speed; Surge overloads gravity (pulls the pack into the flight line and bends the grid). Two looks on the
// same autopilot: a predator cell and a living ship with drones. Stages 1–3 show the hero growing.
// ?d=cell|ship, ?stage=1..3, ?eff=0..1, ?surge=1, ?warm=<s> simulates that many seconds first, ?pause=1 stops after that.
// window.__motion: sim(seconds) and stats(), for the tests.
import './motion.css';
import * as T from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { Ribbon, add, rng, warpGrid, particles } from './lib.js';
import cell from './cell.js';
import ship from './ship.js';

const DEMOS = [cell, ship];
const q = new URLSearchParams(location.search);
const D = DEMOS.find(d => d.id === q.get('d')) || DEMOS[0];
const $ = id => document.getElementById(id);
let rand = rng(12345); Math.random = () => rand(); // deterministic runs, so tests and screenshots repeat

// ---- tuning (a demo, so the numbers live here)
const ARENA = { x: 18, z: 12 };
const HERO = { speed0: 6.5, speedEff: 10, turn0: 2.5, turnEff: .9, hitR: .7, diveBoost: 1.2, loopSlow: .85, overshoot: 2.4, corridor: 1.4 };
const DASH = { cd: 2.5, time: .45, mul: 2.2, hitR: .5 };
const SURGE = { hitMul: 1.7, pull: 9, pullR: 6 };
const WAVE = { alive: 42, group: [5, 9] };
const KIND = { grunt: { hp: 1, r: .38, sp: 1.6 }, shooter: { hp: 1, r: .42, sp: 1.2 }, tank: { hp: 4, r: .85, sp: .8 } };

// ---- scene
const renderer = new T.WebGLRenderer({ antialias: true }); renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); $('view').appendChild(renderer.domElement);
const scene = new T.Scene(); scene.background = new T.Color(D.colors.bg);
const cam = new T.PerspectiveCamera(42, 1, .1, 200);
const composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, cam));
const bloom = new UnrealBloomPass(new T.Vector2(256, 256), 1.3, .55, .05); composer.addPass(bloom);
const grid = warpGrid(ARENA.x * 2 + 16, ARENA.z * 2 + 16, 1.2, D.colors.grid, D.colors.gridHot); scene.add(grid.mesh);
{ const b = [[-ARENA.x, -ARENA.z], [ARENA.x, -ARENA.z], [ARENA.x, ARENA.z], [-ARENA.x, ARENA.z]]; const r = new Ribbon(4, add(D.colors.wall, .9), true).set(b, .15); r.mesh.position.y = .02; scene.add(r.mesh); }
const fx = particles(scene);

// ---- state
const hero = { x: 0, z: 6, a: Math.PI, speed: 8, vx: 0, vz: 0, phase: 'loop', target: null, exitT: 0, repick: 0, loopT: 0, dashT: 0, dashCd: 0, fed: 0, passHits: 0, stage: +(q.get('stage') || 1) };
const ctl = { eff: +(q.get('eff') ?? .6), surge: q.get('surge') === '1', dash: false };
const enemies = [], shots = [];
const trace = []; // the hero's recent path, for checking the autopilot's lines
const stats = { t: 0, passes: 0, hits: 0, kills: 0, wall: 0, stalls: 0, passHits: [] };
const look = D.build({ T, scene, hero, enemies, fx, ctl, hit: (e, dmg) => damage(e, dmg) });
look.setStage(hero.stage);

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const cruise = () => HERO.speed0 + HERO.speedEff * (ctl.eff + (ctl.surge ? .25 : 0));
const turnRate = () => (HERO.turn0 + HERO.turnEff * ctl.eff) * (hero.dashT > 0 ? 2.5 : 1);
const hitR = () => (HERO.hitR + look.hitBonus()) * (ctl.surge ? SURGE.hitMul : 1) + (hero.dashT > 0 ? DASH.hitR : 0);

function spawnGroup() {
  const r = Math.random(), n = WAVE.group[0] + Math.floor(Math.random() * (WAVE.group[1] - WAVE.group[0]));
  let cx, cz;
  if (r < .4) { cx = (Math.random() - .5) * 8; cz = -ARENA.z + 1; }            // the far door
  else if (r < .7) { const s = Math.random() < .5 ? -1 : 1; cx = s * (ARENA.x - 1); cz = (Math.random() - .5) * ARENA.z; } // the sides
  else { const a = hero.a + (Math.random() - .5) * 1.5, d = 8 + Math.random() * 3; cx = hero.x + Math.sin(a) * d; cz = hero.z + Math.cos(a) * d; } // up out of the floor ahead
  cx = Math.max(-ARENA.x + 1, Math.min(ARENA.x - 1, cx)); cz = Math.max(-ARENA.z + 1, Math.min(ARENA.z - 1, cz));
  const tanks = enemies.filter(e => e.kind === 'tank').length;
  for (let i = 0; i < n; i++) {
    const k = i === 0 && tanks < 4 && Math.random() < .5 ? 'tank' : Math.random() < .18 ? 'shooter' : 'grunt';
    const e = { kind: k, ...KIND[k], x: cx + (Math.random() - .5) * 3, z: cz + (Math.random() - .5) * 3, vx: 0, vz: 0, rise: .7, hitCd: 0, fire: 1 + Math.random() * 3, ph: Math.random() * 6.28 };
    e.obj = look.enemy(e); scene.add(e.obj); enemies.push(e);
  }
}
function damage(e, dmg) {
  if (e.dead) return; e.hp -= dmg; stats.hits++; look.onHit(e);
  if (e.hp <= 0) { e.dead = true; stats.kills++; scene.remove(e.obj); look.onKill(e); hero.fed = 1; }
}

// ---- the autopilot
// Pick the enemy whose dive line (from the hero, through it, a little past) passes through the most of the pack,
// minus a cost for how far the hero must turn to get on it.
function pick(free) {
  let best = null, bs = -1e9; const hvx = Math.sin(hero.a), hvz = Math.cos(hero.a);
  for (const e of enemies) {
    if (e.dead || e.rise > 0) continue;
    const dx = e.x - hero.x, dz = e.z - hero.z, dist = Math.hypot(dx, dz); if (dist < 2) continue;
    const ux = dx / dist, uz = dz / dist, len = dist + HERO.overshoot; let cnt = 0;
    for (const f of enemies) {
      if (f.dead || f.rise > 0) continue; const fx_ = f.x - hero.x, fz = f.z - hero.z, t = fx_ * ux + fz * uz; if (t < 0 || t > len) continue;
      if (Math.abs(fx_ * uz - fz * ux) < HERO.corridor + f.r) cnt += f.kind === 'tank' ? 1.5 : 1;
    }
    const ang = Math.abs(wrap(Math.atan2(dx, dz) - hero.a));
    const s = cnt - (free ? 0 : ang * 1.4) - dist * .06 + (e.kind === 'shooter' ? 1 : 0);
    if (s > bs) { bs = s; best = e; }
  }
  return best;
}
function newPass(free) {
  stats.passHits.push(hero.passHits); if (stats.passHits.length > 30) stats.passHits.shift();
  hero.passHits = 0; stats.passes++; hero.target = pick(free); hero.phase = 'loop'; hero.loopT = 0; hero.stalled = false;
}
function steer(dt) {
  const h = hero, hvx = Math.sin(h.a), hvz = Math.cos(h.a); let desired = h.a;
  const R = h.speed / turnRate();
  const tg = h.target && !h.target.dead ? h.target : null;
  if (h.phase === 'exit') { h.exitT -= dt; if (h.exitT <= 0) newPass(false); }
  else if (!tg) { if (h.phase === 'dive') { h.phase = 'exit'; h.exitT = HERO.overshoot / h.speed; } else newPass(false); }
  else {
    const dx = tg.x - h.x, dz = tg.z - h.z, dist = Math.hypot(dx, dz), diff = wrap(Math.atan2(dx, dz) - h.a);
    // passed it (or it's beside us and close): carry on straight a little, then loop round
    if (dx * hvx + dz * hvz < 0 && dist < 3) { h.phase = 'exit'; h.exitT = HERO.overshoot / h.speed; }
    else {
      // a target inside the turning circle can't be reached by turning; fly straight to open the distance
      const s = Math.sign(diff) || 1, cx = h.x + Math.cos(h.a) * R * s, cz = h.z - Math.sin(h.a) * R * s;
      desired = Math.hypot(tg.x - cx, tg.z - cz) < R * .92 ? h.a : h.a + diff;
      h.phase = Math.abs(diff) < .35 ? 'dive' : 'loop';
      if (h.phase === 'loop') { h.loopT += dt; h.repick -= dt; if (h.repick <= 0) { h.repick = .4; const b = pick(false); if (b) h.target = b; } if (h.loopT > 3.5 && !h.stalled) { h.stalled = true; stats.stalls++; } }
    }
  }
  // keep off the walls: if we'd be past one soon, turn for the middle
  const L = h.speed * .55, fx_ = h.x + hvx * L, fz = h.z + hvz * L;
  if (Math.abs(fx_) > ARENA.x - 1.2 || Math.abs(fz) > ARENA.z - 1.2) desired = Math.atan2(-h.x * .6 - hvx * 2, -h.z * .6 - hvz * 2);
  h.a += Math.max(-turnRate() * dt, Math.min(turnRate() * dt, wrap(desired - h.a)));
}
function step(dt) {
  const h = hero; stats.t += dt;
  if (ctl.dash && h.dashCd <= 0) {
    ctl.dash = false; const b = pick(true); if (b) { h.target = b; h.a = Math.atan2(b.x - h.x, b.z - h.z); }
    h.dashT = DASH.time; h.dashCd = DASH.cd; h.speed = cruise() * DASH.mul; h.phase = 'dive'; look.onDash();
  } else ctl.dash = false;
  h.dashT = Math.max(0, h.dashT - dt); h.dashCd = Math.max(0, h.dashCd - dt); h.fed = Math.max(0, h.fed - dt * 2.5);
  steer(dt);
  const want = h.dashT > 0 ? cruise() * DASH.mul : cruise() * (h.phase === 'dive' ? HERO.diveBoost : h.phase === 'loop' ? HERO.loopSlow : 1);
  h.speed += (want - h.speed) * Math.min(1, dt * 2.5);
  const px = h.x, pz = h.z; h.vx = Math.sin(h.a) * h.speed; h.vz = Math.cos(h.a) * h.speed; h.x += h.vx * dt; h.z += h.vz * dt;
  if (Math.abs(h.x) > ARENA.x) { h.x = Math.sign(h.x) * ARENA.x; h.a = Math.atan2(-Math.sin(h.a), Math.cos(h.a)); stats.wall++; }
  if (Math.abs(h.z) > ARENA.z) { h.z = Math.sign(h.z) * ARENA.z; h.a = Math.atan2(Math.sin(h.a), -Math.cos(h.a)); stats.wall++; }
  // hits along the path this step; damage grows with speed
  const sx = h.x - px, sz = h.z - pz, sl = sx * sx + sz * sz || 1, R = hitR(), dmg = Math.max(1, Math.round(h.speed / 9));
  for (const e of enemies) {
    if (e.dead || e.rise > 0) continue; e.hitCd -= dt; if (e.hitCd > 0) continue;
    const t = Math.max(0, Math.min(1, ((e.x - px) * sx + (e.z - pz) * sz) / sl)), cx = px + sx * t - e.x, cz = pz + sz * t - e.z;
    if (cx * cx + cz * cz < (R + e.r) ** 2) {
      e.hitCd = .35; h.passHits++; const side = Math.sign((e.x - px) * sz - (e.z - pz) * sx) || 1;
      e.vx += -sz / Math.sqrt(sl) * side * 7; e.vz += sx / Math.sqrt(sl) * side * 7; damage(e, dmg);
    }
  }
  // enemies: walk at the hero (shooters hold at range), keep apart, fall into the Surge's pull
  for (const e of enemies) {
    if (e.dead) continue; if (e.rise > 0) { e.rise -= dt; continue; }
    const dx = h.x - e.x, dz = h.z - e.z, d = Math.hypot(dx, dz) || 1; let mv = e.sp;
    if (e.kind === 'shooter') { mv = d > 9 ? e.sp : d < 7 ? -e.sp : 0; e.fire -= dt; if (e.fire <= 0 && d < 12) { e.fire = 3 + Math.random() * 2; shots.push({ x: e.x, z: e.z, vx: dx / d * 6, vz: dz / d * 6, l: 2.2, obj: look.shot() }); } }
    let ax = dx / d * mv, az = dz / d * mv;
    if (ctl.surge && d < SURGE.pullR) { ax += dx / d * SURGE.pull * (1 - d / SURGE.pullR); az += dz / d * SURGE.pull * (1 - d / SURGE.pullR); }
    for (const f of enemies) { if (f === e || f.dead) continue; const ox = e.x - f.x, oz = e.z - f.z, o2 = ox * ox + oz * oz, m = e.r + f.r + .1; if (o2 < m * m && o2 > 1e-4) { const o = Math.sqrt(o2); ax += ox / o * 4; az += oz / o * 4; } }
    e.vx += (ax - e.vx) * Math.min(1, dt * 3); e.vz += (az - e.vz) * Math.min(1, dt * 3);
    e.x = Math.max(-ARENA.x + .5, Math.min(ARENA.x - .5, e.x + e.vx * dt)); e.z = Math.max(-ARENA.z + .5, Math.min(ARENA.z - .5, e.z + e.vz * dt));
  }
  for (let i = enemies.length - 1; i >= 0; i--) if (enemies[i].dead) enemies.splice(i, 1);
  for (let i = shots.length - 1; i >= 0; i--) { const s = shots[i]; s.l -= dt; s.x += s.vx * dt; s.z += s.vz * dt; if (s.l <= 0) { scene.remove(s.obj); shots.splice(i, 1); } }
  trace.push([+h.x.toFixed(2), +h.z.toFixed(2), h.phase[0]]); if (trace.length > 1800) trace.shift();
  if (enemies.length < WAVE.alive - 4) spawnGroup();
}

// ---- drawing
const camAt = new T.Vector3(hero.x, 0, hero.z);
function draw(dt) {
  const h = hero, sn = Math.min(1.5, h.speed / 16), port = innerWidth < innerHeight ? 1.35 : 1;
  camAt.lerp(new T.Vector3(h.x + h.vx * .25, 0, h.z + h.vz * .25), 1 - Math.exp(-dt * 4));
  cam.position.set(camAt.x, (11 + sn * 4) * port, camAt.z + (7.5 + sn * 2.5) * port); cam.lookAt(camAt);
  for (const e of enemies) { e.obj.position.set(e.x, 0, e.z); const k = e.rise > 0 ? 1 - e.rise / .7 : 1; e.obj.scale.setScalar(Math.max(.01, k)); }
  for (const s of shots) s.obj.position.set(s.x, .2, s.z);
  const wells = [[h.x, h.z, ctl.surge ? .9 : .12 + sn * .1 + (h.dashT > 0 ? .4 : 0), ctl.surge ? 4.5 : 2.2]];
  for (const e of enemies) if (e.kind === 'tank' && wells.length < 8) wells.push([e.x, e.z, .3, 1.6]);
  grid.set(wells);
  bloom.strength = 1.1 + ctl.eff * .5 + (ctl.surge ? .4 : 0);
  look.update(dt, stats.t); fx.update(dt);
  composer.render();
}

// ---- UI
for (const d of DEMOS) { const b = document.createElement('button'); b.textContent = d.name; b.className = d === D ? 'on' : ''; b.onclick = () => { q.set('d', d.id); location.search = q; }; $('tabs').appendChild(b); }
for (const s of [1, 2, 3]) { const b = document.createElement('button'); b.textContent = 'STAGE ' + s; b.className = s === hero.stage ? 'on' : ''; b.onclick = () => { hero.stage = s; look.setStage(s); for (const c of $('stages').children) c.className = c === b ? 'on' : ''; }; $('stages').appendChild(b); }
$('name').textContent = D.name; $('blurb').textContent = D.blurb;
$('eff').value = ctl.eff; $('eff').oninput = e => { ctl.eff = +e.target.value; };
const setSurge = v => { ctl.surge = v; $('surge').classList.toggle('on', v); }; setSurge(ctl.surge);
$('surge').onclick = () => setSurge(!ctl.surge); $('dash').onclick = () => { ctl.dash = true; };
addEventListener('keydown', e => { if (e.code === 'Space') ctl.dash = true; if (e.key === 'Shift') setSurge(!ctl.surge); if (e.key === 'w') $('eff').value = ctl.eff = Math.min(1, ctl.eff + .1); if (e.key === 's') $('eff').value = ctl.eff = Math.max(0, ctl.eff - .1); });
function showStats() {
  const ph = stats.passHits, avg = ph.length ? ph.reduce((a, b) => a + b, 0) / ph.length : 0, m = Math.max(1 / 60, stats.t / 60);
  $('stats').textContent = `hits/pass ${avg.toFixed(1)} · passes/min ${(stats.passes / m).toFixed(0)} · kills/min ${(stats.kills / m).toFixed(0)} · wall ${stats.wall} · stalls ${stats.stalls}`;
  $('dash').querySelector('i').style.width = (100 * (1 - hero.dashCd / DASH.cd)) + '%';
}
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h); composer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

const DT = 1 / 60;
function sim(sec) { for (let i = 0; i < sec / DT; i++) step(DT); }
window.__motion = { sim, trace, stats: () => ({ ...stats, avgPassHits: stats.passHits.reduce((a, b) => a + b, 0) / Math.max(1, stats.passHits.length) }), ctl };
sim(+(q.get('warm') || 0));
const paused = q.get('pause') === '1';
let last = performance.now(), acc = 0;
function frame(now) {
  const dt = Math.min(.1, (now - last) / 1000); last = now;
  if (!paused) { acc += dt; while (acc >= DT) { step(DT); acc -= DT; } }
  draw(paused ? DT : dt); showStats(); window.__motionReady = true;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
