"""Flora & seasons (phase N1): web/data/flora.json, data for the 2D atlas and the role-play mode (wired later).

* forest: official forest status per 2025 province (natural / planted / cover, Decision 1106/QĐ-BNNMT via the NSO
  yearbook 2025 appendix);
* mangroves: Global Mangrove Watch v3 mangrove hectares per hex, 1996 and 2020;
* ndvi: MODIS NDVI monthly climatology 2015–2024 per land hex (seasonal greenness);
* crops: MapSPAM 2010 physical crop area per hex for ten crops, and the NSO 2025 national areas of the perennial crops
  SPAM does not map (rubber, cashew, pepper, fruit trees);
* sights: flower and fruit seasons quoted word for word from Vietnamese Wikipedia (seasons.json keeps its own ten);
* trees: OpenStreetMap single trees per province, landmark trees and tree rows;
* plants: GBIF plant records and species per province (CC0 / CC BY), and how many of Kew WCVP's Vietnam-endemic
  species GBIF records there.
The rice calendar and the Mekong flood stay in living.json, the festival / storm calendar in seasons.json.
"""
from __future__ import annotations

import csv
import io
import json
import math
import re
import time
import unicodedata
import urllib.parse
import zipfile
from collections import defaultdict

import numpy as np

from .. import sources
from ..fetch import RAW, download
from ..store import load_web, write_web
from .common import World
from .ext_env import cells_of, provinces_of

NGTK = RAW.parent / "interim" / "nso_dc" / "NGTK2025.txt"  # pdftotext of nso_yearbooks_2019_2024/NGTK2025.pdf
NSO_URL = "https://www.nso.gov.vn/wp-content/uploads/2026/07/NG-TOAN-QUOC-2025-1.pdf"
SPAM_CROPS = {"rice": ["RICE"], "coffee": ["ACOF", "RCOF"], "tea": ["TEAS"], "sugarcane": ["SUGC"], "cassava": ["CASS"],
              "maize": ["MAIZ"], "coconut": ["CNUT"], "banana": ["BANA"], "tropical_fruit": ["TROF"], "vegetables": ["VEGE"]}
SPAM_BOX = (102.0, 8.0, 110.0, 24.0)
CROP_MIN_HA = 25      # hexes with less crop area than this (all ten crops) are left out
MANGROVE_MIN_HA = 1   # per hex, in 1996 or 2020
NDVI_MIN_YEARS = 3    # a month's climatology needs at least this many cloud-free years at the pixel
PERENNIAL = [("Điều - Cashew", "cashew"), ("Cao su - Rubber", "rubber"), ("Cà phê - Coffee", "coffee"),
             ("Chè - Tea", "tea"), ("Hồ tiêu - Pepper", "pepper"), ("Chuối - Banana", "banana"), ("Xoài - Mango", "mango"),
             ("Cam, quýt - Orange, mandarin", "orange_mandarin"), ("Nhãn - Longan", "longan"), ("Vải - Litchi", "litchi"),
             ("Chôm chôm - Rambutan", "rambutan"), ("Bưởi - Pomelo", "pomelo")]
ENDEMIC_TOP = 8       # endemic species named per province (most GBIF records first)

# Flower and fruit seasons: months quoted from the article (checked at build time). place: ("wp", title) = the
# article's coordinates; ("province", name) = that 2025 province's label point (the quote names the province).
_LITCHI_Q = "Vải ra hoa vào tháng 3 dương lịch và chín vào tháng 6"
_LITCHI_RIPE = "Thời điểm vải chín rộ thường bắt đầu từ giữa tháng 6 tới giữa tháng 7"
SIGHTS = [
    dict(id="hp_flame_tree", kind="flowers", vi="Hoa phượng đỏ Hải Phòng", en="Flame trees (phượng vĩ) in bloom, Hải Phòng",
         months=[5], article="Phượng vĩ", quote="có lễ hội hoa phượng diễn ra vào tháng 5",
         place_quote="Thành phố Hải Phòng còn được gọi là thành phố Hoa phượng đỏ", place=("wp", "Hải Phòng"),
         place_vi="Hải Phòng", place_en="Hải Phòng", sprite="blossom_red"),
    dict(id="ln_litchi_flower", kind="flowers", vi="Vải thiều ra hoa, Lục Ngạn", en="Litchi in flower, Lục Ngạn",
         months=[3], article="Vải (thực vật)", quote=_LITCHI_Q, place_quote="ở huyện Lục Ngạn, tỉnh Bắc Giang",
         place=("wp", "Lục Ngạn (huyện)"), place_vi="Lục Ngạn", place_en="Lục Ngạn", sprite="blossom_white"),
    dict(id="ln_litchi_ripe", kind="fruit", vi="Mùa vải thiều chín, Lục Ngạn", en="Ripe litchi season, Lục Ngạn",
         months=[6, 7], article="Vải (thực vật)", quote=_LITCHI_RIPE, place_quote="ở huyện Lục Ngạn, tỉnh Bắc Giang",
         place=("wp", "Lục Ngạn (huyện)"), place_vi="Lục Ngạn", place_en="Lục Ngạn", sprite="tropical_fruit"),
    dict(id="th_litchi_flower", kind="flowers", vi="Vải thiều ra hoa, Thanh Hà", en="Litchi in flower, Thanh Hà",
         months=[3], article="Vải (thực vật)", quote=_LITCHI_Q, place_quote="Quả vải tại vùng Thanh Hà (Hải Dương)",
         place=("wp", "Thanh Hà (huyện)"), place_vi="Thanh Hà", place_en="Thanh Hà", sprite="blossom_white"),
    dict(id="th_litchi_ripe", kind="fruit", vi="Mùa vải thiều chín, Thanh Hà", en="Ripe litchi season, Thanh Hà",
         months=[6, 7], article="Vải (thực vật)", quote=_LITCHI_RIPE, place_quote="Quả vải tại vùng Thanh Hà (Hải Dương)",
         place=("wp", "Thanh Hà (huyện)"), place_vi="Thanh Hà", place_en="Thanh Hà", sprite="tropical_fruit"),
]
LEFT_OUT = ("Left out for want of a quoted month and place in a fetched article: tam giác mạch (the Mạch ba góc article "
            "gives June–October for the species in general, not Hà Giang's season), mai anh đào Đà Lạt (no article), "
            "hoa sưa and hoa sữa in Hà Nội (the articles give the species' months but tie them to no place), "
            "durian at Ngũ Hiệp (only the off-season, in lunar months). Mù Cang Chải ripe rice, Mộc Châu, Điện Biên "
            "bauhinia and Đà Lạt wild sunflowers are in seasons.json already.")

RULES = {
    "forest": "Forest area on 31 December 2025 per 2025 province (thousand ha: natural, planted, total) and forest cover "
              "(%), from the NSO Statistical Yearbook 2025, appendix table 'Hiện trạng rừng đến 31/12/2025 phân theo địa "
              "phương', which quotes Decision 1106/QĐ-BNNMT (31 March 2026) on the 2025 forest status. Official figures.",
    "mangroves": "Global Mangrove Watch v3 mangrove pixels (≈ 25 m) of 1996 and 2020 summed into hectares per map hex "
                 f"(pixel centre in the hex) and per 2025 province (pixel centre inside the official outline); hexes with "
                 f"under {MANGROVE_MIN_HA} ha in both years are left out. Satellite classification: small or sparse stands "
                 "can be missed.",
    "ndvi": "MODIS Terra monthly NDVI (MOD13C2 via NASA GIBS, 0.05° pixels) for 2015–2024: for each pixel and calendar "
            f"month, the mean of the cloud-free years (at least {NDVI_MIN_YEARS}); each land hex takes the mean of the "
            "pixels whose centre falls in it, or the pixel at its centre. Values are NDVI × 100 (0 = bare, 80+ = dense "
            "green); null = no clear month. Twelve values per hex, January first.",
    "crops": "MapSPAM 2010 v2.0 physical area (all technologies, 5′ ≈ 9 km pixels): each land hex takes the pixel at its "
             "centre, scaled from the pixel's area to the hex's (hectares). Coffee = arabica + robusta. Hexes with under "
             f"{CROP_MIN_HA} ha of the ten crops together are left out. Year 2010: newer plantings (e.g. durian, the "
             "Central Highlands' coffee expansion) are not in it. Rubber, cashew and pepper are not mapped by SPAM; their "
             "national areas come from the NSO yearbook 2025 (planted area of main perennial crops, 2025 prel.).",
    "sights": "Each flower or fruit season's months are quoted word for word from the Vietnamese Wikipedia article named "
              "with it (the build checks the quote is in the article). Placed at the article's coordinates or, when the "
              "quote names a province, at that 2025 province's label point.",
    "trees": "OpenStreetMap natural=tree nodes counted per 2025 province and per hex; landmark trees = mapped trees with a "
             "name, a species / genus or denotation=natural_monument (with their species, height and girth when "
             "tagged); tree rows = natural=tree_row ways (centres). Counts show mapping effort, not the real number of "
             "trees: almost no Vietnamese street trees are mapped one by one.",
    "plants": "GBIF plant (kingdom Plantae) records without geospatial issues, CC0 / CC BY datasets only, counted per GADM "
              "4.1 province and summed into the 2025 provinces (each former province lies wholly in one); species = "
              "distinct GBIF species keys recorded. Endemic = Kew WCVP accepted species whose only native WGSRPD area is "
              "Vietnam (VIE), matched by name in GBIF; 'recorded' = GBIF has at least one such record in the province. "
              "Record counts follow where botanists collected, not where plants grow.",
}


def _norm(s):
    s = unicodedata.normalize("NFC", s).lower().replace("–", "-").replace(" - ", "-").replace("tp. ", "")
    return s.replace("hoà", "hòa").replace("thừa thiên ", "").strip()


# --- official forest status -------------------------------------------------------------------------------------------

def forest_status(names):
    """{state index: {natural, planted, total, cover}} and the national row, from the 2025 yearbook appendix table."""
    lines = NGTK.read_text(encoding="utf-8").splitlines()
    starts = [i for i, l in enumerate(lines) if "Hiện trạng rừng đến 31/12/2025" in l and "phân theo địa phương(*)" in l]
    assert len(starts) == 1, starts  # the appendix table (its continuation page follows)
    by = {_norm(n): k for k, n in enumerate(names)}
    num = lambda t: float(t.replace(",", ".")) if t else 0.0  # noqa: E731
    out, nat = {}, None
    for s in starts:
        for l in lines[s:s + 120]:
            if l.strip().startswith("(*)"):
                break
            if l.startswith("CẢ NƯỚC"):
                nat = [num(t) for t in l.split("COUNTRY", 1)[1].split()]
                continue
            for key, k in by.items():
                m = re.match(r"(\S.*?)\s+([\d,].*)$", l.rstrip())
                if m and _norm(m.group(1)) == key:
                    toks = m.group(2).split(" ")
                    assert len(toks) == 4, (l, toks)
                    tot, natural, planted, cover = (num(t) for t in toks)
                    assert abs(natural + planted - tot) <= 0.2, l
                    out[k] = dict(total=tot, natural=natural, planted=planted, cover=cover)
    assert len(out) == len(names), sorted(set(range(len(names))) - set(out))
    assert nat and abs(sum(v["total"] for v in out.values()) - nat[0]) < 2, nat
    return out, dict(total=nat[0], natural=nat[1], planted=nat[2], cover=nat[3])


def perennial_national():
    """{crop: thousand ha, 2025 prel.} from the yearbook's 'Planted area of main perennial crops' table."""
    lines = NGTK.read_text(encoding="utf-8").splitlines()
    i = next(i for i, l in enumerate(lines) if l.strip() == "Planted area of main perennial crops")
    out = {}
    for l in lines[i:i + 30]:
        for label, key in PERENNIAL:
            if l.startswith(label + " ") and key not in out:
                out[key] = float(l.split()[-1].replace(",", "."))
    assert len(out) == len(PERENNIAL), out
    return out


# --- rasters ---------------------------------------------------------------------------------------------------------

def mangroves(W, year):
    import rasterio
    z = RAW / "gmw_v3" / f"gmw_v3_{year}_gtiff.zip"
    names = [n for n in zipfile.ZipFile(z).namelist() if n.endswith(".tif")]
    ncell, nprov = len(W.owner), len(W.states)
    cell_ha, prov_ha = np.zeros(ncell), np.zeros(nprov)
    for n in names:
        m = re.search(r"_([NS])(\d+)([EW])(\d+)_", n)
        lat, lon = int(m[2]) * (1 if m[1] == "N" else -1), int(m[4]) * (1 if m[3] == "E" else -1)
        if not (7 <= lat <= 25 and 101 <= lon <= 111):
            continue
        with rasterio.open(f"/vsizip/{z}/{n}") as src:
            a, tr = src.read(1), src.transform
        rr, cc = np.nonzero(a == 1)
        if not len(rr):
            continue
        lo = tr.c + (cc + 0.5) * tr.a
        la = tr.f + (rr + 0.5) * tr.e
        ha = abs(tr.a) * 111.320 * np.cos(np.radians(la)) * abs(tr.e) * 110.574 * 100
        pv = provinces_of(W, lo, la)
        ok = pv >= 0
        prov_ha += np.bincount(pv[ok], ha[ok], nprov)
        cl = cells_of(W, lo, la)
        ok &= cl >= 0
        cell_ha += np.bincount(cl[ok], ha[ok], ncell)
    return cell_ha, prov_ha


def gmw_country_ha():
    """{year: ha} of Viet Nam in GMW's own country statistics (a cross-check)."""
    import openpyxl
    wb = openpyxl.load_workbook(RAW / "gmw_v3" / "gmw_v3_country_statistics_ha.xlsx", read_only=True)
    for ws in wb:
        rows = list(ws.iter_rows(values_only=True))
        for k, r in enumerate(rows):
            if r and any(isinstance(c, str) and c.strip() in ("Vietnam", "Viet Nam", "VNM") for c in r):
                head = next(h for h in rows[:k] if h and any(isinstance(c, (int, str)) and str(c).strip() == "2020" for c in h))
                return {int(str(h).strip()): float(v) for h, v in zip(head, r)
                        if h is not None and str(h).strip().isdigit() and isinstance(v, (int, float))}
    return {}


def ndvi_climatology():
    """(clim [12, rows, cols] NDVI or nan, transform tuple (lon0, lat1, res))."""
    import rasterio
    from .. import sources_flora as sf
    src = sources.BY_ID["gibs_modis_ndvi"]
    d = RAW / "gibs_modis_ndvi"
    cmap = {}
    for rgb, lo in re.findall(r'rgb="([\d,]+)"[^>]*?value="\[([-\d.]+),[-\d.]+\)"',
                              (d / "MODIS_L3_NDVI.xml").read_text()):
            cmap[tuple(int(c) for c in rgb.split(","))] = float(lo) + 0.0025  # bin centre
    key = lambda a: (a[0].astype(np.int64) << 16) | (a[1].astype(np.int64) << 8) | a[2]  # noqa: E731
    ks = np.array([(r << 16) | (g << 8) | b for r, g, b in cmap])
    vs = np.array(list(cmap.values()))
    order = np.argsort(ks)
    ks, vs = ks[order], vs[order]
    sums = counts = None
    for url, name in src["files"]:
        m = re.match(r"ndvi_(\d{4})_(\d\d)\.png", name)
        if not m:
            continue
        with rasterio.open(d / name) as s:
            a = s.read()
        k = key(a)
        j = np.clip(np.searchsorted(ks, k), 0, len(ks) - 1)
        hit = (ks[j] == k) & (a[3] > 0) & (vs[j] >= 0)   # transparent = no data; negative bins = water
        if sums is None:
            sums, counts = np.zeros((12, *k.shape)), np.zeros((12, *k.shape))
        mi = int(m[2]) - 1
        sums[mi] += np.where(hit, vs[j], 0)
        counts[mi] += hit
    clim = np.where(counts >= NDVI_MIN_YEARS, sums / np.maximum(counts, 1), np.nan)
    la0, lo0, la1, lo1 = sf.NDVI_BBOX
    return clim, (lo0, la1, sf.NDVI_RES)


def spam_area():
    """{crop: (array ha per pixel, (lon0, lat1, res))} for the SPAM_BOX window."""
    import rasterio
    from rasterio.windows import from_bounds
    z = RAW / "mapspam_2010" / "spam2010v2r0_global_phys_area.geotiff.zip"
    out = {}
    for crop, codes in SPAM_CROPS.items():
        acc = None
        for c in codes:
            with rasterio.open(f"/vsizip/{z}/spam2010V2r0_global_A_{c}_A.tif") as src:
                win = from_bounds(*SPAM_BOX, src.transform).round_offsets().round_lengths()
                a = src.read(1, window=win).astype(float)
                tr = src.window_transform(win)
                a[(a < 0) | ~np.isfinite(a)] = 0
            acc = a if acc is None else acc + a
        out[crop] = (acc, (tr.c, tr.f, tr.a))
    return out


def sample(arr, geo, lon, lat):
    lon0, lat1, res = geo
    i = ((lat1 - lat) / res).astype(np.int64)
    j = ((lon - lon0) / res).astype(np.int64)
    ok = (i >= 0) & (i < arr.shape[-2]) & (j >= 0) & (j < arr.shape[-1])
    return arr[..., np.clip(i, 0, arr.shape[-2] - 1), np.clip(j, 0, arr.shape[-1] - 1)], ok


# --- GBIF plants and WCVP endemics ---------------------------------------------------------------------------------------

GB = "https://api.gbif.org/v1/"
GBIF_Q = ("occurrence/search?country=VN&kingdomKey=6&license=CC0_1_0&license=CC_BY_4_0&occurrenceStatus=PRESENT"
          "&hasGeospatialIssue=false&limit=0")


def gbif(url, name):
    for k in range(5):
        try:
            return json.loads(download("gbif_flora", url, name).read_text())
        except Exception as e:  # noqa: BLE001 - the public API answers 429/5xx under load
            print("  gbif retry", name, e)
            time.sleep(10 * (k + 1))
    raise RuntimeError(name)


def match_all(names):
    """{name: GBIF species/match answer}, cached as one file (data/raw/gbif_flora/wcvp_endemic_match.json) with a
    manifest entry (the URL pattern, date, hash)."""
    import datetime as dt
    import hashlib
    from concurrent.futures import ThreadPoolExecutor
    from ..fetch import UA
    import urllib.request
    path = RAW / "gbif_flora" / "wcvp_endemic_match.json"
    if path.exists():
        cached = json.loads(path.read_text())
        if set(cached) == set(names):
            return cached

    def one(n):
        url = GB + "species/match?kingdom=Plantae&rank=SPECIES&name=" + urllib.parse.quote(n)
        for k in range(5):
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                    return n, json.loads(r.read())
            except Exception as e:  # noqa: BLE001
                print("  gbif match retry", n, e)
                time.sleep(5 * (k + 1))
        raise RuntimeError(n)
    with ThreadPoolExecutor(6) as ex:
        out = dict(ex.map(one, names))
    data = json.dumps(out, ensure_ascii=False, sort_keys=True).encode()
    path.write_bytes(data)
    man_path = path.parent / "manifest.json"
    man = json.loads(man_path.read_text())
    man[path.name] = {"url": GB + "species/match?kingdom=Plantae&rank=SPECIES&name=<each WCVP Vietnam-endemic species>",
                      "retrieved": dt.date.today().isoformat(), "sha256": hashlib.sha256(data).hexdigest(),
                      "bytes": len(data), "requests": len(names)}
    man_path.write_text(json.dumps(man, indent=1, ensure_ascii=False))
    return out


def wcvp_endemics():
    """{WCVP name: family} of accepted species whose only native (not introduced, extinct or doubtful) area is VIE."""
    z = zipfile.ZipFile(RAW / "wcvp" / "wcvp.zip")
    areas = defaultdict(set)
    with z.open("wcvp_distribution.csv") as f:
        for r in csv.DictReader(io.TextIOWrapper(f, "utf-8"), delimiter="|"):
            if r["introduced"] == "0" and r["extinct"] == "0" and r["location_doubtful"] == "0":
                areas[r["plant_name_id"]].add(r["area_code_l3"])
    out = {}
    with z.open("wcvp_names.csv") as f:
        for r in csv.DictReader(io.TextIOWrapper(f, "utf-8"), delimiter="|"):
            if r["taxon_status"] == "Accepted" and r["taxon_rank"] == "Species" and areas.get(r["plant_name_id"]) == {"VIE"}:
                out[r["taxon_name"]] = r["family"]
    return out


def plants(W, names):
    d = RAW / "gbif_flora"
    subs = json.loads((d / "gadm_vnm_subdivisions.json").read_text())
    old = {_norm(n): k for k, n in enumerate(c["name"] for c in load_web("world.json")["counties"])}
    by_new = defaultdict(lambda: dict(records=0, species=defaultdict(int)))
    rec = {c["name"]: c["count"] for c in json.loads((d / "plants_by_gadm1.json").read_text())["facets"][0]["counts"]}
    for s in subs:
        k = old.get(_norm(s["name"]))
        assert k is not None, s["name"]
        new = W.old_new[k]
        f = json.loads((d / f"species_{s['id']}.json").read_text())
        by_new[new]["records"] += rec.get(s["id"], 0)
        for c in (f["facets"][0]["counts"] if f["facets"] else []):
            by_new[new]["species"][int(c["name"])] += c["count"]
    # endemic species → GBIF backbone keys (species/match, exact or fuzzy match at species rank, accepted key)
    end = wcvp_endemics()
    found, sp_names = set(), {}
    for n, m in match_all(sorted(end)).items():
        if m.get("rank") == "SPECIES" and m.get("matchType") in ("EXACT", "FUZZY") and m.get("kingdom") == "Plantae":
            key = m.get("acceptedUsageKey") or m["usageKey"]
            found.add(key)
            sp_names[key] = (m.get("species") or m.get("canonicalName"), m.get("family") or end[n])
    out = {}
    for k in range(len(names)):
        v = by_new.get(k, dict(records=0, species={}))
        e = sorted((key for key in v["species"] if key in found), key=lambda key: (-v["species"][key], sp_names[key][0]))
        out[k] = dict(records=v["records"], species=len(v["species"]), endemic=len(e),
                      endemic_top=[dict(sci=sp_names[key][0], family=sp_names[key][1], records=v["species"][key])
                                   for key in e[:ENDEMIC_TOP]])
    allsp = set().union(*(set(v["species"]) for v in by_new.values()))
    return out, dict(wcvp_endemic=len(end), endemic_in_gbif=len(found), endemic_recorded=len(allsp & found),
                     species=len(allsp), records=sum(v["records"] for v in by_new.values()))


# --- OpenStreetMap trees -----------------------------------------------------------------------------------------------

def trees(W, xy):
    d = RAW / "osm_trees"
    nodes = json.loads((d / "trees.json").read_text())["elements"]
    lon = np.array([e["lon"] for e in nodes])
    lat = np.array([e["lat"] for e in nodes])
    pv = provinces_of(W, lon, lat)
    cl = cells_of(W, lon, lat)
    per_prov = np.bincount(pv[pv >= 0], minlength=len(W.states))
    per_cell = np.bincount(cl[(cl >= 0) & (pv >= 0)], minlength=len(W.owner))
    landmarks, seen = [], set()
    for e, p in zip(nodes, pv):
        t = e.get("tags", {})
        sp = t.get("species") or t.get("genus") or t.get("species:vi")
        if p < 0 or not (t.get("name") or sp or t.get("denotation") == "natural_monument"):
            continue
        q = xy(e["lon"], e["lat"])
        if q:
            seen.add(e["id"])
            landmarks.append(dict(osm=f"node/{e['id']}", x=q[0], y=q[1], name=t.get("name:vi") or t.get("name"),
                                  name_en=t.get("name:en"), species=sp, species_wd=t.get("species:wikidata"),
                                  height=t.get("height"), circumference=t.get("circumference"),
                                  monument=t.get("denotation") == "natural_monument", leaf=t.get("leaf_type")))
    for e in json.loads((d / "natural_monuments.json").read_text())["elements"]:
        t = e.get("tags", {})
        c = e if "lon" in e else e.get("center")
        if e["type"] == "node" and e["id"] in seen or not c or t.get("natural") not in ("tree", "tree_row", "wood", None):
            continue
        if provinces_of(W, np.array([c["lon"]]), np.array([c["lat"]]))[0] < 0:
            continue
        q = xy(c["lon"], c["lat"])
        if q and (t.get("name") or t.get("species") or t.get("natural") == "tree"):
            landmarks.append(dict(osm=f"{e['type']}/{e['id']}", x=q[0], y=q[1], name=t.get("name:vi") or t.get("name"),
                                  name_en=t.get("name:en"), species=t.get("species") or t.get("genus"),
                                  species_wd=t.get("species:wikidata"), height=t.get("height"),
                                  circumference=t.get("circumference"), monument=True, leaf=t.get("leaf_type")))
    landmarks = [{k: v for k, v in l.items() if v not in (None, False)} for l in landmarks]
    rows = []
    for e in json.loads((d / "tree_rows.json").read_text())["elements"]:
        c = e.get("center")
        if c and provinces_of(W, np.array([c["lon"]]), np.array([c["lat"]]))[0] >= 0 and (q := xy(c["lon"], c["lat"])):
            rows.append(list(q))
    cells = np.nonzero(per_cell)[0]
    return dict(total=int(per_prov.sum()), per_province=[int(v) for v in per_prov],
                cells=[int(c) for c in cells], counts=[int(per_cell[c]) for c in cells],
                landmarks=landmarks, rows=rows)


# --- sights --------------------------------------------------------------------------------------------------------------

def _wp(title):
    from ..sources_flora import wp_file
    j = json.loads((RAW / "wikipedia_vi_flora" / wp_file(title)).read_text(encoding="utf-8"))
    return next(iter(j["query"]["pages"].values()))


def sights(W, xy, names):
    out = []
    for s in SIGHTS:
        p = _wp(s["article"])
        text = " ".join(p.get("extract", "").split())
        assert s["quote"] in text and s["place_quote"] in text, (s["id"], s["quote"], s["place_quote"])
        kind, key = s["place"]
        if kind == "wp":
            c = _wp(key)["coordinates"][0]
            lon, lat, src = c["lon"], c["lat"], "https://vi.wikipedia.org/wiki/" + key.replace(" ", "_")
            x, y = xy(lon, lat)
        else:
            k = names.index(key)
            x, y = province_point(W, k)
            lon, lat = W.proj.inverse(x, y)
            src = "province label point"
        out.append(dict(id=s["id"], kind=s["kind"], vi=s["vi"], en=s["en"], months=s["months"], quote=s["quote"], place_quote=s["place_quote"],
                        source="https://vi.wikipedia.org/wiki/" + p["title"].replace(" ", "_"), source_title=p["title"], article=s["article"],
                        place_vi=s["place_vi"], place_en=s["place_en"], lon=round(lon, 5), lat=round(lat, 5),
                        place_source=src, x=round(x, 1), y=round(y, 1), sprite=s["sprite"]))
    return out


def province_point(W, k):
    """Mean centre of the province's land hexes, snapped to its nearest hex."""
    cells = [i for i in range(len(W.owner)) if W.owner[i] == k]
    cx = sum(W.center(i)[0] for i in cells) / len(cells)
    cy = sum(W.center(i)[1] for i in cells) / len(cells)
    best = min(cells, key=lambda i: (W.center(i)[0] - cx) ** 2 + (W.center(i)[1] - cy) ** 2)
    return W.center(best)


# --- build ----------------------------------------------------------------------------------------------------------------

def build():
    W = World()
    wj = load_web("world.json")
    w, h = wj["width"], wj["height"]
    names = [s["name"] for s in wj["states"]]
    assert [s["abbr"] for s in wj["states"]] == W.states

    def xy(lon, lat):
        x, y = W.proj(lon, lat)
        return (round(x, 1), round(y, 1)) if 0 <= x <= w and 0 <= y <= h else None

    land = np.array([i for i in range(len(W.owner)) if W.owner[i] >= 0])
    cen = np.array([W.center(i) for i in land])
    ll = np.array([W.proj.inverse(x, y) for x, y in cen])
    hex_km2 = 3 * math.sqrt(3) / 2 * W.km(W.grid.radius) ** 2

    forest, forest_nat = forest_status(names)
    perennial = perennial_national()

    m96, p96 = mangroves(W, 1996)
    m20, p20 = mangroves(W, 2020)
    mc = [int(i) for i in np.nonzero((m96 >= MANGROVE_MIN_HA) | (m20 >= MANGROVE_MIN_HA))[0]]
    gmw_stats = gmw_country_ha()

    clim, geo = ndvi_climatology()
    lo0, la1, res = geo
    # pixel centres → hexes (mean), with the centre pixel as fallback
    rr, cc = np.mgrid[0:clim.shape[1], 0:clim.shape[2]]
    plon, plat = lo0 + (cc.ravel() + 0.5) * res, la1 - (rr.ravel() + 0.5) * res
    pc = cells_of(W, plon, plat)
    ncell = len(W.owner)
    ndvi = []
    centre, ok = sample(clim, geo, ll[:, 0], ll[:, 1])
    for m in range(12):
        v = clim[m].ravel()
        good = (pc >= 0) & np.isfinite(v)
        s = np.bincount(pc[good], v[good], ncell)
        n = np.bincount(pc[good], minlength=ncell)
        hexv = np.where(n[land] > 0, s[land] / np.maximum(n[land], 1), np.where(ok, centre[m], np.nan))
        ndvi.append(hexv)
    ndvi = np.array(ndvi).T  # [land hex, month]

    spam = spam_area()
    crops = list(SPAM_CROPS)
    per_hex = []
    prov_crop = np.zeros((len(crops), len(W.states)))
    for ci, c in enumerate(crops):
        a, g = spam[c]
        lon0, lat1, r = g
        v, ok2 = sample(a, g, ll[:, 0], ll[:, 1])
        pix_km2 = (r * 111.320 * np.cos(np.radians(ll[:, 1]))) * (r * 110.574)
        per_hex.append(np.where(ok2, v * hex_km2 / pix_km2, 0))
        rr2, cc2 = np.nonzero(a > 0)
        pl, pa = lon0 + (cc2 + 0.5) * r, lat1 - (rr2 + 0.5) * r
        pv = provinces_of(W, pl, pa)
        prov_crop[ci] = np.bincount(pv[pv >= 0], a[rr2, cc2][pv >= 0], len(W.states))
    per_hex = np.array(per_hex).T  # [land hex, crop]
    keep = per_hex.sum(1) >= CROP_MIN_HA

    pl_by, pl_nat = plants(W, names)
    tr = trees(W, xy)
    sg = sights(W, xy, names)

    provinces = []
    for k, n in enumerate(names):
        provinces.append(dict(abbr=W.states[k], name=n, forest=forest[k],
                              mangrove_ha={"1996": round(float(p96[k])), "2020": round(float(p20[k]))},
                              crops_ha={c: round(float(prov_crop[ci, k])) for ci, c in enumerate(crops) if prov_crop[ci, k] >= 1},
                              trees_osm=tr["per_province"][k], plants=pl_by[k]))
    out = {
        "version": 1,
        "sources": {"forest": ["nso_yearbooks_2019_2024"], "mangroves": ["gmw_v3"], "ndvi": ["gibs_modis_ndvi"],
                    "crops": ["mapspam_2010", "nso_yearbooks_2019_2024"], "sights": ["wikipedia_vi_flora"],
                    "trees": ["osm_trees"], "plants": ["gbif_flora", "wcvp"]},
        "rules": RULES,
        "notes": {"left_out": LEFT_OUT,
                  "ifpri": "This data was provided by the International Food Policy Research Institute (IFPRI). IFPRI "
                           "bears no responsibility for the analyses or interpretations of the data presented here.",
                  "forest_decision": "Decision 1106/QĐ-BNNMT, 31 March 2026 (forest status 2025), as quoted by the NSO "
                                     "yearbook 2025 appendix, p. 1368–1369: " + NSO_URL},
        "national": {"forest_kha": forest_nat, "perennial_kha_2025": perennial,
                     "mangrove_ha": {"1996": round(float(p96.sum())), "2020": round(float(p20.sum()))},
                     "mangrove_ha_gmw_country_stats": gmw_stats, "plants": pl_nat, "trees_osm": tr["total"]},
        "provinces": provinces,
        "mangroves": {"cells": mc, "ha_1996": [round(float(m96[i]), 1) for i in mc], "ha_2020": [round(float(m20[i]), 1) for i in mc]},
        "ndvi": {"cells": [int(i) for i in land],
                 "m": [[None if not np.isfinite(v) else int(round(v * 100)) for v in row] for row in ndvi]},
        "crops": {"names": crops, "cells": [int(i) for i in land[keep]],
                  "ha": [[int(round(v)) for v in row] for row in per_hex[keep]]},
        "sights": sg,
        "trees": {"cells": tr["cells"], "counts": tr["counts"], "landmarks": tr["landmarks"], "rows": tr["rows"]},
    }
    write_web("flora.json", out)
    print(f"    {len(land)} land hexes, {len(mc)} mangrove hexes, {int(keep.sum())} crop hexes, {len(sg)} sights, "
          f"{tr['total']} OSM trees, {len(tr['landmarks'])} landmark trees; mangroves "
          f"{out['national']['mangrove_ha']} (GMW stats {gmw_stats.get(2020)}); plants {pl_nat}")
