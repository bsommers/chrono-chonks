# Changelog

All notable changes to this project are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-24

Initial release.

### Added

- Two playable cats with single-player swapping (Tab) and a companion AI for whichever cat you are
  not driving.
  - Barnaby: Tummy Slam, Purr-Quake, Loaf Mode, squash-and-stretch landing physics.
  - Jessie: Tardy Rewind with a lavender ghost and trail, wall-scramble, lever and cord pulling.
- Three connected rooms joined by dumbwaiter lifts: The Sunbeam Carpet Canyon, The Countertop
  Archipelago and The Grandfather Clockwork Canopy.
- Puzzles: cracked tile and pressure plate, book-gate and lever, purr-quaked cushion, two spoon
  catapults, chandelier and paw-button latch, dish-rack bridge, wind-up key, loaf step and brass
  ledge, heavy plate and twin chimes, the Dinner Gate.
- Collectibles: 10 Golden Sunbeams (Barnaby grows fluffier and his
  Purr-Quake gets faster) and 8 Lost Seconds (each adds 0.2
  seconds to Jessie's rewind window).
- A 12-minute dinner clock with a fail screen and a "keep going without the clock" option.
- Procedural Web Audio: purr, thud, mews, rewind chime, lever, catapult, splash, gong and other
  effects, plus a generated marimba/kalimba score that speeds up as 6:00 approaches.
- Title, pause, fail and victory screens, a HUD with clock, objective and counters, floating hint
  signs, and a camera that frames both cats.
- A headless walkthrough test (`npm test`) that plays the whole game and checks every puzzle and
  gate.
- GitHub Pages landing page and documentation.

[1.0.0]: https://github.com/bsommers/chrono-chonks/releases/tag/v1.0.0
