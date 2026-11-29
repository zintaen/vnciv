"""sacred.json + sacred_rivers.json (stream N4, landscapes & sacred places): data for the 2D atlas and role-play.

sacred.json: a finer type for every place of worship in poi.json (aligned by index), the lunar month table (mùng 1 /
rằm), lighthouses with their light characters, waterfalls, martyrs' cemeteries, tombs (Huế's royal tombs flagged),
Cham towers, flag towers, old houses and wells, islands, valleys, mountain ranges, terraced fields, ridge lines and
ferry crossings. sacred_rivers.json: the OpenStreetMap waterway network (rivers, canals, streams) graded by zoom, each
line drawn downstream. Rules are published in the files; web/js/ext/sacred/plan.js reads them."""
from __future__ import annotations

import datetime as dt
import json
import math
import re
import unicodedata
from collections import Counter, defaultdict

from ..admin import fold
from ..fetch import RAW, manifest
from ..geo import UNIT
from ..store import load_web, write_web as _write_web
from .common import World, wkt_point
from .ext_poi import Placer, centre, dedup, name_of, osm, religion_of
from .ext_sacred_osm import dp, extract


def nfc(o):
    """Every string (keys too) in Unicode NFC: OSM and Wikidata names sometimes come decomposed."""
    if isinstance(o, str):
        return unicodedata.normalize("NFC", o)
    if isinstance(o, list):
        return [nfc(x) for x in o]
    if isinstance(o, dict):
        return {nfc(k): nfc(v) for k, v in o.items()}
    return o


def write_web(name, data):
    _write_web(name, nfc(data))

YEARS = range(2025, 2031)
Q = 2  # coordinates are stored as integers in 1/Q map units (0.1 km)
RIVER_CLS = ("river", "canal", "stream")
RIVER_TOL = {"river": 0.5, "canal": 0.5, "stream": 1.0}  # map units (1 unit = 0.2 km)
RIVER_RPX = {"river": 4, "canal": 10, "stream": 18}  # hex radius on screen (px) from which a class is drawn
STREAM_MIN_KM = 2.0  # streams shorter than this after joining (and unnamed) are left out
LINE_TOL = 0.5
CHAM_STATES = ("QTR", "HUE", "DNA", "QNG", "GLA", "DLA", "KHO", "LDO")
WORSHIP_TYPES = ("chua", "chua_khmer", "thap_cham", "dinh", "den", "mieu", "phu", "nha_tho_ho", "van_mieu", "chinese",
                 "nha_tho", "tin_lanh", "cao_dai", "hoa_hao", "masjid", "hindu", "folk", "other")
NAME_TYPE = [("nhà thờ họ", "nha_tho_ho"), ("nhà thờ tộc", "nha_tho_ho"), ("từ đường", "nha_tho_ho"),
             ("nhà thờ hồi giáo", "masjid"), ("thánh đường hồi giáo", "masjid"), ("masjid", "masjid"), ("mosque", "masjid"),
             ("hội thánh tin lành", "tin_lanh"), ("nhà thờ tin lành", "tin_lanh"), ("chi hội tin lành", "tin_lanh"),
             ("nhà thờ", "nha_tho"), ("giáo xứ", "nha_tho"), ("giáo họ", "nha_tho"), ("nhà nguyện", "nha_tho"),
             ("đan viện", "nha_tho"), ("thánh thất", "cao_dai"), ("tòa thánh", "cao_dai"), ("toà thánh", "cao_dai"),
             ("điện thờ phật mẫu", "cao_dai"), ("chùa", "chua"), ("chua", "chua"), ("tịnh xá", "chua"),
             ("thiền viện", "chua"), ("niệm phật đường", "chua"), ("tịnh thất", "chua"), ("tu viện", "chua"),
             ("văn miếu", "van_mieu"), ("văn thánh", "van_mieu"), ("văn chỉ", "van_mieu"), ("hội quán", "chinese"),
             ("đình", "dinh"), ("đền", "den"), ("điện", "den"), ("phủ", "phu"), ("miếu", "mieu"), ("miễu", "mieu"),
             ("lăng ông", "mieu"), ("am", "chua")]
TYPE_LABELS = {  # [Vietnamese, English] for the map's legend and cards
    "chua": ["Chùa", "Pagoda"], "chua_khmer": ["Chùa Khmer", "Khmer pagoda"], "thap_cham": ["Tháp Chăm", "Cham tower"],
    "dinh": ["Đình", "Communal house"], "den": ["Đền", "Temple"], "mieu": ["Miếu", "Shrine"],
    "phu": ["Phủ", "Mother Goddess palace"], "nha_tho_ho": ["Nhà thờ họ", "Family hall"],
    "van_mieu": ["Văn miếu", "Confucian temple"], "chinese": ["Hội quán, miếu Hoa", "Chinese temple"],
    "nha_tho": ["Nhà thờ", "Church"], "tin_lanh": ["Nhà thờ Tin Lành", "Protestant church"],
    "cao_dai": ["Thánh thất Cao Đài", "Cao Đài temple"], "hoa_hao": ["Hòa Hảo", "Hòa Hảo hall"],
    "masjid": ["Thánh đường Hồi giáo", "Mosque"], "hindu": ["Đền Hindu", "Hindu temple"],
    "folk": ["Nơi thờ tín ngưỡng dân gian", "Folk shrine"], "other": ["Nơi thờ tự khác", "Other place of worship"]}
REL_TYPE = {"buddhist": "chua", "caodaism": "cao_dai", "hoahaoism": "hoa_hao", "muslim": "masjid", "hindu": "hindu",
            "folk": "folk"}
CHINESE = ("chinese_folk", "taoist", "confucian")
PROTESTANT = ("evangelical", "protestant", "cgc-vn", "baptist", "methodist", "adventist", "seventh_day_adventist")
KHMER = re.compile("[ក-៿]")
MARTYRS = re.compile(r"nghĩa trang liệt s[ĩỹ]|nghĩa trang (quốc gia|liệt sĩ quốc gia)", re.I)
TRANSIT = ("highway", "public_transport")
ADMIN = re.compile(r"(huyện|đặc khu|xã|phường|thị trấn|thành phố|quận) ", re.I)  # admin units tagged as islands

RULES = {
    "worship": "Every place of worship of poi.json (same order: worship.type[i] is the type of poi.json "
               "points.worship[i]) typed by the first words of its OpenStreetMap name, else its religion tag. Names: "
               "Chùa / Tịnh xá / Thiền viện / Tu viện / Niệm Phật đường / Am → chùa (pagoda); Đình → đình (communal "
               "house); Đền / Điện → đền (temple); Miếu / Miễu / Lăng Ông → miếu (shrine); Phủ → phủ (Mother Goddess "
               "palace); Nhà thờ họ / tộc, Từ đường → family hall; Văn Miếu / Văn Thánh / Văn chỉ → Confucian temple; "
               "Hội quán → Chinese temple or assembly hall; Nhà thờ / Giáo xứ / Giáo họ / Nhà nguyện / Đan viện → "
               "church; Hội thánh / Nhà thờ Tin Lành → Protestant church; Thánh thất / Tòa Thánh / Điện thờ Phật Mẫu → "
               "Cao Đài; Thánh đường Hồi giáo / Masjid → mosque. A pagoda tagged Theravāda (denomination=theravada) or "
               "named in Khmer script or “Khmer” → Khmer pagoda (most Theravāda pagodas in Vietnam are Khmer; the few "
               "Vietnamese Nam tông ones are counted here too). A pagoda tagged Chinese folk / Taoist / Confucian → "
               "Chinese temple. Without a known name: religion buddhist → chùa, christian → church (Protestant by "
               "denomination evangelical/protestant/…), caodaism → Cao Đài, hoahaoism → Hòa Hảo, muslim → mosque, "
               "hindu → Hindu temple (named Tháp … → Cham tower), Vietnamese folk → folk shrine, else other.",
    "calendar": "Lunar months of the Vietnamese calendar (UTC+7) from Hồ Ngọc Đức's year codes (source hnd_amlich, the same "
                "tables as living.json's Tết dates): for each lunar year, every month with its number, leap flag, "
                "first solar day and length (29/30). Mùng 1 is the first day, rằm the 15th.",
    "lights": "OpenStreetMap lighthouses (man_made=lighthouse) and major/minor lights (seamark:type=light_major/"
              "light_minor) in Vietnam with their seamark:light:* tags: character (Fl flashing, LFl long-flashing, Oc "
              "occulting, Iso isophase, F fixed, Q quick, Mo Morse), group, colour, period (s), range (nautical miles), "
              "focal height (m) and sequence (on+(off) seconds) — sector lights keep their first sector. Where OSM has "
              "no character but a Wikidata lighthouse within 1 km has one (P1030), that is used (src=wikidata). "
              "Duplicates (same name within 0.5 km, unnamed within 50 m) are merged. Lights without a character are "
              "kept (char null): the map shows them without a timed beam.",
    "waterfalls": "OpenStreetMap waterfalls (waterway=waterfall, natural=waterfall), named or not; height in metres "
                  "where tagged. Same name within 0.5 km = one waterfall.",
    "cemeteries": "OpenStreetMap cemeteries (landuse=cemetery, amenity=grave_yard) and other named features whose name "
                  "says Nghĩa trang liệt sĩ (martyrs' cemetery) or Nghĩa trang quốc gia; bus stops named after them are "
                  "left out. Area (ha) is the mapped outline's. Same name within 2 km = one cemetery.",
    "tombs": "Named OpenStreetMap tombs (historic=tomb or tomb=*) and grave yards whose name says Lăng / Mộ (tomb) or "
             "tomb / mausoleum; hue = 1 for a "
             "tomb named Lăng … in Huế (the Nguyễn royal tombs and their kin).",
    "cham_towers": "Named OpenStreetMap historic features and places of worship called Tháp … in the provinces of the "
                   "former Champa coast (Quảng Trị to Lâm Đồng: " + ", ".join(CHAM_STATES) + "), without water, bell "
                   "or TV towers. A name rule, not a register: brick Buddhist towers of the north are not in these "
                   "provinces; a few non-Cham towers there may be.",
    "flag_towers": "Named OpenStreetMap features called Cột cờ … (flag towers: Lũng Cú, Hà Nội, Mũi Cà Mau …), bus "
                   "stops excluded.",
    "old_houses": "Named OpenStreetMap features called Nhà cổ … (old houses), bus stops excluded.",
    "wells": "Named OpenStreetMap features called Giếng … that are historic, tourist or tagged man_made=water_well "
             "(old village and Cham wells), bus stops excluded.",
    "islands": "Named OpenStreetMap islands, islets and archipelagos (place=island/islet/archipelago) in Vietnam or its "
               "waters (within 8 hexes of a Vietnamese land hex); the Vietnamese name (name:vi) is preferred; area km² "
               "for mapped outlines. Administrative units tagged as islands (Huyện / Đặc khu / Xã … names) are left out. Same name within 3 km = one island. The Hoàng Sa and Trường Sa islands are in "
               "places.json.",
    "valleys": "Named OpenStreetMap valleys (natural=valley).",
    "ranges": "Mountain ranges: Wikidata items in Vietnam that are mountain ranges (subclass of Q46831) with a "
              "coordinate (a label point, not an outline; some items are single massifs), plus OpenStreetMap "
              "natural=mountain_range features. Wikipedia sitelinks rank them (a rough fame measure).",
    "terraces": "Terraced fields: Wikidata items in Vietnam labelled Ruộng bậc thang … with a coordinate. OpenStreetMap "
                "does not map terraces; their seasons are in seasons.json (Mù Cang Chải, Hoàng Su Phì).",
    "ridges": "OpenStreetMap ridge and arête lines (natural=ridge/arete) in Vietnam, simplified to "
              f"{LINE_TOL * 0.2 * 1000:.0f} m; most are unnamed.",
    "ferries": "OpenStreetMap ferry routes (route=ferry ways) touching Vietnam, simplified to "
               f"{LINE_TOL * 0.2 * 1000:.0f} m. kind: pha (car ferry: named Phà … or tagged motor_vehicle/motorcar), "
               "tau (passenger boat: named Tàu … / cao tốc / waterbus), do (rowing or small boat: Đò … / Bến đò …), "
               "else ferry.",
    "rivers": "OpenStreetMap waterways (waterway=river, canal, stream) in Vietnam. Ways of the same class and name that "
              "continue one another are joined; lines are simplified (river and canal "
              f"{RIVER_TOL['river'] * 200:.0f} m, stream {RIVER_TOL['stream'] * 200:.0f} m); unnamed streams shorter "
              f"than {STREAM_MIN_KM:g} km after joining are left out. Each line runs downstream: OpenStreetMap draws "
              "waterways in the direction of flow (a few ways may be drawn the wrong way; canals can flow both ways "
              "with the tide). Zoom: a class is drawn once the hex radius on screen reaches rpx[class] pixels. No "
              "source states river colours, so none are given.",
}


# --- helpers ---------------------------------------------------------------------------------------------------------

def nm(t):
    n = (t.get("name:vi") or t.get("name") or "").strip()
    return n or None


def placed(P, lon, lat):
    p = P(lon, lat)
    return list(p) if p else None


def sea_place(W, lon, lat, rings=8):
    """(x, y, province) for an island: the province comes from the nearest Vietnamese land hex within `rings`."""
    x, y = W.proj(lon, lat)
    cell, k = W.place(lon, lat, rings)
    if cell is None:
        return None
    prov = W.old_new[k] if k is not None and k >= 0 else W.owner[cell]
    return [round(x, 1), round(y, 1), prov]


def enc(xy_flat, tol):
    """[x, y, …] map units → simplified, quantised, delta-encoded ints [x0, y0, dx1, dy1, …] (1/Q units)."""
    pts = dp(list(zip(xy_flat[0::2], xy_flat[1::2])), tol)
    out, px, py = [], 0, 0
    for x, y in pts:
        qx, qy = round(x * Q), round(y * Q)
        if out and qx == px and qy == py:
            continue
        out += [qx - px, qy - py]
        px, py = qx, qy
    return out if len(out) >= 4 else None


def flat_len_km(f):
    return sum(math.hypot(f[i + 2] - f[i], f[i + 3] - f[i + 1]) for i in range(0, len(f) - 2, 2)) / UNIT


def first_light(t, key):
    return t.get(f"seamark:light:{key}") or t.get(f"seamark:light:1:{key}")


def num(v):
    try:
        return float(str(v).split(";")[0].replace(",", ".").strip().rstrip("m").strip())
    except (TypeError, ValueError):
        return None


P1030 = re.compile(r"^(Al\.)?(L?Fl|Oc|Iso|F|V?Q|Mo)\s*(\(([^)]*)\))?\s*([WRGY](?:\s*[WRGY])*)?\s*(\d+(?:\.\d+)?)\s*s", re.I)
COLOURS = {"W": "white", "R": "red", "G": "green", "Y": "yellow"}


def parse_p1030(s):
    """'Fl(3+1) W 20s' → {char, group, colour, period}."""
    m = P1030.match((s or "").strip())
    if not m:
        return None
    return {"char": (m.group(1) or "") + m.group(2), "group": m.group(4),
            "colour": COLOURS.get((m.group(5) or "W").split()[0].upper()), "period": float(m.group(6))}


def wd_rows(name):
    p = RAW / "wikidata_sacred" / name
    return json.loads(p.read_text())["results"]["bindings"] if p.exists() else []


def v(b, k):
    return b[k]["value"] if k in b else None


def merge_named(rows, km, prefer=None):
    """Drop rows whose folded name repeats within `km` of an earlier one (rows sorted best first). [x, y, name, …]."""
    if prefer:
        rows = sorted(rows, key=prefer)
    seen, out = defaultdict(list), []
    for r in rows:
        key = fold(r[2]) if r[2] else None
        lim = km if key else 0.05
        bucket = seen[key or ""]
        if any(math.hypot(r[0] - x, r[1] - y) / UNIT < lim for x, y in bucket):
            continue
        bucket.append((r[0], r[1]))
        out.append(r)
    return out


# --- worship ---------------------------------------------------------------------------------------------------------

def worship_type(t):
    rel = religion_of(t)
    name = (name_of(t) or "").lower()
    r = (t.get("religion") or "").lower()
    den = (t.get("denomination") or "").lower()
    hit = next((ty for pre, ty in sorted(NAME_TYPE, key=lambda x: -len(x[0])) if name == pre or name.startswith(pre + " ")),
               None)
    if hit in (None, "chua") and (den == "theravada" or KHMER.search(t.get("name") or "") or "khmer" in name):
        return "chua_khmer"
    if hit == "chua" and r in CHINESE:
        return "chinese"
    if hit == "chua" and rel == "christian":
        hit = None
    if hit:
        return hit
    if r == "hindu":
        return "thap_cham" if name.startswith("tháp ") else "hindu"
    if rel == "christian":
        return "tin_lanh" if den in PROTESTANT else "nha_tho"
    if r in CHINESE:
        return "chinese"
    return REL_TYPE.get(rel, "other")


def worship(P):
    """Rows built exactly as ext_poi.worship() builds poi.json's (same sort, same dedup), with the type appended."""
    rows = []
    for e in osm("osm_poi", "worship.json"):
        t = e.get("tags", {})
        p = P(*centre(e))
        if p:
            rows.append([*p[:2], name_of(t), p[2], WORSHIP_TYPES.index(worship_type(t))])
    rows.sort(key=lambda r: r[2] is None)
    return dedup(rows)


# --- calendar --------------------------------------------------------------------------------------------------------

def calendar():
    from .ext_seasons import lunar_months, year_codes
    codes = year_codes()
    out = {}
    for y in YEARS:
        out[str(y)] = [[m, int(leap), first.isoformat(), n] for m, leap, first, n in lunar_months(y, codes[y])]
    return out


# --- points ----------------------------------------------------------------------------------------------------------

def points(W, P, cache):
    """{kind: rows} from the OSM points and areas."""
    out = defaultdict(list)
    feats = [(lon, lat, t, None) for _, _, lon, lat, t in cache["points"]]
    feats += [(lon, lat, t, km2) for _, _, lon, lat, km2, t in cache["areas"]]
    for lon, lat, t, km2 in feats:
        n = nm(t)
        transit = any(k in t for k in TRANSIT)
        if t.get("place") in ("island", "islet", "archipelago"):
            if n and not KHMER.search(n) and not re.search(r"[一-鿿]", n):
                p = sea_place(W, lon, lat)
                if p:
                    out["islands"].append(p[:2] + [n, p[2], round(km2, 3) if km2 else None, t["place"]])
            continue
        p = placed(P, lon, lat)
        if not p:
            continue
        x, y, prov = p
        low = (n or "").lower()
        if t.get("waterway") == "waterfall" or t.get("natural") == "waterfall":
            out["waterfalls"].append([x, y, n, prov, num(t.get("height"))])
        if t.get("man_made") == "lighthouse" or (t.get("seamark:type") or "").startswith("light_m"):
            out["lights"].append([x, y, n, prov, t])
        if n and not transit and MARTYRS.search(n):
            out["cemeteries"].append([x, y, n, prov, round(km2 * 100, 1) if km2 else None])
        if n and (t.get("historic") == "tomb" or t.get("tomb") or t.get("amenity") == "grave_yard") \
                and re.search(r"\b(lang|mo|tomb|mausoleum)\b", fold(n)):
            out["tombs"].append([x, y, n, prov, int(low.startswith("lăng ") and W.states[prov] == "HUE")])
        if n and not transit and low.startswith("tháp ") and t.get("historic") \
                and W.states[prov] in CHAM_STATES and not re.search(r"nước|chuông|truyền hình|ăng ten", low):
            out["cham_towers"].append([x, y, n, prov])
        if n and not transit and low.startswith("cột cờ"):
            out["flag_towers"].append([x, y, n, prov])
        if n and not transit and low.startswith("nhà cổ"):
            out["old_houses"].append([x, y, n, prov])
        if n and not transit and low.startswith("giếng") and (t.get("historic") or t.get("tourism")
                                                             or t.get("man_made") == "water_well"):
            out["wells"].append([x, y, n, prov])
        if n and t.get("natural") == "valley":
            out["valleys"].append([x, y, n, prov])
        if n and t.get("natural") == "mountain_range":
            out["ranges"].append([x, y, n, None, prov, None, None, "osm"])
    return out


def lights(rows, P):
    wd = []
    for b in wd_rows("lights.json"):
        lon, lat = wkt_point(v(b, "c"))
        wd.append((lon, lat, b))
    out = []
    for x, y, n, prov, t in rows:
        ch = first_light(t, "character")
        row = {"char": ch, "group": first_light(t, "group"), "colour": first_light(t, "colour"),
               "period": num(first_light(t, "period")), "range": num(first_light(t, "range")),
               "height": num(first_light(t, "height")), "sequence": first_light(t, "sequence"), "src": "osm" if ch else None}
        for lon, lat, b in wd:
            wx, wy = P.W.proj(lon, lat)
            if math.hypot(wx - x, wy - y) / UNIT < 1.0:
                if not n:
                    n = v(b, "vi")
                if not ch and parse_p1030(v(b, "ch")):
                    row.update(parse_p1030(v(b, "ch")), src="wikidata")
                    row["range"] = row["range"] or num(v(b, "range"))
                    row["height"] = row["height"] or num(v(b, "height"))
        out.append([x, y, n, prov, row["char"], row["group"], row["colour"], row["period"], row["range"], row["height"],
                    row["sequence"], row["src"]])
    return merge_named(out, 0.5, prefer=lambda r: r[4] is None)


def ranges(P, osm_rows):
    out = []
    for b in wd_rows("ranges.json"):
        p = placed(P, *wkt_point(v(b, "c")))
        if p:
            out.append([p[0], p[1], v(b, "vi") or v(b, "en"), v(b, "en"), p[2],
                        v(b, "s").rsplit("/", 1)[1], int(v(b, "sl") or 0), "wikidata"])
    out = [r for r in out if r[2]]
    out.sort(key=lambda r: -r[6])
    return merge_named(out + osm_rows, 5.0)


def terraces(P):
    out = []
    for b in wd_rows("terraces.json"):
        if v(b, "c"):
            p = placed(P, *wkt_point(v(b, "c")))
            if p:
                out.append([p[0], p[1], v(b, "vi"), p[2], v(b, "s").rsplit("/", 1)[1]])
    return out


# --- lines -----------------------------------------------------------------------------------------------------------

def in_vn(P, flat):
    """True when the line's first, middle or last vertex lies in Vietnam."""
    n = len(flat) // 2
    for i in (0, n // 2, n - 1):
        lon, lat = P.W.proj.inverse(flat[2 * i], flat[2 * i + 1])
        if P(lon, lat):
            return True
    return False


def join(ways):
    """Join ways [name, flat] of one class and name where exactly one way ends at the point where exactly one starts."""
    starts, ends = defaultdict(list), defaultdict(list)
    for k, (_, f) in enumerate(ways):
        starts[(f[0], f[1])].append(k)
        ends[(f[-2], f[-1])].append(k)

    def nxt(k):
        e = (ways[k][1][-2], ways[k][1][-1])
        return starts[e][0] if len(starts[e]) == 1 and len(ends[e]) == 1 and starts[e][0] != k else None

    has_prev = {j for k in range(len(ways)) for j in [nxt(k)] if j is not None}
    used, out = set(), []
    for k in [k for k in range(len(ways)) if k not in has_prev] + list(range(len(ways))):  # heads first, then loops
        if k in used:
            continue
        used.add(k)
        line, j = list(ways[k][1]), nxt(k)
        while j is not None and j not in used:
            used.add(j)
            line += ways[j][1][2:]
            j = nxt(j)
        out.append((ways[k][0], line))
    return out


def rivers(P, cache):
    groups = defaultdict(list)
    for _, cls, name, flat, *rest in cache["lines"]["waterway"]:
        if len(flat) >= 4:
            groups[(cls, name)].append((name, flat))
    names, idx = [], {}
    lines = {c: [] for c in RIVER_CLS}
    counts = Counter()
    for (cls, name), ways in sorted(groups.items(), key=lambda kv: (kv[0][0], kv[0][1] or "")):
        for n, f in (join(ways) if len(ways) > 1 else ways):
            if cls == "stream" and not n and flat_len_km(f) < STREAM_MIN_KM:
                continue
            if not in_vn(P, f):
                continue
            e = enc(f, RIVER_TOL[cls])
            if not e:
                continue
            if n not in idx:
                idx[n] = len(names) if n else -1
                if n:
                    names.append(n)
            lines[cls].append([idx[n], *e])
            counts[cls] += 1
    return {"names": names, "lines": lines, "counts": dict(counts)}


def ferries(P, cache):
    out = []
    for _, _, name, flat, t in cache["lines"]["ferry"]:
        if not in_vn(P, flat):
            continue
        low = (name or "").lower()
        kind = ("pha" if low.startswith("phà") or t.get("motor_vehicle") == "yes" or t.get("motorcar") == "yes" else
                "tau" if low.startswith("tàu") or "cao tốc" in low or "waterbus" in low else
                "do" if low.startswith(("đò", "bến đò")) else "ferry")
        e = enc(flat, LINE_TOL)
        if e:
            out.append([name, kind, e])
    return out


def ridges(P, cache):
    return [e for _, _, _, flat in cache["lines"]["ridge"] if in_vn(P, flat) for e in [enc(flat, LINE_TOL)] if e]


# --- build -----------------------------------------------------------------------------------------------------------

def build():
    W = World()
    P = Placer(W)
    cache = extract(W.proj)
    states = [s["abbr"] for s in load_web("world.json")["states"]]
    poi = load_web("poi.json")

    wrows = worship(P)
    pw = poi["points"]["worship"]
    if len(wrows) != len(pw) or any(a[2] != b[2] for a, b in zip(wrows, pw)):
        raise SystemExit("ext_sacred: worship rows no longer line up with poi.json (rebuild ext_poi first)")
    types = [r[4] for r in wrows]

    pts = points(W, P, cache)
    lt = lights(pts["lights"], P)
    out = {
        "version": 1, "built": dt.date.today().isoformat(),
        "vintage": f"OpenStreetMap extract vietnam-261127 (Geofabrik, 2026-11-27); Wikidata retrieved "
                   f"{manifest('wikidata_sacred').get('ranges.json', {}).get('retrieved', '')}",
        "sources": ["h3_osm_vietnam", "osm_poi", "wikidata_sacred", "hnd_amlich"],
        "rules": RULES, "states": states,
        "worship": {"types": list(WORSHIP_TYPES), "labels": TYPE_LABELS, "of": "poi.json points.worship", "count": len(types), "type": types},
        "calendar": {"lunar_months": calendar(), "cols": ["month", "leap", "first_day", "days"]},
        "cols": {"lights": ["x", "y", "name", "state", "char", "group", "colour", "period_s", "range_nm", "height_m",
                            "sequence", "src"],
                 "waterfalls": ["x", "y", "name", "state", "height_m"],
                 "cemeteries": ["x", "y", "name", "state", "ha"],
                 "tombs": ["x", "y", "name", "state", "hue"],
                 "cham_towers": ["x", "y", "name", "state"], "flag_towers": ["x", "y", "name", "state"],
                 "old_houses": ["x", "y", "name", "state"], "wells": ["x", "y", "name", "state"],
                 "islands": ["x", "y", "name", "state", "km2", "kind"], "valleys": ["x", "y", "name", "state"],
                 "ranges": ["x", "y", "name", "en", "state", "wikidata", "sitelinks", "src"],
                 "terraces": ["x", "y", "name", "state", "wikidata"],
                 "ferries": ["name", "kind", "path"], "ridges": "path"},
        "path_encoding": f"[x0, y0, dx1, dy1, …] integers in 1/{Q} map units (0.1 km), each step relative to the last",
        "lights": lt,
        "waterfalls": merge_named(pts["waterfalls"], 0.5),
        "cemeteries": merge_named(pts["cemeteries"], 2.0, prefer=lambda r: r[4] is None),
        "tombs": merge_named(pts["tombs"], 0.5),
        "cham_towers": merge_named(pts["cham_towers"], 0.5),
        "flag_towers": merge_named(pts["flag_towers"], 0.5),
        "old_houses": merge_named(pts["old_houses"], 0.3),
        "wells": merge_named(pts["wells"], 0.3),
        "islands": merge_named(pts["islands"], 3.0, prefer=lambda r: -(r[4] or 0)),
        "valleys": merge_named(pts["valleys"], 1.0),
        "ranges": ranges(P, pts["ranges"]),
        "terraces": terraces(P),
        "ridges": ridges(P, cache),
        "ferries": ferries(P, cache),
    }
    out["counts"] = {k: len(out[k]) for k in ("lights", "waterfalls", "cemeteries", "tombs", "cham_towers",
                                              "flag_towers", "old_houses", "wells", "islands", "valleys", "ranges",
                                              "terraces", "ridges", "ferries")}
    out["counts"]["worship_by_type"] = dict(Counter(WORSHIP_TYPES[k] for k in types).most_common())
    out["counts"]["lights_with_character"] = sum(1 for r in lt if r[4])
    write_web("sacred.json", out)

    rv = rivers(P, cache)
    # canal and stream lines (drawn only from rpx 10 / 18) go to their own files, fetched when first needed, so the
    # always-loaded file stays within the 200 kB gz payload budget; names stay here, shared by every part
    head = {"version": 1, "built": out["built"], "vintage": out["vintage"].split(";")[0], "sources": ["h3_osm_vietnam"],
            "rules": {"rivers": RULES["rivers"]}}
    parts = {c: f"sacred_rivers_{c}.json" for c in RIVER_CLS if c != "river"}
    for c, f in parts.items():
        write_web(f, {**head, "class": c, "names_in": "sacred_rivers.json", "lines": rv["lines"].pop(c),
                      "count": rv["counts"][c]})
    write_web("sacred_rivers.json", {
        **head, "classes": list(RIVER_CLS), "rpx": RIVER_RPX,
        "path_encoding": out["path_encoding"] + "; the first number of a line is its index in names (-1 = unnamed)",
        "parts": parts, **rv})
