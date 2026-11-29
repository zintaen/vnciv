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

No third-party meshes, motion data or textures are used. The role-play kit (`web/assets/game/*.glb.gz`), the rigged
characters and drivable vehicles, and the PBR textures (`web/assets/game/tex/`) are original, made in code by
`tools/blender/*.py` and `tools/game_textures.py`, and are covered by the repository's MIT licence; see
[ASSETS.md](web/assets/game/ASSETS.md) and [CHARS.md](web/assets/game/chars/CHARS.md). The 2D map art and sprites are
drawn in code or rendered from those models. A future CC0 or CC BY asset gets a row in ASSETS.md and its licence text in
[web/assets/game/LICENSES/](web/assets/game/LICENSES/README.txt).

The CyberSkill name and logo (`web/img/brand/`) and the donation QR code (`web/assets/donate-momo.png`) identify the
studio and the author of the live site; a fork that runs its own site should replace them.

## Build and development tools (not shipped)

Fetched at build or run time, not stored here: [esbuild](https://esbuild.github.io/) 0.28.2 (MIT, `tools/build.py`),
the Python packages in `pyproject.toml` / `uv.lock` (numpy, rasterio, openpyxl, h3, and their dependencies, each under
its own licence), Playwright for the QA scripts, Wrangler for the Worker, and Blender for the asset scripts.

## Data

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL 1.0), Wikipedia (CC BY-SA 4.0),
Wikidata (CC0), Wikimedia Commons (per file), Vietnam's National Statistics Office and the other publishers listed in
[LICENSE-DATA.md](LICENSE-DATA.md) and in the app under **Số liệu › Nguồn**.
