# Data licences

The code in this repository is MIT ([LICENSE](LICENSE)). The data files in `web/data/` are not all MIT: each one is
built from public sources, and it keeps their terms. The licence of every file, with its sources and the attribution
to show, is in [`web/data/data-licences.json`](web/data/data-licences.json). The app shows the same information in
📊 Số liệu → Tải về.

## How a file's licence is worked out

`pipeline/licences.py` reads the sources each file names (registry ids from `pipeline/sources*.py`) and sorts each
source's licence into one of these classes:

| Class | Licence | What reuse requires |
|---|---|---|
| `pd` | Public domain / CC0: [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (also Vietnamese legal texts, U.S. Government works) | Nothing (a credit is welcome) |
| `own` | Original to this repository: [MIT](https://opensource.org/license/mit) (the sprite atlases, the source catalogue) | Keep the MIT notice |
| `by` | Attribution: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) or similar (also official statistics and cited facts reused with attribution) | Credit the sources |
| `per-item` | Each item names its own free licence ([Commons licensing](https://commons.wikimedia.org/wiki/Commons:Licensing)), e.g. photos | Credit each item's author and licence |
| `odbl` | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/): anything derived from OpenStreetMap | "© OpenStreetMap contributors"; a derived database stays ODbL (share-alike) |
| `by-sa` | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/): anything containing Wikipedia text | Credit; adaptations stay CC BY-SA (share-alike) |
| `nc` | [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) (e.g. Global Fishing Watch) | Credit; **non-commercial use only** |
| `nc-sa` | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/): FABDEM (the true heights inside the towns, `web/data/game/heights/`; the country's fine ground and the roads' heights, the tile archives `vnciv_fine_<sha>.pmtiles` and `vnciv_road_heights_<sha>.pmtiles`, listed under `archives`) | Credit; **non-commercial use only**; adaptations stay CC BY-NC-SA. Kept in files of its own, never inside the OpenStreetMap-derived ones |

The rule: **the strongest obligation wins.** A file carries every share-alike or non-commercial licence among its
sources; if it has none, the strongest of the rest (attribution over public domain).

Two combinations cannot be resolved into one licence and are reported in the file's entry (`conflicts`):

- `odbl+by-sa`: ODbL and CC BY-SA are both share-alike and not compatible with each other. Such a file is a collection:
  its OpenStreetMap-derived parts stay under ODbL, its Wikipedia-derived text under CC BY-SA.
- `nc+share-alike`: a file with CC BY-NC data may be reused as a whole only non-commercially; the share-alike parts
  keep their own terms.

A source offered under two licences counts under the one this project chose, named in its registry entry: Google Open
Buildings v3 (CC BY 4.0 or ODbL 1.0) is used under ODbL, with the OpenStreetMap data it fills in around (the role-play
street tiles).

Derived traffic-sign metadata from Mapillary (`mapillary_points`: positions and sign types detected via the Mapillary
Map Features API; no Mapillary photos or raw vector tiles) is published as a separate, publicly downloadable
[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) GeoJSON layer across Vietnam
(`web/data/game/mapillary-signs.json` index + spatial shards `web/data/game/mapillary-signs/*.geojson.gz`, also linked
in 📊 Số liệu → Tải về) under Mapillary's OpenStreetMap compatibility guidance and displayed alongside OpenStreetMap data.
Attribution: `"Traffic sign data: Mapillary"` with the visible Mapillary logo linked to
[mapillary.com](https://www.mapillary.com) (Section 11 of Mapillary Terms of Use), kept separate from
`"© OpenStreetMap contributors"`. The ODbL guidance covers derived sign data only, not Mapillary photos or tiles.

The covers, kerb inlets, crossings, stop lines and lane arrows of the role-play streets (`web/data/game/road-surface/`) are positions
read off Mapillary's map feature tiles in the same way, with the same logo and link: Section 11 of the Terms of Use allows data
Mapillary extracts from street-level images in an application when the Mapillary logo is shown and linked to its homepage. They are
published as open files under ODbL 1.0.

## Attribution

Show the `attribution` of each file you reuse (the publishers of its sources; "© OpenStreetMap contributors" for
OpenStreetMap). Every source, with its homepage, licence and download date, is listed in `web/data/sources.json` and in
📊 Số liệu → Nguồn.

## For contributors

A new data file names its sources under a `sources` key (a list or a dict of lists of registry ids), or states its own
`license`. `tests/test_licence.py` fails when a file in `web/data/` has no resolvable licence, when a registry licence
fits no class, or when `data-licences.json` is stale (`python -m pipeline.licences` refreshes it; the `catalog` builder
writes it too).
