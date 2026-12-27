# Street colours: one light, one way to read colours

Streets are built one by one on many computers. Brightness and colour must still be the same in the whole game. So a street
brings **surfaces**; the game brings **light**. One page, two rules, two checks.

## 1. A street brings no light

There is one sun, one sky, one exposure, one tone curve and one fog: `web/js/ext/game/systems/sky.js` (the hour, the weather)
and `web/js/ext/game/look/shade.js` (the tone). No street, tile, landmark, vehicle or person changes them, and no material
multiplies them to make its own colours look right. If a wall looks too dark or too bright, its colour is wrong, not the sun.

How strong the sky is beside the sun was measured, not chosen: on open level ground, before the tone curve, the sun gives 4.9
times the sky's light at 55 degrees and 3.1 times at 30. A clear sky really gives about 5.5 and 3.6, humid air a little less.
A photo shows more contrast than that, because the camera has its own curve. So never set light from a photo.

In the street's data you say **what** a lamp or a sign is (`light`: none, box, neon ...), never **how strong** it is. The keys
`lm`, `cd`, `lux`, `nits`, `glow`, `exposure`, `emissive`, `fog` are refused. A lamp's colour temperature (`kelvin`) lies
between 1,900 and 6,500. Everything that shines does so with the street lamps' curve, not by day.

## 2. A photo's colour is not a surface colour

A photo carries its own brightness and its own tint. The road of one street read 34 (of 100) from its photos, the road of
another 53; both are ordinary old asphalt, about 41.

1. **Write what the photo shows.** The data keeps the raw reading, with its `photo` (or `sized`, when a newer photo only confirms
   that the thing still stands: the colour then comes from the older, sharper one). Do not correct it by eye.
2. **Find grey things in the same photo**, in the same light (sun or shade) as the wall, not more than a few metres away: old
   dry asphalt first, then white road marking or bare concrete. Take the median of their pixels. A closed grey sky helps with
   the tint only.
3. `pipeline/street/colours.py` `gain(known)` makes one gain per photo out of them. It refuses a patch that is not grey and a
   photo that is far too dark or too bright.
4. The gain goes into the data beside the readings:
   `"colours": {"way": "balanced-1", "photos": {"<photo id>": {"gain": [r, g, b], "by": ["asphalt"]}}}`
5. `python -m pipeline street game` multiplies on the way into the game, once. Upright things also get times 2.2: a wall stands
   before half of the sky, the road lies under all of it.

What the grey things are in truth (share of light sent back): old asphalt 0.12, worn white marking 0.45, bare concrete 0.30.

**Never judge light or reflectance by one brightness in one photo.** A phone or a dashboard camera sets its exposure and tone anew
for every picture. Compare ratios inside one photo, in linear light (undo the sRGB curve first), and take several photos: marking
to road, the same surface in sun and in shade, road to sky near the horizon, crown in sun and in shade. Tint: against a white line
or bare concrete in the same photo. Mark the places by hand; a box at a fixed spot catches the dashboard, a mask by colour catches
panes. Keep a few photos aside, unused, and judge the result on those.

In code a colour is always written as a screen shows it (`#rrggbb`). It becomes light in one place only: `reflectance()` in
`web/js/core/util.js`. A code used as it stands gives a surface that throws back far too much light: a dark road becomes pale and
a wall washes out. `shader_contracts.test.mjs` refuses a file that turns codes into light by itself.

## 3. The ranges

Lightness 0 (black) to 100; strength of colour 0 = grey. The numbers live in `pipeline/street/colours.json`.

| Material | Lightness | Colour at most |
|---|---|---|
| asphalt | 28-53 | 8 |
| stone setts | 28-68 | 14 |
| paving blocks | 30-75 | 40 |
| road marking | 60-92 | 75 |
| bare concrete | 42-78 | 16 |
| painted plaster (`render`) | 15-93 | 58 |
| tiles | 18-94 | 62 |
| granite / washed stone | 12-82 / 35-84 | 22 / 20 |
| brick | 22-64 | 48 |
| corrugated sheet / shutter / aluminium | 25-90 / 15-93 / 12-94 | 58 / 48 / 75 |
| wood | 10-74 | 48 |
| glass | 4-85 | 34 |
| canvas / plastic | 10-94 / 5-95 | 82 / 95 |
| leaves | 18-70 | 60 |
| printed signs | 4-97 | 100 |

Asphalt, concrete and marking follow published reflectances; the rest was chosen by eye and holds what the first two streets
have. A real thing outside its range: check the photo and the gain first, then the `mat`. Only then ask for a wider range.

## 4. The checks

| Check | Fails when |
|---|---|
| `python -m pipeline street check` | a photo has no gain, a colour lies outside its range, a strength of light stands in the data, or the roads or walls of two streets that touch differ too much |
| `python tools/regress.py "one light"` | a grey card has another tone in the material of a street, a landmark, a vehicle or a kit model than in a plain one, or the street's road jumps against the road of the next tile: at 10:00, at dusk, at 20:00 and in rain |
| `node web/js/ext/game/shader_contracts.test.mjs` | a grey card differs on one of the ways from a colour code to the light, or a file has its own way |

A new family of materials gets its line in `tools/regress/checks/282_one_light.py`.
