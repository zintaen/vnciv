# Role-play asset kit (web/assets/game/)

Low-poly models for the role-play mode ("Nhập vai"), loaded by `web/js/ext/game/assets.js` only when the mode opens.

## Sources and licences

| what | source | author | licence | date |
|---|---|---|---|---|
| every model below | made in code by `tools/blender/vnkit.py` (+ `vnkit_lib.py`, `glb.py`); the `vehicles2` pack (phase V) by `tools/blender/vnkit_v.py`, Blender 5.3.0; the `.blend` copy is `tools/blender/vnkit.blend` | the vnciv project | the repository's licence (MIT) | 2026-11-29 |
| the `nature` pack (55 models: crops, trees, places of worship, landscape landmarks, craft stations, fire/reef effects, Vietnamese road signs after QCVN 41:2019 with plate text slots) | made in code by `tools/blender/vnkit_n.py`, Blender 5.3.0; no third-party meshes, no brand logos | the vnciv project | the repository's licence (MIT) | 2026-11-29 |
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
  Draco: both need a WebAssembly decoder (the CSP allows our own since 2026-12-01, for KTX2; not adopted for meshes
  yet); DecompressionStream is native. `gunzip -c pack.glb.gz > pack.glb` opens in any
  glTF viewer.
* `kit.json`: packs (file, bytes, assets), every asset's size, min corner, vertex/triangle counts, paints and a note;
  `core` (packs every scene loads), `scenes` (landmark packs per scene id), `total_bytes`.
* Units: metres; models face +z; origin on the ground at the model's centre, except: nhà ống facade modules (origin at
  the bottom centre of the front wall line, the wall going back to z = -0.25, details forward), roof modules (a 4 × 4 m
  roof, origin at the roof's centre at the top of the walls; scale x/z to the footprint); tier-A landmark models (lma-*,
  tools/blender/vnkit_lm.py) stand at their place's origin unturned (x east, z south).

Loading (G1.6): the mode opens a scene with `nhaong`, `props` and the scene's landmark pack; `assets.js` `LATE` (trees,
vehicles, people, boats, animals) loads after the first frame and replaces the procedural stand-ins (world.js
`kitLife`). The nhà ống modules draw the kit houses near the player (docs/DATA_CONTRACTS.md, "G1.6 kit streets"). G1.7: the
`midrise` pack (shophouse-block, glass-tower and colonial-era facade modules, same convention as the nhà ống ones) loads
with the landmark pack for hcm, hn and dn only (kit.json "scenes"); see "G1.7 big-city facades" there.

Rebuild: `blender -b --factory-startup -P tools/blender/vnkit.py` (all packs, ~3 s; `-- trees people` for some), then
`node web/js/ext/game/assets.test.mjs`.

## Culture objects (stream culture3d)

Iconic Vietnamese objects and small structures, made close to the real thing in `tools/blender/vnkit_c.py`
(+ `vnkit_c_road.py`, `vnkit_c_boat.py`, `vnkit_c_street.py`; each file cites the published dimensions it uses, and
marks estimates). They replace existing ids in place (same id, pack and paints) or join the `culture-*` packs (street,
village, home, water, rail: loaded by need, not in `core`). Coarser LOD levels load on demand
(`lod/<pack>-l<N>.glb.gz` from lod.json, made by `tools/lod.py`). Materials are our own named values (`vnkit_lib.MAT`: colour, roughness, metalness → GLB `_RM`, kit.json
`pbr`), with baked AO and wear; no third-party meshes or textures, no brands, logos or text (number plates, signboards,
câu đối and the cổng làng plaque are blank). The QCVN 41 signs and
street-name plates stay the `nature` pack ones (they carry plate text slots for core data).

Rank rule (`python3 tools/culture3d_rank.py`, models made in this order): score = 3 × drawn (the game already draws the
id) + 2 × seen (the sim spawns it or every street / village / water scene shows it) + log2(1 + hits), hits = records in
culture.json, regions.json, livelihood.json, transit.json and vehmix.json naming one of the item's Vietnamese keywords.

| rank | id | what | drawn | seen | hits | score |
|---|---|---|---|---|---|---|
| 1 | `pho_stall` | phở stall with plastic stools | 1 | 1 | 109 | 11.8 |
| 2 | `market_stall` | market stall (sạp chợ) | 1 | 1 | 42 | 10.4 |
| 3 | `boat_pha` | phà | 1 | 1 | 24 | 9.6 |
| 4 | `boat_ghe` | ghe chợ nổi | 1 | 1 | 19 | 9.3 |
| 5 | `veh_xeom` | xe ôm | 1 | 1 | 13 | 8.8 |
| 6 | `veh_bagac` | xe ba gác | 1 | 1 | 13 | 8.8 |
| 7 | `veh_underbone` | xe số (Cub/Dream-style underbone) | 1 | 1 | 9 | 8.3 |
| 8 | `veh_scooter` | xe tay ga | 1 | 1 | 9 | 8.3 |
| 9 | `boat_sampan` | xuồng / sampan | 1 | 1 | 9 | 8.3 |
| 10 | `tra_da` | trà đá corner | 0 | 1 | 64 | 8.0 |
| 11 | `boat_trawler` | tàu cá with squid lights | 1 | 1 | 6 | 7.8 |
| 12 | `non_la` | nón lá | 0 | 1 | 53 | 7.8 |
| 13 | `veh_congnong` | xe công nông | 1 | 1 | 5 | 7.6 |
| 14 | `cable_gondola` | cable-car gondola | 1 | 1 | 4 | 7.3 |
| 15 | `veh_xebo` | xe bò | 1 | 1 | 3 | 7.0 |
| 16 | `chum_vai` | chum / vại | 0 | 1 | 31 | 7.0 |
| 17 | `lua_phoi` | lúa phơi | 0 | 1 | 31 | 7.0 |
| 18 | `veh_xichlo` | xích lô | 1 | 1 | 2 | 6.6 |
| 19 | `xe_banh_mi` | xe bánh mì | 1 | 1 | 2 | 6.6 |
| 20 | `ben_nuoc` | bến nước | 0 | 1 | 11 | 5.6 |
| 21 | `boat_thung` | thuyền thúng | 0 | 1 | 8 | 5.2 |
| 22 | `veh_bus` | xe buýt | 1 | 1 | 0 | 5.0 |
| 23 | `veh_taxi` | taxi | 1 | 1 | 0 | 5.0 |
| 24 | `hang_rao_tre` | hàng rào tre | 0 | 1 | 6 | 4.8 |
| 25 | `co` | cờ (flag on a pole) | 0 | 1 | 4 | 4.3 |
| 26 | `cong_lang` | cổng làng | 0 | 1 | 4 | 4.3 |
| 27 | `rom_ra` | đống rơm | 0 | 1 | 3 | 4.0 |
| 28 | `sign_street` | street-name plate (QCVN 41) | 0 | 1 | 3 | 4.0 |
| 29 | `train_se` | tàu Thống Nhất (SE) car | 0 | 1 | 2 | 3.6 |
| 30 | `ban_tho` | bàn thờ gia tiên | 0 | 0 | 8 | 3.2 |
| 31 | `metro_car` | metro car | 0 | 1 | 1 | 3.0 |
| 32 | `boat_junk` | Hạ Long junk (tàu du lịch buồm nâu) | 0 | 0 | 5 | 2.6 |
| 33 | `long_den` | lồng đèn Trung thu | 0 | 0 | 5 | 2.6 |
| 34 | `cay_quat` | cây quất Tết | 0 | 0 | 4 | 2.3 |
| 35 | `ganh_hang_rong` | gánh hàng rong (đòn gánh + quang + thúng) | 0 | 1 | 0 | 2.0 |
| 36 | `cay_dao` | cành / cây đào Tết | 0 | 0 | 3 | 2.0 |
| 37 | `gieng_lang` | giếng làng | 0 | 1 | 0 | 2.0 |
| 38 | `cay_da` | cây đa | 0 | 1 | 0 | 2.0 |
| 39 | `sign_qcvn` | QCVN 41 sign posts | 0 | 1 | 0 | 2.0 |
| 40 | `quat` | quạt (hand fan) | 0 | 0 | 2 | 1.6 |
| 41 | `cau_doi` | câu đối | 0 | 0 | 0 | 0.0 |

Preview: `blender -b --factory-startup -P tools/blender/vnkit_c_sheet.py -- OUT [id …]`, then
`uv run --with pillow python tools/culture3d_sheet.py OUT sheet.png`.

## Plants on leaf cards (stream real3)

The trees, palms, bamboo and crops (tools/blender/vnkit_c_foliage.py, which replaces their ids in place) are real
trunks and limbs with alpha-cut leaf cards on one foliage atlas, `tex/foliage-1024.webp`
(`tex/foliage.json`; original procedural art, tools/foliage_tex.py, layout tools/blender/foliage_atlas.py; the game
takes the largest tier ≤ lod.json `budgets.tiers.real.maxTex`). Every plant carries GLB `_WIND` (bend, flutter; the
wind of assets.js `WIND`), leaf cards `TEXCOORD_0`. tools/lod.py thins the cards (not collapsed) and ends each plant
3 m or taller in an impostor: two crossed cards textured from renders of LOD0 in `lod/<pack>-imp.webp`
(tools/blender/impostor.py). The lazy pack `cover` holds the ground cover the role-play instances (2 × 2 m rice
patches by stage, grass, weeds, reeds). No third-party inputs.

Rebuild: `uv run --with numpy --with pillow python tools/foliage_tex.py`, then `vnkit.py -- trees cover culture-village`,
`vnkit_n.py`, `vnkit_d.py -- --packs trees2,trees3,regional` (it also restores every plant's `life`), then tools/lod.py
per pack (trees, cover, nature: --class prop; culture-village, regional, trees2, trees3: --class building).

## Assets (mirrors kit.json; total 36329 kB)


### `animals` — animals.glb.gz, 389.1 kB (5 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `egret` | 0.3×1.1×0.8 | 1678 | — | con cò: white egret with long legs, ~0.9 m |
| `dog` | 0.3×0.8×0.9 | 9999 | — | chó ta: tan village dog with a curled tail, ~0.7 m |
| `chicken` | 0.2×0.6×0.6 | 7000 | — | gà trống ta: a red-gold rooster with a black tail, 0.58 m |
| `duck` | 0.2×0.5×0.6 | 7000 | — | vịt cỏ: a light brown field duck, 0.47 m |
| `buffalo` | 1.1×1.4×2.5 | 11999 | — | con trâu: grey water buffalo with swept-back horns, ~2.6 m |

### `animals2` — animals2.glb.gz, 1383.9 kB (19 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `piglets` | 0.9×0.2×1.0 | 2898 | — | lợn con: a group of 4 piglets (pink, pink, spotted, black), 1.2 m base |
| `duck_herder` | 1.1×3.0×0.5 | 2384 | A | người chăn vịt: a man in a nón lá with a 3 m bamboo pole and a red cloth, behind the flock; paint A = shirt, B = trousers |
| `horse` | 0.5×1.6×2.0 | 2374 | — | ngựa: small northern highland horse, bay-brown with black mane and tail, saddle-less, ~1.3 m at the withers |
| `horse_rider` | 0.8×2.3×2.0 | 2592 | — | ngựa Bắc Hà: the horse with a man in a nón lá riding astride on a red saddle cloth |
| `dog_black` | 0.3×0.7×0.8 | 7999 | — | chó đen: a black village dog with a lighter muzzle, ~0.55 m |
| `buffalo_calf` | 0.5×1.0×1.4 | 7000 | — | nghé: a grey-brown buffalo calf, ~0.9 m at the withers |
| `buffalo_graze` | 1.1×1.5×2.5 | 8999 | — | trâu gặm cỏ: a buffalo with its head down grazing, ~2.4 m |
| `cow_calf` | 0.5×0.9×1.1 | 6999 | — | bê: a yellow calf, 0.8 m at the withers |
| `cat` | 0.3×0.4×0.5 | 8999 | — | mèo mướp: a grey-brown tabby sitting with its tail round it, 0.4 m high |
| `cat_lying` | 0.2×0.3×0.7 | 9000 | — | mèo nằm: a grey-brown tabby lying with its paws ahead, 0.7 m with the tail |
| `buffalo_rider` | 1.2×2.4×2.9 | 8000 | — | cưỡi trâu: a small boy in a brown shirt and nón lá on a grey buffalo |
| `pig_black` | 0.3×0.6×0.9 | 7000 | — | lợn đen (ỉ / Mường Khương type): a black pig with white feet, 0.9 m long |
| `chicken_flock` | 1.1×0.6×0.8 | 7203 | — | gà mẹ con: a hen with five chicks and a rooster |
| `duck_flock` | 2.8×0.5×2.7 | 9900 | — | đàn vịt cỏ: nine ducks, brown and white, in a loose V, ~2.7 m |
| `cow_yellow` | 0.5×1.2×1.9 | 7999 | — | bò vàng: the small yellow-brown Vietnamese cow, 1.2 m at the hump, 1.85 m long |
| `goat` | 0.3×0.7×1.0 | 6000 | — | dê cỏ: a brown goat with a black back stripe and beard, ~0.6 m at the withers |
| `pig` | 0.3×0.8×1.1 | 7000 | — | lợn trắng: a pink-white farm pig, 1.15 m long |
| `goat_herd` | 1.7×0.7×2.4 | 8795 | — | đàn dê cỏ: four goats and a kid in brown, black and pale coats |
| `dog_yellow` | 0.2×0.7×0.8 | 8000 | — | chó vàng: the common sandy-yellow Vietnamese dog with a pale chest, ~0.55 m |

### `boats` — boats.glb.gz, 275.1 kB (5 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `boat_thung` | 2.4×0.7×2.1 | 2126 | — | thuyền thúng: a round basket boat 1.9 m across, woven bamboo coated in tar outside, the weave showing inside, a thick bamboo hoop rim, a seat plank and a paddle |
| `boat_ghe` | 2.5×6.3×11.3 | 4220 | A | ghe of the floating markets: a 9 m planked wooden boat, painted eyes at the bow, an arched cabin roof, a long-tail engine, a load of melons and pumpkins and the cây bẹo pole with the goods on sale hung at its top; paint A = hull |
| `boat_sampan` | 1.5×2.2×5.8 | 1932 | A | xuồng / đò: a 5 m planked river boat with a woven bamboo canopy (mui) and a rower standing at the stern with a long oar; paint A = hull |
| `boat_trawler` | 4.7×10.6×15.1 | 4992 | A | tàu cá: a 15 m wooden offshore fishing boat with a high flared bow, a painted hull with red and white bands, a wheelhouse aft, a foremast with the national flag, net drum and two rows of squid-attracting lamps hung along the sides; paint A = hull |
| `boat_barge` | 9.5×10.5×60.6 | 4862 | A | sà lan tự hành miền Bắc, chạy không: a 60.5 x 8.9 m self-propelled river barge riding high and empty, its open hold in bays, deck house and wheelhouse at the stern; paint A = hull |

### `boats2` — boats2.glb.gz, 700.7 kB (10 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `boat_motor` | 2.6×2.7×7.5 | 788 | A+B | ca nô: a 7 m fibreglass motorboat, centre console with a windscreen, a canvas sun top, seats and an outboard engine; paint A = hull, paint B = sun top |
| `boat_net_raft` | 6.1×4.0×12.9 | 712 | — | bè vó: a 4 x 4 m bamboo raft with a hut, an A-frame and a long lever carrying a 6 x 6 m lift net on a cross of bent bamboo, raised out of the water |
| `boat_barge_rice` | 4.2×3.0×16.1 | 2176 | — | ghe chở lúa: a 16 m Mekong wooden rice barge, an arched plank roof over the hold, rice sacks at the open bow and a stern deck with the tiller |
| `boat_tourist_river` | 3.8×4.0×17.7 | 1468 | — | thuyền rồng: a 16 m Huế / Mekong dragon tourist boat, a gilded dragon head prow and tail, a flat roof on red posts over rows of benches |
| `boat_trang_an` | 1.8×2.1×6.0 | 2214 | A | đò Tràng An / Tam Cốc: a 6 m thin steel sampan, a rower at the stern in a nón lá and three tourists in orange life vests; paint A = tourists' trousers |
| `boat_kayak` | 2.2×1.0×4.5 | 828 | A | kayak Hạ Long: a 4.5 m sit-on-top tandem sea kayak with two paddlers in life vests; paint A = hull |
| `boat_do_ngang` | 2.7×2.4×11.1 | 2380 | A | đò ngang: a 9 m wooden river-crossing ferry boat with a plank deck, three motorbikes and their riders standing by them, a long-tail engine at the stern; paint A = hull |
| `boat_xuong` | 1.2×0.8×4.5 | 18000 | — | xuồng ba lá at the floating market: a 4.5 m rowboat, a woman in a nón lá standing at the stern rowing with crossed oars, fruit in the bottom; paint A = her shirt |
| `boat_barge_loaded` | 6.8×8.6×29.4 | 3450 | A | sà lan nhỏ miền Nam chở cát: a 29.3 x 6.2 m self-propelled barge laden low in the water, one heap of sand, damp waterline band, truck tyres, coaming and a small stern house; paint A = hull |
| `boat_barge_64` | 12.4×10.8×64.4 | 5938 | A | sà lan tự hành chở cát: a 64.2 x 11.8 m self-propelled barge, the size met most on the Tiền, Hậu and Đồng Nai rivers, laden to half a metre of freeboard with three heaps of sand, two-storey house at the stern; paint A = hull |

### `cover` — cover.glb.gz, 49.6 kB (8 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `cover_rice_flooded` | 1.9×0.2×1.9 | 400 | — | lúa (flooded): a 2 x 2 m patch of 10 x 10 transplanted hills 0.2 m apart, ~0.18 m tall; rows along x, tiles edge to edge |
| `cover_rice_young` | 2.0×0.4×2.0 | 400 | — | lúa (young): a 2 x 2 m patch of 10 x 10 transplanted hills 0.2 m apart, ~0.36 m tall; rows along x, tiles edge to edge |
| `cover_rice_green` | 2.2×0.9×2.2 | 400 | — | lúa (green): a 2 x 2 m patch of 10 x 10 transplanted hills 0.2 m apart, ~0.85 m tall; rows along x, tiles edge to edge |
| `cover_rice_ripe` | 2.2×1.0×2.3 | 400 | — | lúa (ripe): a 2 x 2 m patch of 10 x 10 transplanted hills 0.2 m apart, ~0.95 m tall; rows along x, tiles edge to edge |
| `cover_grass_tuft` | 0.5×0.4×0.5 | 12 | — | cỏ: a tuft of fine grass blades ~0.35 m tall, ~0.5 m across |
| `cover_weed_clump` | 0.5×0.3×0.5 | 16 | — | cỏ dại lá rộng: a low F_broadleaf weed F_clump ~0.3 m tall, ~0.5 m across |
| `cover_reed_clump` | 0.9×1.4×1.0 | 18 | — | lau sậy / cói: a reed and sedge F_clump at a wet edge ~1.3 m tall with plumes, ~0.8 m across |
| `cover_rice_stubble` | 2.0×0.2×2.2 | 632 | — | lúa (stubble): a 2 x 2 m patch of 10 x 10 transplanted hills 0.2 m apart, ~0.15 m tall; rows along x, tiles edge to edge |

### `culture-home` — culture-home.glb.gz, 200.6 kB (7 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `quat` | 0.3×0.4×0.0 | 304 | A | quạt nan: a round hand fan of split bamboo ribs fanned from a bamboo handle and covered with paper (paint A), ~0.42 m long; origin at the handle's end, the face upright along +y |
| `long_den` | 0.5×1.4×0.1 | 512 | A+B | đèn ông sao: the Trung thu five-pointed star lantern of a bamboo frame covered in red cellophane (paint A), 0.5 m across, with paper tassels at two points and a candle inside, carried on a 0.9 m bamboo stick; origin at the stick's foot |
| `cay_dao` | 0.6×1.6×0.8 | 3770 | A | cây đào Tết: a peach-blossom branch tree ~1.8 m in a glazed pot, bare dark branches with pink blossom clusters (paint A, so bích đào / phai / bạch are paints) and a few young leaves |
| `cau_doi` | 1.2×1.6×0.0 | 184 | — | câu đối: a pair of vertical lacquered red boards with gilt borders, 1.6 x 0.26 m, hung 0.9 m apart either side of an altar or a door (blank: the kit carries no characters); origin on the floor between them, boards facing +z, against a wall at z = 0 |
| `ban_tho` | 2.1×2.6×0.7 | 2302 | — | bàn thờ gia tiên: a carved dark wood altar 1.53 x 0.61 m (a Lỗ Ban size), its top at 1.27 m on a stepped base, with a bronze incense bowl (bát hương), two candlesticks, a five-fruit tray (mâm ngũ quả), vases of flowers, cups and a framed board behind (blank), a blank câu đối pair either side; faces +z, back at z = -0.31 |
| `co` | 1.3×4.0×0.1 | 220 | — | cờ đỏ sao vàng on a 4 m pole (household / street flag): a 1.2 x 0.8 m red field (width 2/3 of the length) with a centred yellow five-pointed star whose points lie 1/5 of the length from its centre, slightly waved; origin at the pole foot, the flag flying toward +x |
| `cay_quat` | 1.0×1.5×1.1 | 11052 | — | cây quất Tết: a kumquat bush ~1.3 m in a glazed pot, a dense round crown hung with orange fruit and a few red envelopes (blank) on the branches |

### `culture-rail` — culture-rail.glb.gz, 63.5 kB (2 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `train_se` | 2.9×4.0×20.1 | 3924 | A | tàu Thống Nhất (SE) passenger coach on metre gauge (1000 mm): ~19.8 m over the couplers, ~2.8 m wide (body size estimated, no published VNR coach drawing), side windows, end doors, gangway, two 2-axle bogies, roof A/C; paint A = livery band and skirt; origin on the rail top |
| `metro_car` | 3.1×4.6×20.4 | 2680 | A+B | metro cab car after HCMC Line 1 (3-car sets, standard gauge 1435 mm, 1500 V DC overhead): ~20.5 m long, ~3.0 m wide (estimated), four double doors a side, a raked nose with a big windscreen, single-arm pantograph; paint A = body, paint B = livery stripe; no logo; origin on the rail top |

### `culture-street` — culture-street.glb.gz, 196.7 kB (5 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `pho_stall` | 2.9×1.5×2.2 | 6562 | A+B | quán phở vỉa hè: a stainless steel cart-cabinet with a glass case (noodles, herbs, sliced beef), a big broth pot on a gas ring, a ladle, stacked bowls, two low tables and eight low stools; paint A = tables, paint B = stools |
| `non_la` | 0.5×0.3×0.5 | 1276 | — | nón lá: a conical hat of dried palm leaf over 16 bamboo rings, 0.44 m across, with a red ribbon strap (carried, hung on a stall or worn; origin at the rim centre) |
| `ganh_hang_rong` | 0.8×1.3×2.3 | 2792 | — | gánh hàng rong: a 1.6 m bamboo carrying pole (đòn gánh) with a quang of four cords at each end holding a round basket of fruit (front) and a flat tray on a basket (back); the pole at shoulder height 1.3 m, origin under its middle (a carrier stands there, pole along z) |
| `market_stall` | 2.5×2.4×2.0 | 6422 | A | sạp chợ: a 2 x 1.2 m wooden stall table on posts under a tarpaulin canopy on bamboo poles, with round trays and baskets of fruit and vegetables, a dial scale and a hanging bunch of bananas; paint A = the tarpaulin |
| `tra_da` | 1.1×0.8×1.3 | 2278 | A | góc trà đá vỉa hè: a low wooden bench-table with a big insulated tea jug, glasses of iced tea, a plate of roasted peanuts and a jar of sweets, a bamboo water pipe, and four low stools; paint A = stools |

### `culture-village` — culture-village.glb.gz, 155.9 kB (7 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `chum_vai` | 1.2×1.0×0.8 | 900 | — | chum và vại: a big unglazed clay storage jar (chum, ~0.9 m) with a wooden lid and a coconut-shell ladle, and a smaller brown-glazed vại beside it |
| `lua_phoi` | 3.7×0.2×3.1 | 1758 | — | lúa phơi: freshly threshed rice spread to dry on a 3 x 2 m patch of yard, raked into furrows, a wooden rake and a heap at one side; origin at the patch centre |
| `rom_ra` | 2.5×3.2×2.7 | 600 | — | đống rơm: a village straw stack built around a bamboo pole, ~2.6 m high and 2.2 m across, with a straw cap and loose straw at the foot |
| `hang_rao_tre` | 3.0×1.4×0.1 | 576 | — | hàng rào tre: a 3 m x 1.2 m village bamboo fence segment: a post every 1.5 m, three split-bamboo rails and close vertical slats tied on; tileable along x (the post at +x belongs to the next segment) |
| `gieng_lang` | 2.5×2.5×2.6 | 834 | — | giếng làng: a round village well of laterite (đá ong) blocks, 1.2 m inner diameter, wall 0.7 m high and 0.25 m thick, water 1 m down, a paved apron, a bamboo-pole bucket (gầu) resting on the rim |
| `cong_lang` | 6.1×5.2×2.5 | 740 | — | cổng làng (Northern delta): a 5.6 m wide brick-and-lime gate, an arched 2.4 m x 2.9 m passage under a tiled double-eaved roof with curled corners, two side pillars topped by lotus finials, a blank name plaque over the arch (no characters); faces +z, origin at the threshold centre |
| `cay_da` | 17.8×15.1×17.9 | 3824 | — | cây đa đầu làng: an old banyan (Ficus benghalensis) ~15 m tall and 16 m across: a fluted, buttressed trunk, thick limbs, aerial roots hanging and rooting as pillar trunks, a wide dark crown of glossy leaves, and a small stone shrine (miếu) on a laterite plinth at its foot |

### `culture-water` — culture-water.glb.gz, 57.8 kB (2 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `boat_junk` | 5.9×23.2×33.2 | 4312 | — | tàu du lịch Hạ Long: a 30 m wooden cruise junk, varnished planked hull with a raised stern, three decks with cabin windows and a sundeck rail, three masts with brown battened sails |
| `ben_nuoc` | 2.0×2.5×4.3 | 516 | — | bến nước: a village landing: six stone steps (0.18 m rise, 0.35 m tread) down 1.1 m from the bank to a 1.6 x 1.2 m plank platform on bamboo piles at the water line, a mooring post; origin at the top step on the bank, steps going down toward +z (the water) |

### `drains` — drains.glb.gz, 265.5 kB (37 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `cv_pipe_06` | 1.3×1.4×0.4 | 756 | — | cống tròn D600, mặt bê tông: The mouth of a round concrete culvert, 0.6 m wide inside, in a wall of concrete, 1.3 m of wall; pipe wall chosen as a tenth of the width; TCVN 9116:2012, QCVN 41:2024 |
| `cv_pipe_06_s` | 1.3×1.4×0.4 | 1316 | — | cống tròn D600, mặt đá xây: The mouth of a round concrete culvert, 0.6 m wide inside, in a wall of stones in mortar, 1.3 m of wall; pipe wall chosen as a tenth of the width; TCVN 9116:2012, QCVN 41:2024 |
| `cv_pipe_06_run` | 0.7×0.7×1.2 | 456 | — | lòng cống tròn D600, một đốt: One piece of a round culvert behind its mouth, 0.6 m wide, 1.2 m long from z = -0.3; TCVN 9116:2012, QCVN 41:2024 |
| `cv_pipe_10` | 1.7×1.8×0.4 | 756 | — | cống tròn D1000, mặt bê tông: The mouth of a round concrete culvert, 1 m wide inside, in a wall of concrete, 1.7 m of wall; pipe wall chosen as a tenth of the width; TCVN 9116:2012, QCVN 41:2024 |
| `cv_pipe_10_s` | 1.7×1.8×0.4 | 1492 | — | cống tròn D1000, mặt đá xây: The mouth of a round concrete culvert, 1 m wide inside, in a wall of stones in mortar, 1.7 m of wall; pipe wall chosen as a tenth of the width; TCVN 9116:2012, QCVN 41:2024 |
| `cv_pipe_10_run` | 1.2×1.2×1.2 | 456 | — | lòng cống tròn D1000, một đốt: One piece of a round culvert behind its mouth, 1 m wide, 1.2 m long from z = -0.3; TCVN 9116:2012, QCVN 41:2024 |
| `cv_pipe_15` | 2.2×2.2×0.4 | 756 | — | cống tròn D1500, mặt bê tông: The mouth of a round concrete culvert, 1.5 m wide inside, in a wall of concrete, 2.2 m of wall; pipe wall chosen as a tenth of the width; TCVN 9116:2012, QCVN 41:2024 |
| `cv_pipe_15_s` | 2.2×2.2×0.4 | 1796 | — | cống tròn D1500, mặt đá xây: The mouth of a round concrete culvert, 1.5 m wide inside, in a wall of stones in mortar, 2.2 m of wall; pipe wall chosen as a tenth of the width; TCVN 9116:2012, QCVN 41:2024 |
| `cv_pipe_15_run` | 1.8×1.8×1.2 | 456 | — | lòng cống tròn D1500, một đốt: One piece of a round culvert behind its mouth, 1.5 m wide, 1.2 m long from z = -0.3; TCVN 9116:2012, QCVN 41:2024 |
| `cv_box_16` | 1.9×2.3×0.3 | 224 | — | cống hộp 1.6 x 1.6 m: The mouth of a concrete box culvert 1.6 m square with walls of 160 mm, haunches in its corners; 1.92 m of wall; TCVN 9116:2012, QCVN 41:2024 |
| `cv_box_16_run` | 1.9×1.9×1.2 | 128 | — | lòng cống hộp 1.6 m, một đốt: One piece of the box culvert behind its mouth, 1.6 m square, 1.2 m long from z = -0.3, with its joint; TCVN 9116:2012, QCVN 41:2024 |
| `cv_box_20` | 2.4×2.7×0.3 | 252 | — | cống hộp 2 x 2 m: The mouth of a concrete box culvert 2 m square with walls of 200 mm, haunches in its corners; 2.4 m of wall; TCVN 9116:2012, QCVN 41:2024 |
| `cv_box_20_run` | 2.4×2.4×1.2 | 128 | — | lòng cống hộp 2 m, một đốt: One piece of the box culvert behind its mouth, 2 m square, 1.2 m long from z = -0.3, with its joint; TCVN 9116:2012, QCVN 41:2024 |
| `cv_box_25` | 3.0×3.2×0.3 | 316 | — | cống hộp 2.5 x 2.5 m: The mouth of a concrete box culvert 2.5 m square with walls of 250 mm, haunches in its corners; 3 m of wall; TCVN 9116:2012, QCVN 41:2024 |
| `cv_box_25_run` | 3.0×3.0×1.2 | 128 | — | lòng cống hộp 2.5 m, một đốt: One piece of the box culvert behind its mouth, 2.5 m square, 1.2 m long from z = -0.3, with its joint; TCVN 9116:2012, QCVN 41:2024 |
| `cv_box_30` | 3.6×3.8×0.3 | 360 | — | cống hộp 3 x 3 m: The mouth of a concrete box culvert 3 m square with walls of 300 mm, haunches in its corners; 3.6 m of wall; TCVN 9116:2012, QCVN 41:2024 |
| `cv_box_30_run` | 3.6×3.6×1.2 | 128 | — | lòng cống hộp 3 m, một đốt: One piece of the box culvert behind its mouth, 3 m square, 1.2 m long from z = -0.3, with its joint; TCVN 9116:2012, QCVN 41:2024 |
| `cv_slab_15` | 2.4×2.2×0.4 | 1228 | — | cống bản 1.5 m, vách đá xây: The mouth of a slab culvert 1.5 m wide and 1.5 m high: two walls of stones in mortar, 0.4 m thick, a concrete slab of 200 mm on them; 2.3 m of wall; its sizes are chosen, no source found |
| `cv_slab_15_run` | 2.3×1.9×1.2 | 272 | — | lòng cống bản 1.5 m, một đoạn: 1.2 m of the slab culvert behind its mouth, 1.5 m wide, from z = -0.3: stone sides, slab, floor; sizes chosen, no source found |
| `cv_slab_20` | 2.9×2.2×0.4 | 1244 | — | cống bản 2 m, vách đá xây: The mouth of a slab culvert 2 m wide and 1.5 m high: two walls of stones in mortar, 0.4 m thick, a concrete slab of 240 mm on them; 2.8 m of wall; its sizes are chosen, no source found |
| `cv_slab_20_run` | 2.8×1.9×1.2 | 304 | — | lòng cống bản 2 m, một đoạn: 1.2 m of the slab culvert behind its mouth, 2 m wide, from z = -0.3: stone sides, slab, floor; sizes chosen, no source found |
| `cv_slab_30` | 3.9×2.3×0.4 | 1284 | — | cống bản 3 m, vách đá xây: The mouth of a slab culvert 3 m wide and 1.5 m high: two walls of stones in mortar, 0.4 m thick, a concrete slab of 300 mm on them; 3.8 m of wall; its sizes are chosen, no source found |
| `cv_slab_30_run` | 3.8×2.0×1.2 | 384 | — | lòng cống bản 3 m, một đoạn: 1.2 m of the slab culvert behind its mouth, 3 m wide, from z = -0.3: stone sides, slab, floor; sizes chosen, no source found |
| `cv_slab_40` | 4.9×2.4×0.4 | 1324 | — | cống bản 4 m, vách đá xây: The mouth of a slab culvert 4 m wide and 1.5 m high: two walls of stones in mortar, 0.4 m thick, a concrete slab of 360 mm on them; 4.8 m of wall; its sizes are chosen, no source found |
| `cv_slab_40_run` | 4.8×2.1×1.2 | 464 | — | lòng cống bản 4 m, một đoạn: 1.2 m of the slab culvert behind its mouth, 4 m wide, from z = -0.3: stone sides, slab, floor; sizes chosen, no source found |
| `cv_wall` | 1.0×0.5×0.3 | 32 | — | tường đầu cống bê tông, một mét: 1 m of the head's wall of concrete, 0.5 m high (stretched up to a quarter), 0.3 m thick; TCVN 9116:2012, QCVN 41:2024 |
| `cv_wing1` | 1.0×2.1×0.4 | 228 | — | tường cánh cống bê tông, dài 1 m: A wing of the head, concrete, 1 m along x, 1.5 m high at the head and 0.3 m at its end (stretched to fit), 0.3 m thick, both sides alike; TCVN 9116:2012, QCVN 41:2024, and the wings' slope from Transport and Communications Science Journal 73/2 |
| `cv_wing2` | 2.0×2.1×0.4 | 404 | — | tường cánh cống bê tông, dài 2 m: A wing of the head, concrete, 2 m along x, 1.5 m high at the head and 0.3 m at its end (stretched to fit), 0.3 m thick, both sides alike; TCVN 9116:2012, QCVN 41:2024, and the wings' slope from Transport and Communications Science Journal 73/2 |
| `cv_floor` | 1.0×0.2×1.0 | 44 | — | sân cống bê tông, một mét vuông: 1 m2 of the paved floor before the mouth, concrete, its top at 0.0, z from 0 to 1; laid side by side |
| `cv_wall_s` | 1.0×0.5×0.3 | 228 | — | tường đầu cống đá xây, một mét: 1 m of the head's wall of stones in mortar, 0.5 m high (stretched up to a quarter), 0.3 m thick; TCVN 9116:2012, QCVN 41:2024 |
| `cv_wing1_s` | 1.0×2.1×0.4 | 1364 | — | tường cánh cống đá xây, dài 1 m: A wing of the head, stones in mortar, 1 m along x, 1.5 m high at the head and 0.3 m at its end (stretched to fit), 0.3 m thick, both sides alike; TCVN 9116:2012, QCVN 41:2024, and the wings' slope from Transport and Communications Science Journal 73/2 |
| `cv_wing2_s` | 2.0×2.1×0.4 | 2228 | — | tường cánh cống đá xây, dài 2 m: A wing of the head, stones in mortar, 2 m along x, 1.5 m high at the head and 0.3 m at its end (stretched to fit), 0.3 m thick, both sides alike; TCVN 9116:2012, QCVN 41:2024, and the wings' slope from Transport and Communications Science Journal 73/2 |
| `cv_floor_s` | 1.0×0.2×1.0 | 304 | — | sân cống đá xây, một mét vuông: 1 m2 of the paved floor before the mouth, stones in mortar, its top at 0.0, z from 0 to 1; laid side by side |
| `cv_coping` | 1.0×0.1×0.4 | 32 | — | mũ tường đầu cống, một mét: 1 m of the concrete coping on the head's wall, 0.38 x 0.1 m; TCVN 9116:2012, QCVN 41:2024 |
| `cv_guard` | 1.0×0.5×0.3 | 64 | — | tường hộ lan đầu cống, một mét: 1 m of the low wall over the head on the road's edge, 0.25 m thick, 0.5 m over the shoulder, whitewashed; TCVN 9116:2012, QCVN 41:2024 |
| `cv_guard_end` | 0.4×0.5×0.3 | 128 | — | đầu tường hộ lan cống, sơn đỏ, tiêu phản quang: The end of the low wall, 0.4 m along x, rounded, with its red band and two reflectors toward the traffic (+x); TCVN 9116:2012, QCVN 41:2024 |
| `cv_grate` | 0.5×1.0×0.4 | 96 | — | lưới chắn rác miệng cống, nửa mét: Half a metre of the screen before a mouth in town: flat bars 0.1 m apart on two rails, 1 m high (stretched to fit), leaning back; sizes chosen, no source found |

### `fleet` — fleet.glb.gz, 4433.4 kB (143 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `st_car_mitsu_attrage` | 2.0×1.5×4.3 | 1987 | A | the model car_mitsu_attrage as it is seen from afar |
| `st_car_hyundai_santafe` | 2.3×1.8×4.8 | 1991 | — | the model car_hyundai_santafe as it is seen from afar |
| `st_car_vinfast_vf6` | 2.1×1.6×4.2 | 1988 | A | the model car_vinfast_vf6 as it is seen from afar |
| `st_car_chevy_aveo` | 2.1×1.5×4.3 | 1991 | A | the model car_chevy_aveo as it is seen from afar |
| `st_truck_hyundai_porter` | 1.7×2.6×5.2 | 1991 | — | the model truck_hyundai_porter as it is seen from afar |
| `st_car_toyota_veloz` | 2.0×1.7×4.5 | 1992 | A | the model car_toyota_veloz as it is seen from afar |
| `st_moto_vinfast_klara_s` | 0.7×1.7×1.9 | 2164 | B | the model moto_vinfast_klara_s as it is seen from afar |
| `st_truck_thaco_ollin` | 2.1×3.0×6.9 | 2391 | A | the model truck_thaco_ollin as it is seen from afar |
| `st_car_merc_e_class` | 2.1×1.4×4.9 | 1991 | — | the model car_merc_e_class as it is seen from afar |
| `st_honda_wave_alpha` | 0.7×1.7×1.9 | 2157 | B | the model honda_wave_alpha as it is seen from afar |
| `add_box` | 1.0×1.0×1.0 | 12 | A | put on a far vehicle (street/fleet.js) |
| `st_bus_hyundai_universe` | 2.5×3.5×12.0 | 2891 | — | the model bus_hyundai_universe as it is seen from afar |
| `pk_moto_vinfast_klara_s` | 0.7×1.2×1.9 | 1533 | — | the model moto_vinfast_klara_s as it is seen from afar, on its stand |
| `st_car_omoda_c5` | 2.1×1.6×4.4 | 1992 | A | the model car_omoda_c5 as it is seen from afar |
| `pk_moto_vinfast_feliz_s` | 0.7×1.2×1.9 | 1529 | A | the model moto_vinfast_feliz_s as it is seen from afar, on its stand |
| `pk_yamaha_aerox` | 0.8×1.2×1.9 | 1533 | A | the model yamaha_aerox as it is seen from afar, on its stand |
| `st_car_mazda_3` | 2.0×1.4×4.6 | 1989 | A | the model car_mazda_3 as it is seen from afar |
| `st_car_toyota_camry` | 2.1×1.4×4.9 | 1991 | — | the model car_toyota_camry as it is seen from afar |
| `st_honda_sh` | 0.8×1.6×2.0 | 2165 | A+B | the model honda_sh as it is seen from afar |
| `st_moto_sym_attila` | 0.7×1.6×1.8 | 2166 | A+B | the model moto_sym_attila as it is seen from afar |
| `st_car_mazda_2` | 1.9×1.5×4.3 | 1991 | A | the model car_mazda_2 as it is seen from afar |
| `st_car_honda_city` | 2.0×1.4×4.6 | 1992 | A | the model car_honda_city as it is seen from afar |
| `st_car_kia_carnival` | 2.2×1.8×5.1 | 1991 | A | the model car_kia_carnival as it is seen from afar |
| `st_car_suzuki_swift` | 1.9×1.5×3.8 | 1992 | A | the model car_suzuki_swift as it is seen from afar |
| `st_bike_thong_nhat_new` | 0.6×1.8×1.8 | 2496 | A+B | the model bike_thong_nhat_new as it is seen from afar |
| `pk_honda_winner` | 0.8×1.2×1.9 | 1526 | A | the model honda_winner as it is seen from afar, on its stand |
| `st_car_hyundai_tucson` | 2.3×1.6×4.6 | 1992 | — | the model car_hyundai_tucson as it is seen from afar |
| `st_honda_wave_s` | 0.7×1.7×1.8 | 2164 | A+B | the model honda_wave_s as it is seen from afar |
| `pk_moto_vespa_sprint` | 0.7×1.2×1.9 | 1527 | A | the model moto_vespa_sprint as it is seen from afar, on its stand |
| `st_car_mazda_cx8` | 2.1×1.7×4.9 | 1992 | A | the model car_mazda_cx8 as it is seen from afar |
| `st_car_kia_k3` | 2.0×1.4×4.6 | 1991 | A | the model car_kia_k3 as it is seen from afar |
| `st_car_vinfast_vfe34` | 2.1×1.6×4.3 | 1992 | A | the model car_vinfast_vfe34 as it is seen from afar |
| `st_car_vinfast_vf7` | 2.2×1.6×4.5 | 1990 | A | the model car_vinfast_vf7 as it is seen from afar |
| `st_yamaha_janus` | 0.7×1.7×1.8 | 2164 | A+B | the model yamaha_janus as it is seen from afar |
| `st_honda_vision` | 0.7×1.6×1.9 | 2162 | A+B | the model honda_vision as it is seen from afar |
| `st_car_toyota_prado` | 2.2×1.8×4.8 | 1992 | — | the model car_toyota_prado as it is seen from afar |
| `st_car_vinfast_vf5` | 2.0×1.6×3.9 | 1991 | A | the model car_vinfast_vf5 as it is seen from afar |
| `pk_yamaha_sirius` | 0.7×1.1×1.8 | 1522 | A | the model yamaha_sirius as it is seen from afar, on its stand |
| `st_yamaha_sirius` | 0.7×1.6×1.8 | 2166 | A+B | the model yamaha_sirius as it is seen from afar |
| `st_honda_lead` | 0.7×1.7×1.9 | 2161 | A+B | the model honda_lead as it is seen from afar |
| `st_car_kia_carens` | 2.1×1.7×4.5 | 1991 | A | the model car_kia_carens as it is seen from afar |
| `st_moto_piaggio_liberty` | 0.7×1.7×2.0 | 2161 | A+B | the model moto_piaggio_liberty as it is seen from afar |
| `st_bus_isuzu_samco` | 2.7×3.1×8.6 | 2391 | — | the model bus_isuzu_samco as it is seen from afar |
| `pk_honda_vario` | 0.7×1.2×1.9 | 1531 | — | the model honda_vario as it is seen from afar, on its stand |
| `pk_honda_lead` | 0.7×1.2×1.9 | 1533 | A | the model honda_lead as it is seen from afar, on its stand |
| `st_car_mazda_cx3` | 2.1×1.5×4.2 | 1992 | A | the model car_mazda_cx3 as it is seen from afar |
| `pk_honda_future` | 0.8×1.2×1.9 | 1517 | A | the model honda_future as it is seen from afar, on its stand |
| `st_car_hyundai_creta` | 2.1×1.6×4.3 | 1990 | A | the model car_hyundai_creta as it is seen from afar |
| `st_car_hyundai_stargazer` | 2.1×1.7×4.5 | 1992 | A | the model car_hyundai_stargazer as it is seen from afar |
| `st_bus_thaco_city` | 2.4×3.2×9.5 | 2892 | — | the model bus_thaco_city as it is seen from afar |
| `st_car_hyundai_accent` | 2.0×1.4×4.5 | 1992 | A | the model car_hyundai_accent as it is seen from afar |
| `st_bus_vinfast_eb10` | 2.5×3.2×10.7 | 2892 | — | the model bus_vinfast_eb10 as it is seen from afar |
| `pk_honda_wave_s` | 0.7×1.2×1.8 | 1526 | A | the model honda_wave_s as it is seen from afar, on its stand |
| `add_goods` | 1.1×0.8×0.6 | 528 | — | put on a far vehicle (street/fleet.js) |
| `st_honda_dream_ii` | 0.7×1.6×1.9 | 2160 | A+B | the model honda_dream_ii as it is seen from afar |
| `pk_bike_thong_nhat_new` | 0.6×1.1×1.8 | 1908 | A | the model bike_thong_nhat_new as it is seen from afar, on its stand |
| `pk_yamaha_janus` | 0.7×1.2×1.8 | 1534 | A | the model yamaha_janus as it is seen from afar, on its stand |
| `st_honda_winner` | 0.8×1.6×1.9 | 2165 | A+B | the model honda_winner as it is seen from afar |
| `st_truck_hino_300` | 1.9×2.9×6.1 | 2392 | — | the model truck_hino_300 as it is seen from afar |
| `st_honda_blade` | 0.7×1.7×1.9 | 2163 | A+B | the model honda_blade as it is seen from afar |
| `st_car_ford_transit_ambulance` | 2.1×2.6×6.0 | 2640 | — | the model car_ford_transit_ambulance as it is seen from afar |
| `pk_yamaha_nvx` | 0.7×1.2×1.9 | 1525 | A | the model yamaha_nvx as it is seen from afar, on its stand |
| `pk_yamaha_grande` | 0.7×1.2×1.9 | 1532 | A | the model yamaha_grande as it is seen from afar, on its stand |
| `st_car_ford_territory` | 2.3×1.7×4.6 | 1988 | A | the model car_ford_territory as it is seen from afar |
| `pk_moto_piaggio_liberty` | 0.7×1.2×2.0 | 1527 | A | the model moto_piaggio_liberty as it is seen from afar, on its stand |
| `st_truck_kia_frontier` | 1.7×2.5×5.3 | 2391 | — | the model truck_kia_frontier as it is seen from afar |
| `st_car_hyundai_kona` | 2.1×1.6×4.1 | 1991 | A | the model car_hyundai_kona as it is seen from afar |
| `st_bike_thong_nhat_ld` | 0.6×1.8×1.8 | 2500 | A+B | the model bike_thong_nhat_ld as it is seen from afar |
| `st_car_toyota_wigo` | 2.0×1.5×3.8 | 1992 | A | the model car_toyota_wigo as it is seen from afar |
| `st_truck_isuzu_qkr` | 1.8×2.7×5.9 | 2391 | — | the model truck_isuzu_qkr as it is seen from afar |
| `st_moto_vinfast_evo200` | 0.7×1.6×1.8 | 2165 | A+B | the model moto_vinfast_evo200 as it is seen from afar |
| `st_car_toyota_innova` | 2.2×1.7×4.7 | 1991 | A | the model car_toyota_innova as it is seen from afar |
| `st_truck_hino_fire` | 2.4×3.0×8.3 | 2641 | — | the model truck_hino_fire as it is seen from afar |
| `pk_honda_wave_rs` | 0.7×1.2×1.9 | 1524 | A | the model honda_wave_rs as it is seen from afar, on its stand |
| `pk_honda_blade` | 0.7×1.2×1.9 | 1525 | A | the model honda_blade as it is seen from afar, on its stand |
| `st_car_peugeot_2008` | 2.1×1.5×4.3 | 1991 | A | the model car_peugeot_2008 as it is seen from afar |
| `st_car_honda_crv` | 2.1×1.6×4.7 | 1991 | A | the model car_honda_crv as it is seen from afar |
| `st_car_merc_glc` | 2.2×1.6×4.7 | 1991 | — | the model car_merc_glc as it is seen from afar |
| `st_car_daewoo_matiz` | 1.8×1.5×3.5 | 1991 | A | the model car_daewoo_matiz as it is seen from afar |
| `st_car_toyota_fortuner` | 2.2×1.8×4.7 | 1989 | A | the model car_toyota_fortuner as it is seen from afar |
| `st_car_suzuki_ertiga` | 2.1×1.7×4.4 | 1988 | A | the model car_suzuki_ertiga as it is seen from afar |
| `pk_yamaha_nouvo` | 0.7×1.2×1.9 | 1526 | — | the model yamaha_nouvo as it is seen from afar, on its stand |
| `st_car_mazda_cx5` | 2.2×1.6×4.6 | 1989 | A | the model car_mazda_cx5 as it is seen from afar |
| `pk_yamaha_jupiter` | 0.7×1.2×1.8 | 1525 | — | the model yamaha_jupiter as it is seen from afar, on its stand |
| `pk_honda_sh` | 0.8×1.2×2.0 | 1528 | A | the model honda_sh as it is seen from afar, on its stand |
| `st_car_kia_sonet` | 2.0×1.6×4.1 | 1991 | A | the model car_kia_sonet as it is seen from afar |
| `pk_honda_vision` | 0.7×1.2×1.9 | 1532 | A | the model honda_vision as it is seen from afar, on its stand |
| `st_car_suzuki_super_carry` | 1.7×1.8×3.2 | 1988 | A | the model car_suzuki_super_carry as it is seen from afar |
| `st_truck_hyundai_mighty` | 2.0×3.0×6.6 | 2392 | — | the model truck_hyundai_mighty as it is seen from afar |
| `st_truck_hino_500` | 2.4×3.3×8.3 | 2391 | — | the model truck_hino_500 as it is seen from afar |
| `pk_yamaha_exciter` | 0.7×1.2×2.0 | 1524 | A | the model yamaha_exciter as it is seen from afar, on its stand |
| `st_car_toyota_vios` | 2.0×1.5×4.4 | 1989 | A | the model car_toyota_vios as it is seen from afar |
| `st_car_mitsu_xpander` | 2.1×1.7×4.5 | 1992 | A | the model car_mitsu_xpander as it is seen from afar |
| `pk_bike_trinx` | 0.6×1.1×1.7 | 1905 | — | the model bike_trinx as it is seen from afar, on its stand |
| `st_car_peugeot_3008` | 2.2×1.6×4.5 | 1990 | A | the model car_peugeot_3008 as it is seen from afar |
| `st_car_vinfast_minio_green` | 1.6×1.6×3.1 | 1990 | — | the model car_vinfast_minio_green as it is seen from afar |
| `st_moto_vinfast_feliz_s` | 0.7×1.7×1.9 | 2164 | A+B | the model moto_vinfast_feliz_s as it is seen from afar |
| `st_car_chevy_spark` | 1.8×1.5×3.6 | 1991 | A | the model car_chevy_spark as it is seen from afar |
| `pk_honda_airblade` | 0.7×1.2×1.9 | 1530 | — | the model honda_airblade as it is seen from afar, on its stand |
| `st_car_ford_everest` | 2.3×1.8×4.9 | 1992 | A | the model car_ford_everest as it is seen from afar |
| `st_car_merc_s_class` | 2.2×1.5×5.3 | 2392 | — | the model car_merc_s_class as it is seen from afar |
| `st_yamaha_nvx` | 0.7×1.7×1.9 | 2149 | A+B | the model yamaha_nvx as it is seen from afar |
| `st_car_honda_civic` | 2.0×1.4×4.7 | 1991 | A | the model car_honda_civic as it is seen from afar |
| `st_trike_xichlo` | 0.9×1.7×2.3 | 2944 | A+B | the model trike_xichlo as it is seen from afar |
| `st_car_daewoo_lanos` | 2.0×1.4×4.2 | 1990 | A | the model car_daewoo_lanos as it is seen from afar |
| `st_honda_airblade` | 0.7×1.7×1.9 | 2165 | B | the model honda_airblade as it is seen from afar |
| `st_car_vinfast_vf8` | 2.3×1.6×4.7 | 1990 | A | the model car_vinfast_vf8 as it is seen from afar |
| `st_bike_trinx` | 0.6×1.8×1.7 | 2492 | B | the model bike_trinx as it is seen from afar |
| `pk_honda_wave_alpha` | 0.8×1.2×1.9 | 1519 | — | the model honda_wave_alpha as it is seen from afar, on its stand |
| `st_yamaha_grande` | 0.7×1.6×1.9 | 2164 | A+B | the model yamaha_grande as it is seen from afar |
| `st_car_kia_morning` | 1.9×1.5×3.6 | 1992 | A | the model car_kia_morning as it is seen from afar |
| `st_car_ford_ranger` | 2.1×1.8×5.3 | 2390 | A | the model car_ford_ranger as it is seen from afar |
| `st_car_toyota_hilux` | 2.2×1.8×5.3 | 2392 | A | the model car_toyota_hilux as it is seen from afar |
| `pk_honda_dream_ii` | 0.7×1.2×1.9 | 1518 | A | the model honda_dream_ii as it is seen from afar, on its stand |
| `st_truck_howo_container40` | 2.4×3.8×15.0 | 3675 | A | the model truck_howo_container40 as it is seen from afar |
| `st_yamaha_jupiter` | 0.7×1.6×1.8 | 2164 | B | the model yamaha_jupiter as it is seen from afar |
| `st_car_mg_zs` | 2.1×1.6×4.3 | 1992 | A | the model car_mg_zs as it is seen from afar |
| `st_suzuki_sport` | 0.7×1.7×1.9 | 2166 | A+B | the model suzuki_sport as it is seen from afar |
| `pk_suzuki_sport` | 0.7×1.1×1.9 | 1527 | A | the model suzuki_sport as it is seen from afar, on its stand |
| `st_car_uaz_hunter` | 2.1×1.9×4.1 | 1992 | — | the model car_uaz_hunter as it is seen from afar |
| `st_car_mg_5` | 2.1×1.5×4.7 | 1991 | A | the model car_mg_5 as it is seen from afar |
| `pk_moto_vinfast_evo200` | 0.7×1.2×1.8 | 1533 | A | the model moto_vinfast_evo200 as it is seen from afar, on its stand |
| `st_car_merc_c_class` | 2.1×1.4×4.7 | 1991 | — | the model car_merc_c_class as it is seen from afar |
| `st_honda_vario` | 0.7×1.6×1.9 | 2164 | B | the model honda_vario as it is seen from afar |
| `st_car_kia_seltos` | 2.2×1.6×4.3 | 1991 | A | the model car_kia_seltos as it is seen from afar |
| `st_yamaha_aerox` | 0.7×1.6×1.9 | 2165 | A+B | the model yamaha_aerox as it is seen from afar |
| `pk_moto_sym_attila` | 0.7×1.2×1.8 | 1533 | A | the model moto_sym_attila as it is seen from afar, on its stand |
| `st_car_kia_cerato` | 2.1×1.4×4.6 | 1992 | A | the model car_kia_cerato as it is seen from afar |
| `st_car_vinfast_limo_green` | 2.2×1.7×4.7 | 1991 | — | the model car_vinfast_limo_green as it is seen from afar |
| `st_moto_vespa_sprint` | 0.7×1.7×1.9 | 2163 | A+B | the model moto_vespa_sprint as it is seen from afar |
| `st_car_kia_sorento` | 2.2×1.7×4.8 | 1990 | — | the model car_kia_sorento as it is seen from afar |
| `st_car_bmw_3` | 2.1×1.4×4.7 | 1992 | A | the model car_bmw_3 as it is seen from afar |
| `st_honda_future` | 0.7×1.6×1.9 | 2165 | A+B | the model honda_future as it is seen from afar |
| `st_yamaha_nouvo` | 0.7×1.7×1.9 | 2158 | B | the model yamaha_nouvo as it is seen from afar |
| `pk_bike_thong_nhat_ld` | 0.6×1.1×1.8 | 1919 | A | the model bike_thong_nhat_ld as it is seen from afar, on its stand |
| `st_car_vinfast_vf3` | 1.8×1.6×3.2 | 1992 | A | the model car_vinfast_vf3 as it is seen from afar |
| `st_car_hyundai_i10` | 2.0×1.5×3.8 | 1992 | A | the model car_hyundai_i10 as it is seen from afar |
| `st_car_vinfast_fadil` | 1.9×1.5×3.7 | 1990 | A | the model car_vinfast_fadil as it is seen from afar |
| `st_trike_ba_gac` | 1.2×1.7×3.0 | 2699 | A+B | the model trike_ba_gac as it is seen from afar |
| `st_car_toyota_corolla_cross` | 2.2×1.6×4.4 | 1990 | A | the model car_toyota_corolla_cross as it is seen from afar |
| `st_yamaha_exciter` | 0.7×1.7×2.0 | 2161 | A+B | the model yamaha_exciter as it is seen from afar |
| `st_honda_wave_rs` | 0.7×1.7×1.9 | 2163 | A+B | the model honda_wave_rs as it is seen from afar |
| `st_car_toyota_avanza` | 2.0×1.7×4.4 | 1991 | A | the model car_toyota_avanza as it is seen from afar |

### `lma-dn-caurong` — lma-dn-caurong.glb.gz, 463.4 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_caurong` | 695.9×57.3×61.7 | 33102 | — | Dragon Bridge: golden dragon arches 128+200+128 m over the 37.5 m deck, head to the sea |

### `lma-dn-causonghan` — lma-dn-causonghan.glb.gz, 143.0 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_causonghan` | 482.9×45.3×79.5 | 11990 | — | Hàn River swing bridge: 122.7 m cable-stayed swing span on a turntable pier, 11 concrete spans |

### `lma-hcm-baotang_mythuat` — lma-hcm-baotang_mythuat.glb.gz, 623.3 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_baotang_mythuat` | 100.4×16.4×114.0 | 35080 | — | Fine Arts Museum: yellow colonial mansions with white trim and red tiled roofs, from the OSM parts |

### `lma-hcm-baotang_tp` — lma-hcm-baotang_tp.glb.gz, 373.2 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_baotang_tp` | 77.5×26.2×79.1 | 29514 | — | Gia Long Palace (City Museum): grey-white neoclassical, giant columns, rounded porch, pedimented centre |

### `lma-hcm-benthanh` — lma-hcm-benthanh.glb.gz, 367.8 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_benthanh` | 158.7×31.6×174.3 | 30842 | — | Ben Thanh Market: the south gate's clock tower, four gates, arcaded edge, cross-vaulted hall roofs |

### `lma-hcm-bitexco` — lma-hcm-bitexco.glb.gz, 66.2 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_bitexco` | 77.2×269.0×82.7 | 8788 | — | Bitexco Financial Tower (massing): podium, glass lotus-bud tower with sloping crown and helipad |

### `lma-hcm-buudien` — lma-hcm-buudien.glb.gz, 271.5 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_buudien` | 92.6×18.5×91.5 | 24076 | — | Saigon Central Post Office: yellow front with green shutters, clock arch, centre pavilion, iron-vaulted hall |

### `lma-hcm-conrua` — lma-hcm-conrua.glb.gz, 33.4 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_conrua` | 53.2×21.7×53.2 | 2142 | — | Hồ Con Rùa (Công trường Quốc tế): four tall shafts with an open lotus crown on an island in the round lake |

### `lma-hcm-dinhdoclap` — lma-hcm-dinhdoclap.glb.gz, 101.9 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_dinhdoclap` | 100.6×34.0×101.7 | 10348 | — | Independence Palace: stone bamboo-node screens, slab floors, roof terrace |

### `lma-hcm-ducba` — lma-hcm-ducba.glb.gz, 436.0 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_ducba` | 85.8×60.5×82.6 | 35555 | — | Notre-Dame Saigon: twin brick towers with grey spires and crosses, rose window, gable clock, nave, transept, apse |

### `lma-hcm-nhahat` — lma-hcm-nhahat.glb.gz, 250.8 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_nhahat` | 76.9×24.1×78.9 | 22297 | — | Saigon Opera House: great front arch with lunette and muses, paired columns, red hipped roofs, stage house |

### `lma-hcm-ubnd` — lma-hcm-ubnd.glb.gz, 273.4 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_ubnd` | 149.9×36.0×171.4 | 23887 | — | Saigon City Hall: clock tower with flag, orange-domed pavilions, colonnaded centre, red-roofed end pavilions |

### `lma-hn-bacbophu` — lma-hn-bacbophu.glb.gz, 205.0 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_bacbophu` | 40.3×20.8×53.7 | 16479 | — | Tonkin Palace: long yellow facade on Ngô Quyền, green windows, pediment, mansard, balustraded parapet, glazed marquise |

### `lma-hn-baotangcachmang` — lma-hn-baotangcachmang.glb.gz, 399.4 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_baotangcachmang` | 96.7×21.4×107.1 | 39300 | — | Museum of the Revolution (old customs house): yellow two-storey perimeter block, hip roofs, pedimented entrance |

### `lma-hn-baotanglichsu` — lma-hn-baotanglichsu.glb.gz, 179.8 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_baotanglichsu` | 81.2×29.0×136.3 | 15692 | — | National Museum of History (Louis Finot): octagonal hall with three-layer roof, two-layer gallery roofs on brackets |

### `lma-hn-baotangphunu` — lma-hn-baotangphunu.glb.gz, 48.3 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_baotangphunu` | 52.2×22.0×55.9 | 4344 | — | Vietnamese Women's Museum: five-storey white block with a glazed entrance and fins, lower rear block (massing) |

### `lma-hn-cotco_hn` — lma-hn-cotco_hn.glb.gz, 321.8 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_cotco_hn` | 47.4×41.8×47.4 | 17956 | — | Flag Tower of Hanoi: three stepped bases, octagonal shaft, lantern, flag |

### `lma-hn-dongxuan` — lma-hn-dongxuan.glb.gz, 51.5 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_dongxuan` | 180.0×18.1×137.8 | 4572 | — | Đồng Xuân market: the five-gable front with lattice arches and pier pavilions, tiled roofs, the 1994 halls behind with the roof sign |

### `lma-hn-hoalo` — lma-hn-hoalo.glb.gz, 56.1 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_hoalo` | 61.4×8.7×115.3 | 4430 | — | Hỏa Lò prison relic: ochre street wall with glass shards and wire, the MAISON CENTRALE gatehouse, tiled ranges behind |

### `lma-hn-longbien` — lma-hn-longbien.glb.gz, 97.7 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_longbien` | 660.3×22.7×286.4 | 8794 | — | Long Biên Bridge: humped steel cantilever trusses on stone piers, track in the middle, motorbike lanes outside (the part in the scene) |

### `lma-hn-ngocson` — lma-hn-ngocson.glb.gz, 281.1 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_ngocson` | 44.0×13.8×57.5 | 28560 | — | Ngoc Son Temple: three halls with curved roofs, Đắc Nguyệt gate, on its islet |

### `lma-hn-nhahatlon` — lma-hn-nhahatlon.glb.gz, 352.3 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_nhahatlon` | 94.1×34.4×61.4 | 28853 | — | Hanoi Opera House: domed front pavilions, giant Ionic columns, balustrades, pediment, slate mansards, stage-house gable |

### `lma-hn-nhathocuabac` — lma-hn-nhathocuabac.glb.gz, 320.9 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_nhathocuabac` | 51.0×33.0×45.3 | 32874 | — | Cửa Bắc church: ochre gable fronts with rose windows, fluted square bell tower with a flared cap, octagonal lantern over the crossing |

### `lma-hn-nhathohamlong` — lma-hn-nhathohamlong.glb.gz, 166.9 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_nhathohamlong` | 37.1×19.1×53.3 | 8572 | — | Hàm Long church: pale Gothic front tower with a gable, clock and lancets over the door; nave and wider sanctuary |

### `lma-hn-nhatholon` — lma-hn-nhatholon.glb.gz, 461.7 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_nhatholon` | 70.8×32.9×51.2 | 37840 | — | St Joseph's Cathedral: twin square bell towers with arcaded tops, pointed portals, round window, clock and stone cross |

### `lma-hn-oquanchuong` — lma-hn-oquanchuong.glb.gz, 65.6 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_oquanchuong` | 12.0×11.6×19.6 | 4596 | — | Ô Quan Chưởng city gate: three arches, brick wings with lattice parapets, the watch pavilion over the main arch |

### `lma-hn-quansu` — lma-hn-quansu.glb.gz, 158.4 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_quansu` | 79.3×17.0×74.9 | 13348 | — | Quán Sứ pagoda: tam quan gate with the bell storey's round window, paved yard with bronze urns, square main hall on a stepped platform with a yellow-pillared gallery and two-tier curved roof |

### `lma-hn-thapbut` — lma-hn-thapbut.glb.gz, 57.7 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_thapbut` | 45.1×12.3×25.1 | 4156 | — | Pen Tower: five-tier stone tower with a brush tip on its rock mound |

### `lma-hn-thaprua` — lma-hn-thaprua.glb.gz, 104.6 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_thaprua` | 22.2×9.7×26.4 | 9310 | — | Turtle Tower: four-level tower with pointed arches on its islet |

### `lma-hn-thehuc` — lma-hn-thehuc.glb.gz, 144.0 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_thehuc` | 52.0×7.2×17.4 | 10586 | — | The Huc Bridge: red arched wooden bridge of 15 spans, and the Đài Nghiên gate |

### `lma-vn-bana` — lma-vn-bana.glb.gz, 720.8 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_cauvang` | 97.4×25.1×79.0 | 37616 | — | Golden Bridge, Ba Na: 150 m gold walkway curving along the slope, held by two giant weathered stone hands |

### `lma-vn-cairang` — lma-vn-cairang.glb.gz, 94.5 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_chocairang` | 24.7×6.8×28.2 | 9834 | — | Cái Răng Floating Market: Mekong wooden merchant ghe fleet with bamboo sào bẹo produce poles & floating pier |

### `lma-vn-cantho` — lma-vn-cantho.glb.gz, 40.2 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_caucantho` | 692.6×181.8×571.5 | 2776 | — | Cần Thơ Bridge: 550 m main cable-stayed span, twin 175.3 m inverted-Y pylons, 128 fan stays |

### `lma-vn-dalat` — lma-vn-dalat.glb.gz, 20.5 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_gadalat` | 32.1×16.1×39.9 | 1196 | — | Ga Đà Lạt: 3-peaked Langbiang Art-Deco station hall, giant gable clock, arched stained glass & moss tiles |

### `lma-vn-denhung` — lma-vn-denhung.glb.gz, 21.9 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_denhung` | 18.1×9.8×19.4 | 1208 | — | Đền Hùng (Đền Thượng): Nghĩa Lĩnh stone dragon-stepped shrine, curved two-tier tiled roof, bronze cauldron |

### `lma-vn-dk1` — lma-vn-dk1.glb.gz, 24.5 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_nhagian_dk1` | 17.2×32.2×16.5 | 1528 | — | Nhà giàn DK1: offshore steel truss jacket, multi-deck platform, H-marked helipad, radome & beacon |

### `lma-vn-haidang` — lma-vn-haidang.glb.gz, 15.4 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_haidang` | 15.0×42.6×15.2 | 826 | — | Kê Gà Lighthouse (1899): 35 m octagonal dressed-granite tower, 41 m Fresnel beacon dome & keeper house |

### `lma-vn-haiphong` — lma-vn-haiphong.glb.gz, 25.4 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_nhahathp` | 28.7×21.2×48.7 | 1316 | — | Haiphong Opera House: Beaux-Arts neoclassical portico, 4-column pediment, balcony grilles & mansard roofs |

### `lma-vn-hanoi-lang_hcm` — lma-vn-hanoi-lang_hcm.glb.gz, 19.6 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_lang_hcm` | 58.1×21.6×187.4 | 1904 | — | Ho Chi Minh Mausoleum: grey granite base, square colonnade, stepped roof, stands |

### `lma-vn-hanoi-motcot` — lma-vn-hanoi-motcot.glb.gz, 62.6 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_motcot` | 22.8×10.3×22.8 | 5592 | — | One Pillar Pagoda: square shrine on one stone pillar in the Linh Chiểu pond |

### `lma-vn-hoian` — lma-vn-hoian.glb.gz, 135.1 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_chuacau` | 25.6×8.0×31.7 | 10740 | — | Chua Cau, the Japanese covered bridge: arched wooden bridge, yin-yang tile roof, the temple on its north side |

### `lma-vn-hue-kydai` — lma-vn-hue-kydai.glb.gz, 137.0 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_kydai` | 85.8×55.2×75.0 | 7264 | — | Kỳ Đài, Huế: three stepped brick terraces, watch huts, 37 m flagpole and flag |

### `lma-vn-hue-ngomon` — lma-vn-hue-ngomon.glb.gz, 266.0 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_ngomon` | 77.8×16.9×73.3 | 26792 | — | Ngọ Môn, Huế: U-shaped gate base with five passages, Lầu Ngũ Phụng with nine glazed roofs |

### `lma-vn-hue-thienmu` — lma-vn-hue-thienmu.glb.gz, 371.7 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_thienmu` | 52.5×28.0×73.8 | 35280 | — | Chùa Thiên Mụ, Huế: the 7-tier octagonal Phước Duyên tower, stele and bell pavilions, tam quan gate, forecourt and river steps |

### `lma-vn-kontum-konklor` — lma-vn-kontum-konklor.glb.gz, 26.6 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_konklor` | 23.0×23.2×14.0 | 1984 | — | Nhà rông Kon Klor: towering 22 m Ba Na axe-blade thatch roof on hardwood stilts with woven bamboo walls |

### `lma-vn-kontum-nhathogokontum` — lma-vn-kontum-nhathogokontum.glb.gz, 30.2 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_nhathogokontum` | 34.3×26.0×51.1 | 1524 | — | Kon Tum Wooden Cathedral: ironwood Romanesque-Ba Na church, 24 m bell tower, trình tường walls & galleries |

### `lma-vn-lungcu` — lma-vn-lungcu.glb.gz, 29.5 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_lungcu` | 17.0×35.6×18.0 | 1664 | — | Lũng Cú Flag Tower: 20.25 m octagonal stone tower with 8 bronze drum reliefs + 12.9 m flagstaff & 54 m² flag |

### `lma-vn-myson` — lma-vn-myson.glb.gz, 82.8 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_myson` | 192.4×12.2×131.4 | 7078 | — | My Son groups B, C, D and A: brick tower ruins, C1, the boat-roofed B5, the halls D1/D2, A1's mound |

### `lma-vn-nhatrang` — lma-vn-nhatrang.glb.gz, 131.1 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_ponagar` | 86.5×26.0×51.5 | 13064 | — | Po Nagar towers: 23 m main kalan with four receding tiers, the smaller towers, the pillar hall below |

### `lma-vn-sapa` — lma-vn-sapa.glb.gz, 17.3 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_nhathosapa` | 36.3×22.1×33.7 | 916 | — | Sa Pa Stone Church (1926): dressed ashlar stone Gothic nave, 20 m bell tower, pointed lancets & moss roof |

### `lma-vn-soctrang` — lma-vn-soctrang.glb.gz, 38.5 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_chuakhmer` | 36.1×19.9×35.9 | 2836 | — | Chùa Dơi (Mahatup Pagoda): Khmer Theravada vihara, Naga stairs, triple-tier roof, corner chedi stupas |

### `lma-vn-tayninh` — lma-vn-tayninh.glb.gz, 46.7 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_toathanhtn` | 92.1×36.7×26.1 | 2838 | — | Tòa Thánh Tây Ninh: twin 36 m front bell/drum towers, Nghinh Phong tower, Cửu Trùng Đài nave & Bát Quái dome |

### `lma-vn-trangan` — lma-vn-trangan.glb.gz, 52.5 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_trangan` | 79.5×15.7×80.2 | 2406 | — | Tràng An Boat Wharf Terminal: OSM way/474685617 winged hall, Tam Quan gatehouse, sampan lagoon & karst crags |

### `lma-vn-vanmieu` — lma-vn-vanmieu.glb.gz, 442.7 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_vanmieu` | 180.4×15.5×330.6 | 38792 | — | Temple of Literature: five courtyards, Khuê Văn Các, the well, 82 stelae, halls |

### `midrise` — midrise.glb.gz, 56.2 kB (12 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `mr_shop` | 4.0×4.2×1.3 | 284 | A+B | block ground floor 4 × 4.2 m: glass shop front, roll shutter box, a blank sign panel; paint A = facade, paint B = sign |
| `mr_floor_ac` | 4.0×3.3×0.7 | 348 | A | block floor 4 × 3.3 m: a wide window and an AC unit under it; paint A = facade |
| `mr_floor_balc` | 4.0×3.3×1.3 | 458 | A | block floor 4 × 3.3 m: balcony with a solid parapet, glass door, AC unit and plants; paint A = facade |
| `mr_floor_sign` | 4.0×3.3×1.3 | 304 | A+B | block floor 4 × 3.3 m: a blank sign board on the facade and a vertical blade sign; paint A = facade, paint B = signs |
| `mr_cap` | 4.0×1.0×0.5 | 36 | A | block cornice cap 4 m: a projecting slab and band over the top floor; paint A = facade |
| `tw_lobby` | 4.0×6.0×2.1 | 148 | A | glass tower lobby 4 × 6 m: tall glazing, stone piers and a canopy; paint A = piers and canopy |
| `tw_glass` | 4.0×14.4×0.4 | 192 | A | glass tower: 4 storeys of curtain wall 4 × 14.4 m, spandrel bands and mullions; paint A = spandrels |
| `tw_fins` | 4.0×14.4×0.8 | 204 | A | glass tower: 4 storeys 4 × 14.4 m with vertical sun fins and thin floor lines; paint A = fins |
| `tw_crown` | 4.0×3.0×0.3 | 120 | A | glass tower crown 4 × 3 m: a louvred screen over the roof plant; paint A = frame |
| `co_ground` | 4.0×4.6×0.5 | 492 | A | colonial-era ground floor 4 × 4.6 m: rusticated base, an arched door with a fanlight and keystone; paint A = facade |
| `co_floor` | 4.0×4.2×0.8 | 456 | A | colonial-era upper floor 4 × 4.2 m: a tall French window with green shutters, pediment, pilasters and an iron balconette; paint A = facade |
| `co_cornice` | 4.0×1.3×0.6 | 796 | A | colonial-era cornice 4 × 1.5 m: a moulded cornice and a balustrade; paint A = facade |

### `nature` — nature.glb.gz, 1987.9 kB (55 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `mangrove_clump` | 4.8×4.8×4.6 | 682 | — | đước/mắm clump: glossy dark evergreen crowns on arching stilt prop roots over tidal mud, ~4.5 m |
| `tea_bush_row` | 1.7×1.2×6.6 | 780 | — | hàng chè (Camellia sinensis): a 6.4 m row of tea pruned to a flat plucking table ~0.85 m high and 1 m wide, on a low earth ridge |
| `coffee_shrub` | 2.7×2.6×2.8 | 572 | A | cà phê vối (Coffea canephora): a multi-stem glossy dark-green shrub pruned to ~2.4 m, cherry clusters along the branches; paint A = the cherries (red ripe, white blossom) |
| `rice_paddy_patch_flooded` | 4.4×0.4×4.4 | 324 | — | ruộng lúa, stage flooded: a 4.4 m paddy tile with its dyke and crossed leaf-card hills (flooded) |
| `rice_paddy_patch_young` | 4.4×0.6×4.4 | 280 | — | ruộng lúa, stage young: a 4.4 m paddy tile with its dyke and crossed leaf-card hills (young) |
| `rice_paddy_patch_green` | 4.4×1.1×4.4 | 280 | — | ruộng lúa, stage green: a 4.4 m paddy tile with its dyke and crossed leaf-card hills (green) |
| `rice_paddy_patch_ripe` | 4.4×1.2×4.4 | 280 | — | ruộng lúa, stage ripe: a 4.4 m paddy tile with its dyke and crossed leaf-card hills (ripe) |
| `banyan_landmark` | 12.3×12.4×12.0 | 2360 | — | cây đa: a huge banyan (Ficus benghalensis) with a buttressed trunk, a skirt of aerial roots and a wide dark crown, ~12 m tall, 11 m across |
| `blossom_tree` | 5.3×6.6×5.4 | 1088 | A | hoa: spreading flowering tree (đào, mai, phượng, bằng lăng…) with gnarled branches & dense blossom; ~6 m; paint A = blossom |
| `banana_plant` | 5.7×3.7×5.3 | 478 | — | chuối (Musa): a F_clump of a fruiting pseudostem ~3 m with 7 broad torn leaves to 2.5 m and a hanging bunch, plus a sucker; ~4.5 m |
| `pagoda_gate_hall` | 11.6×7.4×9.7 | 8492 | — | chùa Việt: a hall with red columns and a curved two-tier tiled roof, golden finials, a three-door tam quan gate in front and a small stupa, ~9 m |
| `pagoda_small` | 6.1×5.0×5.0 | 3456 | — | a small village pagoda: one hall, curved tiled roof, red doorposts, ~5 m |
| `khmer_vihara` | 9.4×9.1×7.0 | 6488 | — | chùa Khmer: a hall under three stacked orange-red roofs, golden pointed finials at the ridge ends, a yellow wall, ~11 m |
| `cham_tower` | 6.2×16.0×8.1 | 3436 | — | tháp Chăm: a kalan of three tapering brick storeys with blind niches, a lotus-bud crown and a doorway porch, ~16 m |
| `dinh_hall` | 11.7×6.6×7.7 | 5496 | — | đình làng: a wide low communal house on stilted wood columns, a huge roof with curled ridge ends, ~8 m |
| `temple_hall` | 7.2×7.1×7.8 | 5390 | — | đền / phủ / Văn Miếu hall: red walls, a double tiled roof, stone steps, two gate pillars, ~8 m |
| `shrine_small` | 3.5×3.6×3.4 | 3056 | — | miếu / am: a tiny shrine on a stone plinth with a curved tiled roof and an offering step, ~3 m |
| `family_hall` | 8.4×5.5×5.6 | 3570 | — | nhà thờ họ: a clan ancestral hall, three bays, cream walls and carved doors, tiled roof, ~6 m |
| `assembly_hall` | 8.4×7.4×6.5 | 5806 | — | hội quán (Hoa): red walls under green glazed roofs, golden ridge, curled tips, ~8 m |
| `church_parish` | 4.9×10.7×9.9 | 4148 | — | nhà thờ giáo xứ: a long nave with a front gable, a square bell tower and spire, rose window, cross, ~14 m |
| `church_small` | 3.4×6.6×6.6 | 3558 | — | a small parish chapel: one nave, a bell tower with a short spire, ~8 m |
| `caodai_temple` | 7.4×11.6×4.8 | 3924 | — | Cao Đài temple: a cream hall with two tall towers topped by gold spires, pink bands, and the divine eye on the front, ~15 m |
| `mosque_small` | 6.4×8.2×5.3 | 3154 | — | a small mosque: white block with a green dome and a minaret, ~9 m |
| `hindu_gopuram` | 6.4×7.5×5.5 | 3406 | — | a Hindu gopuram-style temple: a five-tier stepped tower on a platform with a gold finial, ~8 m |
| `lighthouse` | 3.6×18.2×4.0 | 3764 | — | hải đăng: a tapering white tower with two red bands, a gallery and a glazed lantern under a red cap, ~18 m; lights.beam = the lantern |
| `waterfall` | 8.3×5.5×6.8 | 846 | — | thác nước: a stratified mossy rock cliff with cascading water ribs, deep turquoise pool and mist, ~7 m |
| `martyrs_cemetery` | 9.2×4.9×8.2 | 3180 | — | nghĩa trang liệt sĩ: a gate, a tall obelisk and rows of white headstones, ~8 m wide |
| `royal_tomb` | 8.8×4.9×8.6 | 3526 | — | lăng vua: a walled court with a stele pavilion, two mandarin statues and stone horses on a stone terrace, ~6 m |
| `flag_tower` | 5.4×19.8×5.2 | 4164 | — | cột cờ: a three-step base, a tapering octagonal shaft in three stages and the red flag with a yellow star, ~24 m |
| `old_house` | 7.4×5.1×5.4 | 3556 | — | nhà cổ: a raised wooden house with a hipped tiled roof, columns and carved doors, ~6 m (not in the plan, needed by the 2D old_house sprite) |
| `workbench` | 2.0×1.0×1.3 | 676 | — | bàn thợ mộc: laminated hardwood workbench with mortised trestle legs, wood vise, plane, chisel & stacked planks, ~2 m |
| `basket_pile` | 1.9×0.8×1.5 | 882 | — | đống thúng sọt: woven bamboo baskets with rolled rims & stacked bamboo strips, ~1 m |
| `drying_rack` | 2.5×2.1×0.8 | 776 | — | giàn phơi: lashed bamboo A-frame drying rack with hanging rice-paper/noodle sheets, ~2 m |
| `incense_fan` | 3.0×0.1×1.8 | 676 | — | bó hương xòe: fan of drying red and yellow incense sticks on a woven bamboo mat, ~2 m |
| `jar_row` | 3.1×1.0×0.6 | 1364 | — | hàng chum nước mắm: five glazed fermentation jars with terracotta/wooden lids on timber sleepers, ~1 m |
| `kiln` | 2.8×4.0×3.4 | 842 | — | lò gạch / lò gốm: brick-domed village kiln with tall chimney, arched glowing hearth & stacked bricks, ~4 m |
| `loom` | 1.9×1.6×1.8 | 764 | — | khung cửi: hardwood weaving loom with heddles, warp yarns, shuttle & half-woven brocade cloth, ~2 m |
| `salt_heap` | 2.7×1.3×2.2 | 368 | — | đống muối: glistening crystal salt mounds with timber wheelbarrow & bamboo rake, ~1.5 m |
| `still` | 1.8×1.7×1.1 | 440 | — | nồi nấu rượu: brick stove with copper alembic dome, stainless condenser & glazed receiver jar, ~1.6 m |
| `stone_block` | 2.2×0.8×2.3 | 336 | — | đá mỹ nghệ: quarried granite blocks, carved plinth slab, steel chisel & wood mallet, ~1.5 m |
| `anvil` | 2.7×0.9×1.2 | 362 | — | lò rèn / đe: forged steel London-pattern anvil on banded timber stump, glowing brick forge, hammer & tongs, ~1.2 m |
| `fx_smoke_column` | 11.6×32.1×10.4 | 588 | — | a tall grey smoke column of stacked swirling puffs widening and lightening upward, ~30 m |
| `reef_coral_patch` | 2.8×0.9×2.9 | 688 | — | san hô: sandy reef patch with branching staghorn antlers, brain coral domes & plate corals, ~2.5 m |
| `seagrass_tuft` | 0.8×1.0×0.7 | 246 | — | cỏ biển: undulating tuft of swaying ribbon seagrass blades on sand, ~1 m |
| `sign_prohibit` | 0.7×2.6×0.3 | 712 | A | biển cấm: QCVN 41 0.70 m red-ringed white disc on red-white striped post (P-series); paint A = ring |
| `sign_noentry` | 0.7×2.6×0.3 | 628 | — | cấm đi ngược chiều: QCVN 41 P.102 0.70 m solid red disc with white bar on striped post |
| `sign_warn` | 0.7×2.6×0.3 | 496 | — | biển cảnh báo: QCVN 41 W-series 0.70 m equilateral yellow triangle with red rim on striped post |
| `sign_mandatory` | 0.7×2.6×0.3 | 720 | — | biển hiệu lệnh: QCVN 41 R-series 0.70 m blue disc with white arrow on striped post |
| `sign_indicate` | 0.7×2.6×0.3 | 504 | — | biển chỉ dẫn: QCVN 41 I-series 0.70 m blue square with white rim on striped post |
| `sign_street` | 0.9×2.8×0.3 | 196 | — | biển tên đường: QCVN 41 I.4xx 0.90 x 0.30 m blue street-name plate on sleek corner post |
| `sign_ql` | 0.7×2.9×0.3 | 532 | — | biển số hiệu quốc lộ (QL): blue shield with white rim on striped post, ~2.9 m |
| `sign_post_plate` | 1.1×2.7×0.2 | 172 | — | a long urban street-name board 1.0 x 0.34 m on double post, plates.face = text slot |
| `rice_paddy_patch_stubble` | 4.4×0.4×4.4 | 2120 | — | ruộng lúa, stage stubble: a 4.4 m paddy tile with its dyke and crossed leaf-card hills (stubble) |
| `sugarcane_clump` | 2.7×3.9×3.0 | 970 | — | mía (Saccharum): dense clump of jointed green-gold canes with arching leaf blades & silvery plumes, ~3.6 m |
| `rubber_tree_row` | 14.3×15.6×5.3 | 2544 | — | cao su (Hevea brasiliensis): a plantation row of 4 straight pale trees 3 m apart, tapping panels and collecting cups at ~1.3 m, small high crowns of trifoliate leaves; ~16 m |

### `nhaong` — nhaong.glb.gz, 90.6 kB (8 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `no_shop` | 4.0×3.6×2.6 | 540 | A+B | ground floor shop front 4 × 3.6 m: paint A = facade, paint B = awning and sign |
| `no_floor` | 4.0×3.3×0.4 | 716 | A | upper floor 4 × 3.3 m with two shuttered windows; paint A = facade |
| `no_floor_balcony` | 4.0×3.3×1.4 | 928 | A | upper floor with a balcony, railing, plants and laundry; paint A = facade |
| `no_floor_cage` | 4.0×3.3×1.1 | 788 | A | upper floor with an iron window cage (chuồng cọp) and plants; paint A = facade |
| `no_roof_flat` | 4.0×2.5×4.1 | 188 | A | flat roof 4 × 4 m (scale to the footprint): parapet and a stair hut; paint A = walls |
| `no_roof_ton` | 4.4×2.9×4.3 | 372 | A+B | corrugated tôn shed on the roof (4 × 4 m); paint A = posts, paint B = sheets |
| `no_roof_ngoi` | 4.5×1.8×4.7 | 140 | A | clay-tile gable roof, ridge along x (4 × 4 m); paint A = gable walls |
| `no_roof_terrace` | 4.0×2.7×4.0 | 1338 | A | roof terrace 4 × 4 m: parapet, pergola and potted plants; paint A = walls |

### `people` — people.glb.gz, 271.8 kB (8 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `walker_base` | 0.6×1.7×0.9 | 2299 | A | paint A = top, paint B = trousers |
| `walker_nonla` | 0.6×1.7×0.9 | 2298 | A | nón lá; paint A = top, paint B = trousers |
| `walker_aodai` | 0.5×1.6×0.9 | 2298 | A | áo dài with front/back panels; paint A = the dress; white trousers |
| `walker_aobaba` | 0.5×1.6×0.8 | 2297 | A | áo bà ba and a khăn rằn scarf; paint A = top, paint B = trousers |
| `walker_school` | 0.4×1.2×0.6 | 1800 | — | school uniform: white shirt, navy trousers, red scarf, a backpack (paint A) |
| `walker_office` | 0.6×1.7×0.9 | 2299 | A | office: paint A = shirt, paint B = trousers; a tie and a briefcase |
| `walker_hivis` | 0.6×1.6×0.9 | 2300 | A | worker: hi-vis vest, hard hat; paint A = shirt, paint B = trousers |
| `walker_elderly` | 0.5×1.5×0.7 | 1850 | A | elderly, stooped with a cane; paint A = top, paint B = trousers |

### `people2` — people2.glb.gz, 1300.6 kB (38 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `walker_child` | 0.5×1.3×0.5 | 2546 | A | trẻ con: child ≈1.2 m playing with a ball, one arm up; paint A = T-shirt, paint B = shorts |
| `walker_child_girl` | 0.4×1.2×0.6 | 2299 | A | bé gái: girl ≈1.15 m in a flowered bộ đồ bộ; paint A = the set |
| `walker_teen` | 0.5×1.6×0.6 | 1855 | A | thiếu niên: teen in a T-shirt and jeans, backpack, looking at a phone; paint A = T-shirt, paint B = jeans |
| `walker_old_man` | 0.6×1.6×0.7 | 2299 | A | ông cụ: old man, white áo, mũ cối pith helmet, slight stoop; paint A = áo (white usual), paint B = trousers |
| `walker_heavy` | 0.7×1.7×1.1 | 2299 | A | người to béo: stocky man in a polo shirt; paint A = polo, paint B = trousers |
| `walker_mother_baby` | 0.5×1.6×0.5 | 3797 | A | mẹ bế con: woman carrying a baby on her hip; paint A = her top, paint B = trousers |
| `walker_pyjama` | 0.5×1.6×0.8 | 2298 | A | bộ đồ bộ: woman in a matching flowered pyjama-style set, flip-flops; paint A = the set, paint B = the flower print |
| `walker_sunjacket` | 0.6×1.6×0.5 | 2298 | A | áo chống nắng: long hooded sun jacket to the knees, face mask, bucket hat; paint A = jacket, paint B = trousers |
| `walker_shorts` | 0.6×1.7×0.9 | 2298 | A | đàn ông quần đùi: man in a T-shirt, shorts and flip-flops; paint A = T-shirt, paint B = shorts |
| `walker_sporty` | 0.5×1.6×0.7 | 2298 | A | tập thể dục: morning exerciser in a tracksuit, white stripes and sneakers, arms swinging; paint A = jacket, paint B = trousers |
| `walker_student_aodai` | 0.5×1.6×0.9 | 2298 | — | nữ sinh áo dài: schoolgirl in a white áo dài and nón lá holding books (Huế / central); paint A = the books |
| `walker_raincoat` | 0.6×1.6×0.9 | 2300 | A | áo mưa cánh dơi: bright 'bat-wing' plastic rain poncho with hood; paint A = the poncho, paint B = trousers |
| `walker_umbrella` | 1.1×2.2×1.1 | 2515 | A+B | che ô: walker under an umbrella (≈1 m canopy); paint A = umbrella, paint B = clothes |
| `walker_winter` | 0.6×1.7×0.9 | 2299 | A | áo phao mùa đông: northern-winter padded jacket, scarf and beanie; paint A = jacket, paint B = scarf and beanie |
| `walker_coat_wool` | 0.7×1.7×1.1 | 1800 | A | áo dạ: older Hà Nội man in a tailored wool jacket over a shirt and tie, grey hair; paint A = jacket |
| `walker_fisherman` | 0.5×1.7×0.9 | 2298 | A | ngư dân: fisherman, rolled trousers, barefoot, nón lá, cast net over the shoulder; paint A = top, paint B = trousers |
| `walker_farmer_hoe` | 0.6×1.7×1.4 | 2381 | A | nông dân vác cuốc: farmer with a hoe on the shoulder, nón lá, rolled trousers; paint A = top, paint B = trousers |
| `walker_lottery` | 0.6×1.6×0.9 | 2619 | A | bán vé số: lottery-ticket seller holding the ticket board in front, bucket hat; paint A = top, paint B = trousers |
| `walker_xeom_driver` | 0.6×1.6×0.9 | 2299 | A | xe ôm: motorbike-taxi driver standing by, half-shell helmet and jacket; paint A = jacket, paint B = helmet |
| `walker_vendor_basket` | 0.8×1.6×0.8 | 4838 | A | bán rong: woman vendor, nón lá, a flat mẹt basket of fruit on her hip; paint A = top, paint B = trousers |
| `walker_porter` | 0.6×1.6×0.9 | 1799 | A | cửu vạn: market porter with a big sack on the shoulder, cap; paint A = top, paint B = trousers |
| `walker_guard` | 0.6×1.7×0.9 | 2300 | A | bảo vệ: security guard, plain uniform shirt, belt and peaked cap, no insignia; paint A = shirt, paint B = trousers and cap |
| `walker_monk` | 0.7×1.7×0.5 | 1800 | — | nhà sư: Mahāyāna monk (north / central) in a brown robe, shaved head, cloth bag |
| `walker_monk_khmer` | 0.6×1.7×0.4 | 1799 | — | sư Khmer: Theravāda monk (Mekong) in a saffron robe, right shoulder bare, alms bowl |
| `walker_construction` | 0.7×1.7×0.9 | 2557 | A | thợ hồ: construction worker, nón lá over a face scarf, gloves, a mortar bucket; paint A = top, paint B = trousers |
| `walker_tourist` | 0.6×1.7×0.9 | 2611 | A+B | khách du lịch ba lô: backpacker, big trekking pack, sun hat, shorts; paint A = T-shirt, paint B = backpack |
| `walker_school_ao_trang` | 0.6×1.6×0.9 | 2390 | A | nữ sinh áo trắng: high-school girl in a white áo dài and white trousers, school bag on the shoulder; paint A = the bag |
| `walker_school_boy` | 0.5×1.4×0.7 | 2300 | — | học sinh tiểu học: primary schoolboy, white shirt, blue trousers, red scarf, backpack; paint A = backpack |
| `walker_buffalo_herder` | 0.5×1.4×1.4 | 2325 | A | trẻ chăn trâu: boy with a switch and nón lá who walks beside a buffalo; paint A = top, paint B = shorts |
| `walker_hmong_f` | 0.6×1.6×0.6 | 1789 | — | H'Mông Hoa woman (Bắc Hà): indigo jacket, banded pleated skirt to the calf, apron, wide belt, embroidered headcloth, black leg wraps, silver neck ring |
| `walker_hmong_m` | 0.6×1.6×0.9 | 1800 | — | H'Mông Đen man (Sa Pa): near-black indigo hemp jacket with an embroidered collar and silver buttons, loose trousers |
| `walker_dao_f` | 0.6×1.5×0.5 | 1788 | — | Dao Đỏ woman: red headscarf with tassels, long indigo tunic with red collar/placket and pom-poms, belt, trousers embroidered at the shin |
| `walker_dao_m` | 0.6×1.6×0.9 | 1799 | — | Dao Đỏ man: wound black-indigo head cloth, short indigo jacket with a red strip on the left and silver buttons, dark trousers |
| `walker_thai_f` | 0.6×1.6×0.5 | 1794 | — | Thái woman: snug dark blouse with silver buttons at the shoulder, long black tube skirt, indigo khăn piêu with embroidered ends |
| `walker_tay_f` | 0.6×1.6×0.4 | 1799 | — | Tày woman: indigo long dress to mid-calf, wide indigo trousers, pink belt, black headscarf, silver necklace |
| `walker_ede_f` | 0.6×1.6×0.5 | 2294 | — | Ê Đê woman: indigo pullover top with red/white/yellow stripe bands at collar, sleeves and hem; wrapped skirt to the heel |
| `walker_giarai_f` | 0.5×1.7×0.4 | 772 | — | Gia Rai woman: indigo wrapped skirt with a patterned hem border and tasselled waistband, fitted blouse with one embroidered sleeve |
| `walker_cham_f` | 0.6×1.6×0.5 | 1776 | A | Chăm woman: long closed áo dài (paint A) over a dark skirt, headscarf; paint A = the dress |

### `props` — props.glb.gz, 282.7 kB (18 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `moto_park_scooter` | 0.7×1.2×1.9 | 3543 | A | a parked xe tay ga, no rider (the street's rows of parked bikes); paint A = body |
| `moto_park_underbone` | 0.8×1.2×1.9 | 3538 | A | a parked xe số, no rider; paint A = body |
| `street_lamp` | 0.4×7.5×2.4 | 436 | — | street lamp: bolted galvanized fluted column + sweeping arm + finned luminaire housing + diffuser glass (head at z≈1.9, y≈7.3) |
| `stall_cart` | 1.8×2.1×1.2 | 1976 | A | xe bánh mì: a wooden street cart on two bicycle wheels with a glass case of baguettes and fillings, a charcoal grill, a cutting board and a canvas awning on poles; paint A = awning |
| `stool_plastic` | 0.3×0.3×0.3 | 268 | A | ghế nhựa lùn: the low plastic stool of street eateries, 0.27 m high, rounded-square seat with a hand hole on four flared legs and a stacking ring; paint A |
| `table_plastic` | 0.6×0.5×0.6 | 344 | A | bàn nhựa thấp: a low square plastic table, 0.47 m, ribbed top with a rim, four square legs and a low rail; paint A |
| `stools_set` | 1.5×0.8×1.4 | 1846 | A+B | a low plastic table (paint A) with four low stools (paint B), two glasses of trà đá, a chopstick tube and a sauce bottle |
| `pot_plant` | 0.8×1.2×0.9 | 618 | A | a glazed pot (paint A) with potting soil, upright canes and a leafy plant |
| `pot_tall` | 1.3×2.3×1.1 | 696 | A | a tall fluted planter with a clipped ornamental bonsai tree (cây cảnh); paint A = pot |
| `planter_box` | 1.0×0.5×0.4 | 776 | — | a brick planter box with coping rim, soil and flowering shrubs |
| `sign_frame_v` | 0.7×2.6×0.4 | 128 | A | biển dọc: a vertical backlit signboard (paint A) in a dark steel box frame with mounting brackets; no text |
| `sign_frame_h` | 3.6×1.1×0.4 | 308 | A+B | a horizontal shop fascia sign (paint A) in a framed box (paint B) with gooseneck lamps; no text |
| `water_tank_h` | 1.6×1.6×0.9 | 724 | — | bồn inox: a horizontal stainless-steel water tank (modern inox trim) with stiffening ribs, manhole & galvanized cradle |
| `water_tank_v` | 0.9×1.7×1.0 | 602 | — | bồn inox đứng: vertical ribbed stainless-steel water tank (modern inox trim) on a galvanized tripod/quad stand |
| `antenna_tv` | 1.1×3.0×1.4 | 204 | — | a galvanized TV Yagi antenna on a clamped mast |
| `antenna_dish` | 0.8×1.3×0.7 | 232 | — | a small parabolic satellite dish on a galvanized bracket with LNB horn |
| `pole_transformer` | 2.8×10.0×1.1 | 3044 | — | concrete power pole with galvanized crossarms, ceramic insulators, finned twin transformers, HV bushings, a coil of spare cable & meter box |
| `pole_power` | 2.3×10.0×0.6 | 1212 | — | concrete power pole with galvanized crossarms, ceramic insulators & meter box |

### `railway` — railway.glb.gz, 836.2 kB (33 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lx_arm_auto_mid` | 0.7×0.1×0.1 | 24 | — | cần chắn tự động, đoạn giữa: Automatic barrier, 0.6 m of the arm, red and white bands of 0.3 m at 45 degrees; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_arm_auto_tip` | 0.4×0.1×0.1 | 24 | — | cần chắn tự động, đầu mút: Automatic barrier, the arm's tip, one upright red band of 0.3 m; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_arm_hand_mid` | 0.6×0.1×0.1 | 72 | — | cần chắn đẩy tay, đoạn giữa: Hand-moved barrier, 0.6 m of the arm, red and white bands of 0.3 m at 45 degrees; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_arm_hand_tip` | 0.4×0.1×0.1 | 136 | — | cần chắn đẩy tay, đầu mút: Hand-moved barrier, the arm's tip, one upright red band of 0.3 m; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_arm_auto` | 1.4×0.2×0.1 | 588 | — | cần chắn tự động, đoạn gốc: Automatic barrier: the arm's root with its clamp and cast counterweights; it turns about the origin; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_post_auto` | 0.6×1.7×0.6 | 2212 | — | máy chắn tàu tự động: Automatic barrier: the machine on its pipe (motor and gear in a grey steel case, door with two locks, hand crank hole, cable hose), the arm turns in front of it, 1.1 m up; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_arm_hand` | 1.5×0.6×0.3 | 364 | — | cần chắn đẩy tay, đoạn gốc: Hand-moved barrier: the arm's root with the stays' mast, the red box of weights and the rope's eye; it turns about the origin; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_wire` | 1.0×0.0×0.0 | 16 | — | dây văng cần chắn: A stay wire of the hand-moved barrier, 1 m along x; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_drop` | 0.0×0.6×0.1 | 180 | — | thanh treo dưới cần chắn: Hand-moved barrier: one hanging rod of the net with its ring; it always hangs straight down; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_droprail` | 0.6×0.0×0.0 | 56 | — | thanh dưới của lưới chắn: Hand-moved barrier: the hanging net's lower rail, 0.6 m, red and white; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_post_hand` | 0.5×1.5×0.7 | 652 | — | trụ cần chắn đẩy tay: Hand-moved barrier: two uprights with bands of 0.2 m, axle, latch with its chain; the arm turns between them, 1.1 m up; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_rest` | 0.3×1.4×0.3 | 352 | — | cọc đỡ đầu cần chắn: Hand-moved barrier: the forked post its tip lies in, bands of 0.2 m; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_armlamp` | 0.1×0.1×0.1 | 236 | — | đèn trên cần chắn: The lamp on an automatic arm, open to both sides for a lens each: red to the road (+z), white to the rails; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_deck` | 1.0×0.1×3.1 | 436 | — | tấm đan mặt đường ngang, một mét đường ray: 1 m of track (along x) in the roadway: the two rails of a metre gauge, their heads flush with concrete slabs between and beside them, steel-edged, the wheel's groove inside each; y = 0 the rails' heads; form by photographs, the slabs' sizes chosen |
| `lx_isle` | 1.9×0.3×1.3 | 524 | — | đảo bó vỉa cho cột đèn và trụ chắn: A kerbed island 1.9 m along the road (x) and 1.3 m across, 0.15 m high, for a barrier's post and its lamp mast where the pavement is cut back; sizes chosen, no source found |
| `lx_isle_s` | 0.6×0.3×0.6 | 396 | — | đảo bó vỉa nhỏ cho trụ đỡ cần chắn: A small one, 0.6 m, for the post that the arm's tip comes to lie on; size chosen, no source found |
| `lx_lens` | 0.2×0.2×0.0 | 910 | — | mặt kính đèn đường ngang: A lamp's lens, radius 0.1 m, facing +z, its glass pressed in small squares; the crossing's program gives it its colour and lights it |
| `lx_cross` | 0.7×0.5×0.2 | 304 | — | biển chéo đường sắt W.242a: The cross of W.242a with its clamps, 0.59 m over the lamps of a mast (origin: its middle, on the pole's axis); Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_mast2` | 1.1×3.8×0.7 | 3468 | — | cột đèn đường ngang có người gác: The lamp mast of a guarded crossing, two red lamps that flash in turn, the plate, bell box and loudspeaker; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_mast2_tall` | 1.1×6.3×0.7 | 3756 | — | cột đèn đường ngang có người gác, loại cao: The lamp mast of a guarded crossing, two red lamps that flash in turn, the plate, bell box and loudspeaker, its pole goes on up for the arm over the road; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_mast3` | 0.7×3.8×0.7 | 4429 | — | cột đèn đường ngang không có người gác: The lamp mast of a crossing without a guard, two red lamps and a yellow one, the plate, bell box and loudspeaker; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_mast3_tall` | 0.7×6.3×0.7 | 4717 | — | cột đèn đường ngang không có người gác, loại cao: The lamp mast of a crossing without a guard, two red lamps and a yellow one, the plate, bell box and loudspeaker, its pole goes on up for the arm over the road; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_boom` | 4.6×0.6×0.2 | 312 | — | tay vươn cột đèn đường ngang: The arm of a tall lamp mast over a road of four lanes or more, 4.6 m along x, 5.8 m up; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_head2` | 1.1×0.5×0.4 | 1232 | — | cụm hai đèn đỏ đường ngang: Two red lamps 0.6 m apart for the arm over the road; origin between them; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_head3` | 0.7×0.6×0.4 | 1248 | — | cụm hai đèn đỏ, một đèn vàng: Two red lamps and a yellow one for the arm over the road; origin between the red ones; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_gate` | 3.0×1.2×0.9 | 4616 | — | giàn chắn đẩy, một đoạn: Rolled gate: 3 m of it, three-cornered section, tubes with bands of 0.3 m, mesh panels, a lamp on the top bar; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_gate_stop` | 3.0×1.2×0.9 | 4929 | — | giàn chắn đẩy có biển STOP: Rolled gate: 3 m of it with the STOP board on the road's side (+z); Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_gate_end` | 0.3×1.0×0.9 | 372 | — | đầu giàn chắn đẩy: Rolled gate: its end with the drive's box, the pushing handle and the rubber bumper, 0.3 m along x; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_wheel` | 0.2×0.2×0.1 | 432 | — | bánh xe giàn chắn: Rolled gate: a wheel with its rubber tyre, radius 0.11 m; it turns about z; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_house` | 6.4×5.1×5.0 | 18935 | — | nhà gác đường ngang: The guard's house of a level crossing, 5.6 x 3.8 m: 12.6 m2 to work in with desk, phone, control panel and clock, a WC, glazed windows on three sides, light at night; the door is lx_door at (0.2, 0.15, 1.86); Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_door` | 0.9×2.1×0.1 | 556 | — | cửa nhà gác đường ngang: The steel door of the guard's house, 0.88 x 2.12 m, glass in its upper half; its hinges at the origin, the leaf along +x, +z outside; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `lx_hut` | 3.3×3.0×2.8 | 2544 | — | chòi gác đường ngang bằng gỗ: The guard's small wooden hut where there is no room for a house, 1.7 x 1.7 m, green tin roof, stool, desk, lamp; Circular 34/2025/TT-BXD, QCVN 104:2025/BXD and photographs |
| `train_loco` | 3.0×3.9×16.9 | 32586 | — | đầu máy diesel khổ một mét kéo tàu khách: a six-axle diesel locomotive for metre gauge after class D19E (first, angular body): 16.892 m over the couplers, 2.9 m wide, 3.9 m high, wheels of 1 m (Wikipedia); a cab at either end; blue, white and red; the class and number painted on it are made up; the axles' distance and what hangs under the floor read off photographs; origin on the rail's head, front toward +z |

### `railworks` — railworks.glb.gz, 274.9 kB (10 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `rw_bay` | 5.4×7.6×6.2 | 2944 | — | nhịp dàn thép đường sắt, một khoang: One bay (6 m) of a steel truss bridge for the 1000 mm gauge: chords, slanting bars, gussets with their bolts, cross girder, stringers, bracing above and below; free space 4.4 x 4.95 m; QCVN 08:2018/BGTVT and photographs |
| `rw_end` | 5.5×7.6×6.4 | 4060 | — | đầu nhịp dàn thép đường sắt, có cổng vòm: The end bay (6 m) of the steel truss bridge: slanted end posts, the arched plate of the portal, the ladder on a post, the builder's plates, bearings; QCVN 08:2018/BGTVT and photographs |
| `rw_deck` | 2.2×0.3×6.0 | 1696 | — | tà vẹt gỗ trên cầu, sáu mét: 6 m of the open deck of a railway bridge: wooden sleepers on the stringers with their hook bolts, guard rails, the footboards between; the running rails are not in it; QCVN 08:2018/BGTVT and photographs |
| `rw_walk` | 0.8×1.6×6.0 | 4416 | — | đường bộ hành ngoài dàn cầu, sáu mét: 6 m of the footway outside the truss: brackets, chequered plates, a railing of three pipes 1.0 m high; sizes chosen after the photographs |
| `rw_cap` | 6.5×0.9×2.1 | 588 | — | mũ trụ cầu đường sắt: The head of a pier under two truss ends: bearing blocks and a concrete cap, its top 1.3 m under the rails; sizes chosen |
| `rw_pier` | 5.8×1.0×1.5 | 104 | — | thân trụ cầu đường sắt, một mét: 1 m of a pier's shaft, 5.8 x 1.5 m with round ends, stretched down to the ground or the bed; sizes chosen |
| `rw_mouth_s` | 9.3×7.9×1.1 | 9007 | — | cửa hầm đường sắt, đá xây: The mouth of a single-track railway tunnel for the 1000 mm gauge: headwall 9 x 7.3 m of stones in mortar, a ring of cut stones, coping, number plate (made up), gutter; free space by QCVN 08:2018/BGTVT, figure A.4; headwall chosen |
| `rw_mouth` | 9.3×7.9×1.1 | 2167 | — | cửa hầm đường sắt, bê tông: The mouth of a single-track railway tunnel for the 1000 mm gauge: headwall 9 x 7.3 m of concrete, coping, number plate (made up), gutter; free space by QCVN 08:2018/BGTVT, figure A.4; headwall chosen |
| `rw_bore` | 5.1×5.9×3.0 | 656 | — | vỏ hầm đường sắt, ba mét: 3 m of a railway tunnel's lining behind its mouth, from z = 0 back to -3: walls and vault blackened by smoke, gutters, a cable on its hooks; QCVN 08:2018/BGTVT, figure A.4 |
| `rw_niche` | 1.9×2.4×0.1 | 148 | — | hốc tránh tàu trong hầm: A refuge in a tunnel's wall, where who walks in it stands while a train goes by: 1.6 m wide, 2 m high, 0.7 m deep, whitewashed at its edge; sizes chosen |

### `regional` — regional.glb.gz, 1400.2 kB (31 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `house_stilt` | 11.2×7.9×8.3 | 5164 | A | nhà sàn Thái/Tày: stilt house ~10 x 7 m, floor 1.9 m up, woven bamboo walls, front balcony with rail, hip thatch roof, ladder; paint A = roof |
| `house_stilt_long` | 24.9×6.8×8.9 | 9960 | A | nhà dài Ê Đê: long narrow stilt house ~24 x 6 m, floor 1.6 m, woven walls, front veranda + rail, low thatch gable roof with ridge, front stair; paint A = roof |
| `house_rong` | 12.3×19.9×7.2 | 4012 | — | nhà rông Ba Na/Gia Rai: communal house on posts, floor 2.6 m, very tall steep 'axe-blade' thatch roof ~19 m, crossed ridge horns, high ladder, 8 x 5 m base |
| `house_ruong` | 14.3×7.7×11.2 | 4508 | A | nhà rường Huế: timber house 12 x 8 m on a stone plinth, curved-ridge dark tiled roof with tile ribs, columns, porch, screen wall + pots; paint A = roof tile |
| `house_phoco` | 13.2×8.0×10.5 | 6252 | A | Hội An phố cổ: row of three yellow joined shophouses 12.6 x 9 m, 1-2 storey, tiled roofs with tile ribs, shutters, wooden fronts, red lanterns; paint A = wall yellow |
| `house_phoco_hn` | 4.6×10.3×13.3 | 3260 | A | Hà Nội phố cổ nhà ống: narrow 3-storey tube house 4 x 12 m, balconies with rails, shutters, tiled roof with ribs, shop front + blank sign; paint A = wall colour (ochre/pale yellow) |
| `house_cap4` | 9.2×5.1×7.7 | 3436 | A+B | nhà cấp 4: single-storey brick house ~9 x 6 m, low gable roof (tôn/tile) with ridge cap, front porch, door, windows with shutters, small blank sign; paint A = wall, paint B = roof |
| `house_tube_new` | 4.6×14.8×13.0 | 3296 | A+B | nhà ống mới: modern 4-storey tube house 4.5 x 12 m, balconies with rails, door + rolling shutter, windows, blank sign board, flat roof with water tank; paint A = facade, paint B = balcony/trim colour |
| `house_mekong` | 8.3×5.9×9.5 | 4052 | — | nhà sàn Nam Bộ ven kênh: wooden house on stilts over the canal bank, nipa-palm roof with thick eave, veranda rail, small jetty, 7 x 5 m |
| `house_hmong` | 12.6×4.5×8.7 | 3316 | A | nhà trình tường H'Mông (Hà Giang): low rammed-earth house 9 x 6 m, thick walls, small windows, yin-yang tile roof with tile ribs, stone fence; paint A = earth wall |
| `house_stilt_muong` | 9.6×6.6×7.6 | 4144 | A | nhà sàn Mường (Hòa Bình): stilt house ~9 x 6 m, floor 1.8 m, woven walls, balcony rail, steep hipped roof with ribs, front stair; paint A = roof |
| `house_trinh_tuong` | 10.6×5.3×7.8 | 2368 | A | nhà trình tường Hà Nhì (Y Tý, Lào Cai): rammed-earth house 9 x 6 m, thick earth walls with small windows, thick thatched hip roof; paint A = earth wall |
| `house_ba_gian` | 10.2×5.0×11.4 | 3112 | A | nhà ba gian Bắc Bộ: 3-bay brick house 9 x 5.4 m, tile roof with ribs and ridge, red-brick sân gạch yard + low wall; paint A = wall |
| `house_vuon_nambo` | 16.0×5.7×9.3 | 7312 | A | nhà vườn Nam Bộ: wooden house 10 x 7 m with hip tile roof (ribs) and front veranda with columns, among fruit trees; paint A = roof |
| `house_floating` | 11.0×3.9×5.0 | 3712 | A | nhà nổi / nhà bè (Châu Đốc, Mekong): 7 x 5 m floating house on blue drums, tôn roof with ribs, deck + rail, fish cage beside it; paint A = roof |
| `choi_vit` | 3.1×3.4×3.3 | 2156 | — | chòi canh vịt: small thatched hut 2.4 x 2 m on 4 stilts at the field edge, floor 1.2 m, short ladder |
| `rap_cuoi` | 9.0×4.4×13.4 | 5540 | A+B | rạp cưới: framed wedding tent 8 x 12 m on galvanized trusses, coloured fabric roof (paint A) with white valance & column drapes (paint B), banquet tables, chairs and wedding stage |
| `san_phoi_lua` | 8.2×1.9×8.2 | 668 | — | sân phơi lúa: 8 x 8 m concrete yard with brick kerb, golden rice raked in ridges, winnowing baskets & farmer with bamboo rake |
| `crop_cassava` | 4.0×2.2×4.0 | 300 | — | sắn (Manihot esculenta): ~4 x 4 m patch of 9 cassava plants (knobby woody stems, palmate leaf whorls), ~1.8 m |
| `crop_maize` | 4.0×1.0×4.0 | 696 | — | ngô non: ~4 x 4 m patch of 9 young green maize plants with arching leaf blades ~0.9 m |
| `crop_maize_ripe` | 4.0×2.4×4.1 | 930 | — | ngô chín: ~4 x 4 m patch of 9 tall (2.1 m) golden maize plants with husked cobs and tassels |
| `crop_fruit_orchard` | 5.5×3.1×4.6 | 4692 | — | vườn cây ăn trái (orange): 6 branched fruit trees (mango, longan, citrus) with orange fruit, 5 x 4.4 m |
| `crop_fruit_orchard_red` | 5.8×3.2×4.9 | 4692 | — | vườn cây ăn trái (red): 6 branched fruit trees (longan, mango, citrus) with red fruit, 5 x 4.4 m |
| `crop_fruit_orchard_yellow` | 5.7×3.2×4.7 | 4692 | — | vườn cây ăn trái (yellow): 6 branched fruit trees (mango, citrus, longan) with yellow fruit, 5 x 4.4 m |
| `crop_dragonfruit` | 4.0×2.4×4.0 | 1500 | — | thanh long: 4 concrete posts 1.8 m with timber cap frames, ribbed cactus stems & pink fruit |
| `crop_vegetables` | 4.2×0.6×3.8 | 180 | — | rau: three raised soil beds ~4.2 x 1 m with rows of leafy greens (3 shades) |
| `crop_fields_gold` | 6.0×2.8×5.5 | 408 | — | lúa chín: four stepped terraces of ripe golden rice, ~6 x 5 m, with golden grain panicle cards |
| `fx_fire_a` | 1.9×1.3×2.0 | 556 | — | lửa A: burning field, 5 curling flame tongues over glowing embers and a burnt patch, ~1.5 m |
| `fx_fire_b` | 1.7×1.7×1.8 | 516 | — | lửa B: forest fire, one tall column of flame ~2 m with a bent tip and 4 small tongues around, embers and char |
| `fx_fire_c` | 3.2×0.8×1.2 | 572 | — | lửa C: stubble/grass fire, a low line of 7 small flickering flames ~0.9 m over a long burnt strip with embers |
| `crop_pepper` | 4.8×3.9×1.6 | 672 | — | hồ tiêu (Piper nigrum): a row of 4 vines trained up 3.5 m posts, dense columns of glossy heart-shaped leaves, Tây Nguyên / Gia Lai |

### `service` — service.glb.gz, 1024.7 kB (6 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `svc_clinic` | 14.6×9.3×15.2 | 13264 | — | trạm y tế phường: a two-storey health station 12.4 x 8 m, mint-green walls, two hipped wings of red tile either side of a glazed upper gallery, a round pediment with a green cross, a walkable reception with an examination bay, a brick yard, a railing and a gate under a blank name board, a bay for the ambulance; origin at the front door, the street toward +z |
| `svc_police` | 10.7×9.4×11.7 | 11436 | — | trụ sở công an phường: a two-storey cream-ochre ward police post 9 x 6.6 m, green louvred shutters, an iron balcony, a curved pediment with a round red badge, a walkable duty hall behind a wide door, a brick forecourt, gate pillars under a blank red board, a flagpole; origin at the front door, the street toward +z |
| `svc_pho` | 7.3×13.1×10.2 | 14306 | — | quán phở: a 6 x 7 m tube-house phở shop, three storeys, the ground floor open to the street under a white panel fascia and a rolled-up green shutter, a white-tiled counter with stock pots and a glass case at the front, wooden tables and benches, two low tables with plastic stools on the pavement; origin in the middle of the open front, the street toward +z |
| `svc_repair` | 5.9×4.8×8.2 | 11142 | — | tiệm sửa xe: a one-storey motorbike repair shop 5.6 x 5.8 m, stained cream walls with block quoins, a wide open front under a long sign board, pale green room with an oil rack, tool board, compressor with its yellow hose, tyres, a steel work stand, a washing bay with a pump; origin in the middle of the open front, the street toward +z |
| `svc_tailor` | 6.3×5.4×8.0 | 23054 | — | tiệm trang phục: a one-storey tailor's house of Hội An, 5.2 x 5.6 m, ochre walls, a dark timber front open to the street under a tiled roof and a folding awning, patterned floor tiles, jackets and áo dài on turned stands, a rail of garments, shelves of cloth, nón lá on strings, a treadle sewing machine; origin in the middle of the open front, the street toward +z |
| `svc_cyclo` | 5.5×2.7×1.6 | 1492 | — | bến xích lô: a small stand on the pavement, 5.4 x 2 m: a steel shelter of green sheet on two posts with a bench of slats, a pole with the stand's board, a board of fares, a tea jar with glasses on a low table and two stools; the cycles wait in front; origin at its middle, the street toward +z |

### `ships` — ships.glb.gz, 315.6 kB (10 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `ship_container` | 23.9×31.4×150.0 | 2900 | A | tàu container feeder: 150 x 23 m, 7 bays of 40 ft boxes stacked 2-5 high in mixed colours, bridge and funnel aft; paint A = hull |
| `ship_tanker` | 28.0×34.0×165.0 | 1460 | — | tàu chở dầu thành phẩm: 165 x 27 m product tanker, red-brown hull, green deck with the pipe rack, catwalk, manifold and hose crane, bridge aft |
| `ship_bulk` | 31.1×36.0×180.0 | 976 | A | tàu hàng rời: 180 x 30 m bulk carrier, 5 hatch covers, 4 deck cranes between them, bridge aft; paint A = hull |
| `boat_squid` | 4.4×7.0×14.1 | 2520 | A | tàu câu mực: a 14 m central-coast wooden squid boat, a gantry over the deck carrying three rows of big lamps, wheelhouse aft; paint A = hull |
| `boat_fish_central` | 5.3×9.2×17.1 | 2108 | — | tàu cá Quảng Ngãi / Bình Định: a 17 m wooden offshore trawler painted blue with red and white bands, painted eyes at the bow, a wheelhouse aft and trawl gallows |
| `boat_fish_north` | 3.4×5.3×11.1 | 1270 | — | thuyền cá Hải Phòng / Thái Bình: an 11 m brown wooden inshore fishing boat with a low cabin, a short mast and a heap of net |
| `boat_fish_south` | 10.1×8.0×16.1 | 1780 | — | tàu cá Kiên Giang / Cà Mau: a 16 m white wooden trawler with blue bands, a tall two-storey wheelhouse, outrigger booms and lamps |
| `boat_tug` | 9.6×12.8×25.9 | 1156 | A | tàu lai dắt: a 25 m harbour tug, black tyre fenders all round and a thick bow fender, a tall wheelhouse with windows all round, towing bitts aft; paint A = hull |
| `boat_cruise` | 8.3×16.2×40.0 | 2472 | — | tàu ngủ đêm Hạ Long: a 40 m white three-deck cruise boat (no sails), dark wood rails and window frames, a sundeck with loungers and an awning |
| `fish_cages` | 12.2×3.5×12.6 | 1488 | — | lồng bè: a floating fish-farm raft, a 3 x 4 grid of 3 m square net cages framed by plank walkways on blue drums, a small stilt hut; waterline y = 0 |

### `signals` — signals.glb.gz, 8.9 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `traffic_light` | 0.5×3.3×0.6 | 836 | — | đèn tín hiệu giao thông: a three-aspect head (red over yellow over green) on a galvanized post with concrete plinth, target backplate, black housings & curved hooded visors, ~3.3 m; lights = the lens centres the run time lights by phase |

### `street2` — street2.glb.gz, 1559.4 kB (23 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `stall_nuocmia` | 1.9×2.3×1.2 | 942 | A+B | xe nước mía: a sugarcane-juice cart with the cast-iron press and its 0.6 m flywheel, cane stalks leaning on it, peeled canes, glasses of juice, the vendor feeding a cane, ~1.6 m; paint A = cart, B = vendor |
| `o_du_via_he` | 2.4×2.6×2.4 | 334 | A | ô dù vỉa hè: heavy-base sidewalk market/café parasol umbrella with steel mast, ribs & scalloped canopy; paint A = canopy |
| `ban_tho_ong_dia` | 0.6×0.7×0.5 | 532 | — | bàn thờ ông Địa: miniature threshold floor shrine in timber, gilt trim, glazed incense bowl & offering tray |
| `cart_flowers` | 1.4×1.6×1.7 | 1278 | A+B | xe hoa Hà Nội: a bicycle with a rack and side baskets loaded with bunches of flowers, the seller in a nón lá at the handlebar, ~1.8 m; paint A = bicycle frame, B = seller |
| `stand_lottery` | 1.2×1.2×0.8 | 762 | A+B | bán vé số: a lottery seller's board on a folding stand with rows of tickets, the seller on a low stool holding a fan of tickets, ~1.2 m; paint A = stool, B = seller |
| `shoeshine_kit` | 0.8×0.9×0.9 | 532 | A+B | đánh giày: a shoe-shine boy on a low stool with his wooden box (foot rest on top, tins and brushes), a customer's shoe in hand and a pair waiting, ~0.8 m; paint A = stool, B = boy's shirt |
| `speaker_karaoke` | 1.4×1.6×1.3 | 784 | A+B | loa kéo karaoke: a trolley speaker with a lit woofer ring and LED strips, a singer with a microphone, a stool with drinks, ~1.6 m; paint A = stool, B = singer's shirt |
| `xeom_queue` | 2.5×1.6×2.0 | 5655 | B | xe ôm: three motorbike-taxi drivers waiting at a corner, two astride their bikes, one sitting sideways, ~2.4 m; paint B = drivers' shirts (no paint A) |
| `vendor_ganh_fruit` | 0.7×1.6×1.9 | 2799 | B | gánh trái cây: a woman in a nón lá walking with a shoulder pole, round baskets of pomelos, mangoes and rambutans at both ends, ~1.8 m; paint B = her shirt (no paint A) |
| `vendor_ganh_flowers` | 0.9×1.6×2.2 | 2768 | B | gánh hoa: a woman in a nón lá walking with a shoulder pole, two baskets of upright flower bunches (roses, lilies, sunflowers, daisies), ~1.8 m; paint B = her shirt (no paint A) |
| `stall_banhmi` | 1.8×1.9×1.0 | 14000 | — | xe bánh mì: glass-case stainless & wood bread cart with baguettes, fillings, condiment bottles, charcoal brazier & awning, vendor at the push handle, ~1.8 x 2.0 m; paint A = awning, paint B = vendor's shirt |
| `stall_steamer` | 2.1×1.2×1.5 | 4356 | A+B | quán vỉa hè: a big pot on a honeycomb-charcoal stove, a low table with bowls and plastic stools, the vendor in a nón lá on a stool, ~2 m; paint A = table and stools, paint B = vendor |
| `stall_che` | 1.5×1.6×1.9 | 7310 | A+B | xe chè: a cart with three stepped rows of jars of coloured sweet soups (pandan, mung bean, red bean, coconut, taro, grass jelly...), an ice box and cups, the vendor behind, ~1.5 m; paint A = cart, B = vendor |
| `stall_coconut` | 2.3×1.6×1.9 | 6600 | B | xe dừa: a flat wooden hand cart piled with green coconuts and trimmed white ones, a chopping stump, the vendor with a machete raised, ~2 m; paint B = vendor (no paint A) |
| `stall_fruit` | 1.6×1.2×1.7 | 8700 | A+B | sạp trái cây: a round woven tray on a folding stand with mangoes, dragon fruit and bananas, a basket of pomelos, the vendor in a nón lá on a stool, ~1.6 m; paint A = stool, B = vendor |
| `stall_banhxeo` | 1.9×1.2×1.8 | 5232 | A+B | bánh xèo / bánh khọt: a long charcoal stove with four small pans of yellow crêpes, a basin of batter, a basket of greens, the vendor on a stool, a low table and two stools, ~2 m; paint A = table and stools, B = vendor |
| `stall_bun` | 1.7×1.6×1.6 | 6372 | A+B | quán bún riêu / bún: a big broth pot (red-orange with crab foam) on a gas ring, a bench with a tray of noodles, a basket of herbs and bowls, the vendor with a ladle, two stools; paint A = stools, B = vendor |
| `stall_grill` | 1.6×1.1×1.6 | 6466 | A+B | thịt nướng / bánh tráng nướng: a charcoal grill trough with skewers and toasting rice paper over glowing coals, rising smoke, a tray of skewers, the vendor fanning on a stool, ~2 m; paint A = stool, B = vendor |
| `barber_sidewalk` | 2.6×2.4×2.2 | 2406 | A+B | cắt tóc vỉa hè: a mirror and a small shelf on a wooden frame under a parasol, one old chair, a customer under a white cape, the barber cutting with scissors, ~2.4 m; paint A = chair, B = barber |
| `moto_parking_row` | 5.4×2.3×2.6 | 5930 | A+B | bãi giữ xe: a row of six parked motorbikes in mixed paints under a tarp on four poles, the attendant on a stool with a ticket pad, ~5.4 x 2.4 m; paint A = tarp, B = attendant |
| `repair_bike` | 2.6×1.2×1.6 | 1618 | A+B | sửa xe / vá xe: a sidewalk repair spot: a motorbike on its stand, a tyre leaning (the vá xe sign), a foot pump, an open toolbox, a basin of water, the mechanic squatting at the rear wheel, ~2.4 m; paint A = toolbox, B = mechanic |
| `stall_tet_flowers` | 2.6×1.9×1.8 | 9450 | A+B | chợ hoa Tết: a stall of potted yellow chrysanthemums, kumquat trees hung with fruit, a peach-blossom branch in a tall pot, the seller beside them, ~2.4 m; paint A = pots, B = seller |
| `stall_coffee` | 1.4×1.1×1.3 | 5838 | A+B | cà phê vỉa hè: a low table with glasses under dripping phin filters, condensed milk can, red tea jug, sidewalk chalkboard, three stools and a seated customer, ~1.4 m; paint A = table and stools, B = customer's shirt |

### `streetiron` — streetiron.glb.gz, 78.8 kB (8 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `mh_round` | 0.8×0.1×0.8 | 2821 | — | nắp hố ga tròn bằng gang: A round cast-iron manhole cover, 705 mm over its frame, lid 643 mm with studs, vents and lettering, in a mortar bed; TCVN 10333-3 |
| `mh_cover` | 1.0×0.1×1.0 | 3101 | — | nắp hố ga khung vuông nắp tròn: The same lid in a square frame, 860 mm; TCVN 10333-3; the frame's size chosen |
| `mh_inlet` | 1.0×0.1×0.5 | 428 | — | song chắn rác gang ở mép đường: The gully's grating against the kerb, 800 x 300 mm in a frame 900 x 400 mm, two rows of slots 25 mm wide; TCVN 10333-3, table 2; a photograph from Hanoi |
| `mh_mouth` | 1.0×0.2×0.3 | 144 | — | miệng thu nước hàm ếch ở bó vỉa: The gully's mouth in the kerb, a concrete surround 1 m long lying in the sloping face of the kerb (0.14 m up over 0.25 m), with a dark opening of 0.7 x 0.17 m behind three bars; sizes chosen, no source found |
| `mh_slab` | 0.8×0.1×0.8 | 316 | — | tấm đan bê tông khung thép trên hố ga: A concrete slab 0.7 m square in a steel angle frame, with two lifting eyes; the size the game's own, no source found |
| `mh_ditch` | 1.0×0.1×0.8 | 360 | — | rãnh thoát nước có tấm đan, một mét: 1 m of the covered channel along a pavement: two concrete edges, two slabs 0.49 x 0.5 m with finger holes; 0.71 m wide; sizes chosen, no source found |
| `mh_ditch_old` | 1.0×0.2×0.8 | 604 | — | rãnh có tấm đan cũ, sứt góc: The same metre grown old: a slab with a broken corner, one rocking a finger's breadth out of line, grass in the joint; sizes chosen, no source found |
| `mh_ditch_grate` | 1.0×0.1×0.8 | 440 | — | rãnh có tấm song thép, một mét: 1 m of the channel under a steel grating of flat bars, where water runs in; sizes chosen, no source found |

### `trees` — trees.glb.gz, 221.8 kB (5 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `palm_royal` | 7.2×13.5×7.4 | 370 | — | cau vua (Roystonea regia): straight bulged grey trunk, smooth green crownshaft, 13 pinnate fronds, ~12 m |
| `bamboo_clump` | 9.7×10.4×9.4 | 1372 | — | bụi tre (Bambusa blumeana, tre gai): a dense F_clump of 14 culms ~8-12 cm across arching outward, leaf sprays on the upper half; ~11 m (cut back; the species reaches 15-24 m) |
| `tree_bang` | 10.3×11.6×10.8 | 3836 | — | cây bàng (Terminalia catappa), a street's grown tree: storeys of level boughs from ~5.4 m, 1-2 m apart, with layered large leaves; ~11 m (the species reaches 15-25 m) |
| `tree_bang_s3` | 7.0×9.3×7.4 | 1966 | — | cây bàng, third shape: young, three clear storeys; ~8 m |
| `tree_bang_s2` | 13.0×15.1×12.4 | 4154 | — | cây bàng, second shape: old, wide storeys; ~14 m |

### `trees2` — trees2.glb.gz, 487.8 kB (15 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `karst_tower` | 28.3×57.1×31.2 | 856 | — | núi đá vôi (Hạ Long / Tràng An / Hà Giang): a steep fluted grey limestone tower with a dark notch at its foot and scrub on ledges and top, ~55 m tall, ~28 m across |
| `karst_cluster` | 48.6×72.1×49.2 | 1768 | — | cụm núi đá vôi: three limestone towers 70, 48 and 35 m, ~70 m across (Hạ Long bay islets / Tràng An) |
| `terrace_slope` | 42.4×15.8×29.1 | 1792 | A | ruộng bậc thang (Mù Cang Chải / Hoàng Su Phì): a ~30 m hillside of 9 curved contour terraces stepping up to a wooded crest; paint A = the paddies (water May-Jun, green Jul-Aug, gold Sep-Oct) |
| `fish_pond` | 16.4×1.6×12.4 | 376 | — | ao cá: a 16 x 12 m village fish pond with earth banks, a bamboo jetty and one paddle-wheel aerator |
| `shrimp_pond` | 20.8×1.5×20.8 | 556 | — | ao tôm (Cà Mau / Bạc Liêu): a 20 x 20 m shrimp pond with plastic-lined banks and two paddle-wheel aerators churning foam, a feeding tray pole |
| `salt_field` | 18.0×1.2×16.2 | 692 | — | ruộng muối (Sa Huỳnh / Bạc Liêu / Hòn Khói): a ~18 x 16 m grid of shallow evaporation pans on low dykes, mirror brine pans, salt crusts, raked crystal pyramids & wooden salt rake |
| `lotus_pond` | 10.2×1.5×8.2 | 6470 | — | đầm sen: a 10 x 8 m lotus pond, cupped hydrophobic pads on slender stalks, layered pink lotus blossoms with golden seed receptacles & buds (May-Aug) |
| `water_hyacinth` | 3.9×0.7×2.8 | 1092 | — | lục bình (Eichhornia crassipes): floating raft of glossy rosettes with bulbous petioles & lavender flower spikes |
| `lagoon_stakes` | 11.6×5.0×27.7 | 452 | — | đầm phá Tam Giang: rows of bamboo stakes (~2.5 m above water) holding fish-weir nets in a V (nò sáo), with a small stilt watch hut; origin at the water surface |
| `tree_gao` | 13.6×19.8×13.1 | 4096 | A | gạo (Bombax ceiba, hoa gạo): tall grey trunk swelling into its roots, whorls of ascending boughs forking to the crown's edge, open clusters along the twigs, ~20 m; paint A = clusters (red Feb-Apr on bare boughs, green rest of year) |
| `tree_su` | 5.1×4.9×4.9 | 6612 | A | sứ / đại (Plumeria rubra): short round grey trunk, thick blunt boughs forking in threes, a rosette of long leaves at every tip and open five-petalled flowers over it, ~5 m; paint A = flowers (white default; pink, red) |
| `tree_keo` | 5.1×16.2×5.8 | 1108 | — | keo lá tràm (Acacia mangium): slim straight grey trunk, compact oval crown of sickle-shaped phyllodes; ~16 m (15-20 m at a 5-8 year plantation harvest) |
| `tree_bach_dan` | 12.8×21.8×12.5 | 1044 | — | bạch đàn (Eucalyptus camaldulensis): tall pale peeling trunk, multi-order limbs, sparse open grey-green drooping crown, ~22 m |
| `tree_ban` | 7.4×7.6×7.8 | 2848 | A | hoa ban (Bauhinia variegata, Tây Bắc): low spreading tree, sparse leaves, crown covered in blossom, ~8 m; paint A = blossom (white default Feb-Mar, pink-purple variety) |
| `tree_evergreen_tall` | 19.6×37.1×19.8 | 1940 | — | rainforest emergent (dầu rái/ sao, Cát Tiên): buttress roots, clean pale bole, broad cauliflower crown ~16 m wide above the canopy, ~38 m |

### `trees3` — trees3.glb.gz, 390.4 kB (6 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `forest_pine` | 14.0×22.2×11.4 | 2922 | — | đồi thông Đà Lạt: a ~15 m stand of 6 Pinus kesiya 14-22 m (the knoll is the terrain's) |
| `forest_tram` | 13.4×14.8×13.7 | 2684 | — | rừng tràm U Minh: ~13 m patch of 11 slender pale melaleuca trees |
| `forest_dipterocarp` | 18.7×15.8×19.1 | 1578 | A | rừng khộp (Đắk Lắk dry dipterocarp forest): ~14 m patch, 5 sparse crooked trees on dry grass; paint A = leaves (green May-Nov, rust-brown Dec-Apr) |
| `plantation_acacia` | 13.5×14.8×13.9 | 5856 | — | rừng keo trồng: a 12 x 12 m block, 3 rows of 4 straight Acacia mangium 12.5-15 m (the ground shader paints the soil; only a dark patch at each foot) |
| `forest_evergreen` | 19.5×30.5×19.0 | 5980 | — | rừng kín thường xanh: a ~14 m patch of tropical evergreen forest: one buttressed emergent, a closed canopy of 6 trees 16-22 m, sub-canopy & understorey shrubs |
| `bamboo_grove` | 19.1×9.6×10.8 | 2590 | — | lũy tre làng: a 14 m village bamboo hedge (tre gai), 5 clumps of arching culms ~8-10 m with leaf sprays |

### `trees4` — trees4.glb.gz, 369.7 kB (6 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `tree_sao` | 11.2×20.1×9.6 | 3144 | — | cây sao đen (Hopea odorata), a street's grown tree: tall straight dark furrowed stem, a long crown of medium glossy leaves; ~20 m (the species reaches 45 m) |
| `tree_dau` | 11.4×23.8×12.0 | 2748 | — | cây dầu rái (Dipterocarpus alatus), a street's grown tree: straight pale bole ~0.8 m through, a small swelling at the foot, high crown of large leaves; ~24 m (emergents reach 30-50 m) |
| `tree_sao_s3` | 8.6×16.3×8.8 | 2608 | — | cây sao đen, third shape: young, a narrow crown; ~16 m |
| `tree_sao_s2` | 11.9×24.0×12.4 | 3568 | — | cây sao đen, second shape: old, a wide crown; ~24 m |
| `tree_dau_s3` | 9.4×19.0×9.7 | 2520 | — | cây dầu rái, third shape: young, a slim bole and a narrow pointed crown; ~20 m |
| `tree_dau_s2` | 14.9×24.3×13.3 | 3156 | — | cây dầu rái, second shape: older, a wider crown on heavy boughs from ~12 m; ~25 m |

### `trees5` — trees5.glb.gz, 355.0 kB (6 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `tree_phuong` | 12.6×10.4×13.2 | 2930 | A | phượng vĩ (Delonix regia), a street's grown tree: a stem that parts at ~5 m into long level boughs, a flat umbrella crown of fine bipinnate leaves ~12 m across; ~10 m; paint A = crown (green most of the year, flame red May-Jul) |
| `tree_bang_lang` | 9.6×12.1×9.7 | 2800 | A | bằng lăng (Lagerstroemia speciosa), a street's grown tree: slim pale flaking stem, rounded crown with upright flower panicles; ~11 m; paint A = panicles (purple May-Jul, green otherwise) |
| `tree_bang_lang_s3` | 6.7×9.6×6.9 | 2012 | A | bằng lăng, third shape: young, a narrow crown; ~8 m; paint A = panicles |
| `tree_bang_lang_s2` | 11.1×13.4×11.1 | 3608 | A | bằng lăng, second shape: old, a wide crown; ~13 m; paint A = panicles |
| `tree_phuong_s3` | 9.3×9.0×10.7 | 2004 | A | phượng vĩ, third shape: young; ~8 m; paint A = crown |
| `tree_phuong_s2` | 17.1×12.6×16.5 | 3604 | A | phượng vĩ, second shape: old, an umbrella ~15 m across; ~12 m; paint A = crown |

### `trees6` — trees6.glb.gz, 403.3 kB (6 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `tree_sau` | 12.9×16.7×13.2 | 3544 | — | sấu (Dracontomelon duperreanum, Hà Nội's street tree), grown: straight pale stem, its foot swelling a little, a dense dark-green rounded crown of pinnate leaves; ~16 m (to 25 m) |
| `tree_me` | 10.2×11.7×10.1 | 2824 | — | me (Tamarindus indica), a street's grown tree: a stem that parts at ~5 m, a rounded crown of fine feathery light-green leaves ~7 m across; ~11 m, the middle one of 33 measured in Tôn Thất Thiệp (the species reaches 30 m) |
| `tree_me_s3` | 8.5×9.4×6.7 | 1924 | — | me, third shape: young; ~8.5 m |
| `tree_me_s2` | 13.2×13.7×13.4 | 4160 | — | me, second shape: old, a broad dome ~10 m across; ~13.5 m |
| `tree_sau_s3` | 9.5×12.8×8.9 | 2580 | — | sấu, third shape: young; ~12 m |
| `tree_sau_s2` | 14.5×19.2×14.6 | 4212 | — | sấu, second shape: old, a wide crown; ~19 m |

### `trees7` — trees7.glb.gz, 101.5 kB (6 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `palm_areca` | 3.7×13.6×4.1 | 1246 | — | cau (Areca catechu): very slender straight ringed grey trunk (~0.14 m across), smooth green crownshaft ~1 m, 9 arching fronds 1.6-2 m, an orange nut bunch below the shaft; ~12 m |
| `palm_areca_s3` | 3.9×9.9×4.1 | 978 | — | cau, third shape: young, a full crown; ~8 m |
| `palm_areca_s2` | 3.4×15.7×3.6 | 1370 | — | cau, second shape: old, tall; ~14 m |
| `palm_coconut` | 9.6×11.6×9.6 | 2192 | — | dừa (Cocos nucifera): curved ringed trunk ~0.35 m across, 24 pinnate fronds 4-5 m long from upright to hanging, two dead brown ones, nut bunches under the crown; ~10 m (a village palm; tall types reach 20-30 m) |
| `palm_coconut_s3` | 8.7×7.8×8.8 | 1672 | — | dừa, third shape: young, a straight thick stem; ~7 m |
| `palm_coconut_s2` | 9.8×15.1×8.6 | 2624 | — | dừa, second shape: old, tall and leaning; ~14 m |

### `trees8` — trees8.glb.gz, 234.7 kB (9 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `tree_thong` | 8.2×25.2×8.8 | 1084 | — | thông ba lá (Pinus kesiya, Đà Lạt): tall reddish fissured bole ~0.5 m through, whorls of upturned branches with tufts of needles in threes; ~25 m (the species reaches 30-45 m) |
| `tree_thong_s3` | 6.6×16.3×6.3 | 724 | — | thông ba lá, third shape: young, branches from lower down; ~16 m |
| `tree_thong_s2` | 10.2×27.1×10.9 | 1174 | — | thông ba lá, second shape: old, a bare bole and a wide flat head; ~27 m |
| `tree_tram` | 4.9×13.6×5.0 | 1144 | — | tràm (Melaleuca cajuputi, U Minh): slender pale papery trunk, narrow columnar grey-green crown, ~13 m |
| `tree_dipterocarp` | 14.2×14.2×12.2 | 1470 | A | cây dầu/ cẩm liên rừng khộp (Đắk Lắk dry dipterocarp): crooked dark trunk, sparse clusters of big leaves, ~14 m; paint A = leaves (green May-Nov, rust-brown in the dry season) |
| `tree_dipterocarp_s3` | 7.3×10.3×9.2 | 1466 | A | cẩm liên, third shape: young, slim; ~10 m; paint A = leaves |
| `tree_dipterocarp_s2` | 16.5×16.4×16.3 | 1470 | A | cẩm liên, second shape: old, a wide head on a bent bole; ~16 m; paint A = leaves |
| `tree_tram_s3` | 4.7×10.7×4.5 | 1148 | — | tràm, third shape: young, slim; ~10 m |
| `tree_tram_s2` | 5.7×16.8×5.9 | 1180 | — | tràm, second shape: old, a fuller crown; ~16 m |

### `vehicles` — vehicles.glb.gz, 967.6 kB (18 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `veh_scooter` | 0.7×1.6×1.9 | 4950 | A+B | xe tay ga (Vision-class scooter, generic, no logo): flat floor, apron with indicators, headlamp in the bar cover, 14 in cast wheels, wheelbase 1.28 m, seat 0.785 m; paint A = body, paint B = rider |
| `veh_underbone` | 0.7×1.6×1.8 | 5038 | A+B | xe số (Cub / Wave-style underbone, generic, no logo): step-through frame, curved leg shield, 17 in spoked wheels, chrome muffler and rear rack, wheelbase 1.225 m; paint A = body, paint B = rider |
| `veh_sport` | 0.7×1.6×2.0 | 5028 | A+B | xe côn tay (manual motorbike); paint A = tank and fairings, paint B = rider |
| `veh_escooter` | 0.7×1.6×1.9 | 5062 | A+B | xe máy điện: smooth body, LED band; paint A = body, paint B = rider |
| `veh_delivery` | 0.7×1.6×1.8 | 5031 | A+B | delivery motorbike: box and jacket share paint B (no logos) |
| `veh_cargo` | 1.1×1.6×1.9 | 5423 | A+B | motorbike carrying goods (sacks, crates); paint A = body, paint B = rider |
| `veh_bicycle` | 0.6×1.7×1.8 | 5018 | A+B | xe đạp; paint A = frame, paint B = rider (nón lá) |
| `veh_xichlo` | 0.9×1.6×2.3 | 6895 | A+B | xích lô: passenger tub between two front wheels (paint A), folding canvas hood, the driver pedalling behind (paint B) on a bicycle rear end |
| `veh_sedan` | 2.0×1.4×4.6 | 2388 | A | paint A = body |
| `veh_hatch` | 2.0×1.5×3.8 | 2391 | A | hatchback; paint A = body |
| `veh_suv` | 2.2×1.6×4.6 | 2390 | A | SUV with roof rails; paint A = body |
| `veh_mpv` | 2.1×1.7×4.5 | 2392 | A | MPV / minivan; paint A = body |
| `veh_pickup` | 2.1×1.8×5.3 | 2390 | A | pickup with an open bed; paint A = body |
| `veh_taxi` | 2.0×1.6×4.4 | 2417 | A | taxi: a generic 4.4 m B-segment sedan (no brand, no text) with a blank roof light; paint A = body |
| `veh_bus` | 2.4×3.2×9.5 | 2392 | A | city bus: a generic 10.5 m low-entry bus (no brand, blank destination panel), front and middle doors on the right (-x), roof air-conditioning; paint A = body |
| `veh_coach` | 2.7×3.7×12.1 | 2639 | A | sleeper coach (xe giường nằm): two window rows; paint A = body |
| `veh_boxtruck` | 2.1×3.0×6.9 | 2391 | A | box truck; paint A = cab |
| `veh_container` | 2.4×3.8×15.0 | 3175 | A+B | container truck; paint A = cab, paint B = the container |

### `vehicles2` — vehicles2.glb.gz, 1463.1 kB (19 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `veh_congnong` | 1.6×1.9×3.8 | 4052 | A+B | xe công nông: a single-cylinder diesel with radiator, open flywheel and belt on a two-wheeled front unit steered by long tiller handles, pulling a wooden-sided bed of sacks on two big wheels; paint A = engine, paint B = driver's shirt |
| `veh_bagac` | 1.2×1.6×3.0 | 7920 | A+B | xe ba gác máy: an underbone front end pulling a flat steel-framed bed of 20 L water jugs on two wheels; paint A = front body, paint B = rider |
| `veh_xebo` | 1.6×2.0×4.2 | 3302 | B | xe bò: a yellow ox under a wooden yoke pulling a two-wheeled cart (1.3 m spoked wooden wheels) with a woven bamboo arched roof, the driver sitting on the front; paint B = driver's shirt |
| `veh_moto_chicken` | 1.5×1.6×1.9 | 7180 | A+B | motorbike carrying domed bamboo chicken cages; paint A = body, paint B = rider |
| `veh_moto_foam` | 1.2×1.9×1.9 | 5555 | A+B | motorbike with a tall stack of white styrofoam boxes; paint A = body, paint B = rider |
| `veh_moto_kumquat` | 0.9×2.3×2.1 | 7719 | B | Tết: a potted kumquat tree strapped behind the rider; paint A = body, paint B = rider |
| `veh_moto_peach` | 1.0×2.1×2.2 | 7629 | A+B | Tết: a peach-blossom branch strapped behind the rider; paint A = body, paint B = rider |
| `veh_xeom` | 0.7×1.6×1.9 | 6690 | A+B | xe ôm: an underbone (xe số) with its rider (faded jacket = paint B) and a passenger; paint A = body |
| `veh_ridehail` | 0.7×1.7×1.9 | 6728 | A+B | ride-hail scooter: rider in a plain jacket (paint B, never a brand colour, no logo) and a passenger; paint A = body |
| `veh_courier` | 0.7×1.6×1.9 | 5054 | A+B | delivery scooter with a big insulated cube bag (paint B, plain, no logo) and a matching plain jacket; paint A = body |
| `veh_rain_scooter` | 0.9×1.8×1.9 | 5651 | A+B | scooter rider in an áo mưa poncho (paint B) draped over the handlebar; paint A = body |
| `veh_brt` | 3.0×3.5×12.3 | 1180 | A | BRT bus, 12 m: raised floor, doors on the left for island platforms (+x); paint A = body |
| `veh_schoolbus` | 2.7×3.2×8.6 | 2453 | A | school minibus, 7.5 m, yellow with a dark band and a plain roof sign; paint A = body |
| `boat_ghebau` | 4.5×11.9×15.9 | 888 | A | ghe bầu: a broad Central-coast wooden sailing boat, ~15 m, three masts with battened lug sails; paint A = hull |
| `boat_fastferry` | 10.2×9.3×40.4 | 640 | A | tàu cao tốc: a 40 m high-speed passenger catamaran to the islands; paint A = hulls and band |
| `cable_gondola` | 1.8×3.7×2.0 | 620 | A | cable-car gondola: an 8-seat cabin with a wraparound glass band under a curved hanger and a detachable grip (origin = the cable); paint A = cabin |
| `cable_tram` | 4.0×5.7×6.5 | 388 | A | aerial tramway car (large cabin under a wheeled carriage; origin = the cable); paint A = cabin |
| `boat_pha` | 8.0×10.9×30.0 | 16000 | — | phà: a 30 m steel river car ferry, ramps hinged at both ends, side railings, a raised wheelhouse and passenger shelter on one side, cars, a minibus and motorbikes on deck; paint A = hull |
| `horse_pack` | 1.1×1.5×2.0 | 8000 | — | ngựa thồ: a small bay mountain horse with a basket of maize each side of a wooden pack saddle, 2 m |

### `vehicles3` — vehicles3.glb.gz, 759.4 kB (10 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `veh_scooter_big` | 0.7×1.6×1.9 | 5079 | B | xe tay ga thể thao (Air Blade class, generic): sharp angular fairings, twin V headlamps in the apron, kicked-up tail, 14 in wheels, wheelbase 1.29 m; paint A = body, paint B = rider's shirt |
| `veh_scooter_lead` | 0.7×1.6×1.9 | 5037 | A+B | xe tay ga cốp rộng (Lead class, generic): upright boxy apron with one big lamp, wide floor, deep rounded rear, 12/10 in wheels; a woman rider in an áo chống nắng (long sleeves, hood over the helmet, face mask, wrap skirt over the knees); paint A = body, paint B = sun jacket |
| `veh_underbone_old` | 0.7×1.6×1.8 | 5044 | B | old Cub / Dream-class underbone (generic): chrome fender and hubs, a wire basket on the front, an older man in a half-shell bucket helmet with a brim; paint A = body, paint B = shirt |
| `veh_moto_family` | 0.7×1.6×1.9 | 8412 | B | gia đình trên xe số: dad riding (paint B shirt), a small child on the seat in front of him, mum behind with long hair; paint A = body |
| `veh_moto_boxes` | 0.7×2.2×1.9 | 5409 | A+B | xe số chở thùng các-tông: a tall stack of cardboard boxes strapped on a board behind the rider; paint A = body, paint B = rider |
| `veh_moto_water` | 1.0×1.6×1.9 | 6020 | A+B | xe số giao nước: two 20 L water jugs standing in steel side frames by the rear wheel; paint A = body, paint B = rider |
| `veh_moto_flowers` | 0.9×1.8×1.9 | 7461 | A+B | xe đạp bán hoa (Hà Nội): a bicycle laden with a wide flat basket of flowers behind and a front basket, walked by a woman in a nón lá; paint A = frame, paint B = her top |
| `veh_bicycle_vendor` | 1.1×1.8×1.8 | 7934 | A+B | xe đạp bán hàng rong: a bicycle with two fruit baskets hung either side of the rack, bread loaves in a crate on top and the front basket; rider in a nón lá; paint A = frame, paint B = rider's top |
| `veh_moto_highland` | 1.1×1.6×2.0 | 6151 | B | xe máy vùng cao: an old underbone with a widened wooden rack loaded high with sacks of maize cobs and a bundle of firewood, chains round the rear tyre, rider in a jacket; paint A = body, paint B = jacket |
| `veh_xeloi` | 1.4×1.9×4.0 | 2174 | A+B | xe lôi (Mekong): an underbone towing a two-wheeled passenger cart with side benches and a tarp roof on posts, a passenger aboard; paint A = motorbike body and cart sides, paint B = driver |

### `vehicles4` — vehicles4.glb.gz, 705.4 kB (16 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `veh_bagac_sand` | 1.2×1.6×3.0 | 5240 | A+B | ba gác chở xi măng / cát: two layers of cement and sand sacks on the bed; paint A = front body, paint B = rider |
| `veh_bagac_scrap` | 1.2×1.7×3.0 | 5597 | A+B | ba gác ve chai: a tall tied heap of flattened cartons, sacks of cans and bottles, scrap metal and a fan; paint A = front body, paint B = rider |
| `veh_bagac_furniture` | 1.2×2.2×3.0 | 5368 | A+B | ba gác chở đồ (moving house): an upright wooden wardrobe, two chairs and a rolled mattress; paint A = front body, paint B = rider |
| `veh_cargo_trike` | 1.2×1.7×3.0 | 7078 | A+B | xe ba bánh chở hàng: a motor tricycle with an open seat, a windscreen and a steel tray with drop sides (crates and a sack); paint A = front body and tray, paint B = driver |
| `veh_truck_small` | 1.7×2.5×5.3 | 2391 | A | xe tải nhẹ 1-1.5 t (cabover, generic): narrow cab, a steel bed under a canvas cover on bows; paint A = cab, paint B = the canvas |
| `veh_truck_dump` | 2.5×3.4×8.9 | 3784 | A+B | xe ben 6x4: cabover with a tipper body heaped with sand, a cab-protector lip and the lifting ram; paint A = cab, paint B = tipper |
| `veh_truck_flatbed` | 2.9×2.8×8.5 | 1148 | A+B | xe tải sàn: cabover with a flat deck and low drop sides carrying bundles of rebar and two pallets of bricks; paint A = cab, paint B = drop sides |
| `veh_truck_tanker` | 2.9×3.0×8.1 | 1104 | A+B | xe bồn chở xăng dầu: cabover with an elliptical fuel tank, top hatches, a walkway rail, rear ladder and hose box; paint A = cab, paint B = tank |
| `veh_garbage` | 2.4×2.9×6.8 | 2387 | A+B | xe ép rác: a small rear-loader compactor on a cabover chassis, sloped hopper at the back with lifting arms; paint A = cab, paint B = body |
| `veh_minibus` | 2.0×2.5×6.0 | 2392 | A | xe 16 chỗ (Transit class, generic): semi-bonnet van, high roof, a side window band, sliding door on the right; paint A = body |
| `veh_coach_seats` | 2.5×3.5×12.0 | 2389 | A | xe khách 45 chỗ ngồi (12 m tourist coach, generic): high floor, one tall window band (unlike the sleeper's two), luggage bays, a big windscreen, rabbit-ear mirrors, roof AC; paint A = body, paint B = side band |
| `veh_container_20` | 2.9×3.9×10.6 | 2004 | A+B | đầu kéo + rơ moóc 20 ft: a conventional long-nose 6x4 tractor (hood, chrome grille and stacks, sleeper) on a skeletal trailer with one 20 ft container; paint A = tractor, paint B = container |
| `veh_container_40` | 2.4×3.8×15.0 | 3175 | A+B | đầu kéo + rơ moóc 40 ft: the conventional tractor with a three-axle skeletal trailer and one 40 ft container; paint A = tractor, paint B = container |
| `veh_garbage_cart` | 1.0×1.8×2.4 | 880 | A+B | xe đẩy rác tay: a steel bin on two wheels with push handles, a sanitation worker behind it in a reflective-striped uniform, nón lá and face mask; paint A = bin, paint B = uniform (orange) |
| `veh_tractor` | 1.7×1.9×4.1 | 1472 | A+B | máy cày tay kéo rơ moóc (trâu sắt): a two-wheel walking tractor pulling a small wooden trailer with straw and sacks, the farmer in a nón lá seated at its front holding the handlebars; paint A = engine, paint B = farmer |
| `veh_tractor_field` | 1.1×1.8×3.5 | 1212 | A+B | máy cày tay ngoài ruộng: the walking tractor on iron paddy cage wheels, a plough under the handlebars, the farmer in a nón lá walking behind; paint A = engine, paint B = farmer's shirt |

### `wild` — wild.glb.gz, 1671.0 kB (34 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `wild_sarus_crane` | 0.4×1.6×1.1 | 1742 | — | Sếu đầu đỏ: grey crane, bare red head and upper neck, pink legs, 1.58 m tall |
| `wild_crane_fly` | 2.5×0.3×2.0 | 1762 | — | Sếu đầu đỏ bay: sarus in flight at ~3 m, wings spread 2.4 m |
| `wild_sb_sandpiper` | 0.1×0.1×0.1 | 1664 | — | Rẽ mỏ thìa: tiny 15 cm sandpiper, winter grey-brown/white, spoon bill |
| `wild_nordmann` | 0.1×0.2×0.3 | 1640 | — | Choắt lớn mỏ vàng: 31 cm grey/white shorebird, yellow legs, upturned bill |
| `wild_flock` | 1.2×0.2×0.6 | 3316 | — | Đàn chim lội: 7 small waders (sandpipers, greenshanks) feeding |
| `wild_bf_spoonbill` | 0.2×0.6×0.8 | 1664 | — | Cò thìa: white spoonbill, black face and spatulate bill, 0.7 m long |
| `wild_pelican` | 0.5×1.1×1.3 | 2070 | — | Bồ nông chân xám: grey-white pelican, spotted pink bill and pouch, 1.4 m long |
| `wild_hornbill` | 1.1×1.0×1.1 | 1760 | — | Hồng hoàng: black-and-white hornbill, big yellow casque, on a fallen log, 1.2 m long |
| `wild_green_turtle` | 1.2×0.2×1.1 | 1972 | — | Vích: green sea turtle on the sand, olive-brown shell, 0.95 m carapace |
| `wild_hawksbill` | 1.1×0.2×1.1 | 1982 | — | Đồi mồi: hawksbill turtle, amber tortoiseshell scutes, hooked beak, 0.85 m |
| `wild_siamese_croc` | 1.0×0.4×3.0 | 2416 | — | Cá sấu Xiêm: olive-green crocodile resting, broad snout, bony crest, 3.0 m |
| `wild_dugong` | 1.4×0.7×2.8 | 1886 | — | Bò biển: grey dugong resting on the seagrass, fluked tail, 2.7 m |
| `wild_ca_linh` | 0.1×0.1×0.2 | 1546 | — | Cá linh: one 16 cm silver mud carp at y 0.2, dark tail spot |
| `wild_fishes` | 0.6×0.1×0.7 | 3488 | — | Đàn cá linh: a shoal of 8 cá linh at y≈0.2 in shallow flood water, ~0.8 m across |
| `wild_gaur` | 0.8×1.8×2.6 | 2582 | — | Bò tót: dark brown gaur, white stockings, dorsal ridge, pale brow, curved horns, 1.85 m |
| `wild_saola` | 0.3×1.2×1.6 | 2264 | — | Sao la: chocolate-brown forest bovid, long straight parallel horns, white face marks, 0.84 m |
| `wild_otter` | 0.2×0.3×1.2 | 1954 | — | Rái cá lông mũi: dark brown otter, white chin and throat, on a riverbank, 1.1 m |
| `wild_heron` | 0.2×1.0×0.7 | 1832 | — | Diệc xám: grey heron standing, white neck, black eye stripe and plume, 0.95 m |
| `wild_stork` | 0.3×0.8×0.8 | 1752 | — | Cò nhạn (Asian openbill): grey-white stork, black wings/tail, gaping bill, 0.85 m |
| `wild_egret_flock` | 1.5×0.5×1.0 | 3240 | — | Đàn cò: 6 white cattle egrets standing and feeding |
| `wild_swallow_flock` | 1.7×1.3×2.4 | 2856 | — | Đàn chim én: 6 barn swallows in flight at 2-4 m |
| `wild_swift_flock` | 2.4×2.0×2.7 | 3052 | — | Đàn chim yến: 7 swiftlets in flight at 2-4 m, scythe wings |
| `wild_kite` | 1.4×0.1×0.7 | 1738 | — | Diều hâu (black kite) soaring at ~6 m, brown, wings spread 1.45 m, forked tail |
| `wild_reef_fish` | 0.8×0.5×1.0 | 3300 | — | Đàn cá rạn san hô: 9 colourful reef fish at y≈0.3 (clear water), ~1 m across |
| `wild_fish_river` | 0.7×0.3×1.3 | 2208 | — | Cá sông: 3 larger river fish (carp / pangasius-like, 0.4-0.6 m) at y≈0.2 |
| `wild_elephant` | 1.6×2.7×3.7 | 12000 | — | Voi châu Á: grey Asian elephant, twin-domed head, small ears, short tusks, 2.75 m |
| `wild_macaque` | 0.3×0.6×1.0 | 8000 | — | Khỉ đuôi dài: a grey-brown long-tailed macaque on all fours, 0.96 m with the tail |
| `wild_bs_douc` | 0.6×0.6×0.8 | 6999 | — | Chà vá chân đen: grey body, dark forearms, black legs, blue-grey face, sitting |
| `wild_catba_langur` | 0.3×0.6×0.8 | 7000 | — | Voọc Cát Bà: dark brown langur, golden head and shoulders, sitting |
| `wild_snub_monkey` | 0.4×0.6×0.8 | 6999 | — | Voọc mũi hếch: black back, cream front, orange throat, blue-grey face, sitting |
| `wild_gibbon` | 0.7×0.6×0.4 | 6999 | — | Vượn đen má vàng: a female (golden, black crown and face; the male is black), sitting, 0.6 m |
| `wild_rs_douc` | 0.6×0.6×0.8 | 6999 | — | Chà vá chân nâu: grey body, maroon shins, white forearms, golden face, sitting |
| `wild_delacour_langur` | 0.3×0.6×0.8 | 7000 | — | Voọc mông trắng: black langur with white 'shorts', grey cheeks, pointed crest, sitting |
| `wild_hatinh_langur` | 0.3×0.6×0.8 | 7000 | — | Voọc Hà Tĩnh: black langur with a white band across the cheek, sitting |

### `work2` — work2.glb.gz, 808.2 kB (15 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `artisan_artisan` | 2.4×1.3×1.5 | 2895 | A+B | đan lát: a basket weaver on a low stool shaping a half-made basket, a stack of finished baskets and split bamboo strips, ~2.4 m; paint A = stool, B = weaver |
| `artisan_carpenter` | 1.6×1.7×1.5 | 2986 | B | thợ mộc: a carpenter in a straw hat planing a board on his bench, planks stacked in front, ~1.8 m; paint B = shirt (no paint A) |
| `artisan_cook` | 1.8×1.5×1.3 | 1965 | B | nấu: a cook stirring a huge wok on a brick firewood stove, steam rising, firewood stacked, ~1.8 m (a village kitchen, a noodle or candy maker); paint B = shirt (no paint A) |
| `artisan_incense` | 2.5×1.2×1.9 | 2994 | B | làng hương: a woman in a nón lá squatting by a fan of drying red-and-yellow incense sticks, a bundle in her hands, ~2 m; paint B = shirt (no paint A) |
| `artisan_kiln` | 2.5×2.5×2.2 | 3154 | B | lò gạch / lò gốm: a small domed brick kiln with a chimney and a glowing mouth, a worker carrying a stack of bricks, ~2.6 m; paint B = shirt (no paint A) |
| `artisan_loom` | 1.6×1.5×2.1 | 3076 | B | dệt: a weaver on a bench at a wooden loom with a half-woven red cloth, seen from behind over the cloth beam, ~2 m; paint B = shirt (no paint A) |
| `artisan_potter` | 2.3×1.3×1.6 | 2312 | B | làng gốm: a potter on a low stool throwing a pot on a kick wheel, finished pots and a lump of clay around, ~2 m; paint B = shirt (no paint A) |
| `artisan_smith` | 2.7×1.7×1.6 | 2698 | B | lò rèn: a smith swinging a hammer over a hot bar on the anvil, the glowing forge beside, ~2.4 m; paint B = shirt (no paint A) |
| `picker_coffee` | 1.6×1.6×1.1 | 5880 | A+B | hái cà phê: a picker in a nón lá with a basket at her hip, reaching into a coffee bush with red cherries, ~1.6 m; paint A = the cherries (red ripe / green), B = her shirt |
| `picker_tea` | 2.9×1.6×2.5 | 7737 | B | hái chè: a picker in a nón lá with a basket on her back between two rows of pruned flat-topped tea bushes (~0.8 m), ~2.4 m; paint B = her shirt (no paint A) |
| `worker_salt` | 3.2×1.8×2.2 | 2442 | B | làm muối: a salt worker in a nón lá raking white salt into rows in a shallow pan with clay bunds, a heap of salt, ~3 x 2 m; paint B = shirt (no paint A) |
| `beekeeper` | 2.1×1.7×1.6 | 2994 | A+B | nuôi ong: a beekeeper in a veiled hat lifting a honeycomb frame beside three hive boxes on bricks, a smoker at his feet, ~2 m; paint A = hive boxes, B = shirt |
| `kite_flyers` | 1.7×6.7×5.3 | 3661 | A+B | thả diều: a boy and a man flying a diamond kite with a long tail high on its line over a field, the kite ~6 m up; paint A = kite, B = shirts |
| `fish_traps` | 2.7×1.9×1.7 | 2646 | B | lờ / đó: bamboo fish traps stacked by the water and a fisherman on a low stool mending a net hung on a bamboo pole, ~2.2 m; paint B = shirt (no paint A) |
| `fisher_chai` | 2.3×2.4×4.1 | 2668 | B | quăng chài: a fisherman on a riverbank throwing a round cast net, the net open in mid-air ~2.6 m across with its lead sinkers, ~3.5 m; paint B = shirt (no paint A) |
