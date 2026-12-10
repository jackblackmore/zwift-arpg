// The Flock-leader: a bird leading a small flock on its migration, over a patchwork of fields, hills and coast.
// The ups and downs are rising and sinking air; your effort is the wingbeat. Ease off and the flock glides.
import * as T from 'three';
import { fbm, hash, smooth, propMat, merge } from './common.js';

const C = h => new T.Color(h);
const FIELDS = ['#8fbf5c', '#b9c96a', '#d9c46e', '#7aa95a', '#c9a96a', '#9ccf7a', '#e0d58a', '#6f9e58'].map(C);
const SEA = C('#4d8fb5'), SHALLOW = C('#6fb3c4'), BEACH = C('#e8d6a4'), ROCK = C('#9a8f86'), HIGH = C('#b0b2a2'), SNOW = C('#f4f4f2'), WOOD = C('#4e7f4a');
const ALT = 34;

export default {
  id: 'flock', name: 'Flock-leader',
  who: 'A bird leading its flock home.',
  blurb: 'The rises are rising air, the dips sinking air. Your effort is the wingbeat; ease off and the flock glides with you. The landscape is the view rather than the ground you ride on.',
  tod: .44, fly: true, fog: [100, 620],
  cam: { back: 15, up: 3.2, side: 0, look: 34, lookUp: -4 },
  ride: (s, R) => ALT + R(s) * 1.1,

  height(x, s, dx, R, seed) {
    const land = 20 * fbm(x / 160, s / 160, seed + 31, 5) + 4 + smooth(40, 220, Math.abs(dx)) * 18 * fbm(x / 90, s / 90, seed + 32, 3);
    return Math.min(Math.max(land, -2), ALT - 10 + R * 1.1);
  },
  colour(out, x, s, h, ny, dx, R, seed) {
    let c;
    if (h <= -1.95) c = SEA;
    else if (h < -1.2) c = SHALLOW;
    else if (h < -.2) c = BEACH;
    else if (h > 21) c = SNOW;
    else if (h > 15) c = HIGH;
    else if (ny < .8) c = ROCK;
    else {
      const w = fbm(x / 50, s / 50, seed + 33, 2);
      if (w > .3) c = WOOD;
      else { const fx = Math.floor((x + 8 * fbm(x / 40, s / 40, seed + 34, 2)) / 22), fs = Math.floor(s / 18); c = FIELDS[Math.floor(hash(fx, fs, seed) * FIELDS.length)]; }
    }
    out[0] = out[3] = c.r; out[1] = out[4] = c.g; out[2] = out[5] = c.b;
  },
  scatter(s0, s1, r, add, ctx) {
    for (let i = 0; i < 26; i++) {
      const s = s0 + r() * (s1 - s0), x = this._px(s) + (r() - .5) * 300, h = ctx.H(x, s);
      if (h < 0) continue;
      if (h < 14 && r() < .25) { const rot = r() * 6.3, sc = .8 + r() * .5; add('walls', x, s, { rot, sc }); add('roof', x, s, { rot, sc, col: r() < .6 ? '#c0583e' : '#5a6f8a' }); }
      else { const n = 3 + Math.floor(r() * 4); for (let j = 0; j < n; j++) add('tree', x + (r() - .5) * 8, s + (r() - .5) * 8, { sc: .8 + r() * .8, col: r() < .5 ? '#3f7a44' : '#5a9446' }); }
    }
    // clouds at the flock's height: some to fly past, some to fly through
    for (let i = 0; i < 3; i++) {
      const s = s0 + r() * (s1 - s0), near = r() < .4, x = this._px(s) + (near ? (r() - .5) * 30 : (r() < .5 ? -1 : 1) * (25 + r() * 160));
      add('cloud', x, s, { y: ctx.rideY(s) + (near ? 2 + r() * 8 : (r() - .5) * 30), sc: (near ? 2 : 3) + r() * 4, rot: r() * 6.3 });
    }
  },

  build(ctx) {
    this._px = ctx.line.pathX;
    const puff = (x, y, z, r) => new T.IcosahedronGeometry(r, 1).translate(x, y, z);
    const kinds = {
      tree: { geo: merge([new T.ConeGeometry(.9, 2.6, 5).translate(0, 1.6, 0), new T.CylinderGeometry(.12, .15, .5, 4).translate(0, .25, 0)]), mat: propMat() },
      walls: { geo: new T.BoxGeometry(2.4, 1.6, 3.4).translate(0, .8, 0), mat: propMat({ color: 0xf2ece0 }) },
      roof: { geo: new T.CylinderGeometry(0, 1.9, 1.3, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 1.35).translate(0, 2.2, 0), mat: propMat() },
      cloud: { geo: merge([puff(0, 0, 0, 1.4), puff(1.3, -.2, .3, 1.1), puff(-1.3, -.25, -.2, 1), puff(.4, .7, -.3, .9), puff(-.6, .5, .6, .8)]), mat: propMat({ color: 0xffffff, transparent: true, opacity: .92, emissive: 0x404048 }) },
    };

    // a low-poly bird: body, head, beak, tail and two wings on pivots
    const wingGeo = new T.BufferGeometry();
    wingGeo.setAttribute('position', new T.BufferAttribute(new Float32Array([0, 0, -.3, 0, 0, .35, 1.4, 0, .25, 0, 0, -.3, 1.4, 0, .25, 1.9, 0, .55]), 3)); wingGeo.computeVertexNormals();
    function bird(col) {
      const b = new T.Group(); b.rotation.order = 'YXZ';
      const m = propMat({ color: col, side: T.DoubleSide });
      const body = new T.Mesh(new T.ConeGeometry(.22, 1.1, 5).rotateX(-Math.PI / 2), m); b.add(body);
      const head = new T.Mesh(new T.IcosahedronGeometry(.17, 0), m); head.position.set(0, .06, -.6); b.add(head);
      const beak = new T.Mesh(new T.ConeGeometry(.05, .22, 4).rotateX(-Math.PI / 2), propMat({ color: 0xf0a030 })); beak.position.set(0, .04, -.8); b.add(beak);
      const tail = new T.Mesh(new T.ConeGeometry(.2, .4, 3).rotateX(Math.PI / 2).scale(1.4, .2, 1), m); tail.position.z = .7; b.add(tail);
      const L = new T.Group(), Rr = new T.Group(); b.add(L, Rr);
      const wl = new T.Mesh(wingGeo, m); wl.scale.x = -1; L.add(wl); Rr.add(new T.Mesh(wingGeo, m));
      L.position.x = -.12; Rr.position.x = .12;
      b.userData = { L, R: Rr, ph: Math.random() * 6 }; ctx.scene.add(b); return b;
    }
    const lead = bird(0xf6f2ea);
    const SLOTS = [[-1.6, 1.6], [1.6, 1.6], [-3.2, 3.2], [3.2, 3.2], [-4.8, 4.8], [4.8, 4.8], [-6.4, 6.4]];
    const follow = SLOTS.map(([x, z], i) => { const b = bird(i % 2 ? 0xd9d4ca : 0xe8e2d6); b.userData.slot = [x, z]; b.userData.p = new T.Vector3(); b.scale.setScalar(.85); return b; });
    let flap = 0; const V = new T.Vector3();
    const wings = (b, ph, amp) => { const a = Math.sin(ph) * amp; b.userData.L.rotation.z = a; b.userData.R.rotation.z = -a; };
    return {
      kinds,
      update(rd, dt, wx, t) {
        // wingbeats from effort: hard efforts beat fast and deep, easing off glides with wings held out
        const beat = rd.eff > .45 ? 2 + rd.eff * 4 : 0;
        flap += dt * beat * 2 * Math.PI * .5;
        const amp = rd.eff > .45 ? .35 + rd.eff * .4 : .05;
        lead.position.set(rd.x, rd.y, -rd.s); lead.rotation.set(rd.pitch, -rd.yaw, rd.bank * 1.2);
        wings(lead, flap, amp);
        const fx = Math.sin(rd.yaw), fz = -Math.cos(rd.yaw);
        for (const b of follow) {
          const [sx, sz] = b.userData.slot, u = b.userData;
          V.set(rd.x + -fz * sx - fx * sz, rd.y - sz * .15 + .3 * Math.sin(t * 1.3 + u.ph), -rd.s - fz * sz + fx * sx);
          if (!u.init) { u.p.copy(V); u.init = true; }
          u.p.lerp(V, Math.min(1, dt * 2.5));
          b.position.copy(u.p); b.rotation.set(rd.pitch, -rd.yaw, rd.bank * 1.2 + .1 * Math.sin(t + u.ph));
          wings(b, flap - sz * .5 + u.ph * .2, amp);
        }
      },
    };
  },
};
