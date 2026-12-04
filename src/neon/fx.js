// Shared neon effects (the boss fight test and the look test): fat-line helpers, glow textures, streak and shard particles, embers, lightning,
// a camera-facing ribbon trail, the warping floor grid, faceted crystal and fresnel shell materials, and the final post pass.
import * as T from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';

export const mats = []; // every LineMaterial, so resize can set their resolution
export function lmat(c, w, o = 1, vc = false) {
  const m = new LineMaterial({ color: c, linewidth: w, transparent: true, opacity: o, blending: T.AdditiveBlending, depthWrite: false, vertexColors: vc });
  mats.push(m); return m;
}
export const add = (c, o = 1) => new T.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });
export function rng(s) { return () => (s = (s * 16807) % 2147483647) / 2147483647; }

function canvasTex(draw) { const c = document.createElement('canvas'); c.width = c.height = 128; draw(c.getContext('2d')); return new T.CanvasTexture(c); }
export const glowTex = canvasTex(g => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, '#fff'); r.addColorStop(.25, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); });
export const ringTex = canvasTex(g => { const r = g.createRadialGradient(64, 64, 20, 64, 64, 64); r.addColorStop(0, 'rgba(255,255,255,0)'); r.addColorStop(.55, 'rgba(255,255,255,.9)'); r.addColorStop(.7, 'rgba(255,255,255,.25)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); });
export function sprite(col, s, tex = glowTex, o = 1) { const m = new T.Sprite(new T.SpriteMaterial({ map: tex, color: col, blending: T.AdditiveBlending, depthWrite: false, transparent: true, opacity: o })); m.scale.set(s, s, 1); return m; }

// Streaks: short glowing dashes drawn along their velocity; `orb` makes one swirl round a point (the hero).
export function streaks(scene, n) {
  const pos = new Float32Array(n * 6), col = new Float32Array(n * 6), P = [];
  for (let i = 0; i < n; i++) P.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, l: 0, ml: 1, r: 0, g: 0, b: 0, len: .05, drag: .96, grav: 0, orb: 0 });
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('color', new T.BufferAttribute(col, 3));
  const mesh = new T.LineSegments(geo, new T.LineBasicMaterial({ vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false }));
  mesh.frustumCulled = false; scene.add(mesh);
  let next = 0; const C = new T.Color();
  return {
    alive: 0,
    emit(x, y, z, vx, vy, vz, c, life, o = {}) {
      const p = P[next++ % n]; C.set(c);
      Object.assign(p, { x, y, z, vx, vy, vz, l: life, ml: life, r: C.r, g: C.g, b: C.b, len: o.len ?? .05, drag: o.drag ?? .96, grav: o.grav ?? 0, orb: o.orb ?? 0 });
    },
    update(dt, cx, cy, cz) {
      let a = 0;
      for (let i = 0; i < n; i++) {
        const p = P[i], o = i * 6;
        if (p.l <= 0) { pos[o + 1] = pos[o + 4] = -999; continue; }
        a++; p.l -= dt; const d = Math.pow(p.drag, dt * 60);
        if (p.orb) { const dx = cx - p.x, dy = cy - p.y, dz = cz - p.z, dl = Math.hypot(dx, dy, dz) || 1; p.vx += (dx / dl * .7 - dz / dl) * p.orb * dt; p.vy += dy / dl * p.orb * dt * .5; p.vz += (dz / dl * .7 + dx / dl) * p.orb * dt; }
        p.vx *= d; p.vy = p.vy * d - p.grav * dt; p.vz *= d; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        const k = Math.min(1, p.l / p.ml * 1.5);
        pos[o] = p.x; pos[o + 1] = p.y; pos[o + 2] = p.z; pos[o + 3] = p.x - p.vx * p.len; pos[o + 4] = p.y - p.vy * p.len; pos[o + 5] = p.z - p.vz * p.len;
        col[o] = p.r * k; col[o + 1] = p.g * k; col[o + 2] = p.b * k; col[o + 3] = p.r * k * .15; col[o + 4] = p.g * k * .15; col[o + 5] = p.b * k * .15;
      }
      this.alive = a; geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = true;
    },
  };
}

// Shards: tumbling glowing triangles (one instanced mesh).
export function shards(scene, n) {
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([0, .5, 0, -.35, -.3, 0, .4, -.25, .12], 3));
  const mesh = new T.InstancedMesh(g, new T.MeshBasicMaterial({ transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }), n);
  mesh.frustumCulled = false; scene.add(mesh);
  const P = [], M = new T.Matrix4(), Qt = new T.Quaternion(), V = new T.Vector3(), S = new T.Vector3(), A = new T.Vector3(), C = new T.Color();
  for (let i = 0; i < n; i++) { P.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 1, az: 0, s: 0, l: 0, ml: 1, sc: 1, c: new T.Color(), grav: 0 }); mesh.setColorAt(i, C.setRGB(0, 0, 0)); mesh.setMatrixAt(i, M.makeScale(0, 0, 0)); }
  mesh.count = 0; let next = 0;
  return {
    alive: 0,
    emit(x, y, z, vx, vy, vz, c, life, sc = .5, grav = 6) {
      const p = P[next++ % n]; A.set(Math.random() - .5, Math.random() - .5, Math.random() - .5).normalize();
      Object.assign(p, { x, y, z, vx, vy, vz, ax: A.x, ay: A.y, az: A.z, s: (Math.random() - .5) * 20, l: life, ml: life, sc: sc * (.4 + Math.random()), grav }); p.c.set(c);
    },
    update(dt, t) {
      let a = 0;
      for (let i = 0; i < n; i++) {
        const p = P[i]; if (p.l <= 0) continue; p.l -= dt;
        p.vx *= .985; p.vz *= .985; p.vy -= p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (p.y < .05) { p.y = .05; p.vy *= -.4; }
        const k = Math.max(0, p.l / p.ml); Qt.setFromAxisAngle(A.set(p.ax, p.ay, p.az), t * p.s);
        M.compose(V.set(p.x, p.y, p.z), Qt, S.setScalar(p.sc * (.4 + .6 * k))); mesh.setMatrixAt(a, M); mesh.setColorAt(a, C.copy(p.c).multiplyScalar(1.5 * k)); a++;
      }
      this.alive = a; mesh.count = a; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
  };
}

// Embers: soft glowing points that drift and fade.
export function embers(scene, n, size = .35) {
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), P = [];
  for (let i = 0; i < n; i++) P.push({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, l: 0, ml: 1, c: new T.Color() });
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('color', new T.BufferAttribute(col, 3));
  const pts = new T.Points(geo, new T.PointsMaterial({ size, map: glowTex, vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false }));
  pts.frustumCulled = false; scene.add(pts); let next = 0;
  return {
    alive: 0,
    emit(x, y, z, vx, vy, vz, c, life) { const p = P[next++ % n]; Object.assign(p, { x, y, z, vx, vy, vz, l: life, ml: life }); p.c.set(c); },
    update(dt) {
      let a = 0;
      for (let i = 0; i < n; i++) {
        const p = P[i], o = i * 3; if (p.l <= 0) { pos[o + 1] = -999; continue; }
        a++; p.l -= dt; p.vx *= .99; p.vy *= .99; p.vz *= .99; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        const k = Math.sin(Math.PI * Math.max(0, p.l / p.ml)); pos[o] = p.x; pos[o + 1] = p.y; pos[o + 2] = p.z; col[o] = p.c.r * k; col[o + 1] = p.c.g * k; col[o + 2] = p.c.b * k;
      }
      this.alive = a; geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = true;
    },
  };
}

// Lightning: jagged fat lines with a wide faint glow copy, re-jittered while they live.
export function lightning(scene, n) {
  const pool = Array.from({ length: n }, () => {
    const g = new LineGeometry(); g.setPositions(new Array(42).fill(0));
    const core = new Line2(g, lmat(0xe8fcff, 2.6)), glow = new Line2(g, lmat(0x40c8ff, 9, .22));
    core.visible = glow.visible = false; core.frustumCulled = glow.frustumCulled = false; scene.add(glow, core);
    return { g, core, glow, t: 0, ml: 1, a: new T.Vector3(), b: new T.Vector3(), jit: 0 };
  });
  let next = 0; const P = [];
  function shape(B) {
    P.length = 0; const dx = B.b.x - B.a.x, dy = B.b.y - B.a.y, dz = B.b.z - B.a.z, L = Math.hypot(dx, dy, dz), amp = L * B.jit;
    for (let i = 0; i < 14; i++) { const k = i / 13, e = Math.sin(Math.PI * k); P.push(B.a.x + dx * k + (Math.random() - .5) * amp * e, B.a.y + dy * k + (Math.random() - .5) * amp * e, B.a.z + dz * k + (Math.random() - .5) * amp * e); }
    B.g.setPositions(P);
  }
  return {
    fire(a, b, col = 0xe8fcff, glowCol = 0x40c8ff, life = .12, w = 1, jit = .12) {
      const B = pool[next++ % n]; B.a.copy(a); B.b.copy(b); B.t = B.ml = life; B.jit = jit;
      B.core.material.color.set(col); B.glow.material.color.set(glowCol); B.core.material.linewidth = 2.6 * w; B.glow.material.linewidth = 9 * w;
      shape(B); B.core.visible = B.glow.visible = true; return B;
    },
    update(dt) {
      for (const B of pool) {
        if (B.t <= 0) continue; B.t -= dt;
        if (B.t <= 0) { B.core.visible = B.glow.visible = false; continue; }
        if (Math.random() < .5) shape(B); const k = B.t / B.ml; B.core.material.opacity = .4 + .6 * k; B.glow.material.opacity = .25 * k;
      }
    },
  };
}

// A ribbon that always faces the camera, along a list of points: a soft-edged beam with a white-hot core.
export function ribbon(scene, n, col) {
  const pos = new Float32Array(n * 6), side = new Float32Array(n * 2), age = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { side[i * 2] = 1; side[i * 2 + 1] = -1; age[i * 2] = age[i * 2 + 1] = i / (n - 1); }
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('side', new T.BufferAttribute(side, 1)); geo.setAttribute('age', new T.BufferAttribute(age, 1));
  const idx = []; for (let i = 0; i < n - 1; i++) { const a = i * 2, b = a + 2; idx.push(a, b, a + 1, a + 1, b, b + 1); } geo.setIndex(idx);
  const U = { col: { value: new T.Color(col) }, op: { value: 1 } };
  const mesh = new T.Mesh(geo, new T.ShaderMaterial({ uniforms: U, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide,
    vertexShader: 'attribute float side; attribute float age; varying float vS; varying float vA; void main(){ vS = side; vA = age; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform vec3 col; uniform float op; varying float vS; varying float vA; void main(){ float e = 1. - abs(vS), f = pow(1. - vA, 1.6); vec3 c = col * pow(e, 1.5) + vec3(1.) * pow(e, 8.) * .9; gl_FragColor = vec4(c * f * op * .85, 1.); }' }));
  mesh.frustumCulled = false; scene.add(mesh);
  const t = new T.Vector3(), s = new T.Vector3(), v = new T.Vector3();
  return {
    mesh, U,
    set(hist, camPos, width) {
      const L = hist.length; if (L < 2) return;
      for (let i = 0; i < n; i++) {
        const j = Math.min(i, L - 1), p = hist[j], a = hist[Math.max(0, j - 1)], b = hist[Math.min(L - 1, j + 1)];
        t.subVectors(a, b); v.subVectors(camPos, p); s.crossVectors(t, v).normalize().multiplyScalar(width(i / (n - 1)) * (i < L ? 1 : 0));
        const o = i * 6; pos[o] = p.x + s.x; pos[o + 1] = p.y + s.y; pos[o + 2] = p.z + s.z; pos[o + 3] = p.x - s.x; pos[o + 4] = p.y - s.y; pos[o + 5] = p.z - s.z;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

// The floor: a dense line grid that sinks into gravity wells, ripples from shockwaves, curls up at the edges into a bowl,
// cyan on the hero's side and magenta to orange on the boss's.
export function grid(step) {
  const P = [], seg = step * .4, X0 = -48, X1 = 40, Z0 = -46, Z1 = 22;
  for (let x = X0; x <= X1 + 1e-6; x += step) for (let z = Z0; z < Z1 - 1e-6; z += seg) P.push(x, 0, z, x, 0, z + seg);
  for (let z = Z0; z <= Z1 + 1e-6; z += step) for (let x = X0; x < X1 - 1e-6; x += seg) P.push(x, 0, z, x + seg, 0, z);
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(P, 3));
  const U = { wells: { value: Array.from({ length: 6 }, () => new T.Vector4(0, 0, 0, 1)) }, rip: { value: Array.from({ length: 4 }, () => new T.Vector4(0, 0, 0, 0)) },
    hero: { value: new T.Vector3() }, boss: { value: new T.Vector3() }, camp: { value: new T.Vector3() }, t: { value: 0 }, bright: { value: 1 } };
  const mesh = new T.LineSegments(geo, new T.ShaderMaterial({ uniforms: U, transparent: true, blending: T.AdditiveBlending, depthWrite: false,
    vertexShader: `uniform vec4 wells[6]; uniform vec4 rip[4]; uniform vec3 hero, boss, camp; uniform float t;
      varying float vHot, vSide, vD, vRip;
      void main(){ vec3 p = position; float w = 0.;
        for (int i = 0; i < 6; i++) { vec4 q = wells[i]; vec2 d = q.xy - p.xz; float f = q.z * exp(-dot(d, d) / (q.w * q.w)); w += f; p.xz += d * min(f * .4, .7); }
        float rr = 0.; for (int i = 0; i < 4; i++) { vec4 r = rip[i]; float d = length(p.xz - r.xy) - r.z; rr += r.w * exp(-d * d * .35) * sin(d * 2.5); }
        p.y += -w * 2.6 + rr * .9 + pow(max(0., -p.z - 22.), 2.) * .045 + pow(max(0., abs(p.x + 4.) - 30.), 2.) * .04 + sin(p.x * .15 + t * .6) * sin(p.z * .17 - t * .4) * .25;
        float dh = length(p.xz - hero.xz), db = length(p.xz - boss.xz); vSide = clamp(dh / (dh + db + .001) * 1.7 - .35, 0., 1.);
        vHot = w; vRip = abs(rr); vec4 wp = modelMatrix * vec4(p, 1.); vD = length(wp.xyz - camp); gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `uniform float bright; varying float vHot, vSide, vD, vRip;
      void main(){ vec3 cy = vec3(.08, .5, 1.), mg = mix(vec3(.85, .08, .7), vec3(1., .42, .08), smoothstep(.72, 1., vSide));
        vec3 c = mix(cy, mg, vSide) * .32 + vec3(.55, .9, 1.) * min(vHot, 1.3) * .5 + vec3(1., .75, .9) * min(vRip, 1.) * .9;
        gl_FragColor = vec4(c * clamp(1.45 - vD / 85., 0., 1.) * bright, 1.); }` }));
  mesh.frustumCulled = false;
  return { mesh, U };
}

// Faceted glowing crystal: flat facets lit from above with a hot rim.
export function crystalMat(col) {
  return new T.ShaderMaterial({ uniforms: { col: { value: new T.Color(col) }, glow: { value: 1 } }, transparent: true,
    vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 col; uniform float glow; varying vec3 vN; varying vec3 vV; void main(){ vec3 n = normalize(vN); float l = .3 + .7 * max(0., dot(n, normalize(vec3(.3, .9, .4)))); float fr = pow(1. - abs(dot(n, normalize(vV))), 2.); gl_FragColor = vec4(col * (l * .9 + fr * 1.4) * glow, .9); }' });
}
// A shell that glows only round its rim (the shield bubble).
export function shellMat(col, o = .6) {
  return new T.ShaderMaterial({ uniforms: { col: { value: new T.Color(col) }, op: { value: o } }, transparent: true, blending: T.AdditiveBlending, depthWrite: false,
    vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 col; uniform float op; varying vec3 vN; varying vec3 vV; void main(){ float fr = pow(1. - abs(dot(normalize(vN), normalize(vV))), 3.); gl_FragColor = vec4(col * fr * op, 1.); }' });
}

// Final pass: chromatic fringing towards the edges, vignette, grain and a flash.
export const postShader = {
  uniforms: { tDiffuse: { value: null }, amt: { value: .004 }, time: { value: 0 }, flash: { value: 0 }, flashCol: { value: new T.Color(1, 1, 1) }, vig: { value: .9 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float amt, time, flash, vig; uniform vec3 flashCol; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){ vec2 c = vUv - .5; float r2 = dot(c, c); vec2 off = c * amt * (1. + r2 * 6.);
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      col *= 1. - vig * r2 * 1.5; col += (h(vUv * 900. + fract(time) * 37.) - .5) * .03; col += flashCol * flash;
      gl_FragColor = vec4(col, 1.); }`,
};
