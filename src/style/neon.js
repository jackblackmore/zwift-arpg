// Style 2, Neon vector: glowing shapes on black, heavy bloom. The clearest to read with hundreds of enemies,
// the cheapest to draw. Effort makes the hero brighter and leaves a longer trail; Surge goes white.
import * as T from 'three';
import { ROOM, PILLARS, LOOT, LOOT_COL, TELE, MOBS, arcGeo, arcYaw } from './common.js';

const basic = (c, o = 1) => new T.MeshBasicMaterial({ color: c, transparent: o < 1, opacity: o, side: T.DoubleSide, depthWrite: o >= 1 });
// A shape drawn as a glowing outline: a flat tube along its edges, plus a faint fill.
function outline(pts, col, w = .06, fill = .12) {
  const g = new T.Group(), sh = new T.Shape(pts.map(([x, z]) => new T.Vector2(x, z)));
  if (fill) { const f = new T.Mesh(new T.ShapeGeometry(sh), basic(col, fill)); f.rotation.x = Math.PI / 2; g.add(f); }
  for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % pts.length], l = Math.hypot(x1 - x0, z1 - z0);
    const s = new T.Mesh(new T.BoxGeometry(w, w, l + w), basic(col)); s.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2); s.rotation.y = Math.atan2(x1 - x0, z1 - z0); g.add(s);
  }
  return g;
}
const poly = (n, r, rot = 0) => Array.from({ length: n }, (_, i) => [Math.cos(rot + i / n * 6.283) * r, Math.sin(rot + i / n * 6.283) * r]);

export default {
  id: 'neon', name: '2 Neon',
  blurb: 'Glowing vector shapes on black (Geometry Wars or Tron). The clearest to read and the cheapest to draw, and it suits a virtual ride, but it loses most of the dungeon fantasy and loot glamour.',
  build(env) {
    const { scene } = env;
    scene.background = new T.Color(0x000004);
    env.bloom(1.6, .6, .05);

    // Floor grid and the room's outline, raised a little in the walls' place.
    const grid = new T.GridHelper(40, 40, 0x0b2a4a, 0x0b2a4a); grid.position.z = -2; scene.add(grid);
    const z0 = ROOM.z0, z1 = ROOM.z0 + ROOM.d, hw = ROOM.w / 2, dw = ROOM.door.w / 2;
    const wall = (x0, za, x1, zb) => { for (const y of [0, .9]) { const l = Math.hypot(x1 - x0, zb - za), s = new T.Mesh(new T.BoxGeometry(.06, .06, l), basic(0x1a6cff)); s.position.set((x0 + x1) / 2, y + .03, (za + zb) / 2); s.rotation.y = Math.atan2(x1 - x0, zb - za); scene.add(s); } };
    wall(-hw, z0, -dw, z0); wall(dw, z0, hw, z0); wall(-hw, z0, -hw, z1); wall(hw, z0, hw, z1);
    const door = outline([[-dw, 0], [dw, 0], [dw, .15], [-dw, .15]], 0xc040ff, .08, .5); door.position.set(0, .02, z0); scene.add(door);
    for (const [x, z] of PILLARS) { const p = outline(poly(4, .6, .785), 0x1a6cff, .05, .25); p.position.set(x, .02, z); scene.add(p); const p2 = p.clone(); p2.position.y = .9; scene.add(p2); }

    // Hero: a cyan chevron with a bright core, and an arc that trails its swing.
    const hero = new T.Group(); scene.add(hero);
    const heroCol = 0x30f0ff;
    const ch = outline([[0, .8], [.55, -.5], [0, -.2], [-.55, -.5]], heroCol, .08, .35); ch.position.y = .1; hero.add(ch);
    const core = new T.Mesh(new T.OctahedronGeometry(.18, 0), basic(0xffffff)); core.position.y = .35; hero.add(core);
    const ring = outline(poly(24, .9), heroCol, .03, 0); ring.position.y = .05; hero.add(ring);
    const swings = [0, 1, 2].map(i => { const s = new T.Mesh(arcGeo(1, 2.4, 2.4), basic(heroCol, .4 - i * .12)); s.material.blending = T.AdditiveBlending; s.position.y = .1 + i * .01; scene.add(s); return s; });

    // Enemies: magenta darts, yellow diamonds that shoot, an orange hexagon elite with an orbiting shield.
    const mk = m => {
      const g = new T.Group();
      if (m.kind === 'grunt') g.add(outline([[0, .45], [.32, -.3], [-.32, -.3]], 0xff2a9a, .06, .25));
      else if (m.kind === 'archer') { g.add(outline([[0, .45], [.28, 0], [0, -.45], [-.28, 0]], 0xffe030, .06, .25)); }
      else { g.add(outline(poly(6, .9), 0xff7a10, .09, .3)); g.add(outline(poly(6, .5, .5), 0xffd040, .05, .5)); }
      g.position.y = .15; g.scale.setScalar(m.sc * (m.kind === 'grunt' ? 1.15 : 1)); scene.add(g); return { m, g };
    };
    const mobs = MOBS.map(mk);
    // archer shots: little yellow dashes flying at the hero
    const shots = MOBS.filter(m => m.kind === 'archer').map(m => { const s = new T.Mesh(new T.BoxGeometry(.08, .08, .5), basic(0xfff070)); scene.add(s); return { m, s }; });

    // Loot: rarity-coloured rotating squares with a vertical line of light.
    const loot = LOOT.map(l => {
      const g = new T.Group(); g.position.set(l.x, .1, l.z); scene.add(g);
      g.add(outline(poly(4, .3, .785), LOOT_COL[l.r], .06, .6));
      const b = new T.Mesh(new T.BoxGeometry(.04, 3, .04), basic(LOOT_COL[l.r], .6)); b.position.y = 1.5; g.add(b); return g;
    });

    // Telegraph: a red ring with a filling disc and a warning triangle.
    const tg = new T.Group(); tg.position.set(TELE.x, .05, TELE.z); scene.add(tg);
    tg.add(outline(poly(48, TELE.r), 0xff2020, .06, 0));
    const tFill = new T.Mesh(new T.CircleGeometry(TELE.r, 48), basic(0xff1010, .3)); tFill.rotation.x = -Math.PI / 2; tg.add(tFill);

    const cBase = new T.Color(heroCol), cSurge = new T.Color(0xffffff), tmp = new T.Color(), v = new T.Vector3();
    return {
      update(st) {
        const h = st.hero, e = st.eff, sw = h.swing;
        hero.position.set(h.x, 0, h.z); hero.rotation.y = h.face; core.rotation.y = st.t * 4; core.scale.setScalar(1 + e);
        ring.rotation.y = st.t * (1 + e * 3); ring.scale.setScalar(1 + Math.sin(st.t * 8) * .04);
        tmp.copy(cBase).lerp(cSurge, st.surge ? .7 : e * .25);
        env.bloomPass.strength = 1.2 + e * .8 + (st.surge ? .8 : 0);
        swings.forEach((s, i) => {
          const p = sw / .35 - i * .12 * (.5 + e);
          s.visible = h.swingOn && p > 0; s.position.x = h.x; s.position.z = h.z; s.rotation.y = arcYaw(h.face) + (p - .5) * 1.4; s.material.color.copy(tmp);
        });
        for (const o of mobs) {
          const m = o.m; o.g.position.x = m.x; o.g.position.z = m.z;
          o.g.rotation.y = m.kind === 'elite' ? st.t * .8 : m.face + (m.moving ? Math.sin(m.walk) * .25 : 0);
          if (m.kind === 'archer') o.g.rotation.y = st.t * 2 + m.ph;
        }
        for (const s of shots) {
          const k = (st.t * .7 + s.m.ph) % 1; v.set(s.m.x, .3, s.m.z).lerp(new T.Vector3(h.x, .3, h.z), k);
          s.s.position.copy(v); s.s.rotation.y = Math.atan2(h.x - s.m.x, h.z - s.m.z); s.s.visible = k < .85;
        }
        loot.forEach((g, i) => { g.children[0].rotation.y = st.t * 1.5 + i; });
        tg.visible = st.tele.on; const f = Math.min(1, st.tele.fill); tFill.scale.setScalar(Math.max(.01, f));
      },
    };
  },
};
