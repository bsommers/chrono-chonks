# Design notes

What the game is trying to be, why each puzzle is built the way it is, and the numbers that make
the puzzles hold. Every number here comes from the code; the file and the name it lives under are
given so it can be checked. Derived values (such as a hop height worked out from a jump speed) are
marked as derived.

This page contains spoilers for every puzzle.

## Premise

Two cats, an oversized house, one hour until dinner. Barnaby and Jessie climb a three-storey
dollhouse (a carpet canyon, a kitchen counter, the inside of a grandfather clock) to reach a giant
bowl of salmon kibble before the Grandfather Clock of Dinner strikes 6:00 and the diet kibble is
served instead.

The tone is cozy rather than tense. The clock is there to give the music somewhere to go and the
ending a number to report. Running out of time offers "Keep going without the clock" next to
"Try the heist again", falling in the sink costs a few seconds, and nothing in the house can hurt a
cat.

## One player, two cats

The game is co-op for one person. You drive one cat and swap with Tab; the other one keeps itself
busy. That puts two requirements on the design:

1. **The cats must be good at different things**, or swapping is a chore instead of a decision.
2. **The cat you are not driving must be predictable**, or puzzles that depend on where it is
   standing fall apart the moment you swap.

### The asymmetry

| | Barnaby | Jessie |
| --- | --- | --- |
| Feel | Heavy: slow to start, slow to stop, big squash on landing | Light: near-instant starts and stops |
| Top speed | 4.6 | 7.2 |
| Acceleration / braking | 13 / 7 | 60 / 55 |
| Air control | 40% | 70% |
| Hop height (derived) | 0.95 | 1.28 |
| Size (half-width × height) | 0.62 × 1.05 | 0.26 × 0.5 |
| Verbs | Slam, purr, loaf | Rewind, pull, scramble |
| What the verbs are for | Changing the world by weight | Being somewhere else |

Source: the two `makeCat(...)` calls in `boot()` in `play/js/game.js`, with `GRAVITY = 25`. Hop
height is `jumpV² / (2 × GRAVITY)`.

Barnaby's verbs all apply force to the room: break it, shake it, sit on it. Jessie's verbs are all
about position: get up there, pull that, be back here. No ability is shared, and only Jessie can
operate levers and cords (`F` is Loaf Mode for Barnaby), so neither cat can finish a room alone.

Collectibles follow the same split. Golden Sunbeams can only be picked up by Barnaby and Lost
Seconds only by Jessie (`L.tickLogic` in `play/js/level.js`), so exploring with each cat is
rewarded separately.

### Making the companion predictable

The companion AI (`aiInput` in `game.js`) is deliberately limited. It follows on flat ground, hops
small obstacles, refuses to walk off edges, and never uses an ability. Two rules matter most for
puzzles:

- **Loaf Mode pins Barnaby.** A loafed Barnaby ignores the follow behavior entirely.
- **Barnaby holds plates by himself.** Plates only care that he is standing on them. When he is
  left on a plate that is still needed (the room 1 plate until the gate is locked, the heavy plate
  until the Dinner Gate opens), `L.barnWantsStay` keeps him there instead of following Jessie.
  Loafing on a plate is therefore optional. This was added after the first gate proved too hard:
  players who swapped without loafing had the gate close as Jessie reached it.
- **Jessie waits where a puzzle needs her.** `L.wantsStay` keeps her still in a spoon bowl, on the
  paw button and on the chandelier.

Personality is layered on top of that. Barnaby, left idle for 2.2 seconds within 7 units of a sun
patch, walks into it and naps. Jessie follows the position Barnaby had 1.5 seconds ago (`barnHist`)
rather than where he is now, and when idle she checks a wristwatch she does not have. Both
behaviors are harmless to puzzles because they only happen when the cat has nothing else to do.

Lifts are forgiving for the same reason: the companion is teleported aboard after 1.4 seconds
(`L.tickMovers`), so the player is never asked to escort an AI onto a platform.

## Tardy Rewind as a puzzle verb

Rewind moves Jessie to where she was one rewind-window ago and changes nothing else
(`rewind()` in `game.js`). The design consequence is a single puzzle shape that the game teaches
once and then varies:

> Stand at A. Go to B and cause something that lasts a short while. Rewind to A while it is still
> happening.

The lavender ghost exists to make that fair. It is always drawn exactly where a rewind would put
her, so the player never has to count seconds; the instruction is "press E when the ghost is
standing where you want to be". Both rewind puzzles say so on their signs.

Lost Seconds lengthen the window by 0.2 seconds each (`REWIND_PER_SECOND`), from 2.0
(`BASE_REWIND`) up to 3.6 with all eight. A longer window gives more time between leaving A and
pressing E, so collecting them makes both rewind puzzles more forgiving. The 0.6-second cooldown
and the cleared history after each rewind prevent chaining rewinds backwards.

## Why each puzzle needs both cats

### Room 1: The Sunbeam Carpet Canyon

Room 1 introduces every Barnaby ability and the catapult, one at a time, with no time-critical
steps. Tardy Rewind is not needed here.

| Puzzle | Barnaby does | Jessie does | What stops a solo solution |
| --- | --- | --- | --- |
| Cracked tile and book-gate | Slams the tile, stays on the plate | Runs through the gap and pulls the lever | The gate re-closes in about 0.25 s once he leaves the plate, and the plate is more than 2.5 units from the gate. Jessie cannot climb the 5.2-high book wall, even from Barnaby's back. Barnaby cannot pull levers. |
| Cushion | Purr-Quakes it off the shelf | Nothing | The rug plateau is 1.4 high and his hop is 0.95. The cushion (0.7 high) splits the climb into two hops he can make. Jessie does not need it, but she needs him up there for the next step. |
| Spoon catapult | Slams the handle | Sits in the bowl | The lever is on top of a bookcase 5.1 above the plateau. Only the catapult reaches it, and it only fires with Jessie seated and Barnaby slamming. |

### Room 2: The Countertop Archipelago

Room 2 is the first rewind puzzle and the game's set piece: a spoon launch, a chandelier, and
being in two places at once.

| Puzzle | Barnaby does | Jessie does | What it is built on |
| --- | --- | --- | --- |
| Second catapult | Slams the handle | Rides to the spice shelf | The shelf is 6.5 above the counter. |
| Chandelier latch | Nothing | Paw button, drop to the chandelier, pull the cord, rewind onto the button | The latch needs the chandelier swung out and the paw button pressed together. The cord is on the chandelier, 3.7 below the shelf with nothing to scramble up, so she cannot walk back. The spice shelf is not a respawn point, so a dunk in the sink does not put her back on the button either. |
| Wind-up key | Purr-Quakes it off the shelf, crosses the bridge the latch raised | Nothing | The key shelf is more than 4 units above the counter. The sponge and soap islands only hold Jessie (`only: 'jessie'`), so the bridge is Barnaby's only way across the sink. |

### Room 3: The Grandfather Clockwork Canopy

Room 3 combines everything and asks for the rewind under mild time pressure.

| Puzzle | Barnaby does | Jessie does | What stops a solo solution |
| --- | --- | --- | --- |
| Brass ledge | Loafs against it as a step | Hops on his back, scrambles up, pulls the lever | The ledge is 4.0 high and spans the whole room. Jessie alone reaches about 3.5. From his back (1.05 up) she clears it. |
| Heavy plate | Stands on it | Nothing | The chime pads ignore Jessie unless the plate is held down, and only Barnaby counts for the plate. |
| Twin chimes | Holds the plate | Rings one, runs to the other, rewinds to the first | A chime stays lit for 0.9 s. The pads are 10 units apart, at least 1.4 s for Jessie at full speed. |

## The numbers that gate the puzzles

### Heights

| Thing | Value | Where |
| --- | --- | --- |
| Step-up without hopping | 0.3 (0.1 in mid-air) | `stepH` in `boot()`, `resolveHorizontal` in `game.js` |
| Barnaby's hop | 0.95 (derived from `jumpV: 6.9`) | `boot()` in `game.js` |
| Barnaby's slam hop | 1.1 (derived from `jumpV × 1.08`) | `control()` in `game.js` |
| Jessie's hop | 1.28 (derived from `jumpV: 8`) | `boot()` in `game.js` |
| Jessie's wall-scramble | 4.5 units/s upward for 0.4 s of fuel | `control()`, `cat.fuel` in `physics()` |
| Jessie's reach with a scramble | about 3.5 (derived: hop, plus 1.8 of scramble, plus 0.4 of coast) | |
| Loafed Barnaby as a step | 1.05 | `loafSolid` in `tick()` |
| Cushion | 0.7 | the `land()` solid in room 1, `level.js` |
| Rug plateau | 1.4 | room 1, `level.js` |
| Brass ledge | 4.0 | room 3, `level.js` |
| Book wall | 5.2 | room 1, `level.js` |
| Chandelier below the spice shelf | 3.7 (shelf top 18.5, chandelier top 14.8) | `CH` and the spice shelf, `level.js` |

The interesting pair is the scramble reach against the two tall walls. At about 3.5, Jessie falls
short of both the 4.0 ledge and the 5.2 book wall on her own. Standing on Barnaby adds 1.05, for a
reach of about 4.5: enough for the ledge, not enough for the book wall. So the loaf step is the
answer in room 3 and cannot be used to skip the tile and plate in room 1. The walkthrough test
checks all three cases.

The plateau works the same way for Barnaby. Neither his normal hop (0.95) nor his slam hop (1.1)
clears 1.4, even with the 0.1 mid-air step-up. Two hops of 0.7 do.

### Timing

| Thing | Value | Where |
| --- | --- | --- |
| Rewind window | 2.0 s, plus 0.2 s per Lost Second, up to 3.6 s | `BASE_REWIND`, `REWIND_PER_SECOND` in `game.js` |
| Rewind cooldown | 0.6 s | `rewind()` in `game.js` |
| Purr-Quake charge | 1.3 s of purring within 5.5 units, on the floor below; charges up to 60% faster with sunbeams (about 0.8 s with all ten) | `L.quakeTargets`, `L.tickLogic` in `level.js` |
| Purr-Quake decay | Charge drains at half speed when he stops | `L.tickLogic` |
| Book-gate | Opens or closes fully in 0.25 s (`speed = 4` per second) | `gate1` in `level.js` |
| Dinner Gate | Takes about 1.4 s to open (`speed = 0.7`) | `dinnerGate` in `level.js` |
| Chandelier swing out | 1.6 s | `L.tickMovers`, phase `out` |
| Chandelier hold | 2.8 s | phase `hold` |
| Chandelier swing back | 1.6 s | phase `back` |
| Latch window | From 0.3 s after the cord is pulled until the hold ends: about 4.1 s | `CH.willLatch` in `L.tickMovers` |
| Chime stays lit | 0.9 s | `c.lit` in `L.tickLogic` |
| Lift waits for the other cat | 1.4 s, then brings it aboard | `L.tickMovers` |
| Lift speed | 3.2 units/s (a little over 3 s per floor) | `L.tickMovers` |
| Companion Jessie's lateness | 1.5 s | `barnHist` in `tick()` |

**The chandelier.** The latch accepts the paw button at any time from 0.3 s into the swing to the
end of the hold. That is a generous target, because the hard part is elsewhere: the ghost has to
still be on the button when the player presses E, so everything between stepping off the button and
pressing E (walk off the shelf, fall 3.7 units, reach the cord, pull it) has to fit inside the
rewind window. The 0.3-second delay stops a rewind that lands the instant the cord is pulled from
looking like nothing happened.

**The chimes.** Both pads must be lit in the same tick. A pad stays lit for 0.9 s after Jessie
leaves it and the pads are 10 units apart, which is at least 1.4 s at her top speed of 7.2, so
running between them cannot work. With a rewind she is standing on the second pad when she presses
E and arrives at the first one immediately, so the 0.9 s is ample; what she has to manage is
getting from the first pad to the second within the rewind window. At the base 2.0 s that leaves
roughly half a second of slack, and each Lost Second adds 0.2 s.

### Catapults

| | Room 1 | Room 2 | Where |
| --- | --- | --- | --- |
| Launch velocity (sideways, up) | 5.67, 18 | -4.58, 20 | the two `catapult(...)` calls in `level.js` |
| Peak above the spoon (derived) | about 6.5 | 8.0 | |
| Lands on | Bookcase top, 5.1 up | Spice shelf, 6.5 up | |

A launch needs Barnaby's slam to land in the handle zone and Jessie to be grounded in the seat
zone, both within 0.6 of the spoon's height (`L.onSlam`). Jessie is snapped to the centre of the
bowl before launch so the arc is the same every time, and she cannot steer until she lands
(`launchT`), so the flight cannot be fumbled. If nobody is in the bowl, the spoon twangs and a
message says so.

### The clock

| Thing | Value | Where |
| --- | --- | --- |
| Length of the heist | 720 s (12 minutes) for 5:00 to 6:00 | `HEIST_SECONDS` in `game.js` |
| Music tempo | 92 BPM at 5:00 rising to 132 BPM at 6:00 | `BPM_MIN`, `BPM_MAX` in `audio.js` |
| Ticking layer in the music | Past 80% of the clock | `scheduleStep()` in `audio.js` |
| Clock card turns urgent | Past 85% | `updateHud()` in `game.js` |
| One tick per second | Past 90% | `updateHud()` in `game.js` |

The test bot, which knows the solution and never hesitates, finishes in under three
minutes of heist time. Twelve minutes leaves a first-time player room to read the signs, fail a
rewind or two and pick up collectibles.

### Collectibles

| Thing | Value | Where |
| --- | --- | --- |
| Golden Sunbeams | 10 (4, 3, 3 by room) | the `pickup('sun', ...)` list in `level.js` |
| Lost Seconds | 8 (3, 3, 2 by room) | the `pickup('sec', ...)` list in `level.js` |
| Barnaby's growth | Up to +14% model scale, plus fluff tufts | `updateVisuals()` in `game.js`, `setFluff()` in `cats.js` |
| Slam camera shake | 0.55, rising to 0.80 with all sunbeams | `onLand()` in `game.js` |
| Purr-Quake charge rate | ×1.0, rising to ×1.6 with all sunbeams | `L.tickLogic` in `level.js` |

Sunbeams make Barnaby look and feel heavier: a bigger, fluffier model, a harder-hitting slam, and
a Purr-Quake that charges faster. They do not change his collision box, speed or what his slam can
break, and no puzzle requires them. Lost Seconds widen the rewind window, which makes both rewind
puzzles more forgiving.

## Teaching

- **Signs** (`sign(...)` in `level.js`) float next to the thing they describe, name the cat and
  the key, and disappear when that puzzle's flag is set. They fade in only when the active cat is
  near, so the screen shows one or two at a time.
- **The objective line** (`L.objective`) always states the next step for the room the active cat
  is in.
- **Toasts** confirm each state change in words ("Click! The book-gate is locked open…") and
  explain near misses, such as stepping on the paw button while the chandelier is at rest or
  slamming an empty spoon.
- **Order of introduction.** Room 1: slam, plate, lever, purr, catapult. Room 2: rewind.
  Room 3: loaf as a step, then loaf as an anchor and rewind together, a little faster.

## Related

- [ARCHITECTURE.md](ARCHITECTURE.md): how the mechanics above are implemented.
- [HOWTO-PLAY.md](HOWTO-PLAY.md): the player guide and walkthrough.
- [TESTING.md](TESTING.md): how the gates in the tables above are checked automatically.
