// The Lantern-bearer: a small cloaked figure on a sail-sled, carrying a light across a faded land of dunes and meadows.
// The land comes back to life behind you: colour returns, flowers open, the lanterns along the way light up.
import * as T from 'three';
import { fbm, smooth, propMat, merge, glowSprite } from './common.js';

const C = h => new T.Color(h);
const SAND = C('#e9c48e'), MEADOW = C('#9cc46a'), MEADOW2 = C('#c3cf72'), ROCK = C('#b597a4'), FAR = C('#a99bc8'), FADE = C('#8f8ba3');
const tmp = new T.Color();
function fadeOf(c) { const l = c.r * .3 + c.g * .59 + c.b * .11; return tmp.setRGB(l, l, l).lerp(FADE, .55).multiplyScalar(.92); }

export default {
  id: 'lantern', name: 'Lantern-bearer',
  who: 'A small cloaked traveller on a sail-sled, carrying a light.',
  blurb: 'The land is faded. Behind you colour returns, flowers open and the old lanterns along the way light up. Best at dusk and in the rain.',
  tod: .52, bloom: { width: 26, ramp: 7, glow: 13, lead: 3 }, fog: [70, 430],
  cam: { back: 10, up: 3.6, side: 1.8, look: 22, lookUp: 1.8 },

  height(x, s, dx, R, seed) {
    const a = Math.abs(dx), m = smooth(5, 38, a);
    const dunes = 7 * fbm(x / 55, s / 55, seed + 11) + 3.5 * Math.abs(fbm(x / 24 + s / 70, s / 30, seed + 12, 3));
    const far = smooth(70, 200, a) * 30 * (.55 + .45 * fbm(x / 130, s / 130, seed + 13, 3));
    return R + m * dunes + far + .25 * fbm(x / 7, s / 7, seed + 14, 2);
  },
  colour(out, x, s, h, ny, dx, R, seed) {
    const a = Math.abs(dx), n = fbm(x / 40, s / 40, seed + 15, 2);
    let c;
    if (ny < .82) c = ROCK;
    else if (a > 110) c = FAR;
    else if (ny > .94 && n > -.15) c = n > .25 ? MEADOW2 : MEADOW;
    else c = SAND;
    out[0] = c.r; out[1] = c.g; out[2] = c.b; const f = fadeOf(c); out[3] = f.r; out[4] = f.g; out[5] = f.b;
  },
  scatter(s0, s1, r, add) {
    // flowers and grass near the path, rocks and lone trees around, ruined arches out on the dunes, a lantern post now and then
    for (let i = 0; i < 70; i++) {
      const s = s0 + r() * (s1 - s0), dx = (r() - .5) * 2 * (3 + r() * 30), x = this._px(s) + dx;
      const pick = r();
      if (pick < .45) add('flower', x, s, { sc: .5 + r() * .6, col: ['#ff9fb4', '#ffe07a', '#fff4ea', '#c9a2ff'][i % 4], fcol: '#8d8a99', d: r() * 6 });
      else add('grass', x, s, { sc: .6 + r() * .8, col: '#7eaf55', fcol: '#8a8796', d: r() * 3 });
    }
    for (let i = 0; i < 10; i++) {
      const s = s0 + r() * (s1 - s0), side = r() < .5 ? -1 : 1, dx = side * (8 + r() * 90), x = this._px(s) + dx;
      if (r() < .55) add('rock', x, s, { sc: .6 + r() * 1.8, tilt: r() * .4, col: '#a993a2', fcol: '#7e7b8c' });
      else { const sc = .8 + r() * .7, rot = r() * 6.3; add('trunk', x, s, { sc, rot, col: '#7a5a48', fcol: '#6e6a78' }); add('canopy', x, s, { sc, rot, col: r() < .5 ? '#6fae5a' : '#e0a050', fcol: '#858195' }); }
    }
    if (r() < .5) { const s = s0 + r() * (s1 - s0), dx = (r() < .5 ? -1 : 1) * (30 + r() * 80); add('arch', this._px(s) + dx, s, { sc: 1.5 + r(), rot: r() * 3, col: '#c9b4b8', fcol: '#8a8698' }); }
    // a lantern post every so often, just off the path
    const k0 = Math.ceil(s0 / 55), k1 = Math.floor((s1 - .01) / 55);
    for (let k = k0; k <= k1; k++) { const s = k * 55, x = this._px(s) + (k & 1 ? 3.2 : -3.2); add('post', x, s, { rot: 0, col: '#5b4a44', fcol: '#5b5866' }); add('lamp', x, s, { y: this._H(x, s) + 2.25, rot: 0, col: '#ffd27a', fcol: '#4c4a58', d: 1 }); }
  },

  build(ctx) {
    this._px = ctx.line.pathX; this._H = ctx.H;
    const kinds = {
      flower: { geo: merge([0, 1, 2].map(i => new T.IcosahedronGeometry(.14, 0).translate(Math.cos(i * 2.1) * .16, .12 + i * .05, Math.sin(i * 2.1) * .16))), mat: propMat(), bloom: true, grow: (b, it) => .3 + .7 * smooth(0, 3, b - it.d) },
      grass: { geo: merge([0, 1, 2].map(i => new T.ConeGeometry(.06, .6, 3).translate(Math.cos(i * 2.1) * .1, .3, Math.sin(i * 2.1) * .1))), mat: propMat(), bloom: true, grow: (b, it) => .6 + .4 * smooth(0, 3, b - it.d) },
      rock: { geo: new T.DodecahedronGeometry(1, 0).scale(1, .6, 1), mat: propMat(), bloom: true },
      trunk: { geo: new T.CylinderGeometry(.12, .18, 1.6, 5).translate(0, .8, 0), mat: propMat(), bloom: true },
      canopy: { geo: new T.IcosahedronGeometry(1.1, 0).scale(1, .9, 1).translate(0, 2.2, 0), mat: propMat(), bloom: true },
      arch: { geo: merge([new T.BoxGeometry(.8, 4, .8).translate(-1.6, 2, 0), new T.BoxGeometry(.8, 4, .8).translate(1.6, 2, 0), new T.BoxGeometry(4.4, .7, .9).translate(0, 4.3, 0), new T.BoxGeometry(.7, 2.2, .7).translate(3.6, 1.1, .4)]), mat: propMat(), bloom: true },
      post: { geo: merge([new T.BoxGeometry(.14, 2.1, .14).translate(0, 1.05, 0), new T.BoxGeometry(.5, .1, .1).translate(.2, 2.1, 0)]), mat: propMat(), bloom: true },
      lamp: { geo: new T.OctahedronGeometry(.2, 0).translate(.4, -.15, 0), mat: new T.MeshBasicMaterial(), bloom: true },
    };

    // the rider: a sail-sled with a cloaked figure and a lantern on the mast arm
    const g = new T.Group(); g.rotation.order = 'YXZ'; ctx.scene.add(g);
    const wood = propMat({ color: 0x8a5d3b }), cloak = propMat({ color: 0xc0583a }), cream = propMat({ color: 0xf2e6cf, side: T.DoubleSide }), skin = propMat({ color: 0xf0c9a0 });
    const board = new T.Mesh(new T.BoxGeometry(.6, .1, 1.8), wood); board.position.y = .12; g.add(board);
    const runner = new T.Mesh(new T.BoxGeometry(.08, .08, 1.9), wood); runner.position.set(.22, .03, 0); g.add(runner, runner.clone().translateX(-.44));
    const body = new T.Mesh(new T.ConeGeometry(.32, 1.0, 6), cloak); body.position.set(0, .68, .35); g.add(body);
    const head = new T.Mesh(new T.IcosahedronGeometry(.17, 0), skin); head.position.set(0, 1.25, .35); g.add(head);
    const hood = new T.Mesh(new T.ConeGeometry(.22, .45, 6), cloak); hood.position.set(0, 1.38, .4); hood.rotation.x = -.35; g.add(hood);
    const mast = new T.Mesh(new T.CylinderGeometry(.04, .05, 2.6, 5), wood); mast.position.set(0, 1.4, -.35); g.add(mast);
    const sailShape = new T.Shape(); sailShape.moveTo(-.75, 0); sailShape.lineTo(0, 2.1); sailShape.lineTo(.75, 0); sailShape.lineTo(-.75, 0); // running before the wind: the sail faces back at you
    const sail = new T.Mesh(new T.ShapeGeometry(sailShape), cream); sail.position.set(0, .5, -.3); g.add(sail);
    const arm = new T.Mesh(new T.BoxGeometry(.04, .04, .8), wood); arm.position.set(0, 2.62, -.7); g.add(arm);
    const lantern = new T.Mesh(new T.OctahedronGeometry(.13, 0), new T.MeshBasicMaterial({ color: 0xffe2a0 })); lantern.position.set(0, 2.4, -1.05); g.add(lantern);
    const glow = glowSprite(0xffc870, 2.4, .9); lantern.add(glow);

    let bob = 0;
    return {
      kinds, lamp: { obj: lantern, col: 0xffc070, r: 15, k: 1 },
      update(rd, dt, wx, t) {
        bob += dt * (1.5 + rd.v * .3);
        g.position.set(rd.x, rd.y + (rd.air ? 0 : .02 * Math.sin(bob * 3)), -rd.s);
        g.rotation.set(rd.pitch * .8, -rd.yaw, rd.bank * .5);
        sail.scale.x = .85 + Math.min(.35, rd.v * .02) + .04 * Math.sin(t * 3);
        lantern.position.x = .05 * Math.sin(t * 2.3); lantern.rotation.y = t;
        glow.material.opacity = .75 + .2 * Math.sin(t * 5.1) * Math.sin(t * 2.3);
        body.rotation.x = -.1 - rd.eff * .15;
      },
    };
  },
};
