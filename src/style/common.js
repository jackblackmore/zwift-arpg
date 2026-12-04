// Shared scene for the style tests (/style/): one room, the hero, a wave of enemies, loot and a floor telegraph.
// Each style builds its own look for the same layout and animates it from the shared per-frame state, so styles compare fairly.
import * as T from 'three';

export const ROOM = { w: 20, d: 14, z0: -8.5, door: { x: 0, z: -8.5, w: 3 } }; // x in -10..10, z in z0..z0+d
export const PILLARS = [[-6, -4], [6, -4], [-6, 3], [6, 3]];
export const TORCHES = [[-9.6, -5], [9.6, -5], [-9.6, 1], [9.6, 1], [-3, -8.3], [3, -8.3]];
export const LOOT = [{ x: 2.6, z: 2.4, r: 'magic' }, { x: -3.2, z: 2.2, r: 'rare' }, { x: -0.6, z: 3.6, r: 'unique' }];
export const LOOT_COL = { magic: 0x5a8cff, rare: 0xffd84a, unique: 0xff8a2a };
export const TELE = { x: 2.8, z: -1.2, r: 1.7, period: 2.6 };

// The wave: grunts pouring in through the door and from the sides, archers at range, one elite.
function rng(s) { return () => (s = (s * 16807) % 2147483647) / 2147483647; }
export const MOBS = (() => {
  const r = rng(7), m = [];
  for (let i = 0; i < 24; i++) {
    const a = -Math.PI / 2 + (r() - .5) * Math.PI * 1.5, d = 1.5 + r() * 6.5;
    m.push({ kind: 'grunt', a, ring: 1.4 + (i % 3) * .55, d0: d + 3, sp: .8 + r() * .6, ph: r() * 6.28, sc: .9 + r() * .25 });
  }
  for (const a of [-2.2, -1.2, -0.4, 0.6]) m.push({ kind: 'archer', a: a - .4, ring: 6.2, d0: 7.5, sp: .5, ph: r() * 6.28, sc: 1 });
  m.push({ kind: 'elite', a: -1.0, ring: 2.6, d0: 6, sp: .6, ph: 0, sc: 1 });
  return m;
})();

// Per-frame state every style reads.
export const st = { t: 0, eff: .6, surge: false, hero: { x: 0, z: 0, face: 0, swing: 0, swingOn: false }, tele: { fill: 0, on: true } };
export function step(t) {
  st.t = t; const h = st.hero, e = st.eff + (st.surge ? .5 : 0);
  for (const m of MOBS) {
    const cyc = t % 12, d = Math.max(m.ring, m.d0 - cyc * m.sp * (.7 + e * .4));
    m.x = Math.cos(m.a) * d; m.z = Math.sin(m.a) * d * .85; m.moving = d > m.ring; m.face = Math.atan2(-m.x, -m.z);
    m.walk = t * (5 + m.sp * 2) + m.ph;
  }
  // the hero turns to the best target (nearest grunt) and swings a wide arc, faster with effort
  let best = null, bd = 1e9; for (const m of MOBS) { const d = m.x * m.x + m.z * m.z; if (d < bd) { bd = d; best = m; } }
  h.face = best ? Math.atan2(best.x, best.z) : 0;
  const rate = .9 + e * 1.6; h.swing = (t * rate) % 1; h.swingOn = h.swing < .35;
  st.tele.fill = (t % TELE.period) / (TELE.period * .6); st.tele.on = st.tele.fill <= 1.15;
}

export function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const tx = new T.CanvasTexture(c); if (repeat) { tx.wrapS = tx.wrapT = T.RepeatWrapping; tx.repeat.set(repeat[0], repeat[1]); }
  tx.anisotropy = 4; return tx;
}
export const blobTex = () => canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(0,0,0,.6)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
export function blob(tex, s, o = .8) {
  const m = new T.Mesh(new T.PlaneGeometry(s, s), new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: o }));
  m.rotation.x = -Math.PI / 2; m.position.y = .02; return m;
}
// A flat ring segment lying on the floor: the swing arc. Angles are around the hero's facing.
export function arcGeo(r0, r1, span, seg = 24) { const g = new T.RingGeometry(r0, r1, seg, 1, -span / 2, span); g.rotateX(-Math.PI / 2); return g; }
// Place a flat arc (made by arcGeo) so its middle points along `face` (0 = +z).
export const arcYaw = face => face - Math.PI / 2;
