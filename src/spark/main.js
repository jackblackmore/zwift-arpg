// Spark movement sandbox (/spark/): a big map with packs spread out, and a spark that dives through a pack, carries on past,
// loops back in an ellipse and dives again until the pack is gone, then heads for the next. Effort is the only thrust;
// turning and hitting spend speed (numbers in src/data/spark.js, tunable live under TUNE).
// ?ride=steady|intervals, ?eff=0..1, ?warm=<s> simulates first, ?pause=1. window.__spark: sim(s), stats(), trace.
import './spark.css';
import * as T from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { rng, glowSprite, particles } from '../motion/lib.js';
import { SPARK, SPARK_WORLD as W, SPARK_RIDES } from '../data/spark.js';

const q = new URLSearchParams(location.search), $ = id => document.getElementById(id);
const rand = rng(+(q.get('seed') || 424242)); Math.random = () => rand();
const K = { ...SPARK }; // live-tunable copy

// ---- scene
const renderer = new T.WebGLRenderer({ antialias: true }); renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); $('view').appendChild(renderer.domElement);
const scene = new T.Scene(); scene.background = new T.Color(0x01030a);
const cam = new T.PerspectiveCamera(50, 1, .1, 600);
const composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, cam));
const bloom = new UnrealBloomPass(new T.Vector2(256, 256), 1.25, .5, .08); composer.addPass(bloom);

// Ground: a procedural grid (minor every 4, major every 20), a pool of light under the spark, fading with distance.
const groundU = { spark: { value: new T.Vector3() }, camp: { value: new T.Vector3() } };
const ground = new T.Mesh(new T.PlaneGeometry(W.size * 2 + 200, W.size * 2 + 200).rotateX(-Math.PI / 2), new T.ShaderMaterial({
  uniforms: groundU, extensions: { derivatives: true },
  vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
  fragmentShader: `uniform vec3 spark, camp; varying vec3 vW;
    float grid(vec2 p, float s){ vec2 q = p / s, g = abs(fract(q - .5) - .5) / fwidth(q); return 1. - min(min(g.x, g.y), 1.); }
    void main(){ vec2 p = vW.xz; float g1 = grid(p, 4.), g2 = grid(p, 20.);
      float edge = step(${W.size.toFixed(1)}, max(abs(p.x), abs(p.y)));
      float d = length(p - spark.xz), pool = exp(-d * d / 90.);
      float fade = exp(-length(p - camp.xz) / 140.);
      vec3 c = vec3(.03, .12, .25) * g1 + vec3(.06, .25, .5) * g2 + vec3(.5, .8, 1.) * pool * (g1 * .7 + .06);
      c = mix(c, vec3(.25, .05, .2) * (g1 + g2), edge);
      gl_FragColor = vec4(c * fade, 1.); }`,
})); scene.add(ground);
const fx = particles(scene, 900);

// ---- packs and enemies (instanced rings: magenta grunts, orange elites)
const MAXE = W.packs * (W.pack[1] + 1) + 20;
const ringG = new T.RingGeometry(.42, .58, 16).rotateX(-Math.PI / 2), hexG = new T.RingGeometry(1.05, 1.3, 6).rotateX(-Math.PI / 2);
const addM = c => new T.MeshBasicMaterial({ color: c, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });
const gruntI = new T.InstancedMesh(ringG, addM(0xff2a8a), MAXE), eliteI = new T.InstancedMesh(hexG, addM(0xff8a20), W.packs + 10);
gruntI.frustumCulled = eliteI.frustumCulled = false; scene.add(gruntI, eliteI);
const packs = [], enemies = [];
function placePack(p) {
  for (let tries = 0; tries < 30; tries++) {
    p.cx = (Math.random() - .5) * (W.size * 2 - 30); p.cz = (Math.random() - .5) * (W.size * 2 - 30);
    if (Math.hypot(p.cx - S.x, p.cz - S.z) > 60 && packs.every(o => o === p || Math.hypot(o.cx - p.cx, o.cz - p.cz) > 25)) break;
  }
  const n = W.pack[0] + Math.floor(Math.random() * (W.pack[1] - W.pack[0] + 1));
  p.members = [];
  for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * W.packR; p.members.push({ x: p.cx + Math.sin(a) * r, z: p.cz + Math.cos(a) * r, hp: W.gruntHp, elite: false, kx: 0, kz: 0, ph: Math.random() * 6.28, hitCd: 0, pack: p }); }
  if (Math.random() < W.eliteChance) p.members.push({ x: p.cx, z: p.cz, hp: W.eliteHp, elite: true, kx: 0, kz: 0, ph: 0, hitCd: 0, pack: p });
  p.alive = p.members.length;
}

// ---- the spark
const S = { x: 0, z: 0, a: 0, va: 0, v: 14, w: 0, brake: 0, snap: 0, phase: 'line', pack: null, aim: null, outD: 0, lineT: 0, stalled: false };
const ctl = { eff: +(q.get('eff') ?? .6), ride: q.get('ride') || '', jumpT: 0 };
const stats = { t: 0, kills: 0, passes: 0, packs: 0, speedSum: 0, wall: 0, stalls: 0, travel: 0, passHits: 0, hitsPerPass: [] };
const trace = [];
for (let i = 0; i < W.packs; i++) { const p = {}; packs.push(p); placePack(p); }

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const power = () => K.power.base + Math.min(1.2, ctl.eff + (ctl.jumpT > 0 ? SPARK_RIDES.jump.add : 0)) * K.power.perEffort;
const live = p => p.members.filter(m => m.hp > 0);
function centroid(p) { let x = 0, z = 0, n = 0; for (const m of p.members) if (m.hp > 0) { x += m.x; z += m.z; n++; } return n ? [x / n, z / n] : [p.cx, p.cz]; }

function choosePack() {
  let best = null, bs = -1e9;
  for (const p of packs) {
    if (p.alive <= 0) continue; const [cx, cz] = centroid(p), dx = cx - S.x, dz = cz - S.z, d = Math.hypot(dx, dz);
    const ahead = Math.cos(wrap(Math.atan2(dx, dz) - S.a)), s = p.alive / (d + 40) * (1.2 + .6 * ahead);
    if (s > bs) { bs = s; best = p; }
  }
  return best;
}
// The line through the pack that hits the most, minus a cost for how far the spark must turn onto it.
function chooseAim(p) {
  const L = live(p); let best = null, bs = -1e9;
  for (const e of L) {
    const dx = e.x - S.x, dz = e.z - S.z, dist = Math.hypot(dx, dz); if (dist < 2) continue;
    const ux = dx / dist, uz = dz / dist; let cnt = 0;
    for (const f of L) { const fx_ = f.x - S.x, fz = f.z - S.z, t = fx_ * ux + fz * uz; if (t > 0 && t < dist + 8 && Math.abs(fx_ * uz - fz * ux) < K.corridor) cnt += f.elite ? 2 : 1; }
    const s = cnt - Math.abs(wrap(Math.atan2(dx, dz) - S.a)) * 1.2;
    if (s > bs) { bs = s; best = e; }
  }
  return best;
}
function newPass() {
  if (stats.passes) { stats.hitsPerPass.push(S.passHits); if (stats.hitsPerPass.length > 40) stats.hitsPerPass.shift(); }
  stats.passes++; S.passHits = 0;
  if (!S.pack || S.pack.alive <= 0) { S.pack = choosePack(); stats.packs++; }
  S.aim = S.pack && chooseAim(S.pack); S.phase = 'line'; S.lineT = 0; S.stalled = false;
}

function steer(dt) {
  let want = 0; const wmax = K.turnRate * K.tightness * Math.min(K.slowTurn, Math.max(1, 30 / Math.max(S.v, 1))); S.brake = 0;
  if (S.phase === 'out') { S.outD -= S.v * dt; if (S.outD <= 0) newPass(); }
  else if (!S.aim || S.aim.hp <= 0) { if (S.phase === 'dive') { S.phase = 'out'; S.outD = K.overshoot.base + K.overshoot.perSpeed * S.v; } else newPass(); }
  else {
    const dx = S.aim.x - S.x, dz = S.aim.z - S.z, dist = Math.hypot(dx, dz), diff = wrap(Math.atan2(dx, dz) - S.a);
    if (dx * Math.sin(S.a) + dz * Math.cos(S.a) < 0 && dist < 4) { S.phase = 'out'; S.outD = K.overshoot.base + K.overshoot.perSpeed * S.v; }
    else {
      const R = S.v / wmax, s = Math.sign(diff) || 1, cx = S.x + Math.cos(S.a) * R * s, cz = S.z - Math.sin(S.a) * R * s;
      want = Math.hypot(S.aim.x - cx, S.aim.z - cz) < R * .92 ? 0 : diff * 4;
      const was = S.phase; S.phase = Math.abs(diff) < .25 ? 'dive' : 'line';
      if (S.phase === "line" && Math.abs(diff) > .9) S.brake = K.brake * S.v / 30;
      if (was === 'line' && S.phase === 'dive') S.snap = 1; // lined up: whip out of the turn
      if (S.phase === 'line') { S.lineT += dt; if (S.lineT > 5 && !S.stalled) { S.stalled = true; stats.stalls++; } if (S.lineT > 1.5 && (S.lineT % .5) < dt) { const b = chooseAim(S.pack); if (b) S.aim = b; } }
    }
  }
  // keep inside the map
  const L = S.v * .8, fx_ = S.x + Math.sin(S.a) * L, fz = S.z + Math.cos(S.a) * L, lim = W.size - 6;
  if (Math.abs(fx_) > lim || Math.abs(fz) > lim) want = wrap(Math.atan2(-S.x, -S.z) - S.a) * 4;
  S.w = Math.max(-wmax, Math.min(wmax, want));
}

function step(dt) {
  stats.t += dt; ctl.jumpT = Math.max(0, ctl.jumpT - dt);
  if (ctl.ride) { const seq = SPARK_RIDES[ctl.ride], tot = seq.reduce((a, b) => a + b[0], 0); let t = stats.t % tot; for (const [d, e] of seq) { if (t < d) { ctl.eff = e; break; } t -= d; } }
  steer(dt);
  // speed: effort is the only thrust; turning scrubs it
  const P = power(), scrub = K.turnCost * Math.abs(S.w) * S.v * .15;
  S.v = Math.max(K.minSpeed, S.v + (K.thrust * P / Math.max(S.v, 8) - K.drag * S.v - scrub - S.brake) * dt);
  S.a += S.w * dt; S.va += wrap(S.a - S.va) * Math.min(1, dt * K.slip);
  const px = S.x, pz = S.z; S.x += Math.sin(S.va) * S.v * dt; S.z += Math.cos(S.va) * S.v * dt;
  if (Math.abs(S.x) > W.size || Math.abs(S.z) > W.size) { S.x = Math.max(-W.size, Math.min(W.size, S.x)); S.z = Math.max(-W.size, Math.min(W.size, S.z)); stats.wall++; }
  stats.speedSum += S.v * dt;
  if (!S.pack || Math.hypot(centroid(S.pack)[0] - S.x, centroid(S.pack)[1] - S.z) > 30) stats.travel += dt;
  // hits along this step's path (only packs near the spark)
  const sx = S.x - px, sz = S.z - pz, sl = sx * sx + sz * sz || 1, R = K.hitR + K.hitRPerSpeed * S.v;
  for (const p of packs) {
    if (p.alive <= 0 || Math.abs(p.cx - S.x) > 40 || Math.abs(p.cz - S.z) > 40) continue;
    for (const e of p.members) {
      if (e.hp <= 0) continue; e.hitCd -= dt; if (e.hitCd > 0) continue;
      const t = Math.max(0, Math.min(1, ((e.x - px) * sx + (e.z - pz) * sz) / sl)), cx = px + sx * t - e.x, cz = pz + sz * t - e.z, er = e.elite ? 1.2 : .5;
      if (cx * cx + cz * cz < (R + er) ** 2) {
        e.hitCd = .3; S.passHits++; e.hp -= S.v * K.dmgPerSpeed; S.v = Math.max(K.minSpeed, S.v - (e.elite ? K.eliteCost : K.hitCost));
        const side = Math.sign((e.x - px) * sz - (e.z - pz) * sx) || 1, l = Math.sqrt(sl); e.kx += -sz / l * side * 9; e.kz += sx / l * side * 9;
        fx.burst(e.x, e.z, e.elite ? 0xff8a20 : 0xff2a8a, e.elite ? 10 : 6, e.elite ? 5 : 4, .35);
        if (e.hp <= 0) { p.alive--; stats.kills++; fx.burst(e.x, e.z, e.elite ? 0xffb040 : 0xff5aa0, e.elite ? 40 : 14, e.elite ? 10 : 6, .7); if (p.alive <= 0) p.respawn = 8; }
      }
    }
  }
  // enemies: bob about, drift at the spark when it's near, slide from knockback
  for (const p of packs) {
    if (p.alive <= 0) { p.respawn -= dt; if (p.respawn <= 0) placePack(p); continue; }
    const near = Math.abs(p.cx - S.x) < 60 && Math.abs(p.cz - S.z) < 60;
    for (const e of p.members) {
      if (e.hp <= 0) continue;
      if (near) { const dx = S.x - e.x, dz = S.z - e.z, d = Math.hypot(dx, dz) || 1; if (d < W.aggroR) { e.x += dx / d * W.aggroSpeed * dt; e.z += dz / d * W.aggroSpeed * dt; } }
      e.x += e.kx * dt; e.z += e.kz * dt; e.kx *= .9; e.kz *= .9;
    }
  }
  trace.push([+S.x.toFixed(1), +S.z.toFixed(1), S.phase[0]]); if (trace.length > 2400) trace.shift();
}

// ---- spark visuals: core, halo, a body that points where the spark faces (so the slide shows), a stretched streak, a trail
const core = glowSprite(0xffffff, 1.6), halo = glowSprite(0x40c8ff, 3.5); scene.add(core, halo);
const body = new T.Mesh(new T.CircleGeometry(.6, 20).rotateX(-Math.PI / 2), addM(0xa0f0ff)); body.position.y = .55; scene.add(body);
const streak = new T.Mesh(new T.CylinderGeometry(.12, .5, 1, 8, 1, true).rotateX(Math.PI / 2), addM(0x80e0ff)); scene.add(streak);
const camAt = new T.Vector3(), o3 = new T.Object3D(); let camInit = false, frameN = 0, squash = 0;
function draw(dt) {
  frameN++; const sp = S.v, dx = Math.sin(S.va), dz = Math.cos(S.va), turn = Math.abs(S.w);
  const bob = Math.sin(stats.t * 9) * .08;
  core.position.set(S.x, .7 + bob, S.z); halo.position.copy(core.position); halo.scale.setScalar(2.4 + ctl.eff * 1.4 + Math.sin(stats.t * 20) * .3);
  // stretched along the facing when fast, squashed round and swollen at the slow point of a turn
  squash += ((turn > 1 ? Math.min(1, (turn - 1) / 2) * Math.max(0, 1 - sp / 30) : 0) - squash) * Math.min(1, dt * 8);
  const len = 1 + Math.min(1.6, sp / 28) * (1 - squash), wid = 1 / Math.sqrt(len) + squash * .5;
  body.position.x = S.x; body.position.z = S.z; body.rotation.y = S.a; body.scale.set(wid, 1, len);
  streak.position.set(S.x - dx * sp * .045, .6, S.z - dz * sp * .045); streak.rotation.y = S.va; streak.scale.set(1, 1, sp * .09); streak.material.opacity = Math.min(1, sp / 35);
  if (dt > 0) {
    // the trail is flung outward through a turn
    const side = Math.sign(S.w) || 0, fling = Math.min(6, turn * sp * .08);
    for (let i = 0; i < 2; i++) fx.spray(S.x - dx * i * .3, S.z - dz * i * .3, -dz * side * fling, dx * side * fling, 0x40c8ff, .5);
    if (S.snap > 0) { fx.burst(S.x, S.z, 0xc0f4ff, 18, 9, .45); S.snap = 0; } // the whip out of a turn
  }
  // camera: a fixed angle (north stays up) that follows with a little lead and pulls back gently with speed
  const lead = .35, look = new T.Vector3(S.x + dx * sp * lead, 0, S.z + dz * sp * lead);
  if (!camInit) { camAt.copy(look); camInit = true; }
  camAt.lerp(look, 1 - Math.exp(-Math.max(dt, 1 / 60) * 2.2));
  const h = 20 + sp * .25; cam.position.set(camAt.x, h, camAt.z + h * .62); cam.lookAt(camAt);
  groundU.spark.value.set(S.x, 0, S.z); groundU.camp.value.copy(cam.position);
  let gi = 0, ei = 0;
  for (const p of packs) for (const e of p.members) {
    if (e.hp <= 0) continue; o3.position.set(e.x, .25 + Math.sin(stats.t * 3 + e.ph) * .1, e.z); o3.rotation.set(0, e.elite ? stats.t : 0, 0); o3.scale.setScalar(1); o3.updateMatrix();
    if (e.elite) eliteI.setMatrixAt(ei++, o3.matrix); else gruntI.setMatrixAt(gi++, o3.matrix);
  }
  gruntI.count = gi; eliteI.count = ei; gruntI.instanceMatrix.needsUpdate = eliteI.instanceMatrix.needsUpdate = true;
  fx.update(Math.max(dt, 0));
  bloom.strength = 1.1 + Math.min(.6, sp / 80);
  composer.render();
  if (frameN % 3 === 0) drawMap();
}
const mapC = $('map').getContext('2d');
function drawMap() {
  const s = 150 / (W.size * 2), X = x => (x + W.size) * s, Z = z => (z + W.size) * s; mapC.clearRect(0, 0, 150, 150);
  for (const p of packs) { if (p.alive <= 0) continue; const [cx, cz] = centroid(p); mapC.fillStyle = p === S.pack ? '#ff8ac0' : '#a0306a'; mapC.beginPath(); mapC.arc(X(cx), Z(cz), 1.5 + p.alive * .15, 0, 6.3); mapC.fill(); if (p.members.some(m => m.elite && m.hp > 0)) { mapC.strokeStyle = '#ff9a30'; mapC.stroke(); } }
  mapC.strokeStyle = '#40c8ff'; mapC.lineWidth = 1; mapC.beginPath(); const tr = trace.slice(-900); tr.forEach(([x, z], i) => i ? mapC.lineTo(X(x), Z(z)) : mapC.moveTo(X(x), Z(z))); mapC.stroke();
  mapC.fillStyle = '#fff'; mapC.beginPath(); mapC.arc(X(S.x), Z(S.z), 2.5, 0, 6.3); mapC.fill();
}

// ---- UI
const effEl = $('eff'), effV = $('effv');
effEl.value = ctl.eff; effEl.oninput = () => { ctl.eff = +effEl.value; $('ride').value = ctl.ride = ''; };
$('ride').value = ctl.ride; $('ride').onchange = e => { ctl.ride = e.target.value; };
$('jump').onclick = () => { ctl.jumpT = SPARK_RIDES.jump.time; };
$('tuneB').onclick = () => { $('tune').classList.toggle('on'); $('tuneB').classList.toggle('on'); };
const TUNE = [['tightness', 'Loop tightness', .3, 1, .05], ['turnRate', 'Turn rate', 1, 5, .1], ['turnCost', 'Turn cost', 0, 3, .1], ['hitCost', 'Hit cost', 0, 3, .1], ['eliteCost', 'Elite cost', 0, 20, 1], ['thrust', 'Thrust', 150, 450, 10], ['slip', 'Slide (low = more)', 1, 12, .5], ['brake', 'Brake into turns', 0, 50, 2], ['slowTurn', 'Slow-turn tightening', 1, 3, .1]];
for (const [key, label, min, max, st] of TUNE) {
  const l = document.createElement('label'), v = document.createElement('b'), i = document.createElement('input');
  i.type = 'range'; i.min = min; i.max = max; i.step = st; i.value = K[key]; v.textContent = K[key];
  i.oninput = () => { K[key] = +i.value; v.textContent = i.value; };
  l.append(label, i, v); $('tune').appendChild(l);
}
addEventListener('keydown', e => { if (e.code === 'Space') ctl.jumpT = SPARK_RIDES.jump.time; if (e.key === 'w') { effEl.value = ctl.eff = Math.min(1, ctl.eff + .1); ctl.ride = ''; } if (e.key === 's') { effEl.value = ctl.eff = Math.max(0, ctl.eff - .1); ctl.ride = ''; } });
function hud() {
  const m = Math.max(1 / 60, stats.t / 60), hp = stats.hitsPerPass, avg = hp.length ? hp.reduce((a, b) => a + b, 0) / hp.length : 0;
  $('spd').innerHTML = `${(S.v * 3.6).toFixed(0)} <small>km/h · power ${power().toFixed(2)}${ctl.jumpT > 0 ? ' · JUMP' : ''}</small>`;
  effEl.value = ctl.eff; effV.textContent = (ctl.eff * 100).toFixed(0) + '%';
  $('stats').textContent = `kills/min ${(stats.kills / m).toFixed(0)} · avg ${(stats.speedSum / Math.max(stats.t, .01) * 3.6).toFixed(0)} km/h · hits/pass ${avg.toFixed(1)} · travel ${(100 * stats.travel / Math.max(stats.t, .01)).toFixed(0)}% · wall ${stats.wall} · stalls ${stats.stalls}`;
}
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h); composer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

const DT = 1 / 60;
function sim(sec) { for (let i = 0; i < sec / DT; i++) step(DT); }
window.__spark = { sim, trace, K, ctl, stats: () => ({ ...stats, avgSpeed: stats.speedSum / Math.max(stats.t, .01), avgPassHits: stats.hitsPerPass.reduce((a, b) => a + b, 0) / Math.max(1, stats.hitsPerPass.length) }) };
newPass(); sim(+(q.get('warm') || 0));
const paused = q.get('pause') === '1'; let last = performance.now(), acc = 0;
function frame(now) {
  const dt = Math.min(.1, (now - last) / 1000); last = now;
  if (!paused) { acc += dt; while (acc >= DT) { step(DT); acc -= DT; } }
  draw(paused ? 0 : dt); hud(); window.__sparkReady = true; requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
