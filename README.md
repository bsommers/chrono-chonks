<p align="center">
  <img src="assets/logo.svg" width="120" height="120" alt="Chrono-Chonks logo">
</p>

<h1 align="center">Chrono-Chonks &amp; The Tardy Jessie</h1>

<p align="center">
  A cozy storybook 3D puzzle platformer for the browser: one very round cat, one very late cat,<br>
  and a treat heist that has to be finished before the Grandfather Clock of Dinner strikes 6:00.
</p>

<p align="center">
  <a href="https://bsommers.github.io/chrono-chonks/play/"><strong>Play it in your browser</strong></a>
  &nbsp;·&nbsp;
  <a href="https://bsommers.github.io/chrono-chonks/">Project page</a>
  &nbsp;·&nbsp;
  <a href="docs/HOWTO-PLAY.md">How to play</a>
  &nbsp;·&nbsp;
  <a href="docs/ARCHITECTURE.md">Architecture</a>
</p>

![Title screen](assets/shot-title.png)

You drive one cat at a time and swap with <kbd>Tab</kbd>. Barnaby is heavy and can slam, purr and
loaf. Jessie is tiny, fast, and can snap back to where she was two seconds ago. Every puzzle in the
three rooms needs both of them.

No install, no build step, no asset files: the models, textures, sounds and music are all generated
in code with [three.js](https://threejs.org/) and the Web Audio API. A keyboard is required.

## Screenshots

| The Sunbeam Carpet Canyon | The Countertop Archipelago |
| --- | --- |
| ![Room 1](assets/shot-room1.png) | ![Room 2](assets/shot-room2.png) |

| The Grandfather Clockwork Canopy | Salmon kibble for two |
| --- | --- |
| ![Room 3](assets/shot-room3.png) | ![Victory](assets/shot-victory.png) |

The screenshots are produced by the test bot (`node tests/walkthrough.mjs --shots`), so they always
show the real game.

## The duo

### Barnaby, the Chonk

A fat orange tabby with slow acceleration, real momentum and a squash-and-stretch belly. His hop is
under one unit high, so ledges that Jessie skips over are walls to him.

| Key | Ability | What it does |
| --- | --- | --- |
| <kbd>E</kbd> | Tummy Slam | A short hop followed by a fast belly-flop (press it in mid-air to slam straight down). Shatters the cracked tile and fires spoon catapults. |
| <kbd>Q</kbd> (hold) | Purr-Quake | He stands still and purrs. After about 1.3 seconds (less once he has collected sunbeams), loose things on a nearby high shelf fall off. |
| <kbd>F</kbd> | Loaf Mode | Toggle. He becomes an immovable loaf: a step only Jessie can stand on. (He already stays on a pressure plate by himself when you swap to Jessie.) |

When you are driving Jessie he follows along, and if left alone for a couple of seconds near a
sunbeam he walks into it and naps.

### Jessie, the Tardy One

A miniature blue-gray cat who is always running late. She is quick, hops higher than Barnaby, and
can scramble up walls for a short burst.

| Key | Ability | What it does |
| --- | --- | --- |
| <kbd>E</kbd> | Tardy Rewind | Snaps her back to her lavender ghost: the spot she stood on 2.0 seconds ago. Anything she pulled, pressed or collected stays done. |
| <kbd>F</kbd> | Pull | Pulls the nearest lever or cord (an "F" prompt floats over it when she is in range). |
| <kbd>Space</kbd> (hold) | Wall-scramble | Hold jump while pressed against a wall in mid-air to scrabble upward for up to 0.4 seconds. |
| <kbd>Q</kbd> | Mew | A tiny mew. Purely for morale. |

When you are driving Barnaby she trails 1.5 seconds behind him, and when she has nothing to do she
checks an imaginary wristwatch and mews "so late!!".

## Controls

| Key | Action |
| --- | --- |
| <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> or arrow keys | Move |
| <kbd>Space</kbd> | Hop (as Jessie: hold against a wall to scramble) |
| <kbd>Tab</kbd> | Swap cats |
| <kbd>E</kbd> | Tummy Slam (Barnaby) / Tardy Rewind (Jessie) |
| <kbd>Q</kbd> | Purr-Quake, hold (Barnaby) / mew (Jessie) |
| <kbd>F</kbd> | Loaf Mode (Barnaby) / pull levers and cords (Jessie) |
| <kbd>P</kbd> or <kbd>Esc</kbd> | Pause (the pause screen lists every ability) |
| <kbd>M</kbd> | Mute |
| <kbd>Enter</kbd> or <kbd>Space</kbd> | Start, on the title screen |

## The three rooms

The house is a three-storey dollhouse seen from the front. Rooms are stacked vertically and joined
by dumbwaiter lifts.

1. **The Sunbeam Carpet Canyon.** Slam a cracked tile to uncover a pressure plate, hold a gate of
   overdue library books open while Jessie slips through to lock it, purr a cushion off a shelf to
   make a step, then fling Jessie off a wooden-spoon catapult to the lever on top of the bookcase.
2. **The Countertop Archipelago.** Two counters either side of a sudsy sink. Fling Jessie to the
   spice shelf, ride the chandelier, and use Tardy Rewind to be on the paw button and the chandelier
   at the same time. A dish-rack bridge rises; shake down the wind-up key to power the second lift.
3. **The Grandfather Clockwork Canopy.** Use loafed Barnaby as a step so Jessie can scramble a
   brass ledge, park him on the heavy plate, then ring two distant chimes at once with a rewind. The
   Dinner Gate opens onto a giant bowl of salmon kibble.

A full spoiler-tagged walkthrough is in [docs/HOWTO-PLAY.md](docs/HOWTO-PLAY.md).

## Collectibles

| Collectible | Count | Who can collect | Effect |
| --- | --- | --- | --- |
| Golden Sunbeam | 10 | Barnaby | He gets visibly fluffier and up to 14% bigger, his Tummy Slam shakes the screen harder, and his Purr-Quake works up to 60% faster. |
| Lost Second | 8 | Jessie | Each adds 0.2 seconds to her rewind window (2.0 seconds at the start, 3.6 with all eight). |

Neither is required to finish. The victory screen reports how many you found and how much time was
left on the clock.

## The clock

The heist runs from 5:00 to 6:00 PM on the dinner clock, which takes 12 real minutes. The music
speeds up from 92 to 132 BPM as 6:00 approaches. If the clock strikes six you can retry, or choose
"Keep going without the clock" and finish at your own pace.

## Quick start

```sh
git clone https://github.com/bsommers/chrono-chonks.git
cd chrono-chonks
npm start            # runs: python3 -m http.server 8080
```

Then open <http://localhost:8080/play/>.

There is nothing to install or build. The game is plain ES modules, so it has to be served over
http: opening `play/index.html` straight from disk (`file://`) will not work. Any static file server
pointed at the repository root will do.

## Testing

```sh
npm test                               # headless run of the whole game
node tests/walkthrough.mjs --headed    # watch the bot play
node tests/walkthrough.mjs --shots     # also regenerate assets/shot-*.png
```

`tests/walkthrough.mjs` starts its own local server, opens the game in Chrome through Playwright and
plays all three rooms with a scripted bot. It runs 43 checks: every puzzle trigger, a set of
"you must not be able to skip this" gates, real keyboard input, and the victory screen. It needs
Playwright to be available (see [docs/TESTING.md](docs/TESTING.md)).

## Project layout

```
index.html            GitHub Pages landing page
site/                 landing page CSS and JS
assets/               logo, favicon, social card, screenshots
play/
  index.html          game page shell: canvas, HUD, title/pause/fail/victory overlays
  css/game.css        HUD and overlay styles
  js/game.js          engine: loop, physics, cats, input, companion AI, camera, particles, HUD
  js/level.js         the three rooms and every puzzle rule
  js/cats.js          procedural animated cat models
  js/audio.js         procedural sound effects and the marimba/kalimba score
  js/paint.js         painted textures, toon materials, floating signs
  vendor/             three.js r180 (MIT)
tests/walkthrough.mjs headless bot that plays and checks the whole game
docs/                 architecture, design, player guide, testing
```

## Tech notes

- **Rendering:** three.js r180, vendored in `play/vendor/` and loaded through an import map. Toon
  materials with a 4-step gradient, canvas-painted textures, soft shadow maps, additive sunbeam
  shafts, and one particle system that also carries the drifting dust motes.
- **Simulation:** fixed 120 Hz step, axis-aligned box collision written for this game (no physics
  library). The simulation can be fast-forwarded with scripted input, which is how the test bot
  plays a full run in a few seconds.
- **Audio:** everything is synthesized with Web Audio. There are no audio files. The score is
  generated bar by bar and scheduled slightly ahead of time.
- **Fonts:** the page asks Google Fonts for Baloo 2 and Fraunces. If they do not load, the game
  falls back to system fonts after 1.5 seconds. Everything else is served from this repository.
- **Input:** keyboard only. There are no touch or gamepad controls.

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how it works,
[docs/DESIGN.md](docs/DESIGN.md) for why the puzzles are tuned the way they are.

## Documentation

| Document | What is in it |
| --- | --- |
| [docs/HOWTO-PLAY.md](docs/HOWTO-PLAY.md) | Player guide, tips, and a spoiler-tagged walkthrough |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Modules, the tick, collision, rewind, AI, camera, audio, rendering |
| [docs/DESIGN.md](docs/DESIGN.md) | Design intent and the tuning numbers that gate each puzzle |
| [docs/TESTING.md](docs/TESTING.md) | How the walkthrough bot works and what it checks |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Running locally, code style, adding a room, puzzle or sign |
| [CHANGELOG.md](CHANGELOG.md) | Release history |

## Credits

- Game design, code, art and audio: Bill Sommers. All models, textures, sounds and music are
  generated procedurally by the code in this repository.
- [three.js](https://threejs.org/) r180 by the three.js authors, MIT License
  (see [play/vendor/THREE-LICENSE](play/vendor/THREE-LICENSE)).
- Typefaces Baloo 2 and Fraunces, loaded from Google Fonts.

## License

Chrono-Chonks & The Tardy Jessie is released under the [Apache License 2.0](LICENSE).
See [NOTICE](NOTICE) for attribution. The vendored copy of three.js in `play/vendor/` is under the
MIT License.
