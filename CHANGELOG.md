# Changelog

All notable changes to this project are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed

- The first gate is easier. Barnaby now stays on a pressure plate by himself when you swap to
  Jessie, so loafing first is no longer required (it still works). The cracked tile accepts a
  Tummy Slam from further away, the plate and lever reach are larger, and the room 1 hints say
  what to do in order. Stepping Barnaby off the plate now shows a hint that the gate cannot be
  outrun and Jessie should go through instead.

### Fixed

- Music now stops on the pause and fail screens and restarts on resume or when you keep going
  without the clock.
- The title theme is now heard: it starts on the first key or pointer press on the title screen.
- The walkthrough test no longer assumes macOS. The Metal graphics flag is passed on macOS only,
  and a global Playwright is found through `npm root -g` instead of fixed Homebrew paths.

### Added

- Four walkthrough checks for the music state (title, start, pause, fail), 43 in total.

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
