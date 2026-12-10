// A detailed wolf made in code: a smooth body swept along a flexing spine (deep chest, tucked waist, a ruff at the neck),
// a sculpted head (muzzle, cheek fluff, ears, nose, eyes), wolf legs with paws (the hind legs bend at the hock),
// a bushy tail that streams out at speed, and fur from layered shells. Runs a rotary gallop: the spine gathers and stretches.
// makeWolf(opts) returns a Group whose userData has { body, legs, anim(dt, v, amp, t, onStep) } like the simple animals.
import * as T from 'three';

const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
// piecewise-linear profile: [[t, v], ...]
const prof = (P, t) => { for (let i = 1; i < P.length; i++) if (t <= P[i][0]) return lerp(P[i - 1][1], P[i][1], sm(P[i - 1][0], P[i][0], t)); return P[P.length - 1][1]; };

// ---------- fur: the same mesh drawn in layers, each pushed out along the normal; strands survive further out ----------
function furMaterials(lightU, layers, dens) {
  const mats = [];
  for (let i = 0; i <= layers; i++) {
    mats.push(new T.ShaderMaterial({
      uniforms: {
        uSunDir: lightU.uSunDir, uSunCol: lightU.uSunCol, uAmb: lightU.uAmb, uFogCol: lightU.uFogCol, uFogNear: lightU.uFogNear, uFogFar: lightU.uFogFar, uGrey: lightU.uGrey,
        uLayer: { value: i / layers }, uDens: { value: new T.Vector2(dens[0], dens[1]) }, uGlow: { value: new T.Color(0, 0, 0) },
      },
      vertexShader: `attribute vec3 fcol; attribute float flen; uniform float uLayer;
        varying vec3 vC; varying vec3 vN; varying vec2 vUv; varying float vD; varying vec3 vV;
        void main(){ vec3 p = position + normal * flen * uLayer; p.y -= uLayer * uLayer * flen * .35; p.z += uLayer * flen * .7; // strands lie back, towards the tail
          vec4 w = modelMatrix * vec4(p, 1.0); vN = normalize(mat3(modelMatrix) * normal); vC = fcol; vUv = uv;
          vec4 mv = viewMatrix * w; vD = -mv.z; vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uSunDir, uSunCol, uAmb, uFogCol, uGlow; uniform float uFogNear, uFogFar, uGrey, uLayer; uniform vec2 uDens;
        varying vec3 vC; varying vec3 vN; varying vec2 vUv; varying float vD; varying vec3 vV;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main(){
          if (uLayer > 0.0) { vec2 g = vUv * uDens; float r = h(floor(g)); vec2 f = fract(g) - .5;
            if (r < uLayer * .8 || length(f) > .75 * (1.0 - uLayer) + .1) discard; }
          vec3 n = normalize(vN);
          float wrap = max((dot(n, uSunDir) + .45) / 1.45, 0.0);
          float rim = pow(1.0 - max(dot(n, vV), 0.0), 3.0) * .35;
          vec3 c = vC * (uAmb + uSunCol * wrap) * mix(.78, 1.04, uLayer) + uSunCol * rim * vC + uGlow * (.4 + uLayer);
          float g = dot(c, vec3(.3, .59, .11)); c = mix(c, vec3(g) * vec3(.9, .94, 1.0), uGrey * .55);
          c = mix(c, uFogCol, smoothstep(uFogNear, uFogFar, vD));
          gl_FragColor = vec4(c, 1.0); }`,
    }));
  }
  return mats;
}
function furMeshes(geo, mats, parent) { const ms = mats.map(m => { const x = new T.Mesh(geo, m); x.frustumCulled = false; parent.add(x); return x; }); return ms; }

// A tube swept along points with a per-ring radius, colour and fur length; rebuilt in place each frame.
function tube(rings, segs) {
  const n = rings * segs, g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('normal', new T.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('fcol', new T.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('flen', new T.BufferAttribute(new Float32Array(n), 1));
  const uv = new Float32Array(n * 2), idx = [];
  for (let r = 0; r < rings; r++) for (let s = 0; s < segs; s++) {
    uv[(r * segs + s) * 2] = s / segs; uv[(r * segs + s) * 2 + 1] = r / (rings - 1);
    if (r < rings - 1) { const a = r * segs + s, b = r * segs + (s + 1) % segs, c = a + segs, d = b + segs; idx.push(a, c, b, b, c, d); }
  }
  g.setAttribute('uv', new T.BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}
const _T = new T.Vector3(), _S = new T.Vector3(), _U = new T.Vector3(), UP = new T.Vector3(0, 1, 0), _P = new T.Vector3();
// fill a tube: centre(i) -> Vector3, radii(i) -> [rx, ry, cy], colour(i, angle) -> [r,g,b], flen(i, angle)
function sweep(g, rings, segs, centre, radii, colour, fl, first) {
  const pos = g.attributes.position.array, col = g.attributes.fcol.array, len = g.attributes.flen.array;
  for (let r = 0; r < rings; r++) {
    const c = centre(r), nx = centre(Math.min(rings - 1, r + 1)), pv = centre(Math.max(0, r - 1));
    _T.subVectors(nx, pv).normalize(); _S.crossVectors(_T, UP).normalize(); _U.crossVectors(_S, _T).normalize();
    const [rx, ry, cy] = radii(r);
    for (let s = 0; s < segs; s++) {
      const a = s / segs * Math.PI * 2, o = (r * segs + s) * 3;
      _P.copy(c).addScaledVector(_U, Math.cos(a) * ry + cy).addScaledVector(_S, Math.sin(a) * rx);
      pos[o] = _P.x; pos[o + 1] = _P.y; pos[o + 2] = _P.z;
      if (first) { const k = colour(r, a); col[o] = k[0]; col[o + 1] = k[1]; col[o + 2] = k[2]; len[r * segs + s] = fl(r, a); }
    }
  }
  g.attributes.position.needsUpdate = true; g.computeVertexNormals();
  if (first) { g.attributes.fcol.needsUpdate = true; g.attributes.flen.needsUpdate = true; }
}

const PAL = {
  wolf: { back: '#4f5868', side: '#8992a4', belly: '#dcd8cc', dark: '#2e333e', moss: '#78a868', eye: 0xb8f070 },
  pup: { back: '#6a7284', side: '#a3abbb', belly: '#e6e2d6', dark: '#3a404c', moss: '#8cbc78', eye: 0xc8f090 },
};

export function makeWolf({ kind = 'wolf', lightU, layers = 10, size = 1.4 } = {}) {
  const C = PAL[kind] || PAL.wolf, col = h => { const c = new T.Color(h); return [c.r, c.g, c.b]; };
  const BACK = col(C.back), SIDE = col(C.side), BELLY = col(C.belly), DARK = col(C.dark), MOSS = col(C.moss);
  const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  // colour by where on the body: a dark saddle on top, pale belly, chest and throat, a stripe of moss along the back
  const coat = (t, a, mossy) => {
    const up = Math.cos(a);
    let c = mix3(SIDE, BACK, sm(.15, .8, up));
    c = mix3(c, BELLY, sm(-.15, -.6, up) * (t > .62 ? 1 : .85) + (t > .72 ? sm(-.1, .25, -up) * .5 : 0));
    if (mossy) c = mix3(c, MOSS, sm(.82, .97, up) * sm(.12, .25, t) * (1 - sm(.78, .9, t)) * .8);
    return c;
  };

  const g = new T.Group(); g.rotation.order = 'YXZ';
  const body = new T.Group(); body.position.y = .72 * size; body.scale.setScalar(size); g.add(body); // a great wolf: bigger than life
  const mats = furMaterials(lightU, layers, [120, 130]), headMats = furMaterials(lightU, Math.max(4, layers - 4), [70, 60]), tailMats = furMaterials(lightU, layers, [40, 60]);

  // legs, ears and paws share the fur's lighting (layer 0), so they read as part of the same animal
  const solid = (geo, rgb) => { const n = geo.attributes.position.count, c = new Float32Array(n * 3); for (let k = 0; k < n; k++) c.set(rgb, k * 3); geo.setAttribute('fcol', new T.BufferAttribute(c, 3)); geo.setAttribute('flen', new T.BufferAttribute(new Float32Array(n), 1)); return new T.Mesh(geo, mats[0]); };
  // ---------- body: rump (t=0) to the end of the neck (t=1) ----------
  const RX = [[0, .03], [.05, .11], [.17, .155], [.45, .13], [.68, .17], [.84, .19], [.93, .14], [1, .11]];
  const RY = [[0, .03], [.05, .12], [.17, .175], [.45, .15], [.68, .27], [.84, .26], [.93, .16], [1, .125]];
  const CY = [[0, 0], [.17, 0], [.45, .025], [.68, -.055], [.84, -.035], [1, 0]];
  const FL = [[0, .03], [.4, .028], [.68, .04], [.8, .065], [.92, .06], [1, .05]];
  const SP = [new T.Vector3(0, .02, .47), new T.Vector3(0, .05, .34), new T.Vector3(0, .07, .03), new T.Vector3(0, .02, -.24), new T.Vector3(0, .06, -.38), new T.Vector3(0, .17, -.5), new T.Vector3(0, .32, -.62)]; // body about as long as the legs are tall, like a real wolf
  const SP0 = SP.map(v => v.clone()), spine = new T.CatmullRomCurve3(SP);
  const BR = 30, BS = 18, bodyG = tube(BR, BS);
  const cen = r => spine.getPoint(r / (BR - 1)).clone();
  const bodyFill = first => sweep(bodyG, BR, BS, cen, r => { const t = r / (BR - 1); return [prof(RX, t), prof(RY, t), prof(CY, t)]; },
    (r, a) => coat(r / (BR - 1), a, true), (r, a) => prof(FL, r / (BR - 1)) * lerp(.55, 1, sm(-.6, .3, Math.cos(a))), first);
  bodyFill(true); furMeshes(bodyG, mats, body);

  // ---------- head: a sphere sculpted into skull, muzzle and cheek fluff ----------
  const head = new T.Group(); head.scale.setScalar(1.3); body.add(head);
  const hg = new T.SphereGeometry(1, 28, 18), hp = hg.attributes.position, hn = hp.count;
  const hcol = new Float32Array(hn * 3), hlen = new Float32Array(hn);
  for (let i = 0; i < hn; i++) {
    let x = hp.getX(i), y = hp.getY(i), z = hp.getZ(i);
    const f = sm(-.05, -1, z); // how far forward: the muzzle
    const cheek = sm(.45, .9, Math.abs(x)) * sm(.3, -.4, y) * sm(-.5, .2, z);
    const nx = x * .125 * (1 - .5 * f) * (1 + cheek * .25), ny = y * (y > 0 ? .105 : .115) * (1 - .5 * f) - .028 * f, nz = z * (.14 + .2 * f);
    hp.setXYZ(i, nx, ny, nz);
    const under = sm(.0, -.5, y), mask = sm(.1, .5, y) * sm(.0, -.5, z) * (1 - f * .6);
    const c = mix3(mix3(SIDE, BACK, sm(.2, .9, y) * .8), BELLY, Math.max(under * .9, cheek * .7, f * sm(.2, -.4, y)));
    const c2 = mix3(c, DARK, mask * .35 + sm(.85, 1, f) * .5);
    hcol.set(c2, i * 3); hlen[i] = lerp(.022, .004, f) + cheek * .03;
  }
  hg.setAttribute('fcol', new T.BufferAttribute(hcol, 3)); hg.setAttribute('flen', new T.BufferAttribute(hlen, 1)); hg.computeVertexNormals();
  furMeshes(hg, headMats, head);
  const darkM = new T.MeshPhongMaterial({ color: 0x1c1e24, shininess: 60, specular: 0x444444 });
  const nose = new T.Mesh(new T.SphereGeometry(.024, 10, 8).scale(1.2, .8, 1), darkM); nose.position.set(0, -.012, -.335); head.add(nose);
  const eyeM = new T.MeshBasicMaterial({ color: C.eye });
  for (const sx of [-1, 1]) {
    const e = new T.Mesh(new T.SphereGeometry(.014, 8, 6), eyeM); e.position.set(sx * .05, .03, -.115); head.add(e);
    const brow = solid(new T.SphereGeometry(.022, 8, 6).scale(1.4, .5, 1), BACK); brow.position.set(sx * .05, .05, -.11); head.add(brow);
    const earG = new T.ConeGeometry(.048, .14, 12, 1).scale(1, 1, .45).translate(0, .07, 0);
    const ear = solid(earG, BACK); ear.position.set(sx * .07, .075, .01); ear.rotation.set(-.15, 0, sx * -.28); head.add(ear);
    const inner = new T.Mesh(earG.clone().scale(.6, .75, .6).translate(0, 0, -.006), new T.MeshPhongMaterial({ color: 0xc8b8b0, shininess: 5 })); inner.position.copy(ear.position); inner.rotation.copy(ear.rotation); inner.position.z -= .008; head.add(inner);
    head.userData['ear' + sx] = [ear, inner];
  }

  // ---------- legs: front (shoulder, elbow, wrist, paw) and hind (hip, knee, hock, paw) ----------
  const coatM = mix3(SIDE, BACK, .35), legM = mix3(SIDE, BELLY, .35), pawM = DARK;
  // a leg segment; upper segments are muscled (a bulge) and furred with a few shells so they blend into the body
  const seg = (len, r0, r1, m, muscle = 0) => {
    const grp = new T.Group(), geo = new T.CylinderGeometry(r0, r1, len, 12, 6).translate(0, -len / 2, 0);
    if (muscle) { const P = geo.attributes.position; for (let k = 0; k < P.count; k++) { const y = -P.getY(k) / len, bulge = 1 + muscle * Math.sin(Math.PI * Math.min(1, y * 1.3)); P.setX(k, P.getX(k) * bulge); P.setZ(k, P.getZ(k) * bulge * 1.15); } geo.computeVertexNormals(); }
    const mesh = solid(geo, m); grp.add(mesh);
    if (muscle) { geo.attributes.flen.array.fill(.03); for (const f of [.3, .6, .9]) { const x = new T.Mesh(geo, mats[Math.round(f * (mats.length - 1))]); x.frustumCulled = false; grp.add(x); } }
    const j = solid(new T.SphereGeometry(r1 * .95, 10, 6), m); j.position.y = -len; grp.add(j); grp.userData.len = len; return grp; };
  const legs = [];
  const LEGS = [
    { front: 1, sx: -1, off: .45 }, { front: 1, sx: 1, off: .55 }, { front: 0, sx: -1, off: 0 }, { front: 0, sx: 1, off: .1 },
  ];
  for (const L of LEGS) {
    const root = new T.Group(); body.add(root);
    let a, b, c, mass;
    if (L.front) {
      root.position.set(L.sx * .1, -.05, -.3);
      mass = solid(new T.SphereGeometry(.075, 12, 8).scale(.75, 1.4, 1), coatM); mass.position.y = -.02; root.add(mass); // the shoulder
      a = seg(.26, .075, .04, coatM, .35); b = seg(.3, .042, .028, mix3(coatM, legM, .5)); c = seg(.1, .028, .025, legM);
      L.rest = [-.4, .45, -.25];
    } else {
      root.position.set(L.sx * .1, -.03, .32);
      mass = solid(new T.SphereGeometry(.085, 12, 8).scale(.7, 1.3, 1.15), coatM); mass.position.set(0, -.02, -.01); root.add(mass); // the thigh
      a = seg(.28, .1, .042, coatM, .4); b = seg(.29, .044, .028, mix3(coatM, legM, .5)); c = seg(.21, .028, .024, legM);
      L.rest = [.5, -1.1, .75];
    }
    root.add(a); a.position.y = 0; b.position.y = -a.userData.len; a.add(b); c.position.y = -b.userData.len; b.add(c);
    const paw = solid(new T.SphereGeometry(.046, 10, 6).scale(1, .55, 1.45).translate(0, -.012, -.025), pawM); paw.position.y = -c.userData.len; c.add(paw);
    legs.push({ ...L, root, a, b, c, foot: paw, last: 0 });
  }

  // ---------- tail: a chain swept into a bushy tube ----------
  const TR = 9, TS = 12, tailG = tube(TR, TS), tailPts = Array.from({ length: TR }, () => new T.Vector3());
  const TRAD = [.045, .065, .08, .088, .09, .082, .068, .045, .015];
  let tailAng = -.6, tailSway = 0;
  const tailFill = first => sweep(tailG, TR, TS, r => tailPts[r], r => [TRAD[r], TRAD[r], 0], (r, a) => mix3(mix3(SIDE, BACK, sm(0, .9, Math.cos(a)) * .7), DARK, sm(.6, 1, r / (TR - 1))), () => .06, first);
  const placeTail = (t) => {
    let p = new T.Vector3(0, .06, .45).add(new T.Vector3(0, 0, 0)), ang = tailAng;
    for (let i = 0; i < TR; i++) {
      tailPts[i].copy(p);
      const k = i / (TR - 1);
      ang += .05 + .04 * Math.sin(t * 2.2 - i * .5) * (1 - k) ; // a gentle curl that travels down the tail
      const sway = tailSway * Math.sin(t * 3 - i * .6) * k;
      p = p.clone().add(new T.Vector3(sway * .06, Math.sin(ang) * .085, Math.cos(ang) * .072));
    }
  };
  placeTail(0); tailFill(true); furMeshes(tailG, tailMats, body);

  // ---------- the gallop ----------
  let ph = Math.random(), firstHead = true;
  const TAU = Math.PI * 2;
  function anim(dt, v, amp, t, onStep) {
    const stride = 1.9 * size * g.scale.x;
    ph += dt * Math.max(.35, v) / stride;
    const s = Math.sin(ph * TAU), c2 = Math.cos(ph * TAU);
    // the spine gathers (legs under) and stretches (legs out)
    for (let i = 0; i < SP.length; i++) SP[i].copy(SP0[i]);
    SP[0].z += .06 * s * amp; SP[1].z += .05 * s * amp; SP[2].y += .035 * -s * amp; SP[3].z -= .03 * s * amp; SP[0].y += .03 * c2 * amp;
    SP[6].y -= .06 * amp; SP[6].z -= .05 * amp; SP[5].y -= .03 * amp; // the head carried lower and further out at speed
    bodyFill(false);
    body.position.y = .72 * size + size * Math.abs(Math.sin(ph * TAU + .6)) * .06 * amp;
    body.rotation.x = Math.sin(ph * TAU + .9) * .06 * amp;
    // head at the end of the neck, kept steady (a hunter's head doesn't bob much)
    const ne = spine.getPoint(1), nb = spine.getPoint(.94);
    head.position.copy(ne).add(new T.Vector3(0, .02, -.06));
    head.rotation.x = Math.atan2(ne.y - nb.y, nb.z - ne.z) * .35 - body.rotation.x - .12 * amp + .05;
    for (const sx of [-1, 1]) for (const e of head.userData['ear' + sx]) e.rotation.x = -.15 - .45 * amp; // ears back when running
    // legs
    for (const L of legs) {
      const p = (ph + L.off) % 1, a = Math.sin(p * TAU), lift = Math.max(0, Math.sin(p * TAU + 1.6));
      if (L.front) {
        L.a.rotation.x = L.rest[0] + a * .75 * amp;
        L.b.rotation.x = L.rest[1] - lift * .2 * amp + Math.max(0, -a) * .3 * amp;
        L.c.rotation.x = L.rest[2] - lift * 1.2 * amp; // the paw folds back as it swings through
        L.root.rotation.x = a * .12 * amp;
      } else {
        L.a.rotation.x = L.rest[0] + a * .65 * amp;
        L.b.rotation.x = L.rest[1] - lift * .45 * amp;
        L.c.rotation.x = L.rest[2] + lift * .5 * amp;
      }
      L.foot.rotation.x = -(L.a.rotation.x + L.b.rotation.x + L.c.rotation.x) * .8 + body.rotation.x;
      if (L.last < .75 && p >= .75 && onStep) onStep(L);
      L.last = p;
    }
    // the tail hangs when walking, streams out behind at a gallop
    tailAng = lerp(tailAng, lerp(-1.25, -.1, Math.min(1, amp)), Math.min(1, dt * 3)); tailSway = lerp(.6, .25, Math.min(1, amp));
    placeTail(t); tailFill(false);
    if (firstHead) firstHead = false;
  }
  anim(0, 0, .5, 0);
  g.userData = { body, legs, head, anim, wolf: true, kind, glow: [...mats, ...headMats, ...tailMats].map(m => m.uniforms.uGlow) };
  return g;
}
