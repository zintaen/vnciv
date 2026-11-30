"""Depth stream: provincial indicators NSO's yearbook does not publish by province, appended to web/data/lenses.json.

* Merchandise exports by province (Customs, form 019.T/BCB-TC "Trị giá xuất, nhập khẩu chia theo tỉnh/thành phố",
  preliminary, USD): 2025 by the 34 provinces (the lens) and 2024 by the 63 former provinces (a series in indicators.json, latest year only).
  Text PDFs, read with pypdf. Check: the provinces add up to NSO's national 2025 export total (Yearbook 2025).
* State budget revenue collected in the province ("Tổng thu NSNN trên địa bàn", Ministry of Finance budget estimate
  disclosure, million VND): estimate 2026 by the 34 provinces (QĐ 4035/QĐ-BTC, Biểu 21/CK-NSNN p.15). The PDF is a
  scanned image: OCR (RapidOCR) of the table's column 1, checked against the printed total (the 34 provinces + the
  12,500,000 of foreign suppliers named in footnote (1) = the printed total, exactly).
* Electricity use by province: not built (no official per-province table; see the depth report).

Parse once (writes data/stats/depth/*.csv; indicators.py reads exports_customs.csv as a series, like PCI):
  uv run --with pypdf --with pymupdf --with rapidocr_onnxruntime python -m pipeline.build.ext_depth_indicators parse
Then build reads the CSVs (no OCR at build time).
"""
from __future__ import annotations

import csv
import difflib
import re
import sys

from ..admin import NEW, fold, old_units
from ..fetch import RAW, ROOT
from ..nso.names import std
from ..store import load_web, write_web
from .common import World

DEPTH = ROOT / "data" / "stats" / "depth"
CUS = RAW / "customs_province_trade"
MOF = RAW / "mof_budget_estimate"
CUS_URL = "https://files.customs.gov.vn/CustomsCMS/TONG_CUC/{}"
CUS_FILES = {2025: ("2025-t12-4vn-sb.pdf", "2026/1/7/2025-t12-4(vn-sb).pdf", "34"),
             2024: ("2024-t12-4vn-sb.pdf", "2025/1/10/2024-t12-4(vn-sb).pdf", "63")}
# 2025 (QĐ 2894/QĐ-BTC, 63 provinces, p.16-17) and 2024 (QĐ 2715/QĐ-BTC) are downloaded too, but their two-page
# scans OCR with dropped rows and shifted columns: left out rather than patched by hand.
MOF_FILES = {2026: ("qd4035_dt2026.pdf", "https://datafiles.chinhphu.vn/cpp/files/vbpq/2025/12/4035-btc.signed.pdf", "34", [14])}
FOREIGN_2026 = 12_500_000  # million VND: footnote (1) of the 2026 table, collected from foreign suppliers, no province
NSO_EXPORTS_2025 = ("Xuất khẩu (FOB) - Export (FOB)", 475059)  # NSO Yearbook 2025 text line, million USD (last column)
OLD_ALIAS = {"Bắc Cạn": "Bắc Kạn", "Đắc Nông": "Đắk Nông", "Đăk Lăk": "Đắk Lắk"}  # spellings of the 2024 customs table
HEAD = ["province_std", "level", "year", "value", "unit", "source_url", "status"]
RULES = {
    "hexes": "Each hex shows the figure of its province (the 34 provinces of 2025).",
    "exports": "Merchandise exports in the year (12 months), USD, by the province of the exporting enterprise "
               "(Customs form 019.T/BCB-TC, preliminary). Goods made in one province and declared by a firm "
               "registered in another count in the second.",
    "budget": "Total State budget revenue collected in the province (thu NSNN trên địa bàn), the Ministry of Finance's "
              "estimate for the year (dự toán): domestic revenue plus revenue from imports and exports collected there, "
              "before sharing with the central budget. The table is in million VND; the map shows trillion VND. "
              "Footnote (1) of the table: before VAT refunds (173 trillion VND nationally) and without aid (8.5 trillion).",
}


def _k(s):
    return re.sub(r"^tp\.?", "", fold(s).replace(" ", ""))


def new_name(s):
    keys = {_k(n): n for n in NEW}
    keys.update({"hochiminh": "TP. Hồ Chí Minh", "daklak": "Đắk Lắk"})
    return keys.get(_k(s))


# --- customs (text PDFs) --------------------------------------------------------------------------------------------

ROW = re.compile(r"^(\D+?)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*$")


def parse_customs(year):
    import pypdf
    fn, rel, lvl = CUS_FILES[year]
    txt = "\n".join(p.extract_text(extraction_mode="layout") for p in pypdf.PdfReader(CUS / fn).pages)
    assert "TRỊ GIÁ XUẤT, NHẬP KHẨU" in txt and f"năm{year}" in txt.replace(" ", "") and "Đơn vị tính: USD" in txt
    out = {}
    for line in txt.splitlines():
        m = ROW.match(line.strip())
        if not m:
            continue
        name = m[1].strip()
        key = new_name(name) if lvl == "34" else std(OLD_ALIAS.get(name, name))
        assert key, name
        assert key not in out, key
        out[key] = int(m[3].replace(".", ""))  # 12 months
    assert len(out) == int(lvl), (year, len(out))
    return out, CUS_URL.format(rel), lvl


# --- MOF budget (scanned PDFs → OCR) -------------------------------------------------------------------------------

def ocr_rows(fn, pages):
    import pymupdf
    from rapidocr_onnxruntime import RapidOCR
    o, rows = RapidOCR(), []
    doc = pymupdf.open(MOF / fn)
    for pg in pages:
        pix = doc[pg].get_pixmap(dpi=300)
        png = DEPTH / f"_ocr_{pg}.png"
        pix.save(png)
        res, _ = o(str(png), use_cls=False)  # the angle classifier flips some cells (Hà Nội read backwards)
        png.unlink()
        cells = []
        for box, txt, _sc in res:
            x = (box[0][0] + box[2][0]) / 2 / pix.width
            y = (box[0][1] + box[2][1]) / 2 / pix.height
            cells.append((pg, y, x, txt.strip()))
        rows.append(cells)
    return rows


def table_rows(cells, xval):
    """[(stt, name, value)] from OCR cells: one row per value in column 1 (x within xval), name and STT on its line."""
    out = []
    vals = sorted(c for c in cells if xval[0] < c[2] < xval[1] and re.fullmatch(r"[\d.,]{5,}", c[3]))
    for pg, y, x, v in vals:
        same = [c for c in cells if c[0] == pg and abs(c[1] - y) < 0.006 and c[2] < xval[0]]
        stt = next((c[3] for c in same if c[2] < 0.045), "")
        name = " ".join(c[3] for c in sorted(same, key=lambda c: c[2]) if c[2] >= 0.045)
        out.append((stt, name, int(re.sub(r"[.,]", "", v))))
    return out


def match(name, names):
    k = re.sub(r"[^A-Z]", "", fold(name).upper().replace("TP", "", 1) if name.upper().startswith("TP") else fold(name).upper())
    keys = {re.sub(r"[^A-Z]", "", fold(n).upper().replace("TP. ", "")): n for n in names}
    best = difflib.get_close_matches(k, list(keys), n=1, cutoff=0.6)
    return keys[best[0]] if best else None


def parse_budget(year):
    fn, url, lvl, pages = MOF_FILES[year]
    cells = [c for p in ocr_rows(fn, pages) for c in p]
    names = list(NEW)
    total, prov, blank = None, {}, []
    for stt, name, v in table_rows(cells, (0.13, 0.2)):
        if "DIAPHUONG" in fold(name).upper().replace(" ", ""):
            total = v
            continue
        p = match(name, names) if name else None
        if not p:  # a name cell OCR did not read: allowed once, filled with the one province left over
            blank.append((stt, v))
            continue
        assert p not in prov, (year, stt, name, p)
        prov[p] = v
    left = sorted(set(names) - set(prov))
    assert len(blank) <= 1 and len(left) == len(blank), (blank, left)
    for (stt, v), p in zip(blank, left):
        print(f"  row {stt}: name not read, the province left over is {p}")
        prov[p] = v
    assert len(prov) == 34, (year, len(prov))
    s = sum(prov.values())
    assert s + FOREIGN_2026 == total, (s, total)
    print(f"  budget {year}: {len(prov)} provinces, sum {s:,} + {FOREIGN_2026:,} foreign suppliers = total {total:,}")
    return prov, url, lvl


def parse():
    DEPTH.mkdir(parents=True, exist_ok=True)
    nso = (ROOT / "data" / "interim" / "nso_dc" / "NGTK2025.txt").read_text(encoding="utf-8")
    line = next(l for l in nso.splitlines() if l.strip().startswith(NSO_EXPORTS_2025[0]))
    assert int(line.split()[-1]) == NSO_EXPORTS_2025[1], line
    exp_rows, bud_rows = [], []
    for y in CUS_FILES:
        d, url, lvl = parse_customs(y)
        if y == 2025:
            assert abs(sum(d.values()) / 1e6 - NSO_EXPORTS_2025[1]) < 1, sum(d.values())  # = NSO's national figure
        print(f"  exports {y}: {len(d)} provinces, sum {sum(d.values()):,} USD")
        exp_rows += [[p, lvl, y, v, "USD (merchandise exports, 12 months)", url, "preliminary"] for p, v in sorted(d.items())]
    for y in MOF_FILES:
        d, url, lvl = parse_budget(y)
        bud_rows += [[p, lvl, y, v, "million VND (State budget revenue in the province, estimate)", url, "estimate"]
                     for p, v in sorted(d.items())]
    for name, rows in (("exports_customs", exp_rows), ("budget_revenue_estimate", bud_rows)):
        for f in (DEPTH / f"{name}.csv",):
            with open(f, "w", newline="", encoding="utf-8") as fh:
                w = csv.writer(fh)
                w.writerow(HEAD)
                w.writerows(rows)
        print(f"  wrote {name}.csv ({len(rows)} rows)")


# --- build ----------------------------------------------------------------------------------------------------------

def read(name, year):
    return {r["province_std"]: float(r["value"]) for r in csv.DictReader(open(DEPTH / f"{name}.csv", encoding="utf-8"))
            if int(r["year"]) == year and r["level"] == "34"}


def build():
    from .ext_themes import lens
    W = World()
    abbr_of = {n: a for n, (a, _m) in NEW.items()}
    idx = {a: k for k, a in enumerate(W.states)}

    def per_hex(d, conv):
        by_state = {idx[abbr_of[p]]: conv(v) for p, v in d.items()}
        return [by_state.get(W.owner[i]) if W.owner[i] >= 0 else None for i in range(len(W.owner))]

    exp, bud = read("exports_customs", 2025), read("budget_revenue_estimate", 2026)
    assert len(exp) == 34 and len(bud) == 34
    hexes = RULES["hexes"]
    lenses = [
        lens("exports_customs", "economy", "Exports", "l-income", "🚢", "merchandise exports, $", "usd", "broadband",
             "neutral", "customs_province_trade", "2025",
             "Merchandise exports of 2025 (12 months), USD, by the province of the exporting enterprise: Vietnam Customs, "
             "form 019.T/BCB-TC, preliminary, by the 34 provinces. The 34 add up to NSO's national total ($475.1 billion).",
             per_hex(exp, round), scale="log", level="34",
             note=RULES["exports"] + " " + hexes),
        lens("budget_revenue", "economy", "Budget revenue", "l-income", "🏛️", "trillion VND, 2026 estimate", "float",
             "income", "neutral", "mof_budget_estimate", "2026 (est.)",
             "State budget revenue to be collected in the province in 2026, trillion VND: the Ministry of Finance's "
             "estimate (Decision 4035/QĐ-BTC of 4 December 2025, table 21/CK-NSNN, column 1), by the 34 provinces.",
             per_hex(bud, lambda v: round(v / 1e6, 2)), scale="log", level="34",
             note="An estimate (dự toán), not the amount collected. " + RULES["budget"] + " The provinces add up to "
                  "12.5 trillion VND less than the national total: revenue from foreign suppliers is not assigned to a "
                  "province. Not converted to dollars (no 2026 exchange rate yet). " + hexes),
    ]
    L = load_web("lenses.json")
    ids = {l["id"] for l in lenses}
    L["lenses"] = [l for l in L["lenses"] if l["id"] not in ids] + lenses
    write_web("lenses.json", L)
    print(f"    {len(lenses)} lenses appended: exports 2025 sum ${sum(exp.values()) / 1e9:,.1f}B, "
          f"budget 2026 sum {sum(bud.values()) / 1e6:,.1f} trillion VND")


if __name__ == "__main__" and sys.argv[1:] == ["parse"]:
    parse()
