# Decisions

ADR-lite, newest first. Add a row when a choice between real options is made; never rewrite old rows, add a new one
that supersedes them.

| Date | Decision | Why | Consequences |
|---|---|---|---|
| 2026-12-08 | The 3D role-play matches the reference sim the owner named, 100 % in UI and behaviour; only the environment stays Vietnam's. Every 3D feature it lacks is removed, UI and code: passport and stamps, travel legs, notebook and photos, quests, party, NPC talk and culture topics, sounds, cars and orbit keys, the welcome card, cloud save, the chat's age gate, notice and report / mute / block buttons (supersedes the role-play parts of 2026-12-06's chat row and 2026-11-29's travel rule) | Owner decision: one clear game, as the reference plays | Archived in git, tag `archive/game3d-extras-2026-12`; data pipelines, web/data/game and the Worker (endpoints, D1, migrations) stay: the 2D notebook and the Worker use them; the Worker's chat age gate still refuses accounts without `chat_age_at` until the owner deploys a change |
| 2026-12-06 | Tag between two signed-in players: 🏃 in the chat panel challenges the nearest within 30 m; the challenger chases first; a touch passes "it"; 90 s, whoever is not "it" wins | Owner's reference-sim wave 1 (a key challenges a nearby player) | Server-checked distances, nothing stored; blocks apply |
| 2026-12-06 | Free-text chat in the role-play for signed-in players (supersedes "no free chat" of 2026-11-29): room-wide or within 30 m, rate limits per account, VI + EN word mask, no links, mute / block / report, D1 bans; lines relayed, only reported ones kept 72 h | Players asked to talk; presets were too limiting | Emote buttons and preset greetings removed from the page; see ARCHITECTURE › Privacy |
| 2026-11-30 | The atlas shows the present: the year bar, yearly series, history events and replays, historical boundaries, the fast-forward and the history journeys are removed (archived in git, tag `archive/history-2026-11`) | Focus 2D and 3D on the latest data; the history paths cost payload and UI | Lenses show their latest value; 🎬 keeps present-day journeys; old `year=`, `story=`, `journey=`, `borders=` links open the map at now; former.json stays for old commune names |
| 2026-11-29 | Planning lives in `docs/` (README, ARCHITECTURE, ROADMAP, DECISIONS, CONTRIBUTING); no loose spec files | Specs in session scratch folders got lost; the repo is public | Phase specs fold into these docs; no personal data, transcripts or agent prompts in the repo |
| 2026-11-29 | UI budget is a hard rule: top bar 4, phone row 5, no new floating panels, every feature names its home, contextual reveal, default clean | New features kept adding buttons and overlapping cards | Merges that add a button or panel are rejected; personal features go into one "📔 Sổ tay của tôi" |
| 2026-11-29 | Cut grandparent mode, family migration route, day-by-day trip scoring | Low value for the cost | Not built |
| 2026-11-29 | Personal data stays on-device (journal, memory map, own photos with EXIF) | Privacy; the server needs none of it | No sync across devices |
| 2026-11-29 | Phase X (15 items) runs after the world core, in dependency order | Most items need one clock, one place registry, one road graph | See ROADMAP for each item's dependency |
| 2026-11-29 | World core: one road graph, one sim, one clock, one place registry; 2D and 3D are two views of one world | 2D and 3D had separate roads, sims, clocks, places and 4 copies of rng helpers; things drove through each other | Pure node-tested modules in `web/js/core/`; game files split by concern; phase S folded in |
| 2026-11-29 | One git worktree and branch per stream (`.worktrees/<name>`, `wt/<name>`); merge one at a time; full regress only at merge; clean-clone CI before push | Parallel streams in one tree collided and a crash left mixed uncommitted work | Streams never push; the merger owns integration |
| 2026-11-29 | Audit loop paused until the owner resumes it (overrides "resume after world core") | Focus on feature phases | No automatic audit rounds; stop rule still applies when resumed |
| 2026-11-29 | Audit stop rule: a round may end the loop with no high/medium bugs and < 5 low | Rounds otherwise never end | See CONTRIBUTING › Audits |
| 2026-11-29 | Global Fishing Watch effort (CC BY-NC) kept, labelled non-commercial | Valuable, no open alternative | Drop it if the site ever becomes commercial |
| 2026-11-29 | AI "Hỏi thêm" stays off | No provider/budget chosen | `/api/ask` returns 503; built behind a flag |
| 2026-11-29 | South Vietnam 1954–75 provinces kept as is with a note; OSM schools/hospitals in the commune card kept with "per OSM" | Best available sources, caveats stated | Notes shown in the UI |
| 2026-11-29 | Dependabot PRs reviewed and merged one at a time | Keep CI green | |
| 2026-11-29 | Cloudflare Web Analytics not enabled | Not needed now | Anonymous own telemetry only |
| 2026-11-29 | Real OSM road network (all open sources) + traffic signs per QCVN 41 drawn in-house; rule-derived signs only where the rule is law, else labelled illustrative | Roads must be as close to reality as open data allows | Tag-coverage report first; untagged roads use class rules, marked illustrative |
| 2026-11-29 | Motorbikes banned on expressways in the game, citing Law 36/2024/QH15 Art. 25(3) | Follow real traffic law | Driving uses national roads for motorbikes |
| 2026-11-29 | Phase N (living data) data-first, new files only; no IUCN range polygons, AIS, Street View or eBird | Licences forbid reuse | Map wiring waits for the seamless base and the core; keys registered by the owner |
| 2026-11-29 | Role-play vision: self-guided cultural travel; no violence; original look; drive in cities and between provinces with fast-forward; NPC dialogue data-driven now, AI later | The product's purpose | Competition/leaderboards secondary; travel journal core |
| 2026-11-29 | No teleport | Travel is the experience | Walk, drive, real travel legs; links suggest routes only |
| 2026-11-29 | Drop the hex look; draw real boundaries (34 provinces, 63 former, communes) on a seamless illustrated base | Hexes read as a game board, not an atlas | Lenses as choropleths on polygons; H3 grid as a smooth heatmap; hit-testing on polygons |
| 2026-11-29 | Phase J: merge Fly over + Stories + Historical boundaries into 🎬 Hành trình; remove Measure & range and the 3D view; merge Almanac + national report + compare into 📊 Số liệu; 4-button top bar | Overlapping features, rarely used tools | Old deep links redirect or are ignored |
| 2026-11-29 | Wildlife from GBIF CC0/CC BY only; sensitive species generalised to region; max zoom ~5 m/px | Licences; protect traded species | No precise points for sensitive species |
| 2026-11-29 | CC0 3D assets and in-house Blender models allowed for the role-play; each licence recorded | Code-only art looked like cubes | Asset manifest with source + licence; nothing that recreates an existing game's look |
| 2026-11-29 | Role-play backend on Cloudflare (Workers + Durable Objects + D1); login = email + self-set 6-digit PIN, email only for resets; no free chat; age/gender never server-side | Low cost, same origin; minimal personal data | See ARCHITECTURE › Privacy |
| 2026-11-29 | Cloudflare serves atlasvn.online; GitHub Pages stays as fallback | Worker API on the same origin | Game shows "only on atlasvn.online" on Pages |
| 2026-11-29 | H3 detailed grid as PMTiles on R2 via range requests | Large data with no server | Tiles and keys never committed; small manifest in git |
| 2026-11-29 | The whole country alive at every zoom without hover; illustrative motion labelled | Life only on hover felt dead | Budget held by LOD, not by dropping features |
| 2026-11-29 | One layout manager for all floating overlays | Audit rounds 17–21 were mostly overlap bugs from fighting local guards | Overlays register with `app.layout`; one eviction rule |
| 2026-11-29 | Reduced motion is the Effects default, not a lock | Respect the setting but let users opt in | Effects start off with reduced motion; turning on runs everything |
| 2026-11-29 | Former-province seats at "now" keep banners tagged "(tỉnh cũ)" | Their figures belong to the former province | |
| 2026-11-28 | Live weather from NOAA GFS, not Open-Meteo | Open-Meteo's free tier is non-commercial | Own scheduled job every 3 h |
| 2026-11-28 | NPCs speak data-generated lines; AI later | Accuracy, cost | No invented facts in dialogue |
| 2026-11-28 | Phase F targets: "wow" within 10 s, 5 core tasks unaided, Lighthouse ≥ 95, axe 0 serious, first draw < 2 s on Fast 4G | Make quality measurable | Budgets in ARCHITECTURE |
| 2026-11-28 | Motion through one engine; cached static map never redrawn per frame; Effects switch | Smooth and cheap | 0 rAF when idle; still end state for every animation |
| 2026-11-28 | Vietnamese is the default language, English via `?lang=en` | Audience | Every string through `t()`; data strings through `tools/i18n` |
| 2026-11-28 | Fork usaciv (MIT): plain ES modules + Canvas 2D, no framework, no required build step | Small, fast, hostable anywhere | `web/` is a self-contained static site |
