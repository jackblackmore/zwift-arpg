# The neon direction: where we're up to (Dec 2026)

Handoff notes for a new session. Read this before touching `/look/` or `/boss/`.

## The idea

Watt Dungeon is moving away from the KayKit dungeon ARPG towards a neon, code-generated game:
- **Look:** a corrupted terrain grid, wireframe enemies, and a glowing hero with a long trail.
- **Hero:** a "Kinetic Phage", a living spark or cell creature, never a static thing.
- **Camera and screen:** a fixed 3D camera, played in landscape.

The owner rides a smart trainer (Zwift Ride and KICKR later). **Effort drives the game; the rider doesn't steer.**

The core loop the owner agreed:
- **Goal:** keep on top of continuously spawning mobs, not area covered and not health. Falling behind is the soft fail: red creeps back and the nests grow.
- **Clear speed = hero power (level, gear, skills) × effort.** Under-levelled and riding easy is slow; strong and riding hard is fast.
- **Steady riding must feel productive (Flow).** Hard efforts get their own payoff: the Capacitor, sprints and climbs.
- **Mini events track real riding:** climbs (effort held above your recent average) and sprints (a sharp jump).
- **A strong RPG layer:** a hero you invest in that visibly grows. Stages add rings and spikes; upgrades come next.
- **Bosses are interval bosses:** hold the interval's effort to break the shield, then burn the boss down.

## Bike-first: the terrain test (Dec 2026, agreed with the owner)

After v4.2 the owner felt the flyer had lost the spark's organic momentum, and asked whether nests were the right spawner. What came out of it:
- **Why nests and momentum clash:** a flyer that glides at speed has a ~15 m loop; nests put the mobs in three tight clumps far apart. So every pass either loops through empty space (v4.1) or brakes into small circles (v4.2). The owner disliked both.
- **Design from the bike, not the autopilot.** A bike gives one number (power) and its shape over 5-60 s, plus (on a KICKR) resistance pushed back at the rider. It can't aim, time or steer, so mechanics built on timing end up played by the autopilot. (The owner also didn't want a swarm "time the re-dive" idea, or sliding along lines of mobs.)
- **Dynamic resistance (sim mode, not ERG):** the rider chooses the power; the game sets how hard the world pushes back.
  - **Power is thrust.** The flyer's speed follows effort like a bike; easing off glides.
  - **Mobs are gradient.** The mass just ahead sets the gradient a trainer would hold: a group is a climb you carry speed into and punch through; breaking through gives a short descent.
  - **Hits are impacts:** damage from speed, and each hit costs speed.
  - **Formations are terrain:** drifts (loose, slow: flat road) and shoals (tight roaming schools that scatter when hit and regroup: punchy kickers). Ideas agreed for later: juggernaut (a long climb through armour), tide (a headwind front), leech (latches on, adds drag until shaken off), bloom (grows and splits into shoals), **drafting** (sit in a fleeing shoal's wake for less resistance, then jump out of it with a sprint).
  - **Spawning is course design:** what comes in sets the ride's character.
- **Easy rides must always be possible.** Courses (easy spin, rolling, punchy) cap the gradient and set the mix; later a node or map choice at the start picks the ride.
- **Order of work (owner, Dec 2026): nail the flyer mechanics first** (how it moves, glides, loops, dives and connects with mobs, how power feels), on a simple field of mobs. Gameplay layers (formation types, drafting, showing what's coming, courses as nodes, progression) go on only once the flyer is a solid framework. Don't build them ahead of that.
  - **The flyer checklist** (agreed): it glides (speed changes smoothly); its turns flow (wide arcs, no spinning on the spot); it connects (a mob a small correction away gets hit, no threading gaps); it dives with intent (lines up, commits, goes through); it never wastes a loop (loops come back through mobs); you feel your power (push = faster and harder hits, ease = glide).
  - **Tools for it** on `/terrain/`: practice fields (line, ring, scatter, clumps) in the course menu, and the TRACK overlay (last 20 s top-down, hits and near misses).
- **Keep it safe for the legs:** resistance ramps (at most 5%/s here), caps per course.

## How the owner likes to work

- **Talk before big design changes.** Don't build unrequested systems. An "altitude / stoop" system built without asking had to be backed out.
- **Keep replies short.** No massive blocks of text; figure things out together.
- **They test on their phone in landscape.** A chase camera made them motion sick, hence the fixed camera (gentle chase is an option on `/look/`).
- **Landing page:** every test page is listed with a version. Bump the version in `index.html` and the page's `<title>` and label when a page changes a lot.
- **"Take what you think works for us and we'll tweak" is the current mandate** for the look test.

## Pages

| Page | Files | What it is |
|---|---|---|
| `/terrain/` **Terrain test v1** (main experiment) | `terrain/index.html`, `src/terrain/main.js` (+ `terrain.css`; uses `src/look/look.css`), numbers `src/data/terrain.js` (`TERRAIN`, `COURSES`, `TERRAIN_RIDES`) | Bike-first: power is thrust, mobs are gradient, drifts and shoals, courses. Its rendering is a copy of the look test's |
| `/look/` **Look test v4.2** | `look/index.html`, `src/look/main.js`, `src/look/look.css`, numbers `src/data/look.js` | The nest-clearing loop with the boss-fight visuals; kept to compare |
| `/boss/` **Boss fight v1** | `boss/index.html`, `src/boss/main.js`, `src/boss/boss.css`, numbers `src/data/boss.js` | A standalone graphics push towards the "Firewall" mock-up |
| `src/neon/fx.js` | shared by both | Effects library: `lmat`/`mats` (fat lines), glow and ring textures, `streaks`, `shards` (instanced), `embers`, `lightning`, `ribbon` (camera-facing trail), `grid` (boss-page grid), `crystalMat`, `shellMat`, `postShader` (chromatic fringe, vignette, grain, flash) |
| `/spark/`, `/motion/`, `/style/` | | Earlier experiments (spark looping, cell and ship demos, five art styles). Kept for reference, not developed. |

**Performance:** the owner reports `/boss/` holds a solid 60 fps on ULTRA on their phone (FX levels 1–3: particles, grid density, pixel ratio). There's plenty of graphics headroom.

## Look test v4: how it works now

- **Sectors**
  - Three nests per sector, each sending waves (6 waves, every 6 s, packs of 5–8).
  - A nest's shield drops once its waves are spent; then the hero goes for it.
  - All nests dead means **SECTOR PURGED**; the next sector is 35% tougher.
- **Pressure**
  - The pressure meter is the sum of mob weights over a cap of 40.
  - At the cap, spawning pauses and every 6 s each nest gains a wave (overrun, up to 3 extra).
- **Territory**
  - Each sector starts red. Blue spreads from the centre (`sector.clean`), driven by progress: waves done plus nests killed.
  - It recedes when pressure is above 60% and jumps back 4 units on an overrun.
  - A purge floods the map blue, then red floods back for the next sector.
  - This is drawn in the grid shader (`clean` uniform, wavy glowing edge).
- **Autopilot (v4 from the owner's Gemini demo; v4.1-4.2 fixes)**
  - Targets packs: mobs within 5 of each other, scored by weight^1.15 ÷ (distance + 3), no bonus for being ahead (so it finishes a pack). An open nest scores 8 when pressure is under 50%.
  - Each pack is a pass: dive at the middle; once through (within 1.5, or past the closest point after closing in) hold the heading 4 units out the far side, then pick again. Don't go back to retargeting whenever it's near a pack: it retargeted every frame and skimmed the edges (v4.1).
  - Steering is angular: the heading turns towards the target at a limited rate in rad/s. It brakes into hard turns (`hunt.brake`) and the turn rate rises as speed drops, so it makes hairpins at a pack, not wide loops through empty space (v4.2: in contact range 3-14% of the time before, 14-48% after; a test checks over 10%).
  - It weaves gently, with a soft look-ahead push off the walls.
  - Earlier velocity-lerp steering got stuck when a target was directly behind; don't go back to it.
- **Damage**
  - Lightning only while Surging (the owner never wanted it always on; it will be tied to power and Surge later): every 0.5 s it hits the 2 nearest targets within 5 + 5 × effort, at 0.5 × hit damage, and hit chains need Surge too.
  - Contact hits along the path do the killing otherwise. Hit damage = 2 × power × (0.6 + 0.8 × effort), × Flow, × climb.
- **Flow:** riding at 50–85% of FTP builds a damage multiplier up to ×1.6; it fades outside that band.
- **Capacitor:** riding above 90% of FTP charges it. While it's above 20%, the Surge lightning is overcharged: ×1.8 rate, one more target, ×1.3 damage. It drains slowly, so it carries through recoveries.
- **Effort:** effort 0–1 maps to a share of FTP (`relPerEffort` 1.3, FTP 250, so watts = 325 × effort). Zones on the HUD follow.
- **Events**
  - Climb: 8 s held 0.12 above a 40 s rolling average raises a ridge under the nearest nest and gives ×1.4 damage. Holding 30 s reaches the summit: −2 waves, and mobs nearby are purged.
  - Sprint: a 0.25 jump gives ×1.35 speed and chains; holding 6 s sets off a burst.
- **Controls:** Surge (Shift: pull and arcs), Dash (Space), Hero Power slider (stands in for level and gear), ride scripts (steady, rolling), camera fixed or chase (C).
- **Visuals**
  - The phage hero: core and halo sprites, a corona of spikes, electric rings (1–3 by hero power), a ribbon trail, swirling streaks.
  - Kills throw shards and sparks; big moments get grid ripples and flashes; bloom plus the post pass.
  - **Visual code uses its own random stream** (`draw` swaps `Math.random`), so the simulation is deterministic whatever the frame rate. Keep it that way.

## Boss fight v1 (`/boss/`)

- **The boss:** The Firewall, a tunnel of octagons with crystals, inside a wireframe shield. It has 3 phases, each starting with the shield up:
  - threshold: 70% effort, hold 20 s
  - VO2 max: 82%, hold 25 s
  - anaerobic: 92%, hold 12 s
- **Shield down:** the hero's orbit tightens into dives, and arcs plus dives do the damage. The shield reforms at 66% and 33% hp.
- **Threats:** orbiting crystals shoot homing shots, and the laser sweeps across the hero's path. Dash through them or the hit costs your combo.
- **Overdrive** (Shift) charges from effort. Stages 1–3 change the hero's look and power.
- **Tooling:** FX levels and the FPS / draw-call / particle readout.

## What was tried and dropped

- Peregrine dive-bomb looping (spark sandbox): it was hard to make feel organic on a map of packs.
- The altitude / stoop system: built without asking, so it was backed out.
- The chase camera as the default: motion sickness.
- Clearing measured as ground covered: the owner wants "keep on top of the spawns".
- Contact-only damage with tight seeking: twitchy figure 8s.
- Lerp steering: it got stuck when a target was directly behind.

## Next steps (agreed or proposed)

0. **Terrain test v1 feedback** (built Dec 2026): does "carry speed in, punch through, glide down" feel like riding? Open: pushing into groups only matches steady riding at the same average effort (it should probably pay a bit more); the next formation types and drafting are agreed ideas, not built.

1. **Owner feedback on v4 movement:** done in v4 is the smooth flow, lightning and Flow/Capacitor; v4.1-4.2 fixed skimming and empty loops and made lightning Surge-only. Tweak on request; tying lightning to power is the owner's to design.
2. **The boss event in the look test (agreed in principle):**
   - Every 3rd purged sector, the Firewall rises from the centre instead of nests.
   - The hero orbits it and the interval mechanic from `/boss/` applies.
   - Beating it turns the whole map blue, with a reward moment.
   - This needs the boss code in `src/boss/main.js` refactored into a module that builds into a given scene. Confirm the reward with the owner.
3. **A ride becomes a run (proposed, from Gemini's demo):**
   - Sectors as the phases of a workout, with upgrade cards between them (3 choices, auto-pick after 8 s, so no hands off the bars).
   - The boss as the climax.
   - Unlike Gemini's version, progress must still depend on keeping the red back, not on the clock.
4. **Cadence:** low cadence hits harder, high cadence fires faster. Needs a cadence input first.
5. **Later:** bring the neon look and loop into the main game, then Bluetooth (deliberately last).

**The Gemini demo** the owner shared (`Kinetic_Phage___5-Min_Condensed_Ride_Demo.html`, an upload, not in the repo):
- What we took: smooth steering, ranged lightning, Flow and Capacitor.
- Worth taking later: upgrade picks with a build bias, synth audio, an end-of-ride summary with a power sparkline.
- Rejected: clock-driven phases, passive long-range auto-kill.

## Workflow gotchas

- **Before every push:** `pkill -f "vite preview"; npm run build && npm test`. A stray preview server holds port 4173 and fails the tests. Write test output to a file and grep for `FAIL`.
- **PR merges are squash merges, so the session branch conflicts with `main` next time.**
  - Before opening a PR, run `git fetch origin main && git merge -X ours --no-edit origin/main`.
  - Then check that `git diff origin/main --stat` shows only your changes. A file that was moved can come back from `main`, as `src/boss/fx.js` did: delete it again.
  - Resetting the branch with a force-push was refused by the permission classifier.
- **PR flow:**
  - Create: `gh api repos/jackblackmore/zwift-arpg/pulls -f title=… -f head=<branch> -f base=main -f body=…`
  - Merge: `gh api -X PUT repos/…/pulls/N/merge -f merge_method=squash`
  - Pages deploys in about 1–2 minutes. If the owner sees an old version, it's the deploy still running or browser cache.
- **Quick headless checks** (a scratch script with Playwright, swiftshader args, viewport 1000×460):
  - Open `/look/?…&pause=1`, then `window.__look.sim(150); window.__look.stats()` gives kills, stalls, wall frames, sector times, average pressure and `clean`.
  - The boss page has `window.__boss` with `sim` and `stats`.
  - Compare `pow=0.6&eff=0.3` (weak), `eff=0.55`, `pow=1.5&eff=0.8` (strong) and `ride=rolling&surge=1`.
  - Screenshots with `?warm=<seconds>` so there's something on screen.
- **Tests in `tests/sim.mjs`:**
  - Look: kills over 150 in 150 s, stalls ≤ 8 (≤ 14 for the weak case), wall frames under 300, strong clears more sectors with lower pressure than weak, the rolling ride sets off climbs and sprints.
  - Boss: effort 0.9 breaks the shield and does damage; effort 0.4 doesn't.
