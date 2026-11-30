"""One command per periodic data update (docs/DATA_REFRESH.md).

    uv run python -m pipeline refresh --check            # what the weekly check sees (tools/freshness_check.py), with commands
    uv run python -m pipeline refresh <id>               # check → download → parse → diff → rebuild → tests → what to commit
    uv run python -m pipeline refresh <id> --dry-run     # stop after the change summary and the rebuild plan
    uv run python -m pipeline refresh <id> --force       # download and diff even when the check sees nothing newer
    uv run python -m pipeline refresh <id> --file PATH   # use a file (or a folder of files) downloaded by hand
    uv run python -m pipeline refresh <id> --install     # copy what the last run staged into data/ (after its manual steps)
    uv run python -m pipeline refresh <id> --build-only  # rebuild the affected builders, run the tests, list what to commit

A run downloads into data/interim/refresh/<id>/ (gitignored) and installs into data/raw / data/stats only when the change
needs no code edit. When it does (a new period label, a new resolution, a new year's weights, a scanned table...), the
run stops after the change summary with numbered manual steps and never guesses. Nothing is committed.
Exit status: 0 done or nothing new, 1 error, 2 tests failed, 3 manual steps needed.
"""
from __future__ import annotations

import csv
import datetime as dt
import hashlib
import json
import re
import shutil
import subprocess
import sys
import time
import unicodedata
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

from .fetch import RAW, ROOT, UA

STATS = ROOT / "data" / "stats"
STAGE = ROOT / "data" / "interim" / "refresh"
CMD = "uv run python -m pipeline refresh"


class Manual(Exception):
    """The refresh cannot go on by itself: the message (and the steps) say what a person must do."""

    def __init__(self, msg, steps=()):
        super().__init__(msg)
        self.steps = list(steps)


class NothingNew(Manual):
    """The publisher has no newer release yet: nothing to do."""


def fc():
    """tools/freshness_check.py, the weekly check (stdlib only: it also runs in GitHub Actions without uv)."""
    sys.path.insert(0, str(ROOT))
    from tools import freshness_check
    return freshness_check


# --- tables and their diff ------------------------------------------------------------------------------------------
# A table is {(series, period, unit): value}; period is "" when the source has no time axis. All key parts are str.

def diff(old, new):
    o, n = set(old), set(new)
    per = lambda t: {(s, p) for s, p, _ in t if p != ""}
    units = lambda t: {(s, u) for s, _, u in t}
    return {"added": sorted(n - o), "removed": sorted(o - n),
            "changed": [(k, old[k], new[k]) for k in sorted(o & n) if old[k] != new[k]],
            "new_periods": sorted(per(new) - per(old)), "removed_periods": sorted(per(old) - per(new)),
            "new_units": sorted(units(new) - units(old)), "removed_units": sorted(units(old) - units(new))}


def is_empty(d):
    return not (d["added"] or d["removed"] or d["changed"])


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _fmt(v):
    return f"{v:,.4g}" if isinstance(v, float) else f"{v:,}" if _num(v) else str(v)


def _short(items, limit):
    items = list(items)
    return ", ".join(items[:limit]) + (f" and {len(items) - limit} more" if len(items) > limit else "")


def summary(d, new, limit=12):
    """The human-readable change summary: new and removed periods, new and removed units, changed values, and for
    every new period the biggest moves against the series' previous period."""
    if is_empty(d):
        return ["No change: the new release has exactly the data we have."]
    out = []
    by = lambda pairs: {s: [x for s2, x in pairs if s2 == s] for s in dict.fromkeys(s for s, _ in pairs)}
    for s, ps in by(d["new_periods"]).items():
        n = sum(1 for k in d["added"] if k[0] == s and k[1] in ps)
        out.append(f"New period in {s}: {', '.join(ps)} ({n} values)")
    for s, ps in by(d["removed_periods"]).items():
        out.append(f"Period gone from {s}: {', '.join(ps)}")
    for s, us in by(d["new_units"]).items():
        out.append(f"New in {s} ({len(us)}): {_short(us, limit)}")
    for s, us in by(d["removed_units"]).items():
        out.append(f"Removed from {s} ({len(us)}): {_short(us, limit)}")
    if d["changed"]:
        rel = lambda c: abs(c[2] - c[1]) / (abs(c[1]) or 1) if _num(c[1]) and _num(c[2]) else 0
        ch = sorted(d["changed"], key=rel, reverse=True)
        out.append(f"Changed values ({len(ch)}):")
        out += [f"  {s} · {p or '-'} · {u}: {_fmt(a)} → {_fmt(b)}" for (s, p, u), a, b in ch[:limit]]
        if len(ch) > limit:
            out.append(f"  … and {len(ch) - limit} more")
    np_, nu = set(d["new_periods"]), set(d["new_units"])
    loose = [k for k in d["added"] if (k[0], k[1]) not in np_ and (k[0], k[2]) not in nu]
    if loose:
        out.append(f"Values filled in ({len(loose)}): " + _short((f"{s} · {p or '-'} · {u}" for s, p, u in loose), limit))
    for s, p in d["new_periods"]:
        prev = max((p2 for s2, p2, _ in new if s2 == s and p2 < p), default=None)
        if prev is None:
            continue
        mv = [(u, new[(s, prev, u)], new[(s, p, u)]) for s2, p2, u in new
              if s2 == s and p2 == p and (s, prev, u) in new and _num(new[(s, prev, u)]) and _num(new[(s, p, u)])]
        mv.sort(key=lambda m: abs(m[2] - m[1]), reverse=True)
        if mv:
            out.append(f"Biggest moves in {s}, {prev} → {p}: " + "; ".join(f"{u} {_fmt(a)} → {_fmt(b)}" for u, a, b in mv[:5]))
    return out


# --- the builders a change touches ----------------------------------------------------------------------------------

def downstream():
    """builder → the builders that read what it writes (and must run after it)."""
    from .build import full_order
    here = Path(__file__).parent / "build"
    # lenses.py rewrites lenses.json from scratch and writes _storms: every ext_* builder that appends to lenses.json or
    # reads _storms must run again, then disasters (reads _storms) and indicators (reads and frames lenses.json)
    lens_readers = [n for n in full_order() if n.startswith("ext_")
                    and re.search(r"lenses\.json|\"_storms\"", (here / f"{n}.py").read_text(encoding="utf-8"))]
    return {"stats": ["cities", "citizens", "districts", "lenses", "indicators"],
            "cities": ["districts", "places", "trade", "ext_motion"],
            "infrastructure": ["districts", "trade", "ext_motion"],
            "lenses": lens_readers + ["disasters", "indicators"],
            "disasters": ["ext_seasons", "indicators"],
            "trade": ["ext_motion"],
            "ext_env": ["ext_living", "indicators"],
            "ext_depth_indicators": ["indicators"]}


def plan(builders):
    """The builders to run, in pipeline/build/__init__.py order: the given ones, everything downstream of them, and
    catalog (sources.json carries each file's retrieved date). pack runs by itself whenever lenses.json is written."""
    from .build import full_order
    down, seen, todo = downstream(), {"catalog"}, list(builders)
    while todo:
        b = todo.pop()
        if b not in seen:
            seen.add(b)
            todo += down.get(b, [])
    order = full_order()
    unknown = seen - set(order)
    assert not unknown, f"unknown builders: {sorted(unknown)}"
    return [n for n in order if n in seen]


# --- staging --------------------------------------------------------------------------------------------------------

def stage_dir(sid, clean=False):
    d = STAGE / sid
    if clean and d.exists():
        shutil.rmtree(d)
    d.mkdir(parents=True, exist_ok=True)
    return d


def _record(stage, name, url, dests, note=None):
    p = stage / "STAGED.json"
    rec = json.loads(p.read_text()) if p.exists() else []
    rec = [r for r in rec if r["name"] != name] + [{"name": name, "url": url, "dests": dests, "note": note}]
    p.write_text(json.dumps(rec, indent=1, ensure_ascii=False))


def download(stage, url, name, dests, data=None, headers=None, note=None, local=None):
    """Save url (or the hand-downloaded file `local`) as stage/name; dests are the paths (relative to the repo) it is
    copied to by install()."""
    path = stage / name
    if local:
        shutil.copyfile(local, path)
        note = f"downloaded by hand ({Path(local).name})" + (f"; {note}" if note else "")
    else:
        # URLs scraped from the sources' pages (yearbook, PCI): web only (urllib would also read file:// and ftp://)
        if not re.match(r"https?://", url, re.I):
            raise ValueError(f"not a web URL: {url!r}")
        print(f"  ↓ {url}")
        req = urllib.request.Request(url, data=data, headers={**UA, **(headers or {})})
        for attempt in range(4):  # rate limits (Wikipedia 429, busy servers 503): wait as told, then retry
            try:
                with urllib.request.urlopen(req, timeout=600) as r, open(path, "wb") as f:
                    shutil.copyfileobj(r, f)
                break
            except urllib.error.HTTPError as e:
                if e.code not in (429, 503) or attempt == 3:
                    raise
                time.sleep(min(int(e.headers.get("Retry-After") or 0) or 10 * (attempt + 1), 120))
    _record(stage, name, url, dests, note)
    return path


def note(stage, text):
    with open(stage / "NOTES.txt", "a", encoding="utf-8") as f:
        f.write(text.rstrip() + "\n")


def install(sid):
    """Copy the staged files to their places; a file under data/raw/<source>/ gets its manifest entry (url, retrieved,
    sha256, bytes, note), as pipeline/fetch.py writes them."""
    stage = STAGE / sid
    rec = json.loads((stage / "STAGED.json").read_text()) if (stage / "STAGED.json").exists() else []
    if not rec:
        raise Manual(f"nothing staged for {sid}: run `{CMD} {sid}` first")
    for r in rec:
        data = (stage / r["name"]).read_bytes()
        for dest in r["dests"]:
            to = ROOT / dest
            to.parent.mkdir(parents=True, exist_ok=True)
            to.write_bytes(data)
            print(f"  → {dest}")
            if to.parent.parent == RAW:
                mp = to.parent / "manifest.json"
                man = json.loads(mp.read_text()) if mp.exists() else {}
                man[to.name] = {"url": r["url"], "retrieved": dt.date.today().isoformat(),
                                "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)} | (
                                    {"note": r["note"]} if r.get("note") else {})
                mp.write_text(json.dumps(man, indent=1, ensure_ascii=False))


# --- the sources ----------------------------------------------------------------------------------------------------

def _read_csv(path):
    return list(csv.DictReader(open(path, encoding="utf-8")))


def _f(v):
    return float(v) if re.fullmatch(r"-?\d+(\.\d+)?", str(v)) else v


def _one_local(local, pattern, what):
    if not local:
        return None
    hit = [p for p in local if re.fullmatch(pattern, p.name)]
    if len(hit) != 1:
        raise ValueError(f"--file must be one {what} named like {pattern!r}; got {[p.name for p in local]}")
    return hit[0]


# World Bank exchange rate --------------------------------------------------------------------------------------------

def wb_fetch(stage, local):
    url = f"https://api.worldbank.org/v2/country/VNM/indicator/PA.NUS.FCRF?format=json&date=2010:{dt.date.today().year}"
    p = download(stage, url, "wb_fx.json", ["data/raw/wb_fx.json", "data/stats/wb_fx.json"],
                 local=_one_local(local, r"wb_fx\.json", "World Bank API answer"))
    d = json.loads(p.read_text())
    assert d[1] and all(r["indicator"]["id"] == "PA.NUS.FCRF" and r["countryiso3code"] == "VNM" for r in d[1]), "not the VND rate"


def wb_table(path):
    return {("VND per USD (PA.NUS.FCRF)", r["date"], "Viet Nam"): r["value"] for r in json.loads(path.read_text())[1]
            if r["value"] is not None}


# NSO monthly report --------------------------------------------------------------------------------------------------

MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()


def monthly_fetch(stage, local):
    f = fc()
    if local:
        p = _one_local(local, r".*thang-\d{1,2}\.\d{4}\.xlsx", "NSO monthly workbook (…Bieu-thang-M.YYYY.xlsx)")
        (y, m), url = f.month_of(p.name), f"(downloaded by hand) {p.name}"
    else:
        found = f.nso_monthly_latest()
        if not found:
            raise NothingNew("NSO's media library lists no monthly workbook (…Bieu-thang-M.YYYY.xlsx)")
        (y, m), url = found
        p = None
    xlsx = download(stage, url, f"Bieu-thang-{m}.{y}.xlsx", [f"data/raw/nso_monthly/Bieu-thang-{m}.{y}.xlsx"], local=p)
    import openpyxl
    from .admin import NEW
    from .nso.names import key
    wb = openpyxl.load_workbook(xlsx, data_only=True, read_only=True)
    nfc = lambda s: unicodedata.normalize("NFC", s)
    sheets = {nfc(n): n for n in wb.sheetnames}
    grdp = [n for n in sheets if "GRDP" in n]
    if grdp:
        note(stage, f"The workbook has the quarterly GRDP sheet {grdp[0]!r}: its columns change with the quarter, so it is "
                    "not parsed here. Read its header and add rows to pipeline/nso/se2026.py SPECS.")
    sh = next((sheets[n] for n in sheets if "LĐCN" in n), None)
    if not sh:
        raise Manual(f"no industrial-employment sheet (…LĐCN…) in {xlsx.name}; sheets: {wb.sheetnames}")
    kn = {key(n).replace("thừathiên", ""): n for n in NEW}
    rows, head = [], []
    for r in wb[sh].iter_rows(values_only=True):  # pipeline/nso/se2026.py: column 2 of the non-empty cells of a province row
        r = [c for c in r if c is not None]
        s = kn.get(key(r[0].strip()).replace("thừathiên", "")) if r and isinstance(r[0], str) else None
        if s and len(r) > 2 and isinstance(r[2], (int, float)):
            if s not in [x[2] for x in rows]:
                rows.append((r[0].strip(), round(r[2], 2), s))
        elif not rows:
            head += [str(c) for c in r]
    head = " | ".join(head)
    note(stage, f"Sheet {sh!r} header: {head[:600]}")
    if not re.search(rf"\b0?1\s*[/.-]\s*0?{m}\s*[/.-]\s*{y}\b", head):
        raise Manual(f"the {sh!r} header does not state the date 1/{m}/{y}, so the period label cannot be confirmed "
                     f"(header: {head[:300]!r})", ["Open the workbook, read the sheet's date and parse it by hand with "
                                                    "pipeline/nso/se2026.py (add its SPECS row)."])
    status = " (est.)" if "ước tính" in head.lower() else " (prel.)" if "sơ bộ" in head.lower() else ""
    if not status:
        note(stage, "The header names no status (Ước tính / Sơ bộ): the period label carries none; check it.")
    if len(rows) != 34:
        raise Manual(f"{sh!r}: {len(rows)} provinces matched, expected 34")
    name = f"industrial_employment_index_{MONTHS[m - 1]}{y}.csv"
    with open(stage / name, "w", newline="", encoding="utf-8") as g:
        w = csv.writer(g)
        w.writerow(["province_name_vi", "value", "year", "unit", "source_url", "province_std"])
        for nm, v, s in rows:
            w.writerow([nm, v, f"{y}-{m:02d}-01{status}", f"index, same date {y - 1} = 100 (industrial enterprises)",
                        f"{url} (sheet {sh.strip()})", s])
    _record(stage, name, url, [f"data/stats/p34_2026/{name}"])


def p34_2026_table(files):
    out = {}
    for f in files:
        for r in _read_csv(f):
            out[(r["unit"], r["year"], r["province_std"])] = _f(r["value"])
    return out


def monthly_current():
    return p34_2026_table(sorted((STATS / "p34_2026").glob("industrial_employment_index_*.csv"))
                          + sorted((STATS / "p34_2026").glob("grdp_growth_*.csv")))


def monthly_blocking(d, stage):
    if not d["new_periods"]:
        return []
    new = [r["name"] for r in json.loads((stage / "STAGED.json").read_text()) if r["name"].endswith(".csv")]
    return [f"The new CSV is staged: {', '.join(new)}. Point pipeline/build/stats.py \"industry_jobs_2026\" at it "
            "(p34_2026/<file stem>) and set its year label in YEARS.",
            "pipeline/build/lenses.py, lens industry_jobs_2026: its year and the date in its description; the 'NSO "
            "monthly report <month>' credit line.",
            "pipeline/build/catalog.py: the nso_monthly_2026 entry (title, description, files: add the new workbook's "
            "url, which the weekly check reads) and its VINTAGE.",
            "data/stats/SOURCES.md section 2; tools/i18n/vi-data-*.json for every changed string, then "
            "`python3 tools/i18n/gen.py` (must end 'untranslated 0').",
            "A quarter-end report (March, June, September, December) also has the GRDP sheet (see the notes above): add "
            "it to pipeline/nso/se2026.py SPECS. December's full-year growth replaces 9-month growth: the field "
            "growth_9m2026 is a contract (docs/DATA_CONTRACTS.md, web/js readers), so renaming it is a code change.",
            f"`{CMD} nso_monthly_2026 --install`, then `{CMD} nso_monthly_2026 --build-only`."]


# IBTrACS ---------------------------------------------------------------------------------------------------------------

def ibtracs_fetch(stage, local):
    from .sources import BY_ID
    url, name = BY_ID["ibtracs"]["files"][0]
    download(stage, url, name, [f"data/raw/ibtracs/{name}"], local=_one_local(local, re.escape(name), "IBTrACS CSV"))


def storms(path, since=1980, box=(3, 27, 98, 122)):
    """{("storms", season, "SID NAME"): "TRACK_TYPE, n fixes in the map window"} of every storm since `since` with a fix
    in the window lenses.py uses (3–27°N, 98–122°E)."""
    fixes, kind = {}, {}
    with open(path, newline="") as f:
        r = csv.reader(f)
        head = next(r)
        next(r)
        ix = {k: head.index(k) for k in ("SID", "SEASON", "NAME", "LAT", "LON", "TRACK_TYPE")}
        for row in r:
            if int(row[ix["SEASON"]]) < since:
                continue
            lat, lon = float(row[ix["LAT"]]), float(row[ix["LON"]])
            if box[0] < lat < box[1] and box[2] < lon < box[3]:
                k = ("storms", row[ix["SEASON"]], f"{row[ix['SID']]} {row[ix['NAME']]}")
                fixes[k] = fixes.get(k, 0) + 1
                kind[k] = row[ix["TRACK_TYPE"]]
    return {k: f"{kind[k]}, {n} fixes in the map window" for k, n in fixes.items()}


# Wikipedia air routes --------------------------------------------------------------------------------------------------

AIR = RAW / "wikipedia_air_routes"
ARTICLE = r"(en|vi)_[A-Z]{3}\.json"


def air_fetch(stage, local):
    from .sources import BY_ID
    for url, name in BY_ID["wikipedia_air_routes"]["files"]:
        if re.fullmatch(ARTICLE, name):
            hand = next((p for p in local or [] if p.name == name), None)
            if local and not hand:
                continue  # a partial hand download: only the given articles change
            download(stage, url, name, [f"data/raw/wikipedia_air_routes/{name}"], local=hand)
            time.sleep(0 if hand else 1)  # Wikipedia API etiquette: one request at a time, paced


def air_table(folder):
    """{(article, "", "airline → destination"): "flags (note)"} of every row of the airlines-and-destinations tables."""
    from . import airtables
    out = {}
    for p in sorted(folder.glob("*.json")):
        if not re.fullmatch(ARTICLE, p.name):
            continue
        rows = airtables.en_rows if p.name.startswith("en") else airtables.vi_rows
        art = p.stem.replace("_", ":")
        for airline, dests in rows(airtables.revision(p)[0]):
            for target, _label, flags, nt in dests:
                out[(art, "", f"{airline} → {target}")] = ", ".join(sorted(flags)) + (f" ({nt})" if nt else "")
    return out


def air_current_for(stage):
    """The installed tables of the articles staged (a partial hand download compares only those)."""
    staged = {p.name for p in stage.glob("*.json") if re.fullmatch(ARTICLE, p.name)}
    t = air_table(AIR)
    return {k: v for k, v in t.items() if k[0].replace(":", "_") + ".json" in staged}


def air_after_install():
    """The link lookups (stage 2) and their IATA codes (stage 3) follow the new tables: fetch them again."""
    from . import fetch, sources_fresh2
    for _ in range(2):  # pass 1: links of the new tables; pass 2: iata.json for the items those links resolve to
        for url, name in sources_fresh2._resolve_files():
            fetch.download("wikipedia_air_routes", url, name, force=True)


# NSO administrative-unit register (DVHC) ---------------------------------------------------------------------------

def dvhc_fetch(stage, local):
    hand = _one_local(local, r"DanhMucPhuongXa_\d{4}-\d\d-\d\d\.xml", "register answer")
    day = dt.date.fromisoformat(hand.stem.split("_")[1]) if hand else dt.date.today()
    body = ('<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">'
            f'<soap:Body><DanhMucPhuongXa xmlns="http://tempuri.org/"><DenNgay>{day:%d/%m/%Y}</DenNgay>'
            '<Tinh></Tinh><QuanHuyen></QuanHuyen><NguoiYeuCau></NguoiYeuCau></DanhMucPhuongXa></soap:Body></soap:Envelope>')
    name = f"DanhMucPhuongXa_{day}.xml"
    download(stage, f"https://danhmuchanhchinh.nso.gov.vn/DMDVHC.asmx#DanhMucPhuongXa?DenNgay={day:%d/%m/%Y}", name,
             [f"data/raw/nso_dvhc/{name}"], data=body.encode(),
             headers={"Content-Type": "text/xml; charset=utf-8", "SOAPAction": '"http://tempuri.org/DanhMucPhuongXa"'},
             note=f"SOAP 1.1 POST, action http://tempuri.org/DanhMucPhuongXa, DenNgay={day:%d/%m/%Y} (the list in force on that date)",
             local=hand)


def dvhc_table(path):
    units = {t.findtext("MaPhuongXa"): t for t in ET.parse(path).getroot().iter("TABLE")}
    if not units:
        raise Manual(f"{path.name}: the register answered with no units")
    return {("register", "", c): f"{(t.findtext('LoaiHinh') or '').strip()} · {t.findtext('TenPhuongXa')} · province "
            f"{t.findtext('MaTinh')}" for c, t in units.items()}


def dvhc_date():
    """The register date the map matches (pipeline/build/ext_communes.py NSO_DATE)."""
    src = (Path(__file__).parent / "build" / "ext_communes.py").read_text(encoding="utf-8")
    return re.search(r'NSO_DATE = "(\d{4}-\d\d-\d\d)"', src)[1]


def dvhc_blocking(d, stage):
    return [] if is_empty(d) else [
        "Find the resolution behind each change (National Assembly Standing Committee, vanban.chinhphu.vn / "
        "xaydungchinhsach.chinhphu.vn) and add its text as evidence to pipeline/sources_communes388.py (nq_wards_2026 "
        "files), then download it.",
        "pipeline/build/ext_communes.py: a RESOLUTIONS entry per resolution (id, by, province, adopted, effective, n, "
        "kind_from, kind_to, evidence phrases) and NSO_DATE = the staged register's date. A unit added or removed (not "
        "only retyped) needs outlines too: vn_wards_gis has none for it, so stop and ask before going on.",
        "pipeline/sources_communes388.py nso_dvhc (files, description), pipeline/build/catalog.py VINTAGE nso_dvhc, "
        "README.md (Communes layer row: counts and date), docs/DATA_CONTRACTS.md if a shape changes; translate new "
        "strings (tools/i18n, gen.py).",
        f"`{CMD} nso_dvhc --install`, then `{CMD} nso_dvhc --build-only`."]


# Official commune statistics (sapnhap.bando.com.vn) ----------------------------------------------------------------

SAPNHAP = RAW / "sapnhap_bando_official"


def sapnhap_fetch(stage, local):
    """Replays every POST that data/raw/sapnhap_bando_official/manifest.json records ("<endpoint>#<form>")."""
    man = json.loads((SAPNHAP / "manifest.json").read_text())
    for name, m in man.items():
        if "#" not in m["url"]:
            note(stage, f"{name}: {m.get('note', 'saved by hand')} - not refreshed; export it again by hand if the "
                        "province totals changed.")
            continue
        endpoint, form = m["url"].split("#", 1)
        hand = next((p for p in local or [] if p.name == name), None)
        if local and not hand:
            continue
        download(stage, m["url"], name, [f"data/raw/sapnhap_bando_official/{name}"], data=form.encode(),
                 headers={"Content-Type": "application/x-www-form-urlencoded"}, note=m.get("note"), local=hand)


def sapnhap_table(folder, only=None):
    """{(field, "", "code name"): value} of every unit of the per-province answers (as communestats.read_source)."""
    num = lambda s: float(str(s).replace(".", "").replace(",", "."))
    out = {}
    for f in sorted(folder.glob("co_bangbieu_*.txt")):
        if only is not None and f.name not in only:
            continue
        prov, units = f.read_text(encoding="utf-8").split(".synt.", 1)
        for r in json.loads(units):
            u = f"{r['ma']} {r['ten']}"
            out[("area_km2", "", u)] = num(r["dientichkm2"])
            out[("population_2025", "", u)] = int(str(r["dansonguoi"]).replace(".", "")) if r["dansonguoi"] else None
            out[("resolution", "", u)] = r["cancu"]
    return out


def sapnhap_blocking(d, stage):
    return [] if is_empty(d) else [
        "pipeline/build/communestats.py: AS_OF and every 'retrieved 28 November 2026' in RULES; "
        "pipeline/sources_communestats.py (description); pipeline/build/catalog.py VINTAGE sapnhap_bando_official; "
        "docs/DATA_CONTRACTS.md (communes.json, 'retrieved …'); translate changed strings (tools/i18n, gen.py).",
        "If province totals moved, export the 34-province table again by hand (the page's 'Xuất Excel') as "
        "bangbieu_vn_provinces.xlsx (see NOTES).",
        f"`{CMD} sapnhap_bando_official --install`, then `{CMD} sapnhap_bando_official --build-only` (the build stops "
        "if a province's checks fail: read its message, never loosen a check to pass)."]


# Customs exports by province -----------------------------------------------------------------------------------------

def customs_year():
    from .build.ext_depth_indicators import CUS_FILES
    return max(CUS_FILES) + 1


def customs_fetch(stage, local):
    year = customs_year()
    hand = _one_local(local, rf"{year}-t12-4\(?vn-sb\)?\.pdf", f"Customs December {year} PDF")
    url = None if hand else fc().customs_find(year)
    if not hand and not url:
        raise NothingNew(f"Customs has not published the December {year} issue yet (probed January and February {year + 1}).")
    download(stage, url or f"(downloaded by hand) {hand.name}", f"{year}-t12-4vn-sb.pdf",
             [f"data/raw/customs_province_trade/{year}-t12-4vn-sb.pdf"], local=hand)


def customs_new(stage):
    try:
        import pypdf
    except ImportError:
        raise Manual("reading the Customs PDF needs pypdf", [f"`uv run --with pypdf python -m pipeline refresh customs_province_trade`"])
    from .build.ext_depth_indicators import ROW, new_name
    year = customs_year()
    txt = "\n".join(p.extract_text(extraction_mode="layout") for p in pypdf.PdfReader(stage / f"{year}-t12-4vn-sb.pdf").pages)
    if not ("TRỊ GIÁ XUẤT, NHẬP KHẨU" in txt and f"năm{year}" in txt.replace(" ", "") and "Đơn vị tính: USD" in txt):
        raise Manual(f"the PDF is not the {year} table by province in USD (title, year or unit missing)")
    out = {}
    for line in txt.splitlines():
        m = ROW.match(line.strip())
        if m:
            p = new_name(m[1].strip())
            if not p:
                raise Manual(f"unknown province name in the Customs table: {m[1].strip()!r}")
            out[("exports, USD, 12 months (34 provinces)", str(year), p)] = float(int(m[3].replace(".", "")))
    if len(out) != 34:
        raise Manual(f"{len(out)} province rows read from the {year} table, expected 34 (layout changed?)")
    return out


def customs_current():
    return {(f"exports, USD, 12 months ({r['level']} provinces)", r["year"], r["province_std"]): float(r["value"])
            for r in _read_csv(STATS / "depth" / "exports_customs.csv")}


def customs_blocking(d, stage):
    y = customs_year()
    return [f"pipeline/build/ext_depth_indicators.py: add {y} to CUS_FILES (file name, the url path under TONG_CUC, "
            "\"34\"); move the exports lens to the new year (year, description); the national-total check uses NSO's "
            f"yearbook figure for {y}: until that yearbook is out, say so in the lens note instead of checking.",
            f"`{CMD} customs_province_trade --install`, then "
            "`uv run --with pypdf --with pymupdf --with rapidocr_onnxruntime python -m pipeline.build.ext_depth_indicators parse`.",
            "pipeline/sources_depth.py (title, description, files); translate changed strings (tools/i18n, gen.py); "
            "README counts if a lens is added.",
            f"`{CMD} customs_province_trade --build-only`."]


# PCI ------------------------------------------------------------------------------------------------------------------

def pci_year():
    return max(int(p.stem.rsplit("_", 1)[1]) for p in (STATS / "p34").glob("pci_*.csv"))


def pci_fetch(stage, local):
    year = pci_year() + 1
    hand = _one_local(local, rf"du_lieu_pci_{year}\.xlsx", f"PCI {year} data workbook")
    files = {} if hand else fc().pci_latest().get(year, {})
    if not hand and "Du lieu" not in files:
        raise NothingNew(f"pcivietnam.vn links no PCI {year} data workbook yet (VCCI publishes in spring).")
    download(stage, files.get("Du lieu", f"(downloaded by hand) {hand and hand.name}"), f"du_lieu_pci_{year}.xlsx",
             [f"data/raw/pci/du_lieu_pci_{year}.xlsx"], local=hand)
    if "Bao cao" in files:
        download(stage, files["Bao cao"], f"bao_cao_pci_{year}.pdf", [f"data/raw/pci/bao_cao_pci_{year}.pdf"])


def pci_new(stage):
    import openpyxl
    from .admin import NEW, fold
    year = pci_year() + 1
    rows = list(openpyxl.load_workbook(stage / f"du_lieu_pci_{year}.xlsx", read_only=True, data_only=True)["PCI"]
                .iter_rows(values_only=True))
    head = rows[0]
    if not (str(head[1]).startswith("Chỉ số 1: Gia nhập") and str(head[9]).startswith("Chỉ số 9")):
        raise Manual(f"sheet PCI's columns differ from PCI {year - 1}'s: {head[:11]}")
    names = {fold(n): n for n in NEW}
    out = {}
    for r in rows[1:]:
        if r and r[0] and len(r) >= 11 and fold(r[0]) in names:
            for k in range(1, 10):
                out[(f"PCI sub-index {k} (1-10)", str(year), names[fold(r[0])])] = round(float(r[k]), 4)
    return out


def pci_current():
    y = pci_year()
    return {(f"PCI sub-index {k} (1-10)", str(y), r["province_std"]): round(float(r[f"sub{k}"]), 4)
            for r in _read_csv(STATS / "p34" / f"pci_{y}.csv") for k in range(1, 10)}


def pci_blocking(d, stage):
    y = pci_year() + 1
    return [f"VCCI publishes the sub-indices, not the composite: read the weights and the rank-group cut-offs in the "
            f"PCI {y} report (staged bao_cao_pci_{y}.pdf), cite their pages, and add a pipeline/nso/pci{y}.py "
            "like pci2025.py (it must reproduce every published rank group).",
            f"`{CMD} pci --install`, then `uv run python -m pipeline.nso.pci{y}` (writes data/stats/p34/pci_{y}.csv and "
            "the pci_series.csv rows).",
            "pipeline/build/stats.py (the pci field and its year), pipeline/build/lenses.py (pci lens title and "
            "description), pipeline/build/indicators.py BREAKS['pci'] (a method change needs its series note), "
            "pipeline/build/catalog.py (pci entry, VINTAGE); translate changed strings (tools/i18n, gen.py).",
            f"`{CMD} pci --build-only`."]


# Sources refreshed by hand only ------------------------------------------------------------------------------------

def yearbook_fetch(stage, local):
    f = fc()
    ours = int(re.search(r"Yearbook (\d{4})", f.SRC["nso_yearbook"]["vintage"])[1])
    found = {} if local else {y: u for y, u in f.yearbook_latest().items() if y > ours}
    hand = local[0] if local else None
    if not hand and not found:
        raise NothingNew(f"no Statistical Yearbook newer than {ours} is listed on nso.gov.vn")
    y = max(found) if found else ours + 1
    url = found.get(y, f"(downloaded by hand) {hand and hand.name}")
    download(stage, url, f"NGTK{y}.pdf", [f"data/raw/nso_yearbook/NGTK{y}.pdf"], local=hand)


YEARBOOK_STEPS = [
    "The yearbook is a 1,500-page PDF whose tables move between editions: parse it with the scripts in pipeline/nso/ "
    "as data/stats/SOURCES.md section 1 describes. Text: `uv run --with pypdf python pipeline/nso/ext.py "
    "data/interim/refresh/nso_yearbook/NGTK<Y>.pdf data/interim/nso_dc/NGTK<Y>.txt`; tables: `dump.py` (first appendix "
    "page), `emit.py` with spec63 / spec34 (update their page numbers and year labels), `derive2025.py`, `series.py`, "
    "then `backfill.py` and `cross.py` (every summable table must match the national row within 0.1%).",
    "Check each table's status (Sơ bộ = prel, Ước tính = est, final) and footnotes: a definition change becomes the "
    "series' note in pipeline/build/indicators.py BREAKS (e.g. poverty standard, ICLS19 labour, census revisions).",
    "Since 2025 some indicators exist only for the 34 provinces: keep levels \"63\" and \"34\" apart (never sum or "
    "split across them by hand).",
    "Point pipeline/build/stats.py at the new folder, update year labels in lenses.py, catalog.py (nso_yearbook), "
    "data/stats/SOURCES.md and README.md; translate changed strings (tools/i18n, gen.py).",
    f"`{CMD} nso_yearbook --build-only`."]

HANSEN_STEPS = [
    "Global Forest Change is read as remote windows by pipeline/build/ext_env.py: set GFC in pipeline/sources_env.py "
    "to the new release (GFC-<year>-v1.<n>), and the title/description years there.",
    "pipeline/build/ext_env.py: YEARS (and every '2001–<year>' text); delete the cached windows "
    "`rm data/raw/hansen_gfc/*.tif` so they are read again.",
    "README.md (data sources row) and pipeline/build/catalog.py if it names the version; translate changed strings.",
    f"`{CMD} hansen_gfc --build-only` (the producers warn that methods change between versions: compare the "
    "national loss per year before and after in the change summary of forest_loss.json)."]

NATURAL_EARTH_STEPS = [
    "pipeline/sources.py: NE (the pinned natural-earth-vector tag) and the natural_earth description; "
    "pipeline/build/catalog.py VINTAGE.",
    "`uv run python -m pipeline fetch` downloads the new tag; then rebuild from world, which every builder reads: "
    "`uv run python -m pipeline build` (only when no other work is rebuilding web/data).",
    "Check the neighbours and rivers on the map, and the README counts."]

WORLDPOP_STEPS = [
    "pipeline/sources.py: the worldpop url (release folder R<year>A and population year) and title; catalog.py VINTAGE.",
    "`uv run python -m pipeline fetch`, then `uv run python -m pipeline build world` and everything after it (WorldPop "
    "feeds world.json density and the commune checks), only when no other work is rebuilding web/data.",
    "README.md (WorldPop year) and the commune-stats ratio checks (they compare with WorldPop shares)."]


def _manual(steps):
    def f(stage, local):
        raise Manual("this source is refreshed by hand", steps)
    return f


# id → how it is refreshed. check: the id of its weekly check (tools/freshness_check.py CHECKS) or None; fetch(stage,
# local files); new(stage) and current(stage) → tables (new None = no automatic parse); additive: the new release adds
# files next to ours (new table = ours + the staged one); blocking(diff, stage) → manual steps when the change needs code
# edits; builders: what reads the source (plan() adds what is downstream); stale: text that names our vintage.
SOURCES = {
    "nso_monthly_2026": dict(
        title="NSO monthly socio-economic report (lenses growth_2026, industry_jobs_2026)", check="nso_monthly_2026",
        fetch=monthly_fetch, new=lambda st: p34_2026_table(sorted(st.glob("*.csv"))), current=lambda st: monthly_current(),
        additive=True, blocking=monthly_blocking, builders=["stats"],
        stale=[r"(September|October)( and October)? 2026", r"\bOct(ober)? 2026\b", r"9M2026", r"2026-10-01"]),
    "nso_yearbook": dict(
        title="NSO Statistical Yearbook (annual edition)", check="nso_yearbook", fetch=yearbook_fetch, new=None,
        steps=YEARBOOK_STEPS, builders=["stats"], stale=[r"Yearbook 2025"]),
    "worldbank_fx": dict(
        title="World Bank official exchange rate (PA.NUS.FCRF)", check="worldbank_fx", fetch=wb_fetch,
        new=lambda st: wb_table(st / "wb_fx.json"), current=lambda st: wb_table(STATS / "wb_fx.json"),
        builders=["stats", "ext_themes", "indicators"],
        stale=[r"World Bank 2024 rate", r"2025 rate is not (yet )?published", r"at the 2024 rate", r"exchange rate, 2024"]),
    "ibtracs": dict(
        title="IBTrACS typhoon tracks", check="ibtracs", fetch=ibtracs_fetch,
        new=lambda st: storms(st / "ibtracs.WP.list.v04r01.csv"), current=lambda st: storms(RAW / "ibtracs" / "ibtracs.WP.list.v04r01.csv"),
        builders=["lenses", "disasters", "ext_motion", "ext_seasons", "indicators"],
        stale=[r"seasons are still provisional", r"provisional in IBTrACS"]),
    "hansen_gfc": dict(
        title="Hansen Global Forest Change", check="hansen_gfc", fetch=_manual(HANSEN_STEPS), new=None,
        steps=HANSEN_STEPS, builders=["ext_env"], stale=[r"GFC-\d{4}-v1\.\d+", r"2000–2025", r"2001–2025"]),
    "wikipedia_air_routes": dict(
        title="Wikipedia airport articles (air routes)", check="wikipedia_air_routes", fetch=air_fetch,
        new=lambda st: air_table(st), current=air_current_for, after_install=air_after_install, builders=["trade"],
        stale=[r"Current revisions, \d+ \w+ \d{4}", r"airport articles, \w+ \d{4}"]),
    "nso_dvhc": dict(
        title="NSO administrative-unit register (DVHC)", check="nso_dvhc", fetch=dvhc_fetch,
        new=lambda st: dvhc_table(next(st.glob("DanhMucPhuongXa_*.xml"))),
        current=lambda st: dvhc_table(RAW / "nso_dvhc" / f"DanhMucPhuongXa_{dvhc_date()}.xml"),
        blocking=dvhc_blocking, builders=["ext_communes"], stale=[r"28 Nov(ember)? 2026", r"2026-11-28"]),
    "sapnhap_bando_official": dict(
        title="Official commune area and population (sapnhap.bando.com.vn)", check=None, fetch=sapnhap_fetch,
        new=lambda st: sapnhap_table(st),
        current=lambda st: sapnhap_table(SAPNHAP, {p.name for p in st.glob("co_bangbieu_*.txt")}),
        blocking=sapnhap_blocking, builders=["ext_communes"], stale=[r"28 November 2026", r"2026-11-28"]),
    "customs_province_trade": dict(
        title="Customs exports by province (December issue)", check="customs_province_trade", fetch=customs_fetch,
        new=customs_new, current=lambda st: customs_current(), additive=True, blocking=customs_blocking,
        builders=["ext_depth_indicators"], stale=[r"\$475\.1 billion", r"Exports of 2025"]),
    "pci": dict(
        title="Provincial Competitiveness Index (VCCI)", check="pci", fetch=pci_fetch, new=pci_new,
        current=lambda st: pci_current(), additive=True, blocking=pci_blocking, builders=["stats", "indicators"],
        stale=[r"PCI 2025"]),
    "natural_earth": dict(
        title="Natural Earth", check="natural_earth", fetch=_manual(NATURAL_EARTH_STEPS), new=None,
        steps=NATURAL_EARTH_STEPS, builders=["world"], stale=[r"v5\.1\.2"]),
    "worldpop": dict(
        title="WorldPop population", check="worldpop", fetch=_manual(WORLDPOP_STEPS), new=None,
        steps=WORLDPOP_STEPS, builders=["world"], stale=[r"R2025A", r"WorldPop 2025"]),
}

ALWAYS = [
    "Definition breaks: a series whose definition, base or unit changes gets a note (pipeline/build/indicators.py BREAKS "
    "→ indicators.json indicators[].note); never join two definitions silently.",
    "Levels: 63 former provinces vs the 34 provinces of 2025 are different units: keep each value at its own level.",
    "Preliminary vs final: carry the source's status (prel / est / final) into the year label or status column; a final "
    "figure replacing a preliminary one is a changed value, not a new year.",
    "New or changed user-visible strings need Vietnamese: tools/i18n/vi-data-*.json, then `python3 tools/i18n/gen.py` "
    "(must end 'untranslated 0') and `node tools/i18n/check_dups.mjs`.",
    "README.md counts (lenses, communes, routes, storms...) and docs/DATA_CONTRACTS.md when a shape changes."]


# --- steps of a run -------------------------------------------------------------------------------------------------

def stale_lines(patterns):
    """Lines in code and docs that name our vintage (they may need the new one)."""
    files = sorted((ROOT / "pipeline").rglob("*.py")) + [ROOT / "README.md", STATS / "SOURCES.md"] + sorted((ROOT / "docs").glob("*.md"))
    out = []
    for f in files:
        if f.name in ("refresh.py", "DATA_REFRESH.md") or not f.exists():
            continue
        for i, line in enumerate(f.read_text(encoding="utf-8").splitlines(), 1):
            if any(re.search(p, line) for p in patterns):
                out.append(f"{f.relative_to(ROOT)}:{i}: {line.strip()[:160]}")
    return out


def print_steps(steps, title="Manual steps"):
    print(f"\n{title}:")
    for i, s in enumerate(steps, 1):
        print(f"  {i}. {s}")


def snapshot():
    """{path: sha256} of every file under web/data and data/stats, to list exactly what a run changed."""
    return {str(f.relative_to(ROOT)): hashlib.sha256(f.read_bytes()).hexdigest()
            for d in (ROOT / "web" / "data", STATS) for f in d.rglob("*") if f.is_file()}


def changed_since(before):
    after = snapshot()
    paths = sorted(k for k in after.keys() | before.keys() if after.get(k) != before.get(k))
    ignored = set(subprocess.run(["git", "check-ignore", "--stdin"], cwd=ROOT, input="\n".join(paths), capture_output=True,
                                 text=True).stdout.split())
    return [p for p in paths if p not in ignored]


def rebuild(sid, before=None):
    s = SOURCES[sid]
    before = before or snapshot()
    p = plan(s["builders"])
    print(f"\nRebuilding: {' '.join(p)}")
    if subprocess.run([sys.executable, "-m", "pipeline", "build", *p], cwd=ROOT).returncode:
        print("\nA builder failed: read its message (a failed check means the new data needs a look, not a looser check).")
        return 1
    print("\nUnit tests:")
    red = subprocess.run([sys.executable, "-m", "unittest", "discover", "-s", "tests", "-q"], cwd=ROOT).returncode
    paths = changed_since(before)
    if red:
        print("\nTests failed: fix the data or the code before committing (do not commit a red build). Files this run "
              "changed: " + (" ".join(paths) or "none"))
        return 2
    print("\nWhat to commit (review `git diff` first; data/raw is not committed, sources.json records each file's url "
          "and date). Files this run changed, plus any code and docs you edited for it:")
    if paths:
        print("  git add " + " ".join(paths))
        print(f"  git commit -m \"Data refresh: {s['title']}\"")
    else:
        print("  none")
    lines = stale_lines(s.get("stale", []))
    if lines:
        print("\nText that names the old vintage (update it if it is now wrong):")
        print("\n".join("  " + l for l in lines[:40]) + (f"\n  … and {len(lines) - 40} more" if len(lines) > 40 else ""))
    print_steps(ALWAYS, "Before committing, check")
    return 0


def stopped(e):
    print(f"\n{'Nothing new' if isinstance(e, NothingNew) else 'Stopped'}: {e}")
    if e.steps:
        print_steps(e.steps)
    return 0 if isinstance(e, NothingNew) else 3


def refresh(sid, dry=False, force=False, local=None):
    s = SOURCES[sid]
    print(f"== {sid}: {s['title']}")
    if s.get("check") and not force and not local:
        f = fc()
        rows = f.run([c for c in f.CHECKS if c[0] == s["check"]])
        title, _id, ours, latest, status = rows[0]
        print(f"Weekly check: ours {ours} | latest {latest} | {status}")
        if status == "error":
            print(f"The check cannot reach the source. Retry later, download by hand and pass --file, or use --force.")
            return 1
        if status == "current":
            print("Nothing newer: nothing to do (--force downloads and diffs anyway).")
            return 0
    stage = stage_dir(sid, clean=True)
    try:
        s["fetch"](stage, local)
        if s["new"] is None:
            print(f"\nStaged in {stage.relative_to(ROOT)}; this source has no automatic parse.")
            print_steps(s["steps"])
            print(f"\nRebuild plan once done: {' '.join(plan(s['builders']))}")
            return 3
        new = s["new"](stage)
        old = s["current"](stage)
    except Manual as e:
        return stopped(e)
    except Exception as e:  # a download or parse failure: report it, change nothing
        print(f"\nFailed: {type(e).__name__}: {e}\nNothing was installed. Retry later, or download by hand and pass --file.")
        return 1
    if s.get("additive"):
        new = {**old, **new}
    if (stage / "NOTES.txt").exists():
        print("\nNotes:\n" + "".join("  " + l for l in (stage / "NOTES.txt").read_text(encoding="utf-8").splitlines(True)))
    d = diff(old, new)
    print("\nChange summary:")
    print("\n".join("  " + l for l in summary(d, new)))
    if is_empty(d):
        return 0
    steps = s.get("blocking", lambda d, st: [])(d, stage)
    print(f"\nRebuild plan: {' '.join(plan(s['builders']))}")
    if steps:
        print(f"\nThe new data is staged in {stage.relative_to(ROOT)} and needs code edits before it goes in.")
        print_steps(steps)
        return 3
    if dry:
        print("\nDry run: nothing installed or rebuilt.")
        return 0
    print("\nInstalling:")
    before = snapshot()
    install(sid)
    if s.get("after_install"):
        s["after_install"]()
    return rebuild(sid, before)


def check():
    f = fc()
    rows = f.run()
    w = max(len(r[0]) for r in rows)
    print(f"\n{'Source':{w}}  {'Status':10}  Ours → latest")
    for title, sid, ours, latest, status in rows:
        print(f"{title:{w}}  {status.strip('*'):10}  {ours} → {latest}")
    newer = [r[1] for r in rows if r[4] == "**newer**"]
    print("\nRefresh:" if newer else "\nNothing newer.")
    for sid in newer:
        print("  " + f.refresh_cmd(sid))
    errors = [r[1] for r in rows if r[4] == "error"]
    if errors:
        print(f"Could not check {', '.join(errors)}: retry later (NSO's servers do not answer from every network), "
              "or download by hand and pass --file (docs/DATA_REFRESH.md).")
    unchecked = [k for k in SOURCES if k not in {c[0] for c in f.CHECKS}]
    if unchecked:
        print(f"Not in the weekly check (run when the publisher announces a release): "
              + ", ".join(f"{CMD} {k}" for k in unchecked))
    return 0


def main(args):
    sys.stdout.reconfigure(line_buffering=True)  # keep our lines in order with the builders' output
    flags = {a for a in args if a.startswith("--")}
    if "--check" in flags:
        return check()
    rest = [a for a in args if not a.startswith("--")]
    local = None
    if "--file" in flags:
        p = Path(args[args.index("--file") + 1]).expanduser().resolve()
        rest.remove(args[args.index("--file") + 1])
        local = sorted(x for x in p.iterdir() if x.is_file()) if p.is_dir() else [p]
    if len(rest) != 1 or rest[0] not in SOURCES:
        print(__doc__)
        print("Sources: " + ", ".join(SOURCES))
        return 1
    sid = rest[0]
    try:
        if "--install" in flags:
            install(sid)
            if SOURCES[sid].get("after_install"):
                SOURCES[sid]["after_install"]()
            return 0
        if "--build-only" in flags:
            return rebuild(sid)
        return refresh(sid, dry="--dry-run" in flags, force="--force" in flags, local=local)
    except Manual as e:
        return stopped(e)
    except ValueError as e:
        print(f"\n{e}")
        return 1
