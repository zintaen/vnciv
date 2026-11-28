"""Commune indicators, part 2 (communestats stream), attached to communes.json by ext_communes.build():

* Ethnic-minority and mountain area communes and their region (khu vực I, II, III), 2026–2030. The national list is
  published by the Ministry of Ethnic and Religious Affairs as one signed PDF per province (source `bdttg_dtts_2026`):
  Decision 60/QĐ-BDTTG (26 provinces) and 104/QĐ-BDTTG (6 provinces), amended by 255/QĐ-BDTTG. The PDFs have a text
  layer; they are parsed once with

    uv run --with pypdf python -m pipeline.build.communestats2 parse

  which writes data/stats/communes/dtts_2026.csv (every province's rows checked against its own summary rows). The
  build reads that CSV, applies 255/QĐ-BDTTG and matches each row to a unit by province and name.
* Schools and hospitals mapped in OpenStreetMap within each unit's outline (source `osm_poi`): what is mapped, not an
  official count."""
from __future__ import annotations

import csv
import re
import sys
from collections import Counter, defaultdict

import json

import numpy as np

from ..fetch import RAW, ROOT, manifest

SRC = RAW / "bdttg_dtts_2026"
CSV = ROOT / "data" / "stats" / "communes" / "dtts_2026.csv"
SOURCE = "bdttg_dtts_2026"
KV = ["I", "II", "III"]
DECISIONS = {
    "60": {"id": "60/QĐ-BDTTG", "date": "2026-01-29"},
    "104": {"id": "104/QĐ-BDTTG", "date": "2026-02-27"},
    "255": {"id": "255/QĐ-BDTTG", "date": "2026-05-08"},
}
# Lists whose summary rows disagree with their own detailed rows (the detailed rows are used; the parse stops on any
# other disagreement).
SUMMARY_ERRATA = {
    "104/HN": "The TỔNG CỘNG row gives 1 commune in the column 'khu vực I, II, III'; its 'Xã khu vực I' row and the "
              "list give 5.",
    "104/TNI": "The summary counts Tân Đông under khu vực I, the list under II; 255/QĐ-BDTTG corrects the summary to "
               "khu vực II.",
    "104/HCM": "The 25 wards are marked as in the ethnic-minority area with the khu vực column left empty; the summary "
               "puts the 25 in its 'Xã khu vực I' row. No region is stated for them (kv null).",
    "60/DLA": "Mountainous communes by region: the summary gives 13 in khu vực II and 48 in III; the list marks 14 and "
              "47 (both add up to the summary's total of 77).",
    "60/LDO": "The rows by region are impossible (38 mountainous communes of the 30 in khu vực I); the list agrees with "
              "the TỔNG CỘNG row (100 communes, 72 ethnic-minority, 97 mountainous).",
    "60/VLO": "The TỔNG CỘNG row gives 1 commune and 21 ethnic-minority; its rows by region (21 + 9, all ethnic-"
              "minority) and the list give 30 and 30.",
    "255/NAN": "The replacement list marks all 79 communes mountainous, as Decision 60's list and summary did; its "
               "summary gives 21, the communes mountainous but not in the ethnic-minority area (58 + 21 = 79 in every "
               "row).",
}

ROW = re.compile(r"^\s*(\d+)\s+(\S.*?)\s{2,}(III|II|I|1)(?=\s|$)(.*)$")  # "1": typed for I once (Quảng Ninh, Lương Minh)
ROW_NO_KV = re.compile(r"^\s*(\d+)\s+((?:Xã|Phường|Đặc khu)\s.*?)\s{2,}()([Xx](?:\s+[Xx])?\s*)$")  # khu vực left empty
SUM = re.compile(r"^\s*(?:I|[123])\s+(TỔNG CỘNG|Xã khu vực (?:III|II|I))\s*(.*)$")

RULES = {
    "dtts": "Each commune's 2026–2030 classification is as listed by the Ministry of Ethnic and Religious Affairs under "
            "Decree 272/2025/NĐ-CP: Decisions 60/QĐ-BDTTG (29 January 2026, 26 provinces) and 104/QĐ-BDTTG "
            "(27 February 2026, 6 provinces), with the province lists amended or replaced by 255/QĐ-BDTTG (8 May "
            "2026: Nghệ An's list replaced, one Khánh Hòa commune moved from khu vực I to III, Tây Ninh's summary "
            "corrected; its other annexes change villages only). Decisions 803 and 871/QĐ-BDTTG list villages and "
            "are not used.",
    "fields": "kv: 1, 2 or 3 for khu vực I, II, III (khu vực III: the especially disadvantaged communes; I: those "
              "that have largely caught up); dtts: 1 if marked as in the ethnic-minority area; mn: 1 if marked as "
              "mountainous. A unit not listed is outside the ethnic-minority and mountain areas (kv 0): the lists "
              "cover 32 provinces; Hưng Yên and Đồng Tháp have none.",
    "match": "Each listed name is matched to the unit of the same province with the same name (ignoring tone-mark "
             "placement and case), or else with the same letters without diacritics if that is unique in the province "
             "(matched_by_spelling, e.g. Đắk / Đăk), or else, for a name cut short in the PDF's table cell (Phường "
             "Xuân Hương -), the one unit of the province whose name begins with it (matched_by_prefix). The type word (Xã, Phường, Đặc khu) is not used: it differs for "
             "the communes that became wards in 2026 and in a few lists (listed_with_other_type). The build stops if a "
             "name matches no unit or two, or a unit twice.",
    "check": "Per province, the number of communes in khu vực I, II and III and the number marked ethnic-minority "
             "and mountainous agree with the list's own summary rows (exceptions in summary_errata).",
}


# --- parse (once, needs pypdf) ---------------------------------------------------------------------------------

def _header(lines):
    """(name, kv, dt, mn) character offsets of the column headers on a page (last group), or None."""
    for i, ln in enumerate(lines):
        dt = [m.start() for m in re.finditer(r"Dân tộc|Xã DTTS", ln)]
        mn = [m.start() for m in re.finditer(r"Miền núi|Xã MN\b", ln)]
        if dt and mn:
            near = lines[max(0, i - 3):i + 2]
            kv = [m.start() for l2 in near for m in re.finditer(r"II, III", l2)]
            nm = [m.start() for l2 in near for m in re.finditer(r"Tên xã", l2)]
            if kv and nm:
                return nm[0], kv[-1] + 2, dt[-1] + 4, mn[-1] + 3
    return None


def parse_file(path):
    """(kind, rows, summary). kind: 'list' (a full province list), 'amend' (rows changing some communes of an earlier
    list) or 'villages' (changes villages only). rows: [(tt, name, kv, dtts, mn)]; summary: {'total'|'I'|'II'|'III':
    (n, n_dtts, n_mn)} (the amended figures for 'amend').

    Columns: layout text keeps each page's horizontal spacing, but pages may be shifted and scaled against each other,
    so a mark's position is its distance from the row's khu vực numeral divided by the numeral's distance from the
    name; the two columns' positions are those of the rows marked in both (or, if none is, of the header)."""
    import pypdf
    pages = [p.extract_text(extraction_mode="layout") for p in pypdf.PdfReader(path).pages]
    flat = re.sub(r"\s+", " ", " ".join(pages))
    if re.search(r"DANH SÁCH Sửa đổi(?:, bổ sung)? Danh sách thôn", flat) and "Danh sách xã" not in flat:
        return "villages", [], {}
    kind = "amend" if re.search(r"DANH SÁCH Sửa đổi(?:, bổ sung)? Danh sách xã", flat) else "list"
    rows, summary, head, last = [], {}, None, None
    for page in pages:
        lines = page.splitlines()
        head = head or _header(lines)
        for ln in lines:
            m = SUM.match(ln)
            if m:
                key = "total" if m.group(1) == "TỔNG CỘNG" else m.group(1).split()[-1]
                summary[key] = [(int(x.group()), m.start(2) + x.start()) for x in re.finditer(r"\d+", m.group(2))]
                last = None
                continue
            m = ROW.match(ln) or ROW_NO_KV.match(ln)
            if m:
                tt, name, kv, rest = int(m.group(1)), m.group(2).strip(), m.group(3), m.group(4)
                kv_off, off, nm_off = (m.start(3) if kv else head[1]), m.start(4), m.start(2)
                if kind == "amend":  # an amendment row: the old values, then the new ones
                    new = re.search(r"(?<!\S)(III|II|I)(?!\S)", rest)
                    assert new, ln
                    kv, kv_off, off, rest = new.group(1), off + new.start(), off + new.end(), rest[new.end():]
                assert re.sub(r"\s|\b(?:X|x|DTTS|MN)\b", "", rest) == "", ln
                if re.search(r"DTTS|MN", rest):  # Lai Châu writes the column's name in place of X
                    marks = [-1 if t == "DTTS" else 999 for t in re.findall(r"\S+", rest)]
                else:
                    marks = [(off + x.start() - kv_off) / (kv_off - nm_off) for x in re.finditer(r"[Xx]", rest)]
                assert len(marks) <= 2, ln
                rows.append([tt, name, KV.index(kv.replace("1", "I")) + 1 if kv else None, marks])
                last = rows[-1]
                continue
            s = ln.strip()
            if last is not None and s and len(ln) - len(ln.lstrip()) > 4 and not re.search(r"\d|Ghi chú|Dấu", s) \
                    and len(s.split()) <= 3:  # a name wrapped onto the next line
                last[1] += " " + s
            elif s:
                last = None
    pairs = [r[3] for r in rows if len(r[3]) == 2 and r[3] != [-1, 999]]
    if pairs:
        dt, mn = sorted(p[0] for p in pairs)[len(pairs) // 2], sorted(p[1] for p in pairs)[len(pairs) // 2]
    else:
        assert head, path
        dt, mn = ((head[i] - head[1]) / (head[1] - head[0]) for i in (2, 3))
    assert mn - dt >= 0.1, (path, dt, mn)
    out = []
    for tt, name, kv, marks in rows:
        cols = ["dt" if abs(x - dt) < abs(x - mn) else "mn" for x in marks]
        assert len(set(cols)) == len(cols), (path, name, marks, dt, mn)
        if -1 in marks or 999 in marks:
            cols = ["dt" if x == -1 else "mn" for x in marks]
        assert all(abs(abs(x - dt) - abs(x - mn)) >= (mn - dt) / 4 for x in marks), (path, name, marks, dt, mn)
        out.append((tt, name, kv, int("dt" in cols), int("mn" in cols)))
    for k, v in list(summary.items()):  # amendments: the numbers under the new columns (right of their khu vực header)
        summary[k] = tuple(n for n, at in v if kind != "amend" or at >= head[1] - 4)
    return kind, out, summary


def check_summary(rows, summary, tag):
    """Per-region counts of rows vs the list's summary rows; returns the list of disagreements."""
    bad = []
    for key in ("total", "I", "II", "III"):
        rs = rows if key == "total" else [r for r in rows if r[2] == KV.index(key) + 1]
        got = (len(rs), sum(r[3] for r in rs), sum(r[4] for r in rs))
        want = summary.get(key)
        if want is None:
            continue
        # a summary row with empty cells has fewer numbers: it counts only the non-zero ones, in column order
        if len(want) < 3:
            ok = [x for x in got if x] == list(want) if want else not got[0]
        else:
            ok = got == tuple(want)
        if not ok:
            bad.append(f"{tag} {key}: list {got} vs summary {want}")
    return bad


def parse():
    out, amend_sums = [], {}
    for f in sorted(SRC.glob("qd*_*.pdf")):
        dec, prov = f.stem[2:].split("_")
        kind, rows, summary = parse_file(f)
        if kind == "amend":  # its summary is that of the amended list: checked below, after applying it
            amend_sums[prov] = summary
        bad = check_summary(rows, summary, f.stem) if kind == "list" else []
        if f"{dec}/{prov}" in SUMMARY_ERRATA:
            assert bad, f.stem
            print(f"  {f.stem}: summary erratum: {bad}")
        else:
            assert not bad, bad
        print(f"  {f.stem}: {kind}, {len(rows)} rows")
        for tt, name, kv, d, n in rows:
            out.append({"decision": dec, "province": prov, "kind": kind, "tt": tt, "name": name, "kv": kv,
                        "dtts": d, "mn": n, "file": f.name})
    CSV.parent.mkdir(parents=True, exist_ok=True)
    with open(CSV, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(out[0]))
        w.writeheader()
        w.writerows(out)
    base, amended = read_csv()
    for prov, summary in amend_sums.items():
        rows = [(r["tt"], r["name"], r["kv"], r["dtts"], r["mn"]) for r in base[prov]]
        bad = check_summary(rows, summary, f"{prov} after 255")
        assert not bad, bad
    print(f"wrote {CSV} ({len(out)} rows); amended by 255: {amended}")


# --- build ---------------------------------------------------------------------------------------------------------

def read_csv():
    """{province: [row]} in force today: 60/104 lists with the 255 replacements and amendments applied."""
    rows = list(csv.DictReader(CSV.read_text(encoding="utf-8").splitlines()))
    for r in rows:
        for k in ("tt", "kv", "dtts", "mn"):
            r[k] = int(r[k]) if r[k] != "" else None
    base = defaultdict(list)
    for r in rows:
        if r["decision"] in ("60", "104"):
            base[r["province"]].append(r)
    for prov in {r["province"] for r in rows if r["decision"] == "255" and r["kind"] == "list"}:
        base[prov] = [r for r in rows if r["decision"] == "255" and r["province"] == prov]
    amended = []
    for r in rows:
        if r["decision"] == "255" and r["kind"] == "amend":
            old = [x for x in base[r["province"]] if x["tt"] == r["tt"]]
            assert len(old) == 1 and _bare(old[0]["name"]) == _bare(r["name"]), r
            if (old[0]["kv"], old[0]["dtts"], old[0]["mn"]) != (r["kv"], r["dtts"], r["mn"]):
                amended.append({"province": r["province"], "name": r["name"], "from_kv": old[0]["kv"],
                                "to_kv": r["kv"]})
            old[0].update(kv=r["kv"], dtts=r["dtts"], mn=r["mn"], decision=old[0]["decision"] + "+255")
    return base, amended


def _bare(name, listed=True):
    from .ext_communes import name_key
    if not listed:
        return name_key(name)
    return name_key(re.sub(r"^(Xã|Xẫ|Phường|P\.|Đặc khu)\s+", "", name.strip()))


def _loose(name, listed=True):
    from ..admin import fold
    if not listed:
        return re.sub(r"[^a-z0-9]", "", fold(name))
    return re.sub(r"[^a-z0-9]", "", fold(re.sub(r"^(Xã|Xẫ|Phường|P\.|Đặc khu)\s+", "", name.strip())))


def _kind(name):
    m = re.match(r"^(Xã|Xẫ|Phường|P\.|Đặc khu)\s+", name.strip())
    return None if not m else 2 if m.group(1) == "Đặc khu" else 1 if m.group(1) in ("Phường", "P.") else 0


def attach(communes, changes):
    """Adds kv (0–3), dtts, mn to each commune; returns the file-level 'dtts' block."""
    base, amended = read_csv()
    changed = {i for c in changes for i in c["ids"]}
    idx = defaultdict(list)
    for c in communes:
        idx[(c["p"], _bare(c["n"], False))].append(c)
    loose = defaultdict(list)
    for c in communes:
        loose[(c["p"], _loose(c["n"], False))].append(c)
    hit, kind_note, by_spelling, by_prefix, miss = {}, [], [], [], []
    for prov, rs in base.items():
        for r in rs:
            cs = idx.get((prov, _bare(r["name"])), [])
            if not cs:  # another spelling (Đắk / Đăk, y / i): letters without diacritics, unique in the province
                cs = loose.get((prov, _loose(r["name"])), [])
                if len(cs) == 1:
                    by_spelling.append({"listed": r["name"], "id": cs[0]["id"], "unit": cs[0]["n"]})
            if not cs:  # a name cut short in the PDF's cell ('Phường Xuân Hương -'): the one unit it begins
                key = _bare(r["name"]).rstrip(" -")
                cs = [c for c in communes if c["p"] == prov and _bare(c["n"], False).startswith(key + " ")]
                if len(cs) == 1:
                    by_prefix.append({"listed": r["name"], "id": cs[0]["id"], "unit": cs[0]["n"]})
            if len(cs) != 1:
                miss.append(f"{prov} {r['name']!r}: {len(cs)} units")
                continue
            c = cs[0]
            k = _kind(r["name"])
            if k is not None and k != c["k"]:  # a 2026 commune → ward change, or the list's own type word
                kind_note.append({"listed": r["name"], "id": c["id"], "changed_2026": c["id"] in changed})
            assert c["id"] not in hit, f"{prov} {r['name']!r} listed twice"
            hit[c["id"]] = r
    assert not miss, miss
    for c in communes:
        r = hit.get(c["id"])
        c["kv"] = r["kv"] if r else 0
        c["dtts"] = r["dtts"] if r else 0
        c["mn"] = r["mn"] if r else 0
    by_prov = {}
    for prov in sorted(base):
        cs = [c for c in communes if c["p"] == prov]
        cnt = Counter(c["kv"] for c in cs)
        by_prov[prov] = {"units": len(cs), "listed": sum(c["id"] in hit for c in cs),
                         "kv1": cnt[1], "kv2": cnt[2], "kv3": cnt[3], "kv_not_stated": cnt[None],
                         "dtts": sum(c["dtts"] for c in cs), "mn": sum(c["mn"] for c in cs),
                         "decisions": sorted({r["decision"] for r in base[prov]})}
    cnt = Counter(c["kv"] for c in communes)
    man = manifest(SOURCE)
    return {
        "source": SOURCE, "retrieved": max(v["retrieved"] for v in man.values()) if man else None,
        "period": "2026–2030", "decisions": list(DECISIONS.values()), "rules": RULES,
        "summary_errata": SUMMARY_ERRATA,
        "amended_255": amended, "listed_with_other_type": kind_note, "matched_by_spelling": by_spelling,
        "matched_by_prefix": by_prefix,
        "count": {"units": len(communes), "listed": len(hit), "kv1": cnt[1], "kv2": cnt[2],
                  "kv3": cnt[3], "kv_not_stated": cnt[None], "dtts": sum(c["dtts"] for c in communes), "mn": sum(c["mn"] for c in communes),
                  "provinces": len(base)},
        "by_province": by_prov,
    }


# --- OpenStreetMap features per unit -------------------------------------------------------------------------------

OSM_LAYERS = {"schools": ("schools.json", "amenity=school"), "hospitals": ("hospitals.json", "amenity=hospital")}
OSM_RULE = ("Features tagged amenity=school (schools) or amenity=hospital (hospitals) in OpenStreetMap (source osm_poi), "
            "each counted in the unit whose full-resolution outline contains its point (a way's or relation's centre). "
            "This is what volunteers have mapped, not an official count: schools especially are mapped far more "
            "completely in cities than in the countryside, so a 0 means none mapped, not none there.")


def _points(name):
    pts = []
    for e in json.loads((RAW / "osm_poi" / name).read_text())["elements"]:
        c = (e.get("lon"), e.get("lat")) if e["type"] == "node" else ((e.get("center") or {}).get("lon"),
                                                                     (e.get("center") or {}).get("lat"))
        if c[0] is not None:
            pts.append(c)
    return np.array(pts, float).reshape(-1, 2)


def inside(polys, pts):
    """Boolean mask of pts (n, 2 lon/lat) inside a MultiPolygon's rings (even–odd over all rings, so holes are out)."""
    hit = np.zeros(len(pts), bool)
    x, y = pts[:, 0], pts[:, 1]
    for poly in polys:
        for ring in poly:
            r = np.asarray(ring, float)[:, :2]
            x0, y0, x1, y1 = r[:, 0], r[:, 1], np.roll(r[:, 0], -1), np.roll(r[:, 1], -1)
            for a, b, c, d in zip(x0, y0, x1, y1):
                if b == d:
                    continue
                cross = ((b > y) != (d > y)) & (x < (c - a) * (y - b) / (d - b) + a)
                hit ^= cross
    return hit


def osm_counts(units):
    """{layer: {code: count}} and {layer: (counted, total, retrieved)}."""
    out, meta = {}, {}
    boxes = []
    for u in units:
        ring = np.concatenate([np.asarray(r, float)[:, :2] for p in u["polys"] for r in p[:1]])
        boxes.append((ring[:, 0].min(), ring[:, 1].min(), ring[:, 0].max(), ring[:, 1].max()))
    for layer, (fname, _) in OSM_LAYERS.items():
        pts = _points(fname)
        taken = np.zeros(len(pts), bool)
        cnt = {}
        for u, (a, b, c, d) in zip(units, boxes):
            sel = np.nonzero(~taken & (pts[:, 0] >= a) & (pts[:, 0] <= c) & (pts[:, 1] >= b) & (pts[:, 1] <= d))[0]
            n = 0
            if len(sel):
                m = inside(u["polys"], pts[sel])
                taken[sel[m]] = True
                n = int(m.sum())
            cnt[u["code"]] = n
        out[layer] = cnt
        meta[layer] = {"mapped_in_vietnam": int(len(pts)), "in_a_unit": int(taken.sum()),
                       "retrieved": manifest("osm_poi").get(fname, {}).get("retrieved")}
    return out, meta


if __name__ == "__main__" and sys.argv[1:] == ["parse"]:
    parse()
