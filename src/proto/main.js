// Next-phase prototype (/proto/, docs/next-phase.md): one run, room by room. The game moves and aims the hero; the rider sets
// power (effort → speed, swing rate, dash rate, Surge) and presses Dash (leap in, or roll out of a red floor slam) or Ward.
// Self-contained on purpose: it shares rendering, models, fx and sound with the main game but none of its game code.
// Every gameplay number is in src/data/proto.js.
import './proto.css';
import * as T from 'three';
import { renderer, scene, cam, CAM, V, resize, ctx, plight, hemi, flashLight } from '../render/scene.js';
import { chars, loadCharacters, makeChar } from '../render/characters.js';
import { buildModel } from '../render/models.js';
import { glowSprite } from '../render/assets.js';
import { burst, ringFx, flashFx, floatT, updFx, telegraph } from '../render/fx.js';
import { G } from '../core/state.js';
import { audio, SFX } from '../core/audio.js';
import { loadDungeon } from '../world/dungeon.js';
import { LV, layout, buildLevel, walkable, inRoom } from './level.js';
import { PROTO as D } from '../data/proto.js';

const $ = id => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
const RCOL = { normal: 0xdddddd, magic: 0x6a7aff, rare: 0xffee55, unique: 0xff8a30 }, RANK = { normal: 0, magic: 1, rare: 2, unique: 3 };

// Brighter than the Crypt on purpose (docs/next-phase.md "Look"); two warm lights follow the current room.
hemi.intensity = 1; scene.fog.near = 34; scene.fog.far = 70;
const roomL = [0, 1].map(() => { const l = new T.PointLight(0xffa860, 0, 26, 1.2); scene.add(l); return l; });

// ---- input: power, Dash, Ward, Surge (keys, touch buttons, the slider) ----
const inp = { power: D.startPower, up: false, down: false, surge: false, dash: false, ward: false };
addEventListener('keydown', e => {
  const k = e.key.toLowerCase(); audio();
  if (k === 'w' || k === 'arrowup') inp.up = true; else if (k === 's' || k === 'arrowdown') inp.down = true;
  else if (k === ' ') { inp.dash = true; e.preventDefault(); } else if (k === 'e') inp.ward = true; else if (k === 'shift') inp.surge = true;
});
addEventListener('keyup', e => {
  const k = e.key.toLowerCase();
  if (k === 'w' || k === 'arrowup') inp.up = false; else if (k === 's' || k === 'arrowdown') inp.down = false; else if (k === 'shift') inp.surge = false;
});
const press = (id, f, up) => { const b = $(id); b.addEventListener('pointerdown', e => { e.preventDefault(); audio(); f(); }); if (up) for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, up); };
press('bDash', () => { inp.dash = true; }); press('bWard', () => { inp.ward = true; });
press('bSurge', () => { inp.surge = true; }, () => { inp.surge = false; });
$('pw').addEventListener('input', e => { inp.power = +e.target.value; });

// ---- effort ----
const eff = () => inp.power / D.ftp;
function curve(c, f) {
  if (c.zero && f < c.zero) return 0;
  if (f < c.stop) return c.crawl;
  if (f < c.full) return c.crawl + (1 - c.crawl) * (f - c.stop) / (c.full - c.stop);
  return 1 + (c.max - 1) * Math.min(1, (f - c.full) / (c.top - c.full));
}

// ---- state ----
const H = { x: 0, z: 0, face: Math.PI, life: D.hero.life, max: D.hero.life, swingT: 0, swingN: 0, dashCd: 0, dash: null, dodgeT: 0, dvx: 0, dvz: 0,
  wardCd: 0, wardT: 0, surge: D.surge.max, surging: false, lock: 0, m: null };
const R = { phase: 'setup', len: 'medium', mods: new Set(), types: [], idx: 0, wave: 0, waveT: 0, loot: {}, lootMul: 1, cnt: 1, dmg: 1, spd: 1, kills: 0, t: 0, ev: null, clearT: 0, endT: 0 };
let E = [], shots = [], teles = [], drops = [], corpses = [];
let loaded = false;

const bubble = new T.Mesh(new T.SphereGeometry(1.5, 20, 14), new T.MeshBasicMaterial({ color: 0x5aa8ff, transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending }));
scene.add(bubble);

const play = (m, name, o) => (m && m.play ? m.play(name, o) : 0);
function heroModel() {
  if (H.m) scene.remove(H.m.g);
  H.m = chars.ready ? makeChar('hero', 1.95) : buildModel({ col: 0x6a7a8a, head: 0xd9b08c, eye: 0x1a1a1a, h: 1.8 }, { sword: 1, shield: 1 });
  scene.add(H.m.g);
}
function foeModel(d) {
  return chars.ready ? makeChar(d.model, d.h, { weapon: d.weapon, tint: d.tint }) : buildModel({ col: d.tint || 0xc8c0b0, head: 0xe0d8c8, eye: 0xff3020, h: d.h });
}

// ---- moving with walls ----
function slide(o, dx, dz) {
  if (walkable(o.x + dx, o.z + dz)) { o.x += dx; o.z += dz; return true; }
  if (walkable(o.x + dx, o.z)) { o.x += dx; return true; }
  if (walkable(o.x, o.z + dz)) { o.z += dz; return true; }
  return false;
}
function stepTo(o, tx, tz, sp, dt) {
  const dx = tx - o.x, dz = tz - o.z, d = Math.hypot(dx, dz); if (d < 1e-3) return 0;
  const s = Math.min(d, sp * dt); slide(o, dx / d * s, dz / d * s); return d;
}

// ---- the run ----
function startRun(len, mods) {
  R.len = len; R.mods = new Set(mods); R.types = [...D.lengths[len].rooms];
  R.cnt = 1; R.dmg = 1; R.spd = 1; R.lootMul = 1;
  for (const id of R.mods) { const m = D.mods[id]; R.cnt *= m.count || 1; R.dmg *= m.dmg || 1; R.spd *= m.speed || 1; R.lootMul += m.loot || 0; }
  for (const e of [...E, ...corpses]) scene.remove(e.m.g);
  for (const s of shots) scene.remove(s.sp); for (const d of drops) scene.remove(d.sp);
  E = []; shots = []; teles = []; drops = []; corpses = [];
  layout(R.types.length); buildLevel(scene);
  if (!H.m) heroModel();
  Object.assign(H, { x: LV.start.x, z: LV.start.z, face: Math.PI, life: H.max, swingT: 0, dashCd: 0, dash: null, dodgeT: 0, wardCd: 0, wardT: 0, surge: D.surge.max, lock: 0 });
  play(H.m, 'Idle');
  Object.assign(R, { phase: 'walk', idx: 0, wave: 0, waveT: 0, kills: 0, t: 0, ev: null, clearT: 0, endT: 0, loot: { normal: 0, magic: 0, rare: 0, unique: 0 } });
  $('setup').classList.remove('show'); $('end').classList.remove('show');
  snapCam();
}
const room = () => LV.rooms[R.idx], rtype = () => D.rooms[R.types[R.idx]];

function enterRoom() {
  R.phase = 'room'; R.wave = 0; R.waveT = 0; R.ev = null;
  const rm = room(), t = rtype();
  roomL[0].position.set(rm.x0 + 4, 6, rm.cz); roomL[1].position.set(rm.x1 - 4, 6, rm.cz); roomL.forEach(l => { l.intensity = 1; });
  if (t.event === 'goblin') { spawn('goblin', rm.x1 - 3, rm.cz + rand(-3, 3)); R.ev = { kind: 'goblin', bar: 0, t: 0, done: false }; }
  if (t.event === 'shrine') {
    const g = new T.Group(), col = new T.Mesh(new T.CylinderGeometry(.5, .7, 2.4, 8), new T.MeshLambertMaterial({ color: 0x4a3a5a, emissive: 0x301040 }));
    col.position.y = 1.2; const gl = glowSprite(0xb040ff, 3); gl.position.y = 2.8; g.add(col, gl); g.position.set(rm.cx, 0, rm.cz - 4); scene.add(g);
    R.ev = { kind: 'shrine', bar: 0, done: false, g, gl };
  }
  spawnWave();
}

function spawn(kind, x, z, rise = 0) {
  const d = D.foes[kind], m = foeModel(d);
  const e = { k: kind, d, x, z, life: d.life, max: d.life, atkT: rand(.4, d.atk || 1), rise, slamT: d.slam ? d.slam.every * .5 : 0, pend: 0, flash: 0, m, wp: null, t: 0 };
  m.g.position.set(x, 0, z); scene.add(m.g);
  if (rise) play(m, 'Skeletons_Awaken_Floor', { once: true });
  E.push(e); return e;
}
function spawnWave() {
  const rm = room(), list = rtype().waves[R.wave];
  for (const [kind, count] of list) {
    const n = Math.max(1, Math.round(count * (D.foes[kind].elite ? 1 : R.cnt)));
    for (let i = 0; i < n; i++) {
      if (!D.foes[kind].elite && Math.random() < D.fromFloor) { // up out of the floor, somewhere round the hero
        for (let k = 0; k < 20; k++) { const x = rand(rm.x0 + 2, rm.x1 - 2), z = rand(rm.z1 + 2, rm.z0 - 2); if (Math.hypot(x - H.x, z - H.z) > 5) { spawn(kind, x, z, 1.3); break; } }
      } else { // through a door: mostly the far one, some from behind
        const far = Math.random() < .7, door = far ? rm.far : rm.near;
        spawn(kind, door.x + rand(-2.5, 2.5), door.z + (far ? -1 : 1) * rand(2, 6));
      }
    }
  }
}

function hurtH(dmg, label) {
  if (R.phase !== 'room' && R.phase !== 'walk') return;
  if (H.dodgeT > 0 || H.dash) { floatT(H.x, 2.4, H.z, 'DODGED', '#ffb060', 13); return; }
  if (H.wardT > 0) { floatT(H.x, 2.4, H.z, 'WARD', '#8ac8ff', 13); SFX.block(); bubble.material.opacity = .6; return; }
  dmg = Math.round(dmg); H.life -= dmg; floatT(H.x, 2.2, H.z, '-' + dmg, '#ff5a4a', label ? 18 : 12); SFX.hurt();
  if (H.life <= 0) { H.life = 0; R.phase = 'dead'; R.endT = 2.2; play(H.m, 'Death_A', { once: true }); }
}
function hitFoe(e, dmg) {
  if (e.life <= 0 || e.rise > 0 || e.k === 'goblin') return;
  dmg = Math.round(dmg * (H.surging ? D.surge.dmg : 1)); e.life -= dmg; e.flash = .12;
  floatT(e.x, e.d.h + .3, e.z, '' + dmg, H.surging ? '#ffd23f' : '#ffffff', 11); SFX.hit();
  burst(e.x, 1, e.z, 0xffe0b0, 4, 3, .3);
  if (e.life <= 0) kill(e);
}
function kill(e) {
  R.kills++; SFX.kill(); play(e.m, e.m.rigged ? 'Death_A' : '', { once: true });
  corpses.push({ m: e.m, t: 1.6 }); E.splice(E.indexOf(e), 1);
  const n = D.loot.perKill * e.d.loot * R.lootMul; for (let i = 0; i < Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); i++) drop(e.x, e.z);
}
function rollRarity(min = 'normal') {
  const list = D.loot.rarity.filter(([r]) => RANK[r] >= RANK[min]); let x = Math.random() * list.reduce((s, [, w]) => s + w, 0);
  for (const [r, w] of list) if ((x -= w) <= 0) return r; return list[0][0];
}
function drop(x, z, min) {
  const r = rollRarity(min), sp = glowSprite(RCOL[r], r === 'normal' ? .7 : 1.4); sp.position.set(x + rand(-.6, .6), .5, z + rand(-.6, .6)); scene.add(sp);
  drops.push({ r, sp, fly: false });
}
function msg(t, s) { R.ev = R.ev || { done: true }; R.ev.msg = t; R.ev.sub = s || ''; R.ev.msgT = 2.6; }

// ---- per-frame game ----
function update(dt) {
  R.t += dt;
  const f = eff(), mvK = curve(D.effort.move, f), atK = curve(D.effort.attack, f), daK = curve(D.effort.dash, f);
  // Surge
  const want = inp.surge || f >= D.surge.auto;
  H.surging = want && H.surge > 0 && (R.phase === 'room' || R.phase === 'walk');
  if (H.surging) H.surge = Math.max(0, H.surge - D.surge.drain * dt); else if (f < D.surge.rest) H.surge = Math.min(D.surge.max, H.surge + D.surge.refill * dt);
  const mv = mvK * (H.surging ? D.surge.move : 1), at = atK * (H.surging ? D.surge.attack : 1);
  H.dashCd -= dt * daK; H.wardCd -= dt; H.wardT -= dt; H.lock -= dt;
  if (H.life > 0) H.life = Math.min(H.max, H.life + (R.phase === 'walk' ? D.hero.walkRegen : D.hero.regen) * dt);

  if (R.phase === 'dead') { R.endT -= dt; if (R.endT <= 0) finish(false); inp.dash = inp.ward = false; return; }
  buttons(dt);
  let moving = false;

  if (H.dodgeT > 0) { H.dodgeT -= dt; slide(H, H.dvx * dt, H.dvz * dt); }
  else if (H.dash) { // dashing to a target: land with an area hit
    const d = stepTo(H, H.dash.x, H.dash.z, D.hero.dash.speed, dt); H.dash.t -= dt;
    burst(H.x, .6, H.z, 0xffc070, 2, 1.5, .25, 0);
    if (d < .35 || H.dash.t <= 0) {
      const dd = D.hero.dash; for (const e of [...E]) if (Math.hypot(e.x - H.x, e.z - H.z) < dd.radius) hitFoe(e, D.hero.swing.dmg * dd.dmg);
      ringFx(H.x, H.z, dd.radius, 0xffb040, .35); SFX.thud(); flashLight(H.x, H.z, 0xffa040, 2, .25);
      play(H.m, 'Melee_1H_Attack_Chop', { once: true, speed: 1.6 }); H.lock = .35; H.dash = null;
    }
  } else if (R.phase === 'walk') {
    const prev = LV.rooms[R.idx - 1], next = room() || null;
    const tgt = prev && H.z > prev.z1 + .5 && Math.abs(H.x) > 1.5 ? prev.far : next ? { x: next.cx, z: next.cz } : LV.exit;
    if (stepTo(H, tgt.x, tgt.z, D.hero.speed * mv, dt) > .3 && mv > 0) { moving = true; H.face = Math.atan2(tgt.x - H.x, tgt.z - H.z); }
    if (next && inRoom(next, H.x, H.z, 3)) enterRoom();
    if (!next && dist(H, LV.exit) < 1) finish(true);
  } else if (R.phase === 'room') {
    const tg = pickTarget();
    if (tg) {
      const d = dist(H, tg), sw = D.hero.swing, dd = D.hero.dash;
      if (d > sw.reach * .8) {
        if (stepTo(H, tg.x, tg.z, D.hero.speed * mv, dt) > .1 && mv > 0) { moving = true; H.face = Math.atan2(tg.x - H.x, tg.z - H.z); }
      }
      if (!H.dash) {
        const want = Math.atan2(tg.x - H.x, tg.z - H.z); H.face += angDiff(want, H.face) * Math.min(1, dt * 14);
        H.swingT = Math.max(0, H.swingT - dt * at);
        if (d < sw.reach + .5 && H.swingT <= 0) swing(at);
      }
    }
    roomFlow(dt, f);
  }
  // hero look
  H.m.g.position.set(H.x, 0, H.z); H.m.g.rotation.y = H.face;
  if (H.lock <= 0 && H.dodgeT <= 0 && !H.dash) play(H.m, moving ? 'Running_A' : 'Idle', { speed: moving ? clamp(mv, .6, 1.6) : 1 });
  const wk = Math.max(0, H.wardT / D.hero.ward.time); bubble.position.set(H.x, 1, H.z); bubble.material.opacity = Math.max(wk * .35, bubble.material.opacity - dt * 2); bubble.visible = bubble.material.opacity > .01;

  foes(dt); projectiles(dt); slams(dt); loot(dt);
}

function buttons() {
  // Dash: roll out of a floor slam if one is on the hero, else leap at the best target in range, else a short roll on the spot.
  if (inp.dash && H.dashCd <= 0 && !H.dash && H.dodgeT <= 0) {
    const dd = D.hero.dash; H.dashCd = dd.cd; SFX.dash();
    for (const t of teles) if (t.t <= dd.window) t.dodged = true;
    const th = teles.find(t => Math.hypot(H.x - t.x, H.z - t.z) < t.r + .5), tg = th ? null : leapTarget();
    if (tg) {
      const d = dist(H, tg), ux = (tg.x - H.x) / d, uz = (tg.z - H.z) / d;
      H.dash = { x: tg.x - ux * 1.1, z: tg.z - uz * 1.1, t: .6 }; H.face = Math.atan2(ux, uz); play(H.m, 'Dodge_Forward', { once: true, speed: 1.8 }); H.lock = .3;
    } else {
      let ax = -Math.sin(H.face), az = -Math.cos(H.face);
      if (th) { const dx = H.x - th.x, dz = H.z - th.z, d = Math.hypot(dx, dz); if (d > .3) { ax = dx / d; az = dz / d; } else { const a = rand(0, 6.28); ax = Math.cos(a); az = Math.sin(a); } }
      H.dodgeT = dd.roll; H.dvx = ax * dd.dist / dd.roll; H.dvz = az * dd.dist / dd.roll;
      H.face = Math.atan2(ax, az); play(H.m, 'Dodge_Forward', { once: true, speed: 1.5 });
    }
  }
  if (inp.ward && H.wardCd <= 0) { H.wardT = D.hero.ward.time; H.wardCd = D.hero.ward.cd; bubble.material.opacity = .5; SFX.flask(); play(H.m, 'Melee_Blocking', { once: true }); H.lock = .4; }
  inp.dash = inp.ward = false;
}

function pickTarget() {
  let best = null, bs = 1e9;
  for (const e of E) { if (e.rise > 0 || e.k === 'goblin') continue; const s = dist(H, e) - (e.k === 'archer' ? 5 : 0) - (e.d.elite ? 1.5 : 0); if (s < bs) { bs = s; best = e; } }
  return best;
}
// The Dash's leap target: archers and elites first, then whatever is furthest in range (closing the gap is the point).
function leapTarget() {
  const dd = D.hero.dash; let best = null, bs = -1e9;
  for (const e of E) { if (e.rise > 0 || e.k === 'goblin') continue; const d = dist(H, e); if (d < dd.min || d > dd.range) continue;
    const s = (e.k === 'archer' ? 20 : 0) + (e.d.elite ? 10 : 0) + d; if (s > bs) { bs = s; best = e; } }
  return best;
}
function swing(at) {
  const sw = D.hero.swing; H.swingT = sw.every; H.swingN++;
  play(H.m, H.swingN % 2 ? 'Melee_1H_Attack_Slice_Horizontal' : 'Melee_1H_Attack_Slice_Diagonal', { once: true, speed: 2 * clamp(at, .7, 1.8) }); H.lock = .3 / clamp(at, .7, 1.8);
  SFX.swing();
  // the arc: a fan of sparks in front
  for (let i = -3; i <= 3; i++) { const a = H.face + i * sw.arc / 6; burst(H.x + Math.sin(a) * sw.reach * .8, 1, H.z + Math.cos(a) * sw.reach * .8, H.surging ? 0xffd23f : 0xfff0d0, 1, 1, .2, 0); }
  for (const e of [...E]) { const d = dist(H, e); if (d < sw.reach + .4 && Math.abs(angDiff(Math.atan2(e.x - H.x, e.z - H.z), H.face)) < sw.arc / 2) hitFoe(e, sw.dmg); }
}

function roomFlow(dt, f) {
  const t = rtype(), live = E.filter(e => e.k !== 'goblin').length;
  if (R.wave < t.waves.length - 1) {
    if (live <= 2) { R.waveT += dt; if (R.waveT >= D.waveGap) { R.wave++; R.waveT = 0; spawnWave(); } }
  }
  const ev = R.ev;
  if (ev && ev.kind === 'goblin' && !ev.done) {
    const gb = E.find(e => e.k === 'goblin'), gd = D.foes.goblin; ev.t += dt;
    if (f >= gd.need) ev.bar += dt / gd.catchT;
    if (gb && ev.bar >= 1) {
      ev.done = true; burst(gb.x, 1, gb.z, 0xffd040, 40, 6, .9); flashFx(gb.x, 1, gb.z, 0xffd040, 5, .5); SFX.loot(3);
      for (let i = 0; i < Math.round(gd.loot * R.lootMul); i++) drop(gb.x, gb.z, 'magic');
      scene.remove(gb.m.g); E.splice(E.indexOf(gb), 1); msg('CAUGHT IT!', 'The treasure imp burst into loot');
    } else if (!gb) { ev.done = true; msg('IT GOT AWAY', 'Hold the effort longer next time'); }
  }
  if (ev && ev.kind === 'shrine' && !ev.done) {
    const sd = t; ev.bar = clamp(ev.bar + (f >= sd.need ? dt / sd.holdT : -dt / sd.holdT * .5), 0, 1);
    ev.gl.scale.setScalar(2 + ev.bar * 3);
    if (ev.bar >= 1) { ev.done = true; ev.won = true; flashFx(room().cx, 2, room().cz - 4, 0xb040ff, 8, .6); SFX.nova(); msg('SHRINE EMPOWERED', 'The room\'s chest is upgraded'); }
  }
  const evOpen = ev && !ev.done && ev.kind === 'goblin';
  if (R.wave >= t.waves.length - 1 && live === 0 && !evOpen) {
    R.clearT += dt;
    if (R.clearT > .6) roomCleared();
  } else R.clearT = 0;
}
function roomCleared() {
  const rm = room(), ev = R.ev, up = ev && ev.kind === 'shrine' && ev.won;
  if (ev && ev.kind === 'shrine') { if (!ev.done) msg('SHRINE FADES', 'Hold the effort to empower it'); scene.remove(ev.g); }
  const n = up ? D.loot.chestUp : D.loot.chest;
  for (let i = 0; i < n; i++) drop(rm.cx + rand(-1, 1), rm.cz + rand(-1, 1), up ? 'magic' : 'normal');
  burst(rm.cx, 1, rm.cz, 0xffd23f, 30, 5, .8); SFX.lvl();
  for (const d of drops) d.fly = true;
  if (!ev || !ev.msgT) msg('ROOM CLEARED', R.idx + 1 < R.types.length ? 'On to the next room' : 'Head for the exit');
  roomL.forEach(l => { l.intensity = .5; });
  R.idx++; R.phase = 'walk'; R.clearT = 0;
}

function foes(dt) {
  for (let i = 0; i < E.length; i++) {
    const e = E[i], d = e.d; e.t += dt;
    e.flash = Math.max(0, e.flash - dt);
    if (e.rise > 0) { e.rise -= dt; continue; }
    const dx = H.x - e.x, dz = H.z - e.z, dh = Math.hypot(dx, dz), sp = d.speed * R.spd;
    let moving = false;
    if (e.k === 'goblin') { // wander the room, then make for the far door
      const rm = room(); if (!rm) continue;
      if (e.t > d.escape) e.wp = rm.far ? { x: rm.far.x, z: rm.z1 - 4 } : e.wp;
      else if (!e.wp || Math.hypot(e.wp.x - e.x, e.wp.z - e.z) < 1) e.wp = { x: rand(rm.x0 + 2, rm.x1 - 2), z: rand(rm.z1 + 2, rm.z0 - 2) };
      stepTo(e, e.wp.x, e.wp.z, sp, dt); moving = true; e.m.g.rotation.y = Math.atan2(e.wp.x - e.x, e.wp.z - e.z);
      if (e.t > d.escape && e.z < rm.z1 - 3) { scene.remove(e.m.g); E.splice(i--, 1); continue; }
      sparkle(e); e.m.g.position.set(e.x, 0, e.z); play(e.m, 'Running_A', { speed: 1.4 }); continue;
    }
    if (d.range) { // archer: walk in to range, then shoot
      if (dh > d.range) { stepTo(e, H.x, H.z, sp, dt); moving = true; }
      e.atkT -= dt;
      if (dh <= d.range + .5 && e.atkT <= 0) {
        e.atkT = d.atk; play(e.m, 'Ranged_2H_Shoot', { once: true }); e.lock = .5;
        const sp2 = glowSprite(0xff8040, .8); sp2.position.set(e.x, 1.2, e.z); scene.add(sp2);
        shots.push({ x: e.x, z: e.z, vx: dx / dh * d.shot, vz: dz / dh * d.shot, dmg: d.dmg * R.dmg, sp: sp2, t: 2.5 });
      }
    } else {
      if (dh > d.reach + .2 && !e.pend) { stepTo(e, H.x, H.z, sp, dt); moving = true; }
      e.atkT -= dt;
      if (dh < d.reach + .4 && e.atkT <= 0 && !e.pend) { e.atkT = d.atk; e.pend = .35; play(e.m, d.elite ? 'Melee_2H_Attack_Chop' : 'Melee_1H_Attack_Chop', { once: true }); e.lock = .6; }
      if (e.pend) { e.pend -= dt; if (e.pend <= 0) { e.pend = 0; if (dh < d.reach + 1) hurtH(d.dmg * R.dmg); } }
      if (d.slam) { // the brute's slam: a floor telegraph on the hero
        e.slamT -= dt;
        if (e.slamT <= 0 && dh < 12) {
          e.slamT = d.slam.every; const s = d.slam;
          teles.push({ x: H.x, z: H.z, r: s.r, t: s.fill, dmg: s.hit * H.max * R.dmg, by: e, dodged: false });
          telegraph(H.x, H.z, s.r, s.fill, 0xff3030); SFX.roar();
        }
      }
    }
    // keep apart
    for (let j = i + 1; j < E.length; j++) { const o = E[j], ox = o.x - e.x, oz = o.z - e.z, od = Math.hypot(ox, oz), min = (e.d.elite || o.d.elite) ? 1.4 : .85;
      if (od < min && od > 1e-3) { const p = (min - od) / 2; slide(e, -ox / od * p, -oz / od * p); slide(o, ox / od * p, oz / od * p); } }
    e.m.g.position.set(e.x, 0, e.z); e.m.g.rotation.y = Math.atan2(dx, dz);
    e.lock = (e.lock || 0) - dt;
    if (e.lock <= 0) play(e.m, moving ? (e.k === 'runner' ? 'Running_A' : 'Walking_A') : 'Skeletons_Idle');
    if (e.m.mats) for (const m of e.m.mats) if (m.emissive) m.emissive.setHex(e.flash > 0 ? 0x664433 : 0);
  }
}
const sparkle = e => { if (Math.random() < .5) burst(e.x, 1, e.z, 0xffd040, 1, 1.5, .5, -1); };

function projectiles(dt) {
  for (let i = shots.length - 1; i >= 0; i--) {
    const s = shots[i]; s.t -= dt; s.x += s.vx * dt; s.z += s.vz * dt; s.sp.position.set(s.x, 1.2, s.z);
    let gone = s.t <= 0 || !walkable(s.x, s.z, .1);
    if (!gone && Math.hypot(s.x - H.x, s.z - H.z) < .7) { hurtH(s.dmg); gone = true; }
    if (gone) { scene.remove(s.sp); shots.splice(i, 1); }
  }
}
function slams(dt) {
  for (let i = teles.length - 1; i >= 0; i--) {
    const t = teles[i]; t.t -= dt;
    if (t.by && t.t < .4 && !t.anim) { t.anim = 1; play(t.by.m, 'Melee_2H_Attack_Chop', { once: true }); t.by.lock = .8; }
    if (t.t <= 0) {
      teles.splice(i, 1); SFX.slam(); burst(t.x, .3, t.z, 0xff5030, 30, 7, .6); ringFx(t.x, t.z, t.r, 0xff4020, .4, .8); flashLight(t.x, t.z, 0xff4020, 3, .3);
      if (Math.hypot(H.x - t.x, H.z - t.z) < t.r + .3) { if (t.dodged) floatT(H.x, 2.4, H.z, 'DODGED', '#ffb060', 14); else hurtH(t.dmg, true); }
    }
  }
}
function loot(dt) {
  for (let i = drops.length - 1; i >= 0; i--) {
    const d = drops[i], p = d.sp.position;
    if (!d.fly && Math.hypot(p.x - H.x, p.z - H.z) < 1.6) d.fly = true;
    if (!d.fly) { p.y = .5 + Math.sin(R.t * 3 + i) * .1; continue; }
    const dx = H.x - p.x, dz = H.z - p.z, dd = Math.hypot(dx, dz), s = Math.min(dd, 20 * dt);
    if (dd > .01) { p.x += dx / dd * s; p.z += dz / dd * s; }
    if (dd < .5) { R.loot[d.r]++; SFX.loot(RANK[d.r]); if (RANK[d.r] >= 2) floatT(H.x, 2.6, H.z, d.r.toUpperCase() + '!', d.r === 'rare' ? '#ffff77' : '#ff9a3c', 16, 1.2); scene.remove(d.sp); drops.splice(i, 1); }
  }
  for (let i = corpses.length - 1; i >= 0; i--) { const c = corpses[i]; c.t -= dt; if (c.t <= 0) { scene.remove(c.m.g); corpses.splice(i, 1); } }
}

function finish(won) {
  if (R.phase === 'done') return;
  R.phase = 'done'; for (const d of drops) { R.loot[d.r]++; scene.remove(d.sp); } drops = [];
  $('endT').textContent = won ? 'Run complete' : 'You fell';
  const mm = Math.floor(R.t / 60), ss = String(Math.floor(R.t % 60)).padStart(2, '0');
  $('endS').textContent = `${won ? R.types.length : R.idx} of ${R.types.length} rooms · ${R.kills} kills · ${mm}:${ss} · loot ×${R.lootMul.toFixed(2)}`;
  $('endL').innerHTML = Object.entries(R.loot).map(([r, n]) => `<div class="r-${r}"><b>${n}</b>${r}</div>`).join('');
  $('end').classList.add('show');
}

// ---- view: camera, HUD, overlay ----
const camT = new T.Vector3();
function snapCam() { const k = V.camMul * 1.15; cam.position.set(H.x + CAM.x * k, CAM.y * k, H.z + CAM.z * k); cam.lookAt(H.x, 0, H.z - 1.5); }
function view(dt) {
  const k = V.camMul * 1.15; camT.set(H.x + CAM.x * k, CAM.y * k, H.z + CAM.z * k); cam.position.lerp(camT, Math.min(1, dt * 5)); cam.lookAt(cam.position.x - CAM.x * k, 0, cam.position.z - CAM.z * k - 1.5);
  plight.position.set(H.x, 4, H.z);
}
const PV = new T.Vector3();
const scr = (x, y, z) => { PV.set(x, y, z).project(cam); return [(PV.x + 1) / 2 * V.W, (1 - PV.y) / 2 * V.H, PV.z < 1]; };
function overlay() {
  ctx.clearRect(0, 0, V.W, V.H);
  for (const e of E) {
    if (e.k === 'goblin' || (e.life >= e.max && !e.d.elite)) continue;
    const [x, y, on] = scr(e.x, e.d.h + .5, e.z); if (!on) continue; const w = e.d.elite ? 60 : 30;
    ctx.fillStyle = '#000a'; ctx.fillRect(x - w / 2 - 1, y - 1, w + 2, 6); ctx.fillStyle = e.d.elite ? '#ff9a3c' : '#e04030'; ctx.fillRect(x - w / 2, y, w * e.life / e.max, 4);
  }
  ctx.textAlign = 'center';
  for (const f of G.floats) { const [x, y, on] = scr(f.x, f.y, f.z); if (!on) continue; ctx.globalAlpha = Math.min(1, f.life / f.max * 2); ctx.font = `700 ${f.size}px 'JetBrains Mono',monospace`; ctx.fillStyle = '#000'; ctx.fillText(f.txt, x + 1, y + 1); ctx.fillStyle = f.col; ctx.fillText(f.txt, x, y); }
  ctx.globalAlpha = 1;
}
function hud() {
  const f = eff();
  $('lifeI').style.width = (H.life / H.max * 100) + '%'; $('lifeT').textContent = Math.ceil(H.life) + ' / ' + H.max;
  $('surgeI').style.width = (H.surge / D.surge.max * 100) + '%'; $('surgeI').parentNode.classList.toggle('on', H.surging);
  $('pwT').textContent = Math.round(inp.power) + ' W'; $('pwP').textContent = Math.round(f * 100) + '% FTP';
  $('pwM').textContent = 'speed ×' + (curve(D.effort.move, f) * (H.surging ? D.surge.move : 1)).toFixed(2); if (+$('pw').value !== Math.round(inp.power)) $('pw').value = Math.round(inp.power);
  const n = R.types.length;
  $('room').textContent = R.phase === 'setup' ? 'Prototype' : R.phase === 'room' ? `Room ${R.idx + 1}/${n} · ${R.types[R.idx]}` : R.idx < n ? `To room ${R.idx + 1}/${n}` : 'To the exit';
  $('loot').innerHTML = Object.entries(R.loot).filter(([, v]) => v).map(([r, v]) => `<b class="r-${r}">${v} ${r}</b>`).join('');
  const cd = (id, v, max) => { const b = $(id); b.querySelector('i').style.height = (clamp(v / max, 0, 1) * 100) + '%'; b.classList.toggle('ready', v <= 0); };
  cd('bDash', H.dashCd, D.hero.dash.cd); cd('bWard', H.wardCd, D.hero.ward.cd);
  const ev = R.ev, box = $('event');
  if (ev && !ev.done && ev.kind) {
    box.style.display = 'block';
    const need = ev.kind === 'goblin' ? D.foes.goblin.need : rtype().need;
    $('evT').textContent = ev.kind === 'goblin' ? `TREASURE IMP! Hold ${Math.round(need * 100)}% FTP to catch it` : `CURSED SHRINE: hold ${Math.round(need * 100)}% FTP`;
    $('evI').style.width = (ev.bar * 100) + '%';
    $('evS').textContent = ev.kind === 'goblin' ? `${Math.max(0, Math.ceil(D.foes.goblin.escape - ev.t))} s before it runs for the door` : 'Empower it before the last wave falls';
    box.classList.toggle('hot', f >= need);
  } else if (ev && ev.msgT > 0) {
    box.style.display = 'block'; box.classList.remove('hot'); $('evT').textContent = ev.msg; $('evS').textContent = ev.sub; $('evI').style.width = '0';
  } else box.style.display = 'none';
  $('cue').style.display = teles.some(t => !t.dodged && Math.hypot(H.x - t.x, H.z - t.z) < t.r + .5) && H.wardT <= 0 ? 'block' : 'none';
}

// ---- setup screen ----
function setupUI() {
  $('lens').innerHTML = Object.entries(D.lengths).map(([k, L]) => `<button data-len="${k}" class="${k === R.len ? 'on' : ''}">${L.label}<small>${L.rooms.length} rooms</small></button>`).join('');
  $('mods').innerHTML = Object.entries(D.mods).map(([k, m]) => `<button data-mod="${k}" class="${R.mods.has(k) ? 'on' : ''}">${m.label}<small>${m.text} · +${Math.round(m.loot * 100)}% loot</small></button>`).join('');
  $('lens').querySelectorAll('button').forEach(b => b.onclick = () => { R.len = b.dataset.len; setupUI(); });
  $('mods').querySelectorAll('button').forEach(b => b.onclick = () => { const k = b.dataset.mod; R.mods.has(k) ? R.mods.delete(k) : R.mods.add(k); setupUI(); });
}
$('go').onclick = () => { audio(); startRun(R.len, [...R.mods]); };
$('again').onclick = () => { $('end').classList.remove('show'); $('setup').classList.add('show'); R.phase = 'setup'; setupUI(); };

// ---- boot ----
setupUI(); resize(); layout(3); buildLevel(scene); heroModel(); H.x = LV.start.x; H.z = LV.start.z; H.m.g.position.set(H.x, 0, H.z); snapCam();
Promise.all([loadCharacters(), loadDungeon()]).then(() => { heroModel(); buildLevel(scene); H.m.g.position.set(H.x, 0, H.z); H.m.g.rotation.y = H.face; loaded = true; $('go').disabled = false; $('go').textContent = 'START RUN'; });

let last = performance.now();
function frame(now) {
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  if (inp.up) inp.power = Math.min(450, inp.power + D.powerStep * dt); if (inp.down) inp.power = Math.max(0, inp.power - D.powerStep * dt);
  if (R.phase === 'room' || R.phase === 'walk' || R.phase === 'dead') update(dt);
  if (R.ev && R.ev.msgT > 0) R.ev.msgT -= dt;
  if (H.m && H.m.mixer) H.m.mixer.update(dt);
  for (const e of E) if (e.m.mixer) e.m.mixer.update(dt);
  for (const c of corpses) if (c.m.mixer) c.m.mixer.update(dt);
  updFx(dt); view(dt); renderer.render(scene, cam); overlay(); hud();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Testing hooks (tests/sim.mjs) and handy in the console.
window.__proto = {
  ready: () => loaded, H, R, inp, E: () => E, teles: () => teles, D,
  start: (len = 'short', mods = []) => startRun(len, mods),
  sim: (n, dt = 1 / 30) => { for (let i = 0; i < n; i++) { if (R.phase === 'room' || R.phase === 'walk' || R.phase === 'dead') update(dt); if (R.ev && R.ev.msgT > 0) R.ev.msgT -= dt; updFx(dt); } },
  slamOnHero: (fill = 1) => { teles.push({ x: H.x, z: H.z, r: 3, t: fill, dmg: 50, by: null, dodged: false }); telegraph(H.x, H.z, 3, fill, 0xff3030); },
};
