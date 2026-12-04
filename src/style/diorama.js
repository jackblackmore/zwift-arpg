// Style 4, Low-poly diorama: flat-coloured, toon-shaded shapes with ink outlines; each room a little tabletop
// piece floating in the dark, lit warm (Bad North, Townscaper). Charming, with a strong sense of place.
import * as T from 'three';
import { ROOM, PILLARS, TORCHES, LOOT, LOOT_COL, TELE, MOBS, blobTex, blob, arcGeo, arcYaw } from './common.js';

const grad = (() => { const d = new Uint8Array([90, 170, 255]); const t = new T.DataTexture(d, 3, 1, T.LuminanceFormat); t.minFilter = t.magFilter = T.NearestFilter; t.needsUpdate = true; return t; })();
const mats = new Map();
const toonM = c => { if (!mats.has(c)) mats.set(c, new T.MeshToonMaterial({ color: c, gradientMap: grad })); return mats.get(c); };
const INK = new T.MeshBasicMaterial({ color: 0x1a1020, side: T.BackSide });
// A toon mesh with an inverted-hull outline.
function tm(geo, c, x = 0, y = 0, z = 0, ink = .045) {
  const g = new T.Group(), m = new T.Mesh(geo, toonM(c)); g.add(m);
  if (ink) { const o = new T.Mesh(geo, INK); o.scale.setScalar(1 + ink / Math.max(.2, geo.boundingSphere ? geo.boundingSphere.radius : (geo.computeBoundingSphere(), geo.boundingSphere.radius))); g.add(o); }
  g.position.set(x, y, z); return g;
}
const ico = (r, d = 0) => new T.IcosahedronGeometry(r, d);

export default {
  id: 'diorama', name: '4 Diorama',
  blurb: 'Low-poly, toon-shaded shapes with ink outlines; each room a little tabletop piece floating in the dark, lit warm (Bad North, Townscaper). Charming, with a strong sense of place. Characters are the hardest part.',
  build(env) {
    const { scene } = env;
    scene.background = new T.Color(0x241a30);
    scene.add(new T.HemisphereLight(0xffe0c0, 0x402850, .35));
    const sun = new T.DirectionalLight(0xffd0a0, .6); sun.position.set(-8, 14, 6); scene.add(sun);

    // The slab: grass-edged flagstones on a block of earth with strata showing on the cut sides.
    const z0 = ROOM.z0, d = ROOM.d, cz = z0 + d / 2;
    const strata = [[0x6a4a3a, .5], [0x54382c, .7], [0x3e2a24, 1.2]];
    let y = 0; for (const [c, h] of strata) { scene.add(tm(new T.BoxGeometry(ROOM.w + 1, h, d + 1, 1, 1, 1), c, 0, -y - h / 2, cz, 0)); y += h; }
    for (let x = -10; x < 10; x += 1) for (let z = z0; z < z0 + d; z += 1) {
      const c = ((x * 3 + z * 7) & 3) === 0 ? 0x8a8278 : ((x + z) & 1) ? 0x9a9284 : 0xa49a8a;
      const s = new T.Mesh(new T.BoxGeometry(.94, .1, .94), toonM(c)); s.position.set(x + .5, .05, z + .5); s.rotation.y = ((x * z) % 5) * .02; scene.add(s);
    }
    for (let i = 0; i < 60; i++) { // grass tufts round the edge
      const a = i * 2.399, ex = Math.cos(a) > 0 ? 1 : -1, x = (i % 2) ? ex * (9.7 - (i % 5) * .1) : -10 + (i * 7.3) % 20, z = (i % 2) ? z0 + (i * 3.7) % d : z0 + d - .3 - (i % 3) * .15;
      scene.add(tm(new T.ConeGeometry(.12, .35, 4), 0x6ab04a, x, .2, z, 0));
    }
    // Back wall with crenellations and an arched door; low side walls so the room reads as a piece.
    for (let x = -10; x <= 10; x += 2) {
      if (Math.abs(x) < 2) continue;
      scene.add(tm(new T.BoxGeometry(2, 2.6, 1), 0x9a8aa8, x, 1.3, z0 - .3));
      scene.add(tm(new T.BoxGeometry(.8, .5, 1), 0x8a7a98, x - .5, 2.85, z0 - .3));
    }
    scene.add(tm(new T.BoxGeometry(3.2, .6, 1), 0x8a7a98, 0, 2.6, z0 - .3));
    for (const sx of [-1, 1]) for (let z = z0 + .5; z < z0 + d; z += 2) scene.add(tm(new T.BoxGeometry(.8, .9, 2), 0x9a8aa8, sx * 10.1, .45, z + .5));
    for (const [x, z] of PILLARS) { scene.add(tm(new T.CylinderGeometry(.45, .55, 3, 6), 0xd8ccbc, x, 1.5, z)); scene.add(tm(new T.BoxGeometry(1.2, .3, 1.2), 0xb8ac9c, x, 3.1, z)); }
    for (const [x, z] of TORCHES) { scene.add(tm(new T.CylinderGeometry(.06, .06, 1.2, 5), 0x6a4a30, x, .6, z, 0)); scene.add(tm(new T.ConeGeometry(.16, .4, 5), 0xffb030, x, 1.35, z, 0)); }
    const banner = tm(new T.BoxGeometry(1, 1.6, .05), 0xc84040, -5, 1.6, z0 + .25); scene.add(banner); scene.add(tm(new T.BoxGeometry(1, 1.6, .05), 0x4060c8, 5, 1.6, z0 + .25));
    const warm = new T.PointLight(0xffa860, .9, 14, 1.5); warm.position.set(0, 3, -3); scene.add(warm);

    // Hero: a stout knight with a plumed helm and a cape
    const hero = new T.Group(), body = new T.Group(); hero.add(body); scene.add(hero);
    body.add(tm(new T.CylinderGeometry(.38, .46, .8, 7), 0x8aa0c0, 0, .75, 0));
    body.add(tm(new T.CylinderGeometry(.47, .47, .14, 7), 0x6a4a30, 0, .55, 0, 0));
    const head = new T.Group(); head.position.y = 1.4; body.add(head);
    head.add(tm(ico(.34, 1), 0xb8c8e0)); head.add(tm(new T.BoxGeometry(.4, .07, .1), 0x1a1020, 0, 0, .3, 0));
    head.add(tm(new T.ConeGeometry(.12, .5, 5), 0xd84040, 0, .42, -.08));
    const cape = tm(new T.BoxGeometry(.7, .9, .06), 0xc83a40, 0, .75, -.42); cape.rotation.x = .15; body.add(cape);
    const legs = [-1, 1].map(s => { const g = new T.Group(); g.position.set(s * .18, .4, 0); g.add(tm(new T.BoxGeometry(.2, .4, .24), 0x4a5068, 0, -.2, 0)); body.add(g); return g; });
    const arm = new T.Group(); arm.position.set(.5, 1.0, 0); body.add(arm); arm.add(tm(ico(.14), 0x8aa0c0));
    const sw = tm(new T.BoxGeometry(.08, 1.1, .18), 0xe8ecf4, 0, .6, 0); arm.add(sw); arm.add(tm(new T.BoxGeometry(.36, .07, .1), 0xe8b830, 0, .05, 0));
    const shield = tm(new T.CylinderGeometry(.36, .36, .08, 6), 0xd8a030, -.55, .95, .1); shield.rotation.z = Math.PI / 2; shield.rotation.y = .3; body.add(shield);
    hero.add(blob(blobTex(), 1.6)); hero.scale.setScalar(1.15);
    const swing = new T.Mesh(arcGeo(.8, 2.2, 2.2), new T.MeshBasicMaterial({ color: 0xfff4d0, transparent: true, opacity: .6, depthWrite: false, side: T.DoubleSide })); swing.position.y = .4; scene.add(swing);

    // Enemies: round horned imps, mushroom-capped archers, a crowned brute elite
    const bt = blobTex();
    function imp(c, s = 1) {
      const g = new T.Group(), b = new T.Group(); g.add(b);
      b.add(tm(ico(.38, 1), c, 0, .45, 0));
      for (const sx of [-1, 1]) { const h = tm(new T.ConeGeometry(.08, .3, 4), 0xf0e0c0, sx * .2, .85, 0); h.rotation.z = -sx * .4; b.add(h); b.add(tm(ico(.08, 1), 0xffffff, sx * .13, .55, .32, 0)); b.add(tm(ico(.04), 0x1a1020, sx * .13, .55, .39, 0)); }
      g.add(blob(bt, 1)); g.scale.setScalar(s); return { g, b };
    }
    function shroom() {
      const g = new T.Group(), b = new T.Group(); g.add(b);
      b.add(tm(new T.CylinderGeometry(.18, .24, .6, 6), 0xf0e4d0, 0, .3, 0)); b.add(tm(new T.ConeGeometry(.5, .45, 7), 0x8a4ac0, 0, .78, 0));
      b.add(tm(new T.BoxGeometry(.06, .7, .06), 0x6a4a30, .3, .4, .1, 0)); g.add(blob(bt, 1)); return { g, b };
    }
    const mobs = MOBS.map((m, i) => {
      const r = m.kind === 'grunt' ? imp([0xe05a4a, 0xd8704a, 0xc84a5a][i % 3], m.sc) : m.kind === 'archer' ? shroom() : imp(0x5a3a7a, 2.1);
      if (m.kind === 'elite') { const cr = tm(new T.CylinderGeometry(.22, .18, .14, 5), 0xffd040, 0, .95, 0); r.b.add(cr); }
      scene.add(r.g); return { m, ...r };
    });

    // Loot: a chunky item with a soft coloured beam
    for (const l of LOOT) {
      const c = LOOT_COL[l.r]; scene.add(tm(new T.OctahedronGeometry(.22), c, l.x, .35, l.z));
      const b = new T.Mesh(new T.CylinderGeometry(.18, .18, 3, 6, 1, true), new T.MeshBasicMaterial({ color: c, transparent: true, opacity: .35, depthWrite: false })); b.position.set(l.x, 1.5, l.z); scene.add(b);
    }
    // Telegraph: a cracked red circle on the flagstones
    const tg = new T.Group(); tg.position.set(TELE.x, .12, TELE.z); scene.add(tg);
    const ring = new T.Mesh(new T.RingGeometry(TELE.r - .12, TELE.r, 7), new T.MeshBasicMaterial({ color: 0xe02020, side: T.DoubleSide })); ring.rotation.x = -Math.PI / 2; tg.add(ring);
    const fill = new T.Mesh(new T.CircleGeometry(TELE.r, 7), new T.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: .4, depthWrite: false })); fill.rotation.x = -Math.PI / 2; tg.add(fill);

    return {
      update(st) {
        const h = st.hero, s = h.swing, e = st.eff;
        hero.position.set(h.x, 0, h.z); hero.rotation.y = h.face; body.position.y = Math.abs(Math.sin(st.t * 7)) * .06;
        legs[0].rotation.x = Math.sin(st.t * 7) * .5; legs[1].rotation.x = -legs[0].rotation.x; cape.rotation.x = .15 + e * .5 + Math.sin(st.t * 9) * .06;
        arm.rotation.x = h.swingOn ? .6 + s / .35 * .6 : .4; arm.rotation.z = h.swingOn ? -1.4 + s / .35 * 2.6 : -.3;
        swing.visible = h.swingOn; swing.position.x = h.x; swing.position.z = h.z; swing.rotation.y = arcYaw(h.face) + (s / .35 - .5) * .8;
        swing.material.color.setHex(st.surge ? 0x9ae0ff : 0xfff4d0); swing.material.opacity = (.4 + e * .3) * (1 - s / .35);
        for (const o of mobs) {
          const m = o.m; o.g.position.set(m.x, 0, m.z); o.g.rotation.y = m.face;
          o.b.position.y = m.moving ? Math.abs(Math.sin(m.walk)) * .15 : 0; o.b.rotation.z = m.moving ? Math.sin(m.walk) * .15 : 0;
        }
        tg.visible = st.tele.on; fill.scale.setScalar(Math.max(.01, Math.min(1, st.tele.fill)));
      },
    };
  },
};
