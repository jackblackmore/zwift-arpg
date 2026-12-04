// Style 5, Papercraft: flat cardboard cut-outs on little stands, drawn in code (canvas) with ink lines and
// hatching, on a paper floor with crayon marks. Distinctive and cheap; it animates by rocking, hopping and flipping.
import * as T from 'three';
import { ROOM, PILLARS, TORCHES, LOOT, LOOT_COL, TELE, MOBS, canvasTex, arcYaw } from './common.js';

const INK = '#2a1e1a';
// A figure is a list of parts in a 100 x 100 box (y down). Drawn twice: a fat white pass (the cut-out's paper margin), then colour and ink.
function drawParts(g, parts, k) {
  const path = p => {
    g.beginPath();
    if (p.e) g.ellipse(p.e[0] * k, p.e[1] * k, p.e[2] * k, p.e[3] * k, 0, 0, 6.3);
    else { p.p.forEach(([x, y], i) => i ? g.lineTo(x * k, y * k) : g.moveTo(x * k, y * k)); g.closePath(); }
  };
  g.lineJoin = 'round';
  for (const p of parts) { path(p); g.strokeStyle = g.fillStyle = '#fbf6ea'; g.lineWidth = 9 * k / 4; g.fill(); g.stroke(); }
  for (const p of parts) {
    path(p); g.fillStyle = p.c; g.fill();
    if (p.h) { g.save(); g.clip(); g.strokeStyle = 'rgba(40,20,20,.35)'; g.lineWidth = k * .6; for (let i = -100; i < 100; i += 4) { g.beginPath(); g.moveTo((i) * k, 0); g.lineTo((i + 60) * k, 100 * k); g.stroke(); } g.restore(); }
    path(p); g.strokeStyle = INK; g.lineWidth = 2.2 * k / 4 * 2; g.stroke();
  }
}
const FIG = {
  knight: [
    { p: [[44, 62], [56, 62], [58, 92], [42, 92]], c: '#4a5068' },
    { p: [[30, 34], [70, 34], [66, 66], [34, 66]], c: '#9ab0d0', h: 1 },
    { p: [[24, 30], [36, 30], [30, 78], [12, 74], [14, 44]], c: '#d8a030' },
    { p: [[74, 8], [80, 8], [80, 50], [74, 50]], c: '#f0f2f8' }, { p: [[68, 48], [86, 48], [86, 53], [68, 53]], c: '#e8b830' },
    { e: [50, 22, 14, 14], c: '#b8c8e0', h: 1 }, { p: [[40, 21], [60, 21], [60, 25], [40, 25]], c: INK }, { p: [[48, 2], [56, 4], [52, 12]], c: '#d84040' },
  ],
  grunt: [
    { e: [50, 64, 30, 26], c: '#6ab04a', h: 1 }, { p: [[22, 44], [10, 30], [30, 46]], c: '#6ab04a' }, { p: [[78, 44], [90, 30], [70, 46]], c: '#6ab04a' },
    { e: [40, 58, 6, 7], c: '#fff' }, { e: [60, 58, 6, 7], c: '#fff' }, { e: [41, 59, 2.5, 3], c: INK }, { e: [61, 59, 2.5, 3], c: INK },
    { p: [[38, 74], [62, 74], [58, 82], [42, 82]], c: '#8a2a2a' }, { p: [[42, 74], [46, 79], [50, 74], [54, 79], [58, 74]], c: '#fff' },
  ],
  archer: [
    { p: [[34, 30], [66, 30], [72, 92], [28, 92]], c: '#5a6a3a', h: 1 }, { p: [[50, 6], [70, 34], [30, 34]], c: '#4a5a30' },
    { e: [50, 32, 9, 8], c: '#2a2a22' }, { e: [46, 32, 2, 2], c: '#ffe040' }, { e: [54, 32, 2, 2], c: '#ffe040' },
    { p: [[76, 20], [82, 50], [76, 80], [78, 80], [86, 50], [78, 20]], c: '#8a5a30' },
  ],
  elite: [
    { p: [[20, 40], [80, 40], [88, 96], [12, 96]], c: '#8a4ac0', h: 1 }, { e: [50, 30, 22, 18], c: '#9a5ad0', h: 1 },
    { p: [[30, 18], [22, 0], [38, 14]], c: '#f0e0c0' }, { p: [[70, 18], [78, 0], [62, 14]], c: '#f0e0c0' },
    { p: [[36, 10], [42, 2], [50, 8], [58, 2], [64, 10]], c: '#ffd040' },
    { e: [42, 30, 4, 4], c: '#ffe040' }, { e: [58, 30, 4, 4], c: '#ffe040' }, { p: [[40, 40], [60, 40], [56, 46], [44, 46]], c: INK },
  ],
};
const figTex = (k) => canvasTex(256, 256, (g) => drawParts(g, FIG[k], 2.56));

export default {
  id: 'paper', name: '5 Papercraft',
  blurb: 'Flat cardboard cut-outs on little stands, drawn in code with ink and hatching, on a paper floor with crayon marks. Distinctive and cheap; figures rock, hop and flip to animate. Riskier with a lot of action on screen.',
  build(env) {
    const { scene } = env;
    scene.background = new T.Color(0x3a3028);
    scene.add(new T.HemisphereLight(0xfff4e0, 0x806850, .9));
    const sun = new T.DirectionalLight(0xfff0d8, .4); sun.position.set(-4, 10, 8); scene.add(sun);
    const lam = c => new T.MeshLambertMaterial({ color: c });

    // Paper floor: fibres, a pencil grid, crayon scuffs.
    const floorTex = canvasTex(1024, 768, (g, w, h) => {
      g.fillStyle = '#e8dcc4'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(120,90,60,${Math.random() * .06})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 6, 1); }
      g.strokeStyle = 'rgba(90,80,120,.22)'; g.lineWidth = 1.5;
      for (let x = 0; x < w; x += 51.2) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 3, h); g.stroke(); }
      for (let y = 0; y < h; y += 54.8) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + 2); g.stroke(); }
      g.strokeStyle = 'rgba(160,110,60,.25)'; g.lineWidth = 6; for (let i = 0; i < 14; i++) { g.beginPath(); const x = Math.random() * w, y = Math.random() * h; g.moveTo(x, y); g.quadraticCurveTo(x + 40, y - 20, x + 90, y + 10); g.stroke(); }
    });
    const floor = new T.Mesh(new T.PlaneGeometry(ROOM.w, ROOM.d), new T.MeshLambertMaterial({ map: floorTex })); floor.rotation.x = -Math.PI / 2; floor.position.z = ROOM.z0 + ROOM.d / 2; scene.add(floor);

    // Walls: folded card, a light face and a dark face, with an ink line on the fold.
    const z0 = ROOM.z0, card = lam(0xc89870), cardD = lam(0x9a7050), cardT = lam(0xa8b0c8);
    const fold = (x, z, w, h, rotY, m = card) => {
      const g = new T.Group(); g.position.set(x, 0, z); g.rotation.y = rotY;
      const a = new T.Mesh(new T.BoxGeometry(w, h, .04), m); a.position.y = h / 2; g.add(a);
      const b = new T.Mesh(new T.BoxGeometry(w, .04, .5), cardD); b.position.set(0, h, .25); g.add(b);
      const l = new T.LineSegments(new T.EdgesGeometry(a.geometry), new T.LineBasicMaterial({ color: 0x2a1e1a })); l.position.copy(a.position); g.add(l);
      scene.add(g); return g;
    };
    for (let x = -10; x < 10; x += 2.5) if (x + 2.5 <= -1.5 || x >= 1.5) fold(x + 1.25, z0, 2.5, 2.4 + ((x * 3) & 1) * .3, 0);
    const arch = fold(0, z0 - .05, 3, 3.2, 0, cardT); arch.children[0].material = lam(0x3a2a40);
    for (const sx of [-1, 1]) for (let z = z0 + 1.2; z < z0 + ROOM.d; z += 2.5) fold(sx * 10, z, 2.5, .8, Math.PI / 2);
    for (const [x, z] of PILLARS) { const p = new T.Mesh(new T.CylinderGeometry(.5, .5, 3, 6), card); p.position.set(x, 1.5, z); scene.add(p); const e = new T.LineSegments(new T.EdgesGeometry(p.geometry), new T.LineBasicMaterial({ color: 0x2a1e1a })); e.position.copy(p.position); scene.add(e); }
    const flame = canvasTex(64, 128, g => { g.fillStyle = '#ffb030'; g.strokeStyle = INK; g.lineWidth = 4; g.beginPath(); g.moveTo(32, 6); g.quadraticCurveTo(60, 70, 32, 120); g.quadraticCurveTo(4, 70, 32, 6); g.fill(); g.stroke(); g.fillStyle = '#fff0a0'; g.beginPath(); g.ellipse(32, 86, 10, 22, 0, 0, 6.3); g.fill(); });
    const flames = TORCHES.map(([x, z]) => { const s = new T.Mesh(new T.PlaneGeometry(.4, .8), new T.MeshBasicMaterial({ map: flame, transparent: true, alphaTest: .4, side: T.DoubleSide })); s.position.set(x * .98, 2, z + .3); scene.add(s); return s; });

    // Cut-out figures on stands
    const tex = {}; for (const k of Object.keys(FIG)) tex[k] = figTex(k);
    const stand = new T.Mesh(new T.CylinderGeometry(.3, .34, .08, 12), lam(0x6a4a30)), shadowTex = canvasTex(64, 32, g => { g.fillStyle = 'rgba(60,40,30,.35)'; g.beginPath(); g.ellipse(32, 16, 30, 12, 0, 0, 6.3); g.fill(); });
    function cutout(k, size) {
      const g = new T.Group(), pivot = new T.Group(); g.add(pivot);
      const m = new T.Mesh(new T.PlaneGeometry(size, size), new T.MeshLambertMaterial({ map: tex[k], transparent: true, alphaTest: .5, side: T.DoubleSide }));
      m.position.y = size / 2 + .04; pivot.add(m); const s = stand.clone(); s.scale.setScalar(size * .7); g.add(s);
      const sh = new T.Mesh(new T.PlaneGeometry(size * 1.1, size * .4), new T.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })); sh.rotation.x = -Math.PI / 2; sh.position.set(.2, .01, -.1); g.add(sh);
      pivot.rotation.x = -.35; scene.add(g); return { g, pivot, card: m };
    }
    const hero = cutout('knight', 1.9);
    const slash = canvasTex(256, 128, g => { g.fillStyle = '#fbf6ea'; g.strokeStyle = INK; g.lineWidth = 5; g.beginPath(); g.moveTo(10, 110); g.quadraticCurveTo(128, -40, 246, 110); g.quadraticCurveTo(128, 30, 10, 110); g.fill(); g.stroke(); for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(60 + i * 25, 60 + Math.abs(i - 2.5) * 8); g.lineTo(70 + i * 25, 30 + Math.abs(i - 2.5) * 10); g.stroke(); } });
    const swing = new T.Mesh(new T.PlaneGeometry(3.6, 1.8), new T.MeshBasicMaterial({ map: slash, transparent: true, alphaTest: .4, side: T.DoubleSide, depthWrite: false })); swing.rotation.order = 'YXZ'; scene.add(swing);
    const mobs = MOBS.map(m => ({ m, ...cutout(m.kind, m.kind === 'grunt' ? 1.1 * m.sc : m.kind === 'archer' ? 1.3 : 2.6) }));

    // Loot: paper tags with a star, and a ribbon of colour going up
    for (const l of LOOT) {
      const c = '#' + LOOT_COL[l.r].toString(16).padStart(6, '0');
      const t = canvasTex(128, 256, g => { g.fillStyle = c; g.globalAlpha = .55; g.fillRect(44, 0, 40, 180); g.globalAlpha = 1; g.strokeStyle = INK; g.lineWidth = 5; g.fillStyle = c; g.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 22 : 50, a = i / 10 * 6.283 - 1.57; g.lineTo(64 + Math.cos(a) * r, 200 + Math.sin(a) * r); } g.closePath(); g.fill(); g.stroke(); });
      const s = new T.Mesh(new T.PlaneGeometry(1, 2), new T.MeshBasicMaterial({ map: t, transparent: true, alphaTest: .1, side: T.DoubleSide, depthWrite: false })); s.position.set(l.x, 1, l.z); s.rotation.x = -.35; scene.add(s);
    }
    // Telegraph: a red crayon circle, hatched in as it fills
    const tCan = document.createElement('canvas'); tCan.width = tCan.height = 256; const tg2 = tCan.getContext('2d'); const tTex = new T.CanvasTexture(tCan);
    const tele = new T.Mesh(new T.PlaneGeometry(TELE.r * 2.2, TELE.r * 2.2), new T.MeshBasicMaterial({ map: tTex, transparent: true, depthWrite: false })); tele.rotation.x = -Math.PI / 2; tele.position.set(TELE.x, .03, TELE.z); scene.add(tele);
    let lastF = -1;
    const drawTele = f => {
      const g = tg2; g.clearRect(0, 0, 256, 256); g.save(); g.beginPath(); g.arc(128, 128, 116 * f, 0, 6.3); g.clip();
      g.strokeStyle = 'rgba(220,30,30,.7)'; g.lineWidth = 5; for (let i = -256; i < 256; i += 12) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 256, 256); g.stroke(); } g.restore();
      g.strokeStyle = '#d81e1e'; g.lineWidth = 9; for (const o of [0, 3]) { g.beginPath(); g.arc(128 + o, 128 - o, 114, 0, 6.3); g.stroke(); } tTex.needsUpdate = true;
    };

    return {
      update(st) {
        const h = st.hero, s = h.swing, e = st.eff;
        hero.g.position.set(h.x, 0, h.z); hero.card.scale.x = Math.sin(h.face) < 0 ? -1 : 1;
        hero.pivot.rotation.z = Math.sin(st.t * (8 + e * 6)) * .08; hero.g.position.y = Math.abs(Math.sin(st.t * (8 + e * 6))) * .12;
        swing.visible = h.swingOn; swing.position.set(h.x + Math.sin(h.face) * 1.2, .9, h.z + Math.cos(h.face) * 1.2);
        swing.rotation.set(-.35, 0, 0); swing.rotation.y = arcYaw(h.face) + Math.PI / 2; swing.rotation.z = (s / .35 - .5) * -1.2; swing.material.opacity = 1 - s / .35;
        for (const o of mobs) {
          const m = o.m; o.g.position.set(m.x, m.moving ? Math.abs(Math.sin(m.walk)) * .15 : 0, m.z);
          o.card.scale.x = m.x > 0 ? -1 : 1; o.pivot.rotation.z = m.moving ? Math.sin(m.walk) * .12 : Math.sin(st.t * 2 + m.ph) * .03;
        }
        flames.forEach((f, i) => { f.scale.x = 1 + Math.sin(st.t * 9 + i) * .15; });
        tele.visible = st.tele.on; const f = Math.round(Math.min(1, st.tele.fill) * 20) / 20; if (f !== lastF) { drawTele(f); lastF = f; }
      },
    };
  },
};
