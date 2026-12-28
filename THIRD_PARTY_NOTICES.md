# Third-party notices

vnciv's own code is MIT ([LICENSE](LICENSE)); it began as a fork of [usaciv](https://karpathy.ai/usaciv/) by Andrej
Karpathy (MIT), whose copyright line LICENSE keeps. This file lists the third-party code, fonts and assets shipped in
this repository, with their licences as stated in the files themselves. Data licences are in
[LICENSE-DATA.md](LICENSE-DATA.md).

## Vendored code (`web/js/vendor/`, served to browsers)

All from the npm package `three@0.187.0` (`REVISION = '187'` in `three.core.js`). The only change: `from 'three'`
imports rewritten to relative paths ([addons/NOTICE](web/js/vendor/three/addons/NOTICE)).

| Files | Project | Licence | Licence text |
|---|---|---|---|
| `three/three.module.js`, `three.core.js`, `three.webgpu.js`, `three.tsl.js` | [three.js](https://threejs.org/) r187, © 2010–2026 three.js authors | MIT | [three/LICENSE](web/js/vendor/three/LICENSE) |
| `three/addons/loaders/GLTFLoader.js`, `KTX2Loader.js`; `utils/BufferGeometryUtils.js`, `SkeletonUtils.js`, `WorkerPool.js`; `math/ColorSpaces.js` | three.js `examples/jsm/` | MIT | [three/LICENSE](web/js/vendor/three/LICENSE) |
| `three/addons/libs/ktx-parse.module.js` | [KTX-Parse](https://github.com/donmccurdy/KTX-Parse), Don McCurdy | MIT | [addons/NOTICE](web/js/vendor/three/addons/NOTICE) |
| `three/addons/libs/zstddec.module.js` | [zstddec](https://github.com/donmccurdy/zstddec), Don McCurdy; embeds a WebAssembly build of [Zstandard](https://github.com/facebook/zstd), Meta Platforms, Inc. | MIT; Zstandard BSD-3-Clause | [addons/NOTICE](web/js/vendor/three/addons/NOTICE) |

## Other shipped binaries

| Files | Project | Licence | Licence text |
|---|---|---|---|
| `web/assets/game/basis/basis_transcoder.js`, `.wasm` | [Basis Universal](https://github.com/BinomialLLC/basis_universal) transcoder, © 2016–2026 Binomial LLC, unmodified from `three@0.187.0` | Apache-2.0 | [basis/LICENSE](web/assets/game/basis/LICENSE) |
| `web/js/vendor/jolt/jolt-physics.js`, `web/assets/game/jolt/jolt-physics.wasm` | [Jolt Physics](https://github.com/jrouwe/JoltPhysics) through [JoltPhysics.js](https://github.com/jrouwe/JoltPhysics.js), © 2022–2024 Jorrit Rouwe, unmodified from `jolt-physics@1.1.2` (`dist/jolt-physics.wasm.js`, `.wasm`) | MIT | [jolt/LICENSE](web/js/vendor/jolt/LICENSE) |

## Fonts (`web/fonts/`)

| Files | Font | Licence | Licence text |
|---|---|---|---|
| `be-vietnam-pro-400.woff2`, `be-vietnam-pro-600.woff2` | Be Vietnam Pro, The Be Vietnam Pro Project Authors | SIL OFL 1.1 | [BeVietnamPro-OFL.txt](web/fonts/BeVietnamPro-OFL.txt) |
| `atlasvn-serif-400-700.woff2` | Lora, The Lora Project Authors; a subset renamed "AtlasVN Serif" because "Lora" is a Reserved Font Name | SIL OFL 1.1 | [Lora-OFL.txt](web/fonts/Lora-OFL.txt) |

How the subsets were made: [FONTS.txt](web/fonts/FONTS.txt).

## 3D models, characters, textures and art

No third-party motion data is used. Part of the models was made with the help of AI models (next table); no other third-party meshes are used. Apart from what that table names, the only third-party textures are the CC0 photo-scanned materials below (the country ground's layers, eight tiles of the street and landmark surface atlas, and the clean tier's `asphalt_albedo.*` and `grass_albedo.*` detail maps in `web/assets/game/tex/`, made by `tools/game_textures.py --cc0` from `asphalt_02` and `Grass004` below). The rest of the role-play kit (`web/assets/game/*.glb.gz`), of the
characters and of the PBR textures (`web/assets/game/tex/`) is original, made in code by
`tools/blender/*.py` and `tools/game_textures.py`, and is covered by the repository's MIT licence (the bodies of the people come from MakeHuman, CC0); see
[ASSETS.md](web/assets/game/ASSETS.md) and [CHARS.md](web/assets/game/chars/CHARS.md). The 2D map art and sprites are
drawn in code or rendered from those models. A future CC0 or CC BY asset gets a row in ASSETS.md and its licence text in
[web/assets/game/LICENSES/](web/assets/game/LICENSES/README.txt).

### Models made with the help of AI models

The pictures and shapes below were generated, then cut, measured, repainted and rigged by this project's own scripts
(`tools/blender/photoreal/`, `tools/blender/integrate_entities.py`). MIT covers what this project added; for the generated
part the generator's own terms apply too, so read them before you reuse these files. Tencent Hunyuan 3D 2.0 is licensed under the Tencent
Hunyuan 3D 2.0 Community License Agreement, Copyright © 2025 Tencent. All Rights Reserved. The trademark rights of
"Tencent Hunyuan" are owned by Tencent or its affiliate. The same holds for Tencent Hunyuan 3D 2.1 under the Tencent Hunyuan 3D 2.1
Community License Agreement. The files have been changed by this project. Tencent, Microsoft and Google have no part in this project and do not endorse it.

| Files | What was generated | With | Terms |
|---|---|---|---|
| 462 of the 463 vehicles `web/assets/game/vehicles/veh-*.glb.gz` (`"tier": "ai_mv"` in `manifest.json`; `bike_thong_nhat_tho` is made in code), their paint masks `vehicles/paint/`, and the parked ones made from them (`parked/`) | the body's shape and part of its colours; wheels, forks, handlebars, lamps, plates and seats are mostly made in code | [Hunyuan3D-2mv](https://huggingface.co/tencent/Hunyuan3D-2mv) (shape), Hunyuan3D-PaintPBR 2.1 (colours) | Tencent Hunyuan 3D [2.0](web/assets/game/LICENSES/tencent-hunyuan3d-2.0.txt) and [2.1](web/assets/game/LICENSES/tencent-hunyuan3d-2.1.txt) Community License (copies of Tencent's own texts): not for use in the European Union, the United Kingdom and South Korea, results included |
| 23 animals: `chicken`, `duck` (pack `animals`); `buffalo_calf`, `buffalo_rider`, `cat`, `cat_lying`, `chicken_flock`, `cow_calf`, `cow_yellow`, `duck_flock`, `goat`, `goat_herd`, `pig`, `pig_black` (`animals2`); `horse_pack` (`vehicles2`); `wild_bs_douc`, `wild_catba_langur`, `wild_delacour_langur`, `wild_gibbon`, `wild_hatinh_langur`, `wild_macaque`, `wild_rs_douc`, `wild_snub_monkey` (`wild`); with their files in `entities/` and `lod/` | the shape | Hunyuan3D-2mv | as above (2.0) |
| `buffalo`, `dog` (`animals`), `buffalo_graze`, `dog_yellow`, `dog_black` (`animals2`), `wild_elephant` (`wild`), `boat_xuong` (`boats2`), `boat_pha` (`vehicles2`), `stall_banhmi` (`street2`), with `tex/hero_*` | shape and colours | [TRELLIS.2](https://github.com/microsoft/TRELLIS.2) | MIT |
| the six-view picture sheets behind those vehicles and animals, and the pictures behind the faces and clothes of the 64 people (`chars/people-*.glb.gz`) | pictures, projected onto the models | an image model: Google's `gemini-3.1-flash-image` for 189 vehicles and the animals made from sheets; for the others the tool was not recorded; the pictures of the 64 people are AI-made too and show no real person (the project owner, 27 December 2026) | the image model's terms |

### Movements of real people (`web/assets/game/people/moves.bin.gz`)

Adapted from 100STYLE (Ian Mason, Sebastian Starke, Taku Komura; CC BY 4.0) and the Open Motion Project by ACCAD/The Ohio State
University (CC BY 3.0): [people-motion.md](web/assets/game/LICENSES/people-motion.md).

### Sizes of people (`web/assets/game/people/body.0-2.gz`)

How girths and depths change with weight follows our own regressions over ANSUR II, the 2012 Anthropometric Survey of U.S. Army
Personnel (technical report NATICK/TR-15/007: "Approved for public release; distribution is unlimited"); no person's record is
included: [people-motion.md](web/assets/game/LICENSES/people-motion.md). The mean measures of faces come from an open-access article
(Tạp chí Nghiên cứu Y học 162(1), 2023), named there; only numbers are used.

### CC0 ground materials (`web/assets/game/tex/ground/`)

The role-play country ground's PBR layers (stream real3) are photo-scanned materials released under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (no attribution required, credited anyway). They are
resized to 512 px, tinted where `web/data/game/ground.json` says so (red basalt, leaf litter), packed into
layer strips and re-encoded as WebP by `tools/ground_textures.py`. Retrieved 2026-11-30.

| Layer | Material | Author / site | Licence |
|---|---|---|---|
| soil | [farm_soil](https://polyhaven.com/a/farm_soil) | Poly Haven | CC0 1.0 |
| basalt | [cracked_red_ground](https://polyhaven.com/a/cracked_red_ground) (tinted redder) | Poly Haven | CC0 1.0 |
| mud | [brown_mud](https://polyhaven.com/a/brown_mud) | Poly Haven | CC0 1.0 |
| sand | [coast_sand_01](https://polyhaven.com/a/coast_sand_01) | Poly Haven | CC0 1.0 |
| grass | [Grass004](https://ambientcg.com/view?id=Grass004) | ambientCG (Lennart Demes) | CC0 1.0 |
| asphalt | [asphalt_02](https://polyhaven.com/a/asphalt_02) | Poly Haven | CC0 1.0 |
| concrete | [brushed_concrete](https://polyhaven.com/a/brushed_concrete) | Poly Haven | CC0 1.0 |
| litter | [forest_leaves_04](https://polyhaven.com/a/forest_leaves_04) (tinted darker, greener) | Poly Haven | CC0 1.0 |
| street_asphalt (measured streets, tools/street_textures.py) | [asphalt_02](https://polyhaven.com/a/asphalt_02) (brightness only) | Poly Haven | CC0 1.0 |
| street_m_render (walls and signs of the measured streets: colour variation, relief, roughness) | [white_plaster_rough_01](https://polyhaven.com/a/white_plaster_rough_01) | Poly Haven | CC0 1.0 |
| street_m_old (walls and signs of the measured streets: colour variation, relief, roughness) | [yellow_plaster](https://polyhaven.com/a/yellow_plaster) | Poly Haven | CC0 1.0 |
| street_m_peel (walls and signs of the measured streets: colour variation, relief, roughness) | [peeling_painted_wall](https://polyhaven.com/a/peeling_painted_wall) | Poly Haven | CC0 1.0 |
| street_m_concrete (walls and signs of the measured streets: colour variation, relief, roughness) | [concrete_wall_006](https://polyhaven.com/a/concrete_wall_006) | Poly Haven | CC0 1.0 |
| street_m_ceramic (walls and signs of the measured streets: colour variation, relief, roughness) | [long_white_tiles](https://polyhaven.com/a/long_white_tiles) | Poly Haven | CC0 1.0 |
| street_m_granite (walls and signs of the measured streets: colour variation, relief, roughness) | [granite_tile](https://polyhaven.com/a/granite_tile) | Poly Haven | CC0 1.0 |
| street_m_brick (walls and signs of the measured streets: colour variation, relief, roughness) | [red_brick](https://polyhaven.com/a/red_brick) | Poly Haven | CC0 1.0 |
| street_m_washed (walls and signs of the measured streets: colour variation, relief, roughness) | [granular_concrete](https://polyhaven.com/a/granular_concrete) | Poly Haven | CC0 1.0 |
| street_m_corrugated (walls and signs of the measured streets: colour variation, relief, roughness) | [box_profile_metal_sheet](https://polyhaven.com/a/box_profile_metal_sheet) | Poly Haven | CC0 1.0 |
| street_m_shutter (walls and signs of the measured streets: colour variation, relief, roughness) | [painted_metal_shutter](https://polyhaven.com/a/painted_metal_shutter) | Poly Haven | CC0 1.0 |
| street_m_sheet (walls and signs of the measured streets: colour variation, relief, roughness) | [blue_metal_plate](https://polyhaven.com/a/blue_metal_plate) | Poly Haven | CC0 1.0 |
| street_m_wood (walls and signs of the measured streets: colour variation, relief, roughness) | [wood_table_001](https://polyhaven.com/a/wood_table_001) | Poly Haven | CC0 1.0 |
| street_m_canvas (walls and signs of the measured streets: colour variation, relief, roughness) | [cotton_jersey](https://polyhaven.com/a/cotton_jersey) | Poly Haven | CC0 1.0 |
| street_wear (measured streets) | [aerial_asphalt_01](https://polyhaven.com/a/aerial_asphalt_01) (its dark marks only) | Poly Haven | CC0 1.0 |

### CC0 street surfaces (`web/assets/game/tex/lm_detail_*`)

The 3D street scene's main surfaces (3D phase 2, 2026-12-09) share one detail atlas with the tier-A landmarks
(`tools/lm_textures.py`; drawn by `web/js/ext/game/lmdraw.js`). Eight of its tiles come from photo scans released under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/): only their luminance (rescaled to a near-neutral detail
map that the scene's own paints tint), their OpenGL normal map and their roughness variation are kept, resized to 512 px
(the KTX2 twin; the WebP twin 256 px). The other tiles are original procedural art (MIT). Retrieved 2026-12-09.

| Surface (class) | Material | Author / site | Licence |
|---|---|---|---|
| plaster walls, cement roofs (1) | [plaster_grey_04](https://polyhaven.com/a/plaster_grey_04) | Poly Haven | CC0 1.0 |
| sidewalk paving (7) | [hexagonal_concrete_paving](https://polyhaven.com/a/hexagonal_concrete_paving) | Poly Haven | CC0 1.0 |
| grass (15) | [Grass004](https://ambientcg.com/view?id=Grass004) | ambientCG (Lennart Demes) | CC0 1.0 |
| asphalt (16) | [asphalt_04](https://polyhaven.com/a/asphalt_04) | Poly Haven | CC0 1.0 |
| bare soil (17) | [park_dirt](https://polyhaven.com/a/park_dirt) | Poly Haven | CC0 1.0 |
| roof tiles, ngói tây (18) | [clay_roof_tiles_03](https://polyhaven.com/a/clay_roof_tiles_03) | Poly Haven | CC0 1.0 |
| tôn roof sheet (19) | [box_profile_metal_sheet](https://polyhaven.com/a/box_profile_metal_sheet) | Poly Haven | CC0 1.0 |
| stone slabs: the square's ground, kerbs (20) | [granite_tile_04](https://polyhaven.com/a/granite_tile_04) | Poly Haven | CC0 1.0 |

### OpenGeoWorld algorithms & CC0 facade/roof materials

Parts of the 3D geometry, terrain, building-height/density estimation, tethered drone camera, and seamless facade/flat-roof micro-detail textures adapt algorithms or CC0/MIT assets from [OpenGeoWorld](https://github.com/perezjoan/opengeoworld) (Joan Perez / Urban Geo Analytics, [MIT](https://github.com/perezjoan/opengeoworld/blob/main/LICENSE)):

| Files | Source | Licence | Licence text |
|---|---|---|---|
| `web/js/ext/game/roofs.js` | [OpenGeoWorld](https://github.com/perezjoan/opengeoworld) (`apps/web/src/roofs.js`), Joan Perez | MIT | [LICENSE](https://github.com/perezjoan/opengeoworld/blob/main/LICENSE) |
| `web/js/ext/game/world/bridges.js`, `web/js/ext/game/world/terrain_mesh.js` | [OpenGeoWorld](https://github.com/perezjoan/opengeoworld) (`apps/web/src/mesh.js`, `apps/web/src/roads.js`), Joan Perez | MIT | [LICENSE](https://github.com/perezjoan/opengeoworld/blob/main/LICENSE) |
| `pipeline/build/game_ghsl.py`, `web/js/ext/game/heights.js`, `web/js/ext/game/density.js` | [OpenGeoWorld](https://github.com/perezjoan/opengeoworld) (`apps/web/src/mesh.js`, `apps/web/src/app.js`, `apps/web/src/traffic.js`), Joan Perez | MIT | [LICENSE](https://github.com/perezjoan/opengeoworld/blob/main/LICENSE) |
| `web/js/ext/game/drone.js` | [OpenGeoWorld](https://github.com/perezjoan/opengeoworld) (`apps/world/src/lib/drone.ts`), Joan Perez | MIT | [LICENSE](https://github.com/perezjoan/opengeoworld/blob/main/LICENSE) |
| `facade_wall` (`web/assets/game/tex/facade_wall_*.{webp,ktx2}`) | [OpenGeoWorld](https://github.com/perezjoan/opengeoworld) (`apps/web/assets/facades/{render-sea-1a,concrete-sea-1,house-render-sea-1}.jpg`), Urban Geo Analytics | CC0 1.0 / MIT | [LICENSE](https://github.com/perezjoan/opengeoworld/blob/main/LICENSE) |
| `roof_flat` (`web/assets/game/tex/roof_flat_*.{webp,ktx2}`) | [OpenGeoWorld](https://github.com/perezjoan/opengeoworld) (`apps/web/assets/facades/roof-flat.jpg`), Urban Geo Analytics | CC0 1.0 / MIT | [LICENSE](https://github.com/perezjoan/opengeoworld/blob/main/LICENSE) |

The CyberSkill name and logo (`web/img/brand/`) and the donation QR code (`web/assets/donate-momo.png`) identify the
studio and the author of the live site; a fork that runs its own site should replace them.

## Build and development tools (not shipped)

Fetched at build or run time, not stored here: [esbuild](https://esbuild.github.io/) 0.28.2 (MIT, `tools/build.py`),
the Python packages in `pyproject.toml` / `uv.lock` (numpy, rasterio, openpyxl, h3, and their dependencies, each under
its own licence), Playwright for the QA scripts, Wrangler for the Worker, and Blender for the asset scripts.

Stored locally for offline Blender tooling and agent workflows (not shipped to browsers):

- **Scenario Blender Expert Skills** (`.agents/skills/scenario-blender-*`, 14 offline Blender 5.x skills and
  `bx_audit.py` / `bx_review.py` / `bx_rig.py` helpers) from
  [scenario-labs/skills](https://github.com/scenario-labs/skills) at commit `65cdc363ac004173c644c0758265946c1fcdef22`
  — MIT Licence ([.agents/skills/scenario-blender-expert/LICENSE](.agents/skills/scenario-blender-expert/LICENSE)).
- **Infinigen** ([princeton-vl/infinigen](https://github.com/princeton-vl/infinigen)) — BSD 3-Clause Licence; used strictly
  as an algorithmic reference (`src/infinigen/assets/objects/trees/tree.py`) for Murray/pipe-model radius tapering and
  multi-order tree branching in `tools/blender/vnkit_c_foliage.py` (no Infinigen runtime code or assets are shipped).
- **CyberSkill Design System** (`web/dev/vendor/cyberskill-design/`, compiled `styles.css` and self-hosted fonts from `@cyberskill/design@3.4.0`) — CyberSkill, used strictly for the local dev asset manager (`web/dev/assets.html`; `web/dev/` is excluded from `tools/build.py` and never shipped to production). See [web/dev/vendor/cyberskill-design/LICENSE](web/dev/vendor/cyberskill-design/LICENSE) and [web/dev/vendor/cyberskill-design/THIRD-PARTY-NOTICES.md](web/dev/vendor/cyberskill-design/THIRD-PARTY-NOTICES.md).

## Data

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL 1.0), Wikipedia (CC BY-SA 4.0),
Wikidata (CC0), Wikimedia Commons (per file), Vietnam's National Statistics Office and the other publishers listed in
[LICENSE-DATA.md](LICENSE-DATA.md) and in the app under **Số liệu › Nguồn**.
The role-play street tiles also hold building footprints from Microsoft Global ML Building Footprints (CDLA Permissive
2.0) and Google Open Buildings v3 (CC BY 4.0 or ODbL 1.0 at the user's option; used under ODbL here, together with
OpenStreetMap), and heights from GHS-BUILT-H R2023A (European Commission JRC, CC BY 4.0).
Ground and street heights inside the role-play towns (`web/data/game/heights/`): [FABDEM V1-2](https://data.bris.ac.uk/data/dataset/s5hqmjcdj8yo2ibzi9b4ew3sn)
© University of Bristol (Hawker et al. 2022), CC BY-NC-SA 4.0: non-commercial use only, adaptations share alike. It is
derived from Copernicus DEM GLO-30, which also shapes the outer 200 m of each square. Under CC BY-NC-SA 4.0 are
`web/data/game/heights/<town>.json` and `web/data/game/heights/index.json`, and no other file: no FABDEM value is written
into the town scenes, the street tiles or any other OpenStreetMap-derived file; the game joins them when it loads.
Traffic sign data: [Mapillary](https://www.mapillary.com) (derived traffic-sign positions and types via the Mapillary Map
Features API; no Mapillary photos or raw vector tiles), published nationwide as a separate downloadable ODbL 1.0
GeoJSON layer (`web/data/game/mapillary-signs.json` index + spatial shards `web/data/game/mapillary-signs/*.geojson.gz`)
under Mapillary's OpenStreetMap compatibility guidance and displayed alongside OpenStreetMap data.
Road surface: [Mapillary](https://www.mapillary.com) (derived positions of covers, kerb inlets, crossings, stop lines and lane arrows
from the map feature tiles; no photos), `web/data/game/road-surface/`, shown with the Mapillary logo and link (Terms of Use, Section 11).
