// Style 3, Voxel: chunky voxel models written as data in code. Variants are nearly free (palette swaps for
// regions, rarities and elite affixes). Characters are rigid parts animated in code.
import * as T from 'three';
import { ROOM, PILLARS, TORCHES, LOOT, LOOT_COL, TELE, MOBS, blobTex, blob, arcGeo, arcYaw } from './common.js';

const VS = .1; // world size of one voxel
// A voxel model: fill boxes, then build one mesh of only the faces that show, with per-voxel colour and a little shade noise.
class Vox {
  constructor() { this.m = new Map(); }
  box(x0, y0, z0, x1, y1, z1, c) { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) this.m.set(`${x},${y},${z}`, c); return this; }
  del(x0, y0, z0, x1, y1, z1) { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) this.m.delete(`${x},${y},${z}`); return this; }
  geo(ox = 0, oy = 0, oz = 0) {
    const P = [], C = [], N = [], col = new T.Color();
    const F = [[1, 0, 0, [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]], .8], [-1, 0, 0, [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]], .8],
      [0, 1, 0, [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], 1], [0, -1, 0, [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], .5],
      [0, 0, 1, [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]], .9], [0, 0, -1, [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]], .7]];
    for (const [k, c] of this.m) {
      const [x, y, z] = k.split(',').map(Number), n = ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & 7;
      for (const [dx, dy, dz, q, sh] of F) {
        if (this.m.has(`${x + dx},${y + dy},${z + dz}`)) continue;
        col.setHex(c).multiplyScalar(sh * (.92 + n * .022));
        const v = q.map(([a, b, d]) => [(x + a - ox) * VS, (y + b - oy) * VS, (z + d - oz) * VS]);
        for (const i of [0, 1, 2, 0, 2, 3]) { P.push(...v[i]); C.push(col.r, col.g, col.b); N.push(dx, dy, dz); }
      }
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('color', new T.Float32BufferAttribute(C, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(N, 3));
    return g;
  }
}
const MAT = new T.MeshLambertMaterial({ vertexColors: true });
const mesh = (v, ox, oy, oz) => new T.Mesh(v.geo(ox, oy, oz), MAT);

// ---- models (x across, y up, z forward; the origin is passed as the pivot)
const STEEL = 0xb8c0cc, STEEL_D = 0x6a7280, GOLD = 0xe8b830, RED = 0xc8283a, SKIN = 0xf0b890, DARK = 0x202028;
function knight() {
  const body = new Vox().box(0, 0, 0, 7, 7, 5, STEEL).box(1, 2, 6, 6, 5, 6, RED).box(3, 3, 6, 4, 4, 6, GOLD).box(0, 0, 0, 7, 0, 5, STEEL_D);
  const head = new Vox().box(0, 0, 0, 5, 5, 5, STEEL).box(1, 2, 6, 4, 2, 6, DARK).box(2, 6, 1, 3, 8, 4, RED).box(0, 0, 0, 5, 0, 5, STEEL_D);
  const leg = new Vox().box(0, 0, 0, 2, 5, 2, STEEL_D).box(0, 0, 0, 2, 1, 3, DARK);
  const arm = new Vox().box(0, 0, 0, 2, 5, 2, STEEL).box(0, 4, 0, 2, 6, 2, GOLD);
  const sword = new Vox().box(0, 0, 0, 0, 3, 0, 0x6a4020).box(-1, 4, 0, 1, 4, 0, GOLD).box(0, 5, 0, 0, 17, 0, 0xe8f0ff).box(0, 5, 1, 0, 16, 1, 0xa8b8d0);
  const shield = new Vox().box(0, 0, 0, 0, 8, 6, RED).box(1, 0, 0, 1, 8, 6, GOLD).box(0, 3, 2, 0, 5, 4, GOLD).del(0, 0, 0, 1, 0, 0).del(0, 0, 6, 1, 0, 6);
  return { body, head, leg, arm, sword, shield };
}
function slime(c) { return new Vox().box(0, 0, 0, 7, 4, 7, c).box(1, 5, 1, 6, 5, 6, c).box(2, 6, 2, 5, 6, 5, c).box(2, 3, 8, 2, 4, 8, 0xffffff).box(5, 3, 8, 5, 4, 8, 0xffffff).box(2, 3, 8, 2, 3, 8, DARK).box(5, 3, 8, 5, 3, 8, DARK); }
function goblin() {
  return new Vox().box(1, 0, 1, 2, 3, 2, 0x5a3a20).box(4, 0, 1, 5, 3, 2, 0x5a3a20).box(0, 4, 0, 6, 9, 3, 0x6a5030).box(1, 10, 0, 5, 14, 4, 0x70b040).box(-1, 12, 1, 0, 13, 2, 0x70b040).box(6, 12, 1, 7, 13, 2, 0x70b040)
    .box(2, 12, 5, 2, 12, 5, 0xffe040).box(4, 12, 5, 4, 12, 5, 0xffe040).box(1, 15, 0, 5, 15, 4, 0x3a2a18).box(7, 4, 2, 7, 14, 2, 0x8a5a30);
}
function ogre() {
  return new Vox().box(0, 0, 0, 3, 6, 3, 0x6a4a6a).box(6, 0, 0, 9, 6, 3, 0x6a4a6a).box(-1, 7, -1, 10, 16, 5, 0x9a6aa0).box(0, 9, 6, 9, 12, 6, 0x5a3a20)
    .box(2, 17, 0, 7, 21, 5, 0x9a6aa0).box(3, 19, 6, 3, 19, 6, 0xffe040).box(6, 19, 6, 6, 19, 6, 0xffe040).box(1, 22, 2, 1, 24, 2, 0xf0e8d0).box(8, 22, 2, 8, 24, 2, 0xf0e8d0)
    .box(-4, 8, 1, -2, 16, 3, 0x9a6aa0).box(11, 8, 1, 13, 16, 3, 0x9a6aa0).box(11, 0, 1, 13, 7, 3, 0x7a5030).box(10, -1, 0, 14, 1, 4, 0x505058);
}

export default {
  id: 'voxel', name: '3 Voxel',
  blurb: 'Chunky voxel models written as data, so variants are nearly free: palette swaps for regions, rarities and elite affixes. Characters are rigid parts animated in code. Bright and toy-like.',
  build(env) {
    const { scene } = env;
    scene.background = new T.Color(0x1a1622); scene.fog = new T.Fog(0x1a1622, 22, 40);
    scene.add(new T.HemisphereLight(0xfff0e0, 0x403050, .75));
    const sun = new T.DirectionalLight(0xffe8c8, .55); sun.position.set(-5, 12, 7); scene.add(sun);

    // Floor: chunky tiles at slightly different heights; walls of stacked bricks.
    const fl = new Vox();
    for (let tx = -11; tx < 11; tx++) for (let tz = Math.floor(ROOM.z0); tz < 7; tz++) {
      const h = ((tx * 7 + tz * 3) & 3) === 0 ? 1 : 0, c = [0x5a5468, 0x625c70, 0x56506a][(tx * 5 + tz * 11) & 1 ? 0 : ((tx + tz) & 1) + 1];
      fl.box(tx * 10, -2, tz * 10, tx * 10 + 9, h - 1, tz * 10 + 9, c);
    }
    const floor = mesh(fl, 0, 0, 0); scene.add(floor);
    const wl = new Vox(), zw = Math.floor(ROOM.z0 * 10) - 10;
    for (let x = -100; x < 100; x += 6) for (let y = 0; y < 30; y += 5) { if (Math.abs(x + 3) < 15) continue; wl.box(x + (y % 10 ? 3 : 0), y, zw, x + (y % 10 ? 8 : 5), y + 4, zw + 9, ((x + y) & 8) ? 0x7a7088 : 0x6a6078); }
    for (const sx of [-1, 1]) wl.box(sx > 0 ? 100 : -110, 0, zw, sx > 0 ? 109 : -101, 12, 70, 0x6a6078);
    scene.add(mesh(wl, 0, 0, 0));
    for (const [x, z] of PILLARS) { const p = mesh(new Vox().box(0, 0, 0, 7, 32, 7, 0x8a8098).box(-1, 0, -1, 8, 3, 8, 0x6a6078).box(-1, 29, -1, 8, 32, 8, 0x6a6078), 3.5, 0, 3.5); p.position.set(x, 0, z); scene.add(p); }
    for (const [x, z] of TORCHES) { const t = mesh(new Vox().box(0, 0, 0, 1, 6, 1, 0x6a4020).box(-1, 7, -1, 2, 9, 2, 0xff8020).box(0, 10, 0, 1, 11, 1, 0xffe060), .5, 0, .5); t.position.set(x, 1, z); scene.add(t); }
    const warm = new T.PointLight(0xffa050, 1, 14, 1.5); warm.position.set(0, 3, -4); scene.add(warm);

    // Hero
    const K = knight(), hero = new T.Group(), body = new T.Group(); hero.add(body); scene.add(hero);
    const torso = mesh(K.body, 4, 0, 3); torso.position.y = .6; body.add(torso);
    const head = mesh(K.head, 3, 0, 3); head.position.y = 1.4; body.add(head);
    const legs = [-1, 1].map(s => { const g = new T.Group(); g.position.set(s * .22, .6, 0); const l = mesh(K.leg, 1.5, 6, 1.5); g.add(l); body.add(g); return g; });
    const armR = new T.Group(); armR.position.set(.55, 1.3, 0); body.add(armR); armR.add(mesh(K.arm, 1.5, 6, 1.5));
    const sword = mesh(K.sword, 0, 0, 0); sword.position.set(0, -.65, .05); sword.rotation.x = Math.PI / 2; armR.add(sword);
    const armL = new T.Group(); armL.position.set(-.55, 1.3, 0); body.add(armL); armL.add(mesh(K.arm, 1.5, 6, 1.5));
    const sh = mesh(K.shield, 0, 4, 3); sh.position.set(-.25, -.4, .15); armL.add(sh);
    hero.add(blob(blobTex(), 1.6));
    const swing = new T.Mesh(arcGeo(.7, 2.3, 2.4, 8), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .55, depthWrite: false, side: T.DoubleSide }));
    swing.position.y = .5; scene.add(swing);

    // Enemies: slimes (the region's palette), goblin archers, an ogre elite in rare colours
    const slimeG = [0x40c060, 0x50d070, 0x38a858].map(c => slime(c).geo(3.5, 0, 3.5)), gobG = goblin().geo(3, 0, 2), ogreG = ogre().geo(4.5, 0, 2.5);
    const bt = blobTex();
    const mobs = MOBS.map((m, i) => {
      const g = new T.Group(), b = new T.Mesh(m.kind === 'grunt' ? slimeG[i % 3] : m.kind === 'archer' ? gobG : ogreG, MAT); g.add(b);
      g.add(blob(bt, m.kind === 'elite' ? 2.6 : 1.1)); g.scale.setScalar(m.kind === 'elite' ? 1.3 : m.sc); scene.add(g);
      if (m.kind === 'elite') { const r = new T.Mesh(new T.RingGeometry(1.4, 1.6, 6), new T.MeshBasicMaterial({ color: 0xffd040, side: T.DoubleSide })); r.rotation.x = -Math.PI / 2; r.position.y = .1; g.add(r); }
      return { m, g, b };
    });

    // Loot: little voxel items with a column of floating cubes in the rarity colour
    const sparks = [];
    for (const l of LOOT) {
      const c = LOOT_COL[l.r], it = mesh(new Vox().box(0, 0, 0, 5, 1, 3, c).box(1, 2, 1, 4, 2, 2, 0xffffff), 2.5, 0, 1.5); it.position.set(l.x, .1, l.z); scene.add(it);
      for (let i = 0; i < 6; i++) { const s = new T.Mesh(new T.BoxGeometry(.12, .12, .12), new T.MeshBasicMaterial({ color: c })); s.position.set(l.x, 0, l.z); scene.add(s); sparks.push({ s, i, l }); }
    }

    // Telegraph: a red square of floor tiles lighting up from the middle (voxel-styled)
    const tg = new T.Group(); tg.position.set(TELE.x, .12, TELE.z); scene.add(tg);
    const tiles = [];
    for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) { const d = Math.hypot(x, z) * .4; if (d > TELE.r) continue; const t = new T.Mesh(new T.BoxGeometry(.38, .04, .38), new T.MeshBasicMaterial({ color: 0xff2020, transparent: true, opacity: .25 })); t.position.set(x * .4, 0, z * .4); tg.add(t); tiles.push({ t, d }); }

    return {
      update(st) {
        const h = st.hero, sw = h.swing, e = st.eff;
        hero.position.set(h.x, 0, h.z); hero.rotation.y = h.face; body.position.y = Math.abs(Math.sin(st.t * 7)) * .05;
        legs[0].rotation.x = Math.sin(st.t * 7) * .4; legs[1].rotation.x = -legs[0].rotation.x;
        armR.rotation.x = h.swingOn ? -1.5 + sw / .35 * .8 : -.4; armR.rotation.z = h.swingOn ? -1 + sw / .35 * 2 : 0; armL.rotation.x = -.6;
        swing.visible = h.swingOn; swing.position.x = h.x; swing.position.z = h.z; swing.rotation.y = arcYaw(h.face) + (sw / .35 - .5) * .8;
        swing.material.color.setHex(st.surge ? 0x80e0ff : 0xffffff); swing.material.opacity = (.35 + e * .3) * (1 - sw / .35);
        for (const o of mobs) {
          const m = o.m; o.g.position.set(m.x, 0, m.z); o.g.rotation.y = m.face;
          if (m.kind === 'grunt') { const k = Math.abs(Math.sin(m.walk * .6)); o.b.scale.set(1 + (1 - k) * .15, .85 + k * .3, 1 + (1 - k) * .15); o.b.position.y = m.moving ? k * .3 : 0; }
          else o.b.rotation.z = m.moving ? Math.sin(m.walk) * .08 : 0;
        }
        for (const p of sparks) { const k = (st.t * .5 + p.i / 6) % 1; p.s.position.y = .3 + k * 2.4; p.s.rotation.y = st.t + p.i; p.s.scale.setScalar(1 - k); }
        tg.visible = st.tele.on; const f = Math.min(1, st.tele.fill) * TELE.r;
        for (const { t, d } of tiles) t.material.opacity = d <= f ? .75 : .2;
      },
    };
  },
};
