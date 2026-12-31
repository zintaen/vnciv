# Blender sources

The `.blend` files (`vnkit.blend`, `chars.blend`, …) are written by
the scripts beside them (`vnkit.py`, `chars.py`, `vnkit_n.py`, `vnkit_c.py`, `vnkit_lm.py`, …) and are not in git:
binaries do not delta, so every re-save added its full size to every clone. They are backed up in the artifact store
and listed (path, sha256, size) in `data/MANIFEST.json` under the source `blender`.

    uv run python tools/store.py pull blender    # restore them here
    uv run python tools/store.py push            # after a script re-saves one

Built GLB packs under `web/assets/game/` follow `web/assets/game/packs/*.json` (`uv run python tools/kitpacks.py`
and `uv run python tools/lod.py`). Large CDN-hosted web binaries listed in `data/web-assets.json` are refreshed and
synced with:

    uv run python tools/store.py web-scan        # update data/web-assets.json hashes
    uv run python tools/store.py web-push        # owner: upload changed CDN blobs
    uv run python tools/store.py pull --web      # pull missing/updated CDN blobs

See "Backups and artifact store" in `docs/DATA_REFRESH.md`.

## A recipe from outside

A contribution of a model (docs/agents/BUILD.md, "Handing a model in") is one new folder, `recipes/NAME/`, with two files that `python3 -m pipeline.model_claim` begins for you:

`recipe.py` draws the model. One of two shapes:
- **A thing, plant, house or animal**: a program whose last word is the path of the `.glb` it writes, `sys.argv[-1]`. Beside that file it may write `NAME_lod1.glb` and
  `NAME_lod2.glb` (over 500 triangles both are needed) and `pieces/NAME.glb` (what it breaks into). It may load this folder's own modules (`glb`, `vnkit_lib` ...), `numpy`, `math`, `json`,
  `pathlib`; with `import bpy` it is run in Blender. [example_post.py](example_post.py) shows the parts of such a file.
- **A vehicle**: no program, only `VEHICLES = {"ID": ("scooter" or "car", {...})}` and what it needs, exactly as in [vehicles/bodies.py](vehicles/bodies.py), whose names are all at hand. ID is the
  part after `veh=` of `key`. Its `build` also names the photos you looked at, or step 1 of the check stays open: `"ref": [{"photo": "https://...", "gen": "2021", "date": "2022-05", "licence": "CC BY-SA 4.0"}]`, `gen` the same as `build`'s own.

It draws, and nothing else: no net, no other programs, no files besides its own, no block of packed data, no copied mesh typed in as numbers.

`figures.json`, all texts in Vietnamese:

| Field | |
|---|---|
| `key`, `vi`, `kind`, `since` | from the claim: leave them |
| `sources` | `[{"for": "dài, rộng, cao", "title": "Trang thông số của hãng", "link": "https://...", "licence": "chỉ lấy số đo"}]`, one line for each place a figure or a shape is from. `licence`: CC0, CC BY, CC BY-SA, MIT, ODbL, or `chỉ lấy số đo` when only sizes were read. No link, such as a printed standard: leave `link` out |
| `published` | a vehicle's own sizes in metres: `{"length": 4.425, "width": 1.73, "height": 1.475, "wheelbase": 2.55}` |
| `category`, `kickstand` | a vehicle the game does not have yet: `car`, `moto` ...; the side stand as in `web/assets/game/vehicles/manifest.json` |
| `better`, `left_out`, `heavier` | a model built anew: what is better, what is missing and why, why it is heavier (`pipeline/model_compare.py`) |

    python3 -m pipeline.model_gate NAME                    are the two files complete?
    python3 tools/blender/build_recipe.py NAME             builds it into data/interim/recipes/NAME, the game's files stay as they are
    uv run --with pillow --with playwright==1.66.0 python tools/model_pairs.py KEY data/interim/recipes/NAME/NAME.glb data/interim/recipes/NAME-pictures      the check and the pictures the reviewer will see: open index.html there

After the claim you stand on the branch `model/NAME` with both files begun, and the draft is open. So: fill the two files, run the three commands, `git add tools/blender/recipes`, `git commit -s`, `git push`, and when all three pass
and the person says so, `gh pr ready` (it tells the reviewers that it can be looked at).
What you found out goes into the draft's text: `gh pr edit --body "..."`. Send no picture: the review takes its own.

What the check asks of a thing's top node, in its `extras` (names and an example of each: [example_post.py](example_post.py), [MODEL_STANDARD.md](../../docs/MODEL_STANDARD.md)): `measured`, its true sizes in metres; `ref`, the photos or
sheets you looked at, each with `photo` (address), `date` and `licence`; `made`, what it was made with; `kg`; `collide`; `pieces`; `anchor`, where somebody holds or uses it; `without`, states the real thing has not, and `note`, why.

The pictures want a browser once: `uv run --with playwright==1.66.0 playwright install chromium` (about 750 MB on disk with its tool: ask first).
These three are what the review does with it, in a sandbox without a net (`tools/review_box.py`).
