"""Repository growth guard: no tracked file over 5 MB (lenses.json excepted: text that git delta-compresses to under
0.5 MB a version), binary web assets within their budgets (binaries do not delta, so every regeneration adds its full
size to every clone), and no Blender sources in git (they live in the artifact store: tools/store.py, tools/blender/
README.md)."""
import fnmatch
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MB = 1 << 20
MAX_FILE = 5 * MB
EXCEPT = {"web/data/lenses.json": 24 * MB}
# per-file budgets for binaries, first match wins; about 1.5x the largest file of each kind in November 2026
# the two culture3d vehicle packs and the Văn Miếu model (one tier-A model of the whole compound, streamed by the country
# layer on approach): the payload budgets' lazy-file sizes (test_payload_budget.py LAZY_FILE, LAZY_FILE_X), and
# vehicles2's LOD1 (tools/lod.py, 50 % of its triangles)
# divassets (owner 2026-11-30: repo caps may rise, per-user loading stays lazy): the everyday-life packs at LOD0, each
# fetched only when a figure of it is near, and the 2.5D baked sprites of every map model (they replaced 1.9 MB of sheets)
DIV = [(f"web/assets/game/{p}.glb.gz", 400 << 10) for p in ("regional", "trees2")]  # (the others split to ≤ 320 kB)
BUDGETS = DIV + [("web/assets/twofive/sprites.webp", 800 << 10), ("web/assets/game/vehicles.glb.gz", 400 << 10), ("web/assets/game/vehicles2.glb.gz", 550 << 10), ("web/assets/game/lma-vn-vanmieu.glb.gz", 450 << 10),
           ("web/assets/game/lod/vehicles2-l1.glb.gz", 400 << 10), ("*.webp", 600 << 10), ("*.glb.gz", 320 << 10), ("web/assets/game/tex/ground/*.ktx2", 200 << 10), ("web/assets/game/tex/foliage-*.ktx2", 200 << 10), ("web/assets/game/tex/lm_detail_*.ktx2", 200 << 10), ("*.ktx2", 64 << 10), ("*.png", 1 * MB),
           ("*.jpg", 1 * MB), ("*.wasm", 800 << 10), ("*.opus", 256 << 10), ("*.m4a", 256 << 10)]
BINARY_TOTAL = 18 * MB  # 2026-12-01 KTX2 on (tools/ktx2_twins.py): +0.7 MB of KTX2 twins under 200 kB (the phone ground arrays, the 512 leaf atlas, the landmark detail atlas; the desktop ones on the CDN); 2026-12-01: the 38 lazy binaries of 200 kB+ (11.4 MB) left git for the CDN (data/web-assets.json, tools/store.py pull --web); 17.2 MB tracked after (30 MB before, owner-approved 2026-11-30)
# (was 26 MB). 22.1 MB after divassets (+8 lazy everyday-life packs with LOD levels, +9 characters, the
# old sticker sheets removed). All of the above together: 4.6 MB early in November 2026, 16.5 MB at its end with the
# culture3d packs and their LOD levels, the MakeHuman people (split per character and LOD) and the 30 tier-A landmark
# models (one file per model and level); regenerate a set rarely: each regeneration adds its full size to every clone


def tracked():
    out = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True).stdout
    for rel in out.decode().split("\0"):
        p = ROOT / rel
        if rel and p.is_file() and not p.is_symlink():
            yield rel, p.stat().st_size


class RepoBudgetTest(unittest.TestCase):
    def test_budgets(self):
        files = dict(tracked())
        self.assertTrue(files)
        big = [f"{r}: {s / MB:.1f} MB" for r, s in files.items() if s > EXCEPT.get(r, MAX_FILE)]
        self.assertEqual(big, [], "over 5 MB: keep it out of git (artifact store) or build it in CI")
        over, total = [], 0
        for rel, size in files.items():
            budget = next((b for pat, b in BUDGETS if fnmatch.fnmatch(rel, pat)), None)
            if budget is not None:
                total += size
                if size > budget:
                    over.append(f"{rel}: {size >> 10} kB > {budget >> 10} kB")
        self.assertEqual(over, [], "binary asset over budget: shrink it, or raise the budget in this test knowingly")
        self.assertLessEqual(total, BINARY_TOTAL, f"binary web assets total {total / MB:.1f} MB")
        blends = [r for r in files if r.endswith(".blend")]
        self.assertEqual(blends, [], "Blender files go to the artifact store: tools/blender/README.md")


if __name__ == "__main__":
    unittest.main()
