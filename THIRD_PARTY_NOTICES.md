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

## Fonts (`web/fonts/`)

| Files | Font | Licence | Licence text |
|---|---|---|---|
| `be-vietnam-pro-400.woff2`, `be-vietnam-pro-600.woff2` | Be Vietnam Pro, The Be Vietnam Pro Project Authors | SIL OFL 1.1 | [BeVietnamPro-OFL.txt](web/fonts/BeVietnamPro-OFL.txt) |
| `atlasvn-serif-400-700.woff2` | Lora, The Lora Project Authors; a subset renamed "AtlasVN Serif" because "Lora" is a Reserved Font Name | SIL OFL 1.1 | [Lora-OFL.txt](web/fonts/Lora-OFL.txt) |

How the subsets were made: [FONTS.txt](web/fonts/FONTS.txt).

## 3D models, characters, textures and art

No third-party meshes or motion data are used. The only third-party textures are the CC0 ground materials below (also the source of the city's `asphalt_*` and `grass_*` detail maps in `web/assets/game/tex/`, made by `tools/game_textures.py --cc0`). The role-play kit (`web/assets/game/*.glb.gz`), the rigged
characters and drivable vehicles, and the PBR textures (`web/assets/game/tex/`) are original, made in code by
`tools/blender/*.py` and `tools/game_textures.py`, and are covered by the repository's MIT licence; see
[ASSETS.md](web/assets/game/ASSETS.md) and [CHARS.md](web/assets/game/chars/CHARS.md). The 2D map art and sprites are
drawn in code or rendered from those models. A future CC0 or CC BY asset gets a row in ASSETS.md and its licence text in
[web/assets/game/LICENSES/](web/assets/game/LICENSES/README.txt).

### CC0 ground materials (`web/assets/game/tex/ground/`)

The role-play country ground's PBR layers (stream real3) are photo-scanned materials released under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (no attribution required, credited anyway). They are
resized to 512 and 256 px, tinted where `web/data/game/ground.json` says so (red basalt, leaf litter), packed into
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

The CyberSkill name and logo (`web/img/brand/`) and the donation QR code (`web/assets/donate-momo.png`) identify the
studio and the author of the live site; a fork that runs its own site should replace them.

## Sounds (`web/assets/game/sounds/`)

18 ambient recordings are from [Freesound](https://freesound.org/), each released under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (checked per item; no attribution required, credited
anyway). They are cut, loudness-normalised and re-encoded (`.ogg` Opus, `.m4a` AAC); the rest are synthesised in code.
Per-item details and retrieval dates: [SOUNDS.md](web/assets/game/sounds/SOUNDS.md).

| Sound | Recording | Licence |
|---|---|---|
| `traffic` | [HCMC_traffic.WAV](https://freesound.org/people/polymorpheva/sounds/666730/) by polymorpheva | CC0 1.0 |
| `motor` | [XSR700 tickover loop.wav](https://freesound.org/people/richwise/sounds/432304/) by richwise | CC0 1.0 |
| `rain` | [Rain Loop 1](https://freesound.org/people/richwise/sounds/584945/) by richwise | CC0 1.0 |
| `wind` | [Short Wind Loop](https://freesound.org/people/craigsmith/sounds/817190/) by craigsmith | CC0 1.0 |
| `waves` | [Waves at Punggol Beach](https://freesound.org/people/madamdata/sounds/709210/) by madamdata | CC0 1.0 |
| `river` | [Mountain River 001.wav](https://freesound.org/people/Auxide_Audio/sounds/588179/) by Auxide_Audio | CC0 1.0 |
| `insects` | [Suburb Crickets at Night](https://freesound.org/people/PhilllChabbb/sounds/244177/) by PhilllChabbb | CC0 1.0 |
| `boat` | [Boat 2.WAV](https://freesound.org/people/Sandermotions/sounds/328616/) by Sandermotions | CC0 1.0 |
| `rail` | [Riding a Train](https://freesound.org/people/Ultra-Edward/sounds/825570/) by Ultra-Edward | CC0 1.0 |
| `horn` | [Car horn beep beep two beeps honk honk](https://freesound.org/people/AmishRob/sounds/423990/) by AmishRob | CC0 1.0 |
| `bell` | [1ring](https://freesound.org/people/iluppai/sounds/148849/) by iluppai | CC0 1.0 |
| `gong` | [1 gong Tibetan bowl](https://freesound.org/people/pazdalma/sounds/718293/) by pazdalma | CC0 1.0 |
| `church` | [enkhuizen catholic church.wav](https://freesound.org/people/odilonmarcenaro/sounds/120833/) by odilonmarcenaro | CC0 1.0 |
| `thunder` | [Thunder 6](https://freesound.org/people/LukaCafuka/sounds/750667/) by LukaCafuka | CC0 1.0 |
| `birds` | [california tropical birds outside in par](https://freesound.org/people/lblizzieb/sounds/734129/) by lblizzieb | CC0 1.0 |
| `frogs` | [Frogs croaking](https://freesound.org/people/Uliah/sounds/745965/) by Uliah | CC0 1.0 |
| `rooster` | [Rooster Crow 1](https://freesound.org/people/BenjaminNelan/sounds/435508/) by BenjaminNelan | CC0 1.0 |
| `train` | [Train Passing By 15 Pitch Change Deep Ru](https://freesound.org/people/FunWithSound/sounds/591883/) by FunWithSound | CC0 1.0 |

## Build and development tools (not shipped)

Fetched at build or run time, not stored here: [esbuild](https://esbuild.github.io/) 0.28.2 (MIT, `tools/build.py`),
the Python packages in `pyproject.toml` / `uv.lock` (numpy, rasterio, openpyxl, h3, and their dependencies, each under
its own licence), Playwright for the QA scripts, Wrangler for the Worker, and Blender for the asset scripts.

## Data

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL 1.0), Wikipedia (CC BY-SA 4.0),
Wikidata (CC0), Wikimedia Commons (per file), Vietnam's National Statistics Office and the other publishers listed in
[LICENSE-DATA.md](LICENSE-DATA.md) and in the app under **Số liệu › Nguồn**.
The role-play street tiles also hold building footprints from Microsoft Global ML Building Footprints (CDLA Permissive
2.0) and Google Open Buildings v3 (CC BY 4.0 or ODbL 1.0 at the user's option; used under ODbL here, together with
OpenStreetMap), and heights from GHS-BUILT-H R2023A (European Commission JRC, CC BY 4.0).
Where they are built with it, the street tiles also hold street furniture detected by Mapillary (map features: traffic
signs, street lights, poles …; no images), © Mapillary contributors, CC BY-SA 4.0, kept as its own layer.
