# Cross-role backlog

Append under the owning role. This file merges as a union, so two sessions can append without a conflict. Remove an
item when its fix is on main.

## loop2d
- After hotfix 2ff4dae (models mode, HCM s 6 mid-scroll; see the queue's hotfix screenshots):
  - **HIGH:** an upright dark slab (~25×70 px) near Dinh Độc Lập and an upright "spindle" at the lower right appear
    during a wheel zoom. These are probably vessel or vehicle models drawn at the wrong orientation or size mid-gesture.
  - At dusk and night many models render as near-black silhouettes: people, trucks, boxy vehicles about 40 px wide.
    Models need a minimum readable light level at night.
  - Dark whale-like shapes in Côn Đảo's bay: check that the marine life is plausible (kind, size, count).
  - The "catalog figures never pile up [models]" check fails its precondition (figures > 3000 on view 0) under load.
    Use a floor that suits models mode.
Handoff 2026-12-01 (previous session):
- **Branch `wt/loop2d`, head 2a5cf9e: round 5, unlanded.** It sits on 6bca852 (round 4, also unlanded) and was
  merged with main at 0cc38aa. It contains:
  - 47f53e0: province bands go under the rivers, and the square's veil cuts the rivers out.
  - 23363c4: `render/art/water.js waterDrawnAt`, one predicate for vessels on drawn water.
  - 76fa600: street things thinned. It overlaps the hotfix f78a9ff. On merge, take the hotfix's street() and drop
    this one.
  - 2a5cf9e: regional boats only on drawn water.

  Expected merge conflicts with the hotfix: ext/people/life2d.js street(), probe2d.js and 210_loop2d.py.

  Round 5 regress was 113/116 at load 20–30. Re-run these three at low load before landing:
  - phone drag longest task 239 ms (cap 200);
  - "idle: the flight over Vietnam" got 18 frames (needs 20);
  - "empty layers= means the defaults".
- **Hotfix `wt/streets-fix` 2ff4dae.** The feature session is landing it. It brings back streets v2 and draws
  buildings at true size through the "kith" sheet. Street things show only from Rpx ≥ 110. Every rules-2D check also
  runs in models mode.
- **WIP:** `.worktrees/loop2d/HANDOFF.patch`, untracked. It adds `gestureChurn()` to probe2d, with anchorDrift and
  setChurn.
- **First measurement**, wheel and pinch at HCM and HN s 3:
  - anchorDrift on wheel steps is 0 px; the map and figures share the camera.
  - The visible "sliding" is figures being re-picked. street/index traffic churns 2.5–3.4% per frame (sprites) and
    7–13% (models). hexlife churns 1–14% during a pinch.
  - Pinch anchorDrift peaked at 95 px, which is probably a probe pairing artefact. Verify the probe first.

  Fix: a fixed per-figure priority, so zooming in only adds figures, in street/index traffic, hexlife and regions.
  Gates: drift ≤ 1 px, churn ≤ 2% per frame.
- **L3 root cause:** hex-cell ownership vs the real border. QL.22 is drawn about 1.5 km into Cambodia. Clip national
  roads to the national outline at close zoom.
- **Lower:**
  - CLOSED 2026-12-02: the "delta road vehicles off-road" class. Its cause was hex-road traffic under a scene square's
    veil (fixed: ext/world veiledAt). A survey at s 3/10 over HCM, Hà Nội, Cần Thơ, the Mekong, Đà Nẵng, Vinh, Huế and
    Quy Nhơn found 0 off-road of 160-7200 vehicles in both modes.
  - Habitat counts are higher in models mode at Hà Nội; recheck the place-bound exemption there.
  - The sweep2d "Infinity" oversize and the 1760 px glyph blits are tool artefacts.
  - Living layer icons overlap traffic at L2.
- **Fragile:**
  - Gates that count frames flake at load > 20.
  - core/traffic changes ripple into the 3D sim. Always run the full test_validate_world and the 8-window stuck
    measure (hn ~43, hcm ~86; main 39 / 89).
  - Any console warning fails a regress check.
  - In zsh, write `"${r}:path"`, not `"$r:path"`.
- CI-only regress failures (software GL, slower runner; pass locally on a GPU), in tools/regress/known_failures.txt with their causes: empty layers=, phone drag long task, motion2d (evening), pile up [models], city-tile habitat share (both modes). Make them wait on conditions (frames drawn, figures counted) rather than fixed frames or times, then take the lines off and lower MAX in tests/test_regress_known.py.

- From main's review of HCM s12 21:30 models (2026-12-02):
  - (fixed locally, next PR) a dense white speckle cloud over District 1: the 2.5D square traffic's lamp glows on
    vehicles a tenth of a pixel long.
  - The city reads as hexagon-shaped clusters at s12, with gaps between the hex cells (the owner complained about "lục
    giác" before). Make it a rule if feasible: no visible tile-shape outline in built-up density (render/art/city.js).

- From main's review of round 6 shot 03 (HCM s12, 2026-12-02), worked locally in round 7:
  - (a) each city sub-tile was a hex-shaped stack of blocks (a honeycomb over the carpet): its built-up edge now wavers
    by a fixed draw per tile (render/art/city.js gridLayout EDGE_WOBBLE);
  - (b) pale round patches on the open land round TP.HCM: the suburb cells' ground (paintSuburbGround), on the hex
    lattice: now a few faint lobes, not one opaque disc;
  - (c) District 1's street square as a round disc: its fade mask is now a centre disc and seven lobes by a fixed draw
    (ext/world fadeDisc).

- Audit 2026-12-02 (local tip, models mode, s 6, 10:00; shots in the loop's scratchpad audit/):
  - MEDIUM: Đà Nẵng, hex-road stubs run out over the bay (three short tan pieces off the shore at s 6). Likely cause:
    render/art/improvements.js roadGround allows water within 0.5 R (2.5 km) of any long bridge (Thuận Phước). Tighten
    the bridge reach and check that the real bridges still connect.
  - LOW: Đà Lạt, the place crowds round the market and the scene square read dense at s 6 (crowd 25 in one 32 px cell,
    at the gate's bound); street traffic 3 off-road at s 12, once, not reproduced.
  - LOW: pale suburb-ground patches still faintly visible round Đà Nẵng and Hà Nội (after round 7's lighter lobes).

- LOW (round 8 review): two hex-road stubs on Đà Nẵng's beach run past the drawn coastline: render/art/water.js landAt
  (the smoothed shore the roads are cut by) and the coast the map draws disagree there by a few hundred metres.
  Dropping the spoke whole (LOW batch) left the movers on a link the map no longer drew (test_flows onroad), so it was
  reverted to the cut. The root fix is the OSM mainland coast PR, where landAt and the drawn coast are one line.

- Sweep 2026-12-02 (highland towns, islands, sea; both modes): invariants all 0 at Pleiku s6, Kon Tum s12, Hà Giang s6,
  Điện Biên s6, Phú Quốc s3/s12, Côn Đảo s12 (crowd <= 18).
  - MEDIUM: Phú Quốc (589 km²) draws as a smooth oval: islands2d.json keeps OSM coastline rings of 0.0005-60 km² only,
    so the big islands come from the hex grid's smoothed shore. Raise the cap (pipeline/build islands2d, the OSM
    extract) and let the map draw a big island's real outline instead of its hex cells; check Cát Bà too.
  - LOW: at Trường Sa, "Đảo Sinh Tồn"'s label stands ~650 m off its islet at s 12 (the place point vs the OSM outline).

- MEDIUM (main's review of islands v2, 2026-12-02): Cát Bà still the grid's smoothed coast. Its real outline is in
  islands2d_big.json; ext/islands2d CLAIM (off) lets it claim the hexes inside it, but (a) its west edge meets Hải
  Phòng's hexes on a straight cut (the grid has no mainland coastline there: take that stretch of OSM coast, lazy) and
  (b) the land it adds gets the land field but not the hexes' figures and trees (the life layers place by hex land), so
  it reads two-tone at s 12. Turn CLAIM on once both are seamless.

- Sweep 2026-12-02 (central coast, both modes): Vinh, Thanh Hóa, Lý Sơn and Huế s6/s12 clean. LOW: Quy Nhơn s6, 1-7
  street-layer motorbikes 2-3 px past the drawn road's edge near the city (the known "delta road vehicles off-road"
  class: street/index chain ends at a hex road's end).

- (from loop3d, 2026-12-01) One height per person archetype: 9 kit walkers are now a rigged figure's `visual.lod_far`
  with `scale.lod_k` (catalog). life2d draws them at that scale. The map's sticker sheets (twofive/models.js `school:
  P("walker_school")` and the others in run.js's figure size) still draw the kit model at its own height:
  walker_school at 1.52 m, where the archetype is 1.35 m. To fix, read the catalog's lod_k there.
- Sweep 2026-12-02 (south and far north, both modes): Rạch Giá, Vũng Tàu, Lào Cai, Phan Thiết, Cà Mau s6/s12 clean.
  CLOSED (OSM coastline runs within 3 km there: the hex is real coastal water, an estuary the 5 km grid isolates;
  left as is, main's rule). Was LOW: Cà Mau (≈3597, 8325), one isolated "coastal water" hex (water code 2) inside the land draws as a perfectly round
  pond with a shore ring at s6: the grid's lone sea cell. Either the world build reclassifies a lone sea hex inside land
  as land or lake, or the shore smoothing drops one-hex water lobes.

- LOW (Đà Nẵng s6, after the LOW batch): the short tan piece on the bay's west side by the railway is the Nam Ô bridge's
  real span (infrastructure.json, both ends on land), drawn by bridgeSpans on QL1's link; its approach roads on the 5 km
  grid run off it, so it reads as a lone piece. Needs the approach roads snapped to the span's ends (a road-geometry
  change), not a drawing rule.

- OSM coast (wt/loop2d-coast, 2026-12-02), open items for the next loop2d session:
  - LOW: Tam Giang (and the other OSM lagoons): ext/water2d's lagoons layer draws water that render/art/water.js
    landAt does not know (pre-existing, not the coast's). Trees and houses can stand on it. landAt needs the lagoon
    polygons (the same index the layer draws from).
  - LOW: Nha Trang's seaport point (flows.json 5960.3, 6391.7) is about 3 km off the OSM coast. The cranes draw on the
    sea. It's a seaport-area point, not a quay, so it's a data decision (owner). Options: (a) move the point to the
    Cầu Đá quay in ext_flows (exact; changes data, so it needs the owner); (b) leave it and hide the cranes where landAt
    is false (no data change, but the port loses its cranes); (c) raise the pier reach to 3 km (no data change, but it
    draws a 3 km false pier). Recommended: (a). The pier rule (pipeline/build/ext_islands2d.py piers, reach 1 km)
    covers Sơn Dương and Cà Ná only.
  - LOW: thin straight surf wash lines off Nha Trang at s6/s12 (5958, 6385): the wash offset fans out at sharp bends of
    the smoothed OSM surf copy (ext/islands2d/coast.js surf). Cap the wash reach by local curvature or split runs at
    sharp turns.
  - Check: pixel vs landAt agreement script (drawn colour against landAt on a 20 px grid, symbols off). Off the
    shoreline 0.1–3% at Hạ Long, Đà Nẵng, the Mekong, Vũng Tàu and Cà Mau. Not yet a regress gate in 210_loop2d.py.
  - CI-only flake: the Hậu river check failed twice on CI for #13 and passed on re-run. It didn't reproduce locally
    (plain, SW GL, CDN tiles).

## loop3d
- Owner report 2026-12-01 (park in a city scene, riding):
  - Many NPCs stand still in groups.
  - Two people styles are mixed at odd sizes: the big-headed low-poly figures next to the rigged MakeHuman people.
    One archetype should have one model source and one height range (catalog true_m).
  - Group members interpenetrate.
  - Owner ruling: only the character or vehicle the player controls may go anywhere (grass, parks), and it may not
    pass through entities or solids. NPC vehicles stay on carriageways (offCarriageway); NPC people on walkable
    ground.
  - The street-name sign shows only the current road. At a T-junction or crossroads it must also show the crossing
    roads' names.
Handoff 2026-12-01 (previous session):
- **Branch `wt/loop3d`, head 2d2ff1c, unlanded.** Merge main (59f9d54) first. It contains:
  - 47dc837: regress 130 on the memory B gate.
  - 740c77f: labels fade under near crowns; the start search costs ≤ 30 ms.
  - 6362365: the first-view crown gate.
  - 38a62ce, e71aff3: perf_heap B gate.
  - 1c38885: geom Grow buffers released at once.
  - a6365f6: lod tier budgets in MB.
  - 12a5227: lazy budgets on built wire size. Caps: game 662, twofive 358, advisors 71, people 214.
  - 2d2ff1c: one crown query (`world.crowns`); the catalog prefetch at entry; hn opens lakeside with Tháp Hòa Phong in
    view.
- **Still to run on 2d2ff1c**, phone profile, load ≤ 10:
  - Entry time against the 12a5227 baseline: median firstMs 8037 ms; target +0–50 ms.
  - The start search, ≤ 30 ms.
  - Built payload: `python3 tools/build.py dist`, then `PAYLOAD_DIST=dist python3 -m unittest tests.test_payload_built`.
  - perf_heap ×5 on both paths.
  - A full regress.
- **WIP:** `.worktrees/loop3d/HANDOFF.patch`, untracked and untested. Apply it and gate it first.
  - Free orbit: Q/R orbit and V re-centres. Walking or driving doesn't swing the view back within 4 s of the last
    look-around. Pitch range 0.02–1.45.
  - Leaf fade only within 2.5–5 m and on the camera–player sightline. The 9 m fade stripped near crowns bare; that is
    probably the owner's "dead stick" bàng.
  - A regress check for the orbit.
- **Parking cause:**
  - `drive/vehicle.js planParked` puts cars at laneOffset + 0.9 lane, which is on the sidewalk, with no slot sizing.
  - `world/place.js frontProps` puts shop-front bike rows on the same sidewalk, and the two don't know about each
    other.
  - Riders on parked bikes: find the pool or model that carries a rider.
  - Fix with one shared occupancy check and slots sized from the catalog.
- **Baselines** (B / GPU / churn):
  - main direct 195.4 / 96 / 213.5; branch direct 205.1 / 96 / 199.5;
  - main map 256.6 / 75 / 395.5; branch map 242.9 / 76 / 388.3.
- **LOW:** street-tile water is asymmetric. Tile 1142/401 plants trees in its neighbour's water (clip_ring in
  pipeline/build/game_streets.py). Fixing it needs an archive rebuild and an owner upload.
- **Fails on main too (2026-12-01, 5c4682e):** regress "motion3d: role-play walkers and animals face their velocity"
  needs `am > 50`, but #game=hn has only 2 animals, and their moving windows come out at 0, 10 or 50 from run to run
  (main twice: am 50 then 0; walkers pass). The floor depends on the clock. Scale it by the animal count, or seed the
  animals.
- **Fragile:**
  - The hn lake start depends on start.js heuristics: the central-landmark weight, the 0.5 preference and the 8%
    share. Re-run 210 after any crown or landmark change.
  - start.js's cover model assumes the default camera (dist 16, pitch 0.34, 1440×900).
  - If the catalog fetch takes over 1.5 s, the trees can still swap.
  - The game built cap has about 2 kB of headroom.
- **HIGH (real, on main 5c4682e):** regress "motion3d: role-play walkers and animals face their velocity…" fails locally on a Mac GPU too: am 0 (no animal moving in the window), tbad 443 of 26545. On CI it fails 2 runs of 3. Owner exception: listed in tools/regress/known_failures.txt as REAL BUG until 2026-12-04 (shown red in the job summary, non-blocking); after that date tests/test_regress_known.py fails every PR, so the fix must remove the line and lower MAX. CI-only (software GL, slower runner) in tools/regress/known_failures.txt: "game: a look change…", "game: a trip stays busy…", "game: no teleport…": wait on conditions instead of fixed times, then take the lines off.

- Handoff 2026-12-01 (this session): branch `wt/loop3d` at fc1052e, pushed, not landed. The heavy gates were
  cancelled at main's request while the landing queue cleared.
  - e0763e0: free orbit (drag or Z / X; V re-centres; follows again 4 s after the last look-around; Q stays quests);
    leaves fade only within 2.5–5 m and on the sightline.
  - 80f3d3f: one occupancy of the ground (place.js); parked vehicles at the kerb sized by the catalog; the validate
    `occupied` gate; walking people always rigged; the xe ôm as the standing driver; `lod_far` / `lod_k` (school
    1.35 m); junction plates name the crossing streets.
  - 23f17e6: perf_heap GPU counts KTX2 and array textures.
  - 50803c7: an endless loop in planParked where the graph's street is not drawn.
  - efa4b4b: motion3d follows the fixed hour (also alone as wt/loop3d-motion 151103a, queued by main).
  - a67144e: no standing group on a stroll loop.
  - fc1052e: the player never passes through a thing (world.solid).
  - Gates done: unit and JS tests, i18n, regen; validate --no-sim over 65 scenes (`occupied` 0); regress 210 city
    checks.
  - Still to run: the 210 orbit check, the full validate, a full regress (perf_heap ×5 both paths; re-baseline GPU
    with the new count), and build + payload. Main's ruling: if the game built cap fails by ≤ 3 kB, raise it by the
    overage + 0.5 kB in its own commit ("lazy only; occupancy/parking/orbit").
  - Open: the street tiles' things (off the square) are not in the occupancy, so the player passes their trees. The
    sidewalk walkers are not solid to the player.
- GPU watch (2026-12-02, perf_heap with the KTX2 / array count, direct entry, medians of 5): 97 of 100 MB, single runs
  up to 99. A new texture or pack must come with a GPU saving first.
- Street-tile water asymmetry (tile 1142/401 plants trees in its neighbour's water).
  - Evidence (validate_world --only-streets, 2026-12-02): pWater 28 (tree 7, land tree 18, life slot 1, pole 2), 26
    of them in a water ring, not a river. Tile 1142/401's trees at local x ≈ −367 (y 182, 293) are dry by its own
    water, but inside a 19-vertex ring of its west neighbour 1141/401. That ring runs to the neighbour's pad edge (local
    x 440, so 40 m into 1142/401). So 1142/401's own tile() never got that lake ring, while the neighbour did. Ruled
    out: the whole-tile ring (water_in; a validator emulation of an H-sized ring changed nothing) and rivers (2 of 28).
    Still to find, with the builder's caches: why by_lines (water_t) or clip_ring + simplify_ring drop the ring for
    1142/401. Same pattern in 1192/388–389, 1193/389, 1502/1481, 1041/445, 1362/1106, 1483/1378.
  - loop3d first lands the code fix and a check that fails without it. The owner then rebuilds and uploads; the
    upload needs the R2 key, which only the owner has.
  - Owner steps, after loop3d's fix is on main:
    1. `git pull` on main, then `uv sync --all-groups`.
    2. `uv run --group h3 python -m pipeline.build.game_streets`. About 6 min warm, 7 min the first time. It ends with
       a line naming `web/dev/streets/vnciv_streets_<hash>.pmtiles`, and web/data/game/streets.json now names that
       file.
    3. `uv run python tools/tiles_upload.py --streets --dry-run`. It should list exactly one upload, the new
       archive.
    4. `uv run python tools/tiles_upload.py --streets` (wrangler login, or CLOUDFLARE_API_TOKEN in the environment).
    5. `uv run python tools/tiles_upload.py --streets --check`. It should report the archive answering with the
       manifest's hash.
    6. Commit web/data/game/streets.json (only that file changes) on a branch, open a PR with auto-merge, and let CI
       pass. CI's validate_world reads the new archive.
## feature (waves)
- Parity (F1, 2026-12-01): people at places differ between the views. life2d and life3d name the same park
  differently (`kind:x10:y10` vs `scene:park:i`), and 3D also filters by landcover. Only traffic is identical today.
  One place identity and one member pick in core/life would fix it.
- live.js copies the drive-graph filter (`cls <= 4`) instead of calling `graphFor`. Share the function.
- W1: the 2D renderers read only the catalog's `visual.stickers` and models. Delete the painted fallbacks in
  hexlife/life.js, the glyphs in regions/index.js, the MODELS table in twofive/models.js and the PATTERN lists in
  twofive/kinds.js.
  - Done (loop2d 5e9ba16): hexlife's painted stand-ins.
  - Out of scope (main, 2026-12-01): the regional glyphs at the national and region views in regions/index.js are map
    symbols, not entity figures; they stay.
  - Waiting: models.js MODELS and kinds.js PATTERN/R_MODELS move to catalog queries after the 3D loop's
    `visual.lod_far` accessor lands in models.js (loop2d does it then).
- W2: walkers.js WK (8 kinds while the catalog has 25 walker_*), flora TREEK, vessels BOATK, detail/draw.js TREE/SMALL
  and detail/tiles.js OLD_TREE should all come from the catalog (setLifeKinds).
- W3: missing LOD levels. house_cap4 has only LOD0–1 and tree_bach_dan only LOD0–2 (about 6 M triangles a frame on
  the country layer).
- W4 trees (blob crowns, winter models), W5 facades (flat box buildings), W6 characters (low-poly people). Each must
  state its GPU cost against the 100 MB cap.
- 2.5D follow-up: animals in the band handed to the 3D world's own life at true size, where memory allows.
- CI-only regress failures (slower runner; pass locally), in tools/regress/known_failures.txt: "back walks lens, city, city view in order" (navigation race), "notebook: a postcard link…" (a save after the fixed wait). Wait on conditions, then take the lines off.
