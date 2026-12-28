# Cross-role backlog

Append under the owning role. This file merges as a union, so two sessions can append without a conflict. Remove an
item when its fix is on main.

## loop2d
- Round r2 (2026-12-04), open:
  - LOW → owner: the scene squares (Hoàn Kiếm, Huế, Nha Trang, Cần Thơ, TP.HCM D1) at s >= 7 (veilAlpha from Rpx 110)
    veil the city art and draw the real OSM streets, but in sprites mode nothing draws their buildings: the real centre
    reads as bare streets on grass inside a ring of city blocks (r1's "Cần Thơ s 40 street mesh beside the city art"
    is this). Models mode fills them only once the 2.5D view loads (headless: still 70% after 30 s).
  - MEDIUM → owner (payload): no city lake is drawn in 2D: lakes are Natural Earth hex cells only (terrain.js id 3), so
    Hồ Tây (5.3 km², geo.json lakes) and Hồ Hoàn Kiếm are dry land at s 6-40, and inside Hoàn Kiếm's square the lake is
    a ring of roads. OSM lake rings would go in ext/water2d (like the lagoons), which grows its lazy payload.
  - NOTE: the terrain "fields" region (render/art/terrain.js smoothFieldKey) still smooths a lone hex to a soft disc
    (e.g. a field hex in Tây Ninh's forest); a real land-use patch, left as is.
- After hotfix 2ff4dae (models mode, HCM s 6 mid-scroll; see the queue's hotfix screenshots):
  - Dark whale-like shapes in Côn Đảo's bay: check that the marine life is plausible (kind, size, count).
  - The "catalog figures never pile up [models]" check fails its precondition (figures > 3000 on view 0) under load.
    Use a floor that suits models mode.
- Round r3 (2026-12-04) findings left open, each with its view (`#at=x,y,s`; sprites unless "models"):
  - **Owner decision:** the regions layer's architecture icons (ext/regions drawArch: phố cổ, stilt house, nhà rông)
    are buildings drawn as symbols: probe2d bigTrue 30.4 at Hà Nội s 3 (3933.6,1440.8), 9.1 at Phố cổ Đồng Văn s 10
    (3866,274.6), 2.3 at s 40. The law says a building is never larger than its true size; at true size they vanish
    from the region zoom.
  - **Owner decision:** snow caps on Hoàng Liên's peaks all year (render/art/terrain.js snowy: relief class 3 or
    elevation), June included (Sa Pa, 3093,779.8,10).
  - Lý Sơn (5872.7,4647.6,10 and 40) is one flat tan fill: the islet is drawn from its outline in islands2d's default
    LAND colour, with no grain, fields or trees, and its life stands on it.
  - Phú Quốc s 3 (3088.9,7528.8,3): a flat grey polygon over the north of the island, inside VQG Phú Quốc.
  - Móng Cái s 10 (5226.3,1233.2,10): cream bridge bands along the roads over land west of the town.
  - Lào Cai s 40 (3155.8,686.2,40, models): the river ribbons are straight segments with a filled triangle at the
    Nậm Thi confluence.
  - Night 21:30: Phú Quốc's towns and Sa Pa show no lights.
- Round r4 (2026-12-05) findings left open (`#at` = cam x, y, scale; sprites unless "models"):
  - Owner chose (c) on 2026-12-05 for the terrain's homes, the suburbs and the wonders: done in r4b (footprints from
    s 30 outside the squares, symbols elsewhere). Open: the city tiles' block art (render/art/city.js) is still over
    its true size; follow-up PR, footprints at s >= 30 where the tiles hold them (owner reviews the shots first).
  - Móng Cái s 10 (5226.3, 1233.2): the expressway is drawn in cut pieces ("pills") wherever landAt says water and no
    mapped bridge carries it; and east of the town (Trà Cổ) the coast band draws dark-green rings in the hex lobes'
    shapes, also on #75's branch. Needs the coast band's ground there checked (MEDIUM).
  - Phú Quốc has no town art (no cities.json tile), so its towns have no night lights; lights need the towns drawn
    first (OSM buildings, owner decision of 2026-12-04).
- Round r8 (2026-12-06), open:
  - Lake islets: 51 of OpenStreetMap's 2951 lake and lagoon holes still drop (they vanish on the 10 m storage grid,
    pipeline/build/ext_water2d.py Q); Hồ Tây has no islet holes in OpenStreetMap (Trấn Quốc stands on a peninsula of
    the shore ring), nothing to draw there.
- Round r7 (2026-12-06), left open:
  - (r8: Hà Nội s 10's pan and the models wheel from s 40 re-measured on main: 0 % of figures lost in both modes; closed)
  - The people onBuilt flake: the probe now reads figures and the city layout from one state of the land (probe2d.js
    check: landV, the lazy coast / lakes / sites); not proven the cause (1 run in ~6), watch CI.
  - Lakes: a city block may overhang a curved lake shore by ~40 m (a lot is tested at five points).
- Round r6 (2026-12-05), left open:
  - Móng Cái's rims, squiggles and the neighbour's ground on the coast: FIXED in r6 (border one land line, the
    neighbour's ground beyond it only, shore rims capped at 40 css px of R). The expressway's pill-shaped cut ends over
    the estuary: FIXED (lead chose c), the hex link snapped onto the mapped bridge spans near it (improvements.js
    bridgeSnap; the movers' chainRoads too). The straight seam across China's land north-east of the town: FIXED (the
    band's paint was clipped to the coast's land, closed straight north from the Beilun's mouth; now the map's land
    clip, and the band's field fades out over its last hex; check "no straight seam"). Pale pink soft lobes there remain
    (terrain cover discs, not the border). Mộc Bài s 6 (4299.2, 7061.9): a straight sand/paddy edge at x ≈ 523 px
    inside Vietnam, the same on main (field parcels, not the border; LOW).
  - Flake "rules 2D: people read as a scene" onBuilt: 1 in ~6 runs at Vũng Tàu [4626, 7232, 14], one person
    (person.rural.*, people/index frame) judged on a block. Not the city layout's water key (w.coastV changes before
    the probe's window and keying city.js waterV on it did not stop it). Next: record cityGroundAt at draw time in the
    probe to see whether the people layer or the probe disagrees.
  - The motion2d evening check stays a known failure on software GL (3 bad of ~200, frames ~1 s apart).
  - LOW: Hà Nội s 5 at 19:30, a nón lá walker near screen (625-647, 620) reads as moving backwards in every run.
  - Regress waits (coordinator, after batch E's two CI flakes): every ("wait", N >= 500) right before a save or the
    expect is now an ("until", condition, cap) or carries its reason (tests/test_regress_waits.py). Not covered by the
    lint: fixed waits before a "js" step that records state (080 "back walks lens, city, city view", the focus-return
    checks); same class, convert when one flakes.
- Round r5 (2026-12-05), left open (`#at` = cam x, y, scale):
  - MEDIUM: Móng Cái s 10 (5226.3, 1233.2): east of the town (Trà Cổ) dark-green rims in the hex lobes' shapes, two
    straight-edged dark polygons and pale squiggles on land; the expressway is cut in pieces over the estuary (no mapped
    bridge; the rule "no road over water but on a mapped bridge" is right, the cut ends read as pills). #75 removes the
    flat sea polygons there, not these. Shots: r5 scratchpad before/mongcai_s10.png, pr75/mongcai_s10.png.
  - Phú Quốc s 6: the island's north-east drawn grey as abroad (hex cells owned by Cambodia); #75's branch draws it as
    land, so it closes when #75 lands.
  - motion2d on software GL (CI): ~1-2 frames a second leave the absolute mv floors unmet (morning 475 < 3000); a
    floor per compared frame pair would hold on any machine.
- Round r1 (2026-12-04, on the #63 stack), open items:
  - MEDIUM: regress "hover: figures win over the canal…" (sprites and [models]) fails its sample floor: n 11-15
    figures at the Mekong s 25 and Hà Nội s 40 (floor > 20); bad = 0 everywhere, so hover itself is right. Probably
    #48's sparser life (figureRep), as with "life follows population". Confirm on main, then re-derive the floor from
    the population in view and the rep rule (or sum n over the four spots); do not just lower it.
  - LOW: the rice-season tint (ext/living seasons.drawRice, smoothFill on w.smoothBase) draws isolated rice hexes as
    hard round discs (sweep frame Vinh coast s 3.2; Cambodian border s 40). Fade the field's edge or skip lone hexes.
  - LOW: Cần Thơ s 40: the OSM street mesh of the old centre floats in plain fields beside the city-art blocks
    (the blocks and the drawn streets do not line up).
  - The river-name repeats (one per bank, 32 pairs in 38 views in r1's sweep) are fixed by #51 (600 px apart); r1 did
    not open a second fix.
  - Owner decision: the OSM rivers (#68) are drawn as lines in the waterways layer (on by default). Wide ones
    (Hương at Huế) are lines, not water areas. Options: (a) keep lines (now); (b) add their OSM water areas to the
    lazy layer (more data, lazy); (c) move them into world.json (eager growth, owner only).
- Round r5 (2026-12-05), left open (`#at` = cam x, y, scale):
  - MEDIUM: Móng Cái s 10 (5226.3, 1233.2): east of the town (Trà Cổ) dark-green rims in the hex lobes' shapes, two
    straight-edged dark polygons and pale squiggles on land; the expressway is cut in pieces over the estuary (no mapped
    bridge; the rule "no road over water but on a mapped bridge" is right, the cut ends read as pills). #75 removes the
    flat sea polygons there, not these. Shots: r5 scratchpad before/mongcai_s10.png, pr75/mongcai_s10.png.
  - Phú Quốc s 6: the island's north-east drawn grey as abroad (hex cells owned by Cambodia); #75's branch draws it as
    land, so it closes when #75 lands.
  - motion2d on software GL (CI): ~1-2 frames a second leave the absolute mv floors unmet (morning 475 < 3000); a
    floor per compared frame pair would hold on any machine.
- Regress 251 "zoom fast" (2026-12-09, wt/zoom2d): load-dependent, now frame-counted. Under software GL its 12 s window
  held 1 sample (n 1 < 20, mixed 0, cells 17, s 40): the frames starve, nothing is mixed. Sampling every 7 frames until
  the held requests have landed and the view rests, it passes there (n 40, two runs) and on the GPU (4 runs, 4x CPU
  throttle 1 run). Still open: one GPU run of the old check (1 of 12) showed one mixed sample (#24 of 50, F 17 cells);
  not reproduced in 11 more runs with per-sample captures. The check now prints its values (saved) on a failure.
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
- Remaining low/medium 2D observations kept open below; items fixed before PR #193 (including `known_failures.txt` cleared to 0, `251_zoomfast`, `motion2d`, worker URL resolution, GLSL stripping, 2.5D atlas `ext/atlas25d`) are on `main`.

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
  - DONE (Nha Trang port PR): Nha Trang's seaport point (flows.json 5960.3, 6391.7) is about 3 km off the OSM coast. The cranes draw on the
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

- FIXED (2026-12-04, wt/loop2d-square): MEDIUM, sites now stand at their true point, which shows that render/art/city.js
  draws the capital's Ba Đình square (drawCapitalLandmark, reservedBySquare) at Hà Nội's hex centre (4113.6, 1500),
  1.9 km NW of the real Lăng (wonders.json 4120.7, 1506.6). The mausoleum reads twice at s 25-40: the square's hall and
  the Lăng glyph. Fix: lay the square out round the Lăng's true point (an offset in the tile's u, v; at lattice zoom, on
  the slot that holds the point). Same class: any city-art landmark placed by hex, not by coordinate.
  Fix: the city art draws no named piece (the square, hall and mall are gone; the Lăng site is the one definition). Swept
  HN, HCM, ĐN, HP, Huế, CT: found 1 (the Ba Đình complex), fixed 1. Check: city.test.mjs section 10.
- QUESTION (2026-12-04, owner): in models mode at street zoom (s >= 6.4) a role-play square draws its modelled landmarks
  (ext/twofive/run.js, landmarks.json, tier A/B with an asset) and the site layer draws its glyph at its true point. Two
  share a Wikidata id with a site: Cầu Long Biên (hn) and Dinh Độc Lập (hcm). Not yet checked by eye whether the model
  shows under the glyph (headless 2.5D loads slowly). If the owner counts glyph over model as drawn twice, the glyph
  could step aside where the model is drawn and keep its label.
- NOTE (2026-12-04): OLD_QUARTER styles a seed-chosen quadrant of each Hà Nội / Huế tile, not the real Phố cổ's place.
  It is a block style, not a named landmark, so section 10 leaves it out.
- NOTE (2026-12-04): Cố đô Huế's point (wonders.json 5043.8, 4067.8) is the mean of the serial site's components
  (pipeline/build/wonders.py rule, tombs included), about 3 km SSW of the citadel, so the glyph stands in the fields
  south of the city art. A data decision (owner): the citadel's own point, or keep the published mean.

- FIXED (2026-12-05, r5: frames compared 4/60 s apart, candidates facing within 45° and mutually nearest; models 1% -> 0.06%; regress motion2d "morning, models"). Was MEDIUM (2026-12-04, motion2d probe, on main too): web/dev/motion.js matches a figure to the nearest one of the same
  key a few frames back, so two figures of one kind swap identities: a grazing buffalo (which stands still) read as
  moving sideways when its herd mate turned from walking to grazing ("faces off its way" 70-110 deg), and a motorbike
  matched to one in the other lane ("moves backwards" 177-180 deg: underbone, pickup, scooter, v:moto_tet). Main and
  PR #47 alike: ~0.1% of moving figures at 30 fps (sprites), ~1% at ~20 fps (models mode: main mv 1750, bad 20; #47
  2082, 20), so the check fails in models mode and whenever CI's frames are slow. Fix in the probe's matching (a
  figure's own id through setProbe, or mutual nearest plus the previous step's velocity), not the 0.3% bound; then add
  a models variant of motion2d.

- LOW (2026-12-04, PR #47's onBuilt gate): "people read as a scene ... no drawn water or building" (sprites) fails 1 run
  in 3 with onBuilt 1 at Vũng Tàu s 14 or Hà Nội s 12 (person.vendor.ganh_fruit 4142.8,1530.8; person.rural.aobaba
  4586.1,7199.8), with the old and the new water.js alike: one figure whose drawn ground point lands inside a block
  edge that people/index.js ground() passed at its own point. Look for a sub-layer whose qp point differs from the drawn
  anchor (y + 0.9 ps).

- LOW (2026-12-02): rebuilding trade.json (`python -m pipeline build trade`) renames two zones: "Vinh · Nghệ An
  (former province)" → "Vinh · Nghệ An", and the same for Huế. The committed file and its builder disagree; decide which
  name is meant and commit the rebuild (left out of the Nha Trang port PR).
- LOW (same): Sông Hương has no line in world.json (only geo_rivers' 47 names with a line get a label), so Huế shows
  no river name at any zoom. A data selection question for the rivers builder.

- LOW (2026-12-04): a site on a city hex is drawn on the nearest hex off the city tiles (ext/layers/model.js `place`,
  highest priority first), so in Huế both Cố đô Huế (now at Ngọ Môn) and Đại học Huế share cell 28521 and are pushed
  out west of the city: Cố đô Huế takes the near hex, Đại học Huế lands ~4 km south-west, far from its true point.
  Repro: the default 2D map with __app.cam scale 12, x 5040, y 4060 (shots in the f5-hue PR). Decide whether sites may stand on city hexes or
  sit on the nearest free hex by distance to their own point.

- OWNER QUESTION, later (2026-12-06): C14 street tiles outside the 2D city hexes. Since the C14 fix the archive
  covers every z12 tile under a built city hex (tests/test_game_streets.py NoNullCityTile), but towns and villages
  outside the hexes still have no tile beyond the scene discs and travel corridors: 48.8k z12 tiles inside Việt Nam
  with GHSL built-up ≥ 32 of 64 100 m pixels (101.9k at ≥ 16) are absent. Covering the ≥ 32 set roughly doubles the
  archive (~800 MB on the CDN, upload by the owner) and the build (~4-5 h). Ask the owner before doing it.
- Zoom brief PR A (2026-12-06), left for later:
  - DATA (archive build): the C14 street-tile archive has no tile at 1135–1138 / 1804–1807 (west TP.HCM, ~5 km west of
    Dinh Độc Lập; getTile → null). There the city's block art stays inside the real footprints at s 25–40 (the owner's
    "iso island" shot). Found with ext/world's gate (`__app.streets.gate`: its keys whose bldTiles entry has n 0, then
    archive.js getTile on each). Check the builder's coverage of the TP.HCM bbox.
  - With the 3D stream: draw the world's roads wider in the 2.5D band (roadGrowth past Rpx 300), so the lane fit lets
    vehicles grow there. Today the sim traffic is 3–6 px at s 160 because the lanes are true width.
  - Few people at s 160 in a city centre: life2d's country plan has ~30 living items in a 1.9 × 1.3 km view at Dinh Độc
    Lập (most of its items are stalls and furniture). The figure count comes from the plan's density, not the zoom.
- FIXED (Wave 4D, 2026-12-14): `tools/build.py` `rewrite_worker_urls` now rewrites `new Worker(new URL(..., import.meta.url))` calls against `document.baseURI` (`js/<wf>`), preventing split chunks in `js/chunks/` from resolving workers to `/core/simworker.js`.
- Phố tier at true scale (after #106, 2026-12-06): with people at true size (core/scale.js worldLaw, ≥ 6 px) fewer than 10 read in a TP.HCM block at s 160 although ~100 walkers are drawn a frame (grey figures on grey pavement). Make it lively by density along sidewalks and at markets and by contrast (lighter clothes, a small contact shadow), never by size.

## loop3d
- All earlier 2026-12-01..2026-12-09 handoff items (free orbit, parking occupancy, winter bàng, street-tile water asymmetry, stepped game-time regress, known failures = 0, and desktop-only budgets `B <= 3072 MB`, `GPU <= 2048 MB`) are landed on `main` (PRs `#181`–`#193`).
- Recent 3D features landed in `#187`–`#193`: Asset Studio (`web/dev/assets.html`), `social/*` + `features/living.js` (NPC routines/personas, GTA combat & 115 ambulance revival, reminders of the traffic law, vehicle damage/fire/explosion, co-op multiplayer sync), default `"real"` quality + auto-60fps DRS, and opt-in `?gpu=webgpu` renderer (`post_webgpu.js`).
- Notes to keep in mind when editing 3D:
  - `validate --no-sim` and full `validate_world` check all 65 scenes and `occupied === 0`.
  - `perf_heap.py --desktop` uses PMTiles byte-range serving (`pipeline serve` or regress runner server; plain `http.server` hangs `--from-map`).
  - **Open owner-reported polish items (queued next):**
    - Traffic 4-wheelers (`sedan`/`suv`/`bus`) & pursuit trucks/ambulances need seated 3D drivers.
    - Bicycle pedaling needs a real rotating crankset/pedals pivot and 2-bone analytical leg IK; walking legs need sagittal-plane pole IK without axial twist and realistic foot-lock speed caps.
    - Melee punches/kicks/block/hit-react need full-body athletic weight transfer and footwork.
    - Streets & signs: exact 1 m OSM geometry from `core/roads`, zero mid-block street-name plates, single-pole multi-board junctions, authentic QCVN 41:2019 sizes & red-white striped poles, clear Dinh Độc Lập front orientation.
    - Proportions & visuals: realistic car heights (~1.48 m sedan, ~1.74 m SUV), urban tree heights, building bays, soft volumetric-style clouds (`vfxClouds`), soft billboard smoke/flame sprites (`fx3d`), lush foliage/grass, and separated `/travel` 3D route.
- Display audit (2026-12-23), open:
  - MEDIUM -> owner: check 253's street-noon shimmer (ungraded 5.1, limit 5.84) fails with the vivid grade (6.4): it is
    absolute luma, so more contrast raises it; per unit of `sharp` it fell. Two ways out: a new baseline or a weaker grade.
  - LOW: 253's shimmer counts the plants' sway (WIND runs on performance.now, frames are drawn one by one): about 10 %
    more on a busy machine; the clock should stand still for its seven frames.
  - LOW (`?gpu=webgpu` only): about one entry in three at Hồ Gươm shows huge white surfaces over the sky and water (a night
    picture's mean luma ~210 instead of ~47). Hiding the materials one by one points at late models: `lma_nhatholon@1`
    (its bounding sphere is 357 m, its vertices span 51 m) and at least one more. Not the water, sky or post chain.
  - LOW: the vivid look still draws ~5M triangles a frame at the Hà Nội start: that, not pixels, now bounds its fps.


- MED (2026-12-24, true positions): only TP.HCM (scene, core roads, street tiles) is in true metres with 0.3 m roads. To do,
  with its cost: the other 64 scenes (add the id to `geo.TRUE_FRAME`, rebuild scene, look, hud, services, core roads; its rows of
  landmarks.json and kit places scale by scene_scale / m_per_deg; hcm grew 227 → 237 kB, core roads 143 → 163 kB gzip) and the
  other 62,702 street tiles (`game_streets relay all`: archive 440 → 478 MB, largest tile 117 kB of 150). Today off by: Hà Nội
  +0.43 % N–S, −0.16 % E–W; Đà Nẵng +0.48 / −0.14 %, its tiles +0.87 / −0.52 % and up to 1° (an own projection fix, not only
  the scene's scale). `population` and `relief` grids (90–100 m cells) are still laid on the sphere in every scene.
- LOW (2026-12-24): squares (OSM highway=pedestrian + area=yes: 39 in the hcm scene, 1,499 in the country) are drawn nowhere as paved
  surfaces. Until 2026-12-24 the scene drew their outlines as streets; wanted: a paved polygon.
- MED (2026-12-24, hidden by the pinned start spot): at Hà Nội x 106.4, y −187.3, yaw 5.105 check 259's label fade fails (main
  too). Reproduce: put that `pos` in the save of tools/regress/checks/259_*.py and run it.
- MED (2026-12-24, hidden by the pinned start spot): at the same spot check 260_collide3d fails its fourth part:
  the player's bicycle ridden at 6 m/s into the side of a passing vehicle stands inside it for 31 frames (`"bike": [31, 0]`).
- The night's own piece (after 2026-12-26; the day's light is approved, the night is not). Goal: dark sky, strong contrast,
  coloured light from signs and shops on road and people, the glow of streets from above, haze between near and far.
  Found on the way, not mended:
  - (2026-12-27, wt/light-2: darker sky and fill, lamps on the power poles, coloured shop light, wet mirrors, fewer lit windows; the owner has not seen it)
    (second round, same day: headlights are light in the materials, world/beams.js; lit rain round the lamps, rain.js; red lamps from 45 m, world/redlamps.js; the haze meets the sky)
    still to do: the headlights cast no shadow and pass through what stands in them; the far city's boxes (farcity.js) have no red lamps; WebGPU keeps the old flat pools; frame time on a weak card;
  - kerbs cast no shadow; blotchy shade on plain blocks near 10.8385,106.6655; creepers too dark; white label bars over people;
  - look at it again: the unlit street (light3d) is 60,54,64 of 255; its check now waits until nobody drives by (a headlight made it 102);
  - chars.js: three pow() of a colour without max(…, 0); systems/vfx.js: shop signs by night that nothing uses.
- Parked cars of the measured streets (assets/game/parked, tools/blender/parked.py) look crushed near by: 35–39 % of their edges
  are open, 9 % in the full vehicle's body. Not damage: they have no such state.

## feature (waves)
- Parity (F1, 2026-12-01): people at places differ between the views. life2d and life3d name the same park
  differently (`kind:x10:y10` vs `scene:park:i`), and 3D also filters by landcover. Only traffic is identical today.
  One place identity and one member pick in core/life would fix it.
  - Done (F1, wt/f1-life): core/life lifePlace (id, kind, weekday, region, land cover by commune density) from the
    atlas's records; life3d.js matches its places to data/life_places.json; core/lifeparity.test.mjs. Still apart: a
    group whose spot the role-play's ground rejects is left out there (Nhà thờ Lớn's mass: its point is inside the church).
- live.js copies the drive-graph filter (`cls <= 4`) instead of calling `graphFor`. Share the function.
  - Done (F1, wt/f1-ci): core/roads.js `DRIVEN` is the one filter; live.js builds through `graphFor` (detail/draw.js
    uses `DRIVEN` too).
- W1: the 2D renderers read only the catalog's `visual.stickers` and models. Delete the painted fallbacks in
  hexlife/life.js, the glyphs in regions/index.js, the MODELS table in twofive/models.js and the PATTERN lists in
  twofive/kinds.js.
  - Done (loop2d 5e9ba16): hexlife's painted stand-ins.
  - Out of scope (main, 2026-12-01): the regional glyphs at the national and region views in regions/index.js are map
    symbols, not entity figures; they stay.
  - Waiting: models.js MODELS and kinds.js PATTERN/R_MODELS move to catalog queries after the 3D loop's
    `visual.lod_far` accessor lands in models.js (loop2d does it then).
- W3 (resolved in PR #181): `tree_bach_dan` LOD0–3 + impostor, `midrise` LOD1–3, `trees2/3` LOD2–3 + impostors landed; `house_cap4` stays LOD0–1 (672 tris).
- W4 (11 multi-order `vnkit_c_foliage.py` trees + cross-card impostors), W5 (Trim Sheet PBR + interior mapping `nhaong`/`midrise` + 40 `lm/*` landmarks), W6 (MakeHuman + hair cards + Cycles bakes + KTX2 + GPU instanced skinning): resolved in PR #181 (runtime cap `2048 MB GPU / 3072 MB RAM` per `DECISIONS.md` 2026-12-10).
- 2.5D follow-up: animals in the band handed to the 3D world's own life at true size, where memory allows.
- FIXED (Wave 4A, 2026-12-14): `"back walks lens, city, city view in order"` switched to explicit transition `until` waits + `__app.hash.flush()`; `known_failures.txt` cleared to `0` (`MAX = 0`).

- MED (2026-12-04, from the f5-hue sweep): 9 of 31 national parks with an OSM outline (osm_protected) have their
  Wikidata point outside it: Chư Yang Sin 40.6 km, Lò Gò–Xa Mát 12.4 km, Tà Đùng 3.2 km, Sông Thanh 2.1 km, Xuân Thủy
  1.7 km, Côn Đảo 1.0 km; Phú Quốc 145 m, Hoàng Liên 24 m, Mũi Cà Mau 21 m (edge noise). And 4 protected-area points of
  poi.json (vertex mean of the largest ring, ext_poi.outline) fall outside their own ring: Tiền Hải, Thái Thụy, Bình
  Châu–Phước Bửu, Ngọc Linh. A fix touches wildlife.json (Côn Đảo, Xuân Thủy and Tiền Hải feed its GBIF circles),
  so it needs a GBIF refetch.

- LOW, parked (2026-12-07, 3D perf): the merged far-box mesh (#122) is never culled; split into 3×3-tile chunks (branch wt/far-chunks, 38beb7c0) it wins only on software GL (66.8 → 58.7 ms, floor 48.7) and not on a real GPU (Apple M5 Metal: desktop air 8.4 → 11.3 ms, run noise 1–5 ms; ~96 draw calls in place of 6).

## build (any role)
- Streets (item 14), Đường số 25 (`hcm-68-78/duong-so-25`): `street check` says 15 points (2026-12-26). 5 photos colours were read from without a
  gain (321652434048510 is too dark to take one; 607039255036361 and 9806114036081753 are not in the reconstruction: `known_eye.json`;
  1052585419507109, 7110703722327680), 6 markings and 2 pavings whose colour lies outside their class, `claim.json` missing, and the built scene to be compared
  again (`tools/street_scale.py --built`). Beside those: none of the 33 answers of its second reading fits its questions, so `street reread` anew.
- FIXED (Wave 4D, 2026-12-14): `tools/build.py` `strip_glsl_comments` strips `//` single-line comments inside GLSL template literals during production build staging (checked by `tests/test_build_glsl.py`, `shader_contracts.test.mjs`, and `smoke_built.py`).

## Data faults, unconfirmed (2026-12-26)

Historic outlines lying wholly in mapped water with no islet mapped. Look at a photograph or go there, then correct OSM.

- way 1554212831 "Nhà bia tưởng niệm Xã Đồng Châu" (building=temple, 419 m², 20.428815, 106.577769): drawn on the ground.
- way 1220604739 (historic=yes, no name, 11 m², 10.800428, 106.661013): drawn on posts (shore_houses.POSTS).

## Known limits, for the truth score per province (item 25)

- Ground from Copernicus' surface (pipeline/ground.py): in blocks of roofs wider than 330 m with no open cell, about
  2 to 4 m of roofs stay in the ground. Measured in Hà Nội's Old Quarter: streets where over 55 % round them is built
  stand 3.9 m higher than where under 15 % is. A lidar ground model would settle it (none is free to use).
- Slopes drawn on coarse triangles: in a hill town's square the ground has triangles of about 31 m and stands off its own heights. How far
  under street level it lies (median, 95 %): Đà Lạt 0.25 m, 0.87 m; Cao Bằng 0.26 m, 1.17 m; Hạ Long 0.03 m, 0.93 m; Huế 0.08 m, 0.25 m. Over a
  pavement's height on 9.0 %, 13.6 %, 8.6 % and 0.3 % of the places (node, 2026-12-27; flat towns: 0.05 m everywhere). Finer triangles, or better heights.
- FIRST IN LINE: towns drawn level on purpose (delta, coast) are a wrong slope wherever a hill stands beside them: a step where their ground
  ends, 560 m past the square. Greatest step in metres: cao-lanh 4.5, tuy-hoa 9.8, tam-ky 21.5, tra-vinh 6.6, ben-tre 10, ba-ria 36.3, phu-ly 8.6, nam-dinh 12.3, phan-thiet 9.3, phan-rang-thap-cham 6.6, hai-duong 11.7, thai-binh 11.4, vi-thanh 4.6, soc-trang 5.6, bac-lieu 3.1, long-xuyen 5.2, my-tho 4.8, bien-hoa 15.4, dn 8.6, vinh-long 4.5, tan-an 3.5, hcm 11.7, dong-hoi 12, quang-ngai 10.2, vinh 7.4, nha-trang 5.2, hai-phong 13.6, hung-yen 9.9, ha-tinh 4.2, can-tho 4.4, ca-mau 4.2, bac-giang 5.2, rach-gia 3.6. Cure: draw them with relief
  as the hill towns, which have none (world/rim.test.mjs; `RIM=1 node` on it prints this list).
- A road across a hillside is level over its whole width, verges too: beside it the drop to the slope is a wall, near Cao Bằng 2.8 m in the
  middle, 6.9 m at most (of 210 places over 0.5 m within 600 m: 101 verges, 61 carriageways to 2.8 m, 3 a bridge to 9.05 m, 45 the outer rim
  to 1.1 m). Real roads have cut and bank there.
  Since 2026-12-27 a street on a hill is level at the height of its uphill side (core/space.js levelRoads), so the hill lies over none: before, on
  246,159 of 2.5 million places along the streets of the 30 hill towns it did, now on 130, 0.3 m at most (world/level_roads.test.mjs). It is filled, not
  cut: the drawn ground has cells of 25 to 44 m and cannot be cut for a road 8 m wide, so the low side stands higher than a real one. That side is an
  earth bank, 1.5 or 2.5 m down a metre out, 8 m out at most (bankReach); a wall where a house is in the way or 8 m are not enough, and in towns.
  Steps over 0.6 m along a street's middle: 64 places (52 before).
  Raised at their middle by more than 1 m: 111 km of 2,533 km; 3 m: 14.7 km; 6 m: 2.2 km; 11.8 m at most (Hạ Long).
  Where streets meet on a slope, or a square's street meets a street tile's, a strip of verge or kerb can lie across the road: the pieces overlap and
  one's verge comes out higher than the other's road (Cao Bằng (1660,1850) and (2050,2088)). Cure with level junctions of one height for all streets there.
- Rock islands in a town's square (Hạ Long) have the ground's cells of 44 m: plain slabs with straight edges, though no longer flat wedges out on the
  sea. Real shapes need finer cells round shores, or models.
- Plan for the level towns (not built). A: the square stays level, past its edge the country's heights take over (world.js raw0: groundWithRim
  for them too). Code only, no data to build; about the 33 squares, Hồ Chí Minh City and Nha Trang among them, their ground is then drawn as the hill
  towns' (carved mesh), so its cost and every ground check want a look; the hill then begins at the square's edge, over 100 m. B: true heights inside
  too: relief.json with a lower threshold, but the source is a surface that keeps 2 to 4 m of roofs in dense blocks, streets would wave
  and the measured streets move. A first; B only with better heights.
- Tô Hạp: on the way down the picture stands still once for about 1 s, camera above the town (three trials alike, 2026-12-27). Cause not known.
- A house on a slope stands on the lowest ground of its foot, so its uphill side is sunk by the slope's rise over its width. A real one stands on
  a levelled step cut into the hill.
- Round yards on open ground look paler than the soil about them from above. Look at it with the ground's colours.
