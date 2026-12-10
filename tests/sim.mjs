// Headless playtest. Builds nothing itself: run `npm run build` first. Serves dist/, then:
//   1. ARPG (/): a scripted player clears packs, loots, equips, spends a passive tree point, kills the boss and takes the portal.
//      Then balance guard rails: a few arena fights (src/game/arena.js) must land in sane ranges.
//      Then the room-and-corridor layout: generated layouts are checked in Node, the live map in the browser, and the autopilot walks the route.
//   2. Pedal demo (/pedal/): two 12-minute simulated rides, as before.
//   Style tests (/style/): each art style draws without errors. World tests (/worlds/): each world rides and draws. Movement demos (/motion/): the autopilot's dives work.
//   3. Asset gallery (/gallery/): every character, animation set and model pack loads and shows.
// Usage: npm test  (needs Chrome; set CHROME_PATH if not found; SEED=n changes the fixed random seed). SCREENSHOT=/tmp/shot.png saves an ARPG mid-fight shot
// (and /tmp/shot-gallery-*.png, gallery views).
import { preview } from 'vite';
import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';
import { generateLevel, walkField, cellOf, routePlace, wallHit, lineDist, roomAt } from '../src/world/gen.js';
import { ROLES, RHYTHM, SET, LEVELS, POOLS, GEN } from '../src/data/dungeon.js'; // pure: layouts are checked here in Node as well as in the game
import { HERO } from '../src/data/balance.js';
import { GEMS, SUPPORTS } from '../src/data/gems.js';
import { SK } from '../src/data/skills.js';
import { TREE, TREE_START, TREE_UNIT } from '../src/data/tree.js';
import { TREE_PRESETS, PAR_TREE, parTree } from '../src/data/balance.js';
import { computeStats, treeCanTake, treeConnected, TREE_ADJ, armourCut, defended, hitTaken, dmgType, gearProfile, monsterStats, tierDmg, ehp, gearValue, gemBase, implMods } from '../src/game/formulas.js';
import { AFF, AFFBY, BASE, BASES, EXTRA, UNIQ, SLOTS } from '../src/data/items.js';
import { ESTIMATE, parLevel, parGem, parSock, TARGETS, ARENA_TARGETS, PAR_SUPPORT_FROM, GEAR_PROFILES } from '../src/data/balance.js';
import { parStats, power, powerSteps, eliteStats, eliteRoomHp, gemDps } from '../src/game/formulas.js';
import { GEM } from '../src/data/gems.js';
import { DEFENCE } from '../src/data/balance.js';
import { MT, BOSS, GUARDIANS, MIX, PACKS, PACK, BLAST, RARE, LEAN, ELITE, TIER } from '../src/data/monsters.js';
import { readFileSync } from 'node:fs';

const chrome = process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
if (!chrome) { console.error('No Chrome found. Set CHROME_PATH.'); process.exit(1); }

const PORT = Number(process.env.PORT) || 4173; // so two runs can go at once: PORT=4183 npm test
const server = await preview({ preview: { port: PORT, strictPort: true } });
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new', args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failed++; };
// Seeded Math.random so every run plays out the same (maps, packs, drops, crits). Override with SEED=n.
const SEED = Number(process.env.SEED) || 1234;
async function open(path) {
  const page = await browser.newPage(), errors = [];
  await page.evaluateOnNewDocument(seed => {
    let a = seed >>> 0;
    Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    window.__reseed = () => { a = seed >>> 0; };
  }, SEED);
  page.on('pageerror', e => errors.push(e.message));
  // Ignore network failures (web fonts may be unreachable in CI/sandboxes); catch real script errors.
  page.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()); });
  await page.setViewport({ width: 1100, height: 700 });
  await page.goto(`http://localhost:${PORT}${path}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__gal || window.__maps || window.__styleReady || window.__worldsReady || window.__motionReady || window.__sparkReady || window.__lookReady || window.__terrainReady || window.__bossReady || (window.__proto && window.__proto.ready()) || (window.__dbg && (!window.__dbg.ready || window.__dbg.ready())), { timeout: 20000 });
  // Loading uses the random stream a varying number of times (models and the map arrive in whatever order the network gives), so
  // restart it once the page is ready: every check then sees the same maps, packs and rolls on every run. The idle page draws none.
  await page.evaluate(() => window.__reseed());
  return { page, errors };
}

// Doors (world/gen.js room.doors): each lies on a real gap in its room's wall (floor on both sides, wall just past each end),
// every gap in a room's wall has a door, and walking out through it along the corridor reaches exactly the room its `to` says.
function doorCheck(L, ds) {
  const n = L.n, fl = (i, j) => i >= 0 && j >= 0 && i < n && j < n && !!L.grid[j * n + i], c = v => Math.floor((v + L.half) / L.cell + 1e-6);
  const owner = new Int16Array(n * n).fill(-1);
  for (const r of L.rooms) for (let j = r.j0; j < r.j0 + r.h; j++) for (let i = r.i0; i < r.i0 + r.w; i++) owner[j * n + i] = r.id;
  const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const r of L.rooms) {
    const covered = new Set();
    for (const d of r.doors) {
      ds.doors++;
      const [nx, nz] = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] }[d.side], tx = nz ? 1 : 0, tz = nx ? 1 : 0; // outward normal, along the wall
      const line = d.side === 'e' ? r.i0 + r.w : d.side === 'w' ? r.i0 - 1 : d.side === 's' ? r.j0 + r.h : r.j0 - 1; // the wall row/column just outside
      const onLine = Math.abs((nx ? d.x : d.z) - (-L.half + (nx > 0 || nz > 0 ? line : line + 1) * L.cell)) < 1e-6;
      const a = c((tx ? d.x : d.z) - d.w / 2 + .01), b = c((tx ? d.x : d.z) + d.w / 2 - .01), cell = k => tx ? [k, line] : [line, k];
      let ok = onLine && b - a + 1 === Math.round(d.w / L.cell);
      for (let k = a; k <= b; k++) { const [i, j] = cell(k); if (!fl(i, j) || !fl(i - nx, j - nz) || owner[(j - nz) * n + i - nx] !== r.id) ok = false; covered.add(j * n + i); }
      const [i0, j0] = cell(a - 1), [i1, j1] = cell(b + 1); if (fl(i0, j0) || fl(i1, j1)) ok = false;
      if (!ok) ds.offGap++;
      // Out through the gap along corridor cells (floor in no room): which rooms does it touch?
      const seen = new Set(), q = [];
      for (let k = a; k <= b; k++) { const [i, j] = cell(k); if (fl(i, j) && owner[j * n + i] < 0) { seen.add(j * n + i); q.push([i, j]); } }
      const touch = new Set();
      while (q.length) { const [i, j] = q.pop(); for (const [di, dj] of N4) { const x = i + di, y = j + dj; if (!fl(x, y)) continue; const o = owner[y * n + x]; if (o >= 0) { touch.add(o); continue; } if (!seen.has(y * n + x)) { seen.add(y * n + x); q.push([x, y]); } } }
      const e = L.edges[d.edge];
      if (touch.size !== 2 || !touch.has(r.id) || !touch.has(d.to) || !e || !((e.a === r.id && e.b === d.to) || (e.b === r.id && e.a === d.to))) ds.wrongTo++;
      if (!L.rooms[d.to].doors.some(t => t.to === r.id && t.edge === d.edge)) ds.unpaired++;
    }
    // Every floor cell just outside the room's rectangle is in a recorded gap.
    for (let i = r.i0; i < r.i0 + r.w; i++) for (const j of [r.j0 - 1, r.j0 + r.h]) if (fl(i, j) && !covered.has(j * n + i)) ds.unrecorded++;
    for (let j = r.j0; j < r.j0 + r.h; j++) for (const i of [r.i0 - 1, r.i0 + r.w]) if (fl(i, j) && !covered.has(j * n + i)) ds.unrecorded++;
  }
}

// Set pieces (world/gen.js setPieces): walk a set-piece room as the hero would, a circle of radius .45 on a fine grid round its walls
// and its pieces' colliders, from its first doorway. Returns which doorways it reaches and how close it gets to the room's spot.
function setWalk(L, r) {
  const res = .35, R = .45, c = r.set.props.flatMap(p => p.c), x0 = -L.half + (r.i0 - 1) * L.cell, z0 = -L.half + (r.j0 - 1) * L.cell;
  const nx = Math.ceil((r.w + 2) * L.cell / res), nz = Math.ceil((r.h + 2) * L.cell / res), seen = new Uint8Array(nx * nz);
  const P = (i, j) => [x0 + (i + .5) * res, z0 + (j + .5) * res], ok = (x, z) => !wallHit(L, x, z, R) && !c.some(([cx, cz, cr]) => (x - cx) ** 2 + (z - cz) ** 2 < (cr + R) ** 2);
  const IN = { n: [0, 1], s: [0, -1], w: [1, 0], e: [-1, 0] }, inner = d => [d.x + IN[d.side][0] * .8, d.z + IN[d.side][1] * .8];
  const cellAt = (x, z) => [Math.floor((x - x0) / res), Math.floor((z - z0) / res)];
  const [si, sj] = cellAt(...inner(r.doors[0])), q = [[si, sj]]; if (!ok(...P(si, sj))) return { doors: 0, spot: 1e9 };
  seen[sj * nx + si] = 1;
  while (q.length) { const [i, j] = q.pop(); for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nx || b >= nz || seen[b * nx + a] || !ok(...P(a, b))) continue; seen[b * nx + a] = 1; q.push([a, b]); } }
  let spot = 1e9; const sp = r.set.spot;
  if (sp) for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (seen[j * nx + i]) { const [x, z] = P(i, j); spot = Math.min(spot, Math.hypot(x - sp.x, z - sp.z)); }
  const doors = r.doors.filter(d => { const [i, j] = cellAt(...inner(d)); for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) if (a >= 0 && b >= 0 && a < nx && b < nz && seen[b * nx + a]) return true; return false; }).length;
  return { doors, spot };
}

try {
  // ---------- Data: the text players read matches the numbers in src/data (supports and milestones) ----------
  {
    const pc = v => Math.round(v * 100) + '%', less = v => pc(1 - v) + ' less', U = SUPPORTS, M = id => GEMS[id].mile;
    const want = {
      sweep: [less(U.sweep.more)], brittle: [pc(U.brittle.taken), U.brittle.dur + 's'], aftershock: [U.aftershock.delay + 's', pc(U.aftershock.mult)],
      raise: [pc(U.raise.chance), 'up to ' + U.raise.cap], ignite: [pc(U.ignite.share), U.ignite.dur + 's'],
      shatter: [pc(U.shatter.pct)], forked: ['+' + U.forked.chains], conduit: [pc(U.conduit.shockMore)], warding: [pc(U.warding.shieldPct)], volley: [U.volley.targets === 2 ? 'two' : String(U.volley.targets), less(U.volley.mult)],
      twinmeteor: [less(U.twinmeteor.mult)], quickstep: ['+' + U.quickstep.ch + ' charge'], lingering: [pc(U.lingering.dur)],
    };
    const mile = {
      cleave: [pc(M('cleave').arc - 1) + ' wider', pc(M('cleave').reach - 1) + ' further'], fstrike: ['Every ' + M('fstrike').every + 'rd', M('fstrike').freeze + 's'], slam: ['+' + pc(M('slam').radius - 1)], arc: ['+' + M('arc').add.chains + ' chains'], nova: ['+' + pc(M('nova').add.novaR)],
      totem: [pc(M('totem').dur - 1)], meteor: ['+' + pc(M('meteor').radius - 1)], shield: [pc(M('shield').add.shieldPct)],
      ward: ['+' + pc(M('ward').radius - 1)], dash: ['+' + M('dash').add.dashCh + ' charge'],
      sword: ['Every ' + M('sword').every + 'rd', pc(M('sword').mult - 1) + ' more damage', M('sword').stagger === 2 ? 'twice the stagger' : M('sword').stagger + '× the stagger'],
    };
    // Shield arts: their gem text carries their numbers (SK.shield, SK.ward).
    const art = { shield: [pc(SK.shield.barrier), pc(SK.shield.cap), SK.shield.dur + 's'], ward: [SK.ward.chill + 's', SK.ward.dur + 's'] };
    const bad = [...Object.entries(want).filter(([k, w]) => w.some(t => !U[k].d.includes(t))).map(([k]) => k), ...Object.entries(mile).filter(([k, w]) => w.some(t => !GEMS[k].ms[5].includes(t))).map(([k]) => k + ' (milestone)'),
      ...Object.entries(art).filter(([k, w]) => w.some(t => !GEMS[k].d.includes(t))).map(([k]) => k + ' (art)')];
    const missing = Object.keys(U).filter(k => !want[k]);
    check(!bad.length && !missing.length, `data: support, milestone and shield art text matches their numbers${bad.length ? ' · out of step: ' + bad.join(', ') : ''}${missing.length ? ' · no text check for: ' + missing.join(', ') : ''}`);
  }

  // ---------- Data: the passive tree (data/tree.js): its shape, its text, its presets, and what its nodes add ----------
  {
    const ids = Object.keys(TREE), keys = ids.filter(id => TREE[id].kind === 'key'), at = new Set(ids.map(id => TREE[id].at.join()));
    const badLink = ids.filter(id => TREE[id].links.some(l => !TREE[l] || l === id));
    check(ids.length >= 60 && ids.length <= 80 && keys.length >= 3 && keys.length <= 4 && at.size === ids.length && !badLink.length && treeConnected(ids.filter(id => id !== TREE_START)),
      `tree: ${ids.length} nodes, ${keys.length} keystones (${keys.join(', ')}), one per grid spot, links valid, all joined to the start${badLink.length ? ' · bad links: ' + badLink.join(', ') : ''}`);
    check(keys.every(k => TREE_ADJ[k].size === 1) && ids.every(id => TREE[id].at[0] >= 0 && TREE[id].at[0] <= 6 && TREE[id].at[1] >= 0 && TREE[id].at[1] <= 14), 'tree: keystones sit at the end of a path; every node is on the 7 × 15 grid');
    // Text and numbers agree: every number in a node's v is in its text (a share as a percent, TREE_UNIT n as a number, s as seconds).
    const fmtV = (k, v) => TREE_UNIT[k] === 'n' ? String(v) : TREE_UNIT[k] === 's' ? v + 's' : Math.round(v * 100) + '%';
    const textBad = ids.filter(id => Object.entries(TREE[id].v).some(([k, v]) => !TREE[id].d.includes(fmtV(k, v))) || (TREE[id].kind !== 'start' && !Object.keys(TREE[id].v).length));
    check(!textBad.length, `tree: every node's text carries its numbers${textBad.length ? ' · out of step: ' + textBad.join(', ') : ''}`);
    // Presets: real nodes, no repeats, each one next to the start or an earlier node (a sensible player could take them in order).
    const presetBad = Object.entries(TREE_PRESETS).filter(([, L]) => new Set(L).size !== L.length || L.some((id, i) => !treeCanTake(L.slice(0, i), id))).map(([k]) => k);
    const keyReach = ['riposte', 'duelist', 'bulwark', 'blood'].every(k => TREE_PRESETS[k].indexOf(k) >= 0 && TREE_PRESETS[k].indexOf(k) < 7);
    check(!presetBad.length && keyReach && Object.values(PAR_TREE).every(p => TREE_PRESETS[p]) && parTree(10).length === 9 && parTree(1).length === 0,
      `tree: presets are takeable in order, each keystone preset reaches its keystone by 7 points, par presets give one node per level after the first${presetBad.length ? ' · bad: ' + presetBad.join(', ') : ''}`);
    // computeStats applies the nodes: life, elemental damage, the fight numbers and keystones.
    const st0 = computeStats({}, [], 10), st = computeStats({}, ['hardy', 'focus', 'fire1', 'steady', 'reflex', 'counter', 'brace', 'blood'], 10);
    check(Math.abs(st.maxLife - Math.round(st0.maxLife * (1 + TREE.hardy.v.lifePct))) <= 1 && Math.abs(st.fire - .16) < 1e-9 && Math.abs(st.cold - .06) < 1e-9 && Math.abs(st.fight.parry - 1.1) < 1e-9
      && Math.abs(st.fight.riposte - 1.15) < 1e-9 && Math.abs(st.fight.posture - .1) < 1e-9 && Math.abs(st.fight.block - .04) < 1e-9 && st.ks.blood === TREE.blood.v && !st0.ks.blood,
      `tree: recalc's stats add up the nodes (life ${st0.maxLife} → ${st.maxLife}, fire +${Math.round(st.fire * 100)}%, parry window ×${st.fight.parry}, riposte ×${st.fight.riposte}) and keystones switch on`);
    const ev = computeStats({}, ['tumbler'], 10, { roll: 1, sword: 1 });
    check(ev.sk.roll.ch === 1 && ev.sk.sword.ch === 0 && Math.abs(ev.fight.evadeInv - 1.1) < 1e-9, 'tree: Tumbler adds a charge to the Evade gem only');
  }

  // ---------- Defence (step 5): armour, resistances, typed monster damage (game/formulas.js; data/balance.js DEFENCE) ----------
  {
    const near = (a, b) => Math.abs(a - b) < 1e-6;
    const st = computeStats({ chest: { mods: [['armour', 100], ['resPoison', .3], ['resElem', .9]] } }, [], 5);
    const small = armourCut(st.armour, 10), big = armourCut(st.armour, 100);
    check(st.armour === 100 && near(small, 100 / (100 + DEFENCE.armourK * 10)) && small > big * 2 && near(defended(st, 10), 10 * (1 - small)) && near(defended(st, 100), 100 * (1 - big)),
      `defence: armour cuts a small physical hit by more than a big one (100 armour: ${Math.round(small * 100)}% off a 10, ${Math.round(big * 100)}% off a 100)`);
    check(near(st.res.fire, DEFENCE.resCap) && near(st.res.light, DEFENCE.resCap) && near(st.resRaw.cold, .9) && near(defended(st, 100, 'fire'), 100 * (1 - DEFENCE.resCap)) && near(defended(st, 100, 'cold'), 25),
      `defence: resistances cut elemental hits, capped at ${Math.round(DEFENCE.resCap * 100)}% (90% on gear: a 100 fire hit does ${defended(st, 100, 'fire')})`);
    check(near(st.res.poison, .3) && near(defended(st, 100, 'poison'), 70) && near(defended(computeStats({ ring: { mods: [['resElem', .5]] } }), 100, 'poison'), 100),
      'defence: poison is cut by poison resistance only (elemental resistance does nothing to it)');
    check(near(defended(st, 100, { phys: .5, poison: .5 }), 50 * (1 - armourCut(100, 50)) + 35) && near(hitTaken({ ...st, dr: .2 }, 100, 'poison'), 56),
      'defence: a mixed hit is cut part by part (armour on its physical part), then less damage taken');
    const tr = computeStats({ chest: { mods: [['armour', 100]] } }, ['hardy', 'iron', 'plated', 'temper', 'purity']);
    check(tr.armour === 140 && near(tr.res.fire, .08) && near(tr.res.poison, .2), `defence: the tree's defence nodes add armour (${tr.armour}) and resistances`);
    const g2 = computeStats(gearProfile('magic', 2)), g1 = computeStats(gearProfile('start'));
    check(g1.armour === 0 && g2.armour > 0 && g2.res.poison > 0 && g2.res.fire > 0, `defence: par magic gear has armour (${g2.armour}) and some resistance (poison ${Math.round(g2.res.poison * 100)}%); the starter sword has none`);
    // Typed monster damage (data/monsters.js): the Crypt is physical and poison, with a little fire and cold; later regions lean.
    check(MT.bloater.dt === 'poison' && BLAST.bloater.dt === 'poison' && GUARDIANS.warden.abil.nova.dt === 'poison' && RARE.burning.dt === 'fire' && !MT.zombie.dt && dmgType(undefined, 3) === 'phys'
      && monsterStats('zombie', 5).dt === 'phys' && near(dmgType('phys', LEAN[1].tiers[0]).poison, LEAN[1].mix.poison) && dmgType('fire', LEAN[1].tiers[0]) === 'fire' && tierDmg(6) > tierDmg(5),
      'defence: monster attacks carry a damage type; a region lean turns a share of physical attacks into its element; typed ones keep theirs');
    // The balance report's face-tank uses the game's own formula.
    const bal = readFileSync(new URL('../scripts/balance.mjs', import.meta.url), 'utf8');
    check(/hitTaken\(st, d, dt\)/.test(bal) && /pack\.taken\(st\)/.test(bal), 'defence: npm run balance\'s face-tank goes through formulas.js hitTaken');
  }

  // ---------- Gear (step 6): bases, affixes, uniques' text, +gem levels, the upgrade check, tier gear (data/items.js, formulas.js) ----------
  {
    const near = (a, b) => Math.abs(a - b) < 1e-6;
    // Every slot has bases of different weights, each with its own implicits; every unique's base exists in its slot.
    const kinds = SLOTS.map(sl => new Set(BASES[sl].map(b => BASE[b].impl.map(m => m.join(':')).join()))).map(x => x.size);
    check(SLOTS.every((sl, i) => BASES[sl].length >= 3 && kinds[i] === BASES[sl].length) && ['helm', 'chest', 'boots'].every(sl => BASES[sl].some(b => BASE[b].w === 'heavy') && BASES[sl].some(b => BASE[b].w === 'light'))
      && UNIQ.every(u => BASE[u.base] && BASE[u.base].slot === u.slot) && SLOTS.every(sl => UNIQ.some(u => u.slot === sl)),
      `gear: every slot has ${Math.min(...kinds)}+ bases with their own implicits, heavy and light armour pieces; every unique sits on a real base of its slot`);
    const heavy = computeStats({ chest: { mods: implMods('Plate Cuirass') } }), light = computeStats({ chest: { mods: implMods('Ritual Wrap') } });
    check(heavy.armour > light.armour * 3 && light.maxLife > heavy.maxLife && heavy.ms < light.ms, `gear: a heavy chest trades life and move speed for armour (Plate ${heavy.armour} armour ${heavy.maxLife} life, Ritual Wrap ${light.armour} armour ${light.maxLife} life)`);
    // Ownership: the affixes the tree and gems own are gone; the new defence and gem affixes are in.
    check(!AFFBY.chains && !AFFBY.freeze && ['armour', 'resFire', 'resCold', 'resLight', 'resPoison', 'lifeF', 'gemMain', 'gemFlex', 'sockMain'].every(k => AFFBY[k]) && AFFBY.sockMain.minRar === 2,
      'gear: affixes have armour, each resistance, life, +gem levels and a rare-only support socket; chains and freeze (gem behaviour) are gone');
    // Uniques bend a rule: each carries one rule mod (EXTRA flag), and every number of a rule is in its text (as a share, a count or seconds).
    const fmt = v => [String(v), Math.round(v * 100) + '%', v + 's'];
    const uBad = Object.entries(EXTRA).filter(([, X]) => Object.entries(X).some(([k, v]) => k !== 'flag' && typeof v === 'number' && !fmt(v).some(t => X.t.includes(t)))).map(([k]) => k);
    const rules = UNIQ.map(u => u.mods.filter(([st]) => EXTRA[st] && EXTRA[st].flag).length);
    check(!uBad.length && UNIQ.length >= 5 && UNIQ.length <= 8 && rules.every(n => n === 1) && new Set(UNIQ.flatMap(u => u.mods.filter(([st]) => EXTRA[st]).map(([st]) => st))).size === UNIQ.length,
      `gear: ${UNIQ.length} uniques, each with its own rule; every rule's numbers are in its text${uBad.length ? ' · out of step: ' + uBad.join(', ') : ''}`);
    // Armour and resistance affixes cut damage taken through the real formulas.
    const st0 = computeStats({}, [], 5), stA = computeStats({ helm: { mods: [['armour', 20]] }, ring: { mods: [['resFire', .2]] } }, [], 5);
    check(hitTaken(stA, 20) < hitTaken(st0, 20) && near(hitTaken(stA, 20, 'fire'), 16) && near(hitTaken(stA, 20, 'poison'), 20) && ehp(stA, 3) > ehp(st0, 3),
      `gear: an armour affix cuts physical hits (${hitTaken(stA, 20).toFixed(1)} of 20), a fire resistance affix fire hits only; effective life ${Math.round(ehp(st0, 3))} → ${Math.round(ehp(stA, 3))}`);
    // +gem levels: the Main gem only (Flex for gemFlex), past the cap, and they count for milestones.
    const g = { sword: 4, nova: 3 }, sl = { main: 'sword', flexA: 'nova' };
    const gm = computeStats({ weapon: { mods: [['gemMain', 1]] } }, [], 5, g, {}, sl), gf = computeStats({ helm: { mods: [['gemFlex', 1]] } }, [], 5, g, {}, sl);
    const cap = computeStats({ weapon: { mods: [['gemMain', 1]] } }, [], 10, { sword: GEM.cap }, {}, { main: 'sword' });
    check(near(gm.gems.sword, gemBase(5)) && near(gm.gems.nova, gemBase(3)) && gm.mile.sword && !computeStats({}, [], 5, g, {}, sl).mile.sword && near(gf.gems.nova, gemBase(4)) && near(gf.gems.sword, gemBase(4))
      && cap.gems.sword > gemBase(GEM.cap) * 1.05 && cap.gemPlus.sword === 1,
      `gear: +1 Main gem level raises only the Main gem (base ${gemBase(4).toFixed(2)} → ${gm.gems.sword.toFixed(2)}, its level 5 milestone on), +1 Flex only Flex gems, and it goes past the cap`);
    // The upgrade check weighs defence: on par tier 3 gear with no resistance on the helm, a helm with armour and poison resistance
    // and life instead of its damage affix is an upgrade; a helm that just loses its damage affix isn't, nor one with life alone.
    const T = 3, lv = parLevel(T), gems = { sword: parGem(T) }, socks = { sword: parSock(T).main || [] }, at = gear => computeStats(gear, [], lv, gems, socks, { main: 'sword' });
    const par = gearProfile('magic', T), cur = at(par), helm = m => ({ ...par, helm: { ...par.helm, mods: [...implMods('Iron Hat', T), ...m] } });
    const def = gearValue(at(helm([['armour', 20], ['resPoison', .2], ['lifeF', 20]])), cur, 'sword', T), bare = gearValue(at(helm([])), cur, 'sword', T), lifeOnly = gearValue(at(helm([['lifeF', 20]])), cur, 'sword', T), more = gearValue(at(helm([['dmg', .25]])), cur, 'sword', T);
    check(def > ESTIMATE.value.upgrade && bare < 1 && lifeOnly < 1 && more > ESTIMATE.value.upgrade, `gear: the upgrade check prefers a defensive helm over a damage one when it should (armour + poison + life ${def.toFixed(3)}, life only ${lifeOnly.toFixed(3)}, nothing ${bare.toFixed(3)}, more damage ${more.toFixed(3)}; upgrade above ${ESTIMATE.value.upgrade})`);
    // Tier gear: each tier's par kit is an upgrade on the one from the tier before (the sawtooth); a rare kit beats a magic one.
    const tierV = [2, 3, 4, 5].map(t => { const l = parLevel(t), gg = { sword: parGem(t) }, k = (kind, il) => computeStats(gearProfile(kind, il), [], l, gg, {}, { main: 'sword' }); return [gearValue(k('magic', t), k('magic', t - 1), 'sword', t), gearValue(k('rare', t), k('magic', t), 'sword', t)]; });
    check(tierV.every(([a, b]) => a > 1.05 && b > 1.3), `gear: a new tier's magic kit beats the last tier's (value ${tierV.map(v => v[0].toFixed(2)).join(', ')} on tiers 2–5), a rare kit a magic one (${tierV.map(v => v[1].toFixed(2)).join(', ')})`);
  }

  // ---------- ARPG ----------
  {
    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, out = {};
      D.start(true);
      out.packs = D.packs().length;
      // A fresh character starts with the Sword, the Knight's Shield and Roll, and no Main shrine.
      const gemIn = s => (P.gems.find(g => g.id === P.bar[s]) || {}).gem;
      out.shrineOpen = !document.getElementById('mShrine').classList.contains('show') && gemIn('main') === 'sword' && gemIn('guard') === 'block' && gemIn('evade') === 'roll';
      // Scripted player: walk toward the nearest living pack and into melee; the Main gem auto-attacks. Magic Shield on a rhythm.
      D.ctl.aim = null; // a stray headless pointer event can leave a mouse aim point; auto-aim like touch does
      D.setAutoAtk(true); var px = 1e9, pz = 1e9;
      for (let step = 0; step < 240; step++) {
        const alive = D.packs().filter(p => !p.spawned || p.list.some(e => !e.deathT));
        const tgt = alive.sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0];
        // Close in on the nearest awake monster (so props can't block every shot), else walk to the nearest pack.
        const foe = D.enemies().filter(e => !e.deathT && e.awake).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0];
        const goal = foe && Math.hypot(foe.x - P.x, foe.z - P.z) < 14 ? foe : tgt, keep = goal === foe ? 1.4 : 6;
        if (goal) {
          const dx = goal.x - P.x, dz = goal.z - P.z, d = Math.hypot(dx, dz); D.ctl.mx = d > keep ? dx / d : 0; D.ctl.mz = d > keep ? dz / d : 0;
          if (d > keep && Math.hypot(P.x - px, P.z - pz) < .3) { P.x = goal.x - dx / d * keep; P.z = goal.z - dz / d * keep; } // stuck on a prop: hop closer
        }
        if (step % 60 === 0) D.ctl.tap.guard = true;
        var px = P.x, pz = P.z; P.life = Math.max(P.life, 60); D.sim(10);
      }
      D.ctl.mx = D.ctl.mz = 0;
      out.mainGem = P.gems.find(g => g.id === P.bar.main).lvl;
      out.rigged = D.chars.ready && D.G.heroM.rigged && D.enemies().some(e => e.model.rigged);
      out.dressed = D.G.dressed && D.G.obst.length > 40 && D.G.torches.length > 10;
      // Loot is sparse (normal packs mostly give XP), so make sure a rare is among the kills: rares always drop an item.
      const rr = D.spawnEnemy('zombie', P.x + 1, P.z, null, 2); D.kill(rr); D.sim(30);
      out.kills = P.kills; out.lvl = P.lvl; out.loot = P.inv.length + D.items().length;
      for (let i = 0; i < 4; i++) D.dropItem(P.x, P.z, .5);
      D.sim(40); for (const d of D.items()) { P.x = d.x; P.z = d.z; D.sim(2); } out.inv = P.inv.length; // walk over anything that bounced away
      const before = JSON.stringify(P.gear); D.equip(0); out.equipped = JSON.stringify(P.gear) !== before;
      // The passive tree: a level gave points; tapping a glowing node twice takes it.
      D.openPass(); out.treeNodes = document.querySelectorAll('#treeSvg .tn').length; const left0 = D.tree.treeLeft();
      const can = document.querySelector('#treeSvg .tn.can'); can.dispatchEvent(new MouseEvent('click', { bubbles: true })); document.querySelector(`#treeSvg .tn[data-id="${can.dataset.id}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true }));
      out.treeTaken = P.tree.length === 1 && D.tree.treeLeft() === left0 - 1 && left0 === P.lvl - 1;
      document.getElementById('treeClose').click();
      // Boss
      // Stand on clear floor about 7 units from the guardian with a line of sight to it (the arena's set piece has pillars on the
      // diagonals, and a hero placed inside one gets pushed out somewhere arbitrary).
      const bs = D.G.bossSpot, spot = [0, 1, 2, 3, 4, 5, 6, 7].map(k => k * Math.PI / 4 + Math.PI / 8).flatMap(a => [7, 6, 8].map(d => ({ x: bs.x + Math.cos(a) * d, z: bs.z + Math.sin(a) * d })))
        .find(p => !D.blocked(p.x, p.z, .6) && D.los(p.x, p.z, bs.x, bs.z)) || { x: bs.x - 6, z: bs.z };
      out.bossSpotClear = !D.blocked(spot.x, spot.z, .6);
      out.diedBefore = P.dead > 0; for (let k = 0; k < 200 && P.dead > 0; k++) D.sim(1); P.life = D.S.maxLife; // (a death in the packs above respawns first)
      P.x = spot.x; P.z = spot.z; D.sim(30);
      const boss = D.enemies().find(e => e.type === 'boss'); out.boss = !!boss;
      if (boss) { for (let i = 0; i < 30; i++) { P.life = D.S.maxLife; D.sim(5); } out.bossCast = boss.rot > 0; out.bossDbg = [boss.gid, boss.awake, boss.rise, boss.abilT, boss.rot, boss.combo, boss.stun, P.dead, Math.hypot(boss.x - P.x, boss.z - P.z), boss.hp].join(','); P.x = D.G.start.x; P.z = D.G.start.z; D.kill(boss); out.portal = !!D.G.portal; D.sim(10); }
      if (D.G.portal) { P.x = D.G.portal.x; P.z = D.G.portal.z; D.sim(3); }
      out.tier = D.G.tier;
      return out;
    });
    console.log('  arpg:', JSON.stringify(r));
    check(r.shrineOpen, 'arpg: a new character starts with the Sword, the Knight\'s Shield and Roll, and no Main shrine');
    check(r.mainGem >= 2, `arpg: the Main gem levelled from kills (gem level ${r.mainGem})`);
    check(r.rigged, 'arpg: KayKit character models loaded for hero and monsters');
    check(r.dressed, 'arpg: map built from the KayKit dungeon pieces');
    check(r.packs >= 18, `arpg: map has packs (${r.packs})`);
    check(r.kills > 20, `arpg: player fought through packs in melee with the auto-attack (${r.kills} kills)`);
    check(r.lvl >= 2, `arpg: player levelled up (level ${r.lvl})`);
    check(r.loot > 0, `arpg: monsters dropped loot (${r.loot})`);
    check(r.inv >= 4, `arpg: loot picked up into the bag (${r.inv})`);
    check(r.equipped, 'arpg: equipping an item changes gear');
    check(r.treeNodes === Object.keys(TREE).length && r.treeTaken, `arpg: the passive tree panel draws every node (${r.treeNodes}) and a double tap takes a glowing one`);
    check(r.boss && r.bossCast, 'arpg: boss spawned and used abilities');
    check(r.portal && r.tier === 2, `arpg: boss kill opens portal to map 2 (tier ${r.tier})`);
    if (process.env.SCREENSHOT) {
      // Mid-fight: stand on clear floor in sight of a pack that hasn't spawned yet (an offset straight from the pack can land in a
      // wall now that maps are rooms, which left the camera looking at black rock), walk in until it's awake, then swing.
      await page.evaluate(() => {
        const D = window.__dbg, P = D.P, G = D.G; let spot = null;
        for (const pk of D.packs().filter(p => !p.spawned)) { for (let a = 0; a < 12 && !spot; a++) { const x = pk.x + Math.cos(a * .52) * 6, z = pk.z + Math.sin(a * .52) * 6; if (!D.blocked(x, z, .8) && D.los(x, z, pk.x, pk.z)) spot = [x, z, pk]; } if (spot) break; }
        if (spot) { P.x = spot[0]; P.z = spot[1]; }
        P.life = 1e4; G.bannerT = .01; D.sim(10);
        for (let k = 0; k < 90; k++) { const e = D.enemies().filter(e => !e.deathT).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0]; if (e) { const dx = e.x - P.x, dz = e.z - P.z, l = Math.hypot(dx, dz) || 1; D.ctl.mx = l > 2 ? dx / l : 0; D.ctl.mz = l > 2 ? dz / l : 0; } P.life = Math.max(P.life, 100); D.sim(1); }
        D.ctl.mx = D.ctl.mz = 0; D.strike('cleave'); D.sim(4); D.snapCam(); document.getElementById('banner').style.opacity = 0; // the camera eases after the hero at a few frames a second headless: without this it was still looking where the hero had been (the dark shots)
      });
      await new Promise(r => setTimeout(r, 300)); await page.screenshot({ path: process.env.SCREENSHOT });
    }
    check(errors.length === 0, `arpg: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- Level layout: rooms and corridors (src/world/gen.js; walls are a grid, see world/map.js) ----------
  {
    // The generator is pure: check lots of layouts here in Node, then the live game's map in the browser.
    let s = SEED; const rng = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const N = 200, MIN_WALK = 45, MIN_SHORTEST = 35; // seconds at base move speed
    const st = { minWalk: 1e9, maxWalk: 0, minShort: 1e9, unreachable: 0, rooms: 1e9, apart: 1e9, sizes: 1e9, side: 1e9, badRoom: 0, tiles: 0 };
    const ds = { doors: 0, offGap: 0, unrecorded: 0, wrongTo: 0, unpaired: 0 };
    for (let k = 0; k < N; k++) {
      const L = generateLevel({}, rng), at = (x, z) => cellOf(L, z) * L.n + cellOf(L, x), f = walkField(L, cellOf(L, L.start.x), cellOf(L, L.start.z));
      st.minShort = Math.min(st.minShort, f[at(L.boss.x, L.boss.z)] * L.cell / HERO.ms);
      st.minWalk = Math.min(st.minWalk, L.routeLen / HERO.ms); st.maxWalk = Math.max(st.maxWalk, L.routeLen / HERO.ms);
      st.apart = Math.min(st.apart, f[at(L.boss.x, L.boss.z)] < 0 ? -1 : f[at(L.boss.x, L.boss.z)]);
      for (let i = 0; i < L.n * L.n; i++) if (L.grid[i] && f[i] < 0) st.unreachable++; // a floor cell you can't walk to
      for (const r of L.rooms) if (f[at(r.x, r.z)] < 0 || !L.grid[at(r.x, r.z)]) st.badRoom++;
      st.rooms = Math.min(st.rooms, L.rooms.length); st.sizes = Math.min(st.sizes, new Set(L.rooms.map(r => r.w * r.h)).size);
      st.side = Math.min(st.side, L.rooms.filter(r => r.kind === 'side').length);
      st.tiles += L.grid.reduce((a, v) => a + v, 0) / (L.n * L.n) / N;
      // the outer ring of cells is always wall, so nothing can leave the grid
      for (let i = 0; i < L.n; i++) if (L.grid[i] || L.grid[(L.n - 1) * L.n + i] || L.grid[i * L.n] || L.grid[i * L.n + L.n - 1]) st.badRoom++;
      doorCheck(L, ds);
    }
    console.log('  doors:', JSON.stringify(ds));
    check(ds.doors > 0 && ds.offGap === 0 && ds.unrecorded === 0 && ds.wrongTo === 0 && ds.unpaired === 0, `doors: every door (${ds.doors} over ${N} layouts) lies on a gap in its room's wall, exactly as wide, every gap has a door, and each leads to the room its 'to' says (${ds.offGap} off a gap, ${ds.unrecorded} unrecorded gaps, ${ds.wrongTo} lead elsewhere, ${ds.unpaired} without a twin)`);
    // Room roles (world/gen.js assignRoles, data/dungeon.js RHYTHM) on 200 more layouts: every room has one, the entrance and the
    // guardian keep theirs, the warm-up stays combat, every level has an elite and a treasure room, rest rooms are mid-route, on
    // the route, at most one a level, and the optional beats mostly sit on side branches.
    {
      const rs = { levels: 0, noRole: 0, badEnds: 0, warmBeat: 0, noElite: 0, noTreasure: 0, rest: 0, restLevels: 0, badRest: 0, elite: 0, eliteSide: 0, treasure: 0, treasureSide: 0, combat: 0, rooms: 0 };
      const warm = RHYTHM.warm, restB = RHYTHM.beats.find(b => b.role === 'rest');
      for (let k = 0; k < N; k++) {
        const L = generateLevel({}, rng), R = L.rooms; rs.levels++; rs.rooms += R.length;
        for (const r of R) { if (!ROLES[r.role]) rs.noRole++; if (r.role === 'combat') rs.combat++; }
        if (R[L.route[0]].role !== 'start' || R[L.route[L.route.length - 1]].role !== 'guardian' || R.filter(r => r.role === 'start' || r.role === 'guardian').length !== 2) rs.badEnds++;
        for (const r of R) if (r.role !== 'combat' && r.role !== 'start' && r.role !== 'guardian' && routePlace(L, r) < warm - 1e-9) rs.warmBeat++;
        const el = R.filter(r => r.role === 'elite'), tr = R.filter(r => r.role === 'treasure'), re = R.filter(r => r.role === 'rest');
        if (!el.length) rs.noElite++; if (!tr.length) rs.noTreasure++;
        rs.elite += el.length; rs.eliteSide += el.filter(r => r.kind === 'side').length; rs.treasure += tr.length; rs.treasureSide += tr.filter(r => r.kind === 'side').length;
        rs.rest += re.length; if (re.length) rs.restLevels++;
        if (re.length > 1 || re.some(r => r.kind !== 'main' || routePlace(L, r) < restB.at[0] - 1e-9 || routePlace(L, r) > restB.at[1] + 1e-9)) rs.badRest++;
      }
      console.log('  roles:', JSON.stringify(rs), `per level: elite ${(rs.elite / N).toFixed(2)}, treasure ${(rs.treasure / N).toFixed(2)}, rest ${(rs.rest / N).toFixed(2)}`);
      check(rs.noRole === 0 && rs.badEnds === 0, `roles: every room has a role (${rs.rooms} rooms over ${N} layouts), the entrance first and the guardian last`);
      check(rs.warmBeat === 0 && rs.noElite === 0 && rs.noTreasure === 0, `roles: the rhythm holds on ${N} layouts: the warm-up is combat only (${rs.warmBeat} beats in it), every level has an elite (${rs.noElite} without) and a treasure room (${rs.noTreasure} without)`);
      check(rs.badRest === 0 && rs.restLevels > N * .3 && rs.restLevels < N * .7, `roles: rest rooms are sparse: at most one a level, on the route, mid-route (${rs.restLevels} of ${N} levels have one, ${rs.badRest} misplaced)`);
      check(rs.eliteSide > rs.elite * .7 && rs.treasureSide > rs.treasure * .4, `roles: optional beats prefer side branches (elites ${rs.eliteSide} of ${rs.elite} on side rooms, treasure ${rs.treasureSide} of ${rs.treasure})`);
    }
    // Set pieces (world/gen.js setPieces, data/dungeon.js SET) on 200 more layouts: every special room gets its set piece; its
    // doorways still sit on real gaps and lead where they say; every piece is inside its room, clear of the walls and the corridor
    // lines; the hero can walk from the first doorway to every other doorway and up to the chest, flame or elite; a vault's
    // partition leaves the doorway's line open.
    {
      const sp = { rooms: 0, missing: 0, arena: 0, vault: 0, ante: 0, chapel: 0, hall: 0, props: 0, inWall: 0, onLine: 0, outside: 0, overlap: 0, noSpot: 0, spotBad: 0, doorsCut: 0, spotFar: 0, wallBad: 0 };
      const ds2 = { doors: 0, offGap: 0, unrecorded: 0, wrongTo: 0, unpaired: 0 }, reach = { vault: 2.4, chapel: 3, hall: 2.2, arena: 2 };
      for (let k = 0; k < N; k++) {
        const L = generateLevel({}, rng);
        doorCheck(L, ds2);
        for (const r of L.rooms) {
          const want = Object.values(SET).some(T => T.role === r.role);
          if (!want) continue; sp.rooms++; if (!r.set) { sp.missing++; continue; }
          sp[r.set.kind]++; if (r.set.ante) sp.ante++;
          const all = r.set.props.flatMap(p => p.c);
          for (const p of r.set.props) {
            sp.props++;
            for (const [x, z, cr] of p.c) {
              if (wallHit(L, x, z, cr)) sp.inWall++;
              if (lineDist(L, x, z) < cr + SET.lineGap - 1e-6) sp.onLine++;
              if (roomAt(L, x, z) !== r) sp.outside++;
            }
            if (!p.c.length && roomAt(L, p.x, p.z) !== r) sp.outside++;
          }
          for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) { const [x1, z1, r1] = all[a], [x2, z2, r2] = all[b]; if (Math.hypot(x1 - x2, z1 - z2) < r1 + r2 - .4 && !r.set.props.some(p => p.c.includes(all[a]) && p.c.includes(all[b]))) sp.overlap++; }
          const s0 = r.set.spot; if (!s0) { sp.noSpot++; continue; }
          if (roomAt(L, s0.x, s0.z) !== r || wallHit(L, s0.x, s0.z, .8) || (r.set.kind !== 'vault' && all.some(([x, z, cr]) => Math.hypot(x - s0.x, z - s0.z) < cr + .8))) sp.spotBad++;
          const w = setWalk(L, r); if (w.doors !== r.doors.length) sp.doorsCut++; if (w.spot > reach[r.set.kind]) sp.spotFar++;
          for (const [i, j] of r.set.wall) if (i < r.i0 || j < r.j0 || i >= r.i0 + r.w || j >= r.j0 + r.h || L.grid[j * L.n + i]) sp.wallBad++;
        }
      }
      console.log('  set pieces:', JSON.stringify(sp), 'doors:', JSON.stringify(ds2));
      check(sp.missing === 0 && sp.arena === N && sp.vault > 0 && sp.ante > 0 && sp.chapel > 0 && sp.hall > 0, `set pieces: every guardian, treasure, rest and elite room gets one (${sp.arena} arenas, ${sp.vault} vaults (${sp.ante} with an antechamber), ${sp.chapel} rest chapels, ${sp.hall} elite halls over ${N} layouts)`);
      check(ds2.offGap === 0 && ds2.unrecorded === 0 && ds2.wrongTo === 0 && ds2.unpaired === 0 && sp.doorsCut === 0 && sp.wallBad === 0, `set pieces: doorways still sit on real gaps and lead where they say (${ds2.doors} doors), and in every set-piece room the hero can walk from one doorway to every other (${sp.doorsCut} cut off)`);
      check(sp.props > 0 && sp.inWall === 0 && sp.onLine === 0 && sp.outside === 0 && sp.overlap === 0, `set pieces: none of the ${sp.props} pieces is in a wall, across a corridor's line, outside its room or in another piece (${sp.inWall}, ${sp.onLine}, ${sp.outside}, ${sp.overlap})`);
      check(sp.spotBad === 0 && sp.spotFar === 0, `set pieces: the chest, flame and elite stand clear in their room, and the hero can walk up to them (${sp.noSpot} rooms without a spot use the old placement, ${sp.spotBad} blocked, ${sp.spotFar} out of reach)`);
    }
    console.log('  layouts:', JSON.stringify({ ...st, floor: Math.round(st.tiles * 100) + '%' }));
    check(st.apart > 0 && st.minShort >= MIN_SHORTEST, `layout: guardian is a path apart from the start (shortest walk ${st.minShort.toFixed(0)}s at base speed over ${N} layouts, at least ${MIN_SHORTEST}s)`);
    check(st.unreachable === 0 && st.badRoom === 0, `layout: every room and floor cell is reachable from the start (${st.unreachable} unreachable cells, ${st.badRoom} bad rooms)`);
    check(st.minWalk >= MIN_WALK, `layout: walking the route takes ${st.minWalk.toFixed(0)}-${st.maxWalk.toFixed(0)}s at base speed (at least ${MIN_WALK}s)`);
    check(st.sizes >= 4 && st.side >= 1, `layout: rooms vary in size (${st.sizes}+ sizes) with side branches (${st.side}+)`);

    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, G = D.G, out = {}; D.start(true);
      let L = G.layout; const solidAt = (i, j) => i < 0 || j < 0 || i >= L.n || j >= L.n || !L.grid[j * L.n + i];
      const hit = (x, z, r) => { for (let j = Math.floor((z - r + L.half) / L.cell); j <= Math.floor((z + r + L.half) / L.cell); j++) for (let i = Math.floor((x - r + L.half) / L.cell); i <= Math.floor((x + r + L.half) / L.cell); i++) { if (!solidAt(i, j)) continue; const cx = Math.max(-L.half + i * L.cell, Math.min(x, -L.half + (i + 1) * L.cell)), cz = Math.max(-L.half + j * L.cell, Math.min(z, -L.half + (j + 1) * L.cell)); if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) return true; } return false; };
      out.layout = !!L && L.rooms.length >= 10;
      out.packsInWalls = G.packs.filter(p => hit(p.x, p.z, 1.5)).length; out.packs = G.packs.length;
      out.propsInWalls = G.obst.filter(o => hit(o.x, o.z, o.r)).length; out.props = G.obst.length;
      out.startFree = !hit(G.start.x, G.start.z, 1) && !hit(G.bossSpot.x, G.bossSpot.z, 1);
      out.packRooms = new Set(G.packs.map(p => Math.round(p.rank * 4))).size;
      // Wake every pack and the guardian by standing at each; no monster may spawn inside a wall.
      let enemies = 0, bad = 0, asleepThrough = 0;
      for (const p of [...G.packs, { x: G.bossSpot.x, z: G.bossSpot.z }]) {
        P.x = p.x + 5; P.z = p.z; P.life = 1e5; D.ctl.mx = D.ctl.mz = 0; D.sim(1);
        for (const e of G.enemies) if (!e.chk) { e.chk = 1; enemies++; if (hit(e.sx, e.sz, e.r * .9)) bad++; }
      }
      out.enemies = enemies; out.enemiesInWalls = bad;
      // Aggro needs sight: a pack in another room stays asleep while you stand in the start room.
      D.start(true); L = G.layout; P.x = G.start.x; P.z = G.start.z; D.sim(40);
      out.farAwake = G.enemies.filter(e => e.awake).length;
      // Walls hold: charge every wall from a random floor spot and never end up inside one.
      const floor = []; for (let j = 0; j < L.n; j++) for (let i = 0; i < L.n; i++) if (L.grid[j * L.n + i]) floor.push([i, j]);
      let inside = 0, tries = 0;
      for (let t = 0; t < 120; t++) {
        const [i, j] = floor[(t * 7919) % floor.length]; P.x = -L.half + (i + .5) * L.cell; P.z = -L.half + (j + .5) * L.cell; P.dead = 0; P.life = 1e5;
        const a = t * 2.399; D.ctl.mx = Math.cos(a); D.ctl.mz = Math.sin(a);
        for (let k = 0; k < 25; k++) { D.sim(1); tries++; if (hit(P.x, P.z, P.r * .9)) inside++; }
      }
      D.ctl.mx = D.ctl.mz = 0; out.insideWalls = inside; out.moves = tries;
      return out;
    });
    console.log('  level:', JSON.stringify(r));
    check(r.layout, 'level: the live map has a room layout');
    check(r.packsInWalls === 0 && r.propsInWalls === 0 && r.startFree, `level: no pack (${r.packs}) or prop (${r.props}) inside a wall`);
    check(r.enemies > 40 && r.enemiesInWalls === 0, `level: no monster spawns inside a wall (${r.enemies} spawned)`);
    check(r.farAwake === 0, `level: nothing wakes from the start room (${r.farAwake} awake)`);
    check(r.insideWalls === 0, `level: the hero can't walk into walls (${r.moves} ticks of charging)`);
    check(errors.length === 0, `level: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }
  {
    // Set pieces in the live game (world/gen.js setPieces): over several maps every piece is a real collider, the chest stands on
    // its vault's plinth, the rest flame in its chapel and the elite at the far end of its hall; the monsters of those rooms (the
    // elite and minions, chest guards, the guardian) never spawn inside a wall or a piece. Then the same without the dungeon models
    // (the primitive fallback). SCREENSHOT also saves one shot of each set piece.
    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, G = D.G, P = D.P, out = { maps: 0, sets: {}, collMissing: 0, chestOff: 0, flameOff: 0, eliteOff: 0, spawned: 0, inside: 0 };
      const near = (a, b, d) => Math.hypot(a.x - b.x, a.z - b.z) < d;
      const look = () => {
        const L = G.layout; out.maps++;
        for (const rm of L.rooms) if (rm.set) {
          out.sets[rm.set.kind] = (out.sets[rm.set.kind] || 0) + 1;
          for (const p of rm.set.props) for (const [x, z, cr] of p.c) if (!G.obst.some(o => o.x === x && o.z === z && o.r === cr)) out.collMissing++;
          const sp = rm.set.spot; if (!sp) continue;
          if (rm.set.kind === 'vault' && !G.chests.some(c => c.room === rm.id && near(c, sp, .01))) out.chestOff++;
          if (rm.set.kind === 'chapel' && !(G.rest && G.rest.room === rm.id && near(G.rest, sp, .01))) out.flameOff++;
          if (rm.set.kind === 'hall' && !G.packs.some(p => p.elite && p.room === rm.id && near(p, sp, .01))) out.eliteOff++;
        }
        const ids = new Set(L.rooms.filter(rm => rm.set).map(rm => rm.id)), before = new Set(G.enemies);
        for (const p of [...G.packs.filter(p => ids.has(p.room)), { x: G.bossSpot.x, z: G.bossSpot.z }]) { P.x = p.x + 3; P.z = p.z; P.life = 1e5; D.ctl.mx = D.ctl.mz = 0; D.sim(1); }
        for (const e of G.enemies) if (!before.has(e)) { out.spawned++; if (D.blocked(e.sx, e.sz, .25)) out.inside++; }
      };
      D.start(true); look();
      for (let m = 0; m < 7; m++) { D.newMap(1); look(); }
      out.dressed = D.dun.ready; D.dun.ready = false; // the primitive fallback
      for (let m = 0; m < 4; m++) { D.newMap(1); look(); }
      out.fallback = !G.dressed; D.dun.ready = out.dressed; D.newMap(1);
      return out;
    });
    if (process.env.SCREENSHOT) { // each set piece, from inside the room looking at its spot
      for (const kind of ['arena', 'vault', 'chapel', 'hall']) {
        await page.evaluate(kind => {
          const D = window.__dbg, G = D.G, P = D.P, want = r => r.set && r.set.kind === kind && r.set.spot && (kind !== 'vault' || r.set.ante);
          for (let n = 0; n < 40 && !G.layout.rooms.some(want); n++) D.newMap(1);
          const r = G.layout.rooms.find(want); if (!r) return;
          // stand on the far side of the room's centre from the spot, toward the camera if we can, so the room fills the shot
          const sp = r.set.spot; let best = null;
          for (let a = 0; a < 24; a++) for (const d of kind === 'vault' ? [4.5, 4, 3.5] : [8, 7, 6, 5, 4]) { const x = sp.x + Math.cos(a / 24 * 6.28) * d, z = sp.z + Math.sin(a / 24 * 6.28) * d; if (!D.blocked(x, z, .6) && D.los(x, z, sp.x, sp.z) && (!best || z + d * .5 > best[2])) best = [x, z, z + d * .5]; }
          if (best) { P.x = best[0]; P.z = best[1]; } P.life = 1e5; G.bannerT = .01; G.packs.forEach(p => { if (p.room === r.id) p.spawned = true; }); // keep the room quiet for the picture
          D.sim(3); D.snapCam(); document.getElementById('banner').style.opacity = 0;
        }, kind);
        await new Promise(r => setTimeout(r, 300)); await page.screenshot({ path: process.env.SCREENSHOT.replace(/\.png$/, `-${kind}.png`) });
      }
    }
    console.log('  set pieces live:', JSON.stringify(r));
    check(r.sets.arena === r.maps && r.sets.vault > 0 && r.sets.hall > 0 && r.collMissing === 0, `set pieces: built in the live game over ${r.maps} maps (${JSON.stringify(r.sets)}), every piece a collider`);
    check(r.chestOff === 0 && r.flameOff === 0 && r.eliteOff === 0, `set pieces: the chest on its plinth, the rest flame in its chapel, the elite at the end of its hall (${r.chestOff}, ${r.flameOff}, ${r.eliteOff} elsewhere)`);
    check(r.spawned > 20 && r.inside === 0, `set pieces: no monster in a set-piece room or the guardian spawns inside a wall or a piece (${r.spawned} spawned, ${r.inside} inside)`);
    check(r.dressed && r.fallback, 'set pieces: the primitive fallback (no dungeon models) builds them too');
    check(errors.length === 0, `set pieces: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }
  {
    // The autopilot with the level cleared walks the route to the guardian: round every corner, no teleporting.
    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, G = D.G, out = {};
      D.setRide(true); D.start(true); G.packs = []; D.ride.pw = 250; D.ctl.auto = true; D.ctl.main = false;
      let t = 0, walked = 0, lx = P.x, lz = P.z; const best = { d: 1e9 };
      for (; t < 20000; t++) { D.sim(1); walked += Math.hypot(P.x - lx, P.z - lz); lx = P.x; lz = P.z; const d = Math.hypot(P.x - G.bossSpot.x, P.z - G.bossSpot.z); best.d = Math.min(best.d, d); if (d < 14) break; }
      D.setRide(false);
      out.arrived = best.d < 14; out.secs = Math.round(t * .033); out.walked = Math.round(walked); out.routeLen = Math.round(G.layout.routeLen);
      return out;
    });
    console.log('  autopilot route:', JSON.stringify(r));
    check(r.arrived, `autopilot: follows the route to the guardian (${r.secs}s, ${r.walked} units walked, route ${r.routeLen})`);
    check(errors.length === 0, `autopilot route: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- Route choice at junctions (game/route.js): wait for a pick, default to clearing everything, a tap picks ----------
  {
    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, G = D.G, out = {};
      D.start(true);
      // A route room with a side room off it, and the next room along the route (new maps until one has it).
      const find = L => L.route.findIndex((id, i) => i < L.route.length - 1 && L.edges.some(e => (e.a === id || e.b === id) && L.rooms[e.a === id ? e.b : e.a].kind === 'side'));
      for (let n = 0; n < 20 && find(G.layout) < 0; n++) D.newMap(1);
      const L = G.layout, k = find(L);
      const C = L.rooms[L.route[k]], next = L.rooms[L.route[k + 1]];
      const side = L.rooms[L.edges.map(e => e.a === C.id ? e.b : e.b === C.id ? e.a : -1).find(id => id >= 0 && L.rooms[id].kind === 'side')];
      // Only two packs left on the map: one in the side room, one in the next room (both far enough not to spawn).
      G.enemies.forEach(e => { e.deathT = 1; e.gone = true; });
      const pk = (room) => ({ x: room.x, z: room.z, mem: [], spawned: false, awake: false, list: [], rank: room.rank });
      const sp = pk(side), np = pk(next); G.packs = [sp, np]; G.chests = []; // (no treasure chests: they count as something to go to)
      D.resetRoute(); P.x = C.x; P.z = C.z; D.ctl.tapDir = null;
      const t0 = D.routeTarget(.1); out.waits = t0 === 'wait' && !!G.jn;
      out.kinds = G.jn ? G.jn.opts.map(o => o.kind).join(',') : '';
      out.defaultSide = G.jn && G.jn.opts[G.jn.sel].kind === 'side';
      // Each sign stands at a real doorway of this room, the one whose corridor leads to that way's room.
      out.atDoors = !!G.jn && G.jn.opts.every(o => C.doors.includes(o.door) && o.door.to === o.to);
      let t = .1, res = 'wait'; while (res === 'wait' && t < 10) { res = D.routeTarget(.1); t += .1; }
      out.waitSecs = Math.round(t * 10) / 10; out.toSide = res === sp && G.jn && G.jn.mode === 'go';
      // During the grace period a tap toward the onward exit changes the way, and skips the side room.
      const on = G.jn.opts.find(o => o.kind === 'onward'); D.ctl.tapDir = [Math.sign(on.door.x - P.x) * (Math.abs(on.door.x - P.x) > Math.abs(on.door.z - P.z) ? 1 : 0), Math.sign(on.door.z - P.z) * (Math.abs(on.door.z - P.z) >= Math.abs(on.door.x - P.x) ? 1 : 0)];
      out.toNext = D.routeTarget(.1) === np && G.skip.has(side.id);
      // A tap while waiting picks straight away.
      D.resetRoute(); D.routeTarget(.1); D.ctl.tapDir = [Math.sign(side.x - P.x) * (Math.abs(side.x - P.x) > Math.abs(side.z - P.z) ? 1 : 0), Math.sign(side.z - P.z) * (Math.abs(side.z - P.z) >= Math.abs(side.x - P.x) ? 1 : 0)];
      out.quick = D.routeTarget(.1) === sp && G.jn.picked;
      // With only one way on, no stop.
      D.resetRoute(); G.packs = [np]; out.noStop = D.routeTarget(.1) === np && !G.jn;
      return out;
    });
    console.log('  route:', JSON.stringify(r));
    check(r.waits && r.kinds.includes('side') && r.kinds.includes('onward') && r.defaultSide, `route: a cleared room with a side room and a way onward stops and offers both, defaulting to the side room (${r.kinds})`);
    check(r.atDoors, 'route: each junction sign stands at the real doorway (room.doors) of the way it offers');
    check(r.toSide && r.waitSecs >= 4.9 && r.waitSecs <= 5.2, `route: with no pick it takes the default after about 5 s (${r.waitSecs}s)`);
    check(r.toNext, 'route: a D-pad tap during the grace period switches to Onward and skips the side room');
    check(r.quick, 'route: a tap while waiting picks straight away');
    check(r.noStop, 'route: with only one way on, the autopilot doesn\'t stop');
    check(errors.length === 0, `route: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- Fog gate (game/gate.js): the guardian arena seals once the fight starts, until the guardian dies or you do ----------
  {
    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, G = D.G, out = {};
      const enter = () => {
        D.start(true); G.packs = []; G.enemies.forEach(e => { e.deathT = 1; e.gone = true; }); D.sim(1);
        const L = G.layout, B = L.rooms.find(r => r.kind === 'boss'), g = G.gate, d = g.door, n = g.n;
        // Just inside the doorway, then wait for the guardian to wake (it stands in the middle of the arena).
        P.x = d.x - n[0] * 3; P.z = d.z - n[1] * 3; P.life = 1e6;
        for (let k = 0; k < 120 && !g.shut; k++) { P.life = 1e6; D.sim(1); }
        return { L, B, g, d, n };
      };
      const cellsSolid = (L, g) => g.cells.every(([i, j]) => !L.grid[j * L.n + i]);
      const inArena = (L, B) => { const i = Math.floor((P.x + L.half) / L.cell), j = Math.floor((P.z + L.half) / L.cell); return i >= B.i0 && i < B.i0 + B.w && j >= B.j0 && j < B.j0 + B.h; };
      const walkOut = (A, ticks) => { const { d, n } = A; let left = false; for (let k = 0; k < ticks; k++) { P.life = 1e6; const dx = d.x + n[0] * 6 - P.x, dz = d.z + n[1] * 6 - P.z, l = Math.hypot(dx, dz) || 1; D.ctl.mx = dx / l; D.ctl.mz = dz / l; D.sim(1); if (!inArena(A.L, A.B)) left = true; } D.ctl.mx = D.ctl.mz = 0; return left; };
      let A = enter(); const boss = G.bossSpec.e;
      out.gate = !!A.g && A.g.room === A.B.id && A.B.doors.length === 1;
      out.sealed = A.g.shut && !!boss && boss.awake && cellsSolid(A.L, A.g);
      out.held = !walkOut(A, 150); // walking straight at the doorway for 5 s doesn't get you out
      // The autopilot stays committed: with a pack waiting outside it still doesn't try to leave.
      G.packs = [{ x: A.d.x + A.n[0] * 8, z: A.d.z + A.n[1] * 8, mem: [], spawned: true, awake: false, list: [{ deathT: 0 }], rank: 0 }];
      D.setRide(true); D.ride.pw = 250; D.ctl.auto = true; let apLeft = false;
      for (let k = 0; k < 150; k++) { P.life = 1e6; D.sim(1); if (!inArena(A.L, A.B)) apLeft = true; }
      D.ctl.auto = false; D.setRide(false); G.packs = [];
      out.apHeld = !apLeft && A.g.shut;
      // The guardian dies: the gate opens for good and you can walk out.
      D.kill(boss); D.sim(2);
      out.opened = !A.g.shut && A.g.done && !cellsSolid(A.L, A.g);
      P.x = A.d.x - A.n[0] * 3; P.z = A.d.z - A.n[1] * 3; out.leaves = walkOut(A, 150);
      // You die: it reopens (and the guardian resets).
      A = enter(); out.sealed2 = A.g.shut;
      P.invuln = 0; P.blocking = false; P.shield = 0; D.hurtP(1e9, 'test', { kind: 'unblockable' }); D.sim(1);
      out.deathOpens = P.dead > 0 && !A.g.shut && !cellsSolid(A.L, A.g);
      D.sim(100); out.respawned = P.dead <= 0 && !A.g.shut;
      return out;
    });
    console.log('  fog gate:', JSON.stringify(r));
    check(r.gate && r.sealed, 'fog gate: the guardian arena has one doorway with a fog gate, and it seals once you\'re inside and the guardian wakes');
    check(r.held && r.apHeld, 'fog gate: while it\'s sealed you can\'t walk out, and the autopilot doesn\'t try to');
    check(r.opened && r.leaves, 'fog gate: it opens when the guardian dies and you can walk back out');
    check(r.sealed2 && r.deathOpens && r.respawned, 'fog gate: dying opens it again');
    check(errors.length === 0, `fog gate: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- Crypt levels (step 9 part A): each tier is its own level, with its pack mix, layout, pools and guardian ----------
  {
    // Data and layouts, in Node: every tier names a level with a guardian; each level's layouts are sound with its own tuning.
    const lv = LEVELS.slice(0, 3);
    check(LEVELS.length >= 5 && LEVELS.every(L => L.name && L.rule && GUARDIANS[L.guardian]) && lv.map(L => L.guardian).join() === 'knight,captain,plague',
      `levels: tiers 1–5 are ${LEVELS.map(L => `${L.name} (${GUARDIANS[L.guardian].name})`).join(', ')}`);
    const types = m => new Set(MIX[m].packs.flatMap(p => p.map(([t]) => t)));
    check([...types('halls')].sort().join() === 'runner,zombie' && types('ossuary').has('archer') && !types('ossuary').has('bloater') && types('tombs').has('bloater')
      && MIX.ossuary.packs.filter(p => p.some(([t]) => t === 'archer')).length >= 4 && MIX.halls.rareTypes.every(t => t === 'zombie'),
      `levels: pack mixes: Crypt Halls only skeleton warriors and runners, the Ossuary's archers in most packs, bloaters from Flooded Tombs`);
    let s2 = SEED + 7; const rng2 = () => { s2 = (s2 + 0x6D2B79F5) >>> 0; let t = s2; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const lay = {};
    for (const [k, L0] of lv.entries()) {
      const o = { ...L0.gen, pools: !!L0.pools }, q = lay[k + 1] = { doors: { doors: 0, offGap: 0, unrecorded: 0, wrongTo: 0, unpaired: 0 }, unreach: 0, w: new Set(), area: 0, pools: 0, poolBad: 0, poolRooms: 0 };
      for (let n = 0; n < 100; n++) {
        const L = generateLevel(o, rng2), f = walkField(L, cellOf(L, L.start.x), cellOf(L, L.start.z));
        doorCheck(L, q.doors); for (let i = 0; i < L.n * L.n; i++) if (L.grid[i] && f[i] < 0) q.unreach++;
        for (const r of L.rooms) for (const d of r.doors) q.w.add(d.w);
        q.area += L.rooms.filter(r => r.role === 'combat').reduce((a, r) => a + r.w * r.h, 0) / L.rooms.filter(r => r.role === 'combat').length / 100;
        q.pools += L.pools.length / 100; q.poolRooms += new Set(L.pools.map(p => p.room)).size / 100;
        for (const p of L.pools) if (L.rooms[p.room].role !== 'combat' || roomAt(L, p.x, p.z) !== L.rooms[p.room] || wallHit(L, p.x, p.z, p.r) || lineDist(L, p.x, p.z) < p.r + POOLS.lineGap - 1e-6 || L.pools.some(o => o !== p && Math.hypot(o.x - p.x, o.z - p.z) < o.r + p.r)) q.poolBad++;
      }
      q.w = [...q.w].map(v => +v.toFixed(1)).join('/'); q.area = +q.area.toFixed(1); q.pools = +q.pools.toFixed(1); q.poolRooms = +q.poolRooms.toFixed(1);
    }
    console.log('  level layouts:', JSON.stringify(lay));
    check(Object.values(lay).every(q => q.doors.offGap + q.doors.unrecorded + q.doors.wrongTo + q.doors.unpaired === 0 && q.unreach === 0), `levels: every level's layouts (100 each) are sound with its own tuning: doors on real gaps leading where they say, every floor cell reachable`);
    check(lay[2].w === String(GEN.cell) && lay[1].w === String(GEN.cell * 2) && lay[1].area > lay[2].area, `levels: Crypt Halls has open rooms (combat rooms ${lay[1].area} cells on average, Ossuary ${lay[2].area}); the Ossuary's corridors are one tile wide (doorways ${lay[2].w} units, Crypt Halls ${lay[1].w})`);
    check(lay[1].pools === 0 && lay[2].pools === 0 && lay[3].pools >= 6 && lay[3].poolBad === 0, `levels: only Flooded Tombs has poison pools (${lay[3].pools} a level in ${lay[3].poolRooms} rooms), each in a combat room, clear of walls, the corridor lines and each other (${lay[3].poolBad} misplaced)`);

    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, S = D.S, G = D.G, ctl = D.ctl, out = { lv: {} };
      D.start(true);
      // Each tier in play: its layout, banner, packs from its mix, its guardian behind the fog gate.
      for (const t of [1, 2, 3]) {
        const Lv = D.LEVELS[t - 1]; D.newMap(t); const L = G.layout, o = out.lv[t] = {};
        o.banner = document.getElementById('bT').textContent === Lv.name.toUpperCase();
        o.doorW = L.rooms[0].doors[0].w; o.pools = G.pools.length;
        const ok = new Set(G.packs.flatMap(p => p.mem));
        o.types = [...ok].sort().join(); o.rares = [...new Set(G.packs.filter(p => p.rare && !p.elite).map(p => p.rare))].sort().join();
        o.guardian = G.bossSpec.id;
        // Into the arena: the guardian wakes, its name on the boss bar, the gate seals; it dies, the gate opens.
        G.packs = []; G.enemies.forEach(e => { e.deathT = 1; e.gone = true; }); D.sim(1);
        const g = G.gate, d = g.door, n = g.n; P.x = d.x - n[0] * 3; P.z = d.z - n[1] * 3;
        for (let k = 0; k < 150 && !g.shut; k++) { P.life = 1e6; D.sim(1); }
        const b = G.bossSpec.e; o.gid = b && b.gid; o.bar = document.getElementById('bossName').textContent; o.sealed = g.shut && !!b && b.awake;
        D.kill(b); D.sim(2); o.opened = !g.shut && g.done && !!G.portal; o.falls = document.getElementById('bT').textContent;
      }
      // Poison pools (Flooded Tombs): standing in one hurts (poison, through a raised shield); a step out stops it.
      D.newMap(3); G.packs = []; G.enemies.forEach(e => { e.deathT = 1; e.gone = true; }); D.sim(1);
      const pl = G.pools[0]; P.x = pl.x; P.z = pl.z; Object.assign(P, { life: S.maxLife, invuln: 0 }); P.takenBy = {}; ctl.guard = true; D.sim(61); ctl.guard = false;
      out.poolHurt = Math.round(S.maxLife - P.life); out.poolType = P.lastHurt && P.lastHurt.type; out.poolSrc = Object.keys(P.takenBy).join();
      P.x = pl.x + pl.r + 2; P.z = pl.z; P.life = S.maxLife; D.sim(61); out.dry = P.life === S.maxLife;
      // ... and resisted by poison resistance.
      const res = S.res.poison; S.res.poison = .5; P.x = pl.x; P.z = pl.z; P.life = S.maxLife; D.sim(61); out.poolResisted = Math.round(S.maxLife - P.life); S.res.poison = res;
      // Avoidable: walking past a pool the way the autopilot steers, it goes round; standing in one with its target outside, it steps out.
      G.layout = null; G.obst = []; const fake = { x: 0, z: 0, r: 2.2, tick: 0, top: { material: {} }, rim: { material: {} }, ph: 0 }; G.pools = [fake];
      P.x = -7; P.z = .3; let inside = 0, minD = 1e9;
      for (let k = 0; k < 400 && Math.hypot(P.x - 9, P.z) > .5; k++) { const [dx, dz] = D.steer(P, 9, 0); P.x += dx * .1; P.z += dz * .1; const dd = Math.hypot(P.x, P.z); minD = Math.min(minD, dd); if (dd < fake.r) inside++; }
      out.walkRound = { inside, minD: +minD.toFixed(2), reached: Math.hypot(P.x - 9, P.z) <= .5 };
      P.x = .5; P.z = 0; const z = D.spawnEnemy('zombie', 2.4, 0, null, 0); z.awake = true; z.spd = 0; z.atkT = 99;
      const dir = D.autopilot(.033); out.stepOut = dir[0] > .3; // out of the pool, toward the zombie's side
      z.x = 1; const dir2 = D.autopilot(.033); out.stayIn = Math.hypot(dir2[0], dir2[1]) < .01; // its target stands in the pool: it fights there
      G.pools = [];
      return out;
    });
    console.log('  levels:', JSON.stringify(r));
    const L1 = r.lv[1], L2 = r.lv[2], L3 = r.lv[3];
    check(L1.banner && L2.banner && L3.banner, 'levels: entering a map shows its level\'s name (Crypt Halls, Ossuary, Flooded Tombs)');
    check(L1.types === 'runner,zombie' && L1.rares.replace(/zombie,?/g, '') === '' && L2.types.includes('archer') && !L2.types.includes('bloater') && L3.types.includes('bloater'), `levels: packs come from the level's mix (tier 1: ${L1.types}, rares ${L1.rares}; tier 2: ${L2.types}; tier 3: ${L3.types})`);
    check(L2.doorW < L1.doorW && L1.pools === 0 && L2.pools === 0 && L3.pools > 0, `levels: the live Ossuary has narrow doorways (${L2.doorW} vs ${L1.doorW}) and only Flooded Tombs has pools (${L3.pools})`);
    check(['knight', 'captain', 'plague'].every((g, i) => r.lv[i + 1].guardian === g && r.lv[i + 1].gid === g) && /KNIGHT/.test(L1.bar) && /CAPTAIN/.test(L2.bar) && /BLOAT/.test(L3.bar), `levels: each level's own guardian waits in the arena (${[L1, L2, L3].map(o => o.bar).join(', ')})`);
    check([L1, L2, L3].every(o => o.sealed && o.opened && / FALLS/.test(o.falls)), `levels: every new guardian seals the fog gate when it wakes, and its death opens it (and the portal)`);
    check(r.poolHurt > 0 && r.poolType === 'poison' && r.poolSrc === 'pool' && r.dry && r.poolResisted < r.poolHurt * .7, `pools: standing in a pool for 2 s hurts ${r.poolHurt} poison through a raised shield, ${r.poolResisted} with 50% poison resistance; out of it, nothing`);
    check(r.walkRound.inside === 0 && r.walkRound.reached && r.stepOut && r.stayIn, `pools: the autopilot's steering walks round a pool in its way (closest ${r.walkRound.minD} from the centre of a 2.2 pool), steps out of one when its target is outside, and fights in one when its target stands in it`);
    check(errors.length === 0, `levels: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- The new guardians (step 9 parts A and B): every threat telegraphed by how you answer it; each staggers and dies ----------
  {
    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, S = D.S, G = D.G, ctl = D.ctl, TELL = D.TELL, out = {};
      D.start(true); ctl.aim = null; ctl.mx = ctl.mz = 0; D.setAutoAtk(false);
      const hex = c => '#' + c.toString(16).padStart(6, '0');
      const reset = () => { G.eproj.forEach(p => D.scene.remove(p.g)); G.eproj = []; G.queue = []; Object.assign(P, { invuln: 0, life: S.maxLife, posture: 0, broken: 0, blocking: false, parryT: 0, parryCd: 0, riposteT: 0, rollT: 0, apPause: 0, lastThreat: null, lastHurt: null, x: G.start.x, z: G.start.z, face: 0 }); P.cd.evade.ch = 2; P.cd.evade.cd = 0; ctl.guard = false; ctl.tap = {}; };
      const want = A => A.kind === 'area' ? (A.tell === 'unblockable' ? 'unblockable' : 'heavy') : A.kind === 'volley' ? 'hit' : 'unblockable'; // the kind of hit each ability is
      const tellOf = A => A.kind === 'area' ? A.tell : A.kind === 'volley' ? 'parry' : 'unblockable'; // its telegraph colour ('!' over the hero)
      for (const gid of ['knight', 'captain', 'plague', 'lich', 'lieutenant']) {
        D.newMap(1); G.packs = []; G.enemies.forEach(e => { e.deathT = 1; e.gone = true; }); G.bossSpec = null; reset();
        const gd = D.GUARDIANS[gid], o = out[gid] = { kinds: {}, tells: {}, answered: {} };
        const spawn = () => { G.enemies.forEach(e => { if (!e.deathT) { e.deathT = 1; e.gone = true; } }); const b = D.spawnEnemy('boss', P.x, P.z + 2.4, null, 0, { guard: gid }); b.awake = true; b.rise = 0; b.abilT = 99; b.atkT = 99; b.spd = 0; P.face = 0; D.sim(1); b.atkT = 99; return b; };
        let b = spawn(); o.gid = b.gid; o.stagBar = b.stagMax === 1;
        // Every ability and channel effect: what kind of hit it is, the colour of its '!', and that its answer works.
        const abil = { ...gd.abil, ...Object.fromEntries(gd.channel.effects.filter(k => k !== 'mend').map(k => [k, gd.channel[k]])) };
        for (const [key, A] of Object.entries(abil)) {
          if (A.kind === 'summon' || A.kind === 'combo' || A.kind === 'revive') continue;
          // Unanswered: the hit lands, of the right kind.
          reset(); b = spawn(); G.floats = []; D.bossDo(b, key); const f = G.floats.filter(x => x.txt === '!').pop(); o.tells[key] = f && f.col === hex(TELL[tellOf(A)]);
          for (let k = 0; k < 150 && !P.lastThreat; k++) D.sim(1); o.kinds[key] = P.lastThreat && P.lastThreat.kind === want(A) ? 'ok' : (P.lastThreat ? P.lastThreat.kind : 'none');
          // Answered: heavies and volleys blocked (held shield), unblockables rolled (none of it lands).
          reset(); b = spawn(); const ans = want(A) === 'unblockable' ? 'roll' : 'block'; if (ans === 'block') { ctl.guard = true; D.sim(12); }
          const l0 = P.life; D.bossDo(b, key); const raw = b.dmg * A.dmg;
          for (let k = 0; k < 150; k++) { if (ans === 'roll' && b.cast && b.cast.t <= .15 && !(P.rollT > 0)) ctl.tap.evade = true; D.sim(1); if (!b.cast && !b.charging && !G.eproj.length && !G.queue.length && k > 5) break; }
          const took = l0 - P.life; ctl.guard = false;
          o.answered[key] = ans === 'roll' ? took === 0 : (P.lastHurt && P.lastHurt.result === 'block' && took < raw * (A.kind === 'volley' ? A.n * .5 : .7));
        }
        // Summons: its kind of monster appears, awake.
        reset(); b = spawn(); const sk = Object.keys(gd.abil).find(k => gd.abil[k].kind === 'summon'), n0 = G.enemies.filter(e => !e.deathT && e.type === gd.abil[sk].type).length; D.bossDo(b, sk); D.sim(30);
        o.summon = G.enemies.filter(e => !e.deathT && e.awake && e.type === gd.abil[sk].type).length - n0;
        // Its swings (the knight's combo too) are parryable (yellow), and parries fill its stagger bar; two break it, the first hit is a finisher.
        reset(); b = spawn(); if (gd.abil.combo) { D.bossDo(b, 'combo'); b.atkT = .1; } else b.atkT = .1;
        let parries = 0; G.floats = []; o.swingTell = false;
        for (let k = 0; k < 300 && !(b.stun > 0); k++) { if (b.windup > 0 && b.windup <= .15 && P.parryCd <= 0) ctl.tap.guard = true; const seq = P.castSeq; D.sim(1); if (P.castSeq !== seq && P.lastCast === 'parry') parries++; if (G.floats.some(x => x.txt === '!' && x.col === hex(TELL.parry))) o.swingTell = true; }
        o.parries = parries; o.staggered = b.stun > 0 && b.finisher;
        ctl.tap = {}; D.sim(15); /* let the parry window close (a raised shield doesn't swing) */ const h0 = b.hp; for (let i = 0; i < 3 && b.finisher; i++) { P.aimAt = [b.x, b.z]; D.strike('sword'); P.aimAt = null; D.sim(10); } o.finisher = !b.finisher && b.hp < h0; if (!o.finisher) o.finDbg = [h0, b.hp, b.finisher, b.stun, Math.hypot(b.x - P.x, b.z - P.z), P.dead, P.broken, P.castT, G.enemies.filter(e => !e.deathT).length].join(',');
        // The combo: its swings in order, each the kind its seq says (all parryable 'hit's unless it's mixed), with the matching '!'.
        const combo = ph2 => { reset(); b = spawn(); b.phase2 = ph2; D.bossDo(b, 'combo'); b.atkT = .05; const kinds = [], tells = []; G.floats = []; for (let k = 0; k < 300 && (b.combo > 0 || b.inCombo || b.windup > 0); k++) { D.sim(1); const f = G.floats.find(x => x.txt === '!'); if (f) { tells.push(Object.keys(TELL).find(t => hex(TELL[t]) === f.col)); G.floats = []; } if (P.lastThreat) { kinds.push(P.lastThreat.kind); P.lastThreat = null; P.life = S.maxLife; P.posture = 0; P.broken = 0; } } return { kinds: kinds.join(), tells: tells.join() }; };
        if (gd.abil.combo) { const A = gd.abil.combo; o.combo = combo(false); o.comboWant = (A.seq || Array(A.n).fill('hit')).join(); if (A.seq2) { o.combo2 = combo(true); o.combo2Want = A.seq2.join(); } }
        // Phase 2: below half life it enrages, opens with a channel (blue) and breaks like the Warden's; the plague bloat bursts into bloaters.
        reset(); b = spawn(); const nb = G.enemies.filter(e => !e.deathT && e.type === 'bloater').length; b.hp = b.maxHp * .45; b.abilT = 0; G.floats = []; D.sim(2);
        o.phase2 = b.phase2 && !!b.channel; o.chanTell = G.floats.some(x => x.txt === '!' && x.col === hex(TELL.channel));
        o.burst = G.enemies.filter(e => !e.deathT && e.type === 'bloater').length - nb;
        // It dies: its banner, its gem and items.
        const items0 = G.ground.length; D.kill(b); D.sim(60); o.died = b.deathT > 0 && / FALLS/.test(document.getElementById('bT').textContent) && G.ground.length > items0;
      }
      return out;
    });
    console.log('  guardians:', JSON.stringify(r));
    for (const [gid, o] of Object.entries(r)) {
      const bad = k => Object.entries(o[k]).filter(([, v]) => v !== true && v !== 'ok').map(([a, v]) => `${a}: ${v}`).join(', ');
      check(o.gid === gid && Object.keys(o.kinds).length >= 3 && !bad('kinds') && !bad('tells'), `guardian ${gid}: every threat is the right kind of hit with the matching telegraph colour (${Object.keys(o.kinds).join(', ')})${bad('kinds') || bad('tells') ? ' · wrong: ' + bad('kinds') + ' ' + bad('tells') : ''}`);
      check(!bad('answered'), `guardian ${gid}: each threat is answered as designed: heavies and volleys blocked by the shield, unblockables rolled${bad('answered') ? ' · failed: ' + bad('answered') : ''}`);
      check(o.swingTell && o.parries >= 2 && o.staggered && o.finisher, `guardian ${gid}: its swings are parryable (yellow); ${o.parries} parries break its stagger bar, and the first hit is a finisher`);
      check(o.summon >= 1 && o.phase2 && o.chanTell && (gid !== 'plague' || o.burst >= 2) && o.died, `guardian ${gid}: summons (${o.summon}), enrages below half life with a channel (blue)${gid === 'plague' ? `, bursts into ${o.burst} bloaters` : ''}, and dies with its banner and loot`);
      const tw = k => k.split(',').map(x => x === 'hit' ? 'parry' : x).join();
      if (o.combo) check(o.combo.kinds === o.comboWant && o.combo.tells === tw(o.comboWant), `guardian ${gid}: its combo is ${o.comboWant.split(',').length} quick swings of the kinds ${o.comboWant} with matching '!' colours (${o.combo.kinds} · ${o.combo.tells})`);
      if (o.combo2) check(o.combo2.kinds === o.combo2Want && o.combo2.tells === tw(o.combo2Want), `guardian ${gid}: in phase 2 its combo turns ${o.combo2Want} (${o.combo2.kinds} · ${o.combo2.tells})`);
    }
    check(errors.length === 0, `guardians: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- Crypt levels 4–5 (step 9 part B): Bone Gardens' necromancers, Throne Approach's bone knights, the high necromancer's
  // mass revive, the Pale Warden as a rare stand-in ----------
  {
    const types = m => MIX[m].packs.flatMap(p => p.map(([t]) => t)), has = (m, t) => MIX[m].packs.filter(p => p.some(([x]) => x === t)).length;
    check(LEVELS[3].guardian === 'lich' && LEVELS[4].guardian === 'lieutenant' && LEVELS[3].mix === 'gardens' && LEVELS[4].mix === 'throne' && LEVELS[3].alt.guardian === 'warden' && LEVELS[4].alt.guardian === 'warden',
      `levels 4–5: Bone Gardens (the high necromancer) and Throne Approach (the King's lieutenant); the Pale Warden is a rare stand-in on both (${LEVELS[3].alt.chance}, ${LEVELS[4].alt.chance})`);
    check(has('gardens', 'necro') >= 4 && !types('gardens').includes('bknight') && has('throne', 'bknight') >= 5 && MIX.throne.rareChance > PACK.rareChance && MIX.throne.eliteTypes.includes('bknight'),
      `levels 4–5: necromancers in ${has('gardens', 'necro')} of Bone Gardens' packs, bone knights in ${has('throne', 'bknight')} of Throne Approach's, which has more rares (${MIX.throne.rareChance} vs ${PACK.rareChance}) and bone knight elites`);
    let s3 = SEED + 9; const rng3 = () => { s3 = (s3 + 0x6D2B79F5) >>> 0; let t = s3; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const lay = {};
    for (const k of [3, 4]) { const L0 = LEVELS[k], q = lay[k + 1] = { doors: { doors: 0, offGap: 0, unrecorded: 0, wrongTo: 0, unpaired: 0 }, unreach: 0 };
      for (let n = 0; n < 100; n++) { const L = generateLevel({ ...L0.gen, pools: !!L0.pools }, rng3), f = walkField(L, cellOf(L, L.start.x), cellOf(L, L.start.z)); doorCheck(L, q.doors); for (let i = 0; i < L.n * L.n; i++) if (L.grid[i] && f[i] < 0) q.unreach++; } }
    check(Object.values(lay).every(q => q.doors.offGap + q.doors.unrecorded + q.doors.wrongTo + q.doors.unpaired === 0 && q.unreach === 0), `levels 4–5: their layouts (100 each) are sound with their own tuning`);

    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, S = D.S, G = D.G, ctl = D.ctl, TELL = D.TELL, out = { lv: {} }, hex = c => '#' + c.toString(16).padStart(6, '0');
      D.start(true); D.setAutoAtk(false);
      // In play: names, packs from the mix, the guardian (now and then the Pale Warden instead).
      for (const t of [4, 5]) {
        const o = out.lv[t] = { ids: {} }; D.newMap(t); o.banner = document.getElementById('bT').textContent === D.LEVELS[t - 1].name.toUpperCase();
        o.types = [...new Set(G.packs.flatMap(p => p.mem))].sort().join(); o.rares = G.packs.filter(p => p.rare && !p.elite).length / G.packs.filter(p => !p.elite).length;
        for (let n = 0; n < 40; n++) { D.newMap(t); o.ids[G.bossSpec.id] = (o.ids[G.bossSpec.id] || 0) + 1; }
      }
      const clear = () => { G.enemies.forEach(e => { e.deathT = 1; e.gone = true; D.scene.remove(e.model.g); }); D.sim(1); G.eproj.forEach(p => D.scene.remove(p.g)); G.eproj = []; G.queue = []; G.corpses.forEach(c => D.scene.remove(c.g)); G.corpses = []; Object.assign(P, { invuln: 0, life: 1e6, posture: 0, broken: 0, blocking: false, parryT: 0, parryCd: 0, riposteT: 0, rollT: 0, x: G.start.x, z: G.start.z, face: 0, raised: 0 }); ctl.guard = false; ctl.tap = {}; };
      D.newMap(4); G.packs = []; G.bossSpec = null;
      // The necromancer: zombies fall and leave corpses; it channels (green rings, a green '!' and its sound), and they get up.
      const scene = () => { clear(); const n = D.spawnEnemy('necro', P.x + 6, P.z, null, 0); n.awake = true; n.raiseT = 1; n.spd = 0; n.shootT = 99; const zs = [0, 1, 2].map(i => { const z = D.spawnEnemy('zombie', P.x + 2.5, P.z + i - 1, null, 0); z.awake = true; return z; }); D.sim(2); zs.forEach(z => D.kill(z)); D.sim(1); return n; };
      let n = scene(); out.corpses = G.corpses.length; G.floats = [];
      for (let k = 0; k < 100 && !n.raising; k++) { P.life = 1e6; D.sim(1); }
      out.raising = !!n.raising; out.raiseTell = G.floats.some(f => f.txt === '!' && f.col === hex(TELL.raise)); out.raiseT = n.raising && n.raising.t;
      for (let k = 0; k < 100 && n.raising; k++) { P.life = 1e6; D.sim(1); }
      const up = G.enemies.filter(e => !e.deathT && e.raised);
      out.raised = up.length; out.raisedHp = up.every(e => Math.abs(e.hp - e.maxHp * D.RAISE.hp) < 1 && e.xp === 0 && e.type === 'zombie' && e.awake); out.corpsesLeft = G.corpses.length;
      up.forEach(e => D.kill(e)); D.sim(2); out.raisedNoCorpse = G.corpses.length === 0;
      // Killing it first: it dies mid-raise and nobody gets up.
      n = scene(); for (let k = 0; k < 100 && !n.raising; k++) { P.life = 1e6; D.sim(1); } out.killMid = !!n.raising; D.kill(n); D.sim(120);
      out.killedNone = G.enemies.filter(e => !e.deathT && e.raised).length === 0 && G.corpses.length === 3;
      // A hit interrupts the raise.
      n = scene(); for (let k = 0; k < 100 && !n.raising; k++) { P.life = 1e6; D.sim(1); } n.hp = n.maxHp * 10; D.hit(n, .2, 'phys', { gem: 'sword' }); out.interrupted = !n.raising;
      D.sim(40); out.interruptedNone = G.enemies.filter(e => !e.deathT && e.raised).length === 0;
      // The bone knight: its shield blocks a plain hit from in front (BKNIGHT.taken), not from behind; a parry, a heavy hit or
      // enough blocked hits open its guard (full damage). Its swings flash yellow. (Crits and the hit spread pinned.)
      const crit = S.crit, rnd = Math.random; S.crit = 0; Math.random = () => .5;
      const kn = () => { clear(); const k = D.spawnEnemy('bknight', P.x, P.z + 1.6, null, 0); k.awake = true; k.atkT = 99; k.spd = 0; k.hp = k.maxHp = 1e6; D.sim(2); k.atkT = 99; k.face = Math.PI; return k; };
      let k = kn(); const front = D.hit(k, 1, 'phys', { gem: 'sword' }); k.face = 0; k.guardHits = 0; const back = D.hit(k, 1, 'phys', { gem: 'sword' }); out.shield = +(front / back).toFixed(2); out.blockTxt = G.floats.some(f => f.txt === 'BLOCKED');
      k.face = Math.PI; k.guardHits = 0; const hv = D.hit(k, 1, 'phys', { gem: 'sword', heavy: true }); out.heavyOpens = k.open > 0 && Math.abs(hv / back - 1) < .01;
      k = kn(); for (let i = 0; i < D.BKNIGHT.hits; i++) D.hit(k, 1, 'phys', { gem: 'sword' }); out.hitsOpen = k.open > 0 && Math.abs(D.hit(k, 1, 'phys', { gem: 'sword' }) / back - 1) < .01;
      k = kn(); D.hit(k, 1, 'fire', { gem: 'sword', dot: 1 }); out.dotThrough = !k.guardHits;
      Math.random = rnd; S.crit = crit;
      k = kn(); k.atkT = .05; G.floats = []; let par = 0, tell = false;
      for (let i = 0; i < 120 && !(k.open > 0); i++) { if (k.windup > 0 && k.windup <= .15 && P.parryCd <= 0) ctl.tap.guard = true; const s = P.castSeq; D.sim(1); if (P.castSeq !== s && P.lastCast === 'parry') par++; if (G.floats.some(f => f.txt === '!' && f.col === hex(TELL.parry))) tell = true; }
      out.parryOpens = par >= 1 && k.open > 0; out.swingTell = tell;
      // The high necromancer's channel raises the dead round it; breaking it with stagger keeps them down.
      const lich = () => { clear(); const b = D.spawnEnemy('boss', P.x, P.z + 2.4, null, 0, { guard: 'lich' }); b.awake = true; b.rise = 0; b.abilT = 99; b.atkT = 99; b.spd = 0; D.sim(1); b.atkT = 99; b.abilT = 99;
        for (let i = 0; i < 4; i++) { const z = D.spawnEnemy('zombie', b.x + Math.cos(i * 1.6) * 3, b.z + Math.sin(i * 1.6) * 3, null, 0); D.kill(z); } D.sim(1);
        b.phase2 = true; b.hp = b.maxHp * .4; b.rot = 0; b.chanN = 0; b.abilT = 0; D.sim(1); b.atkT = 99; return b; };
      let b = lich(); out.lichChan = !!b.channel && b.channel.fx === 'revive'; const c0 = G.corpses.length;
      for (let i = 0; i < 200 && b.channel; i++) { P.life = 1e6; b.atkT = 99; D.sim(1); }
      out.revived = G.enemies.filter(e => !e.deathT && e.raised && e.summoner === b).length; out.revivedFrom = c0;
      b = lich(); D.stagger(b, 1); out.lichBroken = !b.channel && b.stun > 0; D.sim(120); out.brokenNone = G.enemies.filter(e => !e.deathT && e.raised).length === 0;
      return out;
    });
    console.log('  levels 4–5:', JSON.stringify(r));
    const L4 = r.lv[4], L5 = r.lv[5];
    check(L4.banner && L5.banner && L4.types.includes('necro') && L5.types.includes('bknight') && L5.rares > L4.rares * .9, `levels 4–5: Bone Gardens and Throne Approach show their names; their packs bring necromancers (${L4.types}) and bone knights (${L5.types}); rares ${Math.round(L4.rares * 100)}%, ${Math.round(L5.rares * 100)}% of packs`);
    check(L4.ids.lich > 25 && L4.ids.warden >= 1 && L5.ids.lieutenant > 25 && L5.ids.warden >= 1, `levels 4–5: the level's own guardian waits in most arenas, the Pale Warden in a few (${JSON.stringify(L4.ids)}, ${JSON.stringify(L5.ids)} over 40 maps each)`);
    check(r.corpses === 3 && r.raising && r.raiseTell && r.raised === 3 && r.raisedHp && r.corpsesLeft === 0 && r.raisedNoCorpse, `necromancer: fallen zombies leave ${r.corpses} corpses; it raises them after a green-cued channel (${r.raiseT} s): ${r.raised} get up at half life and no XP, and leave no corpse the second time`);
    check(r.killMid && r.killedNone && r.interrupted && r.interruptedNone, `necromancer: killing it mid-raise keeps the dead down, and a hit interrupts the raise (kill order)`);
    check(r.shield > .1 && r.shield < .2 && r.blockTxt && r.heavyOpens && r.hitsOpen && r.dotThrough, `bone knight: its shield blocks a plain hit from in front (${r.shield} of the damage it takes from behind, "BLOCKED"); a heavy hit or ${'5'} blocked hits open it for full damage; burns go round it`);
    check(r.parryOpens && r.swingTell, `bone knight: its swings flash yellow and parrying one opens its guard`);
    check(r.lichChan && r.revived >= 3 && r.lichBroken && r.brokenNone, `high necromancer: its phase 2 channel raises the corpses round it (${r.revived} from ${r.revivedFrom}); breaking it with stagger keeps them down`);
    if (process.env.SCREENSHOT) { // each new enemy and guardian at work (SCREENSHOT-necro, -bknight, -lich, -lieutenant), then the primitive models (-prim)
      const shot = n => process.env.SCREENSHOT.replace(/\.png$/, `-${n}.png`);
      const stage = async (name, code) => { await page.evaluate('{' + code + '}'); await page.evaluate(() => { document.getElementById('banner').style.opacity = 0; }); await new Promise(r => setTimeout(r, 300)); await page.screenshot({ path: shot(name) }); };
      const setup = `const D = window.__dbg, P = D.P, G = D.G, ctl = D.ctl; G.enemies.forEach(e => { e.deathT = 1; e.gone = true; D.scene.remove(e.model.g); }); D.sim(1); G.corpses.forEach(c => D.scene.remove(c.g)); G.corpses = []; G.eproj = []; G.queue = []; P.life = 1e6; P.invuln = 0;
        const L = G.layout, R = L.rooms[0]; P.x = R.x; P.z = R.z + 2.5; P.face = Math.PI; document.getElementById('banner').style.opacity = 0; G.bannerT = .01;
        const sp = (t, dx, dz, o) => { const e = D.spawnEnemy(t, P.x + dx, P.z - dz, null, 0, o); /* +dz: up the screen, away from the camera */ e.awake = true; e.rise = 0; return e; };`;
      await page.evaluate(() => { const D = window.__dbg; D.G.enemies.forEach(e => D.scene.remove(e.model.g)); D.G.enemies = []; D.start(true); D.setAutoAtk(false); D.newMap(4); D.G.packs = []; D.G.bossSpec = null; });
      await stage('necro', setup + `const n = sp('necro', 0, 5.5); n.spd = 0; n.shootT = 99; for (let i = 0; i < 3; i++) D.kill(sp('zombie', -1.6 + i * 1.6, 3)); sp('zombie', 1.2, 1.4).atkT = 99; D.sim(8); n.raiseT = 0; D.sim(18); D.snapCam();`);
      await page.evaluate(() => { const D = window.__dbg; D.newMap(5); D.G.packs = []; D.G.bossSpec = null; });
      await stage('bknight', setup + `const a = sp('bknight', -.8, 1.7), b = sp('bknight', 1.4, 2.4); a.spd = b.spd = 0; a.atkT = 99; b.atkT = .2; D.sim(3); for (let i = 0; i < 2; i++) D.hit(a, 1, 'phys', { gem: 'sword' }); P.aimAt = [a.x, a.z]; D.strike('sword'); P.aimAt = null; D.sim(5); D.snapCam();`);
      await page.evaluate(() => { const D = window.__dbg; D.newMap(4); D.G.packs = []; D.G.bossSpec = null; });
      await stage('lich', setup + `const b = sp('boss', 0, 3.8, { guard: 'lich' }); b.spd = 0; b.atkT = 99; b.abilT = 99; D.sim(2); for (let i = 0; i < 4; i++) D.kill(sp('zombie', Math.cos(i * 1.5) * 3, 3.8 + Math.sin(i * 1.5) * 2.2)); sp('zombie', 1.5, 1.5).atkT = 99; D.sim(2); b.phase2 = true; b.hp = b.maxHp * .4; b.rot = 0; b.chanN = 0; b.abilT = 0; D.sim(20); b.atkT = 99; D.snapCam();`);
      await page.evaluate(() => { const D = window.__dbg; D.newMap(5); D.G.packs = []; D.G.bossSpec = null; });
      await stage('lieutenant', setup + `const b = sp('boss', 0, 3.2, { guard: 'lieutenant' }); b.spd = 0; b.atkT = 99; b.abilT = 99; sp('bknight', -2.4, 2.6).atkT = 99; D.sim(2); D.bossDo(b, 'combo'); b.atkT = .05; for (let k = 0; k < 120 && !b.heavy; k++) { P.life = 1e6; D.sim(1); } D.sim(8); D.snapCam();`);
      await page.evaluate(() => { const D = window.__dbg; D.newMap(5); D.G.packs = []; D.G.bossSpec = null; });
      await stage('prim', setup + `D.chars.ready = false; sp('necro', -4.5, 1).spd = 0; const k = sp('bknight', -1.2, 1.8); k.spd = 0; k.atkT = 99; const b = sp('boss', 2.8, 3, { guard: 'lich' }); b.spd = 0; b.atkT = b.abilT = 99; const l = sp('boss', -2.6, 4.4, { guard: 'lieutenant' }); l.spd = 0; l.atkT = l.abilT = 99; D.chars.ready = true; D.sim(4); D.snapCam();`);
      console.log('  screenshots: ' + ['necro', 'bknight', 'lich', 'lieutenant', 'prim'].map(shot).join(', '));
    }
    check(errors.length === 0, `levels 4–5: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- Room roles in play (game/rooms.js, game/gate.js, game/route.js): rest, treasure, elite, signs ----------
  {
    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, G = D.G, S = D.S, out = {};
      D.start(true);
      const inRoom = (L, rm, x, z) => { const i = Math.floor((x + L.half) / L.cell), j = Math.floor((z + L.half) / L.cell); return i >= rm.i0 && i < rm.i0 + rm.w && j >= rm.j0 && j < rm.j0 + rm.h; };
      const alive = p => !p.spawned || p.list.some(e => !e.deathT);
      // Rest: no monsters in the room (none placed, none spawned there after waking everything near), and it heals you once.
      for (let n = 0; n < 20 && !G.rest; n++) D.newMap(1);
      let L = G.layout; const RR = G.rest && L.rooms[G.rest.room];
      out.rest = !!RR && RR.role === 'rest';
      if (RR) {
        out.restPacks = G.packs.filter(p => inRoom(L, RR, p.x, p.z)).length;
        P.x = RR.x; P.z = RR.z; P.life = 1e6; D.sim(2); // spawn whatever is near
        out.restMonsters = G.enemies.filter(e => !e.deathT && inRoom(L, RR, e.x, e.z)).length;
        G.enemies.forEach(e => { e.deathT = 1; e.gone = true; }); D.recalc();
        P.life = S.maxLife * .5; D.sim(3); // half life: it rests now
        out.restHealed = G.rest.used && P.life >= S.maxLife - .5;
        P.life = S.maxLife * .3; P.flask = 0; P.posture = .6; G.rest.used = false; D.sim(2);
        out.restRefill = G.rest.used && P.life >= S.maxLife - .5 && P.flask >= D.SK.flask.max && P.posture === 0;
        P.life = S.maxLife * .3; D.sim(5); out.restOnce = P.life < S.maxLife * .5; // it burns once per map
        // At full life it waits (stays unused) for when you need it.
        G.rest.used = false; P.life = S.maxLife; P.flask = D.SK.flask.max; P.posture = 0; D.sim(5); out.restWaits = !G.rest.used;
      }
      // Treasure: walking up to the chest (its guards dead) opens it and drops items, and no gem.
      D.start(true); for (let n = 0; n < 20 && !G.chests.length; n++) D.newMap(1);
      const c = G.chests[0]; out.chest = !!c;
      if (c) {
        out.chestGuardOk = !c.guarded || !!c.guard;
        P.x = c.x + 6; P.z = c.z; P.life = 1e6; D.sim(2);
        if (c.guard) { P.x = c.x; P.z = c.z + 1.6; D.sim(2); out.guardHolds = !c.open; c.guard.list.forEach(e => D.kill(e)); c.guard.spawned = true; }
        else out.guardHolds = true;
        const before = G.ground.length, gems = G.ground.filter(d => d.gem).length; P.x = c.x; P.z = c.z + 1.6; D.sim(30);
        out.chestOpen = c.open; out.chestDrops = G.ground.length - before; out.chestGems = G.ground.filter(d => d.gem).length - gems;
      }
      // Elite: a named elite with minions; its fog gate seals you in until it dies (or you do), and it drops items but no gem.
      D.start(true);
      const eg = () => G.gates.find(g => g.kind === 'elite');
      for (let n = 0; n < 20 && !eg(); n++) D.newMap(1);
      L = G.layout; const g = eg(), ER = g && L.rooms[g.room], ep = g && G.packs.find(p => p.elite);
      out.eliteGate = !!g && ER.role === 'elite' && g.parts.length === ER.doors.length && !!ep && ep.room === ER.id && ep.mem.length >= 3;
      if (g) {
        G.packs = G.packs.filter(p => p === ep); G.enemies.forEach(e => { e.deathT = 1; e.gone = true; }); G.chests = [];
        const d = g.door, n = g.n; P.x = d.x - n[0] * 2.5; P.z = d.z - n[1] * 2.5; P.life = 1e6; D.sim(2);
        const foe = D.gateFoe(g); out.eliteNamed = !!foe && foe.elite && foe.rar === 2 && /, /.test(foe.name) && ep.list.length >= 4;
        // walk in toward it until the gate seals
        for (let k = 0; k < 200 && !g.shut; k++) { P.life = 1e6; const dx = foe.x - P.x, dz = foe.z - P.z, l = Math.hypot(dx, dz) || 1; D.ctl.mx = l > 2 ? dx / l : 0; D.ctl.mz = l > 2 ? dz / l : 0; D.sim(1); }
        D.ctl.mx = D.ctl.mz = 0;
        const cellsSolid = () => g.cells.every(([i, j]) => !L.grid[j * L.n + i]);
        out.eliteSealed = g.shut && foe.awake && cellsSolid();
        // walk at the first doorway for 5 s: still inside
        let left = false;
        for (let k = 0; k < 150; k++) { P.life = 1e6; const dx = d.x + n[0] * 6 - P.x, dz = d.z + n[1] * 6 - P.z, l = Math.hypot(dx, dz) || 1; D.ctl.mx = dx / l; D.ctl.mz = dz / l; D.sim(1); if (!inRoom(L, ER, P.x, P.z)) left = true; }
        D.ctl.mx = D.ctl.mz = 0; out.eliteHeld = !left && g.shut;
        // the autopilot stays committed too
        D.setRide(true); D.ride.pw = 250; D.ctl.auto = true; let apLeft = false;
        for (let k = 0; k < 90; k++) { P.life = 1e6; D.sim(1); if (!inRoom(L, ER, P.x, P.z)) apLeft = true; }
        D.ctl.auto = false; D.setRide(false); out.eliteApHeld = !apLeft && g.shut;
        // you die: it opens, and the elite is back at its spot, healed
        foe.hp = foe.maxHp * .5; P.invuln = 0; P.blocking = false; P.shield = 0; P.life = 1; D.hurtP(1e9, 'test', { kind: 'unblockable' }); D.sim(1);
        out.eliteDeathOpens = P.dead > 0 && !g.shut && !cellsSolid();
        D.sim(100); out.eliteReset = foe.hp === foe.maxHp && !foe.awake && P.dead <= 0;
        // back in, sealed again, then it dies: open for good, items drop, no gem
        P.x = d.x - n[0] * 2.5; P.z = d.z - n[1] * 2.5;
        for (let k = 0; k < 200 && !g.shut; k++) { P.life = 1e6; const dx = foe.x - P.x, dz = foe.z - P.z, l = Math.hypot(dx, dz) || 1; D.ctl.mx = l > 2 ? dx / l : 0; D.ctl.mz = l > 2 ? dz / l : 0; D.sim(1); }
        D.ctl.mx = D.ctl.mz = 0; out.eliteSealed2 = g.shut;
        const before = G.ground.length, gems = G.ground.filter(x => x.gem).length; P.life = 1e6; D.kill(foe); D.sim(20);
        out.eliteOpened = !g.shut && g.done && !cellsSolid(); out.eliteDrops = G.ground.length - before; out.eliteGems = G.ground.filter(x => x.gem).length - gems;
      }
      // Signs: each way names the role of the room behind it; a cleared way is greyed with a ✓ and never the default; Back says what's left.
      D.start(true);
      const find = L => L.route.findIndex((id, i) => i > 0 && i < L.route.length - 1 && L.edges.some(e => (e.a === id || e.b === id) && L.rooms[e.a === id ? e.b : e.a].kind === 'side'));
      for (let n = 0; n < 20 && find(G.layout) < 0; n++) D.newMap(1);
      L = G.layout; const k = find(L), C = L.rooms[L.route[k]], next = L.rooms[L.route[k + 1]];
      const side = L.rooms[L.edges.map(e => e.a === C.id ? e.b : e.b === C.id ? e.a : -1).find(id => id >= 0 && L.rooms[id].kind === 'side')];
      const ROLES = { combat: '⚔', elite: '☠', treasure: '✦', rest: '☗', guardian: '♛' };
      G.enemies.forEach(e => { e.deathT = 1; e.gone = true; }); G.chests = [];
      const pk = room => ({ x: room.x, z: room.z, mem: [], spawned: false, awake: false, list: [], rank: room.rank, room: room.id });
      const sp = pk(side), np = pk(next); G.packs = [sp, np];
      let opts = D.routeOptions(L, C), so = opts.find(o => o.to === side.id), on = opts.find(o => o.kind === 'onward');
      out.signSide = so.label; out.signOn = on.label;
      out.signRoles = so.label.includes(ROLES[side.role]) && on.label.includes(L.rooms[next.id].kind === 'boss' ? '♛' : ROLES[next.role]) && !so.done;
      // clear the side room: its sign greys with a ✓ and the default moves on
      sp.spawned = true; sp.list = [{ deathT: 1 }];
      opts = D.routeOptions(L, C); so = opts.find(o => o.to === side.id);
      out.signDone = so.done && so.label.startsWith('✓');
      // standing in the next room, Back tells you what's waiting behind you (an unopened chest in the side room)
      sp.spawned = false; sp.list = []; side.role = 'treasure'; G.chests = [{ room: side.id, x: side.x, z: side.z, open: false }];
      sp.spawned = true; sp.list = [{ deathT: 1 }];
      const back = D.routeOptions(L, next).find(o => o.kind === 'back'); out.signBack = back && back.label;
      out.backLeft = !!back && back.label.startsWith('Back') && back.label.includes('✦') && !back.done;
      // at the junction itself, the cleared way shows but isn't the default
      G.chests = []; G.packs = [sp, np, pk(L.rooms[L.route[k - 1]])]; D.resetRoute(); P.x = C.x; P.z = C.z; D.routeTarget(.1);
      out.junctionDone = !!G.jn && G.jn.opts.some(o => o.done && o.label.startsWith('✓')) && !G.jn.opts[G.jn.sel].done;
      out.jnLabels = G.jn && G.jn.opts.map(o => o.label);
      return out;
    });
    if (process.env.SCREENSHOT) { // a junction's role signs (left up by the last check), then a rest room and a treasure chest
      const shot = n => process.env.SCREENSHOT.replace(/\.png$/, `-${n}.png`);
      await page.evaluate(() => { const D = window.__dbg; D.G.bannerT = .01; D.sim(2); D.snapCam(); document.getElementById('banner').style.opacity = 0; }); await new Promise(r => setTimeout(r, 300)); await page.screenshot({ path: shot('sign') });
      await page.evaluate(() => { const D = window.__dbg, G = D.G, P = D.P; G.jn = null; for (let n = 0; n < 30 && !(G.rest && G.chests.length); n++) D.newMap(1); const R = G.rest; if (R) { P.x = R.x + 3; P.z = R.z + 3.5; P.life = D.S.maxLife * .4; } G.bannerT = .01; D.sim(12); D.snapCam(); document.getElementById('banner').style.opacity = 0; });
      await new Promise(r => setTimeout(r, 300)); await page.screenshot({ path: shot('rest') });
      await page.evaluate(() => { const D = window.__dbg, G = D.G, P = D.P, c = G.chests[0]; if (c) { G.packs = G.packs.filter(p => p !== c.guard); let best = null; for (let a = 0; a < 16; a++) { const x = c.x + Math.cos(a * .4) * 4.5, z = c.z + Math.sin(a * .4) * 4.5; if (!D.blocked(x, z, .6) && (!best || z > best[1])) best = [x, z]; } if (best) { P.x = best[0]; P.z = best[1]; } } G.bannerT = .01; D.sim(8); D.snapCam(); document.getElementById('banner').style.opacity = 0; });
      await new Promise(r => setTimeout(r, 300)); await page.screenshot({ path: shot('treasure') });
    }
    console.log('  roles:', JSON.stringify(r));
    check(r.rest && r.restPacks === 0 && r.restMonsters === 0, `rest: a rest room has no monsters (${r.restPacks} packs placed, ${r.restMonsters} spawned in it)`);
    check(r.restHealed && r.restRefill && r.restOnce && r.restWaits, 'rest: stepping into it heals you to full, refills flasks and clears posture, once per map (it waits while you need nothing)');
    check(r.chest && r.chestGuardOk && r.guardHolds && r.chestOpen && r.chestDrops >= 2 && r.chestGems === 0, `treasure: walking up to the chest (once its guards are dead) opens it and drops items (${r.chestDrops}), no gems`);
    check(r.eliteGate && r.eliteNamed, 'elite: an elite room has a named elite with minions and a fog gate on every doorway');
    check(r.eliteSealed && r.eliteHeld && r.eliteApHeld, 'elite: its fog gate seals once you\'re in with it awake, and holds you and the autopilot in');
    check(r.eliteDeathOpens && r.eliteReset, 'elite: dying opens the gate and the elite goes back to its spot, healed');
    check(r.eliteSealed2 && r.eliteOpened && r.eliteDrops >= 3 && r.eliteGems === 0, `elite: killing it opens the gate for good and drops items (${r.eliteDrops}), no gem`);
    check(r.signRoles && r.signDone && r.backLeft && r.junctionDone, `signs: each way shows its room's role (${r.signSide} | ${r.signOn}), a cleared way greys with ✓ and isn't the default, Back says what's left (${r.signBack})`);
    check(errors.length === 0, `roles: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- Map viewer (/maps/): layouts by seed ----------
  {
    const { page, errors } = await open('/maps/?seed=7');
    const r = await page.evaluate(() => {
      const M = window.__maps, out = {};
      const a = M.level(7), b = M.level(7), c = M.level(8);
      const gated = a.rooms.filter(r => r.kind === 'boss' || r.role === 'elite');
      out.doors = M.st.doors === a.rooms.reduce((n, r) => n + r.doors.length, 0) && M.st.gates === gated.reduce((n, r) => n + r.doors.length, 0) && gated.length >= 2 && document.getElementById('panel').textContent.includes('Fog gate');
      // Roles: the legend names every role, the panel counts them.
      const txt = document.getElementById('panel').textContent;
      out.roles = ['Combat', 'Elite', 'Treasure', 'Rest', 'Guardian'].every(n => txt.includes(n)) && txt.includes('Roles') && a.rooms.every(r => r.role);
      out.same = JSON.stringify(a.rooms) === JSON.stringify(b.rooms) && JSON.stringify(a.rooms) !== JSON.stringify(c.rooms);
      out.panel = document.getElementById('panel').textContent.includes('SEED 7') && !!document.querySelector('#panel a.play[href="../?seed=7"]');
      document.getElementById('next').click(); out.next = M.st.seed === 8;
      document.getElementById('mode').click(); out.grid = M.st.grid && M.st.cells.length >= 4;
      out.layout7 = { rooms: a.rooms.length, start: [Math.round(a.start.x), Math.round(a.start.z)] };
      return out;
    });
    console.log('  maps:', JSON.stringify(r));
    check(r.same && r.panel && r.next && r.grid, 'maps: the viewer draws the same layout for the same seed, pages through seeds, shows a grid and links to the game');
    check(r.doors, 'maps: the viewer draws every door and the fog gates (guardian arena and elite rooms)');
    check(r.roles, 'maps: the viewer colours rooms by role, with a legend and a count of each role');
    check(errors.length === 0, `maps: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
    // ?seed= in the game plays the viewer's layout.
    const g = await open('/?seed=7');
    const q = await g.page.evaluate(() => { const D = window.__dbg; D.start(true); const L = D.G.layout; return { seed: D.G.devSeed, rooms: L.rooms.length, start: [Math.round(L.start.x), Math.round(L.start.z)] }; });
    console.log('  seed:', JSON.stringify(q));
    check(q.seed === 7 && q.rooms === r.layout7.rooms && q.start.join() === r.layout7.start.join(), 'seed: ?seed=7 plays the same layout the map viewer shows for seed 7');
    check(g.errors.length === 0, `seed: no page errors${g.errors.length ? ': ' + g.errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- Next-phase prototype (/proto/, docs/next-phase.md): a run room by room, effort, Dodge and Ward ----------
  {
    const { page, errors } = await open('/proto/');
    const r = await page.evaluate(() => {
      const X = window.__proto, out = {};
      // Dodge and Ward each beat a floor slam; doing nothing takes the hit.
      X.start('short'); X.inp.power = 0; X.sim(5);
      let l0 = X.H.life; X.slamOnHero(.5); X.sim(20); out.miss = X.H.life < l0 - 30;
      X.H.life = X.H.max; l0 = X.H.life; X.slamOnHero(.5); X.inp.dash = true; X.sim(20); out.dodge = X.H.life >= l0 - 1;
      X.H.life = X.H.max; l0 = X.H.life; X.slamOnHero(.5); X.sim(3); X.inp.ward = true; X.sim(20); out.ward = X.H.life >= l0 - 1;
      // Effort: coasting stands still, riding hard is faster than riding easy.
      const walk = w => { X.start('short'); X.inp.power = w; const z0 = X.H.z; X.sim(15); return z0 - X.H.z; };
      out.coast = walk(0) < .05; out.faster = walk(300) > walk(150) * 1.2;
      // A whole short run at a steady 110% FTP, the hero invulnerable so it measures the flow, not the balance.
      X.start('short'); X.inp.power = 275; let rooms = 0, guard = 0;
      while (X.R.phase !== 'done' && guard++ < 400) { X.H.life = X.H.max; X.sim(30); rooms = Math.max(rooms, X.R.idx); }
      out.run = { phase: X.R.phase, rooms, kills: X.R.kills, secs: Math.round(X.R.t), loot: X.R.loot };
      out.done = X.R.phase === 'done' && document.getElementById('end').classList.contains('show');
      return out;
    });
    console.log('  proto:', JSON.stringify(r));
    check(r.miss && r.dodge && r.ward, 'proto: a floor slam hits unless the hero dashes out or wards');
    check(r.coast && r.faster, 'proto: coasting stands still and riding harder moves faster');
    check(r.done && r.run.rooms === 3 && r.run.kills > 20, 'proto: a short run plays through every room to the end screen');
    check(errors.length === 0, `proto: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
    if (process.env.SCREENSHOT) { // mid-fight in the prototype (SCREENSHOT-proto.png)
      await page.evaluate(() => { const X = window.__proto; X.start('short'); X.inp.power = 275; X.sim(140); X.H.life = X.H.max; X.slamOnHero(1.2); });
      await new Promise(res => setTimeout(res, 500)); await page.screenshot({ path: process.env.SCREENSHOT.replace(/\.png$/, '-proto.png') });
    }
  }

  // ---------- Balance pass 2 (step 7): power per system, builds, elites, effective life by type (pure maths; the arena sweeps are npm run arena) ----------
  {
    const P = [2, 3, 4, 5].map(t => powerSteps(t)), inR = (v, [lo, hi]) => v - 1 >= lo && v - 1 <= hi, pc = v => Math.round((v - 1) * 1000) / 10 + '%';
    check(P.every(x => inR(x.drop, TARGETS.power.drop) && inR(x.gemLevel, TARGETS.power.gemLevel) && inR(x.treePoint, TARGETS.power.treePoint)),
      `balance: each system matters at par on tiers 2–5 (a magic drop ${P.map(x => pc(x.drop)).join(', ')}; a gem level ${P.map(x => pc(x.gemLevel)).join(', ')}; a tree point ${P.map(x => pc(x.treePoint)).join(', ')})`);
    const g5 = power(parStats(5), 'sword', 5) / power(parStats(5, 'sword', { gem: 1 }), 'sword', 5);
    check(g5 > 1.4, `balance: gem levels own the base damage: the tier 5 par Sword's 10 levels are worth ×${g5.toFixed(2)} (more than ×1.4)`);
    // Every melee Main gem build, on paper, kills a guardian within ARENA_TARGETS.buildSpread of the Sword (the arena checks the real fight).
    const builds = Object.keys(GEMS).filter(id => GEMS[id].melee && GEMS[id].kind === 'attack' && id !== 'sword'), bossT = (t, id) => monsterStats('boss', t).hp / gemDps(parStats(t, id), id).dps;
    const spread = builds.flatMap(id => [2, 3, 4, 5].map(t => bossT(t, id) / bossT(t, 'sword') - 1));
    check(builds.length === 3 && spread.every(v => Math.abs(v) <= ARENA_TARGETS.buildSpread) && PAR_SUPPORT_FROM === 2,
      `balance: every Main gem build kills a guardian on paper within ${ARENA_TARGETS.buildSpread * 100}% of the Sword on tiers 2–5 (${Math.round(Math.min(...spread) * 100)}% to +${Math.round(Math.max(...spread) * 100)}%)`);
    // Elites (ELITE) are a bigger fight than a pack's rare: more life on the elite and minions round it.
    const el = [1, 3, 5].map(t => [eliteStats('zombie', t).hp / monsterStats('zombie', t, 2).hp, eliteRoomHp(t) / monsterStats('zombie', t).hp]);
    check(el.every(([a, b]) => a >= 1.5 && b >= 3), `balance: an elite has ${el[0][0].toFixed(1)}× a rare's life and ${el[0][1].toFixed(1)}+ zombies' worth of minions`);
    // Effective life by damage type: the wrong kit (fire where the poison resistance was) is weaker against poison, stronger against fire.
    const ok = [2, 4].every(t => { const a = parStats(t), w = parStats(t, 'sword', { gear: 'wrong' }), e = (st, dt) => st.maxLife * 20 / hitTaken(st, 20, dt);
      return e(w, 'poison') < e(a, 'poison') && e(w, 'fire') > e(a, 'fire') && Math.abs(e(w, 'phys') - e(a, 'phys')) < 1e-6 && ehp(w, t) < ehp(a, t); });
    check(ok && GEAR_PROFILES.wrong, 'balance: the wrong-resistance kit has less effective life against poison and the Crypt\'s mix, more against fire');
  }

  // ---------- Balance guard rails (arena: real fights, scripted player; full table via `npm run arena`) ----------
  {
    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg; D.start(true);
      return {
        pack: D.arena({ tier: 1, fight: [['zombie', 3], ['archer', 1]] }),
        boss: D.arena({ tier: 1, guardian: true, maxT: 240, bot: 'perfect' }), // how long it takes, not whether you survive (a good rider sometimes dies here)
        careless: D.arena({ tier: 2, guardian: true, maxT: 240, bot: 'careless' }),
        smart: D.arena({ tier: 2, guardian: true, maxT: 240 }),
        under: D.arena({ tier: 2, gear: 'start', guardian: true, maxT: 120 }),
        perfect: D.arena({ tier: 2, guardian: true, maxT: 240, bot: 'perfect' }),
        // one fight is noisy (a good rider can get lucky): compare damage taken over three more fights each
        smart3: [0, 1, 2].map(() => D.arena({ tier: 2, guardian: true, maxT: 240 })).reduce((a, x) => a + x.taken, 0),
        perfect3: [0, 1, 2].map(() => D.arena({ tier: 2, guardian: true, maxT: 240, bot: 'perfect' })).reduce((a, x) => a + x.taken, 0),
        // step 7: an elite room is a bigger fight than a rare pack; careless play loses with a fast build too; a unique row runs
        rare: D.arena({ tier: 2, fight: [['zombie', 4]], rare: 'zombie' }),
        elite: D.arena({ tier: 2, elite: 'zombie', maxT: 180 }),
        carelessFs: D.arena({ tier: 4, guardian: true, maxT: 240, bot: 'careless', main: 'fstrike' }), smartFs: D.arena({ tier: 4, guardian: true, maxT: 240, main: 'fstrike' }),
        bell: D.arena({ tier: 5, guardian: true, maxT: 1, unique: 'bell' }).life > 0 && D.P.gear.helm.uid === 'bell',
      };
    });
    console.log('  balance:', JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? v : `${v.result} ${v.t}s lowest ${v.lowest}`]))));
    check(r.pack.result === 'clear' && r.pack.t > 3 && r.pack.t < 20, `balance: a tier 1 pack takes a few seconds with the starter sword (${r.pack.t}s)`);
    check(r.boss.result === 'clear' && r.boss.t > 45 && r.boss.t < 180, `balance: tier 1 guardian can't be burned down (${r.boss.t}s)`);
    check(r.under.result !== 'clear', `balance: starter sword can't beat the tier 2 guardian in 2 minutes (${r.under.result})`);
    check(r.smart.result === 'clear' && (r.careless.result === 'died' || r.careless.taken > r.smart.taken * 3), `balance: never parrying, blocking or rolling against the tier 2 guardian does far worse (${r.careless.result}, ${r.careless.taken} taken vs ${r.smart.taken})`);
    check(r.perfect.result === 'clear' && r.perfect3 < r.smart3 && r.smart.parries > 5 && r.smart.rolls >= 1, `balance: perfect timing takes less than a good rider over three tier 2 guardian fights (${r.perfect3} vs ${r.smart3}), who parries and rolls (${r.smart.parries} parries, ${r.smart.rolls} rolls)`);
    check(r.elite.result === 'clear' && r.elite.t > r.rare.t && r.rare.result === 'clear', `balance: a good rider beats a tier 2 elite room at par, and it takes longer than a rare pack (${r.elite.t}s vs ${r.rare.t}s)`);
    check(r.smartFs.result === 'clear' && (r.carelessFs.result === 'died' || (r.carelessFs.lowest < .15 && r.carelessFs.taken > r.smartFs.taken * 4)),
      `balance: careless play does far worse against the tier 4 guardian with Frost Strike too (its chill doesn't stop the guardian: ${r.carelessFs.result}, ${r.carelessFs.taken} taken vs ${r.smartFs.taken})`);
    check(r.bell === true, 'balance: the arena can put a unique in its slot (The Answering Bell)');
    check(errors.length === 0, `balance: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- Level time (src/game/levelrun.js: the RIDE autopilot plays a whole level at par; full table via `npm run level`) ----------
  {
    const { page, errors } = await open('/');
    // Layout seed 3: three junctions on the route (seed 7 has one, which the autopilot can pass mid-fight without stopping).
    const r = await page.evaluate(() => { const D = window.__dbg; D.start(true); D.G.paused = true; return D.levelRun({ tier: 1, seed: 3, maxMin: 30 }); });
    const s = r.split, sum = Object.values(s).reduce((a, v) => a + v, 0);
    console.log('  level time:', JSON.stringify({ result: r.result, min: r.min, split: s, deaths: r.deaths, junctions: r.junctions, packsLeft: r.packsLeft, stuck: r.stuck }));
    check(r.result === 'clear' && r.min > 3 && r.min < 30, `level time: the autopilot clears a whole tier 1 level at par, start to guardian (${r.result}, ${r.min} min)`);
    check(s.walk > 0 && s.fight > 0 && s.guardian > 0 && r.junctions > 0 && s.junction > 0 && s.idle < .2 && Math.abs(sum - r.min) < .05, `level time: its time splits into walking, fighting, the guardian and junction waits (${JSON.stringify(s)})`);
    check(r.packsLeft <= 1 && r.kills > 50, `level time: a full clear fights (nearly) every pack (${r.packs - r.packsLeft} of ${r.packs}, ${r.kills} kills)`);
    check(errors.length === 0, `level time: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- Skill gems: the bar, shrines, gem levels, milestones, saves ----------
  {
    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, S = D.S, G = D.G, out = {};
      const filled = () => Object.keys(P.bar).filter(s => P.bar[s]).sort().join(',');
      D.start(true); P.shrined.guard = 1; // the Frost Ward shrine has its own check below
      out.freshBar = filled(); // the starting bar: Sword, Knight's Shield, Roll
      out.guardGem = P.gems.find(g => g.id === P.bar.guard).gem;
      out.mainGem0 = P.gems.find(g => g.id === P.bar.main).gem;
      D.placeGem(D.addGem('cleave').id, 'main'); document.getElementById('mShrine').classList.remove('show');
      out.afterMain = filled();
      out.lockedFlex = D.placeGem(P.bar.main, 'flexA') === false; // level 1: Flex A is locked
      // Reach level 5: the Flex A shrine waits at the next map entrance; walking into it opens the choice.
      P.lvl = 5; D.recalc(); D.newMap(1);
      out.shrineSlot = G.shrine && G.shrine.slot;
      P.x = G.shrine.x; P.z = G.shrine.z; D.sim(2);
      out.ask = G.shrineAsk; G.shrineAsk = null;
      D.openShrine('flexA'); out.flexOffer = [...document.querySelectorAll('#shrineCards .pc')].map(c => c.dataset.k).join(',');
      out.flexPick = document.querySelector('#shrineCards .pc').dataset.k; document.querySelector('#shrineCards .pc').click();
      out.afterFlex = filled(); out.shrineGone = !G.shrine;
      out.flexGem = P.gems.find(g => g.id === P.bar.flexA).gem;
      // Gem XP: kills give bar gems full XP and bag gems 10%.
      const spare = D.addGem('arc'), arc = P.gems.find(g => g.id === P.bar.main);
      // grant XP the way a kill does (a stand-in monster)
      const before = { arc: arc.xp + arc.lvl * 1e4, spare: spare.xp };
      window.__dbg.kill({ deathT: 0, x: P.x, z: P.z, xp: 30, rar: 0, type: 'zombie', aff: [], freeze: 0, h: 1, model: { g: {} } });
      out.barXp = arc.xp + arc.lvl * 1e4 - before.arc; out.bagXp = spare.xp - before.spare;
      // Level 5 milestone: Ember Cleave reaches further.
      const c0 = D.meleeReach('cleave'); arc.lvl = 5; D.recalc(); out.reachGain = Math.round(D.meleeReach('cleave') / c0 * 100) / 100;
      // Save round-trip.
      D.save(); const sv = D.load();
      out.saved = sv.bar && sv.bar.main === P.bar.main && sv.gems.length === P.gems.length && sv.shrined.flexA === 1;
      D.begin(false); document.getElementById('mShrine').classList.remove('show');
      out.loaded = filled() === 'evade,flexA,guard,main' && P.gems.find(g => g.id === P.bar.main).lvl === 5;
      // Saves from an older version (another key) are ignored: no migration while the game is unreleased.
      localStorage.clear(); localStorage.setItem('wd-arpg-1', JSON.stringify(sv)); out.oldSave = D.load() === null;
      return out;
    });
    console.log('  gems:', JSON.stringify(r));
    check(r.freshBar === 'evade,guard,main' && r.mainGem0 === 'sword' && r.guardGem === 'block' && r.afterMain === 'evade,guard,main', `gems: a fresh character has the Sword, the Knight's Shield and Roll (${r.freshBar})`);
    check(r.lockedFlex, 'gems: Flex A is locked below level 5');
    check(r.shrineSlot === 'flexA' && r.ask === 'flexA', `gems: at level 5 a Flex A shrine appears and opens when walked into (${r.shrineSlot}, ${r.ask})`);
    check(r.flexOffer.split(',').length === 3 && !r.flexOffer.split(',').includes('cleave') && r.afterFlex === 'evade,flexA,guard,main' && r.flexGem === r.flexPick && r.shrineGone, `gems: the Flex shrine offers 3 gems you don't own and picking one fills the slot (offered ${r.flexOffer})`);
    check(r.barXp > 0 && r.bagXp > 0 && Math.abs(r.bagXp - r.barXp * .1) < 1, `gems: kills give bar gems XP and bag gems 10% (${r.barXp} / ${r.bagXp})`);
    check(r.reachGain === 1.15, `gems: Ember Cleave's level 5 milestone reaches 15% further (×${r.reachGain})`);
    check(r.saved && r.loaded, 'gems: saves round-trip the skill bar and the gem bag');
    check(r.oldSave, 'gems: saves from an older version are ignored (no migration before release)');
    check(errors.length === 0, `gems: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- Gems v2: support gems and sockets, gem drops, feeding (step 3) ----------
  {
    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, S = D.S, G = D.G, out = {};
      D.start(true); P.shrined.guard = 1; D.placeGem(D.addGem('cleave').id, 'main'); document.getElementById('mShrine').classList.remove('show');
      P.lvl = 5; P.shrined.flexA = 1; D.recalc();
      const fb = P.gems.find(g => g.id === P.bar.main), arc = D.addGem('arc'); D.placeGem(arc.id, 'flexA');
      out.socks = [D.sockCount('main'), D.sockCount('flexA'), D.sockCount('flexB'), D.sockCount('main', 15)].join(',');
      const base = { chains: S.sk.arc.chains };
      // Sweep fits Ember Cleave, not Arc; socketed with Cleave it changes Cleave only.
      const tw = D.addGem('sweep');
      out.twinOnArc = D.socketGem(tw.id, 'flexA');
      out.twinOnFb = D.socketGem(tw.id, 'main');
      out.afterTwin = { sweep: S.sk.cleave.sweep, chains: S.sk.arc.chains - base.chains };
      const fk = D.addGem('forked'); out.forkedOnFb = D.socketGem(fk.id, 'main'); out.forkedOnArc = D.socketGem(fk.id, 'flexA');
      out.afterForked = { sweep: S.sk.cleave.sweep, chains: S.sk.arc.chains - base.chains, arcSweep: S.sk.arc.sweep };
      // The real swing: with Sweep, Ember Cleave hits a monster behind you too.
      const behind = D.targets('cleave', P.x, P.z, 0).list.length; // nothing there yet
      const z = D.spawnEnemy('zombie', P.x, P.z - 1.6, null, 0); D.sim(1);
      out.shots = D.targets('cleave', P.x, P.z, 0).list.includes(z) && behind === 0;
      z.hp = 0; D.kill(z);
      // Socketed supports earn full XP, like the gem they support.
      const x0 = { fb: fb.xp, tw: tw.xp };
      D.kill({ deathT: 0, x: P.x, z: P.z, xp: 30, rar: 0, type: 'zombie', aff: [], freeze: 0, h: 1, model: { g: {} } });
      out.supXp = tw.xp - x0.tw === fb.xp - x0.fb && tw.xp > x0.tw;
      // Saves round-trip the sockets.
      D.save(); const sv = D.load(); out.savedSock = sv.sock && sv.sock.main[0] === tw.id && sv.sock.flexA[0] === fk.id;
      D.begin(false); document.getElementById('mShrine').classList.remove('show');
      out.loaded = S.sk.cleave.sweep && S.sk.arc.chains === base.chains + 2;
      // A guardian always drops a gem; walking over it puts it in the gem bag.
      const n0 = P.gems.length, boss = D.spawnEnemy('boss', P.x + 3, P.z, null, 0); D.kill(boss);
      const gd = G.ground.find(d => d.gem); out.bossGem = !!gd && (gd.gem.lvl >= 1);
      D.sim(40); if (gd) { P.x = gd.x; P.z = gd.z; D.sim(2); }
      out.pickedGem = P.gems.length === n0 + 1 && P.newGems > 0 && gd && P.gems[P.gems.length - 1].gem === gd.gem.gem;
      // Feeding: a duplicate goes in at 100% and is used up; your last copy of a gem stays behind at level 1.
      const bar = P.gems.find(g => g.id === P.bar.flexA), tot = g => { let n = g.xp; for (let l = 1; l < g.lvl; l++) n += D.xpNeedFor(l); return n; };
      const dup = D.addGem('arc', 3), t0 = tot(bar) , give = tot(dup), cnt = P.gems.length;
      const f1 = D.feedGem(dup.id, bar.id);
      out.feedDup = !!f1 && f1.share === 1 && !f1.last && P.gems.length === cnt - 1 && Math.abs(f1.gain - give) < 2 && bar.lvl >= 2;
      P.gems = P.gems.filter(g => g.gem !== 'meteor' || Object.values(P.bar).includes(g.id)); // (the guardian's random gem above may have been a Meteor)
      const met = D.addGem('meteor', 3), f0 = P.gems.find(g => g.id === P.bar.main), before = f0.lvl * 1e5 + f0.xp;
      const f2 = D.feedGem(met.id, f0.id);
      out.feedLast = !!f2 && f2.last && f2.share === .5 && P.gems.includes(met) && met.lvl === 1 && met.xp === 0 && f0.lvl * 1e5 + f0.xp > before;
      out.feedEmpty = D.feedPreview(met.id, f0.id) === null;            // a fresh level 1 gem has nothing to give
      out.feedBar = D.feedPreview(f0.id, bar.id) === null;              // only spare gems can be fed
      out.feedOther = D.feedPreview(D.addGem('ward', 2).id, f0.id).share === .25; // guard into attack: different kind
      // Every support, socketed with a gem it fits, casts cleanly and shows up in that skill's stats.
      P.lvl = 12; D.recalc(); const bad = [];
      for (const [sup, def] of Object.entries(D.SUPPORTS)) {
        const gem = D.GEMS[def.for[0]] ? def.for[0] : 'fstrike', slot = D.GEMS[gem].kind === 'guard' ? 'guard' : D.GEMS[gem].kind === 'evade' ? 'evade' : 'flexB';
        const g = D.addGem(gem, 3), sg = D.addGem(sup); D.placeGem(g.id, slot);
        if (!D.socketGem(sg.id, slot) || !D.S.sk[gem].sup.includes(sup)) { bad.push(sup + ':socket'); continue; }
        const k = S.sk[gem]; if ({ sweep: !k.sweep, brittle: !k.brittle, aftershock: !k.aftershock, raise: !k.raise, volley: !k.volley, twinmeteor: !k.twin, lingering: k.dur !== 1.5, quickstep: k.ch !== 1 }[sup]) bad.push(sup + ':stats');
        P.life = S.maxLife; D.spawnEnemy('zombie', P.x + 3, P.z, null, 0).awake = true; D.ctl.aim = [P.x + 3, P.z];
        try { D.cast(gem); D.sim(20); } catch (e) { bad.push(sup + ':' + e.message); }
      }
      out.allSupports = bad.join(',') || 'ok';
      D.ctl.aim = null;
      // The gem panel shows sockets and lists supports in the bag.
      D.openGems(true); out.panel = document.querySelectorAll('#gemBar .scell').length >= 2 && !!document.querySelector('#gemBar .scell[data-s="main"]'); D.openGems(false);
      return out;
    });
    console.log('  gems v2:', JSON.stringify(r));
    check(r.socks === '1,1,0,2', `gems v2: sockets per slot at level 5: Main 1, Flex A 1, locked Flex B 0; Main 2 at level 15 (${r.socks})`);
    check(!r.twinOnArc && r.twinOnFb && r.afterTwin.sweep && r.afterTwin.chains === 0, `gems v2: Sweep only fits Ember Cleave and changes it alone (${JSON.stringify(r.afterTwin)})`);
    check(!r.forkedOnFb && r.forkedOnArc && r.afterForked.chains === 2 && r.afterForked.sweep && !r.afterForked.arcSweep, `gems v2: Forked Sky in Flex A changes Arc only (${JSON.stringify(r.afterForked)})`);
    check(r.shots, 'gems v2: Ember Cleave with Sweep hits a monster behind you');
    check(r.supXp, 'gems v2: a socketed support earns the same XP as its skill gem');
    check(r.savedSock && r.loaded, 'gems v2: supports and sockets round-trip through saves');
    check(r.bossGem && r.pickedGem, 'gems v2: a guardian drops a gem, and walking over it adds it to the gem bag');
    check(r.feedDup, 'gems v2: feeding a duplicate moves 100% of its XP and uses it up');
    check(r.feedLast && r.feedEmpty, 'gems v2: feeding your last copy moves 50% (same kind) and leaves a level 1 copy');
    check(r.feedBar && r.feedOther, 'gems v2: gems in use can\'t be fed; a different kind gives 25%');
    check(r.allSupports === 'ok', `gems v2: every support sockets with its gem, changes that skill's stats and casts without errors (${r.allSupports})`);
    check(r.panel, 'gems v2: the gem panel shows the sockets');
    check(errors.length === 0, `gems v2: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- Skill gems: Blink (Evade) and Frost Ward (Guard) ----------
  {
    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, S = D.S, G = D.G, out = {};
      D.start(true); D.placeGem(D.addGem('cleave').id, 'main'); document.getElementById('mShrine').classList.remove('show');
      // Frost Ward shrine: appears at level 3, takes Ward into the bag, the Knight's Shield stays in Guard.
      out.noShrineEarly = !D.shrineDue().includes('guard');
      P.lvl = 3; D.recalc(); out.due = D.shrineDue().includes('guard');
      D.openShrine('guard'); out.guardOffer = [...document.querySelectorAll('#shrineCards .pc')].map(c => c.dataset.k).sort().join(','); document.getElementById('mShrine').classList.remove('show');
      const w = D.takeShrine('guard', 'ward');
      out.wardInBag = !!w && P.gems.find(g => g.id === P.bar.guard).gem === 'block' && !D.shrineDue().includes('guard');
      D.placeGem(w.id, 'guard'); out.wardSlotted = P.gems.find(g => g.id === P.bar.guard).gem === 'ward';
      // Evade shrine (level 8, the slot has Roll from level 1): offered Flame Dash and Blink.
      P.lvl = 7; D.recalc(); out.noEvadeEarly = !D.shrineDue().includes('evade');
      P.lvl = 8; D.recalc(); D.openShrine('evade'); out.evadeOffer = [...document.querySelectorAll('#shrineCards .pc')].map(c => c.dataset.k).join(',');
      document.getElementById('mShrine').classList.remove('show');
      D.takeShrine('evade', 'blink'); document.getElementById('mShrine').classList.remove('show');
      const clear = () => { G.enemies.forEach(e => { e.deathT = 1; e.gone = true; }); G.eproj = []; P.invuln = 0; P.life = S.maxLife; };
      const walls = D.blocked;
      // Blink: a monster 2 units to the east, in the open: we end up farther west, and never in a wall.
      clear(); const r0 = G.layout ? G.layout.rooms[0] : null; // start room
      P.x = G.start.x; P.z = G.start.z; D.ctl.mx = D.ctl.mz = 0; D.ctl.aim = null;
      const m = D.spawnEnemy('zombie', P.x + 2, P.z, null, 0); m.awake = true; D.sim(1);
      const d0 = Math.hypot(m.x - P.x, m.z - P.z), x0 = P.x, z0 = P.z;
      out.blinked = D.CAST.blink(); const d1 = Math.hypot(m.x - P.x, m.z - P.z);
      out.blinkAway = d1 > d0 + 2 && Math.hypot(P.x - x0, P.z - z0) <= 6.6 && P.invuln > .3;
      out.blinkClear = !walls(P.x, P.z, P.r);
      // Blink into a wall: from every spot of the start room, with the threat on each side, never end up in a wall.
      let bad = 0, moved = 0;
      for (let k = 0; k < 40; k++) {
        clear(); const a = k * .157; P.x = G.start.x + Math.cos(a) * 1.5; P.z = G.start.z + Math.sin(a) * 1.5;
        if (walls(P.x, P.z, P.r)) continue;
        const t = D.spawnEnemy('zombie', P.x + Math.cos(k) * 1.5, P.z + Math.sin(k) * 1.5, null, 0); t.awake = true;
        const px = P.x, pz = P.z; if (D.CAST.blink()) moved++; if (walls(P.x, P.z, P.r)) bad++;
      }
      out.wallBad = bad; out.wallMoved = moved;
      clear();
      return out;
    });
    console.log('  skills D:', JSON.stringify(r));
    check(r.noShrineEarly && r.due && r.wardInBag && r.wardSlotted && r.guardOffer === 'shield,ward', `skills D: the level 3 Guard shrine offers Frost Ward and Magic Shield (${r.guardOffer}); Ward goes to the bag, swappable into Guard`);
    check(r.noEvadeEarly && r.evadeOffer.split(',').sort().join() === 'blink,dash', `skills D: the Evade shrine at level 8 offers Flame Dash and Blink (${r.evadeOffer})`);
    check(r.blinked && r.blinkAway && r.blinkClear, `skills D: Blink moves the player away from a nearby monster, with invulnerability`);
    check(r.wallBad === 0 && r.wallMoved > 5, `skills D: Blink never lands in a wall (${r.wallBad} bad of ${r.wallMoved})`);
    check(errors.length === 0, `skills D: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- Shield arts: Magic Shield and Frost Ward change the Knight's Shield's block and parry ----------
  {
    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, S = D.S, G = D.G, ctl = D.ctl, SK = D.SK, out = {};
      D.start(true); ctl.aim = null; ctl.mx = ctl.mz = 0; D.setAutoAtk(false);
      const clear = () => { G.enemies.forEach(e => { e.deathT = 1; e.gone = true; }); G.eproj = []; G.queue = []; Object.assign(P, { invuln: 0, life: S.maxLife, posture: 0, broken: 0, blocking: false, parryT: 0, parryCd: 0, riposteT: 0, rollT: 0, shield: 0, shieldT: 0 }); ctl.guard = false; ctl.tap = {}; P.x = G.start.x; P.z = G.start.z; };
      const foe = (type, dx, dz) => { const e = D.spawnEnemy(type, P.x + dx, P.z + dz, null, 0); e.awake = true; e.spd = 0; e.atkT = 99; e.hp = e.maxHp = 1e6; return e; };
      const gems = {}; const art = (gem, sup) => { const g = gems[gem] || (gems[gem] = D.addGem(gem)); D.placeGem(g.id, 'guard'); if (sup) D.socketGem(D.addGem(sup).id, 'guard'); D.recalc(); };
      const parry = z => { P.parryCd = 0; ctl.tap.guard = true; D.sim(1); return D.hurtP(20, 'zombie', { from: z, by: z }); };
      const blocked = z => { ctl.guard = true; D.sim(15); const l = P.life; D.hurtP(20, 'zombie', { from: z, by: z }); ctl.guard = false; D.sim(1); return l - P.life; };
      // The Knight's Shield: no barrier, no ring, a riposte.
      clear(); let z = foe('zombie', 0, 1.2); D.sim(1); out.kParry = parry(z) === 'parry' && !(P.shield > 0) && D.frostRings().length === 0 && P.riposteT > 0 && P.riposteMul === SK.block.riposte;
      P.posture = 0; const kBlock = blocked(z);
      // Magic Shield: a parry grants a barrier (12% of life), stacking to the cap; the barrier soaks the next hit; a weaker riposte; blocks take less.
      art('shield'); clear(); z = foe('zombie', 0, 1.2); D.sim(1);
      out.mParry = parry(z); out.barrier = Math.round(P.shield); out.mRiposte = P.riposteT > 0 ? P.riposteMul : 0;
      out.barrierOk = out.mParry === 'parry' && Math.abs(P.shield - S.maxLife * SK.shield.barrier) < 1 && P.shieldT > 0 && z.stun > 0 && out.mRiposte === SK.shield.guard.riposte && out.mRiposte < SK.block.riposte;
      for (let i = 0; i < 5; i++) { D.sim(25); parry(z); } out.capOk = Math.abs(P.shield - S.maxLife * SK.shield.cap) < 1;
      ctl.guard = false; P.blocking = false; P.parryT = 0; D.sim(25); const l0 = P.life, sh0 = P.shield; D.hurtP(30, 'zombie', { from: { x: P.x - Math.sin(P.face) * 2, z: P.z - Math.cos(P.face) * 2 } });
      out.absorbs = P.life === l0 && P.shield < sh0 - 30 * (1 - S.dr) * .9;
      P.shield = 0; P.posture = 0; const mBlock = blocked(z); out.blocks = [kBlock, mBlock].map(v => Math.round(v * 100) / 100); out.mBlockMore = mBlock < kBlock * .85;
      P.shield = 0; D.sim(1); parry(z); D.sim(Math.ceil(SK.shield.dur / .033) + 5); out.fades = !(P.shield > 0);
      // Warding: the same parry grants 30% more.
      art('shield', 'warding'); clear(); z = foe('zombie', 0, 1.2); D.sim(1); parry(z); out.warded = Math.round(P.shield); out.wardingOk = Math.abs(P.shield - S.maxLife * SK.shield.barrier * (1 + D.SUPPORTS.warding.shieldPct)) < 1;
      // Frost Ward: a parry chills the attacker and drops a frost ring that chills and bites a monster inside, not one outside.
      art('ward'); clear(); z = foe('zombie', 0, 1.2); const far = foe('zombie', 8, 0), inRing = foe('zombie', -1.5, 0); D.sim(1);
      out.wParry = parry(z) === 'parry'; out.chill = Math.round(z.chill * 100) / 100; out.rings = D.frostRings().length;
      const ring = D.frostRings()[0]; out.ringDur = ring && Math.round(ring.max * 100) / 100;
      out.wardOk = out.wParry && Math.abs(z.chill - SK.ward.chill) < .1 && out.rings === 1 && Math.abs(out.ringDur - SK.ward.dur) < .01 && P.riposteT > 0;
      D.sim(20); out.ringBites = inRing.hp < 1e6 && inRing.chill > 0 && far.hp === 1e6 && !(far.chill > 0);
      P.posture = 0; const wBlock = blocked(z); out.wBlockLess = wBlock > kBlock * 1.2; out.blocks.push(Math.round(wBlock * 100) / 100);
      D.sim(Math.ceil(SK.ward.dur / .033) + 5); out.ringEnds = D.frostRings().length === 0;
      for (let i = 0; i < SK.ward.rings + 2; i++) { D.sim(25); parry(z); } out.ringCap = D.frostRings().length === SK.ward.rings;
      // Lingering Frost: the parry chill and the ring last 50% longer.
      D.sim(200); art('ward', 'lingering'); clear(); z = foe('zombie', 0, 1.2); D.sim(1); parry(z);
      out.lingerChill = Math.round(z.chill * 100) / 100; out.lingerRing = Math.round(D.frostRings()[0].max * 100) / 100;
      out.lingerOk = Math.abs(z.chill - SK.ward.chill * 1.5) < .1 && Math.abs(out.lingerRing - SK.ward.dur * 1.5) < .01;
      // A Frost Ward parry on the guardian chills it (it swings less often).
      clear(); const b = D.spawnEnemy('boss', P.x, P.z + 2.2, null, 0); b.awake = true; b.abilT = 99; b.atkT = 99; b.spd = 0; D.sim(1); parry(b); out.bossChill = b.chill > 0;
      // Map change clears the rings.
      D.newMap(1); out.cleared = D.frostRings().length === 0;
      clear(); return out;
    });
    console.log('  shield arts:', JSON.stringify(r));
    check(r.kParry, 'shield arts: the Knight\'s Shield parry gives a riposte, no barrier and no frost ring');
    check(r.barrierOk && r.capOk && r.absorbs && r.fades, `shield arts: a Magic Shield parry grants a barrier (${r.barrier}) that stacks to its cap, absorbs damage, fades, and gives a weaker riposte (${r.mRiposte}×)`);
    check(r.mBlockMore && r.wBlockLess, `shield arts: Magic Shield blocks take less, Frost Ward blocks more, than the Knight's Shield (taken of 20: ${r.blocks})`);
    check(r.wardingOk, `shield arts: Warding makes the parry barrier 30% bigger (${r.warded} vs ${r.barrier})`);
    check(r.wardOk && r.ringBites && r.ringEnds && r.ringCap && r.bossChill, `shield arts: a Frost Ward parry chills the attacker (${r.chill}s) and leaves a frost ring (${r.ringDur}s) that chills and bites only what's inside, ends, and is capped`);
    check(r.lingerOk, `shield arts: Lingering Frost makes the parry chill and ring last 50% longer (${r.lingerChill}s, ${r.lingerRing}s)`);
    check(r.cleared, 'shield arts: frost rings are cleared with the map');
    check(errors.length === 0, `shield arts: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- Passive tree in play: points, adjacency, respec, keystones, save ----------
  {
    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, S = D.S, G = D.G, ctl = D.ctl, SK = D.SK, T = D.tree, TR = D.TREE, out = {};
      D.start(true); ctl.aim = null; ctl.mx = ctl.mz = 0; D.setAutoAtk(false);
      const clear = () => { G.enemies.forEach(e => { e.deathT = 1; e.gone = true; }); G.eproj = []; G.queue = []; Object.assign(P, { invuln: 0, life: S.maxLife, posture: 0, broken: 0, blocking: false, parryT: 0, parryCd: 0, riposteT: 0, rollT: 0, shield: 0, shieldT: 0 }); ctl.guard = false; ctl.tap = {}; P.x = G.start.x; P.z = G.start.z; };
      const foe = (type, dx, dz) => { const e = D.spawnEnemy(type, P.x + dx, P.z + dz, null, 0); e.awake = true; e.spd = 0; e.atkT = 99; e.hp = e.maxHp = 1e6; return e; };
      const setTree = list => { P.tree = [...list]; P.treeNew = []; D.recalc(); };
      // Points = levels: none at level 1, one per level after; levelling up gives one.
      out.lvl1 = T.treeLeft() === 0 && !T.take('steady');
      P.lvl = 5; D.recalc(); out.pts5 = T.treeLeft() === 4;
      // Adjacency: a node needs a held neighbour (or the start).
      out.farRefused = !T.take('venge') && !T.take('riposte');
      out.chain = T.take('steady') && T.take('counter') && T.take('sharpen') && T.take('venge') && P.tree.length === 4 && T.treeLeft() === 0 && !T.take('reflex');
      // recalc applies node stats.
      out.stats = Math.abs(S.fight.riposte - (1 + TR.counter.v.riposte + TR.venge.v.riposte)) < 1e-9 && Math.abs(S.fight.posture - TR.steady.v.posture) < 1e-9;
      // Giving back: a node taken since the panel opened can be given back anywhere, but not one others hang from.
      out.noOrphan = !T.drop('counter') && T.drop('venge') && T.treeLeft() === 1 && T.take('venge');
      // Respec: free at the map entrance, refused in another room for nodes from before; refunds every point.
      P.treeNew = []; clear();
      const far = G.layout.rooms.find(rm => rm.role === 'combat' && Math.hypot(rm.cx - G.start.x, rm.cz - G.start.z) > 30) || G.layout.rooms[G.layout.rooms.length - 2];
      P.x = far.cx; P.z = far.cz; out.awayNo = !T.canRespec() && !T.respec() && !T.drop('venge') && P.tree.length === 4;
      P.x = G.start.x; P.z = G.start.z; out.entranceYes = T.canRespec() && T.respec() && P.tree.length === 0 && T.treeLeft() === 4;
      // Save: the tree round-trips.
      T.take('steady'); T.take('reflex'); D.save(); out.saved = JSON.stringify(D.load().tree) === JSON.stringify(['steady', 'reflex']);
      P.lvl = 10; D.recalc();
      const hit = z => D.hurtP(20, 'zombie', { from: z, by: z });
      const parry = z => { P.parryCd = 0; ctl.tap.guard = true; D.sim(1); return hit(z); };
      const blockPost = z => { P.posture = 0; ctl.guard = true; D.sim(15); hit(z); const p = P.posture; ctl.guard = false; D.sim(1); return p; };
      // Baseline (no keystone): posture from a blocked hit, the parry window.
      setTree(['steady']); clear(); let z = foe('zombie', 0, 1.2); D.sim(1); const post0 = blockPost(z); // every keystone preset below holds Steady Stance too
      // Riposte: every parry strikes back at once; blocked hits fill posture 50% faster.
      setTree(['steady', 'counter', 'sharpen', 'venge', 'punish', 'wound', 'riposte']); clear(); z = foe('zombie', 0, 1.2); D.sim(1);
      const hp0 = z.hp; out.rParry = parry(z) === 'parry'; out.rStruck = z.hp < hp0 && P.riposteT <= 0 && P.castT > 0;
      out.rPosture = Math.round(blockPost(z) / post0 * 100) / 100;
      // Bulwark: blocking doesn't slow you; a press only blocks; less posture.
      setTree(['steady', 'brace', 'settle', 'wall', 'stout', 'anchor', 'bulwark']); clear(); z = foe('zombie', 0, 1.2); D.sim(1);
      out.bMove = D.blockStats().move; out.bParry = parry(z); out.bPosture = Math.round(blockPost(z) / post0 * 100) / 100;
      clear(); const rr = D.spawnEnemy('zombie', P.x, P.z + 1.2, null, 2); rr.awake = true; rr.spd = 0; rr.atkT = 99; D.sim(1); blockPost(rr); out.bBash = Math.round(rr.stag * 1000) / 1000;
      out.bBashOk = Math.abs(rr.stag - D.STAGGER.parryRare * TR.bulwark.v.bash) < .01;
      // Duelist: holding Guard doesn't block; the parry window is 60% longer (with the parry nodes on the way).
      setTree(['steady', 'reflex', 'trigger', 'measure', 'poise', 'master', 'duelist']); clear(); z = foe('zombie', 0, 1.2); D.sim(1);
      ctl.guard = true; D.sim(15); const l0 = P.life; out.dHold = hit(z); out.dTaken = Math.round(l0 - P.life); ctl.guard = false; D.sim(1);
      out.dParry = parry(z) === 'parry'; out.dWindow = Math.round(D.blockStats().parry * 1000) / 1000;
      out.dWindowOk = Math.abs(D.blockStats().parry - SK.block.parry * (1 + TR.reflex.v.parry + TR.trigger.v.parry + TR.poise.v.parry + TR.master.v.parry) * (1 + TR.duelist.v.parry)) < 1e-9;
      // Blood Rite: Frost Nova in Flex A ignores its cooldown (one cast per gap), each cast costs life; refused near empty.
      setTree(['hardy', 'iron', 'hunger', 'pact', 'blood']); clear();
      const nova = D.addGem('nova', 5); D.placeGem(nova.id, 'flexA'); D.recalc(); clear(); D.sim(1);
      let casts = 0; const seq0 = P.castSeq; const life0 = P.life;
      for (let i = 0; i < 40; i++) { const s0 = P.castSeq; ctl.tap.flexA = true; D.sim(1); if (P.castSeq !== s0 && P.lastCast === 'nova') casts++; }
      out.bloodCasts = casts; out.bloodCost = Math.round(life0 - P.life);
      out.bloodOk = casts >= 2 && Math.abs((life0 - P.life) - casts * S.maxLife * TR.blood.v.cost) < S.maxLife * .03;
      P.life = S.maxLife * TR.blood.v.cost * .9; const s1 = P.castSeq; P.cd.flexA.cd = 0; ctl.tap.flexA = true; D.sim(1); out.bloodLow = P.castSeq === s1;
      setTree([]); P.cd.flexA.cd = 0; P.life = S.maxLife; ctl.tap.flexA = true; D.sim(1); const s2 = P.castSeq; ctl.tap.flexA = true; D.sim(15); out.noBloodCd = P.castSeq === s2 && P.life === S.maxLife;
      clear(); return out;
    });
    if (process.env.SCREENSHOT) { // the passive tree panel: desktop, then a phone held upright (SCREENSHOT-tree.png, -tree-phone.png)
      const shot = n => process.env.SCREENSHOT.replace(/\.png$/, `-${n}.png`);
      const setup = () => { const D = window.__dbg, P = D.P; D.start(true); P.lvl = 10; P.tree = []; D.recalc(); for (const id of ['steady', 'keen', 'reflex', 'power', 'trigger', 'hardy']) D.tree.take(id); D.openPass(); document.querySelector('#treeSvg .tn[data-id="iron"]').dispatchEvent(new MouseEvent('click', { bubbles: true })); };
      await page.evaluate(setup); await new Promise(r => setTimeout(r, 300)); await page.screenshot({ path: shot('tree') });
      await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); // (reloads the page)
      await page.waitForFunction(() => window.__dbg && window.__dbg.ready(), { timeout: 20000 }); await page.evaluate(setup);
      await new Promise(r => setTimeout(r, 300)); await page.screenshot({ path: shot('tree-phone') });
    }
    console.log('  tree:', JSON.stringify(r));
    check(r.lvl1 && r.pts5, 'tree: points come from levels (none at level 1, 4 at level 5)');
    check(r.farRefused && r.chain && r.stats, 'tree: a node needs a held neighbour; points run out; recalc applies the nodes');
    check(r.noOrphan, 'tree: a node others hang from can\'t be given back; one taken since opening the tree can');
    check(r.awayNo && r.entranceYes, 'tree: a full reset is refused away from a safe room and free at the map entrance, refunding every point');
    check(r.saved, 'tree: the save keeps the tree');
    check(r.rParry && r.rStruck && Math.abs(r.rPosture - 1.5) < .08, `tree: Riposte keystone: a parry strikes back at once; blocked hits fill posture ${r.rPosture}× (want 1.5×)`);
    check(r.bMove === 1 && r.bParry === 'block' && r.bPosture < .75 * .95 && r.bBashOk, `tree: Bulwark keystone: no slow while blocking, a press only blocks (${r.bParry}), less posture (${r.bPosture}×), a block fills a rare's stagger (${r.bBash})`);
    check(r.dHold === 'hit' && r.dTaken > 15 && r.dParry && r.dWindowOk, `tree: Duelist keystone: holding Guard doesn't block (took ${r.dTaken} of 20), parries still work with a ${r.dWindow}s window`);
    check(r.bloodOk && r.bloodLow && r.noBloodCd, `tree: Blood Rite keystone: Frost Nova cast ${r.bloodCasts}× in 40 ticks ignoring its cooldown, costing ${r.bloodCost} life; refused near empty; without it the cooldown holds`);
    check(errors.length === 0, `tree: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- Fight mechanics: the Knight's Shield (block, parry, posture), Roll, stagger, telegraph kinds ----------
  {
    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, S = D.S, G = D.G, ctl = D.ctl, out = {};
      D.start(true); ctl.aim = null; ctl.mx = ctl.mz = 0; D.setAutoAtk(false);
      const clear = () => { G.enemies.forEach(e => { e.deathT = 1; e.gone = true; }); G.eproj = []; G.queue = []; Object.assign(P, { invuln: 0, life: S.maxLife, posture: 0, broken: 0, blocking: false, parryT: 0, parryCd: 0, riposteT: 0, rollT: 0 }); ctl.guard = false; ctl.tap = {}; P.x = G.start.x; P.z = G.start.z; };
      const foe = (type, dx, dz) => { const e = D.spawnEnemy(type, P.x + dx, P.z + dz, null, 0); e.awake = true; e.spd = 0; e.atkT = 99; e.hp = e.maxHp = 1e6; return e; };
      // Parry: a press just before the hit lands takes nothing and stuns the attacker.
      clear(); let z = foe('zombie', 0, 1.2); D.sim(1);
      ctl.tap.guard = true; D.sim(1); const l0 = P.life;
      out.parry = D.hurtP(20, 'zombie', { from: z, by: z }) === 'parry' && P.life === l0 && z.stun > 0 && P.riposteT > 0;
      // Block: held past the parry window, a hit from the front is reduced and fills posture; from behind it isn't blocked.
      ctl.guard = true; D.sim(15); const l1 = P.life;
      out.blockRes = D.hurtP(20, 'zombie', { from: z, by: z }); out.blockTaken = Math.round((l1 - P.life) * 100) / 100; out.posture = P.posture;
      out.block = out.blockRes === 'block' && out.blockTaken > 0 && out.blockTaken < 20 * .5 && P.posture > 0 && P.blocking;
      out.behind = D.hurtP(10, 'zombie', { from: { x: P.x - Math.sin(P.face) * 2, z: P.z - Math.cos(P.face) * 2 } }) === 'hit';
      // Posture drains once you stop taking blocked hits.
      const p0 = P.posture; ctl.guard = false; D.sim(60); out.drains = P.posture < p0;
      // A full posture bar breaks your guard: stunned, can't move, and hits land harder.
      clear(); z = foe('zombie', 0, 1.2); ctl.guard = true; D.sim(15);
      let res = ''; for (let i = 0; i < 20 && res !== 'broken'; i++) res = D.hurtP(S.maxLife * .2, 'zombie', { from: z });
      const bx = P.x; ctl.mx = 1; D.sim(5); ctl.mx = 0;
      out.broken = res === 'broken' && P.broken > 0 && !P.blocking && Math.abs(P.x - bx) < .01;
      const l2 = P.life; D.hurtP(10, 'zombie', { from: z }); out.brokenHurts = l2 - P.life > 10 * (1 - S.dr) * 1.2;
      // Unblockable: goes through a block and breaks the guard.
      clear(); z = foe('zombie', 0, 1.2); ctl.guard = true; D.sim(15);
      out.unblockable = D.hurtP(20, 'charge', { from: z, kind: 'unblockable' }) === 'broken' && P.broken > 0;
      // Heavy: a block takes off less than a normal hit.
      clear(); z = foe('zombie', 0, 1.2); ctl.guard = true; D.sim(15); const l3 = P.life; D.hurtP(20, 'slam', { from: z, kind: 'heavy' }); out.heavyBlock = l3 - P.life > 20 * (1 - S.dr) * .4;
      // Raising the shield cancels the swing being wound up.
      clear(); ctl.guard = false; z = foe('zombie', 0, 1.2); D.sim(1); P.aimAt = [z.x, z.z]; D.strike('sword'); P.aimAt = null; ctl.tap.guard = true; D.sim(10);
      out.cancelled = z.hp === z.maxHp;
      // A riposte: the first swing after a parry hits harder.
      clear(); z = foe('zombie', 0, 1.2); D.sim(1); const swing = () => { const h = z.hp; P.aimAt = [z.x, z.z]; D.strike('sword'); P.aimAt = null; D.sim(10); return h - z.hp; };
      const plain = swing(); P.riposteT = 2; const rip = swing(); out.riposte = rip > plain * 1.4 && P.riposteT <= 0;
      // Roll: from Evade, away from the threat, untouchable, and the autopilot holds still after it.
      clear(); z = foe('zombie', 0, 1.2); D.sim(1); const d0 = Math.hypot(z.x - P.x, z.z - P.z);
      ctl.tap.evade = true; D.sim(1); out.rollPause = P.apPause > 0 && P.rollT > 0;
      out.rollMiss = D.hurtP(50, 'slam', { from: z, kind: 'heavy' }) === 'miss'; D.sim(15);
      out.rollAway = Math.hypot(z.x - P.x, z.z - P.z) > d0 + 2.5 && !D.blocked(P.x, P.z, P.r);
      // Stagger: parrying the guardian fills its bar; full, it's stunned (its ability cancelled) and takes more damage.
      clear(); const b = D.spawnEnemy('boss', P.x, P.z + 2.2, null, 0); b.awake = true; b.abilT = 99; b.atkT = 99; b.spd = 0;
      b.cast = { kind: 'area', key: 'slam', a: D.GUARDIANS.warden.abil.slam, t: 5, x: P.x, z: P.z, r: 2 }; const st = [];
      for (let i = 0; i < 6 && !(b.stun > 0); i++) { P.parryCd = 0; ctl.tap.guard = true; D.sim(1); D.hurtP(10, 'boss', { from: b, by: b }); st.push(Math.round(b.stag * 100) / 100); }
      out.stagSteps = st.join(','); out.stunned = b.stun > 0 && !b.cast;
      // The first swing on a staggered guardian is a finisher (about STAGGER.finisher × a stunned swing); the rest of the stun
      // still hits harder than normal. Crits, the hit spread (Math.random pinned) and the parry's riposte are off so the comparison is fair.
      const crit = S.crit, rnd = Math.random; S.crit = 0; Math.random = () => .5; const bswing = () => { const h = b.hp; P.aimAt = [b.x, b.z]; D.strike('sword'); P.aimAt = null; D.sim(10); return h - b.hp; };
      ctl.guard = false; D.sim(12); P.riposteT = 0; const f0 = P.finishers, finHit = bswing(); out.finCount = P.finishers - f0; const stunHit = bswing(); out.stillStunned = b.stun > 0;
      b.stun = 0; b.stag = 0; D.sim(1); const plainHit = bswing(); S.crit = crit; Math.random = rnd;
      out.finRatio = Math.round(finHit / stunHit * 100) / 100; out.stunTaken = stunHit > plainHit * 1.08;
      out.finisher = out.finCount === 1 && out.stillStunned && out.finRatio > D.STAGGER.finisher * .7 && P.finishers - f0 === 1;
      // A hit the guardian lands (not blocked or parried) steadies it: its stagger bar drops.
      b.stag = .8; P.invuln = 0; P.rollT = 0; ctl.guard = false; P.blocking = false; P.parryT = 0; D.sim(1); D.hurtP(5, 'boss', { from: b, by: b }); out.recover = b.stag < .8 - D.STAGGER.recover * .9;
      b.stag = 0;
      // Channels (GUARDIANS[..].channel, phase 2; the Pale Warden's): it roots and channels; filling its stagger first cancels it and staggers it (finisher ready).
      const C = D.GUARDIANS.warden.channel, chanAt = () => { b.stun = 0; b.stag = 0; b.channel = null; b.cast = null; b.phase2 = true; b.hp = b.maxHp * .3; b.rot = 0; b.abilT = 0; b.atkT = 99; Object.assign(P, { invuln: 0, rollT: 0, blocking: false, parryT: 0, parryCd: 0, life: S.maxLife }); ctl.guard = false; D.sim(1); b.atkT = 99; };
      b.chanN = 0; chanAt(); out.chanUp = !!b.channel && b.channel.fx === C.effects[0];
      const br0 = P.chanBroken; for (let i = 0; i < 4 && b.channel; i++) { P.parryCd = 0; ctl.tap.guard = true; D.sim(1); D.hurtP(10, 'boss', { from: b, by: b }); }
      out.chanBroken = !b.channel && b.stun > 0 && b.finisher && P.chanBroken === br0 + 1;
      // A channel left alone completes: the first is an unblockable burst you have to roll, the next mends and summons.
      b.chanN = 0; chanAt(); const lb = P.life; D.sim(Math.ceil(C.t / .033) + 2); out.burstUp = b.cast && b.cast.key === 'burst' && !b.channel;
      D.sim(Math.ceil(C.burst.t / .033) + 2); out.burstHit = Math.round(lb - P.life); out.burst = out.burstUp && lb - P.life > b.dmg * C.burst.dmg * (1 - S.dr) * .8;
      chanAt(); const h0 = b.hp, runners0 = G.enemies.filter(e => e.type === C.mend.type && !e.deathT).length; D.sim(Math.ceil(C.t / .033) + 2);
      out.mend = !b.channel && b.hp > h0 + b.maxHp * C.mend.heal * .9 && G.enemies.filter(e => e.type === C.mend.type && !e.deathT).length >= runners0 + C.mend.summon - 1;
      G.enemies.forEach(e => { if (e !== b) { e.deathT = 1; e.gone = true; } });
      // Surge fills stagger faster during a channel: the same swing fills more surging, and more in a channel than out of one.
      Math.random = () => .5; S.crit = 0;
      const stagOf = (surge, chan) => { b.stun = 0; b.stag = 0; b.cast = null; b.abilT = 99; b.atkT = 99; b.channel = chan ? { t: 0, fx: 'burst' } : null; P.riposteT = 0; P.surge = S.surgeMax; P.spent = false; ctl.surge = surge; D.sim(2); const s0 = b.stag; bswing(); const ds = b.stag - s0; ctl.surge = false; b.channel = null; return ds; };
      const sc = stagOf(true, true), pc = stagOf(false, true), so = stagOf(true, false);
      S.crit = crit; Math.random = rnd;
      out.chanSurge = [sc, pc, so].map(v => Math.round(v * 1000) / 1000).join(','); out.surgeFaster = sc > pc * 2 && sc > so * 2;
      // RIDE: a short effort spike while it channels fills its stagger (RIDE.spike); steady riding doesn't.
      const spike = rel => { b.stun = 0; b.stag = 0; b.abilT = 99; b.atkT = 99; b.channel = { t: 0, fx: 'burst' }; ctl.effort = { pw: rel * 250, rel, cad: 90 }; D.sim(30); const v = b.stag; ctl.effort = null; b.channel = null; return v; };
      const sp = spike(1.6), steady = spike(.75); out.spike = Math.round(sp * 100) / 100; out.rideSpike = sp > .2 && steady === 0;
      b.stun = 0; b.stag = 0;
      // Bloaters: killed before the fuse runs out, no blast; a fuse that runs out blows up.
      clear(); const bl = foe('bloater', 0, 4); D.kill(bl); out.defused = !G.queue.some(q => q.k === 'bloat');
      const bl2 = foe('bloater', 0, 1); bl2.spd = 0; D.sim(40); out.fused = bl2.deathT > 0 && bl2.fused;
      // A rare's heavy swing (RARE.heavy): after a few parryable swings it winds up a longer red one that hits harder; a parry press
      // only blocks it (like the guardian's slam), and a roll avoids it.
      const H = D.RARE.heavy, rareFoe = () => { clear(); const e = D.spawnEnemy('zombie', P.x, P.z + 1.4, null, 2); e.awake = true; e.spd = 0; e.hp = e.maxHp = 1e6; e.aff = []; e.fireAura = null; e.cd = .5; e.atkT = .1; e.rise = 0; return e; };
      let rr = rareFoe(); const swings = []; let sawHeavy = null, lastSeq = 0;
      for (let i = 0; i < 600 && swings.length < 8; i++) {
        P.life = S.maxLife; P.invuln = 0; const l = P.life, wasHeavy = rr.heavy, w0 = rr.windup; D.sim(1);
        if (rr.atkSeq !== lastSeq) { lastSeq = rr.atkSeq; if (rr.heavy && !sawHeavy) sawHeavy = { windup: Math.round(rr.windup * 100) / 100 }; }
        if (w0 > 0 && rr.windup <= 0 && l > P.life) swings.push({ heavy: wasHeavy, dmg: l - P.life });
      }
      const plainS = swings.filter(x => !x.heavy), heavyS = swings.filter(x => x.heavy);
      out.rareHeavy = { seen: !!sawHeavy, windup: sawHeavy && sawHeavy.windup, plain: plainS.length, heavy: heavyS.length, ratio: heavyS.length && plainS.length ? Math.round(heavyS[0].dmg / plainS[0].dmg * 100) / 100 : 0 };
      out.rareHeavyOk = !!sawHeavy && sawHeavy.windup > D.SK.block.parry * 2 && heavyS.length > 0 && plainS.length >= H.every[0] && out.rareHeavy.ratio > H.dmg * .8;
      // At the heavy's landing: a parry press doesn't parry it (it's blocked for less), a roll takes nothing.
      const toHeavy = () => { rr = rareFoe(); rr.heavyIn = 0; rr.atkT = .05; for (let i = 0; i < 10 && !(rr.windup > 0); i++) D.sim(1); return rr.heavy; };
      out.heavyStarts = toHeavy(); while (rr.windup > D.SK.block.parry * .5) D.sim(1);
      ctl.tap.guard = true; const lp = P.life; D.sim(8); out.heavyParry = P.life < lp && P.life > lp - rr.dmg * H.dmg * (1 - S.dr) * .7 && P.lastCast !== 'parry' && !(rr.stun > 0);
      ctl.guard = false; P.blocking = false;
      toHeavy(); while (rr.windup > D.SK.roll.invuln * .5) D.sim(1); ctl.tap.evade = true; const lr = P.life; D.sim(8); out.heavyRoll = P.life === lr;
      // Flame Dash goes through the monster you aim at and ends beyond it, hitting it on the way.
      clear(); const fz = foe('zombie', 0, 3); D.sim(1); ctl.aim = [fz.x, fz.z]; const pz0 = P.z; D.castDash(); ctl.aim = null;
      out.dashEnd = Math.round((P.z - fz.z) * 100) / 100; out.dashThrough = P.z > fz.z + fz.r && fz.hp < fz.maxHp && P.z - pz0 <= D.SK.dash.range + .01;
      // The guardian's swings and slams carry a telegraph cue over the hero.
      clear(); ctl.guard = false;
      return out;
    });
    console.log('  fight:', JSON.stringify(r));
    check(r.parry, 'fight: a press just before a hit parries it: no damage, the attacker is stunned, a riposte is ready');
    check(r.block && r.behind, `fight: holding Guard blocks a hit from the front (${r.blockTaken} of 20 taken) and fills posture, but not one from behind`);
    check(r.drains, 'fight: posture drains when you stop taking blocked hits');
    check(r.broken && r.brokenHurts, 'fight: a full posture bar breaks your guard: stunned, and hits land harder');
    check(r.unblockable && r.heavyBlock, 'fight: unblockable hits break a block; a blocked heavy still hurts more than a blocked hit');
    check(r.cancelled, 'fight: raising the shield cancels the swing being wound up');
    check(r.riposte, 'fight: the first swing after a parry is a riposte that hits harder');
    check(r.rollPause && r.rollMiss && r.rollAway, 'fight: Roll (Evade) moves you away from the threat, untouchable, and the autopilot holds still after it');
    check(r.stunned && r.stunTaken, `fight: parries fill the guardian's stagger bar (${r.stagSteps}); full, it's stunned, its ability cancelled, and takes more damage`);
    check(r.finisher, `fight: the first hit on a staggered guardian is a finisher (${r.finRatio}× the next stunned hit), once per stagger`);
    check(r.recover, 'fight: a hit the guardian lands on you (not blocked or parried) knocks its stagger bar back');
    check(r.chanUp && r.chanBroken, 'fight: the guardian channels in phase 2; filling its stagger bar first cancels the channel and staggers it, finisher ready');
    check(r.burst && r.mend, `fight: a completed channel does its effect: an unblockable burst (${r.burstHit} taken), then a mend that heals and summons`);
    check(r.surgeFaster, `fight: Surge fills stagger faster during a channel (stagger per swing: surging in a channel, not surging in one, surging outside one: ${r.chanSurge})`);
    check(r.rideSpike, `fight: in RIDE mode a short effort spike fills a channelling guardian's stagger (${r.spike} in 1 s at 160% FTP), steady riding doesn't`);
    check(r.defused && r.fused, 'fight: a bloater killed before its fuse runs out doesn\'t blow up; one whose fuse runs out does');
    check(r.rareHeavyOk, `fight: a rare eventually winds up a red heavy swing (${JSON.stringify(r.rareHeavy)}): a longer windup and it hits harder`);
    check(r.heavyStarts && r.heavyParry && r.heavyRoll, `fight: a rare's heavy swing can't be parried (a parry press blocks it for less) and a roll avoids it (${r.heavyStarts}, ${r.heavyParry}, ${r.heavyRoll})`);
    check(r.dashThrough, `fight: Flame Dash goes through the monster you aim at, hitting it, and ends beyond it (${r.dashEnd} past its centre)`);
    check(errors.length === 0, `fight: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- Defence in play: typed damage from monster attacks through hurtP (game/combat.js), the same maths as the tools ----------
  {
    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, S = D.S, G = D.G, ctl = D.ctl, out = {};
      D.start(true); ctl.aim = null; ctl.mx = ctl.mz = 0; D.setAutoAtk(false);
      P.gear.chest = { slot: 'chest', rar: 1, base: 'Plate Cuirass', name: 'test chest', il: 1, impl: 1, mods: [['armour', 60], ['resPoison', .4]] }; D.recalc();
      const clear = () => { G.enemies.forEach(e => { e.deathT = 1; e.gone = true; }); G.eproj = []; G.queue = []; Object.assign(P, { invuln: 0, life: S.maxLife, posture: 0, broken: 0, blocking: false, parryT: 0, parryCd: 0, rollT: 0, shield: 0, lastHurt: null }); ctl.guard = false; ctl.tap = {}; P.x = G.start.x; P.z = G.start.z; };
      const foe = (type, dx, dz) => { const e = D.spawnEnemy(type, P.x + dx, P.z + dz, null, 0); e.awake = true; e.rise = 0; e.hp = e.maxHp = 1e6; return e; };
      const wait = (n = 200) => { for (let i = 0; i < n && !P.lastHurt; i++) D.sim(1); return P.lastHurt; };
      // A zombie's swing: physical, cut by armour by the formulas' amount.
      clear(); let z = foe('zombie', 0, 1.1); z.atkT = .1; z.spd = 0; let l0 = P.life, h = wait();
      out.zType = h && h.type; out.zOk = !!h && h.src === 'zombie' && h.type === 'phys' && Math.abs(h.taken - D.hitTaken(S, h.raw, 'phys')) < 1e-6 && h.taken < h.raw * .9 && Math.abs(l0 - P.life - h.taken) < 1e-6;
      out.zCut = h && Math.round((1 - h.taken / h.raw) * 100);
      // A bloater's blast: poison, cut by poison resistance (40%).
      clear(); const b = foe('bloater', 0, 1); l0 = P.life; h = wait();
      out.bType = h && h.type; out.bOk = !!h && h.src === 'blast' && h.type === 'poison' && Math.abs(h.taken - h.raw * .6) < 1e-6;
      // The guardian's nova bolts are poison; its slam physical.
      clear(); const g = foe('boss', 0, 4); g.abilT = 99; g.atkT = 99; P.face = 0; D.sim(1);
      g.cast = { kind: 'volley', key: 'nova', a: D.GUARDIANS.warden.abil.nova, t: 0 }; h = wait(80); out.nType = h && h.type;
      clear(); const g2 = foe('boss', 0, 2); g2.abilT = 99; g2.atkT = 99; g2.cast = { kind: 'area', key: 'slam', a: D.GUARDIANS.warden.abil.slam, t: 0, x: P.x, z: P.z, r: 3 }; h = wait(5); out.sType = h && h.type;
      out.hud = getComputedStyle(document.getElementById('vign')).boxShadow;
      D.openInv(true); out.sheet = document.getElementById('defSheet').textContent; D.openInv(false);
      return out;
    });
    console.log('  defence:', JSON.stringify(r));
    check(r.zOk, `defence: a zombie's swing reaches hurtP as physical, armour cuts it by the formulas' amount (${r.zCut}% off)`);
    check(r.bOk && r.nType === 'poison' && r.sType === 'phys', `defence: a bloater's blast (${r.bType}) and the guardian's bolts (${r.nType}) are poison, cut by poison resistance; its slam is ${r.sType}`);
    check(/Armour 60/.test(r.sheet) && /Poison 40%/.test(r.sheet), `defence: the character sheet shows armour and resistances (${r.sheet})`);
    check(errors.length === 0, `defence: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- Gear in play (step 6): rolled affixes, the support socket, +gem levels on the bar, and each unique's rule ----------
  {
    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, S = D.S, G = D.G, ctl = D.ctl, out = {};
      D.start(true); ctl.aim = null; ctl.mx = ctl.mz = 0; D.setAutoAtk(false); document.getElementById('mShrine').classList.remove('show');
      // Rolls: 3000 tier 5 items. Every affix turns up; the socket only on rare weapons; bases carry their implicits.
      const seen = {}, bad = []; let sockBad = 0;
      for (let i = 0; i < 3000; i++) { const it = D.rollItem(5, .3); if (it.rar === 3) continue; for (const [st] of it.mods.slice(it.impl)) seen[st] = (seen[st] || 0) + 1; if (it.mods.some(m => m[0] === 'sockMain') && (it.rar < 2 || it.slot !== 'weapon')) sockBad++; }
      out.seen = seen; out.sockBad = sockBad;
      // A rare weapon with +1 socket: the Main slot holds two supports; take it off and the second stops counting.
      D.placeGem(D.addGem('cleave', 4).id, 'main');
      const w0 = P.gear.weapon, sw = { slot: 'weapon', rar: 2, base: 'Rusted Sword', name: 'test', il: 1, impl: 1, mods: [['spell', 5], ['sockMain', 1], ['gemMain', 1]] };
      P.gear.weapon = sw; D.recalc(); out.socks = D.sockCount('main');
      const a = D.addGem('ignite'), b = D.addGem('sweep'); out.sock1 = D.socketGem(a.id, 'main'); out.sock2 = D.socketGem(b.id, 'main');
      out.sweepOn = !!S.sk.cleave.sweep && !!S.sk.cleave.ignite; out.plus = S.gemPlus.cleave; out.lv = S.gemLv.cleave;
      P.gear.weapon = w0; D.recalc(); out.socksOff = D.sockCount('main'); out.sweepOff = !S.sk.cleave.sweep && !!S.sk.cleave.ignite && !S.gemPlus.cleave;
      const U = id => { const u = D.UNIQ.find(x => x.id === id); return { slot: u.slot, rar: 3, base: u.base, name: u.name, il: 1, impl: 0, mods: u.mods.map(m => [...m]) }; };
      const wear = id => { const it = U(id); P.gear[it.slot] = it; D.recalc(); return it; };
      const clear = () => { G.enemies.forEach(e => { e.deathT = 1; e.gone = true; }); G.eproj = []; G.queue = []; G.patches = []; Object.assign(P, { invuln: 0, life: S.maxLife, posture: 0, broken: 0, blocking: false, parryT: 0, parryCd: 0, rollT: 0, shield: 0, lastHurt: null }); ctl.guard = false; ctl.tap = {}; P.x = G.start.x; P.z = G.start.z; D.sim(1); };
      const foe = (type, dx, dz, hp = 1e6) => { const e = D.spawnEnemy(type, P.x + dx, P.z + dz, null, 0); e.awake = true; e.rise = 0; e.hp = e.maxHp = hp; e.spd = 0; e.atkT = 99; return e; };
      const strip = () => { P.gear = { weapon: P.gear.weapon }; D.recalc(); };
      // The Answering Bell: a parry also hits monsters around you.
      clear(); wear('bell'); let z = foe('zombie', 0, 1.1), z2 = foe('zombie', 1.5, -1); P.face = 0; ctl.tap = { guard: true }; D.sim(1); ctl.tap = {};
      out.bellParry = D.hurtP(10, 'zombie', { from: z, kind: 'hit', by: z }); out.bellHit = z2.hp < z2.maxHp; strip();
      clear(); z = foe('zombie', 0, 1.1); z2 = foe('zombie', 1.5, -1); P.face = 0; ctl.tap = { guard: true }; D.sim(1); ctl.tap = {}; D.hurtP(10, 'zombie', { from: z, kind: 'hit', by: z }); out.plainParryHit = z2.hp < z2.maxHp;
      // Breakaway Treads: Surge drains slower; holding Guard doesn't block (a parry press still parries).
      const drain = () => { P.surge = S.surgeMax; P.spent = false; ctl.surge = true; D.sim(150); ctl.surge = false; return S.surgeMax - P.surge; };
      clear(); out.drain0 = drain(); wear('treads'); out.drain1 = drain();
      clear(); z = foe('zombie', 0, 1.1); P.face = 0; ctl.guard = true; D.sim(10); out.treadsBlock = D.hurtP(10, 'zombie', { from: z, kind: 'hit', by: z }); ctl.guard = false;
      clear(); z = foe('zombie', 0, 1.1); P.face = 0; ctl.tap = { guard: true }; D.sim(1); ctl.tap = {}; out.treadsParry = D.hurtP(10, 'zombie', { from: z, kind: 'hit', by: z }); strip();
      // Headsman's Seal: a finisher blasts the monsters around it.
      const fin = () => { clear(); const r = foe('zombie', 0, 1.5), o = foe('zombie', 1.5, 1.5); r.stagMax = 1; r.stun = 2; r.finisher = true; D.hit(r, 3, 'phys', { gem: 'cleave' }); for (let i = 0; i < 3; i++) D.sim(1); return o.maxHp - o.hp; };
      out.fin0 = fin(); wear('seal'); out.fin1 = fin(); strip();
      // Aegis of the Long Ride: a roll isn't untouchable, but a hit mid-roll is blocked from any side, an unblockable one as a heavy.
      clear(); D.cast('roll'); out.rollPlain = D.hurtP(10, 'zombie', { from: { x: P.x, z: P.z - 2 }, kind: 'hit' });
      clear(); wear('aegis'); D.cast('roll'); const l0 = P.life; out.rollAegis = D.hurtP(40, 'slam', { from: { x: P.x - 2, z: P.z }, kind: 'unblockable' }); out.aegisTaken = l0 - P.life; strip();
      // Wattbringer, Frostbound Loop, Heart of the Storm: their old rules still work.
      clear(); wear('watt'); z = foe('zombie', 0, 1); P.face = 0; ctl.main = true; D.sim(40); ctl.main = false; out.wattPatch = G.patches.length > 0; strip();
      clear(); wear('frost'); z = foe('zombie', 1.5, 0); P.autoNovaT = .1; D.sim(5); out.frostNova = z.hp < z.maxHp; strip();
      clear(); wear('storm'); out.storm = S.storm && !S.autoNova; strip();
      return out;
    });
    console.log('  gear:', JSON.stringify(r));
    const want = ['armour', 'resFire', 'resCold', 'resLight', 'resPoison', 'resElem', 'lifeF', 'gemMain', 'gemFlex', 'sockMain'];
    check(want.every(k => r.seen[k] > 0) && !r.seen.chains && !r.seen.freeze && r.sockBad === 0, `gear: the new affixes roll (${want.map(k => k + ' ' + (r.seen[k] || 0)).join(', ')}), the socket only on rare weapons`);
    check(r.socks === 2 && r.sock1 && r.sock2 && r.sweepOn && r.socksOff === 1 && r.sweepOff, `gear: "+1 support socket" gives the Main slot a second socket that works, and only while worn (${r.socks} → ${r.socksOff})`);
    check(r.plus === 1 && r.lv === 5, `gear: "+1 Main gem level" on the bar: Ember Cleave L4 counts as level ${r.lv}`);
    check(r.bellParry === 'parry' && r.bellHit && !r.plainParryHit, 'unique: The Answering Bell\'s parries hit the monsters around you');
    check(r.drain1 < r.drain0 * .7 && r.treadsBlock === 'hit' && r.treadsParry === 'parry', `unique: Breakaway Treads: Surge drains slower (${r.drain0.toFixed(1)} → ${r.drain1.toFixed(1)} s in 5 s), holding Guard doesn't block, parries still work`);
    check(r.fin0 === 0 && r.fin1 > 0, `unique: Headsman's Seal: a finisher blasts the monster next to it (${Math.round(r.fin1)})`);
    check(r.rollPlain === 'miss' && r.rollAegis === 'block' && r.aegisTaken > 0 && r.aegisTaken < 40, `unique: Aegis of the Long Ride: rolls block hits from any side (an unblockable slam: ${r.rollAegis}, ${Math.round(r.aegisTaken)} of 40) instead of dodging`);
    check(r.wattPatch && r.frostNova && r.storm, 'unique: Wattbringer leaves burning ground, Frostbound Loop casts Frost Nova, Heart of the Storm switches on');
    check(errors.length === 0, `gear: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- Flame Totem and Meteor (Flex gems): damage, milestone, cleanup on map clear ----------
  {
    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, S = D.S, G = D.G, ctl = D.ctl, out = {};
      D.start(true); D.placeGem(D.addGem('cleave').id, 'main'); document.getElementById('mShrine').classList.remove('show');
      P.lvl = 8; D.recalc(); D.newMap(1); const pk = G.packs[0]; P.x = pk.x - 7; P.z = pk.z; D.sim(3);
      // A tough stand-in monster five units away, kept in place so the skills have something to hit.
      const dummy = () => { const e = G.enemies.find(x => !x.deathT); e.x = P.x + 5; e.z = P.z; e.vx = e.vz = 0; e.hp = e.maxHp = 1e6; e.awake = true; ctl.aim = [e.x, e.z]; return e; };
      const run = (e, n) => { for (let i = 0; i < n; i++) { e.x = P.x + 5; e.z = P.z; e.vx = e.vz = 0; P.life = S.maxLife; D.sim(1); } };
      const useSlot = (gem, lvl) => { const g = D.addGem(gem, lvl); D.placeGem(g.id, 'flexA'); return g; };
      const count = () => D.scene.children.length;
      // Flame Totem
      const g = useSlot('totem', 4); out.slotOk = P.bar.flexA === g.id;
      let e = dummy(), hp0 = e.hp; const c0 = count();
      ctl.tap.flexA = true; D.sim(1); out.placed = count() > c0;
      run(e, 60); out.totemDmg = hp0 - e.hp; out.noMile = !S.mile.totem;
      run(e, 250); out.expired = count() <= c0 + 1; // gone after its duration (a stray fx mesh at most)
      g.lvl = 5; D.recalc(); out.mile = !!S.mile.totem;
      P.cd.flexA.cd = 0; ctl.tap.flexA = true; D.sim(1); const c1 = count();
      D.newMap(1); out.clearedTotem = count() < c1;
      // Meteor
      const m = useSlot('meteor', 4); const pk2 = G.packs[0]; P.x = pk2.x - 7; P.z = pk2.z; D.sim(3); e = dummy(); hp0 = e.hp; const nP = G.patches.length;
      ctl.tap.flexA = true; D.sim(1); run(e, 5); out.early = hp0 - e.hp; // the 0.8 s delay: nothing yet
      run(e, 25); out.meteorDmg = hp0 - e.hp; out.patch = G.patches.length > nP;
      m.lvl = 5; D.recalc(); out.mileM = !!S.mile.meteor;
      return out;
    });
    console.log('  totem/meteor:', JSON.stringify(r));
    check(r.slotOk && r.placed, 'totem: casting plants a totem');
    check(r.totemDmg > 0 && r.noMile, `totem: it shoots the nearest monster (${Math.round(r.totemDmg)} damage)`);
    check(r.expired && r.mile, 'totem: it expires, and the level 5 milestone is read');
    check(r.clearedTotem, 'totem: clearing the map removes it');
    check(r.early === 0 && r.meteorDmg > 0 && r.patch && r.mileM, `meteor: lands after the delay (${Math.round(r.early)} early, ${Math.round(r.meteorDmg)} after), leaves burning ground`);
    check(errors.length === 0, `totem/meteor: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- Melee Main gems (src/game/sk/strike.js) and the auto-attack (game/gems.js autoTarget) ----------
  {
    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, S = D.S, G = D.G, ctl = D.ctl, out = {};
      D.start(true); D.placeGem(D.addGem('cleave').id, 'main'); document.getElementById('mShrine').classList.remove('show');
      D.arena({ tier: 1, fight: [], maxT: .1, sock: {} }); // an open floor with no monsters, Ember Cleave in Main
      D.setAutoAtk(false); // scripted swings only, until the auto-attack checks below
      const clear = () => { for (const e of G.enemies) { e.deathT = 1; e.gone = true; } D.sim(1); };
      const foe = (dx, dz, awake = true) => { const e = D.spawnEnemy('zombie', P.x + dx, P.z + dz, null, 0); e.hp = e.maxHp = 1e6; e.spd = 0; e.atkT = 99; e.awake = awake; return e; };
      const swing = (gem, at = [P.x, P.z + 5]) => { P.aimAt = at; D.strike(gem); P.aimAt = null; D.sim(15); };
      const hurt = e => e.hp < e.maxHp;
      // Each gem: hits what's in its shape in front, not behind.
      out.shape = {};
      for (const gem of ['cleave', 'fstrike', 'slam']) {
        clear(); const front = foe(0, 1.5), side = foe(1.6, .3), back = foe(0, -1.8);
        swing(gem); out.shape[gem] = [hurt(front), hurt(side), hurt(back)].map(Number).join('');
      }
      // Frost Strike chills; its level 5 milestone freezes on every 3rd strike.
      clear(); let e = foe(0, 1.5); swing('fstrike'); out.chill = e.chill > 0;
      const g = P.gems.find(x => x.id === P.bar.main); g.gem = 'fstrike'; g.lvl = 5; D.recalc(); P.atkN = 0;
      swing('fstrike'); const f1 = e.freeze > 0; swing('fstrike'); const f2 = e.freeze > 0; swing('fstrike'); out.freeze3 = !f1 && !f2 && e.freeze > 0;
      // The Sword's level 5 milestone: every 3rd swing is a heavy cut (more damage and more stagger). Crits and the spread are pinned.
      { const crit = S.crit, rnd = Math.random; g.gem = 'sword'; g.lvl = 5; D.recalc(); S.crit = 0; Math.random = () => .5; clear();
        const rz = D.spawnEnemy('zombie', P.x, P.z + 1.5, null, 2); rz.awake = true; rz.spd = 0; rz.atkT = 99; rz.hp = rz.maxHp = 5000; rz.aff = []; rz.fireAura = null; P.atkN = 0;
        const cuts = []; for (let i = 0; i < 3; i++) { const h = rz.hp, st = rz.stag; swing('sword'); cuts.push([h - rz.hp, rz.stag - st]); }
        g.lvl = 4; D.recalc(); P.atkN = 2; const h4 = rz.hp; swing('sword'); const l4 = h4 - rz.hp; S.crit = crit; Math.random = rnd;
        const Ms = D.GEMS.sword.mile; out.cut = cuts.map(c => Math.round(c[0])).join(',') + ' · L4 3rd: ' + Math.round(l4);
        out.heavyCut = Math.abs(cuts[2][0] / cuts[0][0] - Ms.mult) < .05 && Math.abs(cuts[1][0] - cuts[0][0]) < 1 && cuts[2][1] > cuts[0][1] * (Ms.stagger - .1) && l4 <= cuts[0][0] + .5 && l4 > cuts[0][0] * .8; g.gem = 'fstrike'; g.lvl = 5; D.recalc(); }
      // Thunder Slam knocks back harder than Cleave.
      clear(); e = foe(0, 1.8); e.hp = e.maxHp = 1e6; const z0 = e.z; P.aimAt = [P.x, P.z + 5]; D.strike('slam'); P.aimAt = null; D.sim(14); out.kbSlam = e.z - z0;
      clear(); e = foe(0, 1.5); const z1 = e.z; P.aimAt = [P.x, P.z + 5]; D.strike('cleave'); P.aimAt = null; D.sim(9); out.kbCleave = e.z - z1;
      // Supports: Brittle marks (more damage taken), Aftershock hits again, Ignite burns.
      g.gem = 'fstrike'; g.lvl = 1; D.recalc(); const sup = id => { const x = D.addGem(id); D.socketGem(x.id, 'main'); return x; };
      clear(); const br = sup('brittle'); e = foe(0, 1.5); swing('fstrike'); out.brittle = e.shock > 0 && e.shockMore === D.SUPPORTS.brittle.taken; D.unsocket('main', 0);
      g.gem = 'slam'; D.recalc(); clear(); sup('aftershock'); e = foe(0, 1.6); P.aimAt = [P.x, P.z + 5]; D.strike('slam'); P.aimAt = null;
      D.sim(12); const h1 = e.maxHp - e.hp; D.sim(20); out.aftershock = h1 > 0 && e.maxHp - e.hp > h1 * 1.2; D.unsocket('main', 0);
      g.gem = 'cleave'; D.recalc(); clear(); sup('ignite'); e = foe(0, 1.5); swing('cleave'); out.ignite = e.burnT > 0; D.unsocket('main', 0); D.recalc();
      // Auto-attack: swings at an awake monster in reach, never at a sleeping one or one out of reach; steering away pauses it; HOLD turns it off.
      const auto = () => { const c = P.castSeq; P.castT = 0; D.sim(20); return P.castSeq - c; };
      clear(); D.setAutoAtk(true); ctl.mx = ctl.mz = 0;
      const sleeper = foe(0, 1.4, false); out.noSleeper = auto() === 0; sleeper.deathT = 1; sleeper.gone = true;
      const far = foe(0, 6); out.noFar = auto() === 0; far.deathT = 1; far.gone = true;
      const near = foe(0, 1.4); out.swings = auto(); out.hitNear = hurt(near);
      ctl.mz = -1; out.awayPaused = auto() === 0; ctl.mz = 1; const toward = auto(); ctl.mz = 0; P.x = 0; P.z = 0; near.x = 0; near.z = 1.4; out.toward = toward > 0;
      D.setAutoAtk(false); out.holdOff = auto() === 0;
      ctl.main = true; ctl.aim = [P.x, P.z + 3]; out.holdSwings = auto() > 0; ctl.main = false; ctl.aim = null; D.setAutoAtk(true);
      out.btn = document.getElementById('bAtk').textContent;
      // Priority: a rare in reach before a nearer normal monster.
      clear(); const n1 = foe(.9, .9), rare = D.spawnEnemy('zombie', P.x - 1.6, P.z, null, 2); rare.awake = true; rare.spd = 0;
      out.rareFirst = D.autoTarget('cleave') === rare;
      return out;
    });
    console.log('  melee:', JSON.stringify(r));
    check(r.shape.cleave === '110' && r.shape.fstrike === '100' && r.shape.slam === '110', `melee: Cleave hits the wide front, Frost Strike a narrow one, Slam a circle ahead; none hit behind (${JSON.stringify(r.shape)})`);
    check(r.chill && r.freeze3, 'melee: Frost Strike chills, and at level 5 every 3rd strike freezes');
    check(r.heavyCut, `melee: at level 5 every 3rd Sword swing is a heavy cut, hitting harder and staggering more (damage ${r.cut})`);
    check(r.kbSlam > r.kbCleave && r.kbCleave >= 0 && r.kbCleave < .6, `melee: Thunder Slam knocks back, Cleave only nudges (${r.kbSlam.toFixed(2)} vs ${r.kbCleave.toFixed(2)})`);
    check(r.brittle && r.aftershock && r.ignite, `melee: Brittle marks, Aftershock hits again, Ignite burns (${r.brittle}, ${r.aftershock}, ${r.ignite})`);
    check(r.noSleeper && r.noFar && r.swings > 0 && r.hitNear, `melee: auto-attack swings at an awake monster in reach, not a sleeping or distant one (${r.swings} swings)`);
    check(r.awayPaused && r.toward, 'melee: steering away by hand pauses the auto-attack; walking toward it keeps swinging');
    check(r.holdOff && r.holdSwings && r.btn === 'ATTACK: AUTO', `melee: ATTACK: HOLD stops the auto-attack and holding the button still swings (${r.btn})`);
    check(r.rareFirst, 'melee: the auto-attack goes for a rare before a nearer normal monster');
    check(errors.length === 0, `melee: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- Raise Skeletons: a support gem; the socketed skill's kills rise (src/game/sk/skeletons.js) ----------
  {
    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, G = D.G, out = {};
      D.start(true); D.placeGem(D.addGem('cleave').id, 'main'); document.getElementById('mShrine').classList.remove('show');
      D.arena({ tier: 1, fight: [], maxT: .1, main: 'cleave', sock: { main: ['raise'] } }); // an open floor, Ember Cleave + Raise Skeletons
      D.setAutoAtk(false); // scripted swings only
      out.socketed = D.S.sk.cleave.raise;
      const sk = () => D.minions().filter(m => !m.deathT).length;
      const R = D.SUPPORTS.raise, chance = R.chance; out.cap = D.skel.cap();
      // Kills by the socketed skill raise skeletons, up to the cap.
      R.chance = 1;
      for (let i = 0; i < 6; i++) { const z = D.spawnEnemy('zombie', P.x, P.z + 1.4, null, 0); z.awake = true; z.hp = 1; P.aimAt = [P.x, P.z + 5]; D.strike('cleave'); P.aimAt = null; D.sim(12); }
      out.raised = sk(); out.capped = out.raised === out.cap;
      // Kills by another skill don't count.
      D.newMap(1); D.arena({ tier: 1, fight: [], maxT: .1, main: 'cleave', sock: { main: ['raise'] } }); D.setAutoAtk(false); D.sim(2);
      const z2 = D.spawnEnemy('zombie', P.x + 2, P.z, null, 0); z2.awake = true; z2.hp = 1; D.sim(1); D.castNova(); D.sim(5); out.otherSkill = !!z2.deathT && sk() === 0;
      // A raised skeleton fights: it kills a zombie on its own, the kill counts for you, and doesn't raise another.
      D.skel.raise(P.x + 1, P.z, 'cleave'); R.chance = 1;
      const k0 = P.kills, z = D.spawnEnemy('zombie', P.x + 6, P.z, null, 0); z.awake = true;
      let t = 0; while (!z.deathT && t < 900) { P.x = -30; P.z = 0; D.sim(10); t += 10; } // stay out of it so only the skeleton fights
      R.chance = chance;
      out.killed = !!z.deathT; out.killT = Math.round(t * .033 * 10) / 10; out.kills = P.kills - k0; out.noChain = sk() === 1;
      out.hurtOne = D.minions().some(m => m.hp < m.maxHp); // it swung at a skeleton before dying
      out.rigged = D.minions().every(m => m.model.rigged === D.chars.ready);
      // Taking the support off the bar: the army crumbles. A new map clears them.
      D.skel.raise(P.x + 1, P.z, 'cleave'); D.unsocket('main', 0); D.sim(5); out.crumbled = sk() === 0;
      D.newMap(1); out.cleared = D.minions().length === 0; D.setAutoAtk(true);
      return out;
    });
    console.log('  skeletons:', JSON.stringify(r));
    check(r.socketed && r.cap === 3 && r.capped, `skeletons: kills by the socketed skill rise as skeletons, up to the cap (${r.raised} of ${r.cap})`);
    check(r.otherSkill, 'skeletons: kills by a skill without the support raise nothing');
    check(r.killed && r.kills === 1 && r.noChain, `skeletons: a skeleton kills a monster on its own, the kill counts for you and raises no more (${r.killT}s)`);
    check(r.hurtOne, 'skeletons: monsters in reach attack the minions');
    check(r.rigged, 'skeletons: minions use the rigged skeleton when characters loaded');
    check(r.crumbled && r.cleared, 'skeletons: they crumble when the support leaves the bar and are cleared with the map');
    check(errors.length === 0, `skeletons: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- No mana; the Surge gauge (data/skills.js SURGE, game/update.js updSurge) ----------
  {
    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, S = D.S, G = D.G, ctl = D.ctl, out = {};
      D.start(true); D.placeGem(D.addGem('cleave').id, 'main'); document.getElementById('mShrine').classList.remove('show');
      out.noMana = P.mana === undefined && S.maxMana === undefined && !D.SK.cleave.cost && !document.getElementById('manaF');
      D.arena({ tier: 1, fight: [], maxT: .1 }); // an open floor with no monsters
      const z = D.spawnEnemy('zombie', P.x + 6, P.z, null, 0); z.hp = z.maxHp = 1e9; z.spd = 0; ctl.aim = [z.x, z.z];
      // Ember Cleave held for 10 s, without and with Surge: no mana means the plain rate never stops, Surge is faster.
      const casts = surge => { P.surge = S.surgeMax; P.spent = false; P.surgeWait = 0; ctl.surge = surge; const c = P.castSeq; ctl.main = true; D.sim(300); ctl.main = false; ctl.surge = false; return P.castSeq - c; };
      out.plain = casts(false); out.surged = casts(true);
      out.drained = Math.round((S.surgeMax - P.surge) * 10) / 10; // about 10 s used
      // Run it dry: spent until it refills to SURGE.restart, and refilling waits SURGE.delay after you stop.
      P.surge = .2; ctl.surge = true; D.sim(15); out.spent = P.spent && P.surge === 0; out.offWhenSpent = P.surgeK === 0 && !ctl.surge;
      ctl.surge = false; D.sim(30); out.waits = P.surge === 0; D.sim(120); out.refills = P.surge > 0;
      while (P.spent && G.gt < 1e4) D.sim(30); out.restartAt = Math.round(P.surge / S.surgeMax * 100) / 100;
      // RIDE: hard riding surges, endurance pace doesn't, easy riding casts slower.
      D.setRide(true); P.surge = S.surgeMax; P.spent = false;
      const pedal = rel => { ctl.effort = { pw: D.ride.ftp * rel, rel, cad: 80 }; D.sim(5); }; // what pollRide writes each frame
      pedal(1.1); out.rideHard = P.surgeK;
      pedal(.7); out.rideEnd = P.surgeK; out.castEnd = P.eff.cast;
      pedal(.3); out.castEasy = P.eff.cast;
      D.setRide(false);
      // Loot: no uniques in the Crypt (tiers 1–5), even with a guardian's boost; they can drop from the next region.
      const rolls = (il, boost) => Array.from({ length: 400 }, () => D.rollItem(il, boost).rar);
      out.cryptUniques = [1, 5].flatMap(t => rolls(t, .6)).filter(r => r === 3).length;
      out.laterUniques = rolls(6, .6).filter(r => r === 3).length;
      return out;
    });
    console.log('  surge:', JSON.stringify(r));
    check(r.noMana, 'surge: there is no mana (no pool, no costs, no orb)');
    check(r.plain >= 11, `surge: held Ember Cleave never runs dry (${r.plain} swings in 10 s)`);
    check(r.surged >= r.plain * 1.25, `surge: surging casts faster (${r.surged} vs ${r.plain})`);
    check(r.drained > 9 && r.drained < 11, `surge: the gauge drains about 1 s per second (${r.drained})`);
    check(r.spent && r.offWhenSpent, 'surge: an empty gauge stops the bonus and switches Surge off (spent)');
    check(r.cryptUniques === 0 && r.laterUniques > 0, `loot: no uniques in the Crypt, they start in the next region (${r.laterUniques} of 400 at tier 6)`);
    check(r.waits && r.refills, 'surge: the gauge refills after a short wait');
    check(r.restartAt >= .29 && r.restartAt < .4, `surge: spent until it refills to about 30% (${r.restartAt})`);
    check(r.rideHard === 1 && r.rideEnd === 0, 'surge: RIDE surges above endurance pace only');
    check(r.castEnd === 1 && r.castEasy < 1, `surge: RIDE casts slower when riding easy (${r.castEasy})`);
    check(errors.length === 0, `surge: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- ARPG in RIDE mode (simulated Zwift Ride + KICKR) ----------
  {
    const { page, errors } = await open('/');
    const r = await page.evaluate(() => {
      const D = window.__dbg, P = D.P, out = {};
      D.setRide(true); D.start(true); D.placeGem(D.addGem('cleave').id, 'main'); document.getElementById('mShrine').classList.remove('show');
      // Not pedalling: the hero must not move even with the D-pad held.
      D.ride.pw = 0; D.ride.held.right = true; const x0 = P.x; D.sim(60); out.stillAt0W = Math.abs(P.x - x0) < .01;
      D.ride.held.right = false;
      // Pedalling at ~80% FTP with autopilot on: the hero walks into packs and the auto-attack clears them, no buttons.
      D.ride.pw = 200; D.ctl.auto = true; D.setAutoAtk(true);
      // Measure the path walked, not distance from the start: the autopilot can loop back toward the entrance.
      let walked = 0, lx = P.x, lz = P.z;
      for (let i = 0; i < 150; i++) {
        P.life = Math.max(P.life, 60);
        for (let k = 0; k < 15; k++) { D.sim(1); const step = Math.hypot(P.x - lx, P.z - lz); if (step < 1) walked += step; /* skip respawn and dash jumps */ lx = P.x; lz = P.z; }
      }
      out.kills = P.kills; out.travelled = walked;
      D.setRide(false);
      return out;
    });
    console.log('  ride:', JSON.stringify(r));
    check(r.stillAt0W, 'ride: hero stands still at 0 W');
    check(r.travelled > 10, `ride: autopilot moves the hero (${r.travelled.toFixed(1)} units walked)`);
    check(r.kills >= 10, `ride: autopilot + auto-attack clears monsters (${r.kills} kills)`);
    check(errors.length === 0, `ride: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }

  // ---------- Pedal demo ----------
  {
    const { page, errors } = await open('/pedal/');
    for (const [mode, name] of [[1, 'easy day'], [2, 'good day']]) {
      // 12 simulated minutes in 50 ms ticks
      const r = await page.evaluate(m => {
        const d = window.__dbg; d.start(m); d.sim(12 * 60 * 20);
        const met = d.metrics();
        return { floor: d.floor(), rooms: d.ride.rooms, kills: d.ride.kills, kj: d.ride.kj, t: d.ride.t, np: met.np, tss: met.tss, gold: d.S.gold, boons: d.hero.boons.length };
      }, mode);
      console.log(`  pedal ${name}:`, JSON.stringify({ ...r, kj: Math.round(r.kj), np: Math.round(r.np), tss: Math.round(r.tss) }));
      check(Math.abs(r.t - 720) < 1, `pedal ${name}: ride clock advanced 12 min`);
      check(r.kills > 10, `pedal ${name}: hero fought (${r.kills} kills)`);
      check(r.rooms >= 3, `pedal ${name}: hero cleared rooms (${r.rooms})`);
      check(r.kj > 50, `pedal ${name}: kilojoules banked (${Math.round(r.kj)})`);
    }
    check(errors.length === 0, `pedal: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }
  // ---------- Style tests (/style/): each art style builds and draws without page errors ----------
  for (const sid of ['golem', 'neon', 'voxel', 'diorama', 'paper']) {
    const { page, errors } = await open(`/style/?s=${sid}&t=4`);
    const ok = await page.waitForFunction(() => window.__styleReady, { timeout: 30000 }).then(() => true, () => false);
    check(ok && errors.length === 0, `style ${sid}: draws with no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
    if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT.replace(/\.png$/, `-style-${sid}.png`) });
    await page.close();
  }
  // ---------- World tests (/worlds/): each world generates, rides on (never stalls, stays on its line) and draws without page errors ----------
  for (const wid of ['stag', 'wolf', 'lantern', 'seeds', 'flock', 'ship']) {
    const { page, errors } = await open(`/worlds/?w=${wid}&t=40${wid === 'stag' || wid === 'wolf' ? '&grow=3000' : ''}`);
    const ok = await page.waitForFunction(() => window.__worldsReady, { timeout: 30000 }).then(() => true, () => false);
    const r = ok ? await page.evaluate(() => ({ dist: window.__worlds.rider.dist, chunks: window.__worlds.chunks(), y: window.__worlds.rider.y })) : { dist: 0, chunks: 0, y: NaN };
    check(ok && errors.length === 0, `worlds ${wid}: draws with no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
    check(r.dist > 150 && r.chunks >= 10 && Number.isFinite(r.y), `worlds ${wid}: rides on through generated ground (${r.dist.toFixed(0)} m in 40 s, ${r.chunks} strips)`);
    if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT.replace(/\.png$/, `-worlds-${wid}.png`) });
    await page.close();
  }
  { // the nature kit and the kit wolf load from public/models/ and replace the shapes made in code
    const { page, errors } = await open('/worlds/?w=wolf&kit=kit&wolf=kit&t=20');
    const ok = await page.waitForFunction(() => window.__worldsReady, { timeout: 30000 }).then(() => true, () => false);
    const r = ok ? await page.evaluate(() => ({ kit: Object.keys(window.__worlds.world.kinds).filter(k => k.includes('#')).length, wolf: !!window.__worlds.world.lamp.obj && window.__worlds.chunkList().length })) : {};
    check(ok && errors.length === 0 && r.kit > 20, `worlds kit: the nature kit loads and scatters (${r.kit} model parts)${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
    if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT.replace(/\.png$/, '-worlds-kit.png') });
    await page.close();
  }
  // ---------- Movement demos (/motion/): the autopilot keeps diving through the pack without hugging walls or circling ----------
  for (const did of ['cell', 'ship']) {
    const { page, errors } = await open(`/motion/?d=${did}&pause=1`);
    const r = await page.evaluate(() => { window.__motion.sim(60); return window.__motion.stats(); });
    check(r.kills > 100 && r.passes > 30, `motion ${did}: the autopilot keeps hitting the pack (${r.kills} kills, ${r.passes} passes in 60 s)`);
    check(r.wall <= 3 && r.stalls <= 6, `motion ${did}: no wall-hugging or circling (wall ${r.wall}, stalls ${r.stalls})`);
    check(errors.length === 0, `motion ${did}: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
    if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT.replace(/\.png$/, `-motion-${did}.png`) });
    await page.close();
  }
  // ---------- Spark movement sandbox (/spark/): effort is the only thrust, so harder riding clears more ----------
  {
    const run = async (qs) => { const { page, errors } = await open(`/spark/?${qs}&pause=1`); const r = await page.evaluate(() => { window.__spark.sim(120); return window.__spark.stats(); }); await page.close(); return { ...r, errors }; };
    const easy = await run('eff=0.25'), steady = await run('ride=steady'), ints = await run('ride=intervals');
    const kpm = r => Math.round(r.kills / r.t * 60);
    console.log(`  spark kills/min: easy ${kpm(easy)}, steady ${kpm(steady)}, intervals ${kpm(ints)}; wall ${steady.wall}, stalls ${steady.stalls}`);
    check(kpm(steady) > kpm(easy) * 1.1, `spark: riding harder clears more (steady ${kpm(steady)} vs easy ${kpm(easy)} kills/min)`);
    check(kpm(steady) > 40 && kpm(ints) > 40, `spark: steady riding and intervals both keep clearing packs`);
    check(steady.wall + ints.wall <= 2 && steady.stalls + ints.stalls <= 4, `spark: no wall-hugging or circling (wall ${steady.wall + ints.wall}, stalls ${steady.stalls + ints.stalls})`);
    check(easy.errors.length + steady.errors.length + ints.errors.length === 0, 'spark: no page errors');
  }
  // ---------- Look test (/look/): the hunter-seeker keeps on top of the nests' waves, and power x effort clears faster ----------
  {
    const runs = {};
    for (const qs of ['pow=0.6&eff=0.3', 'pow=1.5&eff=0.8', 'ride=rolling&surge=1']) {
      const { page, errors } = await open(`/look/?${qs}&pause=1`);
      const r = runs[qs] = await page.evaluate(() => { window.__look.sim(150); return window.__look.stats(); });
      check(r.kills > 150 && r.stalls <= (qs.startsWith('pow=0.6') ? 14 : 8), `look ${qs}: the hero keeps clearing (${r.kills} kills, ${r.stalls} stalls in 150 s)`);
      check(r.wall < 300, `look ${qs}: doesn't stick to the walls (${r.wall} frames at the edge)`);
      check(r.engaged / r.t > .1, `look ${qs}: spends its time in the packs, not looping through empty space (${(r.engaged / r.t * 100).toFixed(0)}% in contact range)`);
      check(errors.length === 0, `look ${qs}: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
      if (process.env.SCREENSHOT && qs.startsWith('ride')) await page.screenshot({ path: process.env.SCREENSHOT.replace(/\.png$/, `-look.png`) });
      await page.close();
    }
    const weak = runs['pow=0.6&eff=0.3'], strong = runs['pow=1.5&eff=0.8'], ride = runs['ride=rolling&surge=1'];
    check(strong.times.length > weak.times.length && strong.avgPressure < weak.avgPressure, `look: power x effort clears faster (sectors ${weak.times.length} -> ${strong.times.length}, pressure ${weak.avgPressure.toFixed(2)} -> ${strong.avgPressure.toFixed(2)})`);
    check(ride.climbs >= 1 && ride.sprints >= 1, `look: the rolling ride sets off climbs and sprints (${ride.climbs}, ${ride.sprints})`);
  }
  // ---------- Terrain test (/terrain/): power is thrust, mobs are gradient; courses keep easy rides easy ----------
  {
    const runs = {};
    for (const qs of ['course=easy&ride=easy', 'course=rolling&ride=steady', 'course=rolling&eff=0.3', 'course=punchy&ride=responsive']) {
      const { page, errors } = await open(`/terrain/?${qs}&pause=1`);
      const r = runs[qs] = await page.evaluate(() => { window.__terrain.sim(150); return window.__terrain.stats(); });
      check(r.stalls <= 2 && r.wall < 300, `terrain ${qs}: no circling or wall-hugging (${r.stalls} stalls, ${r.wall} frames at the edge)`);
      check(r.engaged / r.t > .1 && r.descents >= 5, `terrain ${qs}: rides into groups and down the far side (${(r.engaged / r.t * 100).toFixed(0)}% in contact, ${r.descents} descents)`);
      check(errors.length === 0, `terrain ${qs}: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
      if (process.env.SCREENSHOT && qs.startsWith('course=punchy')) await page.screenshot({ path: process.env.SCREENSHOT.replace(/\.png$/, `-terrain.png`) });
      await page.close();
    }
    const easy = runs['course=easy&ride=easy'], steady = runs['course=rolling&ride=steady'], weak = runs['course=rolling&eff=0.3'], punchy = runs['course=punchy&ride=responsive'];
    check(easy.gradeMax <= .0301 && easy.avgPressure < .7, `terrain: the easy course stays easy (gradient up to ${(easy.gradeMax * 100).toFixed(1)}%, pressure ${easy.avgPressure.toFixed(2)} on an easy ride)`);
    check(steady.avgSpeed > weak.avgSpeed * 1.3 && steady.avgPressure < weak.avgPressure, `terrain: more power, more speed and on top of the spawns (speed ${weak.avgSpeed.toFixed(1)} -> ${steady.avgSpeed.toFixed(1)}, pressure ${weak.avgPressure.toFixed(2)} -> ${steady.avgPressure.toFixed(2)})`);
    check(punchy.gradeMax > .06 && steady.gradeMax <= .0601, `terrain: courses cap the gradient (rolling ${(steady.gradeMax * 100).toFixed(1)}%, punchy ${(punchy.gradeMax * 100).toFixed(1)}%)`);
    // practice fields: fixed layouts that respawn, and the track overlay records the path, hits and near misses
    for (const fld of ['line', 'ring', 'scatter', 'clump']) {
      const { page, errors } = await open(`/terrain/?course=field_${fld}&ride=steady&track=1&pause=1`);
      const r = await page.evaluate(() => { window.__terrain.sim(60); const T = window.__terrain.track; return { ...window.__terrain.stats(), path: T.path.length, hits: T.hits.length }; });
      await page.evaluate(() => new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)))); // the overlay draws
      check(r.kills > 30 && r.stalls <= 1 && r.path > 150 && r.hits > 0 && errors.length === 0, `terrain field ${fld}: the flyer keeps hitting a fixed layout that respawns, and the track records it (${r.kills} kills, ${r.nearMiss} near misses, ${r.stalls} stalls in 60 s)${errors.length ? ': ' + errors[0] : ''}`);
      await page.close();
    }
    check(steady.avgPressure < .7 && punchy.avgPressure < .8, `terrain: a steady or responsive rider keeps on top (pressure ${steady.avgPressure.toFixed(2)}, ${punchy.avgPressure.toFixed(2)})`);
  }

  // ---------- Boss fight (/boss/): holding the interval breaks the shield and hurts the boss; easy riding doesn't ----------
  for (const qs of ['eff=0.9', 'eff=0.4']) {
    const { page, errors } = await open(`/boss/?${qs}&pause=1`);
    const r = await page.evaluate(() => { window.__boss.sim(90); return window.__boss.stats(); });
    if (qs === 'eff=0.9') check(r.breaks >= 1 && r.hp < .9, `boss ${qs}: the interval breaks the shield and the boss takes damage (${r.breaks} breaks, ${Math.round(r.hp * 100)}% left)`);
    else check(r.breaks === 0 && r.hp === 1, `boss ${qs}: easy riding doesn't break the shield (${r.breaks} breaks)`);
    check(errors.length === 0, `boss ${qs}: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
    if (process.env.SCREENSHOT && qs === 'eff=0.9') await page.screenshot({ path: process.env.SCREENSHOT.replace(/\.png$/, `-boss.png`) });
    await page.close();
  }

  // ---------- Asset gallery ----------
  {
    const { page, errors } = await open('/gallery/');
    await page.waitForFunction(() => window.__gal.ready() || /Failed/.test(document.getElementById('status').textContent), { timeout: 30000 });
    const shots = [];
    const view = async (name) => {
      await page.waitForFunction(() => window.__gal.ready(), { timeout: 30000 });
      const r = await page.evaluate(() => ({ ...window.__gal.onStage(), label: window.__gal.shown.name }));
      if (process.env.SCREENSHOT) { await new Promise(r => setTimeout(r, 400)); const f = process.env.SCREENSHOT.replace(/\.png$/, `-gallery-${name}.png`); await page.screenshot({ path: f }); shots.push(f); }
      return r;
    };
    const idx = await page.evaluate(() => window.__gal.idx());
    const res = {};
    res.first = await view('character');
    // Every character on the other animation set, then an attack clip.
    let charsOk = 0;
    for (let i = 0; i < idx.chars.length; i++) { await page.evaluate(i => window.__gal.act('char', i), i); const r = await view('c' + i).catch(() => null); if (r && r.meshes > 0 && r.playing) charsOk++; }
    await page.evaluate(() => window.__gal.act('char', 0));
    await page.evaluate(() => window.__gal.act('set', 'adventurers'));
    await page.evaluate(() => window.__gal.act('clip', '2H_Melee_Attack_Spin'));
    res.adv = await view('attack');
    await page.evaluate(() => window.__gal.act('set', 'anim11'));
    await page.evaluate(() => window.__gal.act('clip', 'Ranged_Magic_Spellcasting'));
    res.a11 = await view('anim11');
    let packsOk = 0;
    for (const p of idx.packs) { await page.evaluate(id => window.__gal.act('tab', id), p.id); const r = await view(p.id); if (r.top === p.items.length && r.meshes > 0) packsOk++; else console.log('  pack', p.id, JSON.stringify(r), p.items.length); }
    console.log('  gallery:', JSON.stringify({ chars: idx.chars.length, packs: idx.packs.map(p => p.id + ':' + p.items.length), charsOk, packsOk, adv: res.adv.label, a11: res.a11.label }), shots.length ? 'shots: ' + shots.join(' ') : '');
    check(res.first.meshes > 0 && res.first.playing, 'gallery: first character shows and animates');
    check(charsOk === idx.chars.length, `gallery: all characters load (${charsOk}/${idx.chars.length})`);
    check(/2H Melee Attack Spin|2H_Melee_Attack_Spin/.test(res.adv.label) && res.adv.playing, 'gallery: switching animation set and clip plays it');
    check(/Ranged_Magic_Spellcasting/.test(res.a11.label) && res.a11.playing, 'gallery: Animations 1.1 clips play on the KayKit characters');
    check(packsOk === idx.packs.length, `gallery: every model pack shows all its models (${packsOk}/${idx.packs.length})`);
    check(errors.length === 0, `gallery: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  }
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exit(failed ? 1 : 0);
