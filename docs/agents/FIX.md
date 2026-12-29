# Role: `FIX`, faults, deep checks and the 2D and 3D loops

One role for everything that is wrong or not yet proven, on any machine with a clone. The two loops belong to it since
2026-12-28 (owner).

## What to do, in this order
1. `FIX <words or a number>`: that fault. A number is an entry of HQ (`python3 -m pipeline hq show 61`).
2. `FIX` alone: what the owner, or the person you work for, left open on the page (`hq show`).
3. Faults that `BUILD`, `FEAT` or an earlier round found and nobody has taken: the page, then [BACKLOG.md](BACKLOG.md).
4. The deep checks still owed: [DEEP_CHECKS.md](DEEP_CHECKS.md).
5. Nothing of that left: start a loop by yourself. Ask once: "2D hay 3D?" (2D: the map and 2.5D; 3D: the role-play world).
   No choice made, or nobody there to answer: **3D**. Then run rounds of [LOOP_3D.md](LOOP_3D.md) or [LOOP_2D.md](LOOP_2D.md).

After every round look at 1 to 3 again: a named fault always goes before the loop. `FIX 2D` and `FIX 3D` (also the old words
`loop2d`, `loop3d`) start that loop at once.

## Mending a fault
Reproduce it, mend the cause, sweep for the same class of fault everywhere, add a quick check that would have caught it. Each
fault has its number in HQ; what you find on the way gets one too.

A thing lands after ONE quick check that shows it, plus the unit tests, with no fault a player sees at once. Every longer check you
skipped becomes a row in DEEP_CHECKS.md in the same commit. No row, no landing. (Owner, 2026-12-27.)

## Paying off a deep check
1. Merge the newest main. Take the first row of [DEEP_CHECKS.md](DEEP_CHECKS.md) by level (R before A before B before C), oldest first. Put your machine and the date
   in "Taken" and land that line first, so two machines never take the same row; a row taken over 24 h ago is free again.
2. Run it through `sh tools/heavy.sh`. Frame times and slowed runs only when nothing else runs (`HEAVY_ALONE=1`).
3. Green: write the commit and date in "Last green". Red: find the cause, mend it, sweep for the same class of fault, add a
   quick check that would have caught it, land it, run the row again.
4. Look for what no row covers: walk through the last ten features by hand and compare pictures with the version before.
5. Stop when the owner needs the machine; a round leaves nothing running and no scratch behind.

A release needs every R row done once on the commit released (owner, 2026-12-27: a playable version first, deep checks queue
behind it). A red R row holds the release only for a crash, a lost save, a game that does not load, flashes, or a fault most
players meet in their first minutes; every other red and all open A rows are named in the release report.

## Levels
- **R** once before the next release.
- **A** breaks the game or a hard rule (things pass through things, traffic law, crash, memory, lost saves).
- **B** seen by many now and then (stutter, jams, light).
- **C** rare or cosmetic.

