# Notes for whoever builds a street in 3D next

From the sample street, Tôn Thất Thiệp (Ho Chi Minh City, District 1), state of 2026-12-25. Reads together with
`BUILD.md` and `STREET_RULES.md`: those say what to measure, this says how the measured street is drawn, what it costs
and what is still open.

The code is general, the data is the street: `web/data/game/measured/<street>.json` (ground, trees, lamps, signs, life)
and `<street>.fronts.json` (houses, parts, shops, boards). Fields: `DATA_CONTRACTS.md`. Code:
`web/js/ext/game/measured/` and `systems/street_measured.js`. A new street needs no new code unless it has a kind of
thing the generator lacks; then the kind is added, never the street's name.

## Open points of the sample street

| Point | State | Next step |
|---|---|---|
| Frame time | Evening 20:00 against main, same views, same traffic: along the street from m 76.8 to m 56.8 x1.11 to x1.17 (aim: at most x1.10), across to the right x1.04, to the left x0.97. 10:00: x1.08. Noise 0.03. Measured before the look branch was merged in | Measure again after that merge; then fewer draw calls (see "Cost") |
| Night sheet | Not made. Signs, lamp pools and the ground are in; the lamps' light is warm by a photo of 2025-09-06 | Pictures at 20:00 from the places of the evening photos |
| Belgó and the west side under an overcast sky (row 5 of the day sheet) | Not redone | Same place and hour as the photo of 2025-08-21, cloud 95 % |
| Orange corner beside 62 Thanh Xuân (no. 64) | Built after photos of 2025-04-12 to 2025-08-13: concrete frame, dark slot, brick, round disc, balusters. The plant before it is a green bush: the pink in the photos of January and February 2025 is New Year's decoration, not bougainvillea | Look at the bush after the merge: it should be leafy down to its tub |
| Traffic check in the running game | Walkers: none in a trunk, post, stall or parked vehicle, 10:00 and 20:00. Vehicles: none at 20:00; at 10:00 they grazed one car parked at m 11, where traffic turns in. No car parks there any more. Also at 10:00, outside the street (scene x 490, y 19, some 86 m to its right), four vehicles touched something of the measured layer: cause not looked for | Run it once more at 10:00 |
| Parked cars | New: one model for every distance and a finer one nearer than 9 m. Seen in Blender only: bodies whole, window rims and lamps still slightly ragged | See them in the game from 3, 10 and 30 m, day and evening |
| Crowns | One-sided cards, fuller sprays | Compare the density with the photos of 8:34 and 9:37 |
| Not looked at | Rain, WebGPU, hard leaf shadows on car roofs at night, the join at Hồ Tùng Mậu | |
| Only m 45 to 92 has been compared with photos house by house | The rest of the street is built from the measured data alone | The owner decides |

## Cost: what was measured

- Compare as **ratios only**, main and street by turns within the same minutes, over a dozen moments with traffic
  running. Times from two separate runs differ by more than any improvement you will find. The final number comes from a
  run with nothing else on the machine.
- Where it goes (evening, view along the street): tree crowns 1.6 to 2.3 ms on the GPU, parked vehicles about 1 ms, and
  about 2 ms of script, from draw calls (746 on main, 967 with the street) and nodes (2,430 and 3,186).
- What helped: leaves drawn from one side only; the simple (Lambert) material for leaves in every tier; crowns outside
  the view left out; matrices of standing meshes not computed again; one merged mesh that casts the shadows of all parked
  vehicles; seated people as fixed poses beyond 5 m.
- What did not help: drawing the near things first; taking the street out of the shadow pass (1 %).
- More leaf cards cost exactly where the street is over its limit. A denser crown comes from fuller sprays in the
  picture and a lower cut-off, not from more cards.
- Do not switch materials inside the running page to test their cost: a new shader is held back until it is compiled, so
  the thing is not drawn and seems free. Serve two copies of the site on two ports.
- Look at every cut in a picture before you count it as a gain. What stands in the photos (people before the bars, a
  board) is never the thing to cut.
- A one-sided material loses its shadow in the higher tiers unless its twin takes over `shadowSide` (`look/shade.js`).

## Models of vehicles

- `tools/blender/parked.py` makes them from the driving models (`VEHICLES` names another source folder).
- A car's body is many thin parts. Under about 5,000 triangles they fall to pieces: no far level, one model for every
  distance. Glass is a flat pane: dissolve what is flat, keep its outline.
- Look at each from the front **and** from behind; the torn parts were at the back.

## Comparing with photos

1. Take the newest photo of the place. Stand the game's camera where the photo's stood (from the measured pose), same
   direction, same opening angle, same day of the year and hour, same sky. The hour stored with a photo can be wrong by
   a time zone: check it against the shadows.
2. Lay both side by side, cut alike. Go through the photo item by item: wall, roof edge, windows, signs, wires, plants,
   vehicles, people. Write down what is missing before you show it to anybody.
3. Then brightness and colour: the same wall in both, as a ratio. In the first round walls were 2.7 to 4.8 times too
   bright although they looked right alone.
4. A colour or decoration that only stands in photos of a few weeks is a season, not the house.
5. Each sign is judged by itself: how it is built, whether it shines, from which hour. Without a photo it is the
   simplest common build and is marked as inferred. In the photos of this street signs were already on at 16:47, before
   it was dark; street lamps came on later than dusk.
6. Private phone numbers, faces and plates are blurred in any sheet. Photos never go into the repository.
