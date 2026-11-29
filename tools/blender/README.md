# Blender sources

The `.blend` files (`vnkit.blend`, `chars.blend`, `atlas/{sprites,sprites-v,regions,wildlife}.blend`, …) are written by
the scripts beside them (`vnkit.py`, `chars.py`, `atlas/build_*.py`) and are not in git: binaries do not delta, so every
re-save added its full size to every clone. They are backed up in the artifact store and listed (path, sha256, size)
in `data/MANIFEST.json` under the source `blender`.

    uv run python tools/store.py pull blender    # restore them here
    uv run python tools/store.py push            # after a script re-saves one

See "Backups and artifact store" in `docs/DATA_REFRESH.md`.
