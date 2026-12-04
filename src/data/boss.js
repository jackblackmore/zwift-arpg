// Boss fight test (/boss/): a graphics push. One interval boss, The Firewall, in a wireframe shield.
// Each phase starts with the shield up: hold the interval's effort to break it, then the hero's arcs and dives hurt the boss
// until it reaches the next phase, when the shield reforms with a harder interval.
export const BOSS = {
  hp: 6000,
  phases: [
    { at: 1, target: .7, hold: 20, label: 'THRESHOLD EFFORT' },
    { at: .66, target: .82, hold: 25, label: 'VO2 MAX EFFORT' },
    { at: .33, target: .92, hold: 12, label: 'ANAEROBIC SPRINT' },
  ],
  holdDecay: .5, // seconds of the hold lost per second below the target
  shieldRegrow: 1.6, // seconds for the shield to reform
  respawn: 8, // seconds after the kill before the boss comes back
  hero: { speed: 9, speedPerEffort: 9, rUp: 13.5, wobbleUp: 3.5, rDown: 9, wobbleDown: 6, dash: { mul: 2.6, time: .45, cd: 3 } },
  // the hero grows: more power, more arcs at once, a bigger corona, more rings
  stages: [null, { power: 1, arcs: 1, spikes: 40, rings: 1 }, { power: 1.5, arcs: 2, spikes: 75, rings: 2 }, { power: 2.2, arcs: 3, spikes: 120, rings: 3 }],
  arc: { rate: 3, perEffort: 1.2, dmg: 5, effortBase: .6, effortMul: .8, range: 12, dive: 30, diveR: 3, diveCd: 1 },
  surge: { time: 6, fill: 25, rate: 3, dmg: 2 }, // fill: seconds at full effort to fill the gauge
  combo: { per: .05, max: 5, decay: 1.5 }, // the score multiplier grows with each hit and drops after `decay` s without one
  crystals: { n: 6, r: 10.5, hp: 30, regrow: 8, fireEvery: [3, 6], orbSpeed: 12, orbR: .9 },
  laser: { every: [6, 9], warn: .9, sweep: 1.6, hitR: 1.1, span: 9 },
  hitStun: .5,
};
// scripted rides: [seconds, effort] repeated
export const BOSS_RIDES = { intervals: [[20, .6], [30, .88], [15, .55], [20, .95], [20, .6]] };
