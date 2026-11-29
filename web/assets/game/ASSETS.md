# Role-play asset kit (web/assets/game/)

Low-poly models for the role-play mode ("Nhập vai"), loaded by `web/js/ext/game/assets.js` only when the mode opens.

## Sources and licences

| what | source | author | licence | date |
|---|---|---|---|---|
| every model below (84) | made in code by `tools/blender/vnkit.py` (+ `vnkit_lib.py`, `glb.py`); the `vehicles2` pack (phase V) by `tools/blender/vnkit_v.py`, Blender 5.3.0; the `.blend` copy is `tools/blender/vnkit.blend` | the vnciv project | the repository's licence (MIT) | 2026-11-29 |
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
  Draco: both need a WebAssembly decoder (Draco also a blob: worker), which the site's CSP (`script-src 'self'`,
  `worker-src 'self'`) does not allow; DecompressionStream is native. `gunzip -c pack.glb.gz > pack.glb` opens in any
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

## Assets (mirrors kit.json; total 3725 kB)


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

### `lma-dn` — lma-dn.glb.gz, 244.9 kB (2 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_caurong` | 695.9×57.3×61.7 | 22154 | — | Dragon Bridge: golden dragon arches 128+200+128 m over the 37.5 m deck, head to the sea |
| `lma_causonghan` | 483.8×45.3×79.5 | 7310 | — | Hàn River swing bridge: 122.7 m cable-stayed swing span on a turntable pier, 11 concrete spans |

### `lma-hcm` — lma-hcm.glb.gz, 738.3 kB (10 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_dinhdoclap` | 100.6×26.0×101.7 | 8600 | — | Independence Palace: stone bamboo-node screens, slab floors, roof terrace |
| `lma_baotang_mythuat` | 100.4×16.4×114.0 | 7232 | — | Fine Arts Museum: yellow colonial mansions with white trim and red tiled roofs, from the OSM parts |
| `lma_baotang_tp` | 77.4×26.2×79.5 | 8696 | — | Gia Long Palace (City Museum): grey-white neoclassical, giant columns, rounded porch, pedimented centre |
| `lma_benthanh` | 158.7×31.8×174.3 | 10384 | — | Ben Thanh Market: the south gate's clock tower, four gates, arcaded edge, cross-vaulted hall roofs |
| `lma_bitexco` | 77.0×269.0×86.0 | 6320 | — | Bitexco Financial Tower (massing): podium, glass lotus-bud tower with sloping crown and helipad |
| `lma_buudien` | 92.6×18.8×91.5 | 8112 | — | Saigon Central Post Office: yellow front with green shutters, clock arch, centre pavilion, iron-vaulted hall |
| `lma_conrua` | 53.2×20.5×53.2 | 1356 | — | Hồ Con Rùa (Công trường Quốc tế): four tall shafts with an open lotus crown on an island in the round lake |
| `lma_ducba` | 85.8×60.6×82.6 | 12148 | — | Notre-Dame Saigon: twin brick towers with grey spires and crosses, rose window, gable clock, nave, transept, apse |
| `lma_nhahat` | 76.9×24.1×78.9 | 6904 | — | Saigon Opera House: great front arch with lunette and muses, paired columns, red hipped roofs, stage house |
| `lma_ubnd` | 149.8×36.0×172.3 | 8442 | — | Saigon City Hall: clock tower with flag, orange-domed pavilions, colonnaded centre, red-roofed end pavilions |

### `lma-hn` — lma-hn.glb.gz, 833.5 kB (18 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_cotco_hn` | 47.4×41.8×47.4 | 4204 | — | Flag Tower of Hanoi: three stepped bases, octagonal shaft, lantern, flag |
| `lma_bacbophu` | 40.3×20.8×53.5 | 1960 | — | Tonkin Palace: long yellow facade on Ngô Quyền, green windows, pediment, mansard, balustraded parapet, glazed marquise |
| `lma_baotangcachmang` | 96.7×21.4×107.1 | 2410 | — | Museum of the Revolution (old customs house): yellow two-storey perimeter block, hip roofs, pedimented entrance |
| `lma_baotanglichsu` | 81.2×29.0×136.3 | 4208 | — | National Museum of History (Louis Finot): octagonal hall with three-layer roof, two-layer gallery roofs on brackets |
| `lma_baotangphunu` | 52.1×22.0×55.7 | 900 | — | Vietnamese Women's Museum: five-storey white block with a glazed entrance and fins, lower rear block (massing) |
| `lma_dongxuan` | 179.7×18.1×141.0 | 3848 | — | Đồng Xuân market: the five-gable front with lattice arches and pier pavilions, tiled roofs, the 1994 halls behind with the roof sign |
| `lma_hoalo` | 61.3×8.7×115.3 | 1822 | — | Hỏa Lò prison relic: ochre street wall with glass shards and wire, the MAISON CENTRALE gatehouse, tiled ranges behind |
| `lma_longbien` | 662.0×22.7×290.1 | 8794 | — | Long Biên Bridge: humped steel cantilever trusses on stone piers, track in the middle, motorbike lanes outside (the part in the scene) |
| `lma_ngocson` | 44.0×13.8×57.1 | 10156 | — | Ngoc Son Temple: three halls with curved roofs, Đắc Nguyệt gate, on its islet |
| `lma_nhahatlon` | 94.1×34.4×61.4 | 5587 | — | Hanoi Opera House: domed front pavilions, giant Ionic columns, balustrades, pediment, slate mansards, stage-house gable |
| `lma_nhathocuabac` | 51.0×33.0×45.3 | 3086 | — | Cửa Bắc church: ochre gable fronts with rose windows, fluted square bell tower with a flared cap, octagonal lantern over the crossing |
| `lma_nhathohamlong` | 37.1×19.2×53.3 | 2928 | — | Hàm Long church: pale Gothic front tower with a gable, clock and lancets over the door; nave and wider sanctuary |
| `lma_nhatholon` | 70.8×33.0×51.2 | 5898 | — | St Joseph's Cathedral: twin square bell towers with arcaded tops, pointed portals, round window, clock and stone cross |
| `lma_oquanchuong` | 12.0×11.6×19.6 | 1516 | — | Ô Quan Chưởng city gate: three arches, brick wings with lattice parapets, the watch pavilion over the main arch |
| `lma_quansu` | 79.3×17.0×74.9 | 4464 | — | Quán Sứ pagoda: tam quan gate with the bell storey's round window, paved yard with bronze urns, square main hall on a stepped platform with a yellow-pillared gallery and two-tier curved roof |
| `lma_thapbut` | 45.1×12.3×25.1 | 1968 | — | Pen Tower: five-tier stone tower with a brush tip on its rock mound |
| `lma_thaprua` | 22.2×9.7×26.4 | 5450 | — | Turtle Tower: four-level tower with pointed arches on its islet |
| `lma_thehuc` | 51.2×7.2×17.4 | 4334 | — | The Huc Bridge: red arched wooden bridge of 15 spans, and the Đài Nghiên gate |

### `lma-vn-bana` — lma-vn-bana.glb.gz, 151.8 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_cauvang` | 97.4×25.1×79.0 | 18952 | — | Golden Bridge, Ba Na: 150 m gold walkway curving along the slope, held by two giant weathered stone hands |

### `lma-vn-hanoi` — lma-vn-hanoi.glb.gz, 50.7 kB (2 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_lang_hcm` | 58.1×21.6×187.3 | 1832 | — | Ho Chi Minh Mausoleum: grey granite base, square colonnade, stepped roof, stands |
| `lma_motcot` | 22.7×10.3×22.7 | 3004 | — | One Pillar Pagoda: square shrine on one stone pillar in the Linh Chiểu pond |

### `lma-vn-hoian` — lma-vn-hoian.glb.gz, 38.2 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_chuacau` | 25.6×8.0×31.7 | 4174 | — | Chua Cau, the Japanese covered bridge: arched wooden bridge, yin-yang tile roof, the temple on its north side |

### `lma-vn-hue` — lma-vn-hue.glb.gz, 362.0 kB (3 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_kydai` | 85.8×55.2×75.0 | 3644 | — | Kỳ Đài, Huế: three stepped brick terraces, watch huts, 37 m flagpole and flag |
| `lma_ngomon` | 77.8×16.9×73.3 | 14784 | — | Ngọ Môn, Huế: U-shaped gate base with five passages, Lầu Ngũ Phụng with nine glazed roofs |
| `lma_thienmu` | 55.7×28.0×73.8 | 17212 | — | Chùa Thiên Mụ, Huế: the 7-tier octagonal Phước Duyên tower, stele and bell pavilions, tam quan gate, forecourt and river steps |

### `lma-vn-myson` — lma-vn-myson.glb.gz, 65.5 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_myson` | 192.4×12.2×131.4 | 5890 | — | My Son groups B, C, D and A: brick tower ruins, C1, the boat-roofed B5, the halls D1/D2, A1's mound |

### `lma-vn-nhatrang` — lma-vn-nhatrang.glb.gz, 92.6 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_ponagar` | 86.5×26.0×51.5 | 9960 | — | Po Nagar towers: 23 m main kalan with four receding tiers, the smaller towers, the pillar hall below |

### `lma-vn-vanmieu` — lma-vn-vanmieu.glb.gz, 405.2 kB (1 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `lma_vanmieu` | 180.4×15.5×330.6 | 37312 | — | Temple of Literature: five courtyards, Khuê Văn Các, the well, 82 stelae, halls |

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

### `nature` — nature.glb.gz, 133.2 kB (55 assets)

| asset | size x×y×z m | tris | paints | what |
|---|---|---|---|---|
| `mangrove_clump` | 3.4×3.5×3.6 | 280 | — | đước/mắm clump: dark crowns on a tangle of stilt roots over mud, ~4 m |
| `tea_bush_row` | 0.9×0.8×6.8 | 228 | — | hàng chè: a 6 m row of rounded tea bushes, flat-topped, on a low earth ridge |
| `coffee_shrub` | 1.4×1.8×1.4 | 232 | A | cà phê: one glossy dark-green shrub with red cherries, ~1.8 m; paint A = the cherries (red ripe, white blossom) |
| `rubber_tree_row` | 12.2×10.7×2.9 | 488 | — | cao su: a row of 4 straight pale rubber trees with small crowns and collecting cups, ~12 m |
| `rice_paddy_patch_flooded` | 4.4×0.2×4.4 | 68 | — | ruộng lúa, stage flooded: a 4.4 m paddy tile with its dyke (water just before planting) |
| `rice_paddy_patch_young` | 4.4×0.5×4.4 | 408 | — | ruộng lúa, stage young: a 4.4 m paddy tile with its dyke (transplanted seedlings, light green) |
| `rice_paddy_patch_green` | 4.4×0.9×4.4 | 408 | — | ruộng lúa, stage green: a 4.4 m paddy tile with its dyke (tillering, green) |
| `rice_paddy_patch_ripe` | 4.4×1.1×4.4 | 408 | — | ruộng lúa, stage ripe: a 4.4 m paddy tile with its dyke (ripe, gold, drooping) |
| `rice_paddy_patch_stubble` | 4.4×0.3×4.4 | 408 | — | ruộng lúa, stage stubble: a 4.4 m paddy tile with its dyke (after harvest, stubble) |
| `banyan_landmark` | 10.6×10.3×9.9 | 478 | — | cây đa: a huge banyan with a buttressed trunk, a skirt of aerial roots and a wide dark crown, ~14 m |
| `blossom_tree` | 3.1×5.8×3.6 | 274 | A | hoa: a spreading flowering tree (đào, mai, phượng, bằng lăng…), ~6 m; paint A = the blossom, so white / pink / red / yellow / purple are paints |
| `banana_plant` | 4.2×3.4×4.3 | 280 | — | chuối: a pseudo-stem with 7 broad arching leaves and a hanging bunch, ~4 m |
| `sugarcane_clump` | 2.7×3.5×2.3 | 440 | — | mía: a dense clump of tall jointed canes with arching leaf blades, ~3.5 m |
| `pagoda_gate_hall` | 11.3×7.5×9.4 | 332 | — | chùa Việt: a hall with red columns and a curved two-tier tiled roof, golden finials, a three-door tam quan gate in front and a small stupa, ~9 m |
| `pagoda_small` | 5.8×4.5×4.6 | 112 | — | a small village pagoda: one hall, curved tiled roof, red doorposts, ~5 m |
| `khmer_vihara` | 9.2×9.0×6.0 | 150 | — | chùa Khmer: a hall under three stacked orange-red roofs, golden pointed finials at the ridge ends, a yellow wall, ~11 m |
| `cham_tower` | 6.0×15.9×7.6 | 242 | — | tháp Chăm: a kalan of three tapering brick storeys with blind niches, a lotus-bud crown and a doorway porch, ~16 m |
| `dinh_hall` | 11.5×6.4×7.5 | 188 | — | đình làng: a wide low communal house on stilted wood columns, a huge roof with curled ridge ends, ~8 m |
| `temple_hall` | 7.1×6.2×7.1 | 148 | — | đền / phủ / Văn Miếu hall: red walls, a double tiled roof, stone steps, two gate pillars, ~8 m |
| `shrine_small` | 3.2×3.1×2.8 | 88 | — | miếu / am: a tiny shrine on a stone plinth with a curved tiled roof and an offering step, ~3 m |
| `family_hall` | 8.2×5.0×5.4 | 116 | — | nhà thờ họ: a clan ancestral hall, three bays, cream walls and carved doors, tiled roof, ~6 m |
| `assembly_hall` | 8.4×7.0×6.3 | 148 | — | hội quán (Hoa): red walls under green glazed roofs, golden ridge, curled tips, ~8 m |
| `church_parish` | 4.6×10.4×9.1 | 182 | — | nhà thờ giáo xứ: a long nave with a front gable, a square bell tower and spire, rose window, cross, ~14 m |
| `church_small` | 3.2×6.5×6.1 | 74 | — | a small parish chapel: one nave, a bell tower with a short spire, ~8 m |
| `caodai_temple` | 7.3×10.2×4.0 | 226 | — | Cao Đài temple: a cream hall with two tall towers topped by gold spires, pink bands, and the divine eye on the front, ~15 m |
| `mosque_small` | 6.2×7.8×4.7 | 204 | — | a small mosque: white block with a green dome and a minaret, ~9 m |
| `hindu_gopuram` | 6.2×7.7×5.2 | 178 | — | a Hindu gopuram-style temple: a five-tier stepped tower on a platform with a gold finial, ~8 m |
| `lighthouse` | 3.4×18.1×3.4 | 398 | — | hải đăng: a tapering white tower with two red bands, a gallery and a glazed lantern under a red cap, ~18 m; lights.beam = the lantern |
| `waterfall` | 8.0×5.4×6.6 | 312 | — | thác nước: a grey rock cliff with a white sheet of falling water, a green-blue pool and mist; the water sheet is a flat plate, ~7 m |
| `martyrs_cemetery` | 9.0×5.0×8.0 | 510 | — | nghĩa trang liệt sĩ: a gate, a tall obelisk and rows of white headstones, ~8 m wide |
| `royal_tomb` | 8.6×4.1×8.0 | 192 | — | lăng vua: a walled court with a stele pavilion, two mandarin statues and stone horses on a stone terrace, ~6 m |
| `flag_tower` | 5.3×19.6×5.0 | 180 | — | cột cờ: a three-step base, a tapering octagonal shaft in three stages and the red flag with a yellow star, ~24 m |
| `old_house` | 7.2×4.4×5.4 | 116 | — | nhà cổ: a raised wooden house with a hipped tiled roof, columns and carved doors, ~6 m (not in the plan, needed by the 2D old_house sprite) |
| `workbench` | 2.0×0.9×1.2 | 96 | — | a craftsman's bench: a thick wooden top on trestles with planks and a few tools, ~2 m |
| `basket_pile` | 1.8×0.7×1.5 | 280 | — | a stack of woven bamboo baskets and a few strips, ~1 m |
| `drying_rack` | 2.5×2.0×0.8 | 192 | — | giàn phơi: a bamboo frame with hanging sheets (noodles, paper, rice paper), ~2 m |
| `incense_fan` | 3.0×0.1×1.8 | 300 | — | a fan of drying incense sticks (red and yellow) on a ground sheet, ~2 m |
| `jar_row` | 3.1×1.0×0.6 | 530 | — | a row of five big glazed jars (fish sauce, shrimp paste) with round lids, ~1 m |
| `kiln` | 2.6×4.0×3.4 | 162 | — | lò gạch / lò gốm: a brick kiln with a domed top, a chimney, a glowing mouth and stacked bricks, ~4 m |
| `loom` | 1.9×1.6×1.8 | 84 | — | khung cửi: a wooden loom frame with a stretched warp, a half-woven red cloth and the bench, ~2 m |
| `salt_heap` | 2.7×0.9×1.8 | 72 | — | muối: two white salt mounds and a wooden barrow, ~1.5 m |
| `still` | 1.7×1.6×1.1 | 164 | — | a rice-spirit / sugar still: a copper pot on a clay stove with a condenser pipe and a jar, ~1.6 m |
| `stone_block` | 2.1×0.8×2.2 | 156 | — | rough-cut granite blocks and a carved slab with a chisel, ~1.5 m |
| `anvil` | 2.6×0.8×1.2 | 100 | — | a smith's anvil on a stump with a glowing forge, tongs and a hammer, ~1.2 m |
| `fx_smoke_column` | 10.8×30.0×10.2 | 420 | — | a tall grey smoke column of stacked puffs widening and lightening upward, ~30 m: seen from far when a fire is within 15 km |
| `reef_coral_patch` | 2.8×1.0×2.8 | 206 | — | san hô: a sandy patch with branching and round coral heads in pink, orange, purple and yellow, ~2.5 m |
| `seagrass_tuft` | 0.4×1.1×0.4 | 144 | — | cỏ biển: a tuft of 12 long green blades, ~1 m |
| `sign_prohibit` | 0.8×2.6×0.3 | 212 | A | biển cấm: a red-ringed white disc with a black bar on a post (QCVN 41 prohibitory, P-series); paint A = the ring, so it can be recoloured for the no-entry red disc; no lettering |
| `sign_noentry` | 0.8×2.6×0.3 | 136 | — | cấm đi ngược chiều: a solid red disc with a white bar (QCVN 41 P.102) |
| `sign_warn` | 1.1×2.9×0.3 | 88 | — | biển cảnh báo: a yellow triangle with a red border and a black exclamation mark on a post (QCVN 41 warning, W-series) |
| `sign_mandatory` | 0.8×2.6×0.3 | 220 | — | biển hiệu lệnh: a blue disc with a white arrow ahead on a post (QCVN 41 mandatory, R-series) |
| `sign_indicate` | 0.8×2.7×0.3 | 92 | — | biển chỉ dẫn: a blue square with a white rim and a one-way arrow on a post (QCVN 41 indication, I-series) |
| `sign_street` | 1.6×2.8×0.3 | 72 | — | biển tên đường: a wide blue plate with a white rim on a post (QCVN 41 I.4xx street-name plate); texture slot plates.face = where the street name is drawn (a CanvasTexture quad facing +z), ~2.8 m |
| `sign_ql` | 0.8×2.9×0.3 | 80 | — | biển số hiệu quốc lộ (QL): a blue shield with a white rim on a post; texture slot plates.face = where the route number is drawn (a CanvasTexture quad facing +z; the shield colour is the model's), ~2.9 m |
| `sign_post_plate` | 1.3×2.5×0.1 | 64 | — | a generic two-post street board: a blank blue plate 1.2 x 0.4 m on two posts, plates.face = the text slot, ~2.5 m |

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
