// The Seed-carrier: a small glowing spirit drifting over bare terraced hills, scattering seeds.
// Where it has been, the land turns green and trees grow up behind it: every ride leaves a lasting trail.
import * as T from 'three';
import { fbm, smooth, propMat, merge, glowSprite, hash } from './common.js';

const C = h => new T.Color(h);
const GRASS = C('#86c25e'), GRASS2 = C('#a9d46c'), MOSS = C('#5f9e57'), SOIL = C('#b07a4a');
const DRY = C('#d4b27a'), DRY2 = C('#c99e68'), CLAY = C('#a9805e'), PALE = C('#ddc89a');

export default {
  id: 'seeds', name: 'Seed-carrier',
  who: 'A small spirit scattering seeds over bare hills.',
  blurb: 'Ahead the hills are dry. Where you pass the ground turns green and trees grow up behind you. The idea: a map that keeps every ride, so your forests are still there tomorrow.',
  tod: .17, bloom: { width: 34, ramp: 10, glow: 7, lead: 12 }, fog: [70, 440],
  cam: { back: 8.5, up: 3.2, side: 1.6, look: 20, lookUp: 1.5 },

  height(x, s, dx, R, seed) {
    const a = Math.abs(dx), m = smooth(6, 34, a);
    let v = 9 * fbm(x / 75, s / 75, seed + 21) + smooth(60, 190, a) * 26 * (.6 + .4 * fbm(x / 120, s / 120, seed + 22, 3));
    const step = 2.4, k = Math.floor(v / step); v = k * step + smooth(.7, 1, v / step - k) * step; // terraces
    return R + m * v;
  },
  colour(out, x, s, h, ny, dx, R, seed) {
    const n = fbm(x / 30, s / 30, seed + 23, 2);
    let v, f;
    if (ny < .8) { v = SOIL; f = CLAY; }
    else if (n > .2) { v = GRASS2; f = PALE; }
    else if (n < -.25) { v = MOSS; f = DRY2; }
    else { v = GRASS; f = DRY; }
    out[0] = v.r; out[1] = v.g; out[2] = v.b; out[3] = f.r; out[4] = f.g; out[5] = f.b;
  },
  scatter(s0, s1, r, add) {
    // trees and shrubs that grow behind you (a little after you pass, one by one); flowers in the grass; dry stones everywhere
    for (let i = 0; i < 40; i++) {
      const s = s0 + r() * (s1 - s0), dx = (r() - .5) * 2 * (4 + r() * 30), x = this._px(s) + dx;
      const pick = r(), d = -14 + Math.abs(dx) * .25 + r() * 8; // they sprout as you approach, so you see them rise around you
      if (pick < .35) { const sc = .7 + r() * .7, rot = r() * 6.3; add('trunk', x, s, { sc, rot, d }); add(r() < .6 ? 'pine' : 'round', x, s, { sc, rot, d, col: ['#4f9a56', '#6aae4c', '#3f8a5a', '#8fbf4a'][i % 4] }); }
      else if (pick < .6) add('shrub', x, s, { sc: .6 + r() * .6, d, col: '#5aa05a' });
      else add('flower', x, s, { sc: .6 + r() * .5, d: d * .5, col: ['#ffffff', '#ffd75a', '#ff8fa8', '#9fc7ff'][i % 4] });
    }
    for (let i = 0; i < 8; i++) { const s = s0 + r() * (s1 - s0), dx = (r() < .5 ? -1 : 1) * (5 + r() * 120); add('stone', this._px(s) + dx, s, { sc: .4 + r() * 1.4, tilt: r() * .5, col: '#bba58c' }); }
    // a cairn by the path now and then: a marker of distance
    if (hash(Math.floor(s0 / 40), 1, 4) < .35) { const s = s0 + 20, x = this._px(s) - 3.5; add('cairn', x, s, { col: '#c8b69a' }); }
  },

  build(ctx) {
    this._px = ctx.line.pathX;
    const grow = (b, it) => smooth(0, 10, b - it.d);
    const kinds = {
      trunk: { geo: new T.CylinderGeometry(.1, .16, 1.4, 5).translate(0, .7, 0), mat: propMat({ color: 0x8a6244 }), grow },
      pine: { geo: merge([new T.ConeGeometry(.9, 1.6, 6).translate(0, 1.8, 0), new T.ConeGeometry(.7, 1.3, 6).translate(0, 2.5, 0), new T.ConeGeometry(.45, 1, 6).translate(0, 3.1, 0)]), mat: propMat(), grow },
      round: { geo: merge([new T.IcosahedronGeometry(1, 0).translate(0, 2, 0), new T.IcosahedronGeometry(.7, 0).translate(.5, 2.6, .2)]), mat: propMat(), grow },
      shrub: { geo: new T.IcosahedronGeometry(.5, 0).scale(1, .7, 1).translate(0, .3, 0), mat: propMat(), grow },
      flower: { geo: merge([0, 1, 2, 3].map(i => new T.IcosahedronGeometry(.1, 0).translate(Math.cos(i * 1.6) * .25, .15, Math.sin(i * 1.6) * .25))), mat: propMat(), grow: (b, it) => smooth(0, 4, b - it.d) },
      stone: { geo: new T.DodecahedronGeometry(.8, 0).scale(1, .55, 1), mat: propMat() },
      cairn: { geo: merge([new T.DodecahedronGeometry(.45, 0).scale(1, .5, 1).translate(0, .2, 0), new T.DodecahedronGeometry(.35, 0).scale(1, .5, 1).translate(0, .55, 0), new T.DodecahedronGeometry(.25, 0).scale(1, .5, 1).translate(0, .82, 0)]), mat: propMat() },
    };

    // the rider: a round glowing spirit with a leaf, hovering; seeds drift down behind it
    const g = new T.Group(); g.rotation.order = 'YXZ'; ctx.scene.add(g);
    const body = new T.Mesh(new T.IcosahedronGeometry(.42, 1), propMat({ color: 0xfff6dc, emissive: 0x5a4a20 })); g.add(body);
    const leaf = new T.Mesh(new T.IcosahedronGeometry(.25, 0).scale(.5, .15, 1.2), propMat({ color: 0x6cc24a })); leaf.position.set(.08, .48, .05); leaf.rotation.z = -.5; g.add(leaf);
    const stem = new T.Mesh(new T.CylinderGeometry(.02, .02, .2, 4), propMat({ color: 0x4a8a3a })); stem.position.set(0, .45, 0); g.add(stem);
    const eyeM = new T.MeshBasicMaterial({ color: 0x2a2420 });
    for (const sx of [-.14, .14]) { const e = new T.Mesh(new T.SphereGeometry(.05, 6, 4), eyeM); e.position.set(sx, .06, -.38); g.add(e); }
    const glow = glowSprite(0xfff0b0, 1.4, .55); g.add(glow);
    // seeds: a small pool of points falling behind the spirit
    const N = 80, pos = new Float32Array(N * 3), seedsP = Array.from({ length: N }, () => ({ x: 0, y: -99, z: 0, vy: 0, life: 0 }));
    const pg = new T.BufferGeometry(); pg.setAttribute('position', new T.BufferAttribute(pos, 3));
    const pts = new T.Points(pg, new T.PointsMaterial({ color: 0xfff2b0, size: .16, transparent: true, opacity: .9, depthWrite: false })); pts.frustumCulled = false; ctx.scene.add(pts);
    let emit = 0, ni = 0, bob = 0;
    return {
      kinds, lamp: { obj: body, col: 0xeaffc0, r: 7, k: .7 },
      update(rd, dt, wx, t) {
        bob += dt;
        g.position.set(rd.x, rd.y + 1.0 + .15 * Math.sin(bob * 2.2), -rd.s);
        g.rotation.set(rd.pitch * .5, -rd.yaw, rd.bank * .6 + .08 * Math.sin(bob * 1.3));
        body.rotation.y = t * .5; leaf.rotation.y = .3 * Math.sin(t * 3);
        emit += dt * (6 + rd.eff * 14);
        while (emit > 1) { emit--; const p = seedsP[ni++ % N]; p.x = rd.x + (Math.random() - .5) * .5; p.y = g.position.y - .2; p.z = -rd.s + .3; p.vy = -.4 - Math.random() * .6; p.vx = (Math.random() - .5) * .8; p.life = 2; }
        for (let i = 0; i < N; i++) { const p = seedsP[i]; if (p.life > 0) { p.life -= dt; p.y += p.vy * dt; p.x += p.vx * dt; if (p.life <= 0) p.y = -999; } pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z; }
        pg.attributes.position.needsUpdate = true;
      },
    };
  },
};
