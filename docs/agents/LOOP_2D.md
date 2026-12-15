# Role: continuous 2D audit loop (`loop2d`)

Goal (owner): the entities living on the 2D/2.5D map are consistent and plausible. Randomness follows basic physics
and maths. The system stays easy to extend, and no entity is designed twice. The loop runs continuously and
independently of feature work. It audits the latest origin/main, never in-flight branches.

Worktree `.worktrees/loop2d`, branch `wt/loop2d`, ports 8785–8789. You land your own fixes (COMMON.md, "Landing on
main").

## A round
1. Merge origin/main, then `store.py pull --web`.
2. Auditors:
   - (a) Invariants: `tools/sweep2d.py` and the probe (`web/dev/probe2d.js`) over 8 places × 6 zooms × day/night ×
     desktop/phone, in **both sprites and models mode** (`?twofive=1`). The owner's machine runs models mode.
   - (b) Gestures: mouse wheel, Mac trackpad pinch and pan at region, village and street zoom over Hà Nội, TP.HCM,
     Cần Thơ and an island (Côn Đảo).
   - (c) Visual: contact sheets of those spots, looking for overlaps, seams, coast/sea, scale and density.
   - (d) Perf and budgets.
   - (e) Code review of the 2D renderers (twofive, traffic, life2d, hexlife, regions, water) for hard-coded kinds and
     copies of rules.
3. Reproduce each finding, fix the root cause, then make it a rule (`core/rules/<family>.js`) or a regress check
   (`tools/regress/checks/NNN_*.py`).
4. Land the fixes, then report to the owner in Vietnamese: findings by severity, what was fixed, and how it was verified.
5. Health = no high or medium findings and fewer than 5 low ones. When healthy, run rounds only when main changes.
   When unhealthy, start the next round right away.

## Gates this loop added (keep them green)
regress 210–214 (`REGRESS_FILES=210_loop2d,211,212,213,214`: the 2D loop's checks by theme, each with its models
variants, and the rules-2D battery in models mode), plus `240_ants`, `240_squares2d`, `245_lakes2d`, `250_zoom2d`, `251_zoomfast`, and `261_night_models2d` (`CHECK_SCOPE` `"2d"` / `"both"` in `tools/regress/runner.py`). All 2D motion/living checks pin `Date.now` via `DAY` or `RUN_CLOCK` (`tests/test_regress_clock.py`). Each rules-2D theme file ends with `CHECKS += models_variants(CHECKS)`, so checks run in both sprites and models mode:
- habitatOk ≤ 1% outside city tiles, city-tile share ≤ 13%
- crowd per 32 px cell
- offRoad of regional cyclos
- traffic icons over city plates
- boatsOnLand (counting only vessels off drawn water)
- blurred = 0
- the pinch check lostShare ≈ 0
- maxBuildingPx: lawBuild = 0, buildings never larger than their true size (bigTrue ≤ 1.01: the 2.5D seam,
  twofive/hook.js setFit, draws a building at most at its true size, and under 4 px there its layer's map symbol)
- regional architecture: a map symbol below the zoom where it stands 4 px tall at true size, its true size above
- snow on the high peaks only in Dec–Feb or where the live weather freezes the summit (none in June)
- no building-like art over its true size in any 2D layer: the terrain's homes and the suburbs are map symbols, the
  wonders medallions; from s 30 the street tiles' real footprints at their true size, the symbols stepping aside there

Kinematics ratchets in core/rules/kinematics.test.mjs: hard stops < 1.0 and jumps < 0.25 per 1000 samples.
Sim: overlap, wrongWay and redRun stay 0 in `validate_world`; stuck within noise of main.

## Historical notes & resolved items
Items 1–8 from the 2026-12-01 backlog (scroll size law, anchorDrift / setChurn, density by data, waterways styling & 8% gate, active crowds in `core/life`, Sông Hậu veil, L3 road clip, 2.5D atlas `ext/atlas25d`, `motion2d` clock pinning, and `known_failures.txt` cleared to 0) have been landed on `main`; see [BACKLOG.md](BACKLOG.md) `"loop2d"` for the few remaining low/medium map observations and [DECISIONS.md](../DECISIONS.md) (paused unless explicitly started by owner).
