// The prototype's level: a straight line of rooms and corridors running away from the camera (toward −z), built from the
// KayKit dungeon pieces (world/dungeon.js loads them), or plain boxes when they haven't loaded.
import * as T from 'three';
import { dun } from '../world/dungeon.js';
import { DUNGEON } from '../data/graphics.js';
import { groundTex } from '../render/assets.js';

const S = DUNGEON.scale, CELL = 4 * S;     // one floor tile
const RW = 4, RL = 7, CW = 1, CL = 3;      // room half-width and length, corridor half-width and length (cells)
export const LV = { cell: CELL, rooms: [], floor: new Set(), group: null };

const key = (i, j) => i + ',' + j;
const isFloor = (i, j) => LV.floor.has(key(i, j));
export const cellOf = v => Math.round(v / CELL);
// World position of a cell centre: column i → x, row j → z (rows run away from the camera).
const wx = i => i * CELL, wz = j => -j * CELL;
export function walkable(x, z, r = .45) {
  for (const [dx, dz] of [[r, r], [-r, r], [r, -r], [-r, -r]]) if (!isFloor(cellOf(x + dx), Math.round(-(z + dz) / CELL))) return false;
  return true;
}

// Lays out `n` rooms. Each room: { x0, x1, z0 (near edge), z1 (far edge), cx, cz, near: door spot, far: door spot }.
export function layout(n) {
  LV.floor.clear(); LV.rooms = [];
  const add = (i0, i1, j0, j1) => { for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) LV.floor.add(key(i, j)); };
  let j = 0;
  add(-CW, CW, j, j + CL - 1); j += CL;
  for (let k = 0; k < n; k++) {
    add(-RW, RW, j, j + RL - 1);
    const zNear = wz(j) + CELL / 2, zFar = wz(j + RL - 1) - CELL / 2;
    LV.rooms.push({ x0: wx(-RW) - CELL / 2, x1: wx(RW) + CELL / 2, z0: zNear, z1: zFar, cx: 0, cz: (zNear + zFar) / 2,
      near: { x: 0, z: zNear + CELL * .6 }, far: { x: 0, z: zFar - CELL * .6 } });
    j += RL;
    add(-CW, CW, j, j + CL - 1); j += CL;
  }
  LV.start = { x: 0, z: wz(1) };
  LV.exit = { x: 0, z: wz(j - 1) };
}
export const inRoom = (R, x, z, m = 0) => x > R.x0 + m && x < R.x1 - m && z < R.z0 - m && z > R.z1 + m;

// Instanced placement of dungeon pieces (the same scheme as world/dungeon.js).
function batch() {
  const placed = new Map();
  return {
    add(name, x, z, rot = 0, s = S, y = 0) {
      const t = dun.tpl[name]; if (!t) return;
      if (y === 'floor') y = -t.minY * s;
      const m = new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), rot), new T.Vector3(s, s, s));
      if (!placed.has(name)) placed.set(name, []); placed.get(name).push(m);
    },
    flush(group, tint = 1) {
      const M = new T.Matrix4();
      for (const [name, list] of placed) for (const part of dun.tpl[name].parts) {
        let mat = part.mat; if (tint !== 1) { mat = mat.clone(); mat.color.multiplyScalar(tint); }
        const im = new T.InstancedMesh(part.geo, mat, list.length);
        list.forEach((m, i) => im.setMatrixAt(i, M.multiplyMatrices(m, part.m)));
        im.receiveShadow = true; im.frustumCulled = false; group.add(im);
      }
    },
  };
}

// Builds the level's meshes into a new group (replacing the last one).
export function buildLevel(scene) {
  if (LV.group) scene.remove(LV.group);
  const g = LV.group = new T.Group(); scene.add(g);
  const cells = [...LV.floor].map(k => k.split(',').map(Number));
  if (dun.ready) {
    const floor = batch(), solid = batch();
    for (const [i, j] of cells) {
      const x = wx(i), z = wz(j), half = CELL / 2;
      floor.add('floor_tile_large', x, z, ((i * 7 + j * 3) % 4) * Math.PI / 2);
      if (!isFloor(i, j + 1)) solid.add((i + j) % 5 ? 'wall' : 'wall_pillar', x, z - half - .5 * S, 0);
      if (!isFloor(i - 1, j)) solid.add((i * 3 + j) % 6 ? 'wall' : 'wall_cracked', x - half - .5 * S, z, Math.PI / 2);
      if (!isFloor(i + 1, j)) solid.add((i + j * 5) % 7 ? 'wall' : 'wall_arched', x + half + .5 * S, z, -Math.PI / 2);
      if (!isFloor(i, j - 1)) solid.add('barrier_column', x, z + half + .35 * S, Math.PI, S, 'floor');
    }
    floor.flush(g, DUNGEON.floor); solid.flush(g);
  } else {
    const fm = new T.MeshLambertMaterial({ map: groundTex, color: 0x6a5a4a }), wm = new T.MeshLambertMaterial({ color: 0x3a3028 });
    const fg = new T.PlaneGeometry(CELL, CELL), wg = new T.BoxGeometry(1, 3, 1);
    for (const [i, j] of cells) {
      const f = new T.Mesh(fg, fm); f.rotation.x = -Math.PI / 2; f.position.set(wx(i), 0, wz(j)); g.add(f);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1]]) if (!isFloor(i + di, j + dj)) {
        const w = new T.Mesh(wg, wm); w.position.set(wx(i) + di * CELL / 2, 1.5, wz(j) - dj * CELL / 2); w.scale.set(dj ? CELL : .6, 1, di ? CELL : .6); g.add(w);
      }
    }
  }
  return g;
}
