# Casual direction (Dec 2026)

The owner will keep riding Zwift day to day, so the project is pivoting away from the ARPG towards a **casual, gamified ride for people who don't want to pay for Zwift**. It isn't a cyclist on a fake road and it isn't a simulator: think Alto's Odyssey, seen over the shoulder, driven by the pedals.

## Agreed so far
- **Momentum, not reflexes.** Effort is thrust, the slope pushes back (a smart trainer holds the gradient), easing off over a crest lifts you into a glide. Trainer power is smoothed and resistance lags 1–2 s, so the swells are long (10–30 s), never twitchy.
- **Over the shoulder** (not first person: it hides the terrain ahead and can cause motion sickness).
- **The rider isn't a cyclist.** Candidates are in `/worlds/`.
- **Mindful, never perilous.** No storm chasing you, no failure. Ups and downs, and gentle perseverance carries you through them.
- **Training zones as the world:** rolling swells hold sweet spot (88–94% FTP; dips shallow enough that the average stays in the band). Rain holds near-FTP: you ride *through* it, nothing chases you, and steady effort lifts the cloud sooner (about 95 s at FTP, about 5 min easy); it always passes on its own.
- **Procedurally generated**, from a seed (a daily seed could give everyone the same landscape).
- FTP will need an easy start for casual riders (a "how fit are you?" pick, learning it from rides, or an optional disguised ramp test).
- Bluetooth becomes core for this audience; Web Bluetooth doesn't work in iPhone Safari, so that needs an answer before launch.

## World tests (`/worlds/`, `src/worlds/`)
One engine (`main.js`: strips of flat-shaded ground built ahead and recycled behind, props, riding physics, camera, day cycle, rain) and one file per world giving its ground shape, colours, scatter, rider and palette. Worlds: **Forest stag** and **Forest wolf** (`spirit.js`, the owner's favourite direction so far: Seed-carrier's greening, with a great running animal in a three-quarter chase view; hoof- or paw-prints bloom, and over the journey it grows, its trail widens and companions join: fawns and wisps, or a pack; `?grow=<metres>` skips ahead; the wolf is the owner's pick over the stag (more dynamic, and a pack suits riding). The wolf is a detailed model made in code (`wolfmodel.js`: a body swept along a flexing spine, a sculpted head, wolf legs with hocks, a bushy tail, shell fur); `?cam=side` looks at it side-on; in the game the growth would build over many rides), **Lantern-bearer** (a faded land that comes back to life behind you, lanterns light up), **Seed-carrier** (bare terraced hills turn green and trees grow as you pass; the idea is a persistent map of every ride), **Flock-leader** (a bird leading a V of followers over patchwork fields and coast; effort is the wingbeat), **Wind-ship** (a little ship on a cloud sea past floating islands). URL: `?w=`, `?seed=`, `?t=` (simulate then freeze), `?tod=`, `?rain=1`, `?eff=`. Keys: W/S effort, A auto ride, R rain, T time of day, 1–4 worlds.

Not decided: which rider/world, the art style, whether the neon look survives (it doesn't suit mindfulness), progression. Expect a few rounds of iteration on the look before choosing.
