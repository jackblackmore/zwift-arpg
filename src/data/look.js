// The look test (/look/), v4.2: a hunter-seeker hero keeping on top of the mobs that corruption nests keep spawning.
// Clear speed = effort x hero power (level, gear, skills), against the sector's toughness. There is no health: falling
// behind lets pressure build, and a sector overrun for long makes its nests grow extra waves (a slower clear, never a death).
export const LOOK = {
  ftp: 250, relPerEffort: 1.3,                       // effort 0..1 as a share of FTP (1 = 130%); watts = ftp x rel
  // smooth steering: the heading turns towards the target at up to `turn` radians per second, a gentle weave. Each pack is a pass: dive
  // at its middle, and once within passR of it (or past the closest point inside skipR, after closing in) hold the heading for `through`
  // metres so the pass carries out the far side, then pick the next pack (often the same one again, after a hairpin)
  hunt: { speed: 18, speedPerEffort: 8, turn: 2.4, turnPerEffort: 1.6, passR: 1.5, skipR: 5, through: 4, weave: .3, wall: 13, retarget: 3,
    // brake into turns: a target more than `from` radians off the nose starts braking, fully (to min x speed) at `full`; the turn rate
    // rises as speed drops, so hard turns are tight hairpins. decel and accel in m/s per s
    brake: { from: .6, full: 2, min: .4, decel: 50, accel: 22 } }, // retarget: a stall is this many s without a hit while not closing in,
  // lightning, only while Surging (to be tied to power later): every `every` s it strikes the n nearest targets in range (range + rangePerEffort x effort), for dmg x the hit damage
  arc: { range: 5, rangePerEffort: 5, every: .5, n: 2, dmg: .5 },
  // Flow: riding steadily in the lo-hi share of FTP builds a damage multiplier up to max; it fades outside the band
  flow: { lo: .5, hi: .85, build: .04, decay: .1, max: 1.6 },
  // Capacitor: riding above `at` x FTP charges it (faster the harder); it drains slowly after, and while above `on` the
  // Surge lightning is overcharged (faster, one more target, harder)
  cap: { at: .9, charge: 1.2, drain: .05, on: .2, rateMul: 1.8, extraN: 1, dmgMul: 1.3 },
  // targets are packs: mobs within r of each other, scored by weight^weightPow / (distance + distAdd), a bonus for ahead; an open nest counts as nestW
  pack: { r: 5, weightPow: 1.15, distAdd: 3, ahead: 0, nestW: 8 },
  hit: { r: 1.1, perEffort: .5, dmg: 2, effortBase: .6, effortMul: .8, fastSpeed: 20, fastMul: 1.5 }, // dmg x power x (effortBase + effort x effortMul)
  chain: { effort: .75, n: 2, r: 6 },               // while Surging at this effort or more (or in a sprint), each hit arcs lightning to n more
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
