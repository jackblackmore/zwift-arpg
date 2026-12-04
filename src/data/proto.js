// The next-phase prototype (/proto/, docs/next-phase.md): every gameplay number for it lives here.
// Life and damage are in plain points; times in seconds; distances in world units (one floor tile is 3.2).

export const PROTO = {
  ftp: 250, startPower: 175, powerStep: 120, // W / S change power by `powerStep` W per second while held

  // Effort (power ÷ FTP) → multipliers. Below `zero` the hero stands still (coasting); below `stop` it moves at `crawl`; `full` gives 1×; `top` gives `max`.
  effort: {
    move: { zero: .08, stop: .3, crawl: .35, full: .7, top: 1.2, max: 1.35 },
    attack: { stop: .3, crawl: .6, full: .7, top: 1.2, max: 1.4 },
    dash: { stop: .3, crawl: .5, full: .7, top: 1.2, max: 1.6 }, // how fast the Dash button's cooldown comes back
  },
  // Surge: Shift, or riding at `auto` × FTP or above. Drains `drain` per second, refills `refill` per second below `rest` × FTP.
  surge: { max: 100, drain: 14, refill: 7, auto: 1.05, rest: .8, move: 1.25, attack: 1.5, dmg: 1.25 },

  hero: {
    life: 200, regen: 3, walkRegen: 15, speed: 6.2, // walkRegen: life per second in the corridors (recovery between rooms)
    // The swing: a wide arc in front (`arc` radians), `reach` units, every `every` s at 1× attack speed.
    swing: { dmg: 13, reach: 2.7, arc: 2.6, every: .62 },
    // Dash: one button, `cd` s cooldown at 1× (effort speeds it up). A burst of `dist` units at `speed` toward the best target within
    // `range` (archers and elites first; with a floor slam on the hero, the nearest enemy), straight through anything in the way,
    // cutting each enemy within `cut` of the path for `dmg` × swing damage. Invulnerable throughout; a slam landing within `window` s
    // of the press misses.
    dash: { cd: 3, dist: 7, range: 14, speed: 28, dmg: 1.6, cut: 1.5, window: .9 },
    ward: { cd: 8, time: 1.3 },              // a bubble that soaks everything for `time`
  },

  // Enemies. life/dmg in points; atk: seconds between attacks; reach: melee reach; range: archers stop at this distance.
  foes: {
    grunt: { model: 'minion', h: 1.75, weapon: 'blade', life: 34, speed: 3.1, dmg: 4, atk: 1.4, reach: 1.4, loot: 1 },
    runner: { model: 'rogue', h: 1.7, weapon: 'blade', life: 20, speed: 5.4, dmg: 3, atk: 1, reach: 1.3, loot: 1 },
    archer: { model: 'rogue', h: 1.7, weapon: 'crossbow', life: 24, speed: 3, dmg: 5, atk: 2.4, range: 8, shot: 10, loot: 1.5 },
    brute: { model: 'warrior', h: 2.5, weapon: 'axe', life: 240, speed: 2.6, dmg: 10, atk: 1.8, reach: 2, loot: 6, elite: 1,
      // The slam: a floor telegraph on the hero, `fill` s to land, `r` radius, `hit` × the hero's life. Every `every` s.
      slam: { every: 7, fill: 1.5, r: 3.2, hit: .18 } },
    // The treasure monster: runs for the far door; holding `need` × FTP fills the chase bar in `catchT` s; escapes after `escape` s.
    goblin: { model: 'mage', h: 1.3, tint: 0xffd040, life: 1, speed: 4.2, need: 1.1, catchT: 6, escape: 14, loot: 12 },
  },

  // Rooms: waves of [kind, count]; a room is cleared once its last wave is dead. event: 'goblin' or 'shrine'.
  rooms: {
    fight: { waves: [[['grunt', 6], ['runner', 3]], [['grunt', 5], ['archer', 3]], [['runner', 6], ['archer', 2]]] },
    goblin: { waves: [[['grunt', 6], ['archer', 2]], [['runner', 5], ['grunt', 4]]], event: 'goblin' },
    // Cursed shrine: hold `need` × FTP for `holdT` s (bar drains at half speed below it) while waves keep coming; success upgrades the chest.
    shrine: { waves: [[['grunt', 5]], [['runner', 5]], [['grunt', 4], ['archer', 3]], [['runner', 4], ['grunt', 4]]], event: 'shrine', need: 1, holdT: 25 },
    elite: { waves: [[['brute', 1], ['grunt', 5]], [['archer', 4], ['runner', 4]]] },
  },
  waveGap: 1.2,   // seconds between a wave dying and the next arriving
  fromFloor: .35, // share of each wave that rises out of the floor; the rest come through the doors

  // Run setup: length → the rooms in order; the last is always an elite room.
  lengths: {
    short: { label: 'Short', rooms: ['fight', 'goblin', 'elite'] },
    medium: { label: 'Medium', rooms: ['fight', 'goblin', 'fight', 'shrine', 'elite'] },
    long: { label: 'Long', rooms: ['fight', 'goblin', 'fight', 'shrine', 'fight', 'goblin', 'fight', 'elite'] },
  },
  // Modifiers: each multiplies something and adds `loot` to the loot multiplier.
  mods: {
    horde: { label: 'Horde', text: '+50% enemies', count: 1.5, loot: .4 },
    brutal: { label: 'Brutal', text: 'Enemies deal +40% damage', dmg: 1.4, loot: .4 },
    swift: { label: 'Swift', text: 'Enemies move +25% faster', speed: 1.25, loot: .25 },
  },

  // Loot: each enemy rolls `perKill` × its `loot` × the loot multiplier drops; each drop's rarity by weight. A room chest gives
  // `chest` drops (an upgraded chest: `chestUp`, at least magic).
  loot: { perKill: .18, chest: 3, chestUp: 6, rarity: [['normal', 60], ['magic', 30], ['rare', 9], ['unique', 1]] },
};
