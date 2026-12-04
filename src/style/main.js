// Style tests (/style/): the same scene in five candidate art styles, all made in code (no imported models).
// ?s=<id> picks the style, ?eff=0..1 the effort, ?surge=1 the Surge, ?t=<seconds> freezes time (for screenshots).
import './style.css';
import * as T from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { st, step } from './common.js';
import golem from './golem.js';
import neon from './neon.js';
import voxel from './voxel.js';
import diorama from './diorama.js';
import paper from './paper.js';

const STYLES = [golem, neon, voxel, diorama, paper];
const q = new URLSearchParams(location.search);
const S = STYLES.find(s => s.id === q.get('s')) || STYLES[0];
const $ = id => document.getElementById(id);

const renderer = new T.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
$('view').appendChild(renderer.domElement);
const scene = new T.Scene();
const cam = new T.PerspectiveCamera(40, 1, .1, 120);
const CAM = new T.Vector3(0, 15, 10.5);
let composer = null;
const env = {
  T, scene, cam, renderer,
  bloom(strength, radius, threshold) {
    composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, cam));
    composer.addPass(env.bloomPass = new UnrealBloomPass(new T.Vector2(256, 256), strength, radius, threshold));
  },
};
const look = S.build(env);

function resize() {
  const w = innerWidth, h = innerHeight; renderer.setSize(w, h); composer && composer.setSize(w, h);
  cam.aspect = w / h; cam.updateProjectionMatrix();
  const k = w < h ? 1.45 : 1; cam.position.copy(CAM).multiplyScalar(k * .72 * (look.camMul || 1)); cam.lookAt(0, .4, -.8);
}
addEventListener('resize', resize); resize();

// UI
for (const s of STYLES) { const b = document.createElement('button'); b.textContent = s.name; b.className = s === S ? 'on' : ''; b.onclick = () => { q.set('s', s.id); location.search = q; }; $('tabs').appendChild(b); }
$('name').textContent = S.name; $('blurb').textContent = S.blurb;
const eff = $('eff'); if (q.has('eff')) eff.value = q.get('eff');
st.surge = q.get('surge') === '1'; $('surge').classList.toggle('on', st.surge);
$('surge').onclick = () => { st.surge = !st.surge; $('surge').classList.toggle('on', st.surge); };
addEventListener('keydown', e => { if (e.key >= '1' && e.key <= '5') { q.set('s', STYLES[+e.key - 1].id); location.search = q; } });

const freeze = q.has('t') ? +q.get('t') : null, t0 = performance.now();
function frame() {
  const t = freeze != null ? freeze : (performance.now() - t0) / 1000;
  st.eff = +eff.value; step(t); look.update(st);
  composer ? composer.render() : renderer.render(scene, cam);
  window.__styleReady = true;
  if (freeze == null) requestAnimationFrame(frame); else setTimeout(() => requestAnimationFrame(frame), 200);
}
frame();
