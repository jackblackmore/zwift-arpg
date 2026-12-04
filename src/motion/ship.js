// Demo 2: the living ship. An organic vessel that makes strafing dives through the fleet and banks round; its drones hold
// formation on the dive and peel off to hunt while it loops. Stages: 1 a bare hull and 2 drones; 2 plating, side pods and
// 4 drones; 3 a bigger hull, a halo, twin engine trails and 6 drones.
import * as T from 'three';
import { Ribbon, add, outline, fill, circle, glowSprite } from './lib.js';

const HERO = 0x40d8ff, SURGE = 0xc070ff, DRONE = 0x9af0ff;
const COL = { grunt: 0xff2a9a, shooter: 0xffe030, tank: 0xff7a10 };
const STAGE = [null, { s: 1, plate: false, pods: false, halo: false, trails: 1, drones: 2, hit: 0 }, { s: 1.1, plate: true, pods: true, halo: false, trails: 1, drones: 4, hit: .15 }, { s: 1.3, plate: true, pods: true, halo: true, trails: 2, drones: 6, hit: .3 }];
const DR = { speed: 20, reach: 6, cd: .8, time: 1.4 };

// half a hull outline (right side, nose at +z), mirrored
const HALF = [[0, 1.15], [.14, .95], [.3, .55], [.48, .15], [.78, -.25], [.9, -.6], [.6, -.5], [.4, -.62], [.22, -.8], [0, -.62]];
const hull = (sc) => [...HALF.map(([x, z]) => [x * sc, z * sc]), ...HALF.slice(1, -1).reverse().map(([x, z]) => [-x * sc, z * sc])];

export default {
  id: 'ship', name: 'Living ship',
  blurb: 'An organic ship that makes strafing dives through the fleet and banks round, its drones holding formation on the dive and peeling off to hunt during the turn. Fit it out over time: plating, pods, more drones, a halo. Ride harder: faster passes, wider turns.',
  colors: { bg: 0x000208, grid: 0x0b2450, gridHot: 0xc060ff, wall: 0x1a6cff },
  build(env) {
    const { scene, hero, enemies, fx, ctl, hit } = env;
    let S = STAGE[1];
    const ship = new T.Group(); ship.position.y = .2; scene.add(ship);
    const mats = [];
    function rebuild() {
      ship.clear(); mats.length = 0;
      const h = hull(S.s), o = outline(h, .09, HERO); mats.push(o.material); ship.add(o, fill(h, HERO, .14));
      const rib = (pts, w = .05, a = .6) => { const r = new Ribbon(pts.length, add(HERO, a)).set(pts, w); mats.push(r.mesh.material); ship.add(r.mesh); };
      rib([[0, .9 * S.s], [0, -.5 * S.s]]); for (const z of [.3, 0, -.3]) rib([[-.35 * S.s * (1 - z), z * S.s], [0, z * S.s + .12], [.35 * S.s * (1 - z), z * S.s]], .04, .45);
      if (S.plate) { const p = hull(S.s * .72).map(([x, z]) => [x, z + .05]); const r = outline(p, .05, HERO, .5); mats.push(r.material); ship.add(r); }
      if (S.pods) for (const sx of [-1, 1]) { const p = circle(14, .18, a => Math.abs(Math.cos(a)) * .9 + .6).map(([x, z]) => [x + sx * .95 * S.s, z - .2]); const r = outline(p, .05, HERO); mats.push(r.material); ship.add(r, fill(p, HERO, .2)); }
      if (S.halo) { const r = outline(circle(40, 1.6 * S.s), .04, HERO, .35); mats.push(r.material); ship.add(r); }
      const eng = glowSprite(0xa0e8ff, .8); eng.position.set(0, 0, -.62 * S.s); ship.add(eng);
      for (const d of drones) d.on = drones.indexOf(d) < S.drones;
    }
    // engine trails
    const trails = [0, 1].map(() => { const r = new Ribbon(34, add(0x4090ff, .7)); r.mesh.position.y = .15; scene.add(r.mesh); return { r, hist: [] }; });
    // drones
    const dT = (() => { const p = [[0, .26], [.18, -.16], [0, -.06], [-.18, -.16]]; const g = new T.Group(); g.add(outline(p, .05, DRONE), fill(p, DRONE, .3)); return g; })();
    const drones = Array.from({ length: 6 }, (_, i) => {
      const g = dT.clone(); g.position.y = .25; scene.add(g); const tr = new Ribbon(10, add(DRONE, .4)); tr.mesh.position.y = .2; scene.add(tr.mesh);
      return { i, g, tr, hist: [], x: hero.x, z: hero.z, a: 0, state: 'form', target: null, cd: 0, t: 0, on: false };
    });
    const slot = (i, out) => { const sd = i % 2 ? 1 : -1, row = Math.floor(i / 2), lx = sd * (1.1 + row * .45) * S.s, lz = (-.6 - row * .55) * S.s, c = Math.cos(hero.a), s = Math.sin(hero.a); out[0] = hero.x + lx * c + lz * s; out[1] = hero.z - lx * s + lz * c; return out; };
    rebuild();

    // enemies: magenta darts, yellow diamonds that shoot, orange hexagon tanks
    const T_ = {};
    { const p = [[0, .42], [.3, -.28], [0, -.12], [-.3, -.28]], g = new T.Group(); g.add(outline(p, .07, COL.grunt), fill(p, COL.grunt, .25)); g.position.y = .15; T_.grunt = g; }
    { const p = [[0, .45], [.28, 0], [0, -.45], [-.28, 0]], g = new T.Group(); g.add(outline(p, .07, COL.shooter), fill(p, COL.shooter, .25), glowSprite(COL.shooter, .4)); T_.shooter = g; }
    { const g = new T.Group(), p = circle(6, .85), p2 = circle(6, .45).map(([x, z]) => [z, x]); g.add(outline(p, .1, COL.tank), fill(p, COL.tank, .15), outline(p2, .06, 0xffd040)); T_.tank = g; }
    const shotT = glowSprite(0xfff070, .45);
    let lastA = hero.a, bank = 0;

    return {
      setStage(n) { S = STAGE[n]; rebuild(); },
      hitBonus: () => S.hit,
      enemy: e => T_[e.kind].clone(),
      shot: () => { const s = shotT.clone(); scene.add(s); return s; },
      onHit: e => fx.burst(e.x, e.z, COL[e.kind], 5, 3, .3),
      onKill: e => fx.burst(e.x, e.z, COL[e.kind], e.kind === 'tank' ? 34 : 16, e.kind === 'tank' ? 8 : 6, .7),
      onDash: () => fx.burst(hero.x, hero.z, HERO, 22, 7, .4),
      update(dt, t) {
        const col = ctl.surge ? SURGE : HERO; for (const m of mats) m.color.setHex(col);
        // banking: squash the hull across as it turns
        const turn = Math.atan2(Math.sin(hero.a - lastA), Math.cos(hero.a - lastA)) / Math.max(dt, 1e-3); lastA = hero.a; bank += (turn - bank) * Math.min(1, dt * 8);
        ship.position.x = hero.x; ship.position.z = hero.z; ship.rotation.y = hero.a; ship.scale.set(1 - Math.min(.35, Math.abs(bank) * .1), 1, 1 + Math.min(.2, hero.speed / 80));
        trails.forEach((tr, j) => {
          tr.r.mesh.visible = j < S.trails; const off = S.trails > 1 ? (j ? .35 : -.35) * S.s : 0, c = Math.cos(hero.a), s = Math.sin(hero.a), lz = -.62 * S.s;
          tr.hist.unshift([hero.x + off * c + lz * s, hero.z - off * s + lz * c]); if (tr.hist.length > 34) tr.hist.pop();
          const len = Math.min(34, 8 + hero.speed * 1.4); tr.r.set(tr.hist, i => i < len ? .32 * (1 - i / len) * (1 + ctl.eff * .4) : 0);
          tr.r.mesh.material.color.setHex(ctl.surge ? SURGE : 0x4090ff);
        });
        // drones: formation on the dive, hunting during the loop
        const sl = [0, 0];
        for (const d of drones) {
          d.g.visible = d.tr.mesh.visible = d.on; if (!d.on) { d.x = hero.x; d.z = hero.z; d.hist.length = 0; continue; }
          d.cd -= dt; slot(d.i, sl); let gx = sl[0], gz = sl[1], sp = Math.max(hero.speed * 1.3, 10);
          if (d.state === 'form' && hero.phase === 'loop' && d.cd <= 0) {
            let best = null, bd = DR.reach * DR.reach; for (const e of enemies) { if (e.dead || e.rise > 0 || drones.some(o => o.target === e)) continue; const dd = (e.x - d.x) ** 2 + (e.z - d.z) ** 2; if (dd < bd) { bd = dd; best = e; } }
            if (best) { d.state = 'attack'; d.target = best; d.t = DR.time; }
          }
          if (d.state === 'attack') {
            d.t -= dt; const e = d.target;
            if (!e || e.dead || d.t <= 0) { d.state = 'form'; d.target = null; d.cd = DR.cd; }
            else { gx = e.x; gz = e.z; sp = DR.speed; if ((e.x - d.x) ** 2 + (e.z - d.z) ** 2 < .3) { hit(e, 1); fx.burst(d.x, d.z, DRONE, 6, 3, .3); d.state = 'form'; d.target = null; d.cd = DR.cd; } }
          }
          const dx = gx - d.x, dz = gz - d.z, dist = Math.hypot(dx, dz);
          if (dist > .01) { const m = Math.min(dist, sp * dt * (d.state === 'form' && dist > 2 ? 1.6 : 1)); d.x += dx / dist * m; d.z += dz / dist * m; const ta = Math.atan2(dx, dz); d.a += Math.atan2(Math.sin(ta - d.a), Math.cos(ta - d.a)) * Math.min(1, dt * 10); }
          if (d.state === 'form' && dist < .3) d.a = hero.a;
          d.g.position.x = d.x; d.g.position.z = d.z; d.g.rotation.y = d.a;
          d.hist.unshift([d.x, d.z]); if (d.hist.length > 10) d.hist.pop(); d.tr.set(d.hist, i => .12 * (1 - i / 10));
        }
        for (const e of enemies) {
          if (!e.obj) continue;
          if (e.kind === 'grunt') e.obj.rotation.y = Math.atan2(e.vx, e.vz) || 0;
          else if (e.kind === 'shooter') e.obj.rotation.y = t * 2 + e.ph;
          else e.obj.rotation.y = t * .6 + e.ph;
        }
      },
    };
  },
};
