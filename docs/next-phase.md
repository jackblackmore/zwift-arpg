# Watt Dungeon: the next phase (decided Dec 2026)

Where the game goes next, from a long talk with the owner after playing the current build on a phone (Dec 2026). It
replaces the direction in "Fight mechanics" in `docs/design-notes.md`. The rest of the design notes stay, unless something
below says otherwise. The plan: build **one prototype level** at `/proto/` (`proto/index.html`, `src/proto/`,
numbers in `src/data/proto.js`), ride it, then port what works to the main game step by step.

## Why change

- The game worked as a dungeon crawler with bike bits attached. The bike mostly switched it on (above 30% FTP you move, 65% is full
  speed), and the part that ties it to training (Trials) wasn't built.
- The fight skill was Sekiro timing: a 0.35 s parry, a shield that blocks one way, misses costing 35–50% of your life.
  That's fun in your hand but it's the worst thing to ask of someone working hard on a turbo with Bluetooth lag.
- The owner plays for **the long grind**: progression, gear, skills, crafting, gating. That must stay. Everything else is open.

## What we tried and dropped (so we don't go back)

- **A road you travel by distance** ("ride 40 km to unlock the next region"). Turns the bike into a meter to fill, which is
  worse than Zwift. Gating must come from what drops and how strong your build is, **never from mileage**.
- **Pure Vampire Survivors.** Its only skill is positioning, which a rider can't do. We take its auto-attack and waves, not its
  movement.
- **Parry and a directional shield.** They don't work with enemies coming from every side.

## The shape

**One ride is one run.** Before the ride you pick the run, then go room by room and come out with loot.

1. **Run setup screen:** length (a number of rooms, aiming at roughly 20, 40 or 60 minutes), a few modifiers that add risk and
   reward (more enemies, harder elites, faster enemies, each with more loot), and the region or tier you've unlocked. Later,
   **maps drop as loot** with rolled modifiers and feed this screen (Path of Exile's map device): the gating is what you find.
   This is the old "Modifiers (heat)" idea.
2. **Room by room.** The hero walks the corridors (recovery: spin easy, loot gets picked up), and each room is a thing that
   happens (the effort): waves, an elite, an event. Waves come from every side: through the far door, from behind and up out of
   the floor, so you see them coming. Forks are still picked on the D-pad (route choice is built).
3. **The game does all moving and aiming. The rider does effort and buttons.** Nothing the player does changes where the hero
   stands or faces.

### The hero: a fast melee knight (Torchlight Infinite feel)

- **Speed is the feeling.** The hero dashes from enemy to enemy. That sense of speed is what maps to the bike, so **effort
  drives movement speed, attack speed and how fast the Dash comes back.**
- **A wide auto-swinging arc** in front, the hero turning to face the best target. The swing is big enough that facing never
  matters to the player.
- **Dash is a button, not automatic** (owner's calls after the first play, Dec 2026: the automatic dash every couple of seconds made
  the hero spike about between targets, and a leap all the way to a far target felt wrong). Press it and the hero bursts a **fixed
  short distance** toward a target (archers and elites first), straight through anything in the way, cutting what it passes. A
  close enemy is dashed *through*, so you come out behind it; a far one is only closed on.
- **Ranged enemies** are handled by: the Dash closing on them first; them walking in to medium range rather than kiting; their
  big shots telegraphed (Dash or Ward); gems that give melee reach (a travelling sword wave, a thrown shield) as build options.
- **Ranged builds come later** as Main gems (the Main gem already defines the build); the game still does all moving and aiming.

### Defence: two buttons, both non-directional

- **Dash doubles as the dodge:** big telegraphs are **marked on the floor** (a red area that fills, then hits). With one on the
  hero, Dash goes toward the nearest enemy (usually the one slamming), through it and out of the red. It's the same move either
  way, and you can't be hit during it. **One cooldown for both** is the point: spend the Dash on an archer and you have no dodge
  for a few seconds, so Ward is the backup.
- **Ward:** press to raise a **bubble** round the hero for about a second. It soaks everything, from every side. A longer cooldown
  than Dash.
- **Either button answers any big telegraph.** Never more than one to react to at a time.
- **Generous and readable:** a telegraph fills over about 1.5 s, has a sound and an icon over the hero, and a miss costs around
  15–20% of your life, not 35–50%. Chip damage from ordinary enemies is for armour and life, not buttons.

### Effort pays out inside the run

- **Effort is the main input.** Ride harder and the hero is faster, swings faster and dashes more. Ease off and fights take
  longer. The **Surge gauge** stays (riding hard drains it for a big bonus, easing off refills it; nothing makes it endless).
- **Effort events** turn a hard effort into a jackpot chance. You never have to take them, and they're the exciting part of the ride:
  - **Treasure monster:** it bolts for the far door. Hold a big effort (about 110% FTP) to catch it, or it escapes with its loot.
  - **Cursed shrine:** hold about 100% FTP for a while as waves pour in, and the room's chest gets upgraded.
  - **Siege room:** survive the waves, and riding harder kills them faster and gives drops a bonus roll.
- **Guardians** answer with effort ("hold the push to break its shield") plus floor telegraphs, not reflexes. Trials (the
  workout boss fights in the design notes) slot in here later.

### The long grind (kept)

- Gear, affixes, uniques, gems and supports, the passive tree: all kept, all in `src/data/` already.
- **Crafting** (new, not designed yet).
- **Maps as loot** with modifiers (new), and keys to the next region or guardian.
- **No wasted rides:** every run guarantees something (crafting materials, XP, progress), and big drops stay rare and exciting.
- Gating by what you've found and your build, never by distance.

### Look

- Keep the fantasy theme and the KayKit assets.
- **Brighter and easier to read** on a phone or TV across a turbo setup: bigger, more open rooms, big silhouettes, clear colours
  for elites and telegraphs, a camera that sees the room.

## What happens to what we've built

| Kept | Changed | Dropped |
|---|---|---|
| `src/data/` and the balance tools; gems, supports, the tree, items, drops; saves; input and RIDE plumbing; KayKit characters; the dungeon generator, room roles, junctions | Melee strike becomes a wide arc plus a Dash button; packs become waves from every side; rooms bigger and more open; autopilot chases and dashes instead of standing at reach | The Knight's Shield (block, parry, posture), Roll replaced by Dash, the telegraph colour scheme (one floor telegraph colour, Dash or Ward), hazards you avoid by moving (poison pools, melee-range death blasts become floor telegraphs) |

## Still to decide

1. **Does power add damage directly**, or only speed (move, attack, dash) plus Surge and events? Leaning: speed only, so gear
   decides damage and riders of every strength progress the same.
2. **In-run level-up picks** (Survivors' "pick 1 of 3")? Leaning no at first: the kept progression already does that job.
3. **Crafting**: what it is.
4. **Hero model**: the knight, or a choice later (KayKit has a mage, a barbarian and rogues).
5. **Run length**: how many rooms make 20, 40 and 60 minutes (measure on the prototype).

## The prototype (`/proto/`)

One level in its own page, so the main game is untouched. It has:

- the run setup screen (length, three modifiers)
- a straight line of rooms and corridors built from the dungeon pieces
- waves through the far door, from behind and out of the floor
- the knight's arc swing and the Dash button (a short burst toward an enemy, through it if it's close)
- archers, runners and a brute elite whose slam is a floor telegraph
- Dash and Ward
- power from keys or a slider driving speed, Surge, a treasure-monster event and a cursed shrine
- loot tallied by rarity at the end

**What to judge on the bike** (phone on the bars, 30 minutes):

1. Does riding harder *feel* faster?
2. Are Dash and Ward easy to hit while working hard? Does sharing the Dash between attack and escape feel like a good choice or a chore?
3. Does a treasure monster make you want to sprint?
4. Do you want another run?

Controls: W and S (or the slider) set power, Space dashes, E wards, Shift surges. Touch has buttons and a slider.
