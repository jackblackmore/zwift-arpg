// Style 1, the Watt Golem: the hero is an armoured construct around a glowing core that your watts power.
// Dark stone, iron plates, light leaking from the seams. Effort brightens the core and seams; Surge turns it white-blue.
import * as T from 'three';
import { ROOM, PILLARS, TORCHES, LOOT, LOOT_COL, TELE, MOBS, canvasTex, blobTex, blob, arcGeo, arcYaw } from './common.js';

const box = (w, h, d, m, x = 0, y = 0, z = 0) => { const o = new T.Mesh(new T.BoxGeometry(w, h, d), m); o.position.set(x, y, z); return o; };

export default {
  id: 'golem', name: '1 Watt Golem',
  blurb: 'The hero is a construct and your watts are its power: the core and armour seams glow brighter with effort, and Surge overloads it. Enemies are cracked stone and crystal. Dark stone with light leaking through.',
  build(env) {
    const { scene } = env;
    scene.background = new T.Color(0x07060a); scene.fog = new T.Fog(0x07060a, 22, 40);
    scene.add(new T.HemisphereLight(0x6a6a90, 0x1a1410, .55));
    const key = new T.DirectionalLight(0xb0b8ff, .35); key.position.set(-6, 14, 8); scene.add(key);
    const coreL = new T.PointLight(0xff9a3a, 1.6, 9, 1.6); scene.add(coreL);
    env.bloom(.9, .5, .55);

    // Floor: worn stone flags drawn into a canvas.
    const floorTex = canvasTex(512, 512, (g, w) => {
      g.fillStyle = '#1b1820'; g.fillRect(0, 0, w, w);
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        const v = 34 + ((x * 7 + y * 13) % 9) * 3; g.fillStyle = `rgb(${v},${v - 3},${v + 6})`;
        g.fillRect(x * 64 + 3, y * 64 + 3, 58, 58);
        g.strokeStyle = '#0c0b10'; g.lineWidth = 1; g.beginPath(); g.moveTo(x * 64 + 10 + (x * y) % 30, y * 64 + 8); g.lineTo(x * 64 + 30, y * 64 + 40); g.stroke();
      }
    }, [ROOM.w / 4, ROOM.d / 4]);
    const floor = new T.Mesh(new T.PlaneGeometry(ROOM.w + 8, ROOM.d + 8), new T.MeshStandardMaterial({ map: floorTex, roughness: .9 }));
    floor.rotation.x = -Math.PI / 2; floor.position.z = ROOM.z0 + ROOM.d / 2; scene.add(floor);

    const stone = new T.MeshStandardMaterial({ color: 0x2a2632, roughness: .85, flatShading: true });
    const stoneDark = new T.MeshStandardMaterial({ color: 0x18161e, roughness: .9, flatShading: true });
    // Walls: blocks with a little jitter, and a door gap glowing from beyond.
    for (let x = -10; x <= 10; x += 1.25) {
      if (Math.abs(x) < ROOM.door.w / 2) continue;
      for (let y = 0; y < 3; y++) scene.add(box(1.2, .95, 1, (x + y) % 2 ? stone : stoneDark, x + (y % 2) * .3, .48 + y, ROOM.z0 - .5));
    }
    for (const sx of [-1, 1]) for (let z = ROOM.z0; z < 5; z += 1.25) scene.add(box(1, 1.4, 1.2, stoneDark, sx * 10.5, .7, z));
    const doorGlow = new T.Mesh(new T.PlaneGeometry(3, 3), new T.MeshBasicMaterial({ color: 0x6a3cff, transparent: true, opacity: .5 }));
    doorGlow.position.set(0, 1.5, ROOM.z0 - .9); scene.add(doorGlow);
    for (const [x, z] of PILLARS) {
      scene.add(box(1.1, .3, 1.1, stoneDark, x, .15, z)); scene.add(box(.8, 3.4, .8, stone, x, 1.9, z));
      const rune = box(.82, .08, .82, new T.MeshBasicMaterial({ color: 0xff8a3a }), x, 1.1, z); scene.add(rune);
    }
    // Braziers instead of torches: glowing coal bowls.
    for (const [x, z] of TORCHES) {
      scene.add(box(.4, .5, .4, stoneDark, x, .25, z));
      const c = new T.Mesh(new T.IcosahedronGeometry(.18, 0), new T.MeshBasicMaterial({ color: 0xff6a20 })); c.position.set(x, .6, z); scene.add(c);
    }
    const tl = new T.PointLight(0xff7a30, .8, 10, 1.5); tl.position.set(0, 2.5, ROOM.z0 + .5); scene.add(tl);

    // ---- the hero: iron plates around a core, seams glowing
    const iron = new T.MeshStandardMaterial({ color: 0x6a6e7c, metalness: .5, roughness: .5, flatShading: true });
    const ironLt = new T.MeshStandardMaterial({ color: 0x9096a8, metalness: .5, roughness: .4, flatShading: true });
    const glow = new T.MeshBasicMaterial({ color: 0xff9a3a });
    const hero = new T.Group(), body = new T.Group(); hero.add(body);
    const plate = (w, h, d, x, y, z, m = iron) => { const p = box(w, h, d, m, x, y, z); body.add(p); return p; };
    plate(.9, .5, .55, 0, .95, 0);                 // waist
    plate(1.1, .55, .62, 0, 1.55, 0, ironLt);       // chest
    plate(.5, .2, .66, 0, 1.25, 0, glow);           // seam band
    const core = new T.Mesh(new T.OctahedronGeometry(.2, 0), glow); core.position.set(0, 1.5, .33); body.add(core);
    // the reactor on its back, so the power shows from behind too
    plate(.7, .8, .3, 0, 1.5, -.42, iron);
    for (const x of [-.18, 0, .18]) plate(.08, .6, .06, x, 1.5, -.58, glow);
    const vent = new T.Mesh(new T.CylinderGeometry(.16, .16, .14, 8), glow); vent.rotation.x = Math.PI / 2; vent.position.set(0, 2.0, -.45); body.add(vent);
    const head = new T.Group(); head.position.set(0, 2.05, 0); body.add(head);
    head.add(box(.5, .42, .5, ironLt)); head.add(box(.36, .06, .06, glow, 0, .02, .26));
    const legs = [-1, 1].map(s => { const l = new T.Group(); l.position.set(s * .25, .75, 0); l.add(box(.32, .72, .36, iron, 0, -.38, 0)); body.add(l); return l; });
    const arm = new T.Group(); arm.position.set(.72, 1.65, 0); body.add(arm);
    arm.add(box(.42, .3, .42, ironLt, 0, 0, 0)); arm.add(box(.28, .6, .28, iron, 0, -.4, 0));
    const blade = new T.Group(); blade.position.set(0, -.7, .1); arm.add(blade);
    blade.add(box(.08, .12, .3, iron)); blade.add(box(.07, 1.5, .12, ironLt, 0, 0, .9).rotateX(Math.PI / 2));
    blade.add(box(.02, 1.5, .03, glow, 0, 0, .9).rotateX(Math.PI / 2).translateZ(.07));
    const lArm = new T.Group(); lArm.position.set(-.72, 1.65, 0); body.add(lArm);
    lArm.add(box(.42, .3, .42, ironLt)); lArm.add(box(.28, .6, .28, iron, 0, -.4, 0)); lArm.add(box(.1, .8, .6, iron, -.15, -.55, .1));
    hero.add(blob(blobTex(), 2)); hero.scale.setScalar(1.15); scene.add(hero);
    const seams = [glow];
    const swing = new T.Mesh(arcGeo(.8, 2.6, 2.4), new T.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: .5, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }));
    swing.position.y = .15; scene.add(swing);

    // ---- enemies: rock golems with violet cracks, crystal archers, a big elite with an affix aura
    const rock = new T.MeshStandardMaterial({ color: 0x4a4048, roughness: 1, flatShading: true });
    const crack = new T.MeshBasicMaterial({ color: 0xb04aff });
    const crystal = new T.MeshStandardMaterial({ color: 0x40e0ff, emissive: 0x106080, roughness: .2, flatShading: true });
    const bt = blobTex();
    function grunt(sc) {
      const g = new T.Group(), b = new T.Group(); g.add(b);
      const ch = new T.Mesh(new T.DodecahedronGeometry(.42, 0), rock); ch.position.y = .7; ch.scale.set(1, 1.1, .9); b.add(ch);
      const hd = new T.Mesh(new T.DodecahedronGeometry(.24, 0), rock); hd.position.set(0, 1.22, .08); b.add(hd);
      const eye = box(.22, .05, .05, crack, 0, 1.24, .3); b.add(eye);
      const c = box(.05, .4, .05, crack, .1, .75, .37); c.rotation.z = .4; b.add(c);
      for (const s of [-1, 1]) { const a = new T.Mesh(new T.DodecahedronGeometry(.2, 0), rock); a.position.set(s * .5, .55, .1); b.add(a); }
      g.add(blob(bt, 1.3)); g.scale.setScalar(sc); return { g, b };
    }
    function archer() {
      const g = new T.Group(), b = new T.Group(); g.add(b);
      const c = new T.Mesh(new T.OctahedronGeometry(.4, 0), crystal); c.scale.set(.7, 1.5, .7); c.position.y = 1.3; b.add(c);
      for (let i = 0; i < 3; i++) { const s = new T.Mesh(new T.TetrahedronGeometry(.15, 0), crystal); s.position.set(Math.cos(i * 2.1) * .55, 1.3, Math.sin(i * 2.1) * .55); b.add(s); }
      g.add(blob(bt, 1.1)); return { g, b };
    }
    function elite() {
      const r = grunt(1.9); const aura = new T.Mesh(new T.RingGeometry(.9, 1.05, 32), new T.MeshBasicMaterial({ color: 0xffd84a, transparent: true, opacity: .7, side: T.DoubleSide }));
      aura.rotation.x = -Math.PI / 2; aura.position.y = .04; r.g.add(aura); r.aura = aura;
      for (const s of [-1, 1]) { const sp = new T.Mesh(new T.ConeGeometry(.08, .45, 5), new T.MeshBasicMaterial({ color: 0xffd84a })); sp.position.set(s * .3, 1.0, -.25); sp.rotation.x = -.6; r.b.add(sp); }
      return r;
    }
    const mobs = MOBS.map(m => { const r = m.kind === 'grunt' ? grunt(m.sc) : m.kind === 'archer' ? archer() : elite(); scene.add(r.g); return { m, ...r }; });

    // ---- loot: a dropped item with a light beam in its rarity colour
    for (const l of LOOT) {
      const c = LOOT_COL[l.r];
      const beam = new T.Mesh(new T.CylinderGeometry(.08, .22, 4, 8, 1, true), new T.MeshBasicMaterial({ color: c, transparent: true, opacity: .45, blending: T.AdditiveBlending, depthWrite: false }));
      beam.position.set(l.x, 2, l.z); scene.add(beam);
      const it = box(.5, .12, .3, new T.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: .4, metalness: .6 }), l.x, .1, l.z); it.rotation.y = 0.7; scene.add(it);
    }

    // ---- the telegraph: a red rune circle that fills
    const tg = new T.Group(); tg.position.set(TELE.x, .04, TELE.z); scene.add(tg);
    const tRing = new T.Mesh(new T.RingGeometry(TELE.r - .1, TELE.r, 48), new T.MeshBasicMaterial({ color: 0xff3030, side: T.DoubleSide }));
    const tFill = new T.Mesh(new T.CircleGeometry(TELE.r, 48), new T.MeshBasicMaterial({ color: 0xff2020, transparent: true, opacity: .35, depthWrite: false }));
    tRing.rotation.x = tFill.rotation.x = -Math.PI / 2; tFill.position.y = -.01; tg.add(tRing, tFill);

    const cCold = new T.Color(0xff6a1a), cHot = new T.Color(0xffd27a), cSurge = new T.Color(0x9ae8ff), tmp = new T.Color();
    return {
      update(st) {
        const h = st.hero, e = st.eff, sw = h.swing;
        hero.position.set(h.x, 0, h.z); hero.rotation.y = h.face;
        body.position.y = Math.abs(Math.sin(st.t * 6)) * .06;
        arm.rotation.x = h.swingOn ? -1.4 + sw / .35 * 2.2 : -.3; arm.rotation.y = h.swingOn ? 1.2 - sw / .35 * 2.4 : 0;
        legs[0].rotation.x = Math.sin(st.t * 6) * .3; legs[1].rotation.x = -legs[0].rotation.x;
        tmp.copy(cCold).lerp(cHot, e); if (st.surge) tmp.lerp(cSurge, .8);
        for (const m of seams) m.color.copy(tmp);
        core.scale.setScalar(1 + e * .6 + Math.sin(st.t * 10) * .08); core.rotation.y = st.t * 3;
        coreL.color.copy(tmp); coreL.intensity = .8 + e * 1.4 + (st.surge ? .5 : 0); coreL.position.set(h.x, 2, h.z + .6);
        env.bloomPass.strength = .6 + e * .5 + (st.surge ? .25 : 0);
        swing.visible = h.swingOn; swing.position.x = h.x; swing.position.z = h.z; swing.rotation.y = arcYaw(h.face) + (sw / .35 - .5) * .6;
        swing.material.color.copy(tmp); swing.material.opacity = .6 * (1 - sw / .35);
        for (const o of mobs) {
          const m = o.m; o.g.position.set(m.x, 0, m.z); o.g.rotation.y = m.face;
          if (m.kind === 'archer') { o.b.position.y = Math.sin(st.t * 2 + m.ph) * .15; o.b.rotation.y = st.t; }
          else { o.b.rotation.z = m.moving ? Math.sin(m.walk) * .12 : 0; o.b.position.y = m.moving ? Math.abs(Math.sin(m.walk)) * .1 : 0; }
          if (o.aura) o.aura.rotation.z = st.t;
        }
        tg.visible = st.tele.on; const f = Math.min(1, st.tele.fill); tFill.scale.setScalar(Math.max(.01, f)); tFill.material.opacity = .25 + f * .35;
      },
    };
  },
};
