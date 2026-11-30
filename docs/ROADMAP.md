# Roadmap

Status as of 2026-11-29, read from `git log origin/main` and the `wt/*` branches.

| Status | Meaning |
|---|---|
| merged | on `origin/main` (commit given) |
| in branch | committed on a `wt/<name>` branch, not merged yet |
| in tree | files exist uncommitted in the main checkout, waiting for a checkpoint merge |
| planned | agreed, not started (or started with nothing committed) |
| cut | decided against |
| unverified | claimed in notes, not confirmed in git |

## Atlas (2D)

| Item | Status | Depends on | Note |
|---|---|---|---|
| Base atlas: data pipeline, 34 provinces, lenses, timeline, communes, bilingual UI | merged `b8aa5d7`…`f0f5642` | — | Fork of usaciv (MIT) |
| Audit rounds 1–23 | merged (last: `83a55cf`) | — | Loop paused, see DECISIONS |
| Motion engine, replays (typhoons, merger, forest, sea level), day–night, tour | merged `6b78106` | — | |
| Phase D: Map panel, welcome card, search highlight, geography layers, 11 themes, living world, stories, compare | merged `e99f343` | — | |
| Phase E (follow-ups): Vietnamese hex/city art, More menu, contact form, embed, lazy lenses, telemetry, freshness check, series from 2010, historical borders | merged `7fdc45f` | — | Name "E" from audit notes |
| Phase F: intro, 15 s video, guide + Ctrl K, colour-blind palettes + table view, charts/rankings/downloads, NOAA GFS weather, PWA | merged `4912401` | — | |
| Phase G: data & compare hub, panel tabs, renames, CI production build | merged `44deced` | — | |
| Phase H: Lighthouse 99, fonts, data refresh routine, occasion stories, lively2 | merged `98d790f` | — | |
| Phase I-1: one layout manager (`app/layout.js`) | merged `a142cfb` | — | Replaced the per-overlay guards |
| Phase I-2 lively3: whole country alive (flows, land, people) | merged `a142cfb` | — | Deferred sub-items (hexlife breathing, tiny city at closest zoom) unverified |
| Phase I-3: H3 detailed grid as PMTiles on R2 | merged `a142cfb` | — | |
| Far-zoom pulses | merged `fad4837` | — | |
| Phase K: seamless base, no hex look, real boundaries | merged `8119039` | — | |
| Phase R: regional life (landscapes, architecture, markets, dishes) | merged `7e47c3b` | — | |
| Phase W: wildlife and migration, max zoom ~5 m/px | merged `7e47c3b` | — | |
| Phase V: vehicles v2 (sprites, kit pack, `transit.json`, `vehmix.json`) | merged `7e47c3b` | — | Assets/data only; wiring planned via core/sim. Official rail timetable feed: unverified |
| Phase J1: Hành trình (journeys with role-play ending, reels) | merged `589e268` | — | |
| Phase J2: IA (4-button top bar, 📊 Số liệu, measure + 3D view removed) | merged `589e268` | — | |
| N1–N4 rendering on the map (2D + 3D) | planned | N1–N4 data merged; world core | |

## Role-play (3D)

| Item | Status | Depends on | Note |
|---|---|---|---|
| G0: three dioramas (HCM, HN, Đà Nẵng), passport, travel, presence, accounts | merged `a142cfb` | — | |
| G1 + G2: miniature-diorama art, character preview, 65 scenes, travel network | merged `f4406b9` | — | |
| G1.5 + G3 + G4: Blender kit, post chain, WebGPU flag, quests/leaderboard/events, country layer | merged `92abbe9` | — | |
| G1.6 | merged `83a55cf` | — | With audit round 23 |
| G1.7 + G4b: HCM centre kit, parties, room shards, generation journeys, AI endpoint (off) | merged `71835af` | — | |
| G5a–e: rigged characters/vehicles, locals with personas, driving + traffic, seamless streaming, culture topics, journal | merged `71835af` | — | |
| AI "Hỏi thêm" enabled | planned | provider + budget decision | Endpoint returns 503 |
| Phase S (shared sim) | cut | — | Superseded by world core |
| World core: util (one rng/hash/projection) | in branch `wt/core` `d5c976f` | — | |
| World core: roads step 1, tag-coverage report | in branch `wt/core` `fbe056e` | — | |
| World core: roads (OSM graph, QCVN 41 signs, name plates) | in branch `wt/core` `ce13303` | step 1 | |
| World core: clock | in branch `wt/core` `d0281ce` | — | |
| World core: sim | in branch `wt/core` `fc1fc3e` | roads | |
| World core: places registry | in branch `wt/core` `87f7da8` | — | |
| World core: split `game/world.js`, `game/mode.js` | in branch `wt/core` `7f64434`, `4646854` | — | |
| Core follow-ups: algorithmic lunar 1900–2100, "giờ Việt Nam" label, stale-weather safe defaults | planned | — | Nothing committed yet |

## Phase X and personal ideas (each with its UI home)

| Item | Home | Status | Depends on |
|---|---|---|---|
| A1 seamless 2D→3D zoom | the zoom itself | planned | core roads/sim + split |
| A2 journey trail + album | 📔 Sổ tay | merged | core clock/places |
| A3 time machine (hour → year) | 🎬 year bar (its caption picks the scale) | merged | core clock |
| B4 "Mùa nào đi đâu" | 📊 tab | merged | N1–N4 merged |
| B5 itinerary planner + play it | 📔 Sổ tay | merged | core places |
| B6 Commons photos on place cards | 📊 + place cards | merged | — |
| B7 unified search over places | 🔍 | merged | core places |
| B8 live data on a schedule (fires, air, quakes) | no UI | planned | N1–N4 merged |
| B9 offline PWA for travellers | no UI | planned | N1–N4 merged |
| C10 interiors (pagoda, đình, market, garden house, stilt house) | 🎮 | planned | core |
| C11 seasonal activities | 🎮 | planned | core clock |
| C12 ambient sound (CC0) | 🎮 | merged | — |
| C13 group guide mode | 🎮 | planned | G4b parties, core |
| C14 street/house detail everywhere | 🎮 | in branch `wt/detail` | core roads + split |
| C15 phone memory < 250 MB, fast 4G entry | 🎮 | planned | core roads + split |
| P1 "Hôm nay ở quê bạn" | welcome card | merged | core clock |
| P2 memory map (places lived/visited, 2025 commune mapping) | 📔 Sổ tay | merged | core places |
| P3 living postcards (view-only links) | 📔 Sổ tay | merged | — |
| P4 locals remember you | 🎮 | planned | — |
| P5 own photos (EXIF on-device) | 📔 Sổ tay | in branch `wt/notebook` | — |
| Food passport | 📔 Sổ tay | in branch `wt/notebook` | — |
| Grandparent mode | — | cut | — |
| Family migration route | — | cut | — |
| Day-by-day trip scoring | — | cut | — |

## Data

| Item | Status | Depends on | Note |
|---|---|---|---|
| N1 flora & seasons (`flora.json`) | merged | — | Waits for checkpoint 2 |
| N2 nature now (fires, reefs, air, quakes, night lights) | merged | API keys for live feeds | `tools/live_nature.py` |
| N3 livelihoods (fishing effort, highland markets, craft villages) | merged | — | Fishing effort CC BY-NC, labelled |
| N4 landscapes & sacred places (`sacred*.json`) | merged | — | |
| N-sprites + nature kit pack (QCVN 41 signs, worship, crafts) | merged | — | |
| Licence declaration per file, "illustrative" badges, source-conflict display, Commons link check | planned | checkpoint 2 | |
| Sensitive-content pass, 2025 merger mapping verification | planned | checkpoint 2 | |
| Commune poverty | planned | more provinces publishing | |

## Platform

| Item | Status | Depends on | Note |
|---|---|---|---|
| CI: tests + i18n gate, esbuild build, smoke test | merged `7302c10`, `44deced` | — | |
| Cloudflare Worker serves atlasvn.online; Pages fallback | merged `7cc0b48`, `1badb15` | — | |
| Weather workflow (GFS, GFS-Wave) | merged `4912401`, `773645d` | — | |
| Dependabot action bumps | merged `d0b0064`…`ce8694c` | — | Reviewed one at a time |
| Checkpoint 1 merge (J, K, R, W, V, G1.7, G4b, G5) | merged `8119039`…`589e268` | — | |
| Checkpoint 2 merge (N1–N4, assets, photos, sound, core) | planned | — | |
| Artifact store (raw/large files in a private bucket, manifest in git, repo size test) | planned | — | Branch `wt/store` exists, no commits yet |
| Real-device performance check | planned | — | |
| Large lazy binary packs (sprites, textures, tree packs) out of git to the CDN / artifact store | planned | seams refactor | So clone size stops growing; `tests/test_repo_budget.py` BINARY_TOTAL rose to 28 MB for fix2d's mip sheets |
| Docs consolidation (this set) | in branch `wt/docs` | — | |
