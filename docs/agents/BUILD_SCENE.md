# From a street's data to the street in the game

Nobody writes code for a street. The finished file (`web/data/game/measured/AREA/STREET.json`, from `street measure`) is
all there is; a place that looks wrong is put right in the data ([BUILD.md](BUILD.md), step 7) or in the general code,
for every street at once. Nothing in `web/js/ext/game/measured/` may know a street by name.

1. `python3 -m pipeline street game AREA STREET` writes the small files the game reads and the street's place into
   `index.json`. Do not commit them. It then draws the street without a browser and prints two lists:
   - *no drawing of its own*: what is drawn as something simpler, or not at all, by kind and number. A `part`,
     `furniture`, `tree`, `mark` or `list` of a kind the game does not know ends with an error. First see whether it is
     another word for a known kind (the words: [STREET_RULES.md](../STREET_RULES.md), last section; the kinds: `KINDS` in
     `parts.js`, `DRAWN` and `TREES` in `form.js`). If it is not, it needs a drawing: a separate pull request.
   - *read by nobody*: fields that nothing looks at. Also an error, until they are drawn or `SAID` in `form.test.mjs`
     says why not.
2. Open the game from your copy and go there on foot. The street is found by its place, anywhere in the country: the
   street tiles it reaches into are cut for it (their houses, road, kerbs, trees and signs inside its outline go) and it
   is built once the tiles at both its ends are there, some seconds after you arrive.
3. Compare with the photos: at least six places, the camera where the photo was taken, the photo's date, its hour or one
   that its shadows allow. Look at each pair yourself. `tools/street_scale.py` measures sizes, `--built` looks for
   everything of the file in the scene.

| Where | What it does |
|---|---|
| `measured/form.js` | the words of the reader into what the drawing takes: floors, openings, boards line by line; names what it does not know |
| `measured/stream.js` | finds a street by place, loads and builds it for all its tiles, joins its ends to the map's streets |
| `detail/tiles.js` `cutStreets` | the one place where a street takes the place of a tile's own content |
| `measured/ground.js`, `fronts.js`, `parts.js`, `things.js`, `trees.js`, `semi.js`, `life.js` | road and footpath; houses; what hangs on them; what stands before them; trees; day and night; parked vehicles and people |

Limits: a street follows its own measured `profile` from one height, so a street that climbs with a hill needs that profile over its whole length; the land beside it comes to it over 150 m. Upper floors that no
photo shows are drawn plain and stand in `inferred`; the game does not mark them.
