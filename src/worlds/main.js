// World tests (/worlds/): who the rider is and what the endless world looks like, for the casual direction (docs/casual-direction.md).
// One engine, several worlds: each world gives its ground shape and colours, what it scatters, its rider and its palette.
// The ground is generated in strips ahead of the rider and recycled behind, so the journey never ends.
// Riding: effort is thrust, the slope pushes back, crests can lift you into a glide. Rain lifts sooner the steadier you ride.
// URL: ?w=<world> ?seed=N ?t=<seconds> (simulate then freeze, for screenshots) ?tod=0..1 (fix the time of day) ?rain=1 ?eff=0..1.2 (manual effort)
import './worlds.css';
import * as T from 'three';
import { makeLine, makePalette, makeSky, groundMaterial, hash, smooth, clamp, lerp, rng } from './common.js';
import lantern from './lantern.js';
import seeds from './seeds.js';
import flock from './flock.js';
import ship from './ship.js';
import { stag, wolf } from './spirit.js';

const WORLDS = [stag, wolf, seeds, lantern, flock, ship];
const q = new URLSearchParams(location.search);
const W = WORLDS.find(w => w.id === q.get('w')) || WORLDS[0];
const seed = +q.get('seed') || 7;
const $ = id => document.getElementById(id);

// ---------- renderer, scene, camera, lights ----------
const renderer = new T.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
$('view').appendChild(renderer.domElement);
const scene = new T.Scene();
scene.fog = new T.Fog(0xffffff, 60, 420);
const cam = new T.PerspectiveCamera(55, 1, .3, 1200);
const sunL = new T.DirectionalLight(0xffffff, 1); scene.add(sunL, sunL.target);
const ambL = new T.AmbientLight(0xffffff, .5); scene.add(ambL);
const lampL = new T.PointLight(0xffc070, 0, 16, 2); scene.add(lampL);
const sky = makeSky(); scene.add(sky.mesh);
const ground = groundMaterial();
const pal = makePalette(W.palette);

const line = makeLine(seed);
const { pathX, R } = line;
const H = (x, s) => W.height(x, s, x - pathX(s), R(s), seed);
const rideY = s => (W.ride ? W.ride(s, R, seed) : H(pathX(s), s));

const ctx = { T, scene, seed, line, H, rideY, glowLamp: lampL, lightU: ground.u }; // lightU: the ground's light and fog uniforms, for worlds with their own shaders (the wolf's fur)
const world = W.build(ctx);
Object.assign(ground.u.uBloom, { value: W.bloom ? 1 : 0 });
if (W.bloom) { ground.u.uWidth.value = W.bloom.width; ground.u.uRamp.value = W.bloom.ramp; ground.u.uGlow.value = W.bloom.glow; ground.u.uLead.value = W.bloom.lead || 0; }
ground.u.uSelf.value = W.selfLit || 0;

// ---------- the ground, in strips ----------
const CH = { len: 40, width: 420, cell: 5, ahead: 10, behind: 2 };
const chunks = new Map();
const vcol = new Float32Array(6);
function buildChunk(k) {
  const s0 = k * CH.len, cols = Math.round(CH.width / CH.cell), rows = Math.round(CH.len / CH.cell);
  const xc = pathX(s0 + CH.len / 2);
  // jittered grid (jitter from global indices so neighbouring strips share their edge)
  const gx = [], gs = [], gh = [];
  const c0 = Math.round((xc - CH.width / 2) / CH.cell);
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
    const ri = Math.round(s0 / CH.cell) + r, ci = c0 + c;
    const x = ci * CH.cell + (hash(ci, ri, seed) - .5) * CH.cell * .55, s = ri * CH.cell + (hash(ri, ci, seed + 9) - .5) * CH.cell * .55 * (r > 0 && r < rows ? 1 : 0);
    gx.push(x); gs.push(s); gh.push(H(x, s));
  }
  // smooth worlds: a normal and colour per grid vertex (from the slope of the height field) rather than per face
  let gN = null, gC = null;
  if (W.smooth) {
    gN = new Float32Array(gx.length * 3); gC = new Float32Array(gx.length * 6); const e = 1.5;
    for (let i = 0; i < gx.length; i++) {
      const x = gx[i], s = gs[i], hx = (H(x + e, s) - H(x - e, s)) / (2 * e), hs = (H(x, s + e) - H(x, s - e)) / (2 * e);
      const nx = -hx, ny = 1, nz = hs, l = Math.hypot(nx, ny, nz); gN[i * 3] = nx / l; gN[i * 3 + 1] = ny / l; gN[i * 3 + 2] = nz / l; // z = -s
      W.colour(vcol, x, s, gh[i], ny / l, x - pathX(s), R(s), seed); gC.set(vcol, i * 6);
    }
  }
  const nT = cols * rows * 2, pos = new Float32Array(nT * 9), nor = new Float32Array(nT * 9), viv = new Float32Array(nT * 9), fad = new Float32Array(nT * 9), pd = new Float32Array(nT * 3);
  let t = 0; const A = new T.Vector3(), B = new T.Vector3(), Cc = new T.Vector3(), N = new T.Vector3(), e1 = new T.Vector3(), e2 = new T.Vector3();
  const tri = (i, j, l) => {
    A.set(gx[i], gh[i], -gs[i]); B.set(gx[j], gh[j], -gs[j]); Cc.set(gx[l], gh[l], -gs[l]);
    N.crossVectors(e1.subVectors(B, A), e2.subVectors(Cc, A)).normalize(); if (N.y < 0) N.negate();
    const cx = (A.x + B.x + Cc.x) / 3, cy = (A.y + B.y + Cc.y) / 3, cs = -(A.z + B.z + Cc.z) / 3, dx = cx - pathX(cs);
    W.colour(vcol, cx, cs, cy, N.y, dx, R(cs), seed);
    const shade = .93 + hash(i, l, seed + 5) * .14; // a little per-face variation for the low-poly look
    const id = [i, j, l];
    for (let v = 0; v < 3; v++) {
      const P = v === 0 ? A : v === 1 ? B : Cc, o = t * 9 + v * 3;
      if (gN) { const k = id[v]; pos[o] = P.x; pos[o + 1] = P.y; pos[o + 2] = P.z; nor[o] = gN[k * 3]; nor[o + 1] = gN[k * 3 + 1]; nor[o + 2] = gN[k * 3 + 2]; for (let c = 0; c < 3; c++) { viv[o + c] = gC[k * 6 + c]; fad[o + c] = gC[k * 6 + 3 + c]; } pd[t * 3 + v] = Math.abs(gx[k] - pathX(gs[k])); continue; }
      pos[o] = P.x; pos[o + 1] = P.y; pos[o + 2] = P.z; nor[o] = N.x; nor[o + 1] = N.y; nor[o + 2] = N.z;
      viv[o] = vcol[0] * shade; viv[o + 1] = vcol[1] * shade; viv[o + 2] = vcol[2] * shade;
      fad[o] = vcol[3] * shade; fad[o + 1] = vcol[4] * shade; fad[o + 2] = vcol[5] * shade; pd[t * 3 + v] = Math.abs(dx);
    }
    t++;
  };
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const a = r * (cols + 1) + c, b = a + 1, d = a + cols + 1, e = d + 1;
    if ((r + c) & 1) { tri(a, b, e); tri(a, e, d); } else { tri(a, b, d); tri(b, e, d); }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3));
  g.setAttribute('vivid', new T.BufferAttribute(viv, 3)); g.setAttribute('faded', new T.BufferAttribute(fad, 3)); g.setAttribute('pd', new T.BufferAttribute(pd, 1));
  const mesh = new T.Mesh(g, ground.mat); scene.add(mesh);
  // props
  const items = {}; const r2 = rng(seed * 1000 + k);
  W.scatter(s0, s0 + CH.len, r2, (kind, x, s, o = {}) => {
    (items[kind] = items[kind] || []).push({ x, s, y: o.y != null ? o.y : H(x, s), sc: o.sc || 1, rot: o.rot != null ? o.rot : r2() * 6.28, tilt: o.tilt || 0, col: o.col, fcol: o.fcol, d: o.d || 0, dx: Math.abs(x - pathX(s)) });
  }, ctx);
  const groups = [];
  for (const kind in items) {
    const K = world.kinds[kind], list = items[kind];
    const im = new T.InstancedMesh(K.geo, K.mat, list.length); im.frustumCulled = false;
    groups.push({ K, list, im }); scene.add(im);
  }
  const ch = { k, s0, mesh, groups, live: true };
  updateProps(ch, -1e9, true);
  chunks.set(k, ch);
}
function dropChunk(ch) {
  scene.remove(ch.mesh); ch.mesh.geometry.dispose();
  for (const g of ch.groups) { scene.remove(g.im); g.im.dispose && g.im.dispose(); }
  chunks.delete(ch.k);
}
// Props that grow or come to life once the rider has passed (flowers, trees, lit lanterns).
const M4 = new T.Matrix4(), Q = new T.Quaternion(), E = new T.Euler(), V = new T.Vector3(), SC = new T.Vector3(), COL = new T.Color(), COL2 = new T.Color();
function updateProps(ch, riderS, first) {
  for (const g of ch.groups) {
    const { K, list, im } = g;
    if (!first && !K.grow && !K.bloom) continue;
    for (let i = 0; i < list.length; i++) {
      const it = list[i], behind = riderS - it.s;
      const k = K.grow ? K.grow(behind, it) : 1;
      E.set(it.tilt, it.rot, 0); Q.setFromEuler(E); SC.setScalar(Math.max(1e-3, it.sc * k));
      M4.compose(V.set(it.x, it.y, -it.s), Q, SC); im.setMatrixAt(i, M4);
      if (it.col != null) {
        COL.set(it.col);
        if (K.bloom && it.fcol != null) { const b = bloomAt(it, riderS); COL2.set(it.fcol); COL.lerp(COL2, 1 - b); }
        im.setColorAt(i, COL);
      }
    }
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }
}
function bloomAt(it, riderS) {
  const B = W.bloom; if (!B) return 1;
  const behind = riderS - it.s;
  const L = B.lead || 0, b = smooth(-L - 2, B.ramp - L, behind - it.d) * (1 - smooth(B.width * .55, B.width, it.dx));
  const dr = Math.hypot(it.x - rider.x, it.s - rider.s);
  return Math.max(b, 1 - smooth(B.glow * .4, B.glow, dr));
}
function streamChunks() {
  const kNow = Math.floor(rider.s / CH.len);
  for (const ch of [...chunks.values()]) if (ch.k < kNow - CH.behind || ch.k > kNow + CH.ahead) dropChunk(ch);
  for (let k = kNow - CH.behind; k <= kNow + CH.ahead; k++) if (!chunks.has(k)) { buildChunk(k); break; } // one strip a frame keeps it smooth
}
function fillChunks() { const kNow = Math.floor(rider.s / CH.len); for (let k = kNow - CH.behind; k <= kNow + CH.ahead; k++) if (!chunks.has(k)) buildChunk(k); }

// ---------- riding ----------
// Effort is a fraction of FTP. Watts push you along, the slope and air push back; you never stop completely.
// On a crest that falls away faster than gravity can follow, you lift off and glide (light, floaty gravity: it's a game).
const RIDE = { ftp: 220, mass: 75, drag: .19, roll: 3.7, grade: .35, gAir: 3.2, minV: 1.5, maxV: 22 };
const rider = { s: 30, x: 0, y: 0, v: 8, vy: 0, air: false, airT: 0, eff: .65, cad: 85, slope: 0, dist: 0, yaw: 0, pitch: 0, bank: 0 };
const auto = { on: !q.has('eff'), eff: .65 };
const wx = { rain: q.get('rain') === '1' ? 1 : 0, clear: 0, grey: 0, shaft: 0 };
const slopeAt = s => (rideY(s + 1) - rideY(s - 1)) / 2;
const curveAt = s => (rideY(s + 2) - 2 * rideY(s) + rideY(s - 2)) / 4;
function physics(dt) {
  // the autopilot rides like a person would: on it up the rises, easing over the crests, steady through rain
  if (auto.on) {
    const ahead = (rideY(rider.s + 10) - rideY(rider.s)) / 10;
    let tgt = clamp(.66 + ahead * 2.6, .32, 1.0);
    if (wx.rain > 0) tgt = .92;
    auto.eff += (tgt - auto.eff) * Math.min(1, dt * 1.2);
    rider.eff = auto.eff; eff.value = auto.eff.toFixed(2);
  } else rider.eff = +eff.value;
  rider.cad = 60 + rider.eff * 35;
  const P = rider.eff * RIDE.ftp, v = Math.max(rider.v, 2);
  const g = slopeAt(rider.s); rider.slope = g;
  let F = P / v - RIDE.drag * rider.v * rider.v - (rider.air ? 0 : RIDE.roll + RIDE.mass * 9.8 * Math.sin(Math.atan(g * RIDE.grade)));
  rider.v = clamp(rider.v + F / RIDE.mass * dt, RIDE.minV, RIDE.maxV);
  rider.s += rider.v * dt; rider.dist += rider.v * dt;
  const gy = rideY(rider.s);
  if (W.fly) { rider.y = gy; rider.vy = slopeAt(rider.s) * rider.v; }
  else if (!rider.air) {
    rider.y = gy; rider.vy = g * rider.v;
    if (-curveAt(rider.s) * rider.v * rider.v > RIDE.gAir && g < .05) { rider.air = true; rider.airT = 0; }
  } else {
    rider.vy -= RIDE.gAir * dt; rider.y += rider.vy * dt; rider.airT += dt;
    if (rider.y <= gy) { // landing: matching the slope keeps your speed, a flat landing costs a little
      const match = clamp(1 - Math.abs(rider.vy / rider.v - slopeAt(rider.s)) * 1.5, 0, 1);
      rider.v *= lerp(.94, 1.03, match); rider.y = gy; rider.air = false;
      world.land && world.land(match);
    }
  }
  rider.x = pathX(rider.s);
  rider.yaw = Math.atan2(pathX(rider.s + 4) - pathX(rider.s - 4), 8);
  rider.pitch = Math.atan2(rider.vy, rider.v);
  rider.bank = lerp(rider.bank, -(Math.atan2(pathX(rider.s + 12) - rider.x, 12) - rider.yaw) * 3, Math.min(1, dt * 2));
  // rain passes in its own time; riding steadily above ~85% lifts it sooner
  if (wx.rain > 0) {
    wx.clear = Math.min(1, wx.clear + dt * (.0035 + .007 * clamp((rider.eff - .8) / .2, 0, 1))); // ~95 s riding steadily at FTP, ~5 min easy
    if (wx.clear >= 1) { wx.rain = 0; wx.clear = 0; syncBtns(); }
  }
}

// ---------- rain ----------
const RN = 900, rainPos = new Float32Array(RN * 6);
const rainGeo = new T.BufferGeometry(); rainGeo.setAttribute('position', new T.BufferAttribute(rainPos, 3));
const rainMat = new T.LineBasicMaterial({ color: 0xc8d4e8, transparent: true, opacity: 0, depthWrite: false });
const rain = new T.LineSegments(rainGeo, rainMat); rain.frustumCulled = false; scene.add(rain);
const drops = Array.from({ length: RN }, (_, i) => ({ x: (hash(i, 1, 3) - .5) * 60, y: hash(i, 2, 3) * 30, z: (hash(i, 3, 3) - .5) * 60 }));
// a shaft of light ahead as the cloud breaks
const shaft = new T.Mesh(new T.CylinderGeometry(7, 18, 150, 24, 1, true), new T.ShaderMaterial({
  uniforms: { opacity: { value: 0 }, uCol: { value: new T.Color(0xfff0c8) } }, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
  vertexShader: 'varying vec3 vN; varying vec2 vUv; void main(){ vUv = uv; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'uniform float opacity; uniform vec3 uCol; varying vec3 vN; varying vec2 vUv; void main(){ float a = pow(abs(normalize(vN).z), 2.5) * smoothstep(0.0, 0.45, vUv.y) * smoothstep(0.95, 0.55, vUv.y); gl_FragColor = vec4(uCol * a * opacity, 1.0); }',
}));
scene.add(shaft);

// ---------- camera: over the shoulder, a little to the right, looking along the path ----------
const camPos = new T.Vector3(), camLook = new T.Vector3(); let camInit = false;
// other views: an orbit around the rider, turning with its heading. yaw 0 = behind, +.5π = its left side, π = in front; pitch up from level; dist in rider sizes.
// Dragging the screen orbits (and leaves the view on FREE); a pinch or the wheel zooms; the VIEW button (or V) steps through these.
const VIEWS = [['BEHIND', null], ['SIDE', { yaw: Math.PI / 2, pitch: .12, dist: 6.5 }], ['FRONT', { yaw: Math.PI * .88, pitch: .1, dist: 7 }], ['LOW', { yaw: .35, pitch: .02, dist: 4.5 }], ['HIGH', { yaw: .25, pitch: .75, dist: 16 }], ['FAR', { yaw: -.9, pitch: .3, dist: 22 }]];
let viewI = Math.max(0, VIEWS.findIndex(v => v[0].toLowerCase() === q.get('cam'))); const orbit = { yaw: 0, pitch: .3, dist: 8 }, orbitGoal = { ...orbit }; let free = false;
function setView(i) { viewI = i; free = false; const v = VIEWS[i][1]; if (v) Object.assign(orbitGoal, v); }
setView(viewI); Object.assign(orbit, orbitGoal); // a view from the URL starts there
function placeCamera(dt) {
  if (free || VIEWS[viewI][1]) {
    const ks = world.camScale || 1, k = Math.min(1, dt * 3);
    if (!free) for (const n of ['yaw', 'pitch', 'dist']) orbit[n] += (orbitGoal[n] - orbit[n]) * k;
    const a = rider.yaw + Math.PI + orbit.yaw, d = orbit.dist * ks, ch = Math.cos(orbit.pitch) * d; // heading (fx, fz) = (sin yaw, -cos yaw); "behind" is yaw + π
    const tx = rider.x, ty = rider.y + .9 * ks, tz = -rider.s;
    const px = tx + Math.sin(a) * ch, pz = tz - Math.cos(a) * ch;
    const py = Math.max(ty + Math.sin(orbit.pitch) * d, W.fly ? -1e9 : H(px, -pz) + .6);
    const tp = V.set(px, py, pz), tl = new T.Vector3(tx, ty, tz), kk = camInit ? 1 - Math.exp(-dt * 6) : 1; camInit = true;
    camPos.lerp(tp, kk); camLook.lerp(tl, kk); cam.position.copy(camPos); cam.lookAt(camLook); return;
  }
  const portrait = innerWidth < innerHeight, C = W.cam || {};
  const ks = world.camScale || 1; // worlds where the rider grows pull the camera back with it
  const back = (C.back || 7.5) * (portrait ? 1.35 : 1) * ks, up = (C.up || 2.8) * (portrait ? 1.2 : 1) * ks, side = (C.side != null ? C.side : 1.1) * ks;
  const fx = Math.sin(rider.yaw), fz = -Math.cos(rider.yaw);
  const groundBehind = W.fly ? -1e9 : H(rider.x - fx * back, rider.s - back) + 1.2;
  const tp = V.set(rider.x - fx * back + fz * -side, Math.max(rider.y + up, groundBehind), -rider.s - fz * back + fx * side);
  const ahead = C.look || 18, ls = rider.s + ahead;
  const tl = new T.Vector3(pathX(ls), lerp(rider.y, rideY(ls), .5) + (C.lookUp || 1.2), -ls);
  const k = camInit ? 1 - Math.exp(-dt * 4) : 1; camInit = true;
  camPos.lerp(tp, k); camLook.lerp(tl, k);
  cam.position.copy(camPos); cam.lookAt(camLook);
}

// ---------- lighting from the time of day and the weather ----------
let tod = q.has('tod') ? +q.get('tod') : W.tod != null ? W.tod : .5;
const TOD_PRESETS = [['AUTO', null], ['DAWN', .03], ['DAY', .25], ['GOLDEN', .54], ['DUSK', .66], ['NIGHT', .84]];
let todMode = q.has('tod') ? -1 : 0; // index into presets; -1 = fixed from the URL
function light(dt) {
  if (todMode === 0) tod = (tod + dt / 300) % 1; // a whole day in five minutes
  const p = pal(tod);
  const rainK = wx.rain ? 1 - smooth(.25, 1, wx.clear) : 0; wx.grey = lerp(wx.grey, rainK * .75, Math.min(1, dt * 1.5));
  const g = wx.grey;
  const hor = p.hor.clone().lerp(new T.Color(.55, .58, .62).multiplyScalar(1 - p.night * .7), g * .8);
  sky.u.uTop.value.copy(p.top).lerp(hor, g * .6); sky.u.uHor.value.copy(hor); sky.u.uLow.value.copy(hor).multiplyScalar(.7);
  sky.u.uSunDir.value.copy(p.dir); sky.u.uSunCol.value.copy(p.sun); sky.u.uNight.value = p.night; sky.u.uGrey.value = g * .8;
  sky.mesh.position.copy(cam.position);
  const sunI = p.i * (1 - g * .6);
  ground.u.uSunDir.value.copy(p.dir); ground.u.uSunCol.value.copy(p.sun).multiplyScalar(sunI); ground.u.uAmb.value.copy(p.amb).multiplyScalar(.75 + g * .2);
  ground.u.uFogCol.value.copy(hor); ground.u.uGrey.value = g * .55;
  const fogNear = lerp(W.fog ? W.fog[0] : 60, 15, g), fogFar = lerp(W.fog ? W.fog[1] : 420, 170, g);
  ground.u.uFogNear.value = fogNear; ground.u.uFogFar.value = fogFar;
  scene.fog.color.copy(hor); scene.fog.near = fogNear; scene.fog.far = fogFar;
  sunL.color.copy(p.sun); sunL.intensity = sunI * .9; sunL.position.set(rider.x, rider.y, -rider.s).addScaledVector(p.dir, 50); sunL.target.position.set(rider.x, rider.y, -rider.s);
  ambL.color.copy(p.amb); ambL.intensity = .8 + g * .2;
  if (W.bloom) { ground.u.uWidth.value = W.bloom.width; ground.u.uGlow.value = W.bloom.glow; } // a growing rider widens its trail
  ground.u.uRider.value.set(rider.x, rider.y, -rider.s); ground.u.uRiderS.value = rider.s;
  // the rider's own light (the lantern) matters most at dusk, at night and in the rain
  const lampK = world.lamp ? world.lamp.k * (.35 + .65 * Math.max(p.night, smooth(.55, .7, tod) * .7, g)) : 0;
  if (world.lamp) { world.lamp.obj.getWorldPosition(lampL.position); ground.u.uLampPos.value.copy(lampL.position); }
  ground.u.uLampCol.value.set(world.lamp ? world.lamp.col : 0).multiplyScalar(lampK * 1.6); ground.u.uLampR.value = world.lamp ? world.lamp.r : 1;
  lampL.color.set(world.lamp ? world.lamp.col : 0); lampL.intensity = lampK * 1.4; lampL.distance = world.lamp ? world.lamp.r : 1;
  // rain streaks around the camera, and the shaft of light as it clears
  const rk = wx.rain ? (1 - smooth(.55, 1, wx.clear)) : 0; rainMat.opacity = lerp(rainMat.opacity, rk * .45, Math.min(1, dt * 2));
  rain.visible = rainMat.opacity > .01;
  if (rain.visible) {
    for (let i = 0; i < RN; i++) {
      const d = drops[i]; d.y -= dt * 26; if (d.y < -4) d.y += 34;
      const x = cam.position.x + d.x, y = cam.position.y + d.y - 8, z = cam.position.z + d.z;
      rainPos.set([x, y, z, x - .15, y + 1.1, z + .25], i * 6);
    }
    rainGeo.attributes.position.needsUpdate = true;
  }
  wx.shaft = lerp(wx.shaft, wx.rain ? smooth(.15, .5, wx.clear) * (1 - smooth(.85, 1, wx.clear)) : 0, Math.min(1, dt));
  shaft.material.uniforms.opacity.value = wx.shaft * .3; shaft.visible = wx.shaft > .01;
  const ss = rider.s + 130; shaft.position.set(pathX(ss) + 18, rideY(ss) + 60, -ss); shaft.rotation.z = -.22;
  return p;
}

// ---------- HUD ----------
for (const w of WORLDS) { const b = document.createElement('button'); b.textContent = w.name; b.className = w === W ? 'on' : ''; b.onclick = () => { q.set('w', w.id); q.delete('t'); location.search = q; }; $('tabs').appendChild(b); }
$('name').textContent = W.name; $('who').textContent = W.who; $('blurb').textContent = W.blurb;
const eff = $('eff'); if (q.has('eff')) eff.value = q.get('eff');
eff.oninput = () => { auto.on = false; syncBtns(); };
$('auto').onclick = () => { auto.on = !auto.on; auto.eff = +eff.value; syncBtns(); };
$('rain').onclick = () => { if (wx.rain) { wx.rain = 0; wx.clear = 0; } else { wx.rain = 1; wx.clear = 0; } syncBtns(); };
$('tod').onclick = () => { todMode = (Math.max(0, todMode) + 1) % TOD_PRESETS.length; if (TOD_PRESETS[todMode][1] != null) tod = TOD_PRESETS[todMode][1]; syncBtns(); };
$('info').onclick = () => $('info').classList.toggle('min');
$('view-btn').onclick = () => { setView(free ? 0 : (viewI + 1) % VIEWS.length); syncBtns(); };
// drag to look around the rider; pinch or wheel to zoom
{
  const el = $('view'), pts = new Map(); let pinch0 = 0, dist0 = 0;
  el.style.touchAction = 'none';
  const grab = () => { if (!free) { if (!VIEWS[viewI][1]) Object.assign(orbit, { yaw: 0, pitch: .3, dist: 8 }); free = true; syncBtns(); } };
  const gap = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  el.addEventListener('pointerdown', e => { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); el.setPointerCapture(e.pointerId); if (pts.size === 2) { pinch0 = gap(); dist0 = orbit.dist; } });
  el.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    grab();
    if (pts.size === 1) { orbit.yaw -= dx * .008; orbit.pitch = clamp(orbit.pitch + dy * .006, -.05, 1.35); }
    else if (pts.size === 2 && pinch0) orbit.dist = clamp(dist0 * pinch0 / gap(), 3, 40);
  });
  const up = e => { pts.delete(e.pointerId); pinch0 = 0; };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', e => { e.preventDefault(); grab(); orbit.dist = clamp(orbit.dist * Math.exp(e.deltaY * .001), 3, 40); }, { passive: false });
}
if (!q.has('t')) setTimeout(() => $('info').classList.add('min'), 9000); // tuck the card away once it's been read
addEventListener('keydown', e => {
  if (e.key === 'w' || e.key === 'ArrowUp') { auto.on = false; eff.value = Math.min(1.2, +eff.value + .05); syncBtns(); }
  if (e.key === 's' || e.key === 'ArrowDown') { auto.on = false; eff.value = Math.max(0, +eff.value - .05); syncBtns(); }
  if (e.key === 'a') { auto.on = !auto.on; syncBtns(); }
  if (e.key === 'r') $('rain').onclick();
  if (e.key === 't') $('tod').onclick();
  if (e.key === 'v') $('view-btn').onclick();
  if (e.key >= '1' && e.key <= String(WORLDS.length)) { q.set('w', WORLDS[+e.key - 1].id); location.search = q; }
});
// world options (art kit, model, ...): each a button that cycles its values and reloads with them in the URL
for (const o of W.options || []) {
  const b = document.createElement('button'), cur = q.get(o.key) || o.values[0][0];
  b.textContent = o.label + ': ' + (o.values.find(v => v[0] === cur) || o.values[0])[1];
  b.onclick = () => { const i = o.values.findIndex(v => v[0] === cur); q.set(o.key, o.values[(i + 1) % o.values.length][0]); q.delete('t'); location.search = q; };
  $('opts').appendChild(b);
}
function syncBtns() {
  $('auto').classList.toggle('on', auto.on); $('auto').textContent = auto.on ? 'AUTO RIDE' : 'MANUAL';
  $('rain').classList.toggle('on', !!wx.rain);
  $('tod').textContent = todMode < 0 ? 'TIME: FIXED' : 'TIME: ' + TOD_PRESETS[todMode][0];
  $('view-btn').textContent = 'VIEW: ' + (free ? 'FREE' : VIEWS[viewI][0]);
}
syncBtns();
const ZONES = [[.55, 'Easy'], [.75, 'Endurance'], [.87, 'Tempo'], [.95, 'Sweet spot'], [1.05, 'Threshold'], [9, 'Hard']];
function hud() {
  const e = rider.eff; $('zone').textContent = ZONES.find(z => e < z[0])[1];
  $('watts').textContent = Math.round(e * RIDE.ftp) + ' W';
  $('stat').textContent = `${(rider.v * 3.6).toFixed(0)} km/h · ${(rider.dist / 1000).toFixed(2)} km${rider.air ? ' · gliding' : ''}`;
  $('weather').textContent = wx.rain ? (wx.clear < .3 ? 'Rain. Keep a steady rhythm.' : wx.clear < .75 ? 'The cloud is thinning.' : 'Light breaking through.') : (world.note ? world.note() : '');
}

// ---------- loop ----------
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h); cam.aspect = w / h; cam.fov = w < h ? 68 : 55; cam.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

const STEP = 1 / 60;
function sim(sec) {
  for (let t = 0; t < sec; t += STEP) {
    physics(STEP); fillChunks();
    for (const ch of [...chunks.values()]) if (ch.k < Math.floor(rider.s / CH.len) - CH.behind) dropChunk(ch);
    world.update(rider, STEP, wx, t);
    light(STEP);
  }
  for (const ch of chunks.values()) updateProps(ch, rider.s);
}
const freeze = q.has('t') ? +q.get('t') : null;
let last = performance.now(), clock = 0;
function frame() {
  const now = performance.now(), dt = Math.min(.05, (now - last) / 1000); last = now;
  if (freeze == null) {
    clock += dt; physics(dt); streamChunks();
    for (const ch of chunks.values()) if (ch.s0 > rider.s - 140 && ch.s0 < rider.s + 60) updateProps(ch, rider.s);
    world.update(rider, dt, wx, clock);
  }
  light(freeze == null ? dt : 0); placeCamera(freeze == null ? dt : 1); hud();
  renderer.render(scene, cam);
  window.__worldsReady = true;
  if (freeze == null) requestAnimationFrame(frame); else setTimeout(() => requestAnimationFrame(frame), 250);
}
window.__worlds = { rider, wx, sim, world, cam, chunks: () => chunks.size, chunkList: () => [...chunks.values()] };
// worlds that load model files start once they're in (or failed: they fall back to their shapes made in code)
Promise.resolve(world.ready).catch(e => console.warn('world assets', e)).then(() => {
  rider.y = rideY(rider.s); fillChunks();
  if (freeze) sim(freeze);
  last = performance.now(); frame();
});
