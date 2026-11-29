"""photos.json: a free-licence Wikimedia Commons photo (+ author, licence, links) for as many atlas places as possible.

Resolve each place to a Wikidata item (its own Q-id, or its Wikipedia article's), take the image P18 (else the Wikipedia
lead image), read the Commons file's licence metadata and keep only CC0 / public domain / CC BY / CC BY-SA files with an
author and no usage restriction. Title-matched geographic places (lakes, passes, unlabelled peaks, role-play cities) must
also have Wikidata coordinates within GATE_KM of the atlas position, else they are dropped. Thumbnails are Commons'
standard widths, hot-linked. Network answers are cached under data/raw/photos/."""
from __future__ import annotations

import datetime as dt
import hashlib
import html
import json
import math
import re
import time
import urllib.error
import urllib.parse
import urllib.request

from ..fetch import RAW
from ..store import load_web, write_web

UA = {"User-Agent": "vnciv-photos/1.0 (https://zintaen.github.io/vnciv/; open atlas of Vietnam; Commons licence check)"}
CACHE = RAW / "photos"
WIDTHS = (330, 500, 960)  # Wikimedia's standard thumbnail steps
MIN_W = 500
GATE_KM = 20
IMG_EXT = (".jpg", ".jpeg", ".png", ".webp")

# Albers projection of the map, inverse of web/js/ext/daynight/sun.js mapToLonLat (keep in step with pipeline/geo.py)
_R, _U, _M, _MX, _MY = 6371.0088, 5, 200, -801.2961167935589, 822.7997851038526
_r = math.pi / 180
_N = (math.sin(11 * _r) + math.sin(21 * _r)) / 2
_C = math.cos(11 * _r) ** 2 + 2 * _N * math.sin(11 * _r)
_RHO0 = _R * math.sqrt(_C - 2 * _N * math.sin(16 * _r)) / _N


def map_to_lonlat(x, y):
    ax, ay = (x - _M) / _U + _MX, _MY - (y - _M) / _U
    dy = _RHO0 - ay
    rho, th = math.hypot(ax, dy), math.atan2(ax, dy)
    s = (_C - (rho * _N / _R) ** 2) / (2 * _N)
    return (106 * _r + th / _N) / _r, math.asin(max(-1, min(1, s))) / _r


def km(a, b):
    (lo1, la1), (lo2, la2) = a, b
    p = math.cos((la1 + la2) / 2 * _r)
    return math.hypot((lo1 - lo2) * p, la1 - la2) * 111.2


def get(url, tries=6):
    """GET JSON with a disk cache and backoff on 429/5xx."""
    CACHE.mkdir(parents=True, exist_ok=True)
    f = CACHE / (hashlib.sha1(url.encode()).hexdigest() + ".json")
    if f.exists():
        return json.loads(f.read_text())
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                data = json.loads(r.read())
            f.write_text(json.dumps(data, ensure_ascii=False))
            time.sleep(0.3)
            return data
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 502, 503, 504):
                raise
            time.sleep(min(60, 2 ** (k + 1)))
        except (urllib.error.URLError, TimeoutError):
            time.sleep(2 ** (k + 1))
    raise RuntimeError(f"gave up on {url}")


def api(host, **p):
    return get(f"https://{host}/w/api.php?" + urllib.parse.urlencode({"format": "json", "formatversion": "2", **p}))


def batches(xs, n=50):
    xs = list(xs)
    for i in range(0, len(xs), n):
        yield xs[i:i + n]


# ---------------------------------------------------------------------------------------------------- the places
def places():
    """[{key, qid?, vi?, en?, ll?, gate}]: gate = coordinates must match (title-matched geographic places)."""
    out = []
    w = load_web("wonders.json")["wonders"]
    for x in w:
        k, _, ref = x["id"].partition("-")
        out.append(dict(key="wonders:" + x["id"], qid=ref if k != "wh" else None, whc=ref if k == "wh" else None,
                        en=x.get("name_en"), vi=x.get("name")))
    for r in load_web("relics.json")["relics"]:
        out.append(dict(key="relics:" + r[2], vi=r[6]))
    for i in load_web("regions.json")["items"]:
        out.append(dict(key="regions:" + i["id"], vi=i.get("source_title")))
    wl = load_web("wildlife.json")
    for s in wl["species"]:
        out.append(dict(key="species:" + s["id"], qid=s.get("wd"), en=s.get("en")))
    for s in wl["sites"]:
        out.append(dict(key="sites:" + s["id"], qid=s.get("wd")))
    for s in load_web("states.json"):
        out.append(dict(key="states:" + s["abbr"], vi=s["name"]))
    geo = load_web("geo.json")
    for p in geo["peaks"]:
        out.append(dict(key="peaks:" + (p.get("wd") or p["n"]), qid=p.get("wd"), vi=p["n"], ll=map_to_lonlat(p["x"], p["y"]),
                        gate=not p.get("wd")))
    for kind in ("passes", "lakes"):
        for p in geo[kind]:
            out.append(dict(key=f"{kind}:{p['n']}", vi=p["n"], ll=map_to_lonlat(p["x"], p["y"]), gate=True))
    for c in load_web("game/manifest.json")["cities"]:
        out.append(dict(key="scenes:" + c["id"], vi=c["name"], ll=(c["lon"], c["lat"]), gate=True))
    return out


def resolve_titles(items):
    """Fill qid, and the Wikipedia lead image name (pi), from article titles (vi first, then en)."""
    for lang, field in (("vi", "vi"), ("en", "en")):
        want = {it[field] for it in items if it.get(field) and not it.get("qid")} | \
               {it[field] for it in items if it.get(field) and it.get("qid") and not it.get("pi")}
        for b in batches(sorted(want)):
            j = api(f"{lang}.wikipedia.org", action="query", redirects=1, prop="pageprops|pageimages", ppprop="wikibase_item",
                    piprop="name", pilicense="free", titles="|".join(b))
            q = j.get("query", {})
            to = {}
            for n in q.get("normalized", []) + q.get("redirects", []):
                to[n["from"]] = n["to"]
            pg = {p["title"]: p for p in q.get("pages", []) if not p.get("missing")}
            for it in items:
                t = it.get(field)
                if t not in b:
                    continue
                for _ in range(3):
                    t = to.get(t, t)
                p = pg.get(t)
                if not p or "disambiguation" in p.get("pageprops", {}):
                    continue
                if not it.get("qid") and p.get("pageprops", {}).get("wikibase_item"):
                    it["qid"] = p["pageprops"]["wikibase_item"]
                if p.get("pageimage") and not it.get("pi"):
                    it["pi"] = p["pageimage"]


def resolve_whc(items):
    ref = {it["whc"]: it for it in items if it.get("whc")}
    if not ref:
        return
    q = "SELECT ?s ?r WHERE { ?s wdt:P757 ?r. VALUES ?r { " + " ".join(f'"{r}"' for r in ref) + " } }"
    j = get("https://query.wikidata.org/sparql?format=json&query=" + urllib.parse.quote(q))
    for b in j["results"]["bindings"]:
        ref[b["r"]["value"]]["qid"] = b["s"]["value"].rsplit("/", 1)[1]


def wikidata(items):
    """qid -> {files: [P18 names, preferred first], ll: P625}"""
    out = {}
    for b in batches(sorted({it["qid"] for it in items if it.get("qid")})):
        j = api("www.wikidata.org", action="wbgetentities", ids="|".join(b), props="claims")
        for q, e in j.get("entities", {}).items():
            cl = e.get("claims", {})
            p18 = sorted(cl.get("P18", []), key=lambda c: c.get("rank") != "preferred")
            files = [c["mainsnak"]["datavalue"]["value"] for c in p18
                     if c.get("rank") != "deprecated" and c["mainsnak"].get("datavalue")]
            ll = None
            for c in cl.get("P625", []):
                v = c["mainsnak"].get("datavalue", {}).get("value")
                if v:
                    ll = (v["longitude"], v["latitude"])
                    break
            out[q] = dict(files=files, ll=ll)
    return out


# ---------------------------------------------------------------------------------------------------- licences
FREE = re.compile(r"^(CC0(\b.*)?|CC[- ]BY([- ]SA)?[- ]\d\.\d(\b[- ]\w+)?|Public domain.*|PD\b.*|Copyrighted free use)$", re.I)
BAD = re.compile(r"\b(NC|ND)\b|non-?commercial|no[- ]deriv|fair use|non-?free|all rights reserved|unknown", re.I)


def plain(s):
    s = re.sub(r"<[^>]+>", " ", s or "")
    return re.sub(r"\s+", " ", html.unescape(s)).strip(" ,;")


def licence(m):
    """(short name, url) when the file's metadata allows free reuse with attribution, else None."""
    g = lambda k: (m.get(k) or {}).get("value", "")
    short = plain(g("LicenseShortName"))
    if not short or BAD.search(short) or BAD.search(plain(g("UsageTerms"))):
        return None
    if g("NonFree") in ("true", True) or plain(g("Restrictions")) or g("Copyrighted") == "False" and not re.match(r"(PD|Public)", short, re.I):
        return None
    if short.lower().startswith("copyrighted"):
        return None
    if not FREE.match(short):
        return None
    return short, g("LicenseUrl").strip().replace("http://", "https://", 1)


def commons(names):
    """file name -> {title, url, w, h, author, lic, lic_url, page}"""
    out = {}
    for b in batches(sorted(names)):
        j = api("commons.wikimedia.org", action="query", prop="imageinfo", iiprop="url|size|mime|extmetadata",
                iiextmetadatafilter="LicenseShortName|LicenseUrl|UsageTerms|Artist|Credit|NonFree|Restrictions|Copyrighted",
                titles="|".join("File:" + n for n in b), redirects=1)
        q = j.get("query", {})
        back = {}
        for n in q.get("normalized", []) + q.get("redirects", []):
            back[n["to"]] = n["from"]
        for p in q.get("pages", []):
            ii = (p.get("imageinfo") or [None])[0]
            if not ii or p.get("missing"):
                continue
            orig = p["title"]
            for _ in range(3):
                orig = back.get(orig, orig)
            m = ii.get("extmetadata", {})
            lic = licence(m)
            au = plain((m.get("Artist") or {}).get("value", ""))
            if not au or re.fullmatch(r"unknown( author)?|anonymous|\?", au, re.I):
                au = plain((m.get("Credit") or {}).get("value", ""))
                if re.fullmatch(r"(own work|self[- ]made|unknown|\?)", au, re.I):
                    au = ""
            if not lic or not au or len(au) > 160 or not ii["url"].split("?")[0].lower().endswith(IMG_EXT) or ii["width"] < MIN_W:
                continue
            page = ii["descriptionurl"]
            ii["url"] = ii["url"].split("?")[0]
            out[orig[5:].replace("_", " ")] = dict(title=p["title"], url=ii["url"], w=ii["width"], author=au, lic=lic[0],
                                                   lic_url=lic[1] or page, page=page)
    return out


def thumbs(url, w):
    """Commons thumbnail URLs at the standard widths below the original's width (hot-linked, never rehosted)."""
    m = re.match(r"(https://upload\.wikimedia\.org/wikipedia/commons)/(\w/\w\w/)(.+)$", url)
    return {str(k): f"{m[1]}/thumb/{m[2]}{m[3]}/{k}px-{m[3]}" for k in WIDTHS if k < w}


def build():
    items = places()
    resolve_whc(items)
    resolve_titles(items)
    wd = wikidata(items)
    cand = {}
    for it in items:
        e = wd.get(it.get("qid"), {})
        if it.get("gate") and not (it.get("ll") and e.get("ll") and km(it["ll"], e["ll"]) <= GATE_KM):
            continue
        it["cand"] = [(f, "P18") for f in e.get("files", [])] + ([(it["pi"], "wikipedia")] if it.get("pi") else [])
        for f, _ in it["cand"]:
            cand[f.replace("_", " ")] = 1
    info = commons(cand)
    today = dt.date.today().isoformat()
    res, dropped = {}, 0
    for it in items:
        for f, src in it.get("cand", []):
            i = info.get(f.replace("_", " "))
            if not i:
                continue
            th = thumbs(i["url"], i["w"])
            if not th:
                continue
            res[it["key"]] = dict(file=i["title"], th=th, author=i["author"], lic=i["lic"], lic_url=i["lic_url"], page=i["page"],
                                  via=src, got=today)
            break
        else:
            dropped += 1
    by = {}
    for k in res:
        by.setdefault(k.split(":")[0], [0, 0])[0] += 1
    for it in items:
        by.setdefault(it["key"].split(":")[0], [0, 0])[1] += 1
    write_web("photos.json", dict(
        version=1, built=today,
        rules=("One photo per place: the image Wikidata names (P18) or, failing that, the lead image of the place's Wikipedia "
               "article. Kept only if the Wikimedia Commons file's own licence data says CC0, public domain, CC BY or "
               "CC BY-SA (any version), names an author or credit, has no usage restriction or non-free flag, and is at "
               "least 500 px wide. Lakes, passes, peaks without a Wikidata id and role-play cities are matched by article "
               "title and kept only if Wikidata's coordinates lie within 20 km of the atlas position. Thumbnails are "
               "Commons' own (hot-linked, widths 330, 500, 960 where the original is wider)."),
        sources=["wikimedia_commons_photos", "wikidata"], coverage={k: v for k, v in sorted(by.items())}, items=res))
    print("   ", {k: f"{a}/{b}" for k, (a, b) in sorted(by.items())})
