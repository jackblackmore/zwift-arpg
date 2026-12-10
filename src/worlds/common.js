// World tests (/worlds/): shared pieces. Noise, the riding line every world follows, the day cycle's palettes and the sky.
// Everything is generated from a seed, so the same seed always gives the same journey.
import * as T from 'three';

// ---------- noise ----------
export function hash(i, j, seed) {
  let h = Math.imul(i | 0, 374761393) ^ Math.imul(j | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export function vnoise(x, y, seed) { // 0..1
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(i, j, seed), b = hash(i + 1, j, seed), c = hash(i, j + 1, seed), d = hash(i + 1, j + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, seed, oct = 4) { // about -1..1
  let s = 0, a = .5, f = 1, n = 0;
  for (let o = 0; o < oct; o++) { s += (vnoise(x * f, y * f, seed + o * 31) * 2 - 1) * a; n += a; a *= .5; f *= 2.03; }
  return s / n;
}
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export function rng(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 >>> 0) >>> 0) / 4294967296; }

// ---------- the path and the riding line ----------
// s is distance travelled (metres); the world runs towards -z, so a point at distance s sits at z = -s.
// The path meanders gently left and right; the riding line rises and falls: long climbs and descents,
// with stretches of rolling swells (the sweet-spot rhythm) and calmer stretches between.
export function makeLine(seed) {
  const pathX = s => 22 * Math.sin(s / 190 + seed) + 9 * Math.sin(s / 71 + seed * 2.3);
  const roll = s => smooth(.42, .62, vnoise(s / 420, 3.3, seed + 2)); // 0 calm .. 1 rolling swells
  const R = s => {
    const base = 16 * fbm(s / 340, .5, seed + 1, 3);
    const k = roll(s);
    const swell = k * 1.5 * Math.sin(s * 2 * Math.PI / 40) + (1 - k) * .55 * Math.sin(s * 2 * Math.PI / 85 + 1);
    return base + swell + 1.2 * fbm(s / 70, 9.1, seed + 3, 2);
  };
  return { pathX, R, roll };
}

// ---------- the day cycle ----------
// tod 0..1: 0 dawn, .25 midday, .5 golden hour, .64 dusk, .75-.93 night, back to dawn.
const C = h => new T.Color(h);
export const BASE_PAL = [
  { t: 0, top: '#6a7fb8', hor: '#f4b6a0', sun: '#ffb38a', i: .85, amb: '#8a8fb0' },
  { t: .25, top: '#5fa8e6', hor: '#d4e8f2', sun: '#fff4e0', i: 1.1, amb: '#a9b6c8' },
  { t: .5, top: '#6d8fd0', hor: '#ffd29a', sun: '#ffc27a', i: 1.0, amb: '#a69a9a' },
  { t: .64, top: '#3b3f7a', hor: '#f08a6a', sun: '#ff8a5a', i: .65, amb: '#7a6a8a' },
  { t: .75, top: '#0b1030', hor: '#2a3460', sun: '#9fb4ff', i: .28, amb: '#2c3354' },
  { t: .93, top: '#0d1236', hor: '#2c3664', sun: '#9fb4ff', i: .28, amb: '#2c3354' },
  { t: 1, top: '#6a7fb8', hor: '#f4b6a0', sun: '#ffb38a', i: .85, amb: '#8a8fb0' },
];
export function makePalette(stops = BASE_PAL) {
  const S = stops.map(p => ({ t: p.t, top: C(p.top), hor: C(p.hor), sun: C(p.sun), i: p.i, amb: C(p.amb) }));
  const out = { top: new T.Color(), hor: new T.Color(), sun: new T.Color(), amb: new T.Color(), i: 1, night: 0, dir: new T.Vector3() };
  return tod => {
    tod = ((tod % 1) + 1) % 1;
    let k = 0; while (k < S.length - 2 && S[k + 1].t <= tod) k++;
    const a = S[k], b = S[k + 1], f = smooth(0, 1, (tod - a.t) / (b.t - a.t));
    out.top.copy(a.top).lerp(b.top, f); out.hor.copy(a.hor).lerp(b.hor, f); out.sun.copy(a.sun).lerp(b.sun, f); out.amb.copy(a.amb).lerp(b.amb, f);
    out.i = lerp(a.i, b.i, f);
    out.night = smooth(.66, .76, tod) * (1 - smooth(.94, 1, tod));
    // the light: the sun crosses the sky ahead of the rider during the day (so evenings are backlit), the moon at night
    let el, az;
    if (tod < .7) { el = Math.sin(Math.PI * tod / .7) * 1.05 + .04; az = lerp(.15, .75, tod / .7) * Math.PI; }
    else { const m = (tod - .7) / .3; el = .2 + .4 * Math.sin(Math.PI * m); az = lerp(.3, .7, m) * Math.PI; }
    out.dir.set(Math.cos(az) * Math.cos(el), Math.sin(el), -Math.sin(az) * Math.cos(el)).normalize();
    return out;
  };
}

// ---------- the sky: a gradient dome that follows the camera, a sun (or moon) and stars at night ----------
export function makeSky() {
  const u = { uTop: { value: new T.Color() }, uHor: { value: new T.Color() }, uLow: { value: new T.Color() }, uSunDir: { value: new T.Vector3(0, 1, 0) }, uSunCol: { value: new T.Color() }, uNight: { value: 0 }, uGrey: { value: 0 } };
  const m = new T.Mesh(new T.SphereGeometry(800, 32, 16), new T.ShaderMaterial({
    uniforms: u, side: T.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uTop, uHor, uLow, uSunDir, uSunCol; uniform float uNight, uGrey; varying vec3 vD;
      void main(){ vec3 d = normalize(vD); float h = d.y;
        vec3 c = mix(uHor, uTop, smoothstep(0.0, 0.55, h));
        if (h < 0.0) c = mix(uHor, uLow, smoothstep(0.0, -0.25, h));
        float sd = max(dot(d, uSunDir), 0.0);
        c += uSunCol * (smoothstep(0.99992, 0.99996, sd) * 1.2 * (1.0 - uGrey) + pow(sd, 10.0) * 0.28 * (1.0 - uGrey * .7));
        vec3 p = floor(d * 260.0); float st = fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        c += vec3(step(0.9975, st)) * uNight * smoothstep(0.02, 0.25, h) * (1.0 - uGrey);
        float g = dot(c, vec3(0.3, 0.59, 0.11)); c = mix(c, vec3(g) * vec3(0.92, 0.95, 1.0), uGrey);
        gl_FragColor = vec4(c, 1.0); }`,
  }));
  m.renderOrder = -1; m.frustumCulled = false;
  return { mesh: m, u };
}

// ---------- the ground material: flat-shaded low-poly, faded until the rider brings it to life ----------
// Each face carries a vivid and a faded colour and its distance from the path. Faces near the path turn vivid once
// the rider has passed (and around the rider while they're there); worlds without that look set uBloom to 0.
export function groundMaterial() {
  const u = {
    uSunDir: { value: new T.Vector3(0, 1, 0) }, uSunCol: { value: new T.Color(1, 1, 1) }, uAmb: { value: new T.Color(.5, .5, .5) },
    uFogCol: { value: new T.Color() }, uFogNear: { value: 60 }, uFogFar: { value: 420 }, uGrey: { value: 0 }, uSelf: { value: 0 },
    uRider: { value: new T.Vector3() }, uRiderS: { value: 0 }, uBloom: { value: 1 }, uLead: { value: 0 }, uWidth: { value: 20 }, uRamp: { value: 6 }, uGlow: { value: 12 },
    uLampPos: { value: new T.Vector3() }, uLampCol: { value: new T.Color(0, 0, 0) }, uLampR: { value: 14 },
  };
  const mat = new T.ShaderMaterial({
    uniforms: u,
    vertexShader: `attribute vec3 vivid; attribute vec3 faded; attribute float pd;
      uniform vec3 uRider; uniform float uRiderS, uBloom, uWidth, uRamp, uGlow, uLead;
      varying vec3 vCol; varying vec3 vN; varying vec3 vW; varying float vDepth;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
        float behind = uRiderS + w.z;
        float b = smoothstep(-uLead - 2.0, uRamp - uLead, behind) * (1.0 - smoothstep(uWidth * 0.55, uWidth, pd));
        b = max(b, 1.0 - smoothstep(uGlow * 0.4, uGlow, length(w.xz - uRider.xz)));
        vCol = mix(faded, vivid, mix(1.0, b, uBloom));
        vec4 mv = viewMatrix * w; vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uSunDir, uSunCol, uAmb, uFogCol, uLampPos, uLampCol; uniform float uFogNear, uFogFar, uGrey, uLampR, uSelf;
      varying vec3 vCol; varying vec3 vN; varying vec3 vW; varying float vDepth;
      void main(){ vec3 n = normalize(vN); float d = max(dot(n, uSunDir), 0.0);
        vec3 c = vCol * (uAmb + uSunCol * d + uSelf);
        float l = max(0.0, 1.0 - length(vW - uLampPos) / uLampR); c += vCol * uLampCol * l * l;
        float g = dot(c, vec3(0.3, 0.59, 0.11)); c = mix(c, vec3(g) * vec3(0.9, 0.94, 1.0), uGrey);
        c = mix(c, uFogCol, smoothstep(uFogNear, uFogFar, vDepth));
        gl_FragColor = vec4(c, 1.0); }`,
  });
  return { mat, u };
}

// A soft round glow sprite (lanterns, the sun shaft's haze, seeds).
let glowTex = null;
export function glowSprite(color, size, opacity = 1) {
  if (!glowTex) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.35, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64); glowTex = new T.CanvasTexture(c);
  }
  const s = new T.Sprite(new T.SpriteMaterial({ map: glowTex, color, transparent: true, opacity, depthWrite: false, blending: T.AdditiveBlending }));
  s.scale.set(size, size, 1); return s;
}

// Flat-shaded material for props (instanced; per-instance colours).
export const propMat = (opts = {}) => new T.MeshPhongMaterial({ flatShading: true, shininess: 0, specular: 0x000000, ...opts });
// Merge simple geometries (r128 has no mergeBufferGeometries in core): non-indexed, positions and normals only.
export function merge(geos) {
  const parts = geos.map(g => (g.index ? g.toNonIndexed() : g));
  let n = 0; for (const g of parts) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3); let o = 0;
  for (const g of parts) { pos.set(g.attributes.position.array, o); o += g.attributes.position.array.length; }
  const out = new T.BufferGeometry(); out.setAttribute('position', new T.BufferAttribute(pos, 3)); out.computeVertexNormals(); return out;
}
