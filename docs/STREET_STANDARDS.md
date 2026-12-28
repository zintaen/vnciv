# Street standards: our numbers against the published ones

Checked 28 December 2026. "Seen" says whether a player notices. "Effort": S one number, M one module, L several modules that must agree.
**Mended** rows are changed in the code together with this table. Paths without a folder are in `web/js/ext/game/world/`.
These are design rules for new works: a street measured in reality keeps its measured size, whatever this table says.

## Sources

| Key | Text | Read at |
|---|---|---|
| Q41 | QCVN 41:2024/BGTVT, signs and markings, in force | articles: [republished text](https://hethongphapluat.com/quy-chuan-ky-thuat-quoc-gia-qcvn-41-2024-bgtvt-ve-bao-hieu-duong-bo/dieu-12) (`dieu-N`); appendix G: this project's transcription of the gazette 1359–1368 of 19/12/2024 (`web/data/signs/markings.json`), not read again |
| Q41d | QCVN 41:2026/BXD, **draft only**, used as a cross-check | [government file](https://datafiles.chinhphu.vn/cpp/files/duthaovbpl/2026/Thang9/xd-du-thao-qcvn-41_2026_bxd_260820.pdf) |
| T13592 | TCVN 13592:2022, urban streets | [republished text](https://www.atld.vn/law/3304/content) |
| T4054 | TCVN 4054:2005, roads | [republished text](https://www.atld.vn/law/2981/content) |
| Q07 | QCVN 07:2023/BXD, infrastructure (07-2 drains, 07-4 roads); its amendment by Circular 42/2025 not read | [republished text](https://caselaw.vn/van-ban-phap-luat/462977-quy-chuan-ky-thuat-quoc-gia-qcvn-07-2023-bxd-ve-he-thong-cong-trinh-ha-tang-ky-thuat-phan-1-10-nam-2023) |
| C20 | Circular 20/2005/TT-BXD, street trees, consolidated 2026; in force until 1 July 2027 | [government file](https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/9/82-vbhn-bxd.signed.pdf), appendix 1 |
| Q14 | QCVN 14:2026/BXD, parks and trees, in force from 1 July 2027 | [circular](https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/12/91-bxd.signed.pdf), [text](https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/12/91-bxd-kem.pdf), table 1 |
| E19 | 11 TCN-19-2006, overhead lines; whether later rules replace its heights is not confirmed | [republished text](https://caselaw.vn/van-ban-phap-luat/255349-tieu-chuan-nganh-11tcn-19-2006-ve-quy-pham-trang-bi-dien-phan-ii-he-thong-duong-dan-dien) |
| Q07o | QCVN 07-7:2016/BXD, street lighting, **repealed** 1 July 2024 | [republished text](https://caselaw.vn/van-ban-phap-luat/248359) |

"Republished" means a law site's copy, not the gazette itself.

## Signs

| Rule | Ours | Standard | Difference | Seen | Effort |
|---|---|---|---|---|---|
| Size on an ordinary road out of town: prohibition, warning, mandatory | was × 1.8 (round sign 1.26 m), `web/data/signs/qcvn41.json` `zmm` M and R, `tools/signs41/table.py:36` | × 1.25 (0.875 m): Q41 12.2 table 2; Q41d appendix M prints 70, 87.5, 126, 140 mm for town, ordinary, dual, expressway | 44 % too large. **Mended** | yes | S |
| Size in a town; on an expressway | × 1; × 2 | × 1; × 2: Q41 table 2 | none | – | – |
| Dual road out of town | trunk roads × 2; other dual roads × 1.25, `spots.js:32` | × 1.8 | the type "dual out of town" is missing | a little | M |
| Narrow roads (class 5 and lower) | × 1.25 | 1.25, 1.00 or 0.75 by conditions: Q41 12.4 | none | – | – |
| Lower edge | 2.0 m in a town, 1.8 m outside, S.507 1.35 m, `sign_plate.js:10` | 2.0; 1.8; 1.2–1.5 m above the **road**: Q41 18.2 | measured from the pavement, so about 0.13 m high | no | S |
| Several signs on one post outside towns | 1.8 m | 1.7 m: Q41 18.3 | 0.1 m | no | S |
| Plate edge to carriageway | 0.5–1.6 m, `spots.js:40` | 0.5–1.7 m: Q41 16.3 | none | – | – |
| Side, order, at most 3, gap 5 cm, post at least 8 cm | the same, `spots.js`, `sign_plate.js:9` | Q41 16.2, 18.3, 20.1 | none | – | – |
| Traffic light's distance from the carriageway | 0.9 m, `heads.js:18` | 0.5–2 m: Q41 9 | none; the lens height (1.7–5.8 m) was not measured in our model | – | – |
| Guide posts, km posts, H posts | drawn as signs; no rule found that places them nationwide | guide posts on outer curves, banks of 2 m and more, along water, at level crossings, 3–10 m apart; km posts each 1 000 m, H posts each 100 m: Q41 54, 55, 63, 64, 67 | missing on open roads | yes | M |

## Markings

| Rule | Ours | Standard | Difference | Seen | Effort |
|---|---|---|---|---|---|
| Crossing's width along the street | 3.2 m, `../geom.js:1226`; also in `mouths.js`, `place.js`, `core/kerbs.js`, `heads.js`, `medians.js` | at least 3 m: Q41 G 7.3; over 6 m on city-level roads (4 m where constrained), over 4 m on district-level roads (3 m): Q07 07-4 2.2.3.4.3 | half the width on the largest streets | yes | L |
| Stripe and gap | 40 cm and 60 cm, `../geom.js:1226` | 40 or 45 cm (wide one on faster roads), gap 60 cm: appendix G 7.3 | 5 cm on classes 0–1 | no | S |
| Stop line's width | 20 cm everywhere | 20, 30 or 40 cm, more with traffic and speed: appendix G 7.1, Q41d G2.1 | too thin on main streets | a little | M (`heads.js` counts with 0.2 m) |
| Stop line to crossing | 1.5 m | 1.5–3 m | none | – | – |
| Diamonds before a crossing (7.6) | not drawn by rule | two, 30–50 m ahead: appendix G 7.6 | missing | yes | M |
| Bus stop zigzag (9.2), give-way line (7.2), railway mark (7.7), warning line (3.4) | in the table, not drawn nationwide | appendix G | missing | yes | M |
| Centre and lane lines, edge line, arrows 3, 6, 9 m | by speed class, `core/markings.js:18`, `../geom.js:1314` | appendix G 1.1, 2.1, 3.1, 9.3 | none found; the speeds given to each class are ours | – | – |

## Carriageway, kerb and pavement

Road widths outside towns and road levels are another piece of work; the numbers stand here for it.

| Rule | Ours | Standard | Difference | Seen | Effort |
|---|---|---|---|---|---|
| Kerb's corner radius | 1.2 × the pavement: about 2.7 m, 4.2 m on classes 0–1, `core/streetplan.js:12` | at least 15 m main, 12 m collector, 8 m local; rebuilt 5 m; housing 3 m: T13592 13.7.4 | corners much too sharp on new wide streets; old quarters are right to be sharp | yes | L |
| Crossfall | flat; no crossfall found in the code | 1.5–2.5 %: T13592 table 12; pavement 1–3 %: Q07 07-4 2.2.3.3.8 | a 12 m street lacks about 0.12 m of crown | yes, in rain and low light | L |
| Pavement, each side | 3.5 m on classes 0–1, 2.25 m on 2–4, `core/space.js:219` | main 6, 5 or 4 m; collector 4.5, 4 or 3; local 3, 2.5 or 2 (1 m rebuilt): T13592 table 15 | narrow on main streets; room between houses decides | yes | L |
| Lane | 3.25 m, at least 2.5 m, `core/space.js:536`, `:558` | 3.0–3.75 m, at least 2.75 m: T13592 table 10 | 0.25 m at the least | no | M |
| Kerb height | 13–14 cm, `core/space.js:215` | at least 12.5 cm: T13592 9.7.4 | none | – | – |
| Median kerb | 0.30 m, `medians.js:6` | at least 0.30 m: T13592 9.7.5 | none | – | – |
| Median width | from 0.6 m | at least 1–3 m by street: T13592 table 14 | narrow ones exist in reality; not changed | no | – |
| Lane, carriageway, shoulder outside towns | another agent | classes I–VI in the plain: lane 3.75, 3.75, 3.5, 3.5, 2.75, 3.5 m; carriageway 2 × 11.25, 2 × 7.5, 7, 7, 5.5, 3.5 m; shoulder 3.5, 3, 2.5, 1, 1, 1.5 m: T4054 table 6. Mountain III–VI: carriageway 6, 5.5, 3.5, 3.5 m: table 7 | not compared here | yes | – |
| Greatest slope | another agent (levelRoads) | towns 4–9 % for 100–20 km/h: T13592 table 21; outside I–VI 3, 4, 5, 6, 7, 9 % plain, III–VI 7, 8, 10, 11 % mountain: T4054 table 15 | not compared here | yes | – |

## Drains

| Rule | Ours | Standard | Difference | Seen | Effort |
|---|---|---|---|---|---|
| Inlets along the kerb | was up to 45 m apart, `iron.js:80` | at most 30 m on streets under 30 m wide or steeper than 3 %: T13592 16.5.3 | **Mended** (a place where another street opens is still left out) | yes | S |
| Inlets at low points and junctions | yes | T13592 16.5.2 | none | – | – |
| Grating 10–30 mm under the gutter | level with it | T13592 16.5.5 | 1–3 cm | no | M |
| Manhole spacing | 30, 40, 60 m by class, `iron.js:14` | the code cites TCVN 7957:2023; not read again | **unproven** | – | – |

## Lamps, poles and wires

| Rule | Ours | Standard | Difference | Seen | Effort |
|---|---|---|---|---|---|
| Lamp's height | 7.3 m on one side for every width, `../systems/lamps.js` | one side: height at least the carriageway's width; opposite 0.5; staggered 2/3: Q07o table 4, repealed. TCVN 13608:2023 could not be read | **unproven**; by the old rule too low on streets over 7.3 m lit from one side | yes | M |
| Lamp's spacing | 38 m, `place.js:36` | by calculation; no number found | **unproven** | – | – |
| Wires over streets | power about 7.95 m at the lowest, telecom about 5.7 m, `../systems/lamps.js:34` | up to 1 kV 6 m where people live: E19 II.4.34; up to 110 kV 7 m: E19 II.5.107; telecom not found | power none; telecom **unproven** | – | – |
| Pole's distance from the road | 1.6 m to its middle, `place.js:14` | foundation at least 1.5 m, less in special cases, for lines over 1 kV: E19 II.5.109 | about 0.1 m | no | – |
| Pole's spacing | 32 m | no number found | **unproven** | – | – |

## Trees

| Rule | Ours | Standard | Difference | Seen | Effort |
|---|---|---|---|---|---|
| Between trees | 16 m, `place.js:36`, `web/data/catalog/infer.json` | up to 10 m tall 4–8 m; 10–15 m tall 8–12 m; taller 12–15 m: C20, Q14 table 1 | small trees stand far too thin; tall ones 1 m over | yes | M: spacing has to follow the species, and doubles the count of trees |
| To the kerb | 1.6 m to the trunk's middle, `place.js:14` | at least 0.6, 0.8, 1.0 m: C20, Q14 | within the rule, but deep in a 2.25 m pavement | a little | M |
| Kind by pavement | tall kinds everywhere | small trees from 3 m of pavement, middle and tall from 5 m: C20, Q14 | tall trees on 2.25–3.5 m pavements; common in old streets | yes | M |
| From a street corner | clear of the carriageways only; no such rule found | at least 5 m: Q14 2.3.3.2 d; 5–8 m: C20 | not kept by rule | a little | S–M |
| Clear stem over the road | 4.5 m, `core/space.js:222` | clearance 4.75 m, 4.5 m on local streets: T13592 9.10.2 | 0.25 m on main streets | no | S |

## Bridges, ramps, bus stops, railways

| Rule | Ours | Standard | Difference | Seen | Effort |
|---|---|---|---|---|---|
| Bridge's handrail | was 0.95 m, footbridge 1.05 m, `bridges.js:18` | at least 1 070 mm: Q07 07-4 2.9.10. TCVN 11823-13:2017 not read | **Mended**: 1.07 m | yes | S |
| Walkway on a bridge | 1.2 m each side, `bridges.js:23` | at least 0.3 m above the carriageway: Q07 07-4 2.9.10 | our step height was not measured | yes | M |
| Clearance under a bridge | not checked for roads | 4.75 m, 4.5 m local, 5 m expressway, 2.5 m walkers: Q07 07-4 2.9.6 | not compared | yes | L |
| Ramps at crossings | about 1:12, `core/kerbs.js:7` | the code cites 1:12 of QCVN 10:2024/BXD; not read again | **unproven** | – | – |
| Bus stops | only those mapped | at least 300 m apart, not facing each other without a median: Q07 07-4 2.8.2.2 | mapped places are real, so kept | no | – |
| Level crossings | barrier 4 m from the outer rail, `crossings.js:7` | the code cites Circular 34/2025/TT-BXD articles 27–28; not read again | **unproven** | – | – |

## Not readable in an official or full text

TCVN 13608:2023 (street lighting), QCVN 26:2025/BCT (electrical equipment, wire heights), TCVN 11823-13:2017 (bridge railings),
TCVN 5847:2016 (concrete poles), and the pictures of appendix G of QCVN 41:2024/BGTVT with their sizes. Rows that need them are marked unproven.
