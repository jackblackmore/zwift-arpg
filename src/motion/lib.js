// Drawing helpers for the movement demos: thick glowing lines (ribbons), filled shapes, the warping floor grid, particles.
import * as T from 'three';

export const add = (c, o = 1) => new T.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });

// A strip of quads along a polyline in the floor plane (x, z), rebuilt in place when the points move.
export class Ribbon {
  constructor(n, mat, closed = false) {
    this.n = n; this.closed = closed; this.pos = new Float32Array(n * 6);
    const g = this.g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(this.pos, 3));
    const idx = []; for (let i = 0; i < (closed ? n : n - 1); i++) { const a = i * 2, b = ((i + 1) % n) * 2; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    g.setIndex(idx); this.mesh = new T.Mesh(g, mat); this.mesh.frustumCulled = false;
  }
  // pts: [[x, z], ...] (n of them); w: width, or a function of the point's index
  set(pts, w) {
    const n = this.n, P = this.pos, L = pts.length;
    for (let i = 0; i < n; i++) {
      const p = pts[Math.min(i, L - 1)];
      const a = this.closed ? pts[(i - 1 + n) % n] : pts[Math.max(0, Math.min(i, L - 1) - 1)], b = this.closed ? pts[(i + 1) % n] : pts[Math.min(L - 1, i + 1)];
      let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; const nx = -dz / l, nz = dx / l, h = (typeof w === 'function' ? w(i) : w) / 2, o = i * 6;
      P[o] = p[0] + nx * h; P[o + 1] = 0; P[o + 2] = p[1] + nz * h; P[o + 3] = p[0] - nx * h; P[o + 4] = 0; P[o + 5] = p[1] - nz * h;
    }
    this.g.attributes.position.needsUpdate = true; return this;
  }
}
// A fixed glowing outline (closed) and a faint fill for a shape given as [[x, z], ...].
export function outline(pts, w, col, o = 1) { return new Ribbon(pts.length, add(col, o), true).set(pts, w).mesh; }
export function fill(pts, col, o = .15) {
  const m = new T.Mesh(new T.ShapeGeometry(new T.Shape(pts.map(([x, z]) => new T.Vector2(x, z)))), add(col, o)); m.rotation.x = Math.PI / 2; return m;
}
export const circle = (n, r, f = () => 1) => Array.from({ length: n }, (_, i) => { const a = i / n * 6.2832; return [Math.sin(a) * r * f(a), Math.cos(a) * r * f(a)]; });

export function glowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.35, 'rgba(255,255,255,.5)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new T.CanvasTexture(c);
}
export function glowSprite(col, s) { const m = new T.Sprite(new T.SpriteMaterial({ map: glowTex(), color: col, blending: T.AdditiveBlending, depthWrite: false, transparent: true })); m.scale.set(s, s, 1); return m; }

export function rng(s) { return () => (s = (s * 16807) % 2147483647) / 2147483647; }

// The floor grid, bent by gravity wells: up to 8 wells of (x, z, strength, radius). Pulls lines in and sinks them, and heats their colour.
export function warpGrid(w, d, step, col, hot) {
  const P = [], seg = .4;
  for (let x = -w / 2; x <= w / 2 + 1e-6; x += step) for (let z = -d / 2; z < d / 2 - 1e-6; z += seg) P.push(x, 0, z, x, 0, z + seg);
  for (let z = -d / 2; z <= d / 2 + 1e-6; z += step) for (let x = -w / 2; x < w / 2 - 1e-6; x += seg) P.push(x, 0, z, x + seg, 0, z);
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
  const wells = Array.from({ length: 8 }, () => new T.Vector4(0, 0, 0, 1));
  const mat = new T.ShaderMaterial({
    uniforms: { wells: { value: wells }, col: { value: new T.Color(col) }, hot: { value: new T.Color(hot) } },
    vertexShader: `uniform vec4 wells[8]; varying float vW;
      void main(){ vec3 p = position; float w = 0.;
        for (int i = 0; i < 8; i++) { vec4 q = wells[i]; vec2 d = q.xy - p.xz; float f = q.z * exp(-dot(d, d) / (q.w * q.w)); w += f; p.xz += d * min(f * .45, .8); }
        p.y -= w * 1.4; vW = w; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    fragmentShader: `uniform vec3 col, hot; varying float vW; void main(){ gl_FragColor = vec4(mix(col, hot, clamp(vW * 1.2, 0., 1.)), 1.); }`,
  });
  const m = new T.LineSegments(g, mat); m.frustumCulled = false;
  return { mesh: m, set(list) { for (let i = 0; i < 8; i++) { const q = list[i]; if (q) wells[i].set(q[0], q[1], q[2], q[3]); else wells[i].set(0, 0, 0, 1); } } };
}

// A pool of additive glowing particles that fly, slow and fade.
export function particles(scene, max = 600) {
  const pos = new Float32Array(max * 3), col = new Float32Array(max * 3), P = [];
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('color', new T.BufferAttribute(col, 3));
  const pts = new T.Points(g, new T.PointsMaterial({ size: .45, map: glowTex(), vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false }));
  pts.frustumCulled = false; scene.add(pts);
  for (let i = 0; i < max; i++) P.push({ x: 0, z: 0, y: -50, vx: 0, vz: 0, l: 0, ml: 1, c: new T.Color() });
  let next = 0; const tmp = new T.Color();
  return {
    burst(x, z, c, n = 14, sp = 5, life = .6) { for (let i = 0; i < n; i++) { const p = P[next++ % max], a = Math.random() * 6.283, s = sp * (.3 + Math.random() * .7); Object.assign(p, { x, z, y: .2, vx: Math.sin(a) * s, vz: Math.cos(a) * s, l: life * (.6 + Math.random() * .4), ml: life }); p.c.setHex(c); } },
    spray(x, z, vx, vz, c, life = .5) { const p = P[next++ % max]; Object.assign(p, { x, z, y: .15, vx, vz, l: life, ml: life }); p.c.setHex(c); },
    trail(x, z, c, life = .35) { const p = P[next++ % max]; Object.assign(p, { x, z, y: .1, vx: 0, vz: 0, l: life, ml: life }); p.c.setHex(c); },
    update(dt) {
      for (let i = 0; i < max; i++) {
        const p = P[i]; if (p.l > 0) { p.l -= dt; p.x += p.vx * dt; p.z += p.vz * dt; p.vx *= .92; p.vz *= .92; }
        const k = Math.max(0, p.l / p.ml); tmp.copy(p.c).multiplyScalar(k);
        pos[i * 3] = p.x; pos[i * 3 + 1] = p.l > 0 ? p.y : -50; pos[i * 3 + 2] = p.z; col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
      }
      g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = true;
    },
  };
}
