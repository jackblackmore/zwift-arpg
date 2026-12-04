// The look test (/look/), v2: a hunter-seeker hero keeping on top of the mobs that corruption nests keep spawning.
// Clear speed = effort x hero power (level, gear, skills), against the sector's toughness. There is no health: falling
// behind lets pressure build, and a sector overrun for long makes its nests grow extra waves (a slower clear, never a death).
export const LOOK = {
  hunt: { speed: 18, speedPerEffort: 8, steer: 40, steerPerEffort: 22, minShare: .45, retarget: 2.5 },
  // targets are packs: mobs within r of each other, scored by weight^weightPow / (distance + distAdd), a bonus for ahead; an open nest counts as nestW
  pack: { r: 5, weightPow: 1.15, distAdd: 6, ahead: .5, nestW: 8 },
  // after going through a pack's middle the hero carries straight on for a moment, then swings back wide
  pass: { r: 2.5, near: 6, carry: .25 },
  hit: { r: 1.1, perEffort: .5, dmg: 2, effortBase: .6, effortMul: .8, fastSpeed: 20, fastMul: 1.5 }, // dmg x power x (effortBase + effort x effortMul)
  chain: { effort: .75, n: 2, r: 6 },               // at this effort or more (or in a sprint), each hit arcs lightning to n more
  surge: { speedMul: 1.15, pullR: 8, pull: 10, arcEvery: .15, arcR: 6 },
  dash: { mul: 2.2, time: .35, cd: 2.5 },
  mobs: { tetra: { hp: 2, w: 1 }, octa: { hp: 2, w: 1 }, cube: { hp: 8, w: 3 } }, // hp before sector toughness; w = weight on the pressure meter
  toughPerSector: .35,                               // each sector after the first: mobs and nests this much tougher
  nests: { n: 3, waves: 6, every: 6, pack: [5, 8], hp: 14, cube: .4 },
  pressure: { cap: 40, overrunEvery: 6, overrunWaves: 1, maxExtra: 3 }, // at cap, spawning pauses and every 6 s each nest grows a wave
  // ride events, spotted against a rolling average of effort (a short one for the demo; a real ride would use minutes)
  events: {
    baseline: 40,                                    // seconds for the rolling average
    climb: { over: .12, min: .5, detect: 8, hold: 30, grace: 3, dmgMul: 1.4, waves: 2, purgeR: 10, ridge: 3 },
    sprint: { jump: .25, over: .25, time: 8, burstAfter: 6, speedMul: 1.35, burstR: 9 },
  },
};
export const LOOK_RIDES = { steady: [[1, .6]], rolling: [[50, .55], [35, .8], [30, .55], [9, 1], [30, .55]] };
