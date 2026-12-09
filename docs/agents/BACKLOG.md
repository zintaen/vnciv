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
  - **HIGH:** an upright dark slab (~25×70 px) near Dinh Độc Lập and an upright "spindle" at the lower right appear
    during a wheel zoom. These are probably vessel or vehicle models drawn at the wrong orientation or size mid-gesture.
  - At dusk and night many models render as near-black silhouettes: people, trucks, boxy vehicles about 40 px wide.
    Models need a minimum readable light level at night.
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
- Regress "zoom fast: ten quick wheel notches into TP.HCM over a slow network never show the street tiles in part of
  the view and the block art in the rest" failed once locally (2026-12-07, software GL, `REGRESS_FILES=251` run on
  wt/f3d-jump 601e36b7 = main ad1f2e96 + 3D-only changes): `expect __ZF.s === 40 && __ZF.cells >= 10 && __ZF.n >= 20
  && __ZF.mixed.length === 0` false (values not printed). Not seen on CI yet; check whether it is load-dependent.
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
- MEDIUM (wt/loop2d-rivlabel, 2026-12-03): big rivers vanish under the city art. Sông Hồng through central Hà Nội is
  not drawn at all at s 25 and 40 (#at=4131,1511,25), and the Sài Gòn goes under TP.HCM's blocks at s 14-25
  (4626,7232): the city tiles (render/art/city.js) paint over the river ribbons, so the river's name (z 88) stands
  over blocks with no water under it. The rule: a river the map draws stays visible through a city tile (the tile
  leaves the ribbon out, or the ribbon goes over the blocks). city.js was owned by another helper at the time.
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
  - Models mode, s 100–160: twofive's figures are drawn in their own pass over the world (z 95 over 94, no shared
    depth), so a figure on the ground behind a tower shows on its facade (TP.HCM centre, s 160). The fix is to render the
    queued figures in the world's pass with its depth and camera (twofive/layer.js end into atlas25d's scene).
  - Few people at s 160 in a city centre: life2d's country plan has ~30 living items in a 1.9 × 1.3 km view at Dinh Độc
    Lập (most of its items are stalls and furniture). The figure count comes from the plan's density, not the zoom.
- The built site (tools/build.py dist + smoke_built.py, local 2026-12-06) requests /core/simworker.js without the js/ prefix: 404 ×3 in the phone deep-link run (the worker is at js/core/simworker.js); the sim then runs in-thread. Not seen in CI's smoke logs; find which entry's `new URL("../../core/simworker.js", import.meta.url)` resolves against the wrong base.
- Phố tier at true scale (after #106, 2026-12-06): with people at true size (core/scale.js worldLaw, ≥ 6 px) fewer than 10 read in a TP.HCM block at s 160 although ~100 walkers are drawn a frame (grey figures on grey pavement). Make it lively by density along sidewalks and at markets and by contrast (lighter clothes, a small contact shadow), never by size.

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
  - Done in #20: the street tiles' things and the sidewalk walkers are solid to the player.
- GPU watch (2026-12-02, perf_heap with the KTX2 / array count, direct entry, medians of 5): 97 of 100 MB, single runs
  up to 99. A new texture or pack must come with a GPU saving first.
- Street-tile water asymmetry: fixed on the client, no archive rebuild or upload needed (the owner steps that were
  here are dropped). Each tile plants and draws only its own square's water and land (detail/tiles.js ownRings), plus
  core/space dry(). validate --only-streets: props in water 28 -> 0, gated at 0 in tests/test_validate_world.py.
- Open, 2026-12-02 (the loop paused for features; pick these up when loop3d resumes):
  - The stroller step of regress 210 needs an hn park group at 19:00 (G.setHour(19), -757/-1385). A change to life
    plans or the hn parks can leave it with no stroller (`S.r[3]` null): re-pick the spot, don't drop the step.
  - Regress 210's off-square street-tile tree is now searched until the tiles are in (it polls for up to 60 s; it
    came back null on CI after a fixed 20 s). If it fails, read the saved `S.r[1]` first.
  - perf_heap needs a server that answers byte ranges (PMTiles). A plain `python -m http.server` hangs the from-map path
    and holds the heavy lock. Use the regress runner's server (it serves itself), or wrap the run in `timeout`.
  - The crown fade's fine dither (interleaved gradient noise) has only been checked on screenshots, with no check
    that measures it.
  - GPU watch: 97 of 100 MB (see above).
  - Life-group slots on street tiles and water: 0 now, through the same wet test; keep it in view after any planner
    change.
- LOW (F3, 2026-12-03): hn phone, player at the lake (0, -1850), camera yaw 0: the building nearest the camera differs
  run to run with the same code, frozen clock and seeded Math.random (none, a brown block, a grey slab or a glass
  tower: 1.2 M px between two runs). Likely street-tile load order. It makes before/after shots there unreliable;
  compare two runs of one build first.
- MEDIUM (F3, 2026-12-03): drop CPU copies of shared kit/asset geometries in A1, up to −25 MB B (perf_heap
  --atlas25d). At the A1 step 24.6 MB of attribute arrays stay on the CPU after every mesh is uploaded: the kit and
  asset packs keep theirs for reuse (game/assets.js). Candidate too: the 2D map's own ~65 MB of heap stays resident
  while A1 covers it.
  Done (F3, 2026-12-04, wt/f3-kitgeo): measured at the A1 step, the kit packs hold only 4.6 MB (2.9 MB of it in the
  scene); the 24.6 MB was the scene's own geo() arrays never drawn yet (building tiles' hidden levels, 21.5 MB). A1 now
  runs world.uploadAll (as the phone role-play does): ArrayBuffers −14 MB, B median 295.4 → 287.8, A1 GPU 48 → 67.
  The kit keeps its copy: the 2.5D layer's renderer is disposed at A1's close, so the next one uploads from it.
  The 2D map's river index (water.js riverIndex, 20 MB of JS heap) let go while covered changed nothing (B 286.2
  without, 287.8 with): the true JS peak is not set during A1. Left as is.
- Slow devices (feature, 2026-12-04, from the cloud-save flake): at CPU throttle 6 (desktop GPU) one of the city
  scene's first frames held the main thread ~19 s at #game=hn, so the page did not answer input for that long. Repro:
  open `?api=1&lang=en#game=hn` with `Emulation.setCPUThrottlingRate` 6, wait for `__game.world`, then time
  `requestAnimationFrame` round trips from Playwright `evaluate`. Probably shader linking on the first draw;
  `compileAsync` before the first frame or splitting the first frames would fix it. The cloud-save check no longer
  draws frames, so it does not cover this.

- 3D look (from #138's first person, 2026-12-07): tree crowns seen from below render as brown lumps (the crowns'
  undersides, unlit or back faces). First person makes it visible looking up (I, then drag up); shot:
  scratchpad views/after/desktop-first-lookup.png. The third-person camera rarely sees it.
- The 3D far field (feature, 3D parity stream, 2026-12-07, from #128's shots; owner's coordinator: not now):
  (1) From 200 m up (regress 253's air shot) the world ends in a hard, straight edge against the sky at the horizon.
  It shows on desktop on main and on both profiles with #128. (2) `ride.js` asks for a 6 km fog on rides (14 km by
  air), but `stream.js air()` eases the fog back to the city haze within seconds, so a ride never gets its long view;
  this is on main too. (3) Distant roads read as thin dark dashes at the horizon: a road strip ~1.7 km off is only ~60 %
  fogged by the linear 0-2757 m fog (phone ride ~26 km out, Hà Nội → Bắc Ninh; desktop the same). Options: a
  non-linear fog curve (the exponential term systems/sky.js already computes) or a distance fade on far road strips.
  Each needs before/after shots and a regress 253 run, since it changes the desktop look.

- Regress on game time (ci-speed, 2026-12-09): three 3D checks still poll the wall clock while the page's own frames
  drive what they wait on (tests/test_regress_waits.py lets them through with a `/* (wall clock: …) */` reason):
  210_camera3d (the off-square street tiles), 253_fun_defaults and 256_fun_keys (jumps and charges under held keys).
  They pass on CI today, but CI's software GL draws ~1 s a frame, the cause of 270/271's 150 s tile. Move them onto
  stepped game time (window blurred, G.update at 30 Hz, a yield every 3 steps, as 270/271 since b057a691) and drop the
  markers.

## feature (waves)
- **ext/game built budget is full for this round** (2026-12-06, coordinator): 675.1 -> 675.8 (#102 fun mode) -> 679.8
  (#103 chat), +0.70 %, the lazy rule's room used. ponytail: no more raises; a new game feature pays for itself (trim old
  code or data in ext/game first, measured with test_payload_built) or asks the coordinator before any raise.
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
- W2: walkers.js WK (8 kinds while the catalog has 25 walker_*), flora TREEK, vessels BOATK, detail/draw.js TREE/SMALL
  and detail/tiles.js OLD_TREE should all come from the catalog (setLifeKinds).
- W3: missing LOD levels. house_cap4 has only LOD0–1 and tree_bach_dan only LOD0–2 (about 6 M triangles a frame on
  the country layer).
- W4 trees (blob crowns, winter models), W5 facades (flat box buildings), W6 characters (low-poly people). Each must
  state its GPU cost against the 100 MB cap.
- 2.5D follow-up: animals in the band handed to the 3D world's own life at true size, where memory allows.
- CI-only regress failures (slower runner; pass locally), in tools/regress/known_failures.txt: "back walks lens, city, city view in order" (navigation race), "notebook: a postcard link…" (a save after the fixed wait). Wait on conditions, then take the lines off.
- LOW (F3 live check, 2026-12-02): on the phone (390×844) the role-play welcome card covers the Tết countdown pill at
  the top; the pill should sit clear of the card, or the card start below it. Seen at #game=hn.

- MED (2026-12-04, from the f5-hue sweep): 9 of 31 national parks with an OSM outline (osm_protected) have their
  Wikidata point outside it: Chư Yang Sin 40.6 km, Lò Gò–Xa Mát 12.4 km, Tà Đùng 3.2 km, Sông Thanh 2.1 km, Xuân Thủy
  1.7 km, Côn Đảo 1.0 km; Phú Quốc 145 m, Hoàng Liên 24 m, Mũi Cà Mau 21 m (edge noise). And 4 protected-area points of
  poi.json (vertex mean of the largest ring, ext_poi.outline) fall outside their own ring: Tiền Hải, Thái Thụy, Bình
  Châu–Phước Bửu, Ngọc Linh. A fix touches wildlife.json (Côn Đảo, Xuân Thủy and Tiền Hải feed its GBIF circles),
  so it needs a GBIF refetch.

- LOW, parked (2026-12-07, 3D perf): the merged far-box mesh (#122) is never culled; split into 3×3-tile chunks (branch wt/far-chunks, 38beb7c0) it wins only on software GL (phone 66.8 → 58.7 ms, floor 48.7) and not on a real GPU (Apple M5 Metal: phone 3.0 → 2.6, desktop air 8.4 → 11.3 ms, run noise 1–5 ms; ~96 draw calls in place of 6). Revisit with a real phone GPU trace.
- LOW (2026-12-07, 3D look PR6 review): small OSM building blocks with no facade texture read as grey monoliths (one stands beside the Trần Hưng Đạo statue in Nam Định); give small footprints a facade or a plain wall texture.

## build (any role)
- **LOW, payload (2026-12-07, perf study):** GLSL comments ship in the build. Shader template strings keep their `//`
  comments through esbuild: ext/game carries about 6 kB raw (ground.js 33 lines, world/materials.js 18, post.js,
  lmdraw.js, chars.js, assets.js), roughly 1.5-2 kB gzip of the ext/game built budget. Fix in tools/build.py: strip `//`
  comments inside template literals that hold GLSL (`gl_`, `void main`, `#include`) in dist/, then rerun the shader
  regress checks. Not urgent: the ext/game cap is 1000 kB since #116.
