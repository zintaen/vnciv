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
