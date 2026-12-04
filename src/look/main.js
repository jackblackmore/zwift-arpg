// Look test v1 (/look/): aiming at the owner's neon mock-ups. A fixed 3D camera over a terrain grid with ridges, coloured
// by corruption (magenta and amber) that turns cyan where you clear; thick wireframe enemies; the hero, an arrowhead with a
// long glowing trail, steering by momentum (it pulls towards its target and swoops past). Easy riding still moves briskly;
// effort adds intensity: tighter swoops, a wider trail, lightning chains, harder hits. Surge bends the grid round the hero.
// ?eff=0..1, ?surge=1, ?warm=<s>, ?pause=1. window.__look: sim(s), stats().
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
import { LOOK as L } from '../data/look.js';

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

// ---- terrain: ridges (shared by the shader and the code that places things on it)
const RIDGES = [[-16, -10, 2.6, 6], [14, -12, 2.2, 7], [20, 10, 2.8, 6], [-20, 12, 1.8, 7]];
const ridgeH = (x, z) => { let h = 0; for (const [rx, rz, a, r] of RIDGES) { const dx = x - rx, dz = z - rz; h += a * Math.exp(-(dx * dx + dz * dz) / (r * r)); } return h; };

// ---- corruption: a 64x64 map over the arena (1 corrupt, 0 clean), drawn into the grid's colour
const CN = 64, corr = new Float32Array(CN * CN).fill(1), cBytes = new Uint8Array(CN * CN * 4);
const cTex = new T.DataTexture(cBytes, CN, CN, T.RGBAFormat); cTex.magFilter = cTex.minFilter = T.LinearFilter;
const GW = AX * 2 + 24, GD = AZ * 2 + 24; // grid size (a margin past the arena)
const cell = (x, z) => [Math.floor((x / GW + .5) * CN), Math.floor((z / GD + .5) * CN)];
function cleanse(x, z, r, amt) {
  const [cx, cz] = cell(x, z), rc = Math.ceil(r / GW * CN);
  for (let j = cz - rc; j <= cz + rc; j++) for (let i = cx - rc; i <= cx + rc; i++) {
    if (i < 0 || j < 0 || i >= CN || j >= CN) continue; const d = Math.hypot(i - cx, j - cz) / rc; if (d > 1) continue;
    corr[j * CN + i] = Math.max(0, corr[j * CN + i] - amt * (1 - d * d));
  }
  cDirty = true;
}
let cDirty = true;
for (let j = 0; j < CN; j++) for (let i = 0; i < CN; i++) { const x = (i / CN - .5) * GW, z = (j / CN - .5) * GD; if (Math.hypot(x, z - 8) < 7) corr[j * CN + i] = 0; } // a clean patch where you start
function purged() { let s = 0, n = 0; for (let j = 0; j < CN; j++) for (let i = 0; i < CN; i++) { const x = (i / CN - .5) * GW, z = (j / CN - .5) * GD; if (Math.abs(x) < AX && Math.abs(z) < AZ) { s += corr[j * CN + i]; n++; } } return 1 - s / n; }

// ---- the grid
const wells = Array.from({ length: 8 }, () => new T.Vector4(0, 0, 0, 1));
const gridU = { wells: { value: wells }, ridges: { value: RIDGES.map(r => new T.Vector4(...r)) }, corr: { value: cTex }, size: { value: new T.Vector2(GW, GD) }, camp: { value: new T.Vector3() }, pulse: { value: 0 } };
{
  const P = [], step = 1.25, seg = .42;
  for (let x = -GW / 2; x <= GW / 2 + 1e-6; x += step) for (let z = -GD / 2; z < GD / 2 - 1e-6; z += seg) P.push(x, 0, z, x, 0, z + seg);
  for (let z = -GD / 2; z <= GD / 2 + 1e-6; z += step) for (let x = -GW / 2; x < GW / 2 - 1e-6; x += seg) P.push(x, 0, z, x + seg, 0, z);
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
  const m = new T.LineSegments(g, new T.ShaderMaterial({
    uniforms: gridU, transparent: true, blending: T.AdditiveBlending, depthWrite: false,
    vertexShader: `uniform vec4 wells[8]; uniform vec4 ridges[4]; uniform sampler2D corr; uniform vec2 size; uniform vec3 camp;
      varying float vC; varying float vW; varying float vH; varying float vD;
      void main(){ vec3 p = position; float h = 0., w = 0.;
        for (int i = 0; i < 4; i++) { vec4 r = ridges[i]; vec2 d = p.xz - r.xy; h += r.z * exp(-dot(d, d) / (r.w * r.w)); }
        for (int i = 0; i < 8; i++) { vec4 q = wells[i]; vec2 d = q.xy - p.xz; float f = q.z * exp(-dot(d, d) / (q.w * q.w)); w += f; p.xz += d * min(f * .35, .6); }
        p.y = h - w * 2.2; vC = texture2D(corr, p.xz / size + .5).r; vW = w; vH = h;
        vec4 wp = modelMatrix * vec4(p, 1.); vD = length(wp.xyz - camp); gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `uniform float pulse; varying float vC; varying float vW; varying float vH; varying float vD;
      void main(){ vec3 clean = vec3(.08, .38, 1.), bad = mix(vec3(.95, .1, .62), vec3(1., .52, .1), clamp(vH / 2.4, 0., 1.));
        vec3 c = mix(clean * .55, bad * (.42 + .16 * sin(pulse + vH * 2.5)), vC) + vec3(.45, .85, 1.) * clamp(vW, 0., 1.2) * .7;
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

// ---- enemies: wireframe polyhedra (thick lines) with a faint fill
const KINDS = {
  tetra: { geo: new T.TetrahedronGeometry(.75), col: 0xff2a9a, r: .6 },
  octa: { geo: new T.OctahedronGeometry(.75), col: 0xd040ff, r: .6 },
  cube: { geo: new T.IcosahedronGeometry(1.15), col: 0xff8a20, r: 1 },
};
for (const k of Object.values(KINDS)) { k.lines = new LineSegmentsGeometry().fromEdgesGeometry(new T.EdgesGeometry(k.geo)); k.mat = lmat(k.col, k.r > .8 ? 2 : 2.6, k.r > .8 ? .75 : 1); k.fill = new T.MeshBasicMaterial({ color: k.col, transparent: true, opacity: k.r > .8 ? .04 : .08, blending: T.AdditiveBlending, depthWrite: false }); }
const enemies = [];
function spawnPack() {
  let x = 0, z = 0;
  for (let t = 0; t < 40; t++) { x = (Math.random() * 2 - 1) * (AX - 9); z = (Math.random() * 2 - 1) * (AZ - 7); const [i, j] = cell(x, z); if (corr[j * CN + i] > .5 && Math.hypot(x - H.x, z - H.z) > 12) break; }
  const n = L.wave.pack[0] + Math.floor(Math.random() * (L.wave.pack[1] - L.wave.pack[0] + 1));
  for (let i = 0; i < n; i++) {
    const kind = i === 0 && Math.random() < .5 ? 'cube' : Math.random() < .5 ? 'tetra' : 'octa', K = KINDS[kind];
    const g = new T.Group(); g.add(new LineSegments2(K.lines, K.mat), new T.Mesh(K.geo, K.fill)); scene.add(g);
    enemies.push({ kind, K, g, x: x + (Math.random() - .5) * 6, z: z + (Math.random() - .5) * 6, vx: 0, vz: 0, hp: L.hp[kind], rise: .8, hitCd: 0, spin: (Math.random() - .5) * 3, ph: Math.random() * 6.3 });
  }
}

// ---- the hero
const H = { ut: 0, x: 0, z: 8, vx: 0, vz: -10, target: null, sinceHit: 0, dashT: 0, dashCd: 0, surgeArc: 0 };
const ctl = { eff: +(q.get('eff') ?? .45), surge: q.get('surge') === '1', dash: false };
const stats = { t: 0, kills: 0, hits: 0, stalls: 0, wall: 0 };
const heroG = new T.Group(); scene.add(heroG);
{
  const pts3 = [[0, 1.1], [.7, -.65], [0, -.25], [-.7, -.65], [0, 1.1]].flatMap(([x, z]) => [x, 0, z]);
  const lg = new LineGeometry(); lg.setPositions(pts3); heroG.add(new Line2(lg, lmat(0xbff8ff, 3.2)));
  const sh = new T.Shape([[0, 1.1], [.7, -.65], [0, -.25], [-.7, -.65]].map(([x, z]) => new T.Vector2(x, z)));
  const f = new T.Mesh(new T.ShapeGeometry(sh), new T.MeshBasicMaterial({ color: 0x40d8ff, transparent: true, opacity: .18, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide })); f.rotation.x = Math.PI / 2; heroG.add(f);
}
const core = glowSprite(0xe8ffff, .9); scene.add(core);
// the trail: a flat glowing band along the recent path, sitting on the terrain
const TN = 110, trailPos = new Float32Array(TN * 6), trailAlpha = new Float32Array(TN * 2), hist = [];
const trailG = new T.BufferGeometry(); trailG.setAttribute('position', new T.BufferAttribute(trailPos, 3)); trailG.setAttribute('a', new T.BufferAttribute(trailAlpha, 1));
{ const idx = []; for (let i = 0; i < TN - 1; i++) { const a = i * 2, b = a + 2; idx.push(a, b, a + 1, a + 1, b, b + 1); } trailG.setIndex(idx); }
const trailM = new T.ShaderMaterial({ uniforms: { col: { value: new T.Color(0x30b8ff) } }, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide,
  vertexShader: 'attribute float a; varying float vA; void main(){ vA = a; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: 'uniform vec3 col; varying float vA; void main(){ gl_FragColor = vec4(col * vA * 1.3, 1.); }' });
const trail = new T.Mesh(trailG, trailM); trail.frustumCulled = false; scene.add(trail);

// lightning: a few thick jagged lines, each shown for a moment
const bolts = Array.from({ length: 10 }, () => { const g = new LineGeometry(); g.setPositions(new Array(30).fill(0)); const l = new Line2(g, lmat(0xc8f4ff, 2.2)); l.visible = false; l.frustumCulled = false; scene.add(l); return { l, g, t: 0 }; });
let boltNext = 0;
function bolt(x0, y0, z0, x1, y1, z1) {
  const b = bolts[boltNext++ % bolts.length], P = [];
  for (let i = 0; i < 10; i++) { const k = i / 9, j = i && i < 9 ? 1 : 0; P.push(x0 + (x1 - x0) * k + (Math.random() - .5) * .9 * j, y0 + (y1 - y0) * k + (Math.random() - .3) * .6 * j, z0 + (z1 - z0) * k + (Math.random() - .5) * .9 * j); }
  b.g.setPositions(P); b.l.computeLineDistances(); b.l.visible = true; b.t = .14;
}

// ---- simulation
const len = (x, z) => Math.hypot(x, z);
function chooseTarget() {
  let best = null, bs = -1e9;
  for (const e of enemies) {
    if (e.rise > 0 || e.hp <= 0) continue; let near = 0; for (const f of enemies) if ((f.x - e.x) ** 2 + (f.z - e.z) ** 2 < 16) near++;
    const s = near / (len(e.x - H.x, e.z - H.z) + 8) + (e.kind === 'cube' ? .05 : 0); if (s > bs) { bs = s; best = e; }
  }
  H.target = best; H.sinceHit = 0;
}
function kill(e) {
  e.hp = 0; stats.kills++; scene.remove(e.g); const y = ridgeH(e.x, e.z) + .9;
  burst(e.x, y, e.z, e.K.col, e.kind === 'cube' ? 40 : 18, e.kind === 'cube' ? 9 : 6, .8);
  for (let i = 0; i < 3; i++) emit(e.x, y, e.z, (Math.random() - .5) * 4, 3, (Math.random() - .5) * 4, 0x80f0ff, 2, 0, true); // light motes to the hero
  cleanse(e.x, e.z, L.cleanse.r * (e.kind === 'cube' ? 1.6 : 1), L.cleanse.amount);
}
function damage(e, d) { if (e.hp <= 0) return; e.hp -= d; stats.hits++; H.sinceHit = 0; burst(e.x, ridgeH(e.x, e.z) + .9, e.z, e.K.col, 6, 4, .35); if (e.hp <= 0) kill(e); }
function step(dt) {
  stats.t += dt; const e_ = ctl.eff, surge = ctl.surge;
  const vmax = (L.speed.base + L.speed.perEffort * e_) * (surge ? L.surge.speedMul : 1) * (H.dashT > 0 ? L.dash.mul : 1), force = L.steer.base + L.steer.perEffort * e_;
  H.dashT = Math.max(0, H.dashT - dt); H.dashCd = Math.max(0, H.dashCd - dt); H.sinceHit += dt;
  if (!H.target || H.target.hp <= 0 || H.sinceHit > L.retarget) { if (H.target && H.target.hp > 0 && H.sinceHit > L.retarget) stats.stalls++; chooseTarget(); }
  if (ctl.dash && H.dashCd <= 0) { ctl.dash = false; chooseTarget(); H.dashT = L.dash.time; H.dashCd = L.dash.cd; if (H.target) { const dx = H.target.x - H.x, dz = H.target.z - H.z, d = len(dx, dz) || 1; H.vx = dx / d * vmax; H.vz = dz / d * vmax; } burst(H.x, ridgeH(H.x, H.z) + .6, H.z, 0x80e8ff, 24, 8, .4, 1); } else ctl.dash = false;
  // seek with momentum: pull towards the target at top speed, limited by how hard it can pull, so it swoops past and comes round
  let dx = 0, dz = 0; if (H.target) { dx = H.target.x - H.x; dz = H.target.z - H.z; }
  // keep inside: look ahead; if heading out, aim back at the middle instead
  const fx_ = H.x + H.vx * .7, fz_ = H.z + H.vz * .7;
  if (Math.abs(fx_) > AX - 3 || Math.abs(fz_) > AZ - 3) { dx = -H.x; dz = -H.z; }
  let d = len(dx, dz) || 1; const vl = len(H.vx, H.vz) || 1;
  // a target nearly straight behind: pulling straight back would only brake, so swing round sideways into a U-turn
  const dot = (dx * H.vx + dz * H.vz) / (d * vl);
  if (dot < -.85 || (H.ut && dot < -.3)) { if (!H.ut) H.ut = (H.vx * dz - H.vz * dx) >= 0 ? 1 : -1; dx = H.vz * H.ut; dz = -H.vx * H.ut; d = vl; } // pick a side once and hold it
  else H.ut = 0;
  let sx = dx / d * vmax - H.vx, sz = dz / d * vmax - H.vz; const sl = len(sx, sz), fmax = force * (H.dashT > 0 ? 3 : 1);
  if (sl > fmax * dt) { sx *= fmax * dt / sl; sz *= fmax * dt / sl; }
  H.vx += sx; H.vz += sz; let sp = len(H.vx, H.vz); const smin = vmax * L.speed.minShare;
  if (sp > vmax) { H.vx *= vmax / sp; H.vz *= vmax / sp; sp = vmax; } else if (sp < smin) { H.vx *= smin / (sp || 1); H.vz *= smin / (sp || 1); sp = smin; }
  const px = H.x, pz = H.z; H.x += H.vx * dt; H.z += H.vz * dt;
  if (Math.abs(H.x) > AX || Math.abs(H.z) > AZ) { stats.wall++; H.x = Math.max(-AX, Math.min(AX, H.x)); H.z = Math.max(-AZ, Math.min(AZ, H.z)); }
  // hits along the path
  const hx = H.x - px, hz = H.z - pz, hl = hx * hx + hz * hz || 1, R = L.hit.r + L.hit.perEffort * e_, dmg = sp > L.hit.fastSpeed ? 2 : 1;
  for (const e of enemies) {
    if (e.hp <= 0 || e.rise > 0) continue; e.hitCd -= dt; if (e.hitCd > 0) continue;
    const t = Math.max(0, Math.min(1, ((e.x - px) * hx + (e.z - pz) * hz) / hl)), cx = px + hx * t - e.x, cz = pz + hz * t - e.z;
    if (cx * cx + cz * cz < (R + e.K.r) ** 2) {
      e.hitCd = .3; const s = Math.sign((e.x - px) * hz - (e.z - pz) * hx) || 1; e.vx += -hz / Math.sqrt(hl) * s * 8; e.vz += hx / Math.sqrt(hl) * s * 8;
      damage(e, dmg);
      if (e_ >= L.chain.effort) { // hard riding: the hit arcs on to more of the pack
        let n = 0; for (const f of enemies) { if (n >= L.chain.n) break; if (f === e || f.hp <= 0 || f.rise > 0) continue; if ((f.x - e.x) ** 2 + (f.z - e.z) ** 2 < L.chain.r ** 2) { bolt(e.x, ridgeH(e.x, e.z) + .9, e.z, f.x, ridgeH(f.x, f.z) + .9, f.z); damage(f, 1); n++; } }
      }
    }
  }
  if (surge) { H.surgeArc -= dt; if (H.surgeArc <= 0) { H.surgeArc = L.surge.arcEvery; let best = null, bd = L.surge.arcR ** 2; for (const f of enemies) { if (f.hp <= 0 || f.rise > 0) continue; const dd = (f.x - H.x) ** 2 + (f.z - H.z) ** 2; if (dd < bd) { bd = dd; best = f; } } if (best) { bolt(H.x, ridgeH(H.x, H.z) + .7, H.z, best.x, ridgeH(best.x, best.z) + .9, best.z); damage(best, 1); } } }
  // enemies: rise out of the floor, drift at the hero, keep apart, fall into the Surge's pull
  for (const e of enemies) {
    if (e.hp <= 0) continue; if (e.rise > 0) { e.rise -= dt; continue; }
    const ex = H.x - e.x, ez = H.z - e.z, ed = len(ex, ez) || 1; let ax = 0, az = 0;
    if (ed < 14) { ax += ex / ed * 2; az += ez / ed * 2; }
    if (surge && ed < L.surge.pullR) { ax += ex / ed * L.surge.pull * (1 - ed / L.surge.pullR); az += ez / ed * L.surge.pull * (1 - ed / L.surge.pullR); }
    for (const f of enemies) { if (f === e || f.hp <= 0) continue; const ox = e.x - f.x, oz = e.z - f.z, o2 = ox * ox + oz * oz, m = e.K.r + f.K.r + .2; if (o2 < m * m && o2 > 1e-4) { const o = Math.sqrt(o2); ax += ox / o * 5; az += oz / o * 5; } }
    e.vx += (ax - e.vx) * Math.min(1, dt * 3); e.vz += (az - e.vz) * Math.min(1, dt * 3);
    e.x = Math.max(-AX, Math.min(AX, e.x + e.vx * dt)); e.z = Math.max(-AZ, Math.min(AZ, e.z + e.vz * dt));
  }
  for (let i = enemies.length - 1; i >= 0; i--) if (enemies[i].hp <= 0) enemies.splice(i, 1);
  while (enemies.length < L.wave.alive - 6) spawnPack();
  // particles
  for (const p of PS) {
    if (p.l <= 0) continue; p.l -= dt;
    if (p.home) { const hx_ = H.x - p.x, hy = ridgeH(H.x, H.z) + .6 - p.y, hz_ = H.z - p.z, hd = Math.hypot(hx_, hy, hz_) || 1; p.vx += hx_ / hd * 60 * dt; p.vy += hy / hd * 60 * dt; p.vz += hz_ / hd * 60 * dt; p.vx *= .95; p.vy *= .95; p.vz *= .95; if (hd < .6) p.l = 0; }
    else { p.vy -= p.g * dt; p.vx *= .97; p.vz *= .97; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; const fl = ridgeH(p.x, p.z) + .05; if (p.y < fl && !p.home) { p.y = fl; p.vy *= -.3; }
  }
}

// ---- drawing
const camAt = new T.Vector3(H.x, 0, H.z); let shake = 0, lastKills = 0;
function draw(dt) {
  const sp = len(H.vx, H.vz), yaw = Math.atan2(H.vx, H.vz), hy = ridgeH(H.x, H.z) + .6, e_ = ctl.eff;
  heroG.position.set(H.x, hy, H.z); heroG.rotation.y = yaw; core.position.set(H.x, hy + .1, H.z); core.scale.setScalar(.8 + e_ * .6 + (ctl.surge ? .6 : 0));
  // trail along the recent path; wider and brighter with effort
  if (dt > 0) { hist.unshift([H.x, hy - .2, H.z]); if (hist.length > TN) hist.pop(); }
  const w0 = .45 + e_ * .35 + (ctl.surge ? .1 : 0);
  for (let i = 0; i < TN; i++) {
    const p = hist[Math.min(i, hist.length - 1)] || [H.x, hy, H.z], a = hist[Math.max(0, Math.min(i, hist.length - 1) - 1)] || p, b = hist[Math.min(hist.length - 1, i + 1)] || p;
    let tx = a[0] - b[0], tz = a[2] - b[2]; const tl = Math.hypot(tx, tz) || 1, nx = -tz / tl, nz = tx / tl, k = 1 - i / TN, w = w0 * (.25 + .75 * k), o = i * 6;
    trailPos[o] = p[0] + nx * w; trailPos[o + 1] = p[1]; trailPos[o + 2] = p[2] + nz * w; trailPos[o + 3] = p[0] - nx * w; trailPos[o + 4] = p[1]; trailPos[o + 5] = p[2] - nz * w;
    trailAlpha[i * 2] = trailAlpha[i * 2 + 1] = i < hist.length ? k * k * (.55 + e_ * .3) * (ctl.surge ? .7 : 1) : 0;
  }
  trailG.attributes.position.needsUpdate = trailG.attributes.a.needsUpdate = true;
  trailM.uniforms.col.value.setHex(ctl.surge ? 0x9a70ff : 0x30b8ff);
  if (dt > 0 && Math.random() < .4 + e_ * .6) { const i = 4 + Math.floor(Math.random() * 30), p = hist[Math.min(i, hist.length - 1)]; if (p) emit(p[0], p[1] + .2, p[2], (Math.random() - .5) * 3, 1 + Math.random() * 2, (Math.random() - .5) * 3, 0x60d8ff, .6, 4); }
  // enemies
  for (const e of enemies) {
    const k = e.rise > 0 ? 1 - e.rise / .8 : 1; e.g.position.set(e.x, ridgeH(e.x, e.z) + .9 + Math.sin(stats.t * 2 + e.ph) * .15 - (1 - k) * 1.5, e.z);
    e.g.scale.setScalar(Math.max(.05, k)); e.g.rotation.set(stats.t * e.spin * .5, stats.t * e.spin, 0);
  }
  for (const b of bolts) { if (b.t > 0) { b.t -= dt || 1 / 60; if (b.t <= 0) b.l.visible = false; } }
  // particles to the GPU
  for (let i = 0; i < PN; i++) { const p = PS[i], k = Math.max(0, p.l / p.ml); pPos[i * 3] = p.x; pPos[i * 3 + 1] = p.l > 0 ? p.y : -99; pPos[i * 3 + 2] = p.z; pCol[i * 3] = p.c.r * k; pCol[i * 3 + 1] = p.c.g * k; pCol[i * 3 + 2] = p.c.b * k; }
  pg.attributes.position.needsUpdate = pg.attributes.color.needsUpdate = true;
  // grid: wells under the hero (deep in Surge) and the big enemies; corruption colours
  const wl = [[H.x, H.z, ctl.surge ? 1 : .18 + e_ * .12 + (H.dashT > 0 ? .4 : 0), ctl.surge ? 5 : 2.6]];
  for (const e of enemies) if (e.kind === 'cube' && e.rise <= 0 && wl.length < 8) wl.push([e.x, e.z, .3, 1.8]);
  for (let i = 0; i < 8; i++) { const w = wl[i]; if (w) wells[i].set(w[0], w[1], w[2], w[3]); else wells[i].set(0, 0, 0, 1); }
  if (cDirty) { for (let i = 0; i < CN * CN; i++) { cBytes[i * 4] = corr[i] * 255; cBytes[i * 4 + 3] = 255; } cTex.needsUpdate = true; cDirty = false; }
  gridU.pulse.value = stats.t * 2.5;
  // camera: fixed angle, low like the mock-ups, following with a little lead; a small shake on kills at hard efforts
  if (stats.kills > lastKills && e_ > .7) shake = Math.min(.5, shake + .15 * (stats.kills - lastKills)); lastKills = stats.kills; shake *= Math.exp(-(dt || 1 / 60) * 8);
  camAt.lerp(new T.Vector3(H.x + H.vx * .25, 0, H.z + H.vz * .25), 1 - Math.exp(-(dt || 1 / 60) * 2));
  camAt.x = Math.max(-AX + 14, Math.min(AX - 14, camAt.x)); camAt.z = Math.max(-AZ + 6, Math.min(AZ - 4, camAt.z));
  cam.position.set(camAt.x + (Math.random() - .5) * shake, 17, camAt.z + 21 + (Math.random() - .5) * shake); cam.lookAt(camAt.x, 0, camAt.z - 2);
  gridU.camp.value.copy(cam.position);
  bloom.strength = 1.05 + e_ * .45 + (ctl.surge ? .35 : 0);
  composer.render();
}

// ---- HUD and controls
const ZONES = [[.55, 'ZONE 1: EASY'], [.75, 'ZONE 2: STEADY'], [.9, 'ZONE 3: TEMPO'], [1.05, 'ZONE 4: THRESHOLD'], [9, 'ZONE 5: VO2']];
function hud() {
  const w = Math.round(70 + ctl.eff * 330), rel = w / 250;
  $('watts').textContent = w + 'W'; $('zone').textContent = (ZONES.find(z => rel < z[0]) || ZONES[4])[1];
  $('sector').innerHTML = `SECTOR: OUTER PERIMETER · <em>${Math.round(purged() * 100)}% PURGED</em> · ${stats.kills} kills`;
  $('surgeS').textContent = ctl.surge ? 'ACTIVE' : 'READY'; $('surgeB').style.width = ctl.surge ? '100%' : '60%';
  $('dashS').textContent = H.dashCd > 0 ? '…' : 'READY'; $('dashB').style.width = (100 * (1 - H.dashCd / L.dash.cd)) + '%';
}
const effEl = $('eff'); effEl.value = ctl.eff; effEl.oninput = () => { ctl.eff = +effEl.value; };
const setSurge = v => { ctl.surge = v; $('surge').classList.toggle('on', v); }; setSurge(ctl.surge);
$('surge').onclick = () => setSurge(!ctl.surge); $('dash').onclick = () => { ctl.dash = true; };
addEventListener('keydown', e => { if (e.code === 'Space') ctl.dash = true; if (e.key === 'Shift') setSurge(!ctl.surge); if (e.key === 'w') effEl.value = ctl.eff = Math.min(1, ctl.eff + .1); if (e.key === 's') effEl.value = ctl.eff = Math.max(0, ctl.eff - .1); });
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h); composer.setSize(w, h); cam.aspect = w / h; cam.fov = w < h ? 62 : 42; cam.updateProjectionMatrix(); for (const m of lineMats) m.resolution.set(w, h); }
addEventListener('resize', resize); resize();

const DT = 1 / 60;
function sim(s) { for (let i = 0; i < s / DT; i++) step(DT); }
window.__look = { sim, ctl, H, stats: () => ({ ...stats, purged: purged() }) };
spawnPack(); sim(+(q.get('warm') || 0));
const paused = q.get('pause') === '1'; let last = performance.now(), acc = 0;
function frame(now) {
  const dt = Math.min(.1, (now - last) / 1000); last = now;
  if (!paused) { acc += dt; while (acc >= DT) { step(DT); acc -= DT; } }
  draw(paused ? 0 : dt); hud(); window.__lookReady = true; requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
