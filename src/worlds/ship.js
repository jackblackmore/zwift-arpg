// The Wind-ship: a little sailing ship riding the swells of a cloud sea, past floating islands.
// Your effort fills the sail; the cloud swells are the rolling ups and downs, and big crests lift the ship clear.
import * as T from 'three';
import { fbm, smooth, propMat, merge, glowSprite } from './common.js';

const C = h => new T.Color(h);
const LOW = C('#d8cce8'), MID = C('#f6f0f6'), TOP = C('#ffffff'), BANK = C('#e6dcef');

export default {
  id: 'ship', name: 'Wind-ship',
  who: 'A small ship and its one sailor, crossing a sea of cloud.',
  blurb: 'The cloud swells are the ups and downs: work up the face, ease off over the top and the ship lifts clear. Islands drift past, each one a small thing to discover.',
  tod: .55, fog: [90, 560], selfLit: .3, // clouds glow a little: they shouldn't read as stone
  cam: { back: 8, up: 3, side: 1.2, look: 20 },

  height(x, s, dx, R, seed) {
    const a = Math.abs(dx), m = smooth(4, 26, a);
    const puff = 2.6 * fbm(x / 28, s / 28, seed + 41, 3) + 2.2 * Math.abs(fbm(x / 11, s / 11, seed + 42, 2));
    const bank = smooth(80, 260, a) * 22 * (.5 + .5 * fbm(x / 70, s / 70, seed + 43, 3));
    return R * .6 + m * puff + bank;
  },
  colour(out, x, s, h, ny, dx, R) {
    const rel = h - R * .6;
    const c = Math.abs(dx) > 90 ? BANK : rel < -.5 ? LOW : rel < 1.8 ? MID : TOP;
    const k = ny < .8 ? .92 : 1;
    out[0] = out[3] = c.r * k; out[1] = out[4] = c.g * k; out[2] = out[5] = c.b * k;
  },
  scatter(s0, s1, r, add, ctx) {
    // floating islands: a rock that tapers underneath, a grassy top, a tree or two, sometimes a hut with a light
    const n = r() < .6 ? 1 : 2;
    for (let i = 0; i < n; i++) {
      const s = s0 + r() * (s1 - s0), side = r() < .5 ? -1 : 1, x = this._px(s) + side * (22 + r() * 150), sc = 2 + r() * 5;
      const y = ctx.H(x, s) + 8 + r() * 28, rot = r() * 6.3;
      add('isle', x, s, { y, sc, rot, col: r() < .5 ? '#9c8a8a' : '#8b7f98' });
      add('top', x, s, { y, sc, rot, col: r() < .5 ? '#86c25e' : '#a7cf6a' });
      const nt = Math.floor(r() * 3); for (let j = 0; j < nt; j++) add('tree', x + (r() - .5) * sc, s + (r() - .5) * sc, { y: y + .25 * sc, sc: sc * (.25 + r() * .15), col: '#4f8f4f' });
      if (r() < .4) add('hut', x + sc * .2, s, { y: y + .25 * sc, sc: sc * .25, rot, col: '#f2e4cc' });
    }
    // towering clouds far off
    if (r() < .5) { const s = s0 + r() * (s1 - s0), x = this._px(s) + (r() < .5 ? -1 : 1) * (120 + r() * 120); add('tower', x, s, { y: ctx.H(x, s) - 4, sc: 8 + r() * 10, rot: r() * 6.3 }); }
  },

  build(ctx) {
    this._px = ctx.line.pathX;
    const puff = (x, y, z, r) => new T.IcosahedronGeometry(r, 0).translate(x, y, z);
    const kinds = {
      isle: { geo: merge([new T.ConeGeometry(1, 2.2, 7).rotateX(Math.PI).translate(0, -1.1, 0), new T.ConeGeometry(.5, 1.2, 5).rotateX(Math.PI).translate(.3, -2.4, .2)]), mat: propMat() },
      top: { geo: new T.CylinderGeometry(1.05, 1, .25, 7).translate(0, .1, 0), mat: propMat() },
      tree: { geo: merge([new T.ConeGeometry(.7, 1.8, 5).translate(0, 1.3, 0), new T.CylinderGeometry(.1, .12, .5, 4).translate(0, .25, 0)]), mat: propMat() },
      hut: { geo: merge([new T.BoxGeometry(1, .8, 1).translate(0, .4, 0), new T.ConeGeometry(.85, .7, 4).rotateY(Math.PI / 4).translate(0, 1.15, 0)]), mat: propMat({ emissive: 0x302010 }) },
      tower: { geo: merge([puff(0, 0, 0, 1.2), puff(.8, 1, .3, 1), puff(-.6, 1.7, -.2, .9), puff(.2, 2.5, .1, .8), puff(1.1, -.2, -.5, .9), puff(-1, .2, .4, 1)]), mat: propMat({ color: 0xffffff, emissive: 0x3a3440 }) },
    };

    // the ship: a hull pinched at the bow and keel, a mast with a billowing sail, a pennant, a sailor at the tiller, a lamp at the bow
    const g = new T.Group(); g.rotation.order = 'YXZ'; ctx.scene.add(g);
    const hullG = new T.BoxGeometry(1.3, .7, 3.2, 2, 2, 6), p = hullG.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (y < 0) x *= .35;
      const bow = smooth(-.2, -1.6, z); x *= 1 - bow * .85; if (z < -1) y += bow * .25;
      const stern = smooth(1, 1.6, z); x *= 1 - stern * .2; y += stern * .1;
      p.setXYZ(i, x, y, z);
    }
    hullG.computeVertexNormals();
    const wood = propMat({ color: 0x8a5a3a }), dark = propMat({ color: 0x5e3c28 });
    const hull = new T.Mesh(hullG, wood); hull.position.y = .35; g.add(hull);
    const deck = new T.Mesh(new T.BoxGeometry(1.1, .06, 2.4), dark); deck.position.set(0, .68, .3); g.add(deck);
    const mast = new T.Mesh(new T.CylinderGeometry(.05, .07, 3.6, 5), dark); mast.position.set(0, 2.4, -.2); g.add(mast);
    const sailG = new T.PlaneGeometry(1.9, 2.4, 6, 6), sp = sailG.attributes.position, sail0 = sp.array.slice();
    const sail = new T.Mesh(sailG, propMat({ color: 0xf6eedc, side: T.DoubleSide })); sail.position.set(0, 2.5, -.15); g.add(sail);
    const boom = new T.Mesh(new T.CylinderGeometry(.04, .04, 2, 4).rotateZ(Math.PI / 2), dark); boom.position.set(0, 1.25, -.15); g.add(boom);
    const pen = new T.Mesh(new T.ConeGeometry(.12, .7, 3).rotateZ(-Math.PI / 2).scale(1, 1, .2), propMat({ color: 0xd8503a })); pen.position.set(.35, 4.2, -.2); g.add(pen);
    const sailor = new T.Group(); sailor.position.set(0, .7, 1.2); g.add(sailor);
    const at = (m, x, y, z) => { m.position.set(x, y, z); return m; };
    sailor.add(at(new T.Mesh(new T.ConeGeometry(.22, .7, 6), propMat({ color: 0x3a5f8a })), 0, .35, 0));
    sailor.add(at(new T.Mesh(new T.IcosahedronGeometry(.14, 0), propMat({ color: 0xf0c9a0 })), 0, .82, 0));
    sailor.add(at(new T.Mesh(new T.CylinderGeometry(.18, .2, .08, 7), propMat({ color: 0xe0b050 })), 0, .93, 0));
    const lamp = new T.Mesh(new T.OctahedronGeometry(.12, 0), new T.MeshBasicMaterial({ color: 0xffe2a0 })); lamp.position.set(0, 1.1, -1.75); g.add(lamp);
    lamp.add(glowSprite(0xffc870, 1.8, .85));
    // a wake of small cloud puffs behind the ship
    const wakeN = 40, wake = [];
    const wm = new T.MeshBasicMaterial({ color: 0xf6f0f6, transparent: true, opacity: .6, depthWrite: false });
    const wg = new T.IcosahedronGeometry(.22, 1);
    for (let i = 0; i < wakeN; i++) { const m = new T.Mesh(wg, wm.clone()); m.visible = false; ctx.scene.add(m); wake.push({ m, life: 0 }); }
    let wi = 0, wt = 0, bob = 0;
    return {
      kinds, lamp: { obj: lamp, col: 0xffc070, r: 9, k: .8 },
      update(rd, dt, wx, t) {
        bob += dt;
        g.position.set(rd.x, rd.y + .1 + (rd.air ? 0 : .08 * Math.sin(bob * 1.7)), -rd.s);
        g.rotation.set(rd.pitch * .9, -rd.yaw, rd.bank * .6 + .04 * Math.sin(bob * 1.1));
        // the sail fills with effort
        const fill = .25 + rd.eff * .6;
        for (let i = 0; i < sp.count; i++) {
          const x = sail0[i * 3], y = sail0[i * 3 + 1], u = 1 - (x / .95) * (x / .95), v = 1 - (y / 1.2) * (y / 1.2);
          sp.setZ(i, -fill * u * v * (1 + .05 * Math.sin(t * 4 + y * 2)));
        }
        sp.needsUpdate = true; sailG.computeVertexNormals();
        pen.rotation.y = .3 * Math.sin(t * 5);
        wt += dt * (rd.air ? 0 : 4 + rd.v * .6);
        while (wt > 1) { wt--; const w = wake[wi++ % wakeN]; w.life = 1.6; w.m.visible = true; w.m.position.set(rd.x + (Math.random() - .5) * .9, rd.y + .1, -rd.s + 1.6); w.m.scale.setScalar(.6 + Math.random() * .5); }
        for (const w of wake) if (w.life > 0) { w.life -= dt; w.m.scale.multiplyScalar(1 + dt * .6); w.m.material.opacity = Math.max(0, w.life / 1.6) * .6; if (w.life <= 0) w.m.visible = false; }
      },
    };
  },
};
