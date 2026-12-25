# Architecture

How Chrono-Chonks & The Tardy Jessie is put together. Everything here describes the code in
`play/js/`; when a number appears, the file and the name it lives under are given so you can check
it.

- [Module map](#module-map)
- [Frame loop and fixed-step tick](#frame-loop-and-fixed-step-tick)
- [Collision model](#collision-model)
- [Cat movement](#cat-movement)
- [Tardy Rewind](#tardy-rewind)
- [Companion AI](#companion-ai)
- [Camera](#camera)
- [Level and puzzle state](#level-and-puzzle-state)
- [Audio](#audio)
- [Rendering and look](#rendering-and-look)
- [Game states and UI](#game-states-and-ui)
- [Test hooks](#test-hooks)

## Module map

There is no build step. `play/index.html` declares an import map that points the bare specifier
`three` at `play/vendor/three.module.min.js`, then loads `js/game.js` as a module.

| File | Role |
| --- | --- |
| `play/index.html` | Canvas, HUD markup, title / pause / fail / victory overlays, import map |
| `play/css/game.css` | HUD cards and overlay styling |
| `play/js/game.js` | The engine: renderer and lights, game state `G`, particles, cats, physics, control, rewind, companion AI, input, the tick, HUD, camera, per-frame visuals, the frame loop, boot |
| `play/js/level.js` | `buildLevel(G)`: geometry for all three rooms, puzzle flags `L.P`, movers, triggers, pickups, signs, objective text. Exports `ROOMS` and `START` |
| `play/js/cats.js` | `createBarnaby()` and `createJessie({ ghost })`: procedural models with a pose-based animator |
| `play/js/audio.js` | `createAudio()`: synthesized sound effects, looping layers, and the music scheduler |
| `play/js/paint.js` | Painted canvas textures, toon materials, the dot and beam textures, floating signs, a seeded RNG |
| `play/vendor/` | three.js r180 (`three.module.min.js` imports `three.core.min.js`) |

```mermaid
graph TD
  HTML["play/index.html<br/>import map + DOM"] --> GAME["game.js<br/>engine"]
  CSS["css/game.css"] -.-> HTML
  GAME --> LEVEL["level.js<br/>rooms + puzzles"]
  GAME --> CATS["cats.js<br/>cat models"]
  GAME --> AUDIO["audio.js<br/>sfx + music"]
  GAME --> PAINT["paint.js<br/>textures, materials, signs"]
  LEVEL --> PAINT
  GAME --> THREE["vendor/three.module.min.js"]
  LEVEL --> THREE
  CATS --> THREE
  PAINT --> THREE
  AUDIO --> WA["Web Audio API"]
  TEST["tests/walkthrough.mjs"] -. "window.__game" .-> GAME
```

`audio.js` has no imports at all. `level.js` never imports `game.js`; it receives the shared state
object `G` as an argument and talks to the engine only through functions hung on it (`G.burst`,
`G.toast`, `G.shake`, `G.teleport`, `G.respawn`, `G.collect`, `G.enterRoom`, `G.focusJessie`,
`G.victory`) and through `G.solids`, `G.barn`, `G.jess`. In the other direction the engine calls a
small set of level functions: `L.tickMovers`, `L.tickLogic`, `L.visual`, `L.onSlam`,
`L.wantsStay`, `L.nearestInteractable`, `L.objective`.

## Frame loop and fixed-step tick

`frame(now)` in `game.js` runs once per `requestAnimationFrame`. Frame time is capped at 0.1 s. The
simulation advances in fixed steps of `STEP = 1/120` s using an accumulator, with at most 12 steps
per frame; if that cap is hit the leftover time is dropped rather than letting the game spiral.
Rendering, animation, camera and HUD run once per frame with the real frame time.

The simulation only advances in the `play` state. Visuals and camera keep running in every state,
which is why the title screen pans and the victory scene animates.

```mermaid
sequenceDiagram
  participant RAF as requestAnimationFrame
  participant F as frame()
  participant T as tick(STEP)
  participant L as level.js
  participant V as updateVisuals / updateCamera
  participant R as renderer

  RAF->>F: now
  F->>F: dt = min(0.1, elapsed), acc += dt
  loop while acc >= STEP, at most 12 times
    F->>T: playerInput()
    T->>L: tickMovers(dt)
    T->>T: control + physics for Barnaby
    T->>T: update loafSolid from Barnaby
    T->>T: control + physics for Jessie
    T->>L: tickLogic(dt)
    T->>T: record histories, advance heist clock
    F->>F: clear one-shot key edges
  end
  F->>F: updateHud(dt)
  F->>V: updateVisuals(dt), updateCamera(dt)
  V->>L: visual(dt, t, activeCat)
  F->>R: render(scene, camera)
```

### Order inside one tick

`tick(dt, inp)` in `game.js`:

1. `G.simT += dt`. If `inp.swap`, swap the active cat.
2. `L.tickMovers(dt)`: zero every mover's per-step delta, then move gates, lifts, the chandelier,
   the bridge and falling props. Movers go first so riders are carried this step.
3. `control(barn, ...)` then `physics(barn, dt)`. The input is the player's if Barnaby is active,
   otherwise `aiInput(barn, jess, dt)`.
4. Update `loafSolid` to Barnaby's current box and enable it only while he is loafing.
5. `control(jess, ...)` then `physics(jess, dt)`. Barnaby always moves first so Jessie can stand on
   his back in the same step.
6. `L.tickLogic(dt)`: pressure plates, Purr-Quake charge, paw button, water and respawn, pickups,
   chimes, the victory trigger.
7. Push Jessie's position onto `jessHist` and trim it to the rewind window; push Barnaby's onto
   `barnHist` and trim it to 1.5 s.
8. Advance the heist clock unless in cozy mode; at `HEIST_SECONDS` (720) call `failHeist()`.

Key edges (`jump`, `e`, `f`, `swap`, `qEdge`) are set in the `keydown` handler and cleared after
each step, so one key press produces exactly one tick of that input. Held keys (movement, `Space`
for scrambling, `Q` for purring) are read from the `keys` table every step.

## Collision model

The world is axis-aligned boxes. Nothing rotates in the collision world; the chandelier's swing and
the catapult's tilt are visual, and their collision shapes are flat boxes that translate.

### Solids

A solid is a plain object created by `registerSolid` in `level.js` and stored in `G.solids`:

```js
{ x0, x1, y0, y1, z0, z1,   // box bounds
  mesh,                     // optional three.js mesh that moves with it
  enabled,                  // false = ignored (shattered tile, fully open gate)
  dx, dy, dz,               // how far it moved this step (movers only)
  only,                     // null, or the name of the one cat it collides with
  safe,                     // standing here updates the cat's respawn point
  mover }                   // true if it can move
```

`box(...)` makes a painted mesh plus a solid; `invisible(...)` makes a solid with no mesh (the glass
fourth wall at the front of the dollhouse, gates, the chandelier platform, the kibble bowl).

### Cats

Each cat is an upright box with half-width `r` and height `h`, origin at the feet
(`makeCat` and the `boot` function in `game.js`):

| | `r` | `h` | `maxSpeed` | `accel` / `decel` | air control | `jumpV` | `stepH` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Barnaby | 0.62 | 1.05 | 4.6 | 13 / 7 | 0.4 | 6.9 | 0.3 |
| Jessie | 0.26 | 0.5 | 7.2 | 60 / 55 | 0.7 | 8 | 0.3 |

Gravity is `GRAVITY = 25` and fall speed is capped at 22.

### One physics step

`physics(cat, dt)`:

1. **Ride.** If the cat is grounded on a mover, add the mover's `dx, dy, dz` to the cat.
2. **Horizontal.** Move along x and resolve, then along z and resolve (`resolveHorizontal`). For
   each overlapping solid:
   - **Step-up.** If the solid's top is no more than `stepH` (0.3) above the cat's feet and the cat
     was grounded last step, the cat is lifted onto it. In the air the allowance is 0.1.
   - If the cat has no velocity on this axis, skip: a mover ran into it and depenetration will deal
     with it.
   - If the cat is already deeper inside than one step of travel plus 0.06, skip: it did not enter
     from this side, so it must not be pushed out through the far face.
   - Otherwise snap the cat to the near face, zero that velocity component, and set
     `wallT = 0.12` (used by Jessie's wall-scramble).
3. **Vertical.** Apply `vy`. Land on a solid if moving down and the feet were at or above its top
   last step (with a tolerance that grows by the solid's own vertical movement, so rising lifts do
   not drop their riders). Bump the head if moving up into an underside.
4. **Depenetration.** Anything still overlapping pushes the cat out along the shallowest of the six
   directions. If that direction is up, the cat is grounded on it.
5. **Landing.** A fall speed above 2 calls `onLand`, which plays Barnaby's thud, squashes the cat,
   and for a Tummy Slam calls `L.onSlam`.
6. **Safe point.** While grounded on a solid marked `safe`, the respawn point is updated to a
   position clamped 0.3 inside its edges.
7. **Squash spring.** A damped spring drives the squash value (stiffness 150 and damping 9 for
   Barnaby, 420 and 30 for Jessie), which is why Barnaby wobbles and Jessie snaps.

### Loaf Mode is a Jessie-only solid

`loafSolid` is one extra entry in `G.solids`, created at boot with `only: 'jessie'` and
`mover: true`. Every tick, after Barnaby's physics, it is resized to his box
(`x ± r`, `z ± r`, `y` to `y + h`) and enabled only while `barn.loaf` is true. Barnaby never
collides with it; Jessie does, so he becomes a 1.05-high step. Two details make it pleasant:

- The depenetration pass treats `loafSolid` specially: whatever the shallowest axis is, Jessie is
  always popped up onto his back, never squeezed out sideways.
- Because it is a mover with recorded deltas, Jessie is carried if he moves while she is on top
  (for example on a rising lift).

The collision box uses his base height. Collected sunbeams make him look bigger but do not change
the box.

The `only` field is used in one other place: the sponge and soap islands in room 2 are
`only: 'jessie'`, so Barnaby falls through them into the sink.

### Water and respawn

In `L.tickLogic`, a cat lower than 11.2 and higher than 9 with `|x| < 9` is in the sink: a splash
plays and `G.respawn(cat)` teleports it to its last safe point. Falling below `y = -6` does the
same.

## Cat movement

`control(cat, inp, dt)` turns input into velocity:

- Horizontal velocity moves toward `input × maxSpeed` at `accel` (or `decel` with no input),
  multiplied by the air-control factor when airborne. Barnaby's low `accel` is what gives him
  momentum.
- Jumping uses a 0.12 s input buffer and 0.1 s of coyote time.
- **Tummy Slam** (`cat.slam`): pressing E on the ground launches Barnaby at `jumpV × 1.08` and sets
  `slam = 1`; when his upward speed drops to 0.5 it becomes `slam = 2` and his vertical speed is
  set to -18. Pressing E in the air goes straight to `slam = 2`. Landing in `slam = 2` shakes the
  camera and calls `L.onSlam`.
- **Purr-Quake**: holding Q while grounded sets `barn.purring` and zeroes his movement input.
  `L.tickLogic` does the rest.
- **Loaf Mode**: F on the ground toggles `barn.loaf`; while loafed his velocity is zeroed and other
  input is ignored.
- **Wall-scramble** (Jessie): while airborne, touching a wall within the last 0.12 s, holding jump,
  with fuel left, and either her upward speed below 1 or already scrambling, her vertical speed is
  set to 4.5 and fuel burns. Fuel refills to 0.4 s whenever she is grounded.
- **Launch**: after a catapult fling `jess.launchT` is set and she cannot steer until she lands or
  it runs out.

## Tardy Rewind

All in `game.js`.

- **History buffer.** `jessHist` is an array of `{ t, x, y, z }`, one entry pushed per tick (120 per
  second). After each push, entries older than `G.simT - rewindWindow - 0.05` are shifted off the
  front.
- **Window.** `G.rewindWindow()` returns `BASE_REWIND + REWIND_PER_SECOND × G.sec`, which is
  `2.0 + 0.2 × (Lost Seconds collected)`. With all 8 it is 3.6 s. The HUD shows the current value.
- **Ghost sample.** `ghostSample()` returns the first history entry whose time is at least
  `G.simT - rewindWindow`: where Jessie was exactly one window ago. Until a full window of history
  exists it returns the oldest entry.
- **The ghost you see.** `updateVisuals` places a translucent lavender Jessie model at the ghost
  sample and draws up to 120 additive points along the history (every fifth sample) as the trail.
  The ghost is hidden when it is within 0.35 units of her, so it only appears once she has moved.
- **Rewinding.** `rewind()` does nothing if the 0.6 s cooldown is running, there is no sample, or
  the buffer has fewer than 12 entries. Otherwise it moves Jessie to the ghost sample, zeroes her
  velocity, clears the history, starts the cooldown, plays the chime, flashes a lavender vignette
  and leaves a shimmer of particles along the path she un-walked.

Only Jessie's position and velocity are rewound. Puzzle flags, pulled levers, the chandelier's
phase, lit chimes and collected pickups are untouched, and that is the whole trick: she leaves an
effect behind and returns to an earlier place while it is still active.

The history is also cleared when Jessie is teleported (respawn, lift pickup) and at victory, so she
can never rewind across a teleport.

## Companion AI

The inactive cat gets its input from `aiInput(cat, leader, dt)` instead of the keyboard. It only
produces movement and hops; it never slams, purrs, loafs, rewinds or pulls.

**Shared steering** (`steer`): head straight for the target at a fraction of full speed. Before
stepping, look 0.55 beyond the cat's edge with `hasGround`; if there is no floor within 0.8 above
or 1.0 below, stop and give up for 1.2 s (so companions do not walk off counters or into the sink).
If barely moving for 0.35 s, hop. If stuck for 1.8 s, give up for 3 s. The AI never holds jump, so
Jessie's companion never wall-scrambles: climbing is the player's job.

**Barnaby as companion:**

- Loafing: stays put until the player un-loafs him.
- If Jessie is more than 3.6 away horizontally and within 1.0 vertically, follow at 0.9 pace.
- Otherwise he idles. After 2.2 s he looks for a sun patch (`L.sunPatches`, one under each window)
  within 7 units on his own level, ambles to it at 0.6 pace and naps, with a "Zzz…" bubble and a
  purr you can hear when Jessie is within 6 units.
- He wakes when Jessie gets more than 9 away on the same level, or when you swap to him.

**Jessie as companion:**

- `L.wantsStay(jess)` makes her hold position when she is on the chandelier, on the paw button or
  sitting in a spoon bowl, so puzzle setups survive a swap.
- Otherwise, if Barnaby is more than 2.4 away and within 1.2 vertically, she heads for
  `barnHist[0]`: where Barnaby was 1.5 seconds ago. She is always late.
- When she has been idle for 1.2 s she plays the wristwatch-checking animation, and every 6 to 12
  seconds she mews with a "so late!!" bubble.

**Lifts cover for the AI.** A powered lift starts when the active cat stands on it and either the
other cat is aboard too or 1.4 s have passed, in which case the other cat is teleported onto the
platform. The companion never has to solve a route to the lift.

## Camera

`updateCamera(dt, t)` in `game.js`. The camera looks at the dollhouse from the front
(42° vertical field of view), positioned on +z and aimed at a target on the z = 0 plane.

- **Focus.** Start at the active cat. If the other cat is within 22 units (in x and y), shift the
  focus 32% of the way toward it.
- **Distance.** `11.5 + 0.62 × separation`, clamped to 12.5..25, so the camera pulls back as the
  cats split up. On narrow windows (aspect below 1.45) the distance is scaled up to keep the same
  horizontal coverage.
- **Vertical clamp.** The target height is held between `base + 2.8` and `base + 9.5` of the
  active cat's room so the view does not drift into the floor above or below. The clamp is lifted
  while a lift is rising.
- **Horizontal clamp.** The target x is limited so the view stays roughly inside the side walls
  (`20.5 - half the visible width`).
- **Smoothing.** Target and distance ease toward their goals with `1 - exp(-3.2 × dt)`.
- **Catapult focus.** `G.focusJessie(seconds)` makes the camera follow Jessie for a moment when
  she is flung while you are driving Barnaby.
- **Shake.** `G.shake(a)` sets a shake amount that decays at 1.6 per second.
- **Title and victory.** The title screen pans slowly across room 1; victory frames the kibble bowl
  from 9.5 away.

The sun light and the lavender rim light are repositioned relative to the camera target each frame,
so the 2048×2048 shadow map always covers what is on screen.

## Level and puzzle state

`buildLevel(G)` runs once at boot, builds everything, and returns `L`. Puzzle progress is a flat
set of booleans in `L.P`:

| Flag | Set when |
| --- | --- |
| `tileBroken` | Barnaby's Tummy Slam lands on the cracked tile |
| `plate1` | Live: Barnaby is grounded on the brass plate (only after the tile is broken) |
| `gate1Locked` | Jessie pulls the lever behind the book wall |
| `cushionDown` | The purr-quaked cushion lands |
| `lift1Powered` | Jessie pulls the lever on top of the bookcase |
| `pawDown` | Live: Jessie is grounded on the paw button |
| `latched` | The chandelier is swung out while the paw button is (or was) pressed |
| `keyDropped` | Purr-Quake shakes the wind-up key off its shelf |
| `hasKey` | Either cat touches the key |
| `lift2Powered` | Follows `hasKey` |
| `gate3Open` | Jessie pulls the lever on the brass ledge |
| `heavyPlate` | Live: Barnaby is grounded on the heavy plate |
| `dinnerOpen` | Both chimes are lit at the same moment |

"Live" flags are recomputed every tick; the rest latch once and never reset.

Reusable pieces in `level.js`:

- **`lever(x, y, z, onPull)`**: an interactable with radius 1.5, single use.
- **`gate(...)`**: a mover whose solid shrinks into the floor as `open` goes from 0 to 1 at
  `speed` per second; the solid is disabled above 0.97 open.
- **`lift(...)`**: a mover platform with states `down`, `rising`, `up`, rising at 3.2 units per
  second, clamping both cats inside its footprint while it moves, and calling `G.enterRoom` on
  arrival (banner plus a change of music mood).
- **`catapult(...)`**: a seat zone, a handle zone and a launch velocity. `L.onSlam` checks whether
  Barnaby's slam landed in a handle zone and whether Jessie is grounded in the matching seat zone.
- **`L.quakeTargets`**: objects with a position, floor height, radius 5.5 and a `charge` that
  fills while Barnaby purrs nearby (and drains at half speed when he stops); at 1.3 `release()`
  is called. The fill rate is multiplied by `1 + 0.6 × fluff`, where fluff is the fraction of
  Golden Sunbeams collected, so it takes 1.3 s with none and about 0.8 s with all ten.
- **The chandelier** is a small state machine: `rest` → `out` (1.6 s swing) → `hold` (2.8 s) →
  `back` (1.6 s) → `rest`, or `hold` → `latched` if the paw button is down at that moment or was
  down at any point after the first 0.3 s of the swing.

`L.objective(room)` turns the flags into the one-line objective shown in the HUD.

### Puzzle dependencies

Room 1, The Sunbeam Carpet Canyon:

```mermaid
flowchart TD
  A["Barnaby: Tummy Slam the cracked tile"] --> B["tileBroken<br/>brass plate uncovered"]
  B --> C["Barnaby stands on the plate<br/>plate1: book-gate opens"]
  C --> D["Barnaby stays on the plate<br/>after a swap (loafing optional)"]
  D --> E["Jessie walks through the gate"]
  E --> F["Jessie pulls the lever<br/>gate1Locked"]
  F --> G["Barnaby walks through"]
  G --> H["Barnaby: Purr-Quake under the shelf<br/>cushionDown"]
  H --> I["Barnaby climbs cushion, then rug plateau"]
  I --> J["Jessie sits in the spoon bowl"]
  J --> K["Barnaby slams the spoon handle"]
  K --> L["Jessie lands on the bookcase"]
  L --> M["Jessie pulls the bookcase lever<br/>lift1Powered"]
  M --> N["Dumbwaiter to room 2"]
```

Room 2, The Countertop Archipelago:

```mermaid
flowchart TD
  A["Barnaby crosses to the cutting board"] --> C
  B["Jessie sits in the spoon bowl"] --> C["Barnaby slams the handle"]
  C --> D["Jessie lands on the spice shelf"]
  D --> E["Jessie stands on the paw button"]
  E --> F["Jessie drops onto the chandelier"]
  F --> G["Jessie pulls the cord<br/>chandelier swings out"]
  G --> H["Tardy Rewind while the ghost<br/>is on the paw button"]
  H --> I["latched<br/>dish-rack bridge rises"]
  I --> J["Barnaby crosses the sink"]
  J --> K["Barnaby: Purr-Quake under the key shelf<br/>keyDropped"]
  K --> L["A cat touches the key<br/>hasKey, lift2Powered"]
  L --> M["West dumbwaiter to room 3"]
```

Room 3, The Grandfather Clockwork Canopy:

```mermaid
flowchart TD
  A["Barnaby: Loaf Mode beside the brass ledge"] --> B["Jessie hops onto his back"]
  B --> C["Jessie wall-scrambles onto the ledge"]
  C --> D["Jessie pulls the ledge lever<br/>gate3Open"]
  D --> E["Barnaby walks through the piston gap"]
  E --> F["Barnaby stands on the heavy plate<br/>heavyPlate: chimes wake"]
  F --> G["Jessie rings the first chime"]
  G --> H["Jessie dashes to the second chime"]
  H --> I["Tardy Rewind while the ghost<br/>is on the first chime"]
  I --> J["Both chimes lit<br/>dinnerOpen"]
  J --> K["Active cat walks through the Dinner Gate"]
  K --> V["Victory: salmon kibble for two"]
```

## Audio

`createAudio()` in `audio.js` returns an object of functions. It does not create an `AudioContext`
until `init()` is called from the Start button (browsers require a user gesture). Every public
function is wrapped so it is a silent no-op before `init()` and can never throw into the game.

### Graph

```mermaid
graph LR
  SFX["one-shot effects<br/>thud, mew, rewind, lever, ..."] --> SB["sfxBus<br/>gain 1.0"]
  LOOP["looping layers<br/>purr, lift hum, quake rumble"] --> SB
  MUS["marimba, kalimba,<br/>bubble, tick voices"] --> MV["musicVoices<br/>fade in / out"]
  MV --> MB["musicBus<br/>gain 0.2"]
  SB --> M["master<br/>gain 0.8, or 0 when muted"]
  MB --> M
  M --> C["compressor<br/>-14 dB, 4:1"]
  C --> OUT["destination"]
```

### Voices

Everything is built from oscillators and a shared two-second white-noise buffer run through
filters, with short gain envelopes. Finished voices disconnect themselves.

| Sound | How it is made |
| --- | --- |
| Purr (`purrStart` / `purrStop`) | Two low sawtooths (46 and 69.5 Hz) plus breathy band-passed noise through a 170 Hz low-pass, amplitude-modulated at 25 Hz, with a slow 0.45 Hz "breathing" swell |
| Thud (`thud(intensity)`) | A pitch-dropping sine, a noise slap, and two narrow band-passed noise resonances for the hollow knock; scaled by landing speed, with an extra belly-jiggle on hard landings |
| Mew (`mew(pitch)`) | A sawtooth sweeping 900 → 1400 → 1000 Hz with vibrato through a moving band-pass formant, plus a pure sine underneath |
| Low meow (`meowLow`) | The same idea about two octaves lower with a rolled start; played when Barnaby loafs |
| Rewind chime (`rewind`) | A descending then ascending run of inharmonic bell tones and a filtered-noise swoosh, through a private feedback delay that is torn down afterwards |
| Marimba | Sine fundamental plus a quickly dying partial at 4× |
| Kalimba | Two slightly detuned sines plus a tiny noise pluck |
| Others | `collect`, `shatter`, `boing`, `lever`, `click`, `chime`, `success`, `splash`, `poof`, `swap`, `tick`, `gong`, `victoryFanfare`, and the `liftStart` / `quakeRumble` loops |

### Music scheduler

The score is generated, not sequenced. A `setInterval` every 25 ms (`SCHEDULER_INTERVAL_MS`)
schedules any sixteenth notes that fall within the next 0.1 s (`SCHEDULE_AHEAD`) on the audio
clock, so timing does not depend on frame rate.

- **Tempo.** `bpm = 92 + (132 - 92) × urgency`. The game calls `audio.setUrgency(clockFraction)`
  once per second of heist time; the scheduler glides toward the target so the tempo never jumps.
  Off-beat sixteenths are delayed by 10% for a light swing.
- **Bars.** At the start of each bar `makeBarPlan()` picks the chord from an 8-bar progression for
  the current mood and fills four 16-slot lanes: bass marimba, kalimba accompaniment on chord
  tones, a melody, and (room 2 only) a bubbly counter-melody.
- **Melody.** Rhythm motifs are kept in four slots and reused with occasional single-note changes,
  so the tune repeats without looping exactly. Pitches walk a pentatonic scale, starting each bar
  on a chord tone near where the last bar ended.
- **Moods.** `room1`, `room2`, `room3` and `victory` are set by the game (`G.enterRoom`,
  `G.victory`). A mood change waits for the next bar line. Room 3 uses a minor-tinged progression
  and scale and adds a clockwork tick-tock. The `title` mood plays on the title screen from the
  first key or pointer press (browsers keep audio locked until a gesture); pressing Start stops it
  so the room 1 theme begins at once. Music stops on the pause and fail screens and restarts on
  resume or when cozy mode is chosen.
- **Urgency layer.** Above 0.8 urgency a soft ticking joins on the even sixteenths. Separately, the
  game plays a `tick` effect every second once the clock passes 90%.
- If the tab was throttled and the scheduler fell more than 0.25 s behind, it skips ahead instead
  of firing a burst of late notes.

## Rendering and look

The storybook look comes from a few cheap techniques rather than post-processing.

- **Toon shading.** `toon()` in `paint.js` makes a `MeshToonMaterial` with a shared 4-step
  gradient map (`gradientMap()`), so light falls off in soft bands. The cats use their own 4-step
  ramp with vertex colors.
- **Painted canvases.** `paintTexture()` draws a base color, an optional pattern (`stripes`,
  `planks`, `tiles`, `rug`) and about 70 translucent elliptical dabs onto a 256×256 canvas, wrapped
  at the edges so it tiles. `painted()` wraps that in a toon material, and `scaleBoxUVs()` rescales
  each box's UVs so the brushwork stays the same size on every surface. A seeded RNG (`rng`) makes
  the world identical on every run.
- **Lighting.** A warm hemisphere light, one warm directional sun casting PCF soft shadows, and a
  cool lavender directional rim light from behind the dollhouse. Background and fog are the same
  peach color so distance fades into the page.
- **Sunbeams.** `sunWindow()` in `level.js` builds a glowing window, two crossed additive planes
  with a fading gradient (`beamTexture()`) slanting down to the floor, and a warm additive patch
  where the light lands. The patch positions are also what Barnaby's AI looks for when he wants a
  nap. There are seven windows: three in room 1, two each in rooms 2 and 3.
- **Particles.** One `THREE.Points` object with 520 slots and a small custom shader. The first 130
  slots are dust motes that drift forever in a box that follows the camera. The rest are a ring
  buffer for `G.burst()`: landing puffs, slam rings, pickup sparkles, splashes, rewind shimmer,
  victory sparkles.
- **Cats.** `cats.js` bakes each cat's static parts (spheres, cones, tufts) into merged
  vertex-colored geometries, cached at module level, and animates a handful of child nodes by
  blending toward named poses (`idle`, `walk`, `jump`, `fall`, `slam`, `loaf`, `purr`, `nap`,
  `watch`, `eat`, `scramble`, `launched`). The engine owns the root transform and applies
  squash-and-stretch as a non-uniform scale. `setFluff(f)` reveals and grows Barnaby's fluff tufts
  as he collects sunbeams. The ghost is a second Jessie built with a translucent lavender material.
- **Signs and bubbles.** `makeSign()` draws wrapped text on a rounded parchment canvas and returns
  a `Sprite`, so signs always face the camera. Level signs fade in when the active cat is within
  about 9 units and their condition holds. The same function makes the "Zzz…", "so late!!" and
  "mew!" bubbles and the "F" prompt over levers.
- **Pixel ratio** is capped at 2.

## Game states and UI

`G.state` is one of `title`, `play`, `pause`, `victory`, `fail`.

```mermaid
stateDiagram-v2
  [*] --> title
  title --> play: Start button, Enter or Space
  play --> pause: P or Esc
  pause --> play: P, Esc or the resume button
  play --> fail: clock reaches 6 PM
  fail --> play: keep going without the clock
  fail --> title: retry reloads the page
  play --> victory: active cat passes the open Dinner Gate
  victory --> title: play again reloads the page
```

The HUD is plain DOM over the canvas: the dinner clock (an SVG dial whose hands are rotated from
the clock fraction), the objective line, sunbeam and second counters with the current rewind
window, a card listing the active cat's keys, toasts for one-off messages, a room-name banner, and
a mute button. `updateHud` only touches the DOM when a value changes.

## Test hooks

`game.js` exposes the state object as `window.__game`. The walkthrough test uses:

| Hook | Purpose |
| --- | --- |
| `G.sim(seconds, bot)` | Run the fixed-step tick synchronously for that much game time. `bot(G, t)` returns an input object for each step, or `false` to stop early. Only works in the `play` state. |
| `G.level.P` | The puzzle flags |
| `G.level.debug` | References to the chandelier, paw button, chimes, plates, lifts, gates, bridge and tile, for aiming |
| `G.barn`, `G.jess`, `G.activeCat()` | Cat state (position, `grounded`, `ground`, `loaf`, ...) |
| `G.ghostSample()`, `G.rewindWindow()` | What the rewind would do right now |
| `G.state`, `G.room`, `G.heist`, `G.sun`, `G.sec`, `G.fps` | Progress and statistics |
| `G.bot` | Optional function merged into live keyboard input every tick |

`G.sim` calls the same `tick` function as the frame loop with the same step size, so a scripted run
exercises the real physics and puzzle code. See [TESTING.md](TESTING.md).
