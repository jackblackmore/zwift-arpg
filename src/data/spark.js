// The spark movement sandbox (/spark/). Effort is the only source of speed; turns and hits spend it.
// Speed follows a bike-like model: accel = thrust * power / speed - drag * speed, so steady speed grows with the
// square root of power, and the gap shows most coming out of turns (low speed, where power counts most).
export const SPARK = {
  power: { base: .15, perEffort: 1.1 },      // power = base + effort * perEffort (effort 0..1 from the slider or ride)
  thrust: 278, drag: .25, minSpeed: 6,        // steady speed about 30 at effort 0.6, 37 at 1.0, 23 at 0.2
  turnRate: 2.6,                              // fastest turn, radians a second: loops grow with speed but a lap takes about the same time
  tightness: .9,                              // share of that the autopilot's loops use (tighter loops scrub more speed)
  slowTurn: 1.2,                              // turning gets tighter as it slows (up to this many times the turn rate near minimum speed)
  brake: 8,                                   // speed shed per second going into a big turn, at speed 30 (scales with speed); then whip out on power
  slip: 9,                                    // how fast the direction of travel catches up with where the spark points (lower = more slide)
  turnCost: 1,                                // speed scrubbed while turning, per (turn rate x speed)
  hitCost: .6, eliteCost: 8,                  // speed lost per grunt / elite hit
  dmgPerSpeed: 1 / 12,                        // damage per hit = speed / 12 (a grunt has 2 life: one hit at speed 24+, two below)
  hitR: .8, hitRPerSpeed: .035,               // the spark's wake: wider when faster (2.0 at speed 34, 1.3 at 15)
  overshoot: { base: 6, perSpeed: .5 },        // how far past the pack it carries on before turning back
  corridor: 1.6,                              // half-width of a dive line when choosing the line that hits most
};
export const SPARK_WORLD = { size: 200, packs: 22, pack: [8, 20], eliteChance: .5, eliteHp: 10, gruntHp: 2, packR: 4.5, aggroR: 12, aggroSpeed: 2.5 };
export const SPARK_RIDES = { steady: [[1, .6]], intervals: [[30, .5], [10, 1]], jump: { add: .4, time: 6 } };
