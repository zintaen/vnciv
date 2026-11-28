"""Colour-blind-safe palettes (web/js/color.js paletteRamp / applyPalette) and the table view's helpers.

Every lens's CVD-safe ramp is simulated for protanopia, deuteranopia and tritanopia (Machado, Oliveira & Fernandes
2009, severity 1, in linear sRGB) and neighbouring stops must stay at least MIN_DE apart in CIEDE2000 (categories:
every pair). Run with -v to print the table of minima.
"""
import json
import subprocess
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
MIN_DE = 8.0  # ΔE2000; ~2.3 is a just-noticeable difference, 8+ reads as clearly different neighbouring classes
MIN_DE_CAT = 6.0  # every pair of the Okabe–Ito categories (six of them; a looser bar, as no 6 hues stay far apart for all three)

MACHADO = {
    "protan": [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
    "deutan": [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
    "tritan": [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]],
}


def _lin(c):
    c = np.asarray(c, float) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def _lab(lin):
    xyz = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]]) @ np.clip(lin, 0, 1)
    f = xyz / np.array([0.95047, 1.0, 1.08883])
    f = np.where(f > 216 / 24389, np.cbrt(f), (24389 / 27 * f + 16) / 116)
    return np.array([116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])])


def de2000(a, b):
    L1, a1, b1 = a
    L2, a2, b2 = b
    C = (np.hypot(a1, b1) + np.hypot(a2, b2)) / 2
    G = 0.5 * (1 - np.sqrt(C**7 / (C**7 + 25**7)))
    a1p, a2p = a1 * (1 + G), a2 * (1 + G)
    C1p, C2p = np.hypot(a1p, b1), np.hypot(a2p, b2)
    h1p, h2p = np.degrees(np.arctan2(b1, a1p)) % 360, np.degrees(np.arctan2(b2, a2p)) % 360
    dL, dC = L2 - L1, C2p - C1p
    dh = h2p - h1p
    if C1p * C2p == 0:
        dh = 0
    elif dh > 180:
        dh -= 360
    elif dh < -180:
        dh += 360
    dH = 2 * np.sqrt(C1p * C2p) * np.sin(np.radians(dh / 2))
    Lm, Cm = (L1 + L2) / 2, (C1p + C2p) / 2
    hm = h1p + h2p
    if C1p * C2p != 0:
        hm = (hm + 360) / 2 if abs(h1p - h2p) > 180 else hm / 2
        if abs(h1p - h2p) > 180 and h1p + h2p >= 360:
            hm -= 360
    T = 1 - 0.17 * np.cos(np.radians(hm - 30)) + 0.24 * np.cos(np.radians(2 * hm)) + 0.32 * np.cos(np.radians(3 * hm + 6)) - 0.2 * np.cos(np.radians(4 * hm - 63))
    SL = 1 + 0.015 * (Lm - 50) ** 2 / np.sqrt(20 + (Lm - 50) ** 2)
    SC, SH = 1 + 0.045 * Cm, 1 + 0.015 * Cm * T
    RT = -2 * np.sqrt(Cm**7 / (Cm**7 + 25**7)) * np.sin(np.radians(60 * np.exp(-(((hm - 275) / 25) ** 2))))
    return float(np.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH)))


def lab_as(hexc, kind):
    rgb = [int(hexc[i:i + 2], 16) for i in (1, 3, 5)]
    lin = _lin(rgb)
    return _lab(lin if kind == "normal" else np.array(MACHADO[kind]) @ lin)


def min_de(colors, kind, pairs="adjacent"):
    labs = [lab_as(c, kind) for c in colors]
    idx = [(i, i + 1) for i in range(len(labs) - 1)] if pairs == "adjacent" else [(i, j) for i in range(len(labs)) for j in range(i + 1, len(labs))]
    return min(de2000(labs[i], labs[j]) for i, j in idx)


KINDS = ["normal", "protan", "deutan", "tritan"]


def palettes():
    """{lens id: {"default": ramp, "cvd": ramp, "category": bool}} from color.js applied to lenses_index.json."""
    js = """
      import { applyPalette } from './web/js/color.js';
      import { readFileSync } from 'node:fs';
      const L = JSON.parse(readFileSync('web/data/lenses_index.json', 'utf8')).lenses;
      const def = Object.fromEntries(L.map((l) => [l.id, [...l.ramp]]));
      applyPalette(L, 'cvd');
      const cvd = Object.fromEntries(L.map((l) => [l.id, [...l.ramp]]));
      const cats = Object.fromEntries(L.map((l) => [l.id, (l.categories || []).map((c) => c.color)]));
      applyPalette(L, 'default');
      const back = L.every((l) => JSON.stringify(l.ramp) === JSON.stringify(def[l.id]));
      console.log(JSON.stringify({ def, cvd, cats, back, fmt: Object.fromEntries(L.map((l) => [l.id, l.format])) }));
    """
    out = subprocess.run(["node", "--input-type=module", "-e", js], cwd=ROOT, capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


class TestPalette(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from pipeline.build.pack import ensure
        ensure()  # lenses_index.json is a build artefact (gitignored); a fresh clone makes it here
        cls.P = palettes()

    def test_restores_default(self):
        self.assertTrue(self.P["back"], "applyPalette('default') must restore every lens's own ramp")

    def test_category_colours_follow_ramp(self):
        for lid, f in self.P["fmt"].items():
            if f == "category":
                self.assertEqual(self.P["cats"][lid], self.P["cvd"][lid][: len(self.P["cats"][lid])])

    def test_neighbouring_stops_distinct_under_cvd(self):
        rows = []
        for lid, ramp in self.P["cvd"].items():
            cat = self.P["fmt"][lid] == "category"
            for kind in KINDS:
                d = min_de(ramp, kind, "all" if cat else "adjacent")
                d0 = min_de(self.P["def"][lid], kind, "all" if cat else "adjacent")
                rows.append((lid, kind, d0, d))
                self.assertGreaterEqual(d, MIN_DE_CAT if cat else MIN_DE, f"{lid} {kind}: min ΔE2000 {d:.1f}")
        if unittest.main is not None and "-v" in __import__("sys").argv:
            for r in rows:
                print("%-24s %-7s default %5.1f  safe %5.1f" % r)


if __name__ == "__main__":
    unittest.main()
