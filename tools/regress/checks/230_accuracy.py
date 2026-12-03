"""tools/regress checks: the 3D world against its open sources (feature stream F2, tools/accuracy.py).

Roads ≤ 3 m mean offset from their OSM centre lines per scene and per sampled street tile; signature landmarks ≤ 2 m and
≤ 5° from their OSM footprints; the signature landmarks catalog still where OSM puts it. Needs the local archives
(web/dev/game, web/dev/streets) and the full-tag store (data/interim/osmfull/osm.sqlite) or its extract
(accuracy.sqlite: tools/store.py pull data/interim/osmfull/accuracy.sqlite; CI: the accuracy job of gates.yml)."""
CHECKS = [
    dict(name="accuracy: roads and landmarks within tolerance of OSM (tools/accuracy.py --gate)", cmd=["tools/accuracy.py", "--gate"]),
]
