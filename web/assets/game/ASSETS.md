# Role-play asset kit (web/assets/game/)

Low-poly models for the role-play mode ("Nhập vai"), loaded by `web/js/ext/game/assets.js` only when the mode opens.

## Sources and licences

| what | source | author | licence | date |
|---|---|---|---|---|
| every model below (84) | made in code by `tools/blender/vnkit.py` (+ `vnkit_lib.py`, `glb.py`); the `vehicles2` pack (phase V) by `tools/blender/vnkit_v.py`, Blender 5.3.0; the `.blend` copy is `tools/blender/vnkit.blend` | the vnciv project | the repository's licence (MIT) | 2026-11-29 |
| GLTFLoader, BufferGeometryUtils, SkeletonUtils (loader code, not assets) | three.js r187, `examples/jsm/` via https://cdn.jsdelivr.net/npm/three@0.187.0/ (imports pointed at `../../three.module.js`), in `web/js/vendor/three/addons/` | three.js authors | MIT (`web/js/vendor/three/LICENSE`) | 2026-11-29 |

The rigged characters and the drivable vehicles (G5a) are documented in [chars/CHARS.md](chars/CHARS.md).

**No third-party meshes are used.** Anh allowed CC0 packs (Kenney, Quaternius, Poly Pizza CC0-only); they were not
needed: the packs are texture-atlas based (a palette PNG per model) and generic in design (no xe số, xích lô, nón lá,
áo dài, thuyền thúng…), so every model was made here to fit the mode's conventions (vertex colours, per-instance
paints, metres, +z forward) and to look Vietnamese. If a third-party CC0 model is ever added: one row above with its
page URL, author, licence and download date, the licence text in `LICENSES/`, and recolour/rescale it in vnkit.py.
Rules kept: original designs (no recreation of an existing game's look), no brand names, logos or text anywhere
(signboards, taxi light, delivery box and bus destination panel are blank colour blocks).

## Format

* `<pack>.glb.gz`: gzip of a GLB 2.0 with `KHR_mesh_quantization` (positions int16 with the node's translation/scale,
  normals int8, `COLOR_0` uint8 RGBA, uint16/32 indices), one node + mesh per asset, no materials, no textures (so no
  KTX2). `COLOR_0.rgb` = the palette colour (sRGB-coded values, as world.js `merge()` uses them) × ambient occlusion
  baked offline (20 BVH rays per corner against the model and, for things standing on the ground, a ground plane);
  `COLOR_0.a` = tint code / 2 (0 keep, 1 instance paint A, 2 paint B). Gzip and quantization stand in for meshopt or
  Draco: both need a WebAssembly decoder (Draco also a blob: worker), which the site's CSP (`script-src 'self'`,
  `worker-src 'self'`) does not allow; DecompressionStream is native. `gunzip -c pack.glb.gz > pack.glb` opens in any
  glTF viewer.
* `kit.json`: packs (file, bytes, assets), every asset's size, min corner, vertex/triangle counts, paints and a note;
  `core` (packs every scene loads), `scenes` (landmark packs per scene id), `total_bytes`.
* Units: metres; models face +z; origin on the ground at the model's centre, except: nhà ống facade modules (origin at
  the bottom centre of the front wall line, the wall going back to z = -0.25, details forward), roof modules (a 4 × 4 m
  roof, origin at the roof's centre at the top of the walls; scale x/z to the footprint), `lm_benthanh_hall` (front
  wall at z = 0, the hall going back), Cầu Rồng pieces (deck level y = 0).

Loading (G1.6): the mode opens a scene with `nhaong`, `props` and the scene's landmark pack; `assets.js` `LATE` (trees,
vehicles, people, boats, animals) loads after the first frame and replaces the procedural stand-ins (world.js
`kitLife`). The nhà ống modules draw the kit houses near the player (docs/DATA_CONTRACTS.md, "G1.6 kit streets"). G1.7: the
`midrise` pack (shophouse-block, glass-tower and colonial-era facade modules, same convention as the nhà ống ones) loads
with the landmark pack for hcm, hn and dn only (kit.json "scenes"); see "G1.7 big-city facades" there.

Rebuild: `blender -b --factory-startup -P tools/blender/vnkit.py` (all packs, ~3 s; `-- trees people` for some), then
`node web/js/ext/game/assets.test.mjs`.

## Assets (mirrors kit.json; total 683 kB)


### `animals` — animals.glb.gz, 24.1 kB (5 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `buffalo` | 1.4×1.7×3.0 | 1030 | — | con trâu: grey water buffalo with swept-back horns, ~2.6 m |
| `duck` | 0.3×0.5×0.6 | 276 | — | con vịt, ~0.45 m |
| `egret` | 0.2×1.1×0.6 | 298 | — | con cò: white egret with long legs, ~0.9 m |
| `dog` | 0.2×0.7×0.8 | 560 | — | chó ta: tan village dog with a curled tail, ~0.7 m |
| `chicken` | 0.2×0.6×0.6 | 418 | — | con gà: a rooster, ~0.5 m |

### `boats` — boats.glb.gz, 26.4 kB (5 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `boat_thung` | 2.3×0.7×2.2 | 514 | — | thuyền thúng: round woven basket boat, ~2 m |
| `boat_ghe` | 2.2×2.0×8.1 | 512 | A | ghe (Mekong wooden boat): arched cabin, painted eyes at the bow; paint A = hull |
| `boat_sampan` | 1.3×2.0×5.3 | 354 | A | xuồng with a woven canopy and a rower in a nón lá; paint A = hull |
| `boat_trawler` | 4.7×8.3×15.1 | 1024 | A | tàu cá (wooden fishing boat): wheelhouse, mast, squid-lamp racks; paint A = hull |
| `boat_barge` | 6.0×4.0×26.0 | 198 | A | sà lan: river sand barge with a stern wheelhouse; paint A = hull |

### `lm-dn` — lm-dn.glb.gz, 19.9 kB (3 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lm_caurong_seg` | 4.0×16.6×42.2 | 660 | — | Cầu Rồng: one 40 m hump of the golden dragon arch (tile along the bridge; deck at y=0) |
| `lm_caurong_head` | 6.4×15.9×24.1 | 982 | — | Cầu Rồng: the dragon's head on a rising neck (faces +z; deck at y=0) |
| `lm_caurong_tail` | 3.4×12.6×19.2 | 506 | — | Cầu Rồng: the tail curling up from the deck (faces +z; deck at y=0) |

### `lm-hcm` — lm-hcm.glb.gz, 38.4 kB (3 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lm_benthanh_tower` | 31.0×24.4×7.5 | 1652 | — | market clock tower with its front wings (stylised, original) |
| `lm_benthanh_hall` | 45.6×17.0×70.8 | 1056 | — | the market hall behind the tower: long nave with a raised clerestory (front at z=0) |
| `lm_ducba` | 32.0×53.4×74.1 | 1726 | — | red-brick cathedral with twin spired towers, rose window, apse (front at +z) |

### `lm-hn` — lm-hn.glb.gz, 15.4 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lm_thaprua` | 17.4×12.3×17.4 | 1622 | — | small three-tier tower on a lake islet with arched openings (stylised, original) |

### `midrise` — midrise.glb.gz, 22.1 kB (12 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `mr_shop` | 4.0×4.2×1.3 | 176 | A+B | block ground floor 4 × 4.2 m: glass shop front, roll shutter box, a blank sign panel; paint A = facade, paint B = sign |
| `mr_floor_ac` | 4.0×3.3×0.6 | 212 | A | block floor 4 × 3.3 m: a wide window and an AC unit under it; paint A = facade |
| `mr_floor_balc` | 4.0×3.3×1.3 | 334 | A | block floor 4 × 3.3 m: balcony with a solid parapet, glass door, AC unit and plants; paint A = facade |
| `mr_floor_sign` | 4.0×3.3×1.2 | 232 | A+B | block floor 4 × 3.3 m: a blank sign board on the facade and a vertical blade sign; paint A = facade, paint B = signs |
| `mr_cap` | 4.0×0.9×0.5 | 24 | A | block cornice cap 4 m: a projecting slab and band over the top floor; paint A = facade |
| `tw_lobby` | 4.0×6.0×2.1 | 96 | A | glass tower lobby 4 × 6 m: tall glazing, stone piers and a canopy; paint A = piers and canopy |
| `tw_glass` | 4.0×14.4×0.4 | 192 | A | glass tower: 4 storeys of curtain wall 4 × 14.4 m, spandrel bands and mullions; paint A = spandrels |
| `tw_fins` | 4.0×14.4×0.8 | 204 | A | glass tower: 4 storeys 4 × 14.4 m with vertical sun fins and thin floor lines; paint A = fins |
| `tw_crown` | 4.0×3.0×0.3 | 108 | A | glass tower crown 4 × 3 m: a louvred screen over the roof plant; paint A = frame |
| `co_ground` | 4.0×4.6×0.5 | 228 | A | colonial-era ground floor 4 × 4.6 m: rusticated base, an arched door with a fanlight and keystone; paint A = facade |
| `co_floor` | 4.0×4.2×0.8 | 428 | A | colonial-era upper floor 4 × 4.2 m: a tall French window with green shutters, pediment, pilasters and an iron balconette; paint A = facade |
| `co_cornice` | 4.0×1.3×0.6 | 284 | A | colonial-era cornice 4 × 1.5 m: a moulded cornice and a balustrade; paint A = facade |

### `nhaong` — nhaong.glb.gz, 34.7 kB (8 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `no_shop` | 4.0×3.6×2.5 | 384 | A+B | ground floor shop front 4 × 3.6 m: paint A = facade, paint B = awning and sign |
| `no_floor` | 4.0×3.3×0.4 | 480 | A | upper floor 4 × 3.3 m with two shuttered windows; paint A = facade |
| `no_floor_balcony` | 4.0×3.3×1.4 | 768 | A | upper floor with a balcony, railing, plants and laundry; paint A = facade |
| `no_floor_cage` | 4.0×3.3×1.0 | 576 | A | upper floor with an iron window cage (chuồng cọp) and plants; paint A = facade |
| `no_roof_flat` | 4.0×2.5×4.0 | 128 | A | flat roof 4 × 4 m (scale to the footprint): parapet and a stair hut; paint A = walls |
| `no_roof_ton` | 4.4×2.9×4.4 | 288 | A+B | corrugated tôn shed on the roof (4 × 4 m); paint A = posts, paint B = sheets |
| `no_roof_ngoi` | 4.5×1.8×4.7 | 204 | A | clay-tile gable roof, ridge along x (4 × 4 m); paint A = gable walls |
| `no_roof_terrace` | 4.0×2.8×4.0 | 822 | A | roof terrace 4 × 4 m: parapet, pergola and potted plants; paint A = walls |

### `people` — people.glb.gz, 53.1 kB (8 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `walker_base` | 0.7×1.7×0.6 | 1186 | A+B | paint A = top, paint B = trousers |
| `walker_nonla` | 1.1×1.9×1.1 | 1476 | A+B | nón lá; paint A = top, paint B = trousers |
| `walker_aodai` | 0.7×1.7×0.6 | 1366 | A | áo dài with front/back panels; paint A = the dress; white trousers |
| `walker_aobaba` | 0.7×1.7×0.6 | 1474 | A+B | áo bà ba and a khăn rằn scarf; paint A = top, paint B = trousers |
| `walker_school` | 0.6×1.5×0.6 | 1234 | A | school uniform: white shirt, navy trousers, red scarf, a backpack (paint A) |
| `walker_office` | 0.7×1.7×0.6 | 1286 | A+B | office: paint A = shirt, paint B = trousers; a tie and a briefcase |
| `walker_hivis` | 0.8×1.7×0.8 | 1362 | A+B | worker: hi-vis vest, hard hat; paint A = shirt, paint B = trousers |
| `walker_elderly` | 0.7×1.6×0.7 | 1322 | A+B | elderly, stooped with a cane; paint A = top, paint B = trousers |

### `props` — props.glb.gz, 39.5 kB (15 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `pole_transformer` | 2.2×10.0×1.2 | 792 | — | concrete power pole with crossarms, insulators, a transformer platform, cable coils |
| `street_lamp` | 0.4×7.5×2.4 | 160 | — | street lamp: the arm reaches +z over the road (head at z≈1.9, y≈7.3) |
| `stall_cart` | 1.8×2.9×1.3 | 524 | A | xe đẩy street-food cart with a glass case; paint A = awning |
| `stool_plastic` | 0.3×0.3×0.3 | 118 | A | ghế nhựa: low plastic stool; paint A |
| `table_plastic` | 0.7×0.5×0.5 | 124 | A | bàn nhựa: low plastic table; paint A |
| `stools_set` | 1.4×0.6×1.2 | 556 | A+B | a low table (paint A) with four stools (paint B) and two glasses |
| `pot_plant` | 0.7×1.2×0.9 | 298 | A | a glazed pot (paint A) with a leafy plant |
| `pot_tall` | 1.2×2.2×1.1 | 296 | A | a tall planter with a small clipped tree (cây cảnh); paint A = pot |
| `planter_box` | 1.0×0.5×0.3 | 440 | — | a balcony flower box with flowers |
| `sign_frame_v` | 0.7×2.6×0.4 | 80 | A | biển dọc: a vertical blank signboard (paint A) in a frame; no text |
| `sign_frame_h` | 3.6×0.9×0.2 | 56 | A+B | a horizontal blank shop sign (paint A) with a frame (paint B); no text |
| `water_tank_h` | 1.6×1.6×0.9 | 320 | — | bồn inox: a horizontal stainless water tank on a stand |
| `water_tank_v` | 0.9×1.6×0.9 | 218 | — | a vertical water tank on a low stand |
| `antenna_tv` | 1.1×3.0×1.4 | 100 | — | a TV antenna on a mast |
| `antenna_dish` | 0.8×1.3×0.7 | 126 | — | a small satellite dish on a bracket |

### `trees` — trees.glb.gz, 65.7 kB (6 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `tree_bang` | 6.0×6.7×6.4 | 868 | — | cây bàng: tiered flat crowns, ~8 m |
| `tree_sao` | 5.1×13.8×4.4 | 416 | — | cây sao: tall straight trunk, narrow oval crown, ~14 m |
| `tree_dau` | 6.5×15.6×5.1 | 434 | — | cây dầu: very tall pale trunk, small high crown, ~16 m |
| `palm_coconut` | 7.2×8.4×6.9 | 888 | — | dừa: leaning curved trunk, drooping fronds, coconuts, ~8 m |
| `palm_royal` | 7.4×14.3×7.5 | 814 | — | cau vua: straight grey trunk with a bulge, green crownshaft, ~12 m |
| `bamboo_clump` | 6.5×8.0×7.3 | 1660 | — | bụi tre: a clump of leaning culms with leaf clusters, ~7 m |

### `vehicles` — vehicles.glb.gz, 146.3 kB (18 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `veh_scooter` | 0.8×1.9×1.8 | 1266 | A+B | xe tay ga; paint A = body, paint B = rider's shirt |
| `veh_underbone` | 0.8×1.9×1.9 | 1326 | A+B | xe số (underbone); paint A = body, paint B = rider |
| `veh_sport` | 0.8×1.9×1.9 | 1408 | A+B | xe côn tay (manual motorbike); paint A = tank and fairings, paint B = rider |
| `veh_escooter` | 0.8×1.9×1.8 | 1258 | A+B | xe máy điện: smooth body, LED band; paint A = body, paint B = rider |
| `veh_delivery` | 0.8×1.9×1.9 | 1322 | A+B | delivery motorbike: box and jacket share paint B (no logos) |
| `veh_cargo` | 1.2×1.9×1.9 | 1746 | A+B | motorbike carrying goods (sacks, crates); paint A = body, paint B = rider |
| `veh_bicycle` | 0.8×2.1×1.7 | 994 | A+B | xe đạp; paint A = frame, paint B = rider (nón lá) |
| `veh_xichlo` | 1.0×2.2×2.5 | 1312 | A+B | xích lô: passenger seat in front (paint A), driver behind (paint B) |
| `veh_sedan` | 1.9×1.5×4.6 | 900 | A | paint A = body |
| `veh_hatch` | 1.8×1.6×4.0 | 900 | A | hatchback; paint A = body |
| `veh_suv` | 2.0×1.9×4.7 | 924 | A | SUV with roof rails; paint A = body |
| `veh_mpv` | 1.9×1.9×4.7 | 900 | A | MPV / minivan; paint A = body |
| `veh_pickup` | 2.0×1.8×5.3 | 924 | A | pickup with an open bed; paint A = body |
| `veh_taxi` | 1.9×1.7×4.5 | 956 | A | taxi with a plain roof light (no text); paint A = body |
| `veh_bus` | 2.9×3.3×10.6 | 524 | A | city bus; paint A = body; doors on the right (-x) |
| `veh_coach` | 2.5×3.6×12.1 | 612 | A | sleeper coach (xe giường nằm): two window rows; paint A = body |
| `veh_boxtruck` | 2.6×3.2×7.0 | 628 | A | box truck; paint A = cab |
| `veh_container` | 2.8×3.5×12.6 | 1624 | A+B | container truck; paint A = cab, paint B = the container |

### `vehicles2` — vehicles2.glb.gz, 197.1 kB (19 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `veh_congnong` | 1.6×2.1×3.8 | 1690 | A+B | xe công nông: exposed engine, flywheel and radiator on two small front wheels, tiller handles, an open bed of sacks on two big wheels; paint A = engine, paint B = driver's shirt |
| `veh_bagac` | 1.2×1.9×2.6 | 1366 | A+B | xe ba gác máy: a motorbike front pulling a flat bed of water jugs on two wheels; paint A = front body, paint B = rider |
| `veh_xebo` | 1.3×2.1×4.1 | 1586 | B | xe bò: a yellow-brown ox pulling a two-wheeled wooden cart with a woven arched roof, the driver up front; paint B = driver's shirt |
| `veh_moto_chicken` | 1.4×1.9×1.9 | 2004 | A+B | motorbike carrying domed bamboo chicken cages; paint A = body, paint B = rider |
| `veh_moto_foam` | 1.3×1.9×1.9 | 1614 | A+B | motorbike with a tall stack of white styrofoam boxes; paint A = body, paint B = rider |
| `veh_moto_kumquat` | 1.0×2.4×2.1 | 2206 | A+B | Tết: a potted kumquat tree strapped behind the rider; paint A = body, paint B = rider |
| `veh_moto_peach` | 1.1×2.3×2.0 | 2150 | A+B | Tết: a peach-blossom branch strapped behind the rider; paint A = body, paint B = rider |
| `veh_xeom` | 0.8×1.9×1.9 | 1648 | A+B | xe ôm: an underbone with its rider (faded jacket = paint B) and a passenger; paint A = body |
| `veh_ridehail` | 0.8×1.9×1.8 | 1588 | A+B | ride-hail scooter: rider in a plain jacket (paint B, never a brand colour, no logo) and a passenger; paint A = body |
| `veh_courier` | 0.8×1.9×1.8 | 1322 | A+B | delivery scooter with a big insulated cube bag (paint B, plain, no logo) and a matching plain jacket; paint A = body |
| `veh_rain_scooter` | 1.0×1.9×1.8 | 1406 | A+B | scooter rider in an áo mưa poncho (paint B) draped over the handlebar; paint A = body |
| `veh_brt` | 2.5×3.5×12.1 | 512 | A | BRT bus, 12 m: raised floor, doors on the left for island platforms (+x); paint A = body |
| `veh_schoolbus` | 2.2×2.9×7.6 | 456 | A | school minibus, 7.5 m, yellow with a dark band and a plain roof sign; paint A = body |
| `boat_ghebau` | 4.5×11.9×15.1 | 540 | A | ghe bầu: a broad Central-coast wooden sailing boat, ~15 m, three masts with battened lug sails; paint A = hull |
| `boat_pha` | 10.8×4.6×30.0 | 756 | A | phà: a 30 m river car ferry, ramps at both ends, a side wheelhouse, cars and motorbikes on deck; paint A = hull |
| `boat_fastferry` | 10.1×8.2×40.0 | 388 | A | tàu cao tốc: a 40 m high-speed passenger catamaran to the islands; paint A = hulls and band |
| `cable_gondola` | 1.8×3.8×2.0 | 176 | A | cable-car gondola cabin hanging under its grip (origin = the cable); paint A = cabin |
| `cable_tram` | 4.0×5.7×6.5 | 300 | A | aerial tramway car (large cabin under a wheeled carriage; origin = the cable); paint A = cabin |
| `horse_pack` | 1.3×1.8×2.1 | 702 | — | ngựa thồ: a small brown mountain pack horse with a basket each side, ~2 m |
