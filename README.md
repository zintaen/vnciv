# vnciv: a living atlas of Vietnam, built from real data

<p><a href="https://cyberskill.world/?utm_source=atlasvn&utm_medium=referral&utm_campaign=readme"><img src="web/img/brand/cyberskill-logo-primary.svg" alt="CyberSkill" width="40" height="40" align="left"></a>
<b>Built by <a href="https://cyberskill.world/?utm_source=atlasvn&utm_medium=referral&utm_campaign=readme">CyberSkill</a></b>, a software studio in Ho Chi Minh City
(web apps, mobile apps, internal systems). Live at <a href="https://atlasvn.online">atlasvn.online</a>.</p>

> **Tiếng Việt.** Atlas Việt Nam là bản đồ sống động về Việt Nam, dựng hoàn toàn từ dữ liệu mở: số liệu thống kê của
> 34 tỉnh, thành (2025), địa hình, văn hóa, lịch sử, thiên tai và đời sống từng vùng. Chế độ **Nhập vai** cho bạn
> tự du lịch qua các thành phố 3D dựng từ cùng nguồn dữ liệu. Giao diện mặc định bằng tiếng Việt. Mã nguồn mở (MIT);
> mọi con số đều dẫn về nguồn công khai trong **Số liệu › Nguồn**. Mời bạn góp ý và đóng góp.

**Live:** https://atlasvn.online/ (https://zintaen.github.io/vnciv/ redirects there)

![The atlas: Vietnam's 34 provinces, cities and the Hoàng Sa and Trường Sa archipelagos](web/og-image.png)

vnciv is a browser atlas of the **real** Vietnam with two ways in:

- **The 2D atlas**: an illustrated map drawn on the real boundaries (the 34 provinces of 2025 and their 3,321 communes and
  wards), with themes, layers and journeys, showing the present (the latest data). Every number traces back to a public source.
- **Nhập vai (role-play)**: a self-guided 3D trip across Vietnam: walk or ride through scenes built from the same open
  data, travel between them, meet generated locals and learn about the places on the way.

**Hoàng Sa, Trường Sa là của Việt Nam.** Both archipelagos are drawn with their islands (Hoàng Sa under Đà Nẵng,
Trường Sa under Khánh Hòa), named on the map with the slogan in the sea between them.

It began as a fork of [usaciv](https://karpathy.ai/usaciv/) by Andrej Karpathy (MIT). The browser engine (plain ES
modules and Canvas 2D, no framework, no build step to run it) was kept; the hex look was dropped for a seamless,
illustrated base on real boundaries, and a new data pipeline feeds it Vietnam's data.

## Features

| | |
|---|---|
| **Themes** | 62 lenses (data themes: population, economy, labour, education, health, environment, ethnic groups, climate…) on provinces, former provinces and communes |
| **Layers** | Roads, railways, ports, airports, power plants, relics and heritage, everyday places, wildlife, regional life, sea-level rise, a detailed H3 grid |
| **Now** | The latest figure of every theme, live weather, air quality, quakes and storms, day–night, the lunar calendar and the season (Mùa nào đi đâu) |
| **Journeys** | Present-day films over the map (Hành trình: a flight over Vietnam, the Mekong, the sea, the Central Highlands, the rice year, Tết) that end in the role-play mode, a guide and search |
| **Living map** | Sea, rivers, clouds, traffic, day–night shading (illustrative; the **Effects** switch, or the system's reduced-motion setting, stills it) |
| **Role-play** | 65 3D scenes across all provinces & archipelagos, drivable roads & vehicles, living-world NPCs, combat/115 EMS/police pursuit; for one player (playing together and chat are switched off: `web/js/ext/game/online.js`) |
| **Share** | Every view is a link; share pictures, short videos and an `<iframe>` embed (**Thêm → Chia sẻ → Nhúng**, or `?embed=1`) |
| **Languages** | Vietnamese (default) and English (the language item of the ⋯ menu, or `?lang=en`) |

**Docs:** [docs/README.md](docs/README.md) indexes the architecture, roadmap, decision log, contributing rules and data contracts.

## Quick start

You need [git](https://git-scm.com/) and [uv](https://docs.astral.sh/uv/) (it installs Python 3.12+ and the
dependencies on first run). The built data (`web/data/`) is in the repository, so serving needs no downloads:

```bash
git clone --filter=blob:none https://github.com/zintaen/vnciv.git && cd vnciv   # about 70 MB; without the filter 420 MB
uv run python -m pipeline serve                 # open http://127.0.0.1:8765
```

## HQ: one page for the people and agents who make it

`python3 -m pipeline start` opens HQ, a page on this computer only, with three parts: **Công việc** (tasks, questions, talk with the agent),
**Tài nguyên** (every model and street: look, mark, try, change) and **Quy luật** (the game's rules and numbers, read from its files each
time: `pipeline/wiki.py`). One server (`pipeline/talk.py`), one address; `#12`, `#m/veh=honda_vision` and `#q/walk-speed` lead to one thing.

Who may write (docs/agents/RULES.md), as GitHub knows who is logged in, checked by the server at every request (`pipeline/devapi.py` `level`,
`tests/test_hq_parts.py`): the owner everything; main developers (write access on GitHub) everything
but four things that stay the owner's: the mark "Đạt" on a model, the yes to a measured street in Tài nguyên, the working rules, and releases. In
"Bài gửi" main developers accept contributions beside the owner (the owner's decision, HQ 255), of two folders only: `web/data/game/measured/` and
`tools/blender/recipes/`; what is accepted goes public with the owner's next release. Everybody
else looks at everything and writes only what BUILD needs (take a model, point at faults, hand in), then sends a pull request. This keeps
people from mistakes on their own computer. The lock against strangers is GitHub: branch protection, CODEOWNERS and `pipeline/rights.py` in CI.

The part Tài nguyên is the Asset Studio, also at `/dev/assets.html` of `pipeline serve`: every entity of the catalog with
its 2D sprite and 3D model, previewable and editable (`pipeline/devapi.py`). What is set by hand there
goes into files of its own (`web/assets/game/edits.json`, `web/assets/game/vehicles/edits.json`), wins over the generated values and
is never overwritten by a rebuild; marks by eye are in `data/entity-review.json`. Add `?sandbox=1` to try without saving. It is a
developer tool on 127.0.0.1 only; `web/dev` is never built into the site.

Checks (the same ones CI runs before a deploy; tests that need `data/raw` skip on a fresh clone):

```bash
uv run python -m unittest discover -s tests     # data and contract tests
node tools/i18n/check_dups.mjs                  # Node 22+: the Vietnamese dictionaries agree
python3 tools/i18n/gen.py                       # regenerate the data dictionary; must end "untranslated 0"
```

Rebuilding the data from its sources (the first run downloads about 550 MB into `data/raw/`):

```bash
uv run python -m pipeline all                   # download, then build web/data/*.json
uv run python -m pipeline build lenses          # rebuild one step (order: pipeline/build/__init__.py)
uv run python -m pipeline refresh --check       # which sources have a newer release
```

[docs/DATA_REFRESH.md](docs/DATA_REFRESH.md) lists each source's release schedule and its `pipeline refresh` command.
`web/` is a self-contained static site; the production build is `python3 tools/build.py dist`. The role-play accounts,
presence and parties are a Cloudflare Worker (`worker/`, configured in `wrangler.jsonc`); without it the mode still
runs as a guest.

## Project layout

| Path | What it holds |
|---|---|
| `pipeline/` | Python data pipeline: `sources*.py` register every source, `build/` turns downloads into `web/data/` |
| `data/stats/` | Tidy CSVs parsed from NSO publications (committed; `data/raw/` and `data/interim/` are download caches, gitignored) |
| `web/` | The site: `index.html`, `js/` (`app/`, `ui/`, `render/`, `ext/<feature>/`, `i18n/`, `vendor/`), `data/`, `assets/game/`, `fonts/` |
| `worker/` | Cloudflare Worker for the role-play mode: accounts (`auth.js`), presence, parties, progress |
| `supabase/` | Edge Functions and SQL for the contact form, anonymous telemetry and the weather upload |
| `tools/` | Build, QA and screenshot scripts, i18n generators, Blender asset scripts (`tools/blender/`) |
| `tests/` | `unittest` suites; JavaScript modules have `*.test.mjs` beside them |
| `docs/` | Architecture, roadmap, decisions, contributing rules, data contracts |

<details>
<summary><b>How Vietnam maps onto the engine</b> (the data model inherited from usaciv)</summary>

| Concept | Vietnam |
|---|---|
| States | The **34 provinces** of 1 July 2025 (Resolution 202/2025/QH15), drawn as unions of the former provinces |
| Counties (the Explorer's finest level) | The **63 former provinces**: Vietnam's statistics are still published for them |
| Cities | The **63 seats** of the former provinces; each stands for its whole former province, as a metro does |
| Hexes | 5 km radius (~65 km²), Albers equal-area; 1 map unit = 0.2 km. The analysis grid behind the map (yields, districts, typhoon exposure); since the seamless base it is no longer drawn as hexes |
| Food | Paddy rice harvested (tonnes) |
| Production | Employed workers |
| Gold | GRDP 2025, in US dollars at the World Bank 2024 rate (the 2025 rate is not yet published) |
| Science | University students |
| Culture | Travel and tour turnover |
| Districts | Location quotients of students, retail, FDI and tourism per resident, plus mapped sites (ports, airports, heritage, power) |
| Citizens | Urban/rural, formal/informal jobs, trained/untrained workers, poor/not-poor households |
| Disasters | Typhoons (IBTrACS best tracks within 100 km since 1980; the 2025–2026 seasons are still provisional in IBTrACS) |
| Military | People's Army sites mapped in OpenStreetMap (forts sized by mapped area; ranges as restricted ground) |
| Trade routes | The 28 domestic air routes flown by at least 3 airlines (airlines-and-destinations tables of the English and Vietnamese Wikipedia airport articles, November 2026) |
| Wonders | UNESCO World Heritage sites, national parks, the national and regional universities, landmarks |
| Place names | The Hoàng Sa and Trường Sa islands (Wikidata), well-known coastal islands and towns (GeoNames) |
| Communes layer | The 3,321 communes, wards and special zones of the two-tier local government (1 July 2025), with their current types from the NSO register (28 Nov 2026: 2,599 communes, 709 wards, 13 special zones) |
| Ports | The 34 seaports of Quyết định 804/QĐ-TTg (2022) with their official class (special, I, II, III); no tonnage is published |
| Relics layer | The 150 special national relics (di tích quốc gia đặc biệt) of the Vietnamese Wikipedia list, placed where coordinates are known |

</details>

## Data and licences

- **Code**: MIT, see [LICENSE](LICENSE).
- **Data**: each dataset keeps its publisher's terms; [LICENSE-DATA.md](LICENSE-DATA.md) says which applies to which
  file, and the site lists every source under **Số liệu › Nguồn** (Data › Sources; `web/data/sources.json`).
- **Attribution**: map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0 (files
  derived from it stay ODbL); text and lists from Wikipedia, CC BY-SA 4.0; images from Wikimedia Commons under their
  stated licences, with author and licence shown; Wikidata, CC0. Statistics from Vietnam's National Statistics Office
  (NSO) are official figures reused with attribution. Other sources (WorldPop, ESA WorldCover, GeoNames, NOAA, Natural
  Earth, OCHA, GBIF and more) are credited in LICENSE-DATA.md and in the app.
- **Third-party code, fonts and assets**: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Reading the map honestly: a city stands for its whole former province; every figure carries its year; gaps stay gaps
(missing data is said, never filled in); animations such as traffic and night lights are illustrative, not
measurements; selections (wonders, districts, badges) follow rules published in the data files.

## Contributing

**Dựng một con phố, một khu hay một mẫu vật cùng trợ lý AI**, không cần biết lập trình: xem [docs/BUILD_GUIDE.md](docs/BUILD_GUIDE.md)
(tiếng Việt trước, English below). Build a street, an area or a model with an AI agent: clone, open the agent there, type `START`.
Main developers (người phát triển chính): [docs/MAINTAINER_GUIDE.md](docs/MAINTAINER_GUIDE.md).

Issues and pull requests are welcome. Read [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) first: every number must come
from a downloaded, registered source, and new features live in their own files. The docs index is
[docs/README.md](docs/README.md). Please follow the [Code of Conduct](.github/CODE_OF_CONDUCT.md); report security
issues privately as described in [SECURITY.md](.github/SECURITY.md). What the site and the role-play accounts store:
[PRIVACY.md](PRIVACY.md). Changes: [CHANGELOG.md](CHANGELOG.md).

## Support

The site is free, ad-free and open source. If you'd like to buy the author a coffee: in Vietnam, scan the MoMo / VietQR
code in the site's ⋯ › Support the author dialog; from abroad, use [Buy Me a Coffee](https://buymeacoffee.com/cyberskill).

## Credits

- [usaciv](https://karpathy.ai/usaciv/) by Andrej Karpathy (MIT): the original engine this project grew from.
- [three.js](https://threejs.org/) r187 (MIT) for the role-play mode, with ktx-parse and zstddec (MIT) and the Basis
  Universal transcoder (Apache-2.0).
- Fonts: Be Vietnam Pro and Lora (as "AtlasVN Serif"), SIL Open Font License 1.1.
- 3D models, characters and textures are made for this project, most of them in code ([web/assets/game/ASSETS.md](web/assets/game/ASSETS.md));
  the vehicles, 29 animals, two boats, a stall and the people's faces with the help of AI models ([which, and their terms](THIRD_PARTY_NOTICES.md#models-made-with-the-help-of-ai-models)).
- All the open-data publishers and the OpenStreetMap, Wikipedia and Wikidata communities whose work this atlas is built on.
