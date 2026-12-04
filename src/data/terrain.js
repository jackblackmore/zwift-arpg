// The terrain test (/terrain/): power is thrust and mobs are gradient. The rider chooses the effort; the game sets how hard the world
// pushes back (dynamic resistance on a smart trainer, shown as a gradient). Carry speed into a group, punch through, glide down the far
// side and line up the next. Courses set the ride's character, from an easy spin to punchy, so easy rides are always an option.
export const TERRAIN = {
  ftp: 250, relPerEffort: 1.3,                       // effort 0..1 as a share of FTP (1 = 130%); watts = ftp x rel
  // speed, bike-like: accel = thrust x effort / speed - drag x speed - climb x gradient. Coasting (effort 0) glides and slowly sheds speed;
  // steady speed is about 14 at effort 0.3, 20 at 0.6, 26 at 1.0, and a 6% group roughly halves it unless you push
  bike: { thrust: 165, drag: .25, climb: 120, minSpeed: 5, maxSpeed: 40, hitCost: .4 },
  // the gradient: the weight of mobs within r of a point `ahead` metres in front, x perWeight, capped by the course; it changes at most
  // `rate` per second (no lurches). Breaking through a group (over `crest` for minClimb s, then clear) gives a descent: `descent` grade
  // for 1 s + descentPerClimb x the time spent climbing, up to descentTime
  grade: { r: 4.5, ahead: 2.5, perWeight: .012, rate: .05, crest: .015, minClimb: .6, descent: -.04, descentPerClimb: .8, descentTime: 3.5 },
  // the autopilot only steers (the rider sets the speed): the heading turns at `turn` rad/s (up to slowTurn x when slower than refSpeed),
  // so loops grow with speed; turning scrubs speed (turnCost). Each pack is a pass: dive at its middle (leading a moving one), and once
  // within passR (or past the closest point inside skipR) carry on `through` metres, then pick again
  steer: { turn: 2.4, slowTurn: 1.6, refSpeed: 18, turnCost: .06, passR: 2, skipR: 6, through: 6, distAdd: 6, packR: 5, weightPow: 1.15, lead: .6, weave: .2, wall: 12,
    // a mob within r ahead and within `angle` rad of the nose is steered at directly (nearest the nose first). If it has neighbours within
    // tight.r, the aim moves towards their middle: by `pull` x (neighbours - 1) / (full - 1), at most `pull` (so a tight group is dived through)
    magnet: { r: 9, angle: .6, perDist: .03, tight: { r: 3.5, full: 6, pull: .85 } } },
  hit: { r: 1.2, perSpeed: 1 / 10, cd: .3, scatterR: 4 },   // contact damage = speed x perSpeed x hero power x Flow (a drift mob has 1.5 life: one hit at speed 15+)
  // formations: drifts are loose and slow (flat road); shoals are tight schools that roam, scatter when hit and regroup (punchy kickers)
  drift: { n: [7, 11], r: 9, speed: 1.2, hp: 1.5, w: 1 },
  shoal: { n: [10, 15], r: 2.4, speed: 5, wander: .5, hp: 2, w: 1, scatter: 9, regroup: 2.5 },
  pressure: { cap: 60 },                             // weight alive; at the cap spawning holds and the map turns red
  surge: { arcEvery: .15, arcR: 6, dmg: .5, pullR: 8, pull: 10 }, // lightning only while Surging
  flow: { lo: .5, hi: .85, build: .04, decay: .1, max: 1.6 },     // riding steadily in the lo-hi share of FTP builds a damage multiplier; above it holds (pushing into a group doesn't cost it), below it fades
};
// courses: what comes in (kind, every s) and the steepest gradient. Easy rides stay easy: drifts only, 3% at most
export const COURSES = {
  easy: { name: 'EASY SPIN', maxGrade: .03, spawn: [['drift', 11]] },
  rolling: { name: 'ROLLING', maxGrade: .06, spawn: [['drift', 15], ['shoal', 18]] },
  punchy: { name: 'PUNCHY', maxGrade: .09, spawn: [['shoal', 12], ['drift', 22]] },
  // practice fields (see FIELDS): fixed layouts, no spawning, for judging the flyer on its own
  field_line: { name: 'FIELD: LINE', maxGrade: .06, spawn: [], field: 'line' },
  field_ring: { name: 'FIELD: RING', maxGrade: .06, spawn: [], field: 'ring' },
  field_scatter: { name: 'FIELD: SCATTER', maxGrade: .06, spawn: [], field: 'scatter' },
  field_clump: { name: 'FIELD: CLUMPS', maxGrade: .06, spawn: [], field: 'clump' },
};
// practice fields: mobs in fixed layouts that stay put (a hit knocks them, then they drift back); each respawns at its spot `respawn` s after it dies
export const FIELDS = {
  respawn: 4, hp: 1.5,
  line: { n: 14, from: [-26, 0], to: [26, 0] },
  ring: { n: 16, r: 12 },
  scatter: { n: 24, inset: 6 },
  clump: { per: 8, r: 2.5, at: [[-20, -8], [20, -8], [0, 12]] },
};
// the track overlay (TRACK button): the last `secs` of the flyer's path; a near miss is a mob that came within nearR of the hit reach and wasn't hit
export const TRACK = { secs: 20, nearR: 2.5 };
// ride scripts ([seconds, effort] repeating); 'responsive' is a rider who pushes as a group comes up ahead and eases on the far side
export const TERRAIN_RIDES = { steady: [[1, .6]], easy: [[1, .35]], intervals: [[30, .5], [20, .9]], responsive: { base: .5, perWeight: .035, max: .95, look: 9 } };
