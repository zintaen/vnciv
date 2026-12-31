"""diversity.json: who and what is on the road at close zoom (web/js/ext/street/mix.js), lazy-loaded.

* mix: the shares of vehicle kinds, each taken from a downloaded source and checked against its text here (every number
  below must appear in the saved file, or the build stops); the rest of the mix is illustrative and says so in rules.
* parks: OpenStreetMap named parks (where older people exercise at dawn), map x, y and name.
"""
from __future__ import annotations

import json
import re
import unicodedata

from ..fetch import RAW
from ..store import write_web
from .common import World


def _text(source, name):
    return (RAW / source / name).read_text(errors="replace")


def _need(source, name, *needles):
    t = _text(source, name)
    for s in needles:
        if s not in t:
            raise SystemExit(f"ext_diversity: '{s}' not found in {source}/{name}: the source changed, check the numbers")
    return t


def vhlss():
    """{year: (cars, motorbikes) per 100 households}, whole country, from the two VHLSS tables."""
    out = {}
    old = _text("nso_vhlss_durables", "gso_vhlss_muc07_do-dung-lau-ben_2004-2010.txt")
    block = old.split("CẢ NƯỚC", 1)[1].split("Thành thị", 1)[0]
    for y, car, moto in re.findall(r"^(20\d\d) ([\d.]+) ([\d.]+)", block, re.M):
        out[int(y)] = (float(car), float(moto))
    new = _text("nso_vhlss_durables", "nso_vhlss2022_book_p22_p481-482_durables.txt")
    lines = [ln.strip() for ln in new.split("CẢ NƯỚC/ WHOLE COUNTRY", 1)[1].splitlines() if ln.strip()]
    for i, ln in enumerate(lines[:-2]):
        if re.fullmatch(r"20[12]\d", ln):
            out[int(ln)] = (float(lines[i + 1].replace(",", ".")), float(lines[i + 2].replace(",", ".")))
        if len([k for k in out if k > 2010]) >= 6:
            break
    return dict(sorted(out.items()))


def mix():
    reg = _need("vn_vehicle_registrations", "diendandoanhnghiep_2026_xe-dang-ky.txt", "7.134.939", "84.003.180")
    cars, motos = 7_134_939, 84_003_180
    car_now = cars / (cars + motos)
    hh = vhlss()
    assert hh[2004] == (0.1, 55.3) and hh[2022][0] == 5.7, hh
    # cars over the years: today's registered share scaled by VHLSS cars per 100 households relative to 2022
    by_year = [[y, round(car_now * c / hh[2022][0], 5)] for y, (c, _m) in hh.items()] + [[2026, round(car_now, 5)]]
    _need("icct_2w_vietnam", "icct_2022_2w-vietnam-baseline-2019-2020.txt", "45.1%", "45.9%")
    manual, auto = 0.451, 0.459
    _need("icct_e2w_vietnam", "icct_2022_e2w-market-growth-vietnam.txt", "2.9% in 2018", "5.4% of the 2W market in 2019", "8.5% in 2020", "10% in 2021")
    _need("e2w_share_press", "znews_honda-tut-hau_ev-share.txt", "tăng vọt lên 22%, từ mức 10% của năm 2024")
    _need("e2w_share_press", "vov_xe-may-dien-28pct.txt", "27,7%")
    sold = {2018: 0.029, 2019: 0.054, 2020: 0.085, 2021: 0.10, 2022: 0.10, 2023: 0.10, 2024: 0.10, 2025: 0.22, 2026: 0.277}
    # on the road: the mean of the sales' shares over the years a motorbike runs. Counted for 2026: 3 to 4.1 million among 78 to 84 million
    # registered, of which many run no more (diendandoanhnghiep.vn 10183865, vov.vn post1327209): 4 to 5 % at least
    LIFE = 14
    ebike = [[y, round(sum(sold.get(k, 0) for k in range(y - LIFE + 1, y + 1)) / LIFE, 4)] for y in sold]
    _need("jetro_vn_car_bodytypes", "jetro_2025_vn-auto-2024-bodytype.txt", "83,002", "52,723", "47,521", "28,923", "23,163")
    suv, mpv, sedan, cross, pickup = 83_002, 52_723, 47_521, 28_923, 23_163
    tot = suv + mpv + sedan + cross + pickup
    other = 0.2  # hatchbacks and taxis carved out of the sourced five (not in the table): illustrative
    bodies = {"suv": (suv + cross) / tot * (1 - other), "mpv": mpv / tot * (1 - other), "sedan": sedan / tot * (1 - other),
              "pickup": pickup / tot * (1 - other), "hatch": 0.13, "taxi": 0.07}
    petrol = 1 - 0.083  # ICCT 2020: shares of petrol two-wheelers; delivery and goods-laden bikes carved out (illustrative)
    styles = {"scooter": auto / petrol * 0.89, "underbone": manual * 0.9 / petrol * 0.89, "sport": manual * 0.1 / petrol * 0.89,
              "delivery": 0.06, "cargo": 0.05}
    rnd = lambda d: {k: round(v, 4) for k, v in d.items()}
    return {"car_share": round(car_now, 5), "car_share_by_year": by_year, "bike_styles": rnd(styles), "ebike_from": 2018,
            "ebike_by_year": ebike, "car_bodies": rnd(bodies), "big_share": 0.03,
            "big_kinds": {"bus": 0.25, "coach": 0.25, "boxtruck": 0.3, "container": 0.2},
            "bicycle_by_year": [[1990, 0.85], [2000, 0.4], [2010, 0.12], [2020, 0.05]]}, hh, reg


def parks(W):
    p = RAW / "osm_city_parks" / "parks.json"
    if not p.exists():
        return []
    out, seen = [], set()
    for e in json.loads(p.read_text())["elements"]:
        c = e if "lat" in e else e.get("center")
        name = unicodedata.normalize("NFC", (e.get("tags") or {}).get("name", "").strip())
        if not c or not name:
            continue
        x, y = W.proj(c["lon"], c["lat"])
        cell = W.grid.cell_at(x, y)
        if cell < 0 or W.owner[cell] < 0:
            continue
        key = (round(x), round(y))
        if key in seen:
            continue
        seen.add(key)
        out.append([round(x, 1), round(y, 1), name])
    return out


def build():
    W = World()
    m, hh, _ = mix()
    pk = parks(W)
    _need("hcmc_school_hours", "voh_hcmc-khong-tan-hoc-truoc-16h.txt", "mở cửa đón học sinh từ 6h30", "bắt đầu từ 7h đến không muộn hơn 8h",
          "kết thúc không trước 10h30", "kết thúc không trước 16h và không sau 17h")
    write_web("diversity.json", {
        "version": 1,
        "sources": ["vn_vehicle_registrations", "nso_vhlss_durables", "icct_2w_vietnam", "icct_e2w_vietnam", "e2w_share_press",
                    "jetro_vn_car_bodytypes", "hcmc_school_hours", "osm_city_parks"],
        "rules": {
            "mix": "The share of each kind among the vehicles drawn on a road (not a traffic count). Cars today: registered "
                   "cars among registered cars and motorbikes at the end of June 2026 (Traffic Police Department): "
                   f"{m['car_share'] * 100:.1f}%. Earlier years: that share scaled by the VHLSS cars per 100 households "
                   "relative to 2022 (NSO; 2004–2022, held at the 2004 value before it). Scooters vs underbones: ICCT 2020 "
                   "sales (automatic 45.9%, manual 45.1%; a tenth of manual drawn as sport bikes, illustrative). Electric "
                   "scooters: the mean of their shares of two-wheeler sales (ICCT 2018–2021, Nikkei via Znews 2024–2025, MotorcyclesData "
                   "via VOV Jan–Jul 2026) over the 14 years a motorbike runs, none before 2018. "
                   "Car bodies: VAMA members' 2024 sales by body type (JETRO; crossovers counted as SUVs). Illustrative, "
                   "no data found: hatchbacks and taxis (20% of cars), buses, coaches and trucks (3% of motor vehicles) and "
                   "their split, delivery and goods-laden motorbikes, bicycles by year, cyclos in the old quarters (Hà Nội, "
                   "Huế, Hội An, TP.HCM). Generic shapes only, no brands.",
            "school": "School children are on the way 6:00–8:00 and 15:50–17:30 (and 10:30–11:30 for morning-only "
                      "classes): Ho Chi Minh City's rule for 2025–2026 (gates open 6:30, first period 7:00–8:00, morning ends "
                      "no earlier than 10:30, afternoon ends 16:00–17:00), used for the whole country (no national rule found).",
            "parks": "OpenStreetMap features in Vietnam tagged leisure=park with a name, their centres; older people exercise "
                     "there at first light (illustrative). Coverage follows the mappers.",
            "people": "Who wears what is illustrative (no survey): raincoats where the GFS model has at least 0.2 mm/h of "
                      "rain, warm clothes where its 2 m temperature is under 18 °C, patterned clothing at markets in the "
                      "northern highlands drawn generically, with no group named.",
        },
        "vhlss_per_100_households": {str(y): {"cars": c, "motorbikes": mo} for y, (c, mo) in hh.items()},
        "mix": m,
        "parks": pk,
    })
