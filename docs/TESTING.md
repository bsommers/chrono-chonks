# Testing

The game has one test, and it plays the game. `tests/walkthrough.mjs` opens the real page in
Chrome, drives both cats through all three rooms with a scripted bot, and checks every puzzle
trigger along the way, plus a set of things that must *not* be possible.

## Running it

```sh
npm test                               # headless
node tests/walkthrough.mjs --headed    # watch it play in a visible browser window
node tests/walkthrough.mjs --shots     # also write screenshots into assets/
```

A passing run prints one `ok` line per check and ends with `All checks passed`. Any failure prints
`FAIL` for that check and the process exits with status 1. A run takes well under a minute.

```
Room 1 — The Sunbeam Carpet Canyon
  ok  cats start on the floor
  ok  GATE: Jessie cannot scramble the book wall
  ok  plate does nothing while the tile is intact
  ok  Tummy Slam shatters the cracked tile
  ...
bot finished in 164s of heist time · sunbeams 3 · seconds 3 · renderer ~60 fps
  ok  no console errors or failed requests

All checks passed
```

### Requirements

- **Node.js**, recent enough for ES modules and top-level `await`.
- **Playwright.** It is not listed in `package.json`, so the test looks for it in this order:
  1. a local `playwright` package,
  2. a local `playwright-core` package,
  3. a globally installed `playwright`, or the copy bundled with a globally installed
     `@playwright/cli`, found by asking `npm root -g`.

  The simplest setup is `npm install --no-save playwright` in the repository root.
- **A browser.** The test first tries Playwright's own Chromium
  (`npx playwright install chromium`). If that fails to launch, it falls back to the Chrome
  installed on the machine (Playwright's `chrome` channel).

You do not need to run `npm start` first. The test starts its own static file server for the
repository root on a random local port and shuts it down at the end.

## How the bot works

### Fast-forwarding the real simulation

The game exposes its state as `window.__game` (called `G` below). The key hook is:

```js
G.sim(seconds, bot)
```

This runs the game's fixed 120 Hz `tick` synchronously for the given amount of game time. Before
each step it calls `bot(G, t)`, which returns an input object such as `{ mx: 1, jump: true }`, or
`false` to stop early. It is the same `tick`, the same step size and the same physics, AI and puzzle
code as normal play; only rendering is skipped. A scripted run through the whole game therefore
takes a few seconds of wall time while covering a couple of minutes of game time.

Input fields are `mx`, `mz` (movement, each -1 to 1), `jump`, `jumpHeld`, `e`, `f`, `q`, `qEdge`
and `swap`.

### Helpers

The test installs a few helpers in the page as `window.H`:

| Helper | What it does |
| --- | --- |
| `H.wait(seconds, held)` | Simulate with the same input held throughout (for example `{ q: true }` to purr) |
| `H.tap(input)` | Apply an input for one step, as a key press would |
| `H.swapTo(name)` | Swap cats if the named cat is not already active |
| `H.nav(x, z, opts)` | Walk the active cat to a point, slowing as it arrives. If it stops making progress it hops and holds jump, which for Jessie means a wall-scramble. Options: `tol`, `timeout`, `jump: false`, `air` |
| `H.P()` | The puzzle flags, `G.level.P` |
| `H.pos(cat)` | A rounded position, for failure messages |

`G.level.debug` exposes the objects the bot needs to aim at or inspect: the chandelier state, paw
button, chime pads, plates, lifts, gates, bridge and tile.

### Rewinding by watching the ghost

The bot does not time its rewinds. It does what a player is told to do: it simulates until
`G.ghostSample()` (the position a rewind would send Jessie to) is on the paw button or the first
chime pad, then presses E. If the rewind window or the level layout changes, the bot adapts in the
same way a player would.

### Real keyboard events

Before the scripted run, the test sends actual key events through Playwright (hold D, press Space,
press Tab, press P) and checks that Barnaby moved, hopped, the cats swapped, and the pause screen
opened and closed. This covers the `keydown` handling that `G.sim` bypasses.

The same section checks the music state through `G.audio.isMusicOn()` and `G.audio.getMood()`: a
key press on the title screen starts the title theme, Start switches to the room 1 theme, and the
music stops on the pause and fail screens and restarts on resume and in cozy mode. To reach the fail
screen the test pushes the heist clock past 6:00, picks "keep going without the clock", then puts
the clock back so the rest of the route is timed as usual. These checks read the game's music state;
they do not listen to the output.

## What it asserts

43 checks in total.

**Music and input (6)**

1. Title: the first key press starts the title theme
2. Start: music switches to the room 1 theme
3. Real keyboard: D moves, Space hops, Tab swaps
4. Real keyboard: P pauses and resumes
5. Pause: music stops, and restarts on resume
6. Fail: music stops, and restarts in cozy mode

**Room 1: The Sunbeam Carpet Canyon (17)**

7. Cats start on the floor
8. GATE: Jessie cannot scramble the book wall
9. The plate does nothing while the tile is intact
10. Tummy Slam shatters the cracked tile
11. Barnaby on the brass plate opens the book-gate
12. The gate closes again if he walks off (no solo sneaking through)
13. Barnaby stays on the plate by himself while Jessie goes through
14. GATE: Jessie cannot scramble the book wall even from loafed Barnaby
15. Jessie pulls the lever: the gate locks open
16. GATE: Barnaby cannot hop the plateau without the cushion
17. Purr-Quake drops the cushion
18. Barnaby climbs the cushion, then the plateau
19. A slam with an empty spoon launches nobody
20. Jessie waits in the spoon bowl when you swap away
21. The spoon catapult flings Jessie onto the bookcase
22. The bookcase lever powers the dumbwaiter
23. The dumbwaiter carries both cats to room 2

**Room 2: The Countertop Archipelago (12)**

24. Falling in the sink respawns on dry land
25. Barnaby reaches the cutting-board island
26. GATE: Barnaby cannot island-hop the sponge (it only holds a tiny cat)
27. The second catapult flings Jessie to the spice shelf
28. GATE: the cord without a rewind does not latch (the chandelier swings back)
29. GATE: a sink dunk after the cord does not respawn Jessie on the paw button
30. GATE: Jessie cannot climb back to the shelf from the chandelier
31. Relaunch, then paw button, chandelier, cord and Tardy Rewind latches it
32. The dish-rack bridge rises and Barnaby crosses the sink
33. Lift 2 stays off without the wind-up key
34. Purr-Quake drops the key; Barnaby grabs it
35. The west dumbwaiter carries both cats to room 3

**Room 3: The Grandfather Clockwork Canopy (7)**

36. GATE: Jessie cannot scramble the brass ledge alone
37. Loaf-Barnaby is a step: Jessie scrambles up to the lever
38. Barnaby waddles through and anchors the heavy plate
39. GATE: the chimes cannot be rung together on foot
40. Ring one, dash, ring the other, Tardy Rewind: the Dinner Gate opens
41. Victory: both cats at the salmon kibble
42. The victory panel is shown

**Whole run (1)**

43. No console errors, page errors or failed requests (failed requests to Google Fonts are
    ignored)

Checks labelled **GATE** are negative tests. Each one tries a specific shortcut and asserts that it
fails, which is what shows a puzzle really needs the intended solution rather than merely permitting
it. They are also the checks most likely to catch a tuning change: give Jessie more scramble fuel and
check 32 fails before any player notices.

The final summary line reports the heist time the bot used, the collectibles it happened to pick up
on its route, and the renderer's smoothed frame rate.

## Screenshots

With `--shots`, the test saves five 1280×720 images into `assets/` at fixed points in the run:
`shot-title.png`, `shot-room1.png`, `shot-room2.png`, `shot-room3.png` and `shot-victory.png`. It
waits 1.4 seconds of real time before each so the camera has settled. These are the images used in
the README and on the landing page, so regenerate them after any visual change.

## Adding a check

Checks are written inline, in play order. Each one runs a function inside the page and returns a
boolean:

```js
check('Purr-Quake drops the cushion', await ev(() => {
  H.nav(0.3, -1.5);          // walk Barnaby under the shelf
  H.wait(2.4, { q: true });  // hold Q
  H.wait(1.5);               // let the cushion fall
  return H.P().cushionDown;
}));
```

To add one:

1. Find the place in the run where the game is in the state you need. Checks depend on the ones
   before them: the bot is playing one continuous game.
2. Drive the cats with `H.nav`, `H.tap`, `H.wait` and `H.swapTo`, or call `G.sim` directly with
   your own input function for anything unusual.
3. Return a boolean built from `H.P()` flags, cat state (`G.barn`, `G.jess`) or `G.level.debug`.
   Prefer asserting on a puzzle flag over a position.
4. Pass a third argument to `check` with some JSON (positions are useful) so a failure explains
   itself.
5. If you need to aim at something new in the level, add it to `L.debug` at the bottom of
   `play/js/level.js`. If your puzzle has new progress state, put it in `L.P`.
6. Leave the bot where the next check expects it, or adjust the next check's route.

For a new puzzle, add a GATE check as well as the positive one.

Put anything the test should be able to observe in the fixed-step code (`tick`, `L.tickMovers`,
`L.tickLogic`). Code in the per-frame functions (`updateVisuals`, `L.visual`) does not run during
`G.sim`.

## Known limits

- **Audio is not listened to.** The page creates a real `AudioContext` when the test clicks Start
  and the test would catch an exception or console error from the audio code, but nothing checks
  what the game sounds like. Judge sound by ear.
- **Frame rate is reported, not asserted.** The `renderer ~NN fps` figure at the end is
  informational. It depends on the machine and on whether headless Chrome gets a GPU, so it is not
  a pass or fail condition. Check performance in a normal browser window.
- **Visuals are not compared.** Screenshots are saved for people to look at; there is no image
  diffing.
- **Gates cover specific shortcuts, not all of them.** The run proves the intended route works and
  that the listed skips fail. It cannot prove no other route exists.
- **Most input is injected.** Apart from the two keyboard checks, input goes straight into the
  simulation. Per-key details such as the E, Q and F bindings are not exercised through real key
  events.
- **The clock is only tested by forcing it.** The fail screen and cozy mode are reached by setting
  the clock past 6:00, not by playing for 12 minutes.
- **One browser, one size.** The run uses Chrome at 1280×720. Other browsers and narrow windows
  are not covered.
- **Only macOS has been run.** `--use-angle=metal` is passed on macOS only, and Linux and Windows
  use Chromium's default graphics backend, but the test has not been run on either. A machine
  without a GPU may report a lower frame rate.

## Manual checks worth doing

Before a release, play through once in a real browser and confirm the things the bot cannot:

- Sound effects and music play, the music changes between rooms and speeds up late in the hour.
- The frame rate is smooth while moving and during the catapult flights.
- Signs are readable and the HUD fits at a small window size.
- Letting the clock run out shows the 6:00 screen, and "Keep going without the clock" works.
