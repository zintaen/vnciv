"""transit.json and vehmix.json (phase V): schedules for the coming rule-based sim (phase S) and the role-play (G5d).

transit.json
* rail: the North–South line's SE trains (and the TN trains at Tết 2027): arrival / departure at every station they call
  at and each station's km from Hà Nội, from Vietnam Railways' public timetable (giotaugiave.dsvn.vn, saved responses in
  data/raw/transit_dsvn), every terminal departure checked against Báo Văn hoá's report; positions: the OSM station of
  that name. Times are minutes after 00:00 of the train's departure day (so they increase along the run).
* metro: Hanoi 2A and 3 (elevated section) and HCMC Line 1: stations and line length from OpenStreetMap
  (route=subway|light_rail relations), hours and headways from the operators' announcements as reported by the press.
* cable: Fansipan, Bà Nà, Hòn Thơm: the OSM aerialway ways and their end stations, hours / length / ride time cited.
* ferry: island routes (travel.json ferry legs, OSM) with a departure timetable only where a citable source exists.
* air: travel.json's domestic air legs (routes only, never airline timetables); the one route frequency figure found
  is a holiday peak and is labelled so.
vehmix.json: VHLSS 2022 cars / motorbikes per 100 households (urban, rural, six regions), the 63 former provinces'
regions (VHLSS table 1.10) and each new province's region (that of the former province holding its seat), plus the
illustrative shares of the v2 vehicle kinds by region and setting (street/atlas-v.js pickV).

Every number below is checked to appear in the saved source text (the build stops if a source changed).
"""
from __future__ import annotations

import json
import math
import re
import unicodedata
from collections import defaultdict
from datetime import datetime, timedelta, timezone

from ..fetch import RAW, ROOT, manifest
from ..geo import MapProjection
from ..store import write_web
from .world import FRAME, MARGIN

OSM_CACHE = RAW / "transit_osm" / "osm_transit.json"
PBF = RAW / "big" / "h3_osm_vietnam" / "vietnam-261127.osm.pbf"


def _text(source, name):
    return (RAW / source / name).read_text(errors="replace")


def _need(source, name, *needles):
    t = _text(source, name)
    flat = re.sub(r"\s+", " ", t)
    for s in needles:
        if s not in t and re.sub(r"\s+", " ", s) not in flat:
            raise SystemExit(f"ext_transit: '{s}' not found in {source}/{name}: the source changed, check the numbers")
    return t


def _date(source, name):
    return manifest(source).get(name, {}).get("retrieved")


def hm(s):
    h, m = s.replace("h", ":").split(":")
    return int(h) * 60 + int(m or 0)


def km_between(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[1], a[0], b[1], b[0]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * 6371.0088 * math.asin(math.sqrt(h))


PROJ = MapProjection(FRAME["min_x"], FRAME["max_y"], MARGIN)


def xy(lon, lat):
    x, y = PROJ(lon, lat)
    return round(x, 2), round(y, 2)


# --- rail ---------------------------------------------------------------------------------------------------------------
RS = "transit_rail_timetable"
DS = "transit_dsvn"
STATIONS_CACHE = RAW / "transit_osm" / "osm_rail_stations.json"
LINE_KM = 1726
BRANCH = {"Quy Nhơn", "Phan Thiết", "Phong Nha"}  # branch-line ends (Diêu Trì – Quy Nhơn, Bình Thuận – Phan Thiết, …)


def dsvn_runs():
    """The saved timetable runs (pipeline/sources_transit.DSVN_RUNS): [{id, pa, day, stops: [(station, km from the
    train's origin, arrival, departure)]}], times in minutes after 00:00 of the run's first day (None at the origin's
    arrival and the terminus's departure)."""
    from ..sources_transit import DSVN_LISTS, DSVN_RUNS
    names = {}
    for o, c, d in DSVN_LISTS:
        for t in json.loads(_text(DS, f"mactaus_option{o}_chieu{c}_{d}.json")):
            names[t["paTau"]] = t["macTau"].replace("Ð", "Đ")  # (the site writes Ð, U+00D0, in HÐ)
    runs = []
    for pa, day in DSVN_RUNS.items():
        rows = json.loads(_text(DS, f"giotaus_{pa}_{day}.json"))
        d0 = datetime.fromisoformat(rows[0]["ngayDi"]).date()
        stops = []
        for i, r in enumerate(rows):
            base = (datetime.fromisoformat(r["ngayDi"]).date() - d0).days * 1440
            dep, arr = base + hm(r["gioDi"][:5]), base + hm(r["gioDen"][:5])
            if arr > dep:  # (the day is the departure's: an arrival before midnight)
                arr -= 1440
            stops.append((r["tenGa"], r["km"], None if i == 0 else arr, None if i == len(rows) - 1 else dep))
        runs.append(dict(id=names[pa], pa=pa, day=day, stops=stops))
    return runs


def osm_rail_stations():
    """Named OSM railway=station|halt nodes (not metro / tram / funicular), cached (~1 s; `uv run --group h3`)."""
    if STATIONS_CACHE.exists():
        return json.loads(STATIONS_CACHE.read_text())
    import osmium
    out = []
    for o in osmium.FileProcessor(str(PBF), osmium.osm.NODE).with_filter(osmium.filter.KeyFilter("railway")):
        t = dict(o.tags)
        if t.get("railway") in ("station", "halt") and t.get("name") and t.get("station") not in (
                "subway", "light_rail", "monorail", "tram", "funicular"):
            out.append(dict(id=o.id, name=t["name"], lon=o.location.lon, lat=o.location.lat))
    STATIONS_CACHE.parent.mkdir(parents=True, exist_ok=True)
    STATIONS_CACHE.write_text(json.dumps(out, ensure_ascii=False))
    return out


def fold(s):
    s = unicodedata.normalize("NFD", s.lower().replace("đ", "d"))
    s = re.sub(r"[^a-z0-9 ]", "", s.encode("ascii", "ignore").decode()).strip()
    return s[3:] if s.startswith("ga ") else s


def line_km(runs):
    """Station → km from Hà Nội along the line, from the runs leaving Hà Nội or Sài Gòn, then the others (their origin's
    km plus or minus theirs: odd numbers run south). Branch stations (BRANCH) get none."""
    km = {"Hà Nội": 0, "Sài Gòn": LINE_KM}
    for first in (True, False):
        for r in runs:
            o = r["stops"][0][0]
            if (o in ("Hà Nội", "Sài Gòn")) != first or o not in km:
                continue
            sg = 1 if int(re.sub(r"\D", "", r["id"])) % 2 else -1
            for name, k, _a, _d in r["stops"]:
                v = km[o] + sg * k
                if name in BRANCH:
                    break
                assert km.setdefault(name, v) == v, (r["id"], name, km[name], v)
    return km


def rail(travel):
    _need(RS, "baovanhoa_242898.txt", "từ ngày 17.8 đến hết ngày 30.12.2026")
    bvh = _need(RS, "baovanhoa_242898.txt",
                "tàu SE1 chạy lúc 21h45, SE3 chạy lúc 19h20, SE5 chạy lúc 8h00, SE7 chạy lúc 6h00, và SE9 chạy lúc 13h00",
                "tàu SE2 chạy lúc 20h35, SE4 chạy lúc 19h20, SE6 chạy lúc 8h45, SE8 chạy lúc 6h00, SE10 chạy lúc 13h15")
    official = {t: hm(v) for t, v in re.findall(r"(SE\d+) chạy lúc (\d+h\d\d)", bvh)}
    sggp = _need(RS, "sggp_870259.txt", "từ ngày 23-1 đến 25-2-2027",
                 "7 đôi tàu Thống Nhất chạy hàng ngày gồm SE1/SE2, SE3/SE4, SE5/SE6, SE7/SE8, SE9/SE10, SE11/SE12, SE23/SE24",
                 "2 đôi TN3/4 và TN5/6")
    del sggp
    runs = dsvn_runs()
    km = line_km(runs)
    # the SE and TN trains whose every stop is on the main line (SE29/SE30 run to Quy Nhơn, on its branch)
    mine = [r for r in runs if re.fullmatch(r"(SE|TN)\d+", r["id"]) and all(s[0] in km for s in r["stops"])]
    names = sorted({s[0] for r in mine for s in r["stops"]}, key=km.get)
    assert [km[n] for n in names] == sorted(set(km[n] for n in names)), "one station per km"
    # positions: the OSM station of that name (Thanh Hoá = Thanh Hóa); with several, the one nearest the previous station
    osm = defaultdict(list)
    for s in osm_rail_stations():
        osm[fold(s["name"])].append(s)
    stations, last = [], None
    for n in names:
        st = {"name": n, "km": km[n]}
        c = osm.get(fold(n), [])
        if c:
            e = min(c, key=lambda s: km_between((s["lon"], s["lat"]), last) if last else 0)
            last = (e["lon"], e["lat"])
            st.update(osm=f"node/{e['id']}", lon=round(e["lon"], 6), lat=round(e["lat"], 6), x=xy(e["lon"], e["lat"])[0],
                      y=xy(e["lon"], e["lat"])[1])
        stations.append(st)
    assert sum("x" in s for s in stations) >= len(stations) - 3, [s["name"] for s in stations if "x" not in s]
    idx = {n: i for i, n in enumerate(names)}

    def row(r):
        south = int(r["id"][2:]) % 2 == 1
        if r["id"] in official:
            assert official[r["id"]] == r["stops"][0][3], (r["id"], official[r["id"]], r["stops"][0][3])
        return {"id": r["id"], "dir": "S" if south else "N", "stops": [[idx[n], a, d] for n, _k, a, d in r["stops"]],
                "checked_official": r["id"] in official}
    key = lambda r: (r["id"][:2] != "SE", int(r["id"][2:]))
    trains = [row(r) for r in sorted(mine, key=key) if r["day"] == "2026-12-15"]
    tet = [row(r) for r in sorted(mine, key=key) if r["day"] == "2027-02-01" and r["id"].startswith("TN")]
    return {
        "line": "Đường sắt Bắc – Nam", "km": LINE_KM, "stations": stations, "trains": trains,
        "valid": {"from": "2026-08-17", "to": "2026-12-30", "sample_date": "2026-12-15", "checked": _date(DS, "giotaus_9175_2026-12-15.json")},
        "tet_2027": {"from": "2027-01-23", "to": "2027-02-25", "pairs": ["SE1/SE2", "SE3/SE4", "SE5/SE6", "SE7/SE8", "SE9/SE10",
                                                                       "SE11/SE12", "SE23/SE24", "TN3/TN4", "TN5/TN6"],
                     "sample_date": "2027-02-01", "trains": tet, "sources": [DS, RS],
                     "note": "TN trains run only in this period (times of 1 Feb 2027); the SE trains' Tết times differ "
                             "from the ones above and are not included"},
        "sources": [DS, RS], "retrieved": _date(DS, "giotaus_9175_2026-12-15.json"),
        "note": "Every station the train calls at, from Vietnam Railways' timetable (giotaugiave.dsvn.vn) for 15 Dec 2026; "
                "km from Hà Nội; minutes after 00:00 of the departure day; stops [station index, arrival, departure]; "
                "stations without x, y were not found in OpenStreetMap by name.",
    }


# --- OpenStreetMap (metro stations, cable cars) -------------------------------------------------------------------------
def osm_extract():
    """Cache of the OSM features this builder needs (route=subway|light_rail|monorail|aerialway relations, aerialway
    ways, aerialway / metro station nodes) from the Geofabrik extract (pyosmium FileProcessor with a key filter, ~10 s;
    `uv run --group h3`)."""
    if OSM_CACHE.exists():
        return json.loads(OSM_CACHE.read_text())
    import osmium
    fp = osmium.FileProcessor(str(PBF)).with_locations().with_filter(
        osmium.filter.KeyFilter("aerialway", "station", "subway", "light_rail", "route"))
    rels, aw, an = [], [], []
    for o in fp:
        t = dict(o.tags)
        if o.is_relation():
            if t.get("route") in ("subway", "light_rail", "monorail", "aerialway"):
                rels.append(dict(id=o.id, tags=t, members=[(m.type, m.ref, m.role) for m in o.members]))
        elif o.is_way():
            if t.get("aerialway") in ("cable_car", "gondola", "mixed_lift"):
                aw.append(dict(id=o.id, tags=t, pts=[(n.lon, n.lat) for n in o.nodes if n.location.valid()]))
        elif o.is_node():
            if t.get("aerialway") == "station" or t.get("station") in ("subway", "light_rail", "monorail") \
                    or t.get("subway") == "yes" or t.get("light_rail") == "yes":
                an.append(dict(id=o.id, tags=t, lon=o.location.lon, lat=o.location.lat))
    out = dict(rels=rels, aw=aw, an=an)
    OSM_CACHE.parent.mkdir(parents=True, exist_ok=True)
    OSM_CACHE.write_text(json.dumps(out, ensure_ascii=False))
    return out


# --- metro --------------------------------------------------------------------------------------------------------------
M2, M3, M1 = "transit_metro_hn2a", "transit_metro_hn3", "transit_metro_hcm1"
METRO = [
    dict(id="hn2a", name="Tuyến 2A Cát Linh – Hà Đông", city="hn", ref=("T2A",), match=("Cát Linh",), status="open"),
    dict(id="hn3", name="Tuyến 3 Nhổn – Ga Hà Nội", city="hn", ref=("T3",), match=("Nhổn",), status="elevated section open"),
    dict(id="hcm1", name="Tuyến 1 Bến Thành – Suối Tiên", city="hcm", ref=("L1",), match=("Bến Thành", "Suối Tiên"), status="open"),
]


def metro_service():
    _need(M2, "vietnamnews_1765514.txt", "February 09, 2026 - 15:44", "from February 9",
          "peak hours will be from 6.30 to 9am and from 16.30 to 19.30, with a train frequency of six minutes per trip",
          "During off-peak periods from 5.30 to 6am and from 9am to 16:30, trains will operate at 10-minute intervals.",
          "From 19:30 to 22:00, the frequency will be adjusted to 15 minutes per trip", "from 5:30 to 22:00 daily",
          "operate at a uniform frequency of 10 minutes per trip throughout the day", "Line 3.1 (elevated section)")
    _need(M2, "nhandan_942069.txt", "tần suất chạy tàu 6 phút/chuyến", "từ 5 giờ 30 phút đến 22 giờ hằng ngày",
          "số 3.1 (đoạn trên cao) là 10 phút/chuyến")
    hanoi = [
        {"days": "mon-fri", "open": "05:30", "close": "22:00",
         "windows": [["05:30", "06:00", 10], ["06:30", "09:00", 6], ["09:00", "16:30", 10], ["16:30", "19:30", 6],
                     ["19:30", "22:00", 15]],
         "gaps": "06:00–06:30 not stated in the announcement"},
        {"days": "sat-sun,holidays", "open": "05:30", "close": "22:00", "windows": [["05:30", "22:00", 10]]},
    ]
    _need(M3, "tienphong_1842009.txt", "tổng chiều dài là 12,5km, trong đó có 8 ga trên cao và 4 ga ngầm",
          "Đoạn trên cao chính thức vận hành thương mại từ ngày 8/8/2024, với tổng chiều dài 8,5km từ Nhổn đến Cầu Giấy",
          "đưa đoạn tuyến ngầm vào vận hành thương mại từ tháng 12/2027")
    _need(M1, "voh_641965.txt", "Từ ngày 2/1/2026, Metro sẽ áp dụng biểu đồ chạy tàu mới cho năm 2026",
          "từ thứ Hai đến thứ Năm, Metro phục vụ hành khách từ 05g00 sáng đến 22g00 đêm với 246 chuyến/ngày",
          "Giờ cao điểm sáng/chiều, tàu đến liên tục từ 6 đến 8 phút",
          "tăng lên 254 chuyến/ngày và kéo dài thời gian hoạt động thêm 1 tiếng, đến 23g00 đêm",
          "Metro hoạt động suốt từ 05g00 đến 23g00 với 250 chuyến/ngày",
          "Giãn cách giờ cao điểm được duy trì ở mức 7 – 8 phút/chuyến, giờ bình thường là 10 phút/chuyến.")
    hcm = [
        {"days": "mon-thu", "open": "05:00", "close": "22:00", "trips": 246, "peak_min": [6, 8], "base_min": None},
        {"days": "fri", "open": "05:00", "close": "23:00", "trips": 254, "peak_min": [6, 8], "base_min": None},
        {"days": "sat-sun", "open": "05:00", "close": "23:00", "trips": 250, "peak_min": [7, 8], "base_min": 10},
    ]
    return {
        "hn2a": dict(service=hanoi, valid_from="2026-02-09", sources=[M2]),
        "hn3": dict(service=hanoi, valid_from="2026-02-09", sources=[M2, M3], open_km=8.5, total_km=12.5,
                    underground_planned="2027-12", note="Elevated Nhổn – Cầu Giấy section in service since 2024-08-08; the "
                    "underground section to Ga Hà Nội is under construction"),
        "hcm1": dict(service=hcm, valid_from="2026-01-02", sources=[M1],
                     note="The peak hours' clock times and the Mon–Fri off-peak headway are not stated"),
    }


def _line_relation(osm, spec):
    cands = []
    for r in osm["rels"]:
        t = r["tags"]
        if t.get("route") not in ("subway", "light_rail", "monorail"):
            continue
        name = t.get("name", "") + " " + t.get("from", "") + " " + t.get("to", "")
        if t.get("ref") in spec["ref"] and all(m in name for m in spec["match"]):
            cands.append(r)
    return cands


def metro(osm):
    service = metro_service()
    nodes = {n["id"]: n for n in osm["an"]}
    out = []
    for spec in METRO:
        rels = _line_relation(osm, spec)
        st = []
        if rels:
            r = max(rels, key=lambda r: sum(1 for m in r["members"] if m[0] == "n"))  # the relation listing most stops
            for typ, ref, role in r["members"]:
                n = nodes.get(ref) if typ == "n" else None
                if n and role.startswith("stop"):
                    name = n["tags"].get("name")
                    if name and (not st or st[-1]["name"] != name):
                        st.append({"name": name, "osm": f"node/{ref}", "lon": n["lon"], "lat": n["lat"],
                                   "x": xy(n["lon"], n["lat"])[0], "y": xy(n["lon"], n["lat"])[1]})
            rel_id = r["id"]
        else:
            rel_id = None
        length = round(sum(km_between((a["lon"], a["lat"]), (b["lon"], b["lat"])) for a, b in zip(st, st[1:])), 1)
        out.append({"id": spec["id"], "name": spec["name"], "city": spec["city"], "status": spec["status"],
                    "osm_relation": rel_id, "stations": st, "stations_km": length, **service[spec["id"]]})
    return out


# --- cable cars ---------------------------------------------------------------------------------------------------------
CF, CB, CH = "transit_cable_fansipan", "transit_cable_bana", "transit_cable_honthom"
# the OSM aerialway way named osm (if any), else the longest cable_car/gondola with an end within 6 km of near (lon, lat)
CABLES = [
    dict(id="fansipan", name="Cáp treo Fansipan", osm="Cáp treo Fansipan", near=(103.82, 22.33), kind="cabin_big"),
    dict(id="bana", name="Cáp treo Bà Nà", osm=None, near=(108.01, 16.01), kind="cabin"),
    dict(id="honthom", name="Cáp treo Hòn Thơm", osm="Cáp treo Hòn Thơm", near=(104.0, 10.0), kind="cabin_big"),
]


def cable_facts():
    t = _need(CF, "spl_gio_van_hanh_2026.txt", "2.2. Lịch hoạt động cáp treo Fansipan ngày Thứ 6")
    sec = re.findall(r"Thời gian đón khách lên: (\d\d:\d\d) – (\d\d:\d\d)\s+Chuyến cuối đón khách về: (\d\d:\d\d)", t)
    assert sec == [("08:00", "14:30", "16:00"), ("08:00", "15:30", "17:00"), ("07:30", "15:30", "17:00"), ("07:30", "14:30", "16:00")], sec
    _need(CF, "spl_dai_bao_nhieu.txt", "có chiều dài khoảng 6.292,5 m", "khoảng 15–20 phút")
    _need(CF, "sunworld_fansipan.txt", "Đóng cửa lúc 17:00")
    _need(CB, "spl_lich_cap_treo_2026.txt", "từ ngày 10/04/2026 đến hết ngày 31/08/2026",
          "lịch vận hành liên tục từ 08:00 đến 17:00 hằng ngày", "Các chuyến lên và xuống núi: 18:00, 19:00, 20:00 và 21:00.",
          "Chuyến cáp cuối cùng xuống núi: Khép lại hành trình rực rỡ vào lúc 22:00")
    _need(CH, "sunworld_honthom.txt", "Đóng cửa lúc 17:00")
    _need(CH, "spl_gio_mo_cua.txt", "Cáp treo Hòn Thơm thường bắt đầu đón khách từ khoảng 09:30 và kết thúc chuyến cuối "
                                     "trong ngày vào khoảng 17:30")
    _need(CH, "spl_thoi_gian_di_chuyen.txt", "tổng chiều dài lên tới 7.899,9 m", "Mỗi cabin có sức chứa tối đa 30 hành khách",
          "đáp án là khoảng 15 phút")
    days = ["mon-thu", "fri", "sat", "sun"]
    return {
        "fansipan": dict(service=[{"days": d, "board_up": [a, b], "last_down": c} for d, (a, b, c) in zip(days, sec)],
                         length_m=6292.5, ride_min=[15, 20], sources=[CF], valid="2026 (page of 2026-08-18)"),
        "bana": dict(service=[{"days": "daily", "open": "08:00", "close": "17:00", "evening_runs": ["18:00", "19:00", "20:00", "21:00"],
                               "last_down": "22:00"}], valid={"from": "2026-04-10", "to": "2026-08-31"}, sources=[CB],
                     note="Sun Festival 2026 schedule; outside it only the daytime hours are known to apply"),
        "honthom": dict(service=[{"days": "daily", "open": "09:30", "close": "17:00"}], length_m=7899.9, cabin_capacity=30,
                        ride_min=[15, 15], sources=[CH],
                        note="Opening ~09:30 from Sun Paradise Land (Aug 2026); closing 17:00 from Sun World's page on "
                             "2026-11-29 (Sun Paradise Land said the last run is about 17:30)"),
    }


def cable(osm):
    facts = cable_facts()
    stations = [n for n in osm["an"] if n["tags"].get("aerialway") == "station"]
    out = []
    for c in CABLES:
        ways = [w for w in osm["aw"] if c["osm"] and w["tags"].get("name") == c["osm"]] or [w for w in osm["aw"] if w["pts"] and min(km_between(c["near"], p) for p in (w["pts"][0], w["pts"][-1])) < 6
                and w["tags"].get("aerialway") in ("cable_car", "gondola")]
        w = max(ways, key=lambda w: sum(km_between(a, b) for a, b in zip(w["pts"], w["pts"][1:]))) if ways else None
        row = {"id": c["id"], "name": c["name"], "sprite": c["kind"], **facts[c["id"]]}
        if w:
            path = [xy(*p) for p in w["pts"]]
            row.update(osm=f"way/{w['id']}", osm_name=w["tags"].get("name"), aerialway=w["tags"]["aerialway"],
                       osm_km=round(sum(km_between(a, b) for a, b in zip(w["pts"], w["pts"][1:])), 2),
                       path=[v for p in path for v in p])
            ends = []
            for p in (w["pts"][0], w["pts"][-1]):
                near = min(stations, key=lambda n: km_between(p, (n["lon"], n["lat"])), default=None)
                ok = near and km_between(p, (near["lon"], near["lat"])) < 0.3
                ends.append({"name": near["tags"].get("name") if ok else None, "osm": f"node/{near['id']}" if ok else None,
                             "lon": p[0], "lat": p[1], "x": xy(*p)[0], "y": xy(*p)[1]})
            row["stations"] = ends
        out.append(row)
    return out


# --- ferries ------------------------------------------------------------------------------------------------------------
FP, FT, FV, FH, FD, FL = ("transit_ferry_phuquoc", "transit_ferry_trande_condao", "transit_ferry_vungtau_condao",
                          "transit_ferry_hcm_condao", "transit_ferry_dongbai_caivieng", "transit_ferry_lyson")


def ferries(travel):
    legs = {l["id"]: l for l in travel["legs"] if l["mode"] == "ferry"}
    _need(FP, "pqe_lich-tau-tuyen-rach-gia-phu-quoc.txt", "Lịch tàu tuyến Rạch Giá – Phú Quốc tháng 11/2026")
    _need(FP, "pqe_img_rach-gia-phu-quoc_2026-11.txt", "RẠCH GIÁ → PHÚ QUỐC: 7:00 - 10:20 - 13:00", "PHÚ QUỐC → RẠCH GIÁ: 7:10 - 10:00 - 13:20")
    _need(FP, "pqe_img_ha-tien-phu-quoc_2026-11.txt", "HÀ TIÊN → PHÚ QUỐC: 7:00 - 9:00 - 11:45", "PHÚ QUỐC → HÀ TIÊN: 7:00 - 9:00 - 14:00")
    _need(FT, "pqe_img_tran-de-con-dao_2026-11.txt", "TRẦN ĐỀ → CÔN ĐẢO: 07/11/2026 9:30; 14/11/2026 7:00; 21/11/2026 8:00; 28/11/2026 7:00",
          "CÔN ĐẢO → TRẦN ĐỀ: 01/11/2026 14:30; 08/11/2026 13:30; 15/11/2026 13:30; 22/11/2026 13:30; 29/11/2026 13:30")
    _need(FT, "pqe_lich-tau-tuyen-tran-de-con-dao.txt", "Tuyến Trần Đề – Côn Đảo chạy mỗi ngày bắt đầu từ 07/02/2027")
    _need(FV, "pqe_lich-tau-tuyen-vung-tau-con-dao-2024.txt", "Thông báo số 119/2026/TB-PQE (ngày 27/11/2026)", "(Bắt đầu chạy lại từ 13/02/2027)",
          "Chiều Vũng Tàu → Côn Đảo: Khởi hành lúc 07:30 vào các ngày Thứ Ba, Thứ Năm, Thứ Bảy",
          "Chiều Côn Đảo → Vũng Tàu: Khởi hành lúc 13:00 vào các ngày Thứ Tư, Thứ Sáu, Chủ Nhật")
    _need(FH, "vov.txt", "Tuyến này hoạt động với tần suất 1 chuyến/ngày", "lúc 7h", "lúc 11h30", "Dự kiến tàu sẽ chạy khoảng 5 giờ 45 phút")
    _need(FD, "vov.txt", "Mỗi ngày sẽ có 23 chuyến phà đưa khách từ bến Đồng Bài ra đảo Cát Bà và 23 chuyến ngược lại",
          "Chuyến đầu tiên khởi hành lúc 5 giờ và chuyến cuối kết thúc lúc 18 giờ 30", "Thời gian di chuyển mỗi chuyến khoảng 15 phút")
    _need(FL, "pqe_lich-tau-tuyen-sa-ky-ly-son.txt", "NGỪNG BẢO TRÌ TỪ NGÀY 15/09/2026")
    _need(FL, "vns_more_trips.txt", "offering 30 boat trips each day in the high season", "between 35 and 40 minutes")
    T = "transcribed from the operator's timetable image (checked against it)"
    rows = [
        dict(id="rachgia-phuquoc", leg="ferry-rach-gia-dao-phu-quoc", name="Rạch Giá – Phú Quốc", sprite="fast_ferry",
             departures={"out": ["07:00", "10:20", "13:00"], "back": ["07:10", "10:00", "13:20"]}, days="daily",
             valid={"from": "2026-11-01", "to": "2026-11-30"}, sources=[FP], note=T),
        dict(id="hatien-phuquoc", leg=None, name="Hà Tiên – Phú Quốc", sprite="fast_ferry",
             departures={"out": ["07:00", "09:00", "11:45"], "back": ["07:00", "09:00", "14:00"]}, days="daily",
             valid={"from": "2026-11-01", "to": "2026-11-30"}, sources=[FP], note=T + "; no OSM ferry leg in travel.json"),
        dict(id="trande-condao", leg="ferry-soc-trang-dao-con-son", name="Trần Đề – Côn Đảo", sprite="fast_ferry",
             dated={"out": [["2026-11-07", "09:30"], ["2026-11-14", "07:00"], ["2026-11-21", "08:00"], ["2026-11-28", "07:00"]],
                    "back": [["2026-11-01", "14:30"], ["2026-11-08", "13:30"], ["2026-11-15", "13:30"], ["2026-11-22", "13:30"],
                             ["2026-11-29", "13:30"]]},
             valid={"from": "2026-11-01", "to": "2026-11-30"}, daily_from="2027-02-07", sources=[FT], note=T),
        dict(id="vungtau-condao", leg="ferry-ba-ria-dao-con-son", name="Vũng Tàu – Côn Đảo", sprite="fast_ferry",
             departures={"out": ["07:30"], "back": ["13:00"]}, days={"out": "tue,thu,sat", "back": "wed,fri,sun"},
             valid={"from": "2027-02-13"}, sources=[FV]),
        dict(id="hcm-condao", leg=None, name="TP.HCM – Côn Đảo", sprite="fast_ferry",
             departures={"out": ["07:00"], "back": ["11:30"]}, days="daily", ride_min=345, valid={"from": "2025-03-29"},
             sources=[FH], note="Launch timetable of March 2025; no later timetable found"),
        dict(id="dongbai-caivieng", leg=None, name="Đồng Bài – Cái Viềng (Cát Bà)", sprite="pha",
             trips_per_day=23, first="05:00", last="18:30", ride_min=15, valid={"from": "2024-03-01"}, sources=[FD],
             note="Vehicle ferry; a crossing too short for travel.json's island legs"),
        dict(id="saky-lyson", leg="ferry-quang-ngai-dao-ly-son", name="Sa Kỳ – Lý Sơn", sprite="fast_ferry",
             trips_per_day=30, ride_min=[35, 40], valid={"season": "high season 2026"}, sources=[FL],
             note="Phu Quoc Express's boat suspended for maintenance from 2026-09-15; the 30 trips a day are the 2026 high "
                  "season (all operators, Viet Nam News)"),
    ]
    for r in rows:
        if r["leg"]:
            assert r["leg"] in legs, r["leg"]
            r["km"] = legs[r["leg"]]["km"]
    # every other island leg: route only (no citable timetable)
    known = {r["leg"] for r in rows if r["leg"]}
    routes_only = [{"leg": l["id"], "name": " – ".join(filter(None, [l["ends"]["a"]["name"], l["ends"]["b"]["name"]])), "km": l["km"]}
                   for l in legs.values() if l["id"] not in known]
    return rows, routes_only


def air(travel):
    _need("transit_air_freq", "hatinh_gov_30_4.txt",
          "Riêng tuyến Hà Nội - TP HCM có hơn 1.200 chuyến bay được lên kế hoạch, tăng 16% so với năm trước.",
          "trung bình 685 chuyến mỗi ngày")
    _need("transit_air_freq", "dnhn_top_dong_nam_a.txt", "với tổng số 949.246 ghế được cung ứng")
    routes = [{"leg": l["id"], "a": l["ends"]["a"]["iata"], "b": l["ends"]["b"]["iata"], "km": l["km"], "carriers": len(l.get("via") or [])}
              for l in travel["legs"] if l["mode"] == "air"]
    return {
        "routes": routes,
        "frequency": [{"a": "HAN", "b": "SGN", "flights": 1200, "more_than": True, "period": {"from": "2025-04-30", "to": "2025-05-04"},
                       "kind": "holiday peak (planned flights, both directions)", "sources": ["transit_air_freq"]}],
        "domestic_per_day": {"flights": 685, "period": {"from": "2025-04-30", "to": "2025-05-04"}, "kind": "holiday peak average"},
        "note": "Routes from travel.json (Wikipedia airport destination lists); carriers = how many airlines list the route. "
                "No official everyday frequency per route was found; no airline timetable or flight tracking data is used.",
    }


# --- vehicle mix by region ----------------------------------------------------------------------------------------------
REGIONS = {"Đồng bằng sông Hồng": "red_river", "Trung du và miền núi phía Bắc": "north_mountains",
           "Bắc Trung Bộ và duyên hải miền Trung": "central_coast", "Tây Nguyên": "highlands", "Đông Nam Bộ": "south_east",
           "Đồng bằng sông Cửu Long": "mekong"}
VS = "transit_vhlss"
VF = "vhlss2022_p105-108_regions_p481-485_durables.txt"
# illustrative shares (of all road vehicles drawn) of the v2 kinds; the rest of the draw keeps street/mix.js's base mix
ILLUS = {
    "urban": {"ridehail": 0.05, "courier": 0.04, "xeom": 0.01, "bagac": 0.012, "moto_foam": 0.006, "moto_chicken": 0.002,
              "moto_tet": 0.02, "schoolbus": 0.004},
    "rural": {"xeom": 0.015, "moto_chicken": 0.01, "moto_foam": 0.006, "bagac": 0.006, "congnong": 0.0, "xebo": 0.0,
              "moto_tet": 0.02, "courier": 0.005},
}
RURAL_REGIONAL = {  # (illustrative) công nông in the northern and central countryside, ox carts in the central provinces
    "north_mountains": {"congnong": 0.02, "packhorse": 0.004}, "red_river": {"congnong": 0.01},
    "central_coast": {"congnong": 0.015, "xebo": 0.01}, "highlands": {"congnong": 0.02, "xebo": 0.012},
    "south_east": {}, "mekong": {"bagac": 0.012},
}


def vhlss():
    t = _text(VS, VF)
    prov, region = {}, None
    head = t.split("=====PAGE 481=====")[0]
    for ln in head.splitlines():
        ln = ln.strip()
        m = re.match(r"^(.+?)/", ln)
        if m and m.group(1).strip() in REGIONS and not re.search(r"\d", ln):
            region = REGIONS[m.group(1).strip()]
            continue
        m = re.match(r"^([A-ZĐÂĂÊÔƠƯ][^\d/]+?) (\d+,\d+)$", ln)
        if region and m and "/" not in ln:
            prov[m.group(1).strip()] = region
    assert len(prov) == 63, len(prov)
    durables = {}
    tail = t.split("=====PAGE 481=====")[1]
    blocks = re.split(r"\n\s*(Nông thôn/ Rural|Thành thị/ Urban|Đồng bằng sông Hồng/|Trung du và miền núi phía Bắc/|"
                      r"Bắc Trung Bộ và duyên hải miền Trung/|Tây Nguyên/ Central Highlands|Đông Nam Bộ/ South East|"
                      r"Đồng bằng sôngCửu Long/)", tail)
    for name, body in zip(blocks[1::2], blocks[2::2]):
        m = re.search(r"^\s*2022\s+([\d,]+)\s+([\d,]+)", body, re.M)
        key = {"Nông thôn/ Rural": "rural", "Thành thị/ Urban": "urban", "Đồng bằng sôngCửu Long/": "mekong",
               "Tây Nguyên/ Central Highlands": "highlands", "Đông Nam Bộ/ South East": "south_east"}.get(name) \
            or REGIONS[name.rstrip("/")]
        if m:
            durables[key] = {"cars": float(m.group(1).replace(",", ".")), "motorbikes": float(m.group(2).replace(",", "."))}
    return prov, durables


def vehmix():
    from ..admin import fold
    from .game_city import province_centres
    prov, dur = vhlss()
    # spot checks against the text (VHLSS 2022 table 7.3)
    assert dur["highlands"] == {"cars": 8.9, "motorbikes": 171.2} and dur["mekong"] == {"cars": 1.9, "motorbikes": 171.9}, dur
    assert dur["rural"] == {"cars": 3.5, "motorbikes": 158.4}, dur
    cities = json.loads((ROOT / "web/data/cities.json").read_text())
    norm = lambda s: re.sub(r"[\s\-–.]+", " ", re.sub(r"^tp\.? ", "", fold(s).replace("tp. hcm", "tp. ho chi minh"))).strip()
    pf = {norm(k): v for k, v in prov.items()}
    former = []
    for c in cities:
        r = pf.get(norm(c["province_old"]))
        assert r, c["province_old"]
        former.append({"province": c["province_old"], "state": c["states"][0], "region": r, "x": c["x"], "y": c["y"]})
    centres = province_centres()
    states = {}
    for abbr, fname in centres.items():
        hits = [f for f in former if f["state"] == abbr and (norm(f["province"]) == norm(fname) if fname else True)]
        if not fname and len(hits) != 1:
            hits = [f for f in hits if norm(f["province"]) in norm(next(s["name"] for s in json.loads((ROOT / "web/data/states.json").read_text()) if s["abbr"] == abbr))]
        assert len(hits) == 1, (abbr, fname, hits)
        states[abbr] = hits[0]["region"]
    regions = {}
    for rid in REGIONS.values():
        rural = {**ILLUS["rural"], **RURAL_REGIONAL[rid]}
        regions[rid] = {"urban": {k: v for k, v in ILLUS["urban"].items() if v}, "rural": {k: v for k, v in rural.items() if v},
                        "vhlss_2022_per_100_households": dur.get(rid)}
    return {
        "version": 1,
        "regions": regions,
        "vhlss_2022_per_100_households": {k: dur[k] for k in ("urban", "rural")},
        "former_provinces": former,
        "states": states,
        "tet_months": [1, 2],
        "rain_mm": 0.5,
        "raincoat_share": 0.85,
        "sources": [VS],
        "rules": [
            "Regions: the six of VHLSS 2022 table 1.10 (63 former provinces listed under their region). A new (2025) province "
            "takes the region of the former province holding its administrative seat (game_city.province_centres); a point "
            "takes the region of the nearest former provincial seat (former_provinces, atlas map units).",
            "vhlss_2022_per_100_households: cars and motorbikes per 100 households, VHLSS 2022 table 7.3 (sourced).",
            "regions.<id>.urban / rural: ILLUSTRATIVE shares of all road vehicles drawn as each v2 kind (no survey of these "
            "vehicle types exists); the remainder keeps street/mix.js's sourced national mix. công nông and ox carts only in "
            "the countryside of the north, centre and highlands; pack horses in the northern mountains; ba gác more common "
            "in the Mekong countryside; ride-hail and couriers mostly urban.",
            "moto_tet (kumquat / peach trees) only in January–February (the weeks before Tết; illustrative).",
            "Raincoats: when the GFS rain rate is at least rain_mm (as street/mix.js lookFor), raincoat_share of riders wear "
            "one (illustrative, the share people/index.js uses for walkers).",
        ],
    }


def mark_expired(doc, today):
    """Rows whose stated validity ended before the build date get "expired": true (and a warning): the page skips them
    (ext/street/transit-v.js validOn) until a newer timetable is fetched. Returns the ids marked."""
    out = []
    for r in [doc["rail"], *doc["metro"], *doc["cable"], *doc["ferry"]]:
        v = r.get("valid")
        to = v.get("to") if isinstance(v, dict) else None
        if to and to < today:
            r["expired"] = True
            out.append(r.get("id", "rail"))
            print(f"  ! transit: {r.get('id', 'rail')}: its timetable ended {to}, before the build date {today}: marked expired")
    return out


def build(today=None):
    travel = json.loads((ROOT / "web/data/game/travel.json").read_text())
    osm = osm_extract()
    ferry_rows, ferry_routes = ferries(travel)
    doc = {
        "version": 1,
        "osm_date": "2026-11-27",
        "rail": rail(travel),
        "metro": metro(osm),
        "cable": cable(osm),
        "ferry": ferry_rows,
        "ferry_routes_without_timetable": ferry_routes,
        "air": air(travel),
        "sources": sorted({s for s in ["h3_osm_vietnam", "transit_rail_timetable", DS, M2, M3, M1, CF, CB, CH, FP, FT, FV, FH, FD, FL,
                                       "transit_air_freq", "wikipedia_air_routes"]}),
        "rules": [
            "Every schedule row lists its sources and its validity period; times are local (UTC+7), HH:MM.",
            "Rail: every SE train of the North–South line with its arrival and departure at every station it calls at, from "
            "Vietnam Railways' public timetable (giotaugiave.dsvn.vn, sample date 2026-12-15); terminal departures "
            "cross-checked with Báo Văn hoá (period 2026-08-17 – 2026-12-30). Station km from Hà Nội: the timetable's km "
            "from each train's origin; position: the OpenStreetMap railway=station of that name. SE29/SE30 (to Quy Nhơn, "
            "on its branch) are left out; the TN trains (Tết 2027 only) are in tet_2027.trains.",
            "Metro stations: the stop / station members of the OSM route relation with the line's ref and terminus names "
            "(the relation with most stops); stations_km is the straight-line sum between consecutive stations.",
            "Cable cars: the OSM aerialway way with the line's name, else (Bà Nà, unnamed in OSM) the longest "
            "aerialway=cable_car|gondola way with an end within 6 km of the site; an end station "
            "is the aerialway=station node within 300 m.",
            "Ferries: departures only where the operator or the press publishes them; the other island legs of travel.json "
            "are routes without a timetable. Air: routes only (no airline timetables, no flight tracking).",
            "Headways: minutes between trains in [from, to) of a window; null where the source does not say.",
            "A row whose validity ended before the build date is marked expired (and not shown) until a newer timetable is fetched.",
        ],
    }
    # (the build date in Vietnam, UTC+7)
    mark_expired(doc, today or (datetime.now(timezone.utc) + timedelta(hours=7)).date().isoformat())
    write_web("transit.json", doc)
    write_web("vehmix.json", vehmix())
    print(f"  transit.json: {len(doc['rail']['trains'])} trains, {len(doc['metro'])} metro lines "
          f"({', '.join(str(len(m['stations'])) for m in doc['metro'])} stations), {len(doc['cable'])} cable cars, "
          f"{len(ferry_rows)} timetabled ferries, {len(doc['air']['routes'])} air routes")
