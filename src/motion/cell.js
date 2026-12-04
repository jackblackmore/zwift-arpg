// Demo 1: the predator cell. A glowing microbe that darts through pathogens on a lashing flagellum and curls back round.
// Its membrane stretches with speed and wobbles; it swells when it feeds. Stages: 1 a simple cell; 2 spines and a second
// membrane (wider hits); 3 bigger, twin flagella, organelles orbiting inside.
import * as T from 'three';
import { Ribbon, add, outline, fill, circle, glowSprite } from './lib.js';

const HERO = 0x40ffc0, SURGE = 0xc070ff;
const COL = { grunt: 0xff4a8a, shooter: 0xffc040, tank: 0xff7a30 };
const STAGE = [null, { R: .8, spines: 0, inner: false, flag: 1, org: 0, hit: 0 }, { R: .92, spines: 10, inner: true, flag: 1, org: 0, hit: .2 }, { R: 1.12, spines: 14, inner: true, flag: 2, org: 3, hit: .45 }];

export default {
  id: 'cell', name: 'Predator cell',
  blurb: 'A glowing microbe that darts through pathogens and curls back round. It stretches with speed, swells when it feeds and grows by evolving: stages add spines, a second membrane, twin flagella and organelles. Ride harder: faster, harder-hitting passes, wider loops.',
  colors: { bg: 0x00070a, grid: 0x07302e, gridHot: 0xa040ff, wall: 0x1a8a80 },
  build(env) {
    const { scene, hero, enemies, fx, ctl } = env;
    // drifting plankton for depth
    const pk = new Float32Array(300 * 3); for (let i = 0; i < 300; i++) { pk[i * 3] = (Math.random() - .5) * 44; pk[i * 3 + 1] = .3 + Math.random() * 2; pk[i * 3 + 2] = (Math.random() - .5) * 32; }
    const pg = new T.BufferGeometry(); pg.setAttribute('position', new T.BufferAttribute(pk, 3));
    const plankton = new T.Points(pg, new T.PointsMaterial({ color: 0x1a6a60, size: .08, transparent: true, opacity: .7 })); scene.add(plankton);

    // ---- the hero
    const N = 56, mem = new Ribbon(N, add(HERO, .95), true), inner = new Ribbon(N, add(HERO, .45), true);
    mem.mesh.position.y = inner.mesh.position.y = .15; scene.add(mem.mesh, inner.mesh);
    const body = new T.Mesh(new T.CircleGeometry(1, 32).rotateX(-Math.PI / 2), add(HERO, .12)); body.position.y = .1; scene.add(body);
    const nucleus = glowSprite(0xd0fff0, 1.1); scene.add(nucleus);
    const flags = [0, 1].map(() => { const r = new Ribbon(28, add(HERO, .8)); r.mesh.position.y = .12; scene.add(r.mesh); return r; });
    const orgs = [0, 1, 2].map(i => { const s = glowSprite([0xffe080, 0x80c0ff, 0xff80d0][i], .45); scene.add(s); return s; });
    const hist = []; let S = STAGE[1];
    const pts = Array.from({ length: N }, () => [0, 0]), pin = Array.from({ length: N }, () => [0, 0]);
    const toWorld = (lx, lz, out) => { const c = Math.cos(hero.a), s = Math.sin(hero.a); out[0] = hero.x + lx * c + lz * s; out[1] = hero.z - lx * s + lz * c; return out; };

    // ---- enemies (one template per kind, cloned)
    const T_ = {};
    { // bacillus: a capsule
      const g = new T.Group(), cap = []; for (let i = 0; i < 24; i++) { const a = i / 24 * 6.283, end = Math.cos(a) > 0 ? .28 : -.28; cap.push([Math.sin(a) * .2, Math.cos(a) * .2 + end]); }
      g.add(outline(cap, .07, COL.grunt), fill(cap, COL.grunt, .2)); g.children.forEach(m => m.position.y = .12); T_.grunt = g;
    }
    { // virus: a ring with spikes
      const g = new T.Group(), ring = circle(20, .3); g.add(outline(ring, .07, COL.shooter), fill(ring, COL.shooter, .2));
      for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283, sp = [[Math.sin(a - .12) * .3, Math.cos(a - .12) * .3], [Math.sin(a) * .55, Math.cos(a) * .55], [Math.sin(a + .12) * .3, Math.cos(a + .12) * .3]]; g.add(outline(sp, .05, COL.shooter)); }
      g.children.forEach(m => m.position.y = .12); T_.shooter = g;
    }
    { // amoeba: a lumpy blob with a nucleus
      const g = new T.Group(), blob = circle(32, .85, a => 1 + Math.sin(a * 3) * .12 + Math.sin(a * 5 + 1) * .06);
      g.add(outline(blob, .09, COL.tank), fill(blob, COL.tank, .15)); g.children.forEach(m => m.position.y = .12);
      const n = glowSprite(0xffb070, .8); n.position.y = .2; g.add(n); T_.tank = g;
    }
    const shotT = glowSprite(0xffd060, .5);

    return {
      setStage(n) { S = STAGE[n]; },
      hitBonus: () => S.hit,
      enemy: e => { const o = T_[e.kind].clone(); o.rotation.y = e.ph; return o; },
      shot: () => { const s = shotT.clone(); scene.add(s); return s; },
      onHit: e => fx.burst(e.x, e.z, COL[e.kind], 5, 3, .3),
      onKill: e => { fx.burst(e.x, e.z, COL[e.kind], e.kind === 'tank' ? 30 : 14, e.kind === 'tank' ? 7 : 5, .7); fx.burst(e.x, e.z, HERO, 4, 2, .5); },
      onDash: () => fx.burst(hero.x, hero.z, HERO, 20, 6, .4),
      update(dt, t) {
        const sp = hero.speed, sn = Math.min(1.6, sp / 14), col = ctl.surge ? SURGE : HERO;
        mem.mesh.material.color.setHex(col); inner.mesh.material.color.setHex(col); body.material.color.setHex(col); flags.forEach(f => f.mesh.material.color.setHex(col));
        const R = S.R * (1 + hero.fed * .18), k = 1 + sn * .35, side = 1 / Math.sqrt(k);
        // membrane: stretched along the heading, wobbling, with spines from stage 2
        for (let i = 0; i < N; i++) {
          const a = i / N * 6.283, wob = 1 + Math.sin(a * 3 + t * 5) * .05 + Math.sin(a * 5 - t * 3.3) * .035;
          const spike = S.spines ? Math.pow(Math.max(0, Math.cos(a * S.spines)), 10) * .28 * (Math.cos(a) > -.5 ? 1 : .3) : 0;
          const r = R * wob + spike;
          toWorld(Math.sin(a) * r * side, Math.cos(a) * r * k, pts[i]);
          toWorld(Math.sin(a) * R * .7 * side * wob, Math.cos(a) * R * .7 * k * wob, pin[i]);
        }
        mem.set(pts, .09 + sn * .02); inner.mesh.visible = S.inner; if (S.inner) inner.set(pin, .05);
        body.position.x = hero.x; body.position.z = hero.z; body.rotation.y = hero.a; body.scale.set(R * side, 1, R * k);
        const nb = toWorld(0, -R * .15, [0, 0]); nucleus.position.set(nb[0], .3, nb[1]); nucleus.scale.setScalar(R * (.7 + ctl.eff * .4 + (ctl.surge ? .4 : 0)));
        nucleus.material.color.setHex(ctl.surge ? 0xf0d0ff : 0xd0fff0);
        // flagella: follow the path the tail has taken, lashing more the further back
        const tail = toWorld(0, -R * k * .95, [0, 0]); hist.unshift([tail[0], tail[1]]); if (hist.length > 60) hist.pop();
        flags.forEach((f, j) => {
          f.mesh.visible = j < S.flag; if (!f.mesh.visible) return;
          const fp = []; for (let i = 0; i < 28; i++) {
            const h = hist[Math.min(hist.length - 1, i)], hn = hist[Math.min(hist.length - 1, i + 1)], dx = h[0] - hn[0], dz = h[1] - hn[1], l = Math.hypot(dx, dz) || 1;
            const amp = Math.sin(t * 18 + i * .55 + j * Math.PI) * i * .018 * (S.flag > 1 ? 1 : 1.2) + (S.flag > 1 ? (j ? .15 : -.15) * Math.min(1, i / 4) : 0);
            fp.push([h[0] - dz / l * amp, h[1] + dx / l * amp]);
          }
          f.set(fp, i => .14 * (1 - i / 28));
        });
        orgs.forEach((o, i) => { o.visible = i < S.org; const a = t * 2 + i * 2.09, p = toWorld(Math.sin(a) * R * .45, Math.cos(a) * R * .45 * k, [0, 0]); o.position.set(p[0], .25, p[1]); });
        // trailing sparkle at speed
        if (sp > 11 && Math.random() < .6) fx.trail(tail[0], tail[1], col, .4);
        for (const e of enemies) {
          if (!e.obj) continue;
          if (e.kind === 'grunt') e.obj.rotation.y = Math.atan2(e.vx, e.vz) || e.ph;
          else if (e.kind === 'shooter') e.obj.rotation.y = t * 1.5 + e.ph;
          else { const w = 1 + Math.sin(t * 2.5 + e.ph) * .08; e.obj.scale.x *= w; e.obj.scale.z *= 2 - w; e.obj.rotation.y = t * .3 + e.ph; }
        }
        for (let i = 0; i < 300; i++) { pk[i * 3] += Math.sin(t * .3 + i) * dt * .2; pk[i * 3 + 2] += Math.cos(t * .25 + i * 1.7) * dt * .2; }
        pg.attributes.position.needsUpdate = true;
      },
    };
  },
};
