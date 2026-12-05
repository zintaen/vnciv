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
variants, and the rules-2D battery in models mode). A new check goes into the file of its theme (210 coast and border,
211 life, 212 city art, 213 water), or into a new numbered file for a new theme; each file ends with
`CHECKS += models_variants(CHECKS)`, so a "rules 2D" check runs in sprites and models mode:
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

## Backlog in priority order (owner reports, 2026-12-01; screenshots were in the owner's chat)
1. **Small figures keep their size during a scroll** (e.g. the "đưa đón học sinh" school-run activity), then snap on
   release. Every figure, activities included, must follow the size law frame by frame during wheel and pinch.
2. **Sliding while scrolling.** Add two probe metrics during wheel and pinch, in both modes:
   - anchorDrift: the px distance between a figure's ground anchor and where the base map shows that point. Target
     ≤ 1 px.
   - setChurn: the share of figures appearing or disappearing per wheel step, per layer (people/life2d, country plan,
     twofive, regions glyphs, street things, hexlife). It must be small and monotone: zooming in only adds.

   Fix with one shared transform for all layers during a gesture, and a stable, monotone selection per layer.
3. **Density by data.** Côn Đảo (about 10k residents) shows hundreds of figures. Life density must follow population
   and land use per area. Shadows must be bounded by true height and sun angle.
4. **Waterways too dense.** Mekong and HCM outskirts at village zoom show every ditch and drain as a 3 px blue line.
   - Width comes from class plus the OSM width tag (river > canal > stream > ditch/drain).
   - Each class has its own zoom range: ditches only at street zoom, small canals from village zoom.
   - Small classes get a lighter colour and a thinner line.
   - Waterways go under roads.

   Gate: waterway stroke coverage ≤ 8% of the view at Cần Thơ and Long An, L4/L5.
5. **Static crowds.** People at markets and activity places stand frozen in rings and overlap. Fix in core/life,
   which is shared with 3D:
   - seeded milling between stalls, entrances and seats;
   - catalog walker speeds;
   - no overlaps;
   - crowd size by place type and hour.

   Gates at Cần Thơ and Hà Nội L4/L5:
   - ≥ 60% of place-bound figures move within 5 s;
   - 0 overlapping person pairs;
   - a ring/regularity metric stays under a bound.
6. **M4: Sông Hậu drawn twice at Cần Thơ** (#at=4098.7,7635.8,40).
   - The river is one ribbon in two colours: the scene square's veil recolours part of it.
   - River labels sit on a mismatched patch of water colour.
   - The rule: one river reads as one colour and one edge across the square's boundary.
7. **L3**: a dead-end road cap near the Cambodian border (#at=4287,7050,40).
8. When the 2.5D atlas (ext/atlas25d) lands, extend sweep2d to zoom 160 and add a pass with the tilt forced on.
9. Structural, tracked in BACKLOG.md W1: the painted fallbacks and kind lists in the 2D renderers.

## Handoff from the previous loop session
See the "loop2d" section of [BACKLOG.md](BACKLOG.md) for the branch state at handoff.
