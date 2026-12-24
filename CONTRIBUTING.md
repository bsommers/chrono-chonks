# Contributing

Thanks for wanting to help two cats get their dinner. This is a small project and the process is
light.

## Run it locally

```sh
git clone https://github.com/bsommers/chrono-chonks.git
cd chrono-chonks
npm start        # python3 -m http.server 8080
```

Open <http://localhost:8080/play/>. Edit a file, reload the page. There is no build step and no
dependencies to install for the game itself. It must be served over http because it uses ES modules.

## Code style

- Plain, unminified ES modules. No bundler, no transpiler, no framework. What is in `play/js/` is
  exactly what the browser runs.
- No new runtime dependencies. three.js is vendored in `play/vendor/`; leave those files as they
  are.
- No binary art or audio assets. Models, textures and sounds are generated in code
  (`cats.js`, `paint.js`, `audio.js`).
- Two-space indentation, single quotes, semicolons. Match the file you are editing.
- Keep the module boundaries: `game.js` owns cats, physics, input, camera and UI; `level.js` owns
  the world and every puzzle rule. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- Gameplay logic belongs in the fixed-step tick (`tick`, `L.tickMovers`, `L.tickLogic`). Per-frame
  functions (`updateVisuals`, `L.visual`) are for cosmetics only, because the test bot does not run
  them when it fast-forwards.

## Before you open a pull request

Run the walkthrough and make sure every line says `ok`:

```sh
npm test
```

It needs Playwright; see [docs/TESTING.md](docs/TESTING.md) for setup. If you change a puzzle, a
tuning number or level geometry, expect to update the bot's route in `tests/walkthrough.mjs`, and
add a check for anything new. If you change how the game looks, regenerate the screenshots with
`node tests/walkthrough.mjs --shots`.

If your change alters keys, numbers or behavior described in `README.md` or `docs/`, update those
in the same pull request.

## How to add things

All of this happens inside `buildLevel(G)` in `play/js/level.js`.

### A sign

```js
sign('Text for the sign\nsecond line', x, y, z, () => !P.someFlag);
```

The last argument decides when the sign is allowed to show. Signs fade in when the active cat is
within about 9 units. Use `\n` for line breaks; pass `{ fontSize: 30 }` as a sixth argument for long
text.

### A collectible

Add a coordinate to the `pickup('sun', ...)` or `pickup('sec', ...)` lists near the
"collectibles" comment. Totals shown in the HUD are counted automatically. Sunbeams can only be
picked up by Barnaby and Lost Seconds only by Jessie, so place them where that cat can reach.

### A puzzle

1. Add a flag to `L.P` (for example `myDoorOpen: false`). The test asserts on these.
2. Build the geometry with `box(...)` (painted and solid), `invisible(...)` (collision only) or
   `prop(...)` (decoration only). Mark floors a cat may respawn on with `{ safe: true }` and anything
   that moves with `{ mover: true }`.
3. Use the shared pieces where they fit: `lever(x, y, z, onPull)`, `gate(...)`, `lift(...)`,
   `catapult(...)`, or push an entry onto `L.quakeTargets` for something Purr-Quake can shake down.
4. Put trigger checks in `L.tickLogic` and anything that moves a solid in `L.tickMovers`
   (use `moveSolid` so cats standing on it are carried).
5. Add a line to `L.objective(room)` and a hint `sign(...)`.
6. If the test bot needs to aim at it, expose it through `L.debug`.
7. Add a check to `tests/walkthrough.mjs`, ideally with a "GATE" check proving the puzzle cannot be
   skipped.

### A room

Rooms are stacked 12 units apart. To add one, append an entry to `ROOMS` (`name`, `base` height,
music `mood`), build its shell and floor, and connect it with a `lift(...)` whose `toRoom` is the new
index. You will also need to extend `roomOf()` in `game.js` (it maps a cat's height to a room
index for the objective text and camera clamp), add a branch to `L.objective`, and either reuse a
music mood or add one to `MOOD_NAMES` and `PROGRESSIONS` in `audio.js`.

## Reporting bugs

Open an issue with what you did, what you expected, what happened, and your browser and operating
system. If a cat got stuck somewhere, a screenshot helps a lot.

## License

By contributing you agree that your contribution is licensed under the
[Apache License 2.0](LICENSE), the same as the rest of the project.
