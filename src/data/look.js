// The look test (/look/): numbers for the hero's movement and the fight. "Brisk floor": easy riding still moves fast;
// effort mostly adds intensity (tighter turns, a wider trail, lightning, more damage) rather than being slow vs fast.
export const LOOK = {
  speed: { base: 18, perEffort: 8, minShare: .7 },  // top speed = base + effort * perEffort; never below minShare of it
  steer: { base: 40, perEffort: 25 },                // how hard it can pull towards its target (higher = tighter swoops)
  surge: { speedMul: 1.15, pullR: 8, pull: 10, arcEvery: .15, arcR: 6 },
  dash: { mul: 2.2, time: .35, cd: 2.5 },
  hit: { r: .8, perEffort: .4, fastSpeed: 22 },      // hit radius; hits above fastSpeed do 2 damage
  chain: { effort: .75, n: 2, r: 6 },                // at this effort or more, each hit arcs lightning to n more enemies
  retarget: 3,                                       // seconds without a hit before it picks a new target
  hp: { tetra: 1, octa: 1, cube: 4 },
  wave: { alive: 45, pack: [6, 10] },
  cleanse: { r: 5, amount: .35 },                    // each kill clears the corruption around it
};
