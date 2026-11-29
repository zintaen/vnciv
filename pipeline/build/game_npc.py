"""Persona inputs of the role-play locals (web/data/game/npc.json, phase G5b): per province the age mix, the job mix and
the former provinces (hometowns), plus the name pools. The page (web/js/ext/game/npc/persona.js) draws each fictional
local from these weights with a seeded generator; no real person, no sensitive attribute (no ethnicity, religion,
politics or health) is modelled. Every weight comes from a published table; the rules are written into the file.

    uv run python -m pipeline.build.game_npc      # < 1 s; reads data/stats (committed), cities/states.json, quests.json
"""
from __future__ import annotations

import csv
import json
import re
import time

from .. import sources as S
from ..fetch import RAW, ROOT
from .cities import national_jobs

GAME = ROOT / "web" / "data" / "game"
OUT = GAME / "npc.json"
P34 = ROOT / "data" / "stats" / "p34"
AGE_CSV = ROOT / "data" / "stats" / "midcensus2024" / "ageing_index.csv"
SURNAMES = RAW / "wikipedia_vi_surnames" / "ho_nguoi_viet_nam.wiki"
INDUSTRY = ["mining", "manufacturing", "utilities", "construction"]
SERVICES = ["transportation", "information", "finance", "real_estate", "professional", "admin"]
# Illustrative pools (not frequency data): given and middle names used for anyone in Vietnam, chosen so a name does not
# imply a gender (the game has no gender field); "Văn" / "Thị" are left out for that reason.
GIVEN = ["An", "Bình", "Châu", "Giang", "Hà", "Hải", "Hạnh", "Hiếu", "Hòa", "Khánh", "Lâm", "Linh", "Minh", "Ngọc",
         "Nhật", "Phúc", "Phương", "Tâm", "Thanh", "Tú", "Nguyên", "Xuân", "Bảo", "Thiên", "Kim", "Đan"]
MIDDLE = ["Minh", "Thanh", "Ngọc", "Gia", "Bảo", "Khánh", "Hải", "Phương", "Nhật", "Xuân", "Kim", "Hoài", "Thiên", "An"]


def p34(name):
    """{province: (value, year, unit)} of one appendix table."""
    with open(P34 / f"{name}.csv", encoding="utf-8") as f:
        return {r["province_std"]: (float(r["value"]), r["year"], r["unit"]) for r in csv.DictReader(f)}


def surnames():
    """[(north spelling, south spelling, share %)] from the wiki table (16 rows, Hoàng/Huỳnh and Vũ/Võ in one row)."""
    txt = SURNAMES.read_text(encoding="utf-8")
    rows = re.findall(r"\|\d+\n\|(.+?)\n\|.+?\|\|([\d.]+)%", txt)
    out = []
    for cell, pct in rows:
        names = [m.split("|")[-1] for m in re.findall(r"\[\[([^\]]+)\]\]", cell)]
        out.append((names[0], names[-1], float(pct)))
    assert len(out) == 16 and out[0] == ("Nguyễn", "Nguyễn", 31.5), out[:2]
    return out


def build():
    t0 = time.time()
    rd = lambda p: json.loads((ROOT / "web" / "data" / p).read_text())
    states, cities, quests = rd("states.json"), rd("cities.json"), rd("game/quests.json")
    with open(AGE_CSV, encoding="utf-8") as f:
        age = {r["province_std"].replace(" - ", "–"): r for r in csv.DictReader(f)}
    pop_old = {c["province_old"]: c["population"] for c in cities}
    T = {k: p34(k) for k in ["employed_workers", "enterprise_employees", "household_business_workers", "teachers_general",
                             "doctors_public", "capture_fishery", "cereal_production", "population_2025"]}
    jobs_nat, _ = national_jobs()
    ind, srv = sum(jobs_nat[k] for k in INDUSTRY), sum(jobs_nat[k] for k in SERVICES)
    factory_share = round(ind / (ind + srv), 4)
    nation = rd("nation.json")["nation"]
    agri_share, urban_nat = jobs_nat["agriculture"] / sum(jobs_nat.values()), nation["urban"]
    centre = {sc["state"]: sid for sid, sc in quests["scenes"].items() if sc["kind"] == "centre"}

    provs = {}
    for st in states:
        nm, ab = st["name"], st["abbr"]
        v = {k: T[k][nm][0] for k in T}
        years = {k: T[k][nm][1] for k in T}
        assert T["population_2025"][nm][2].startswith("thousand") and T["employed_workers"][nm][2].startswith("thousand")
        pop = v["population_2025"] * 1000
        fm = [(f, pop_old[f]) for f in st["former"]]
        tot = sum(p for _, p in fm)
        child = sum(float(age[f]["share_0_14"]) * p for f, p in fm) / tot / 100
        elder = sum(float(age[f]["share_65plus"]) * p for f, p in fm) / tot / 100
        working = 1 - child - elder
        E = v["employed_workers"] * 1000
        ent, hh, tea, doc = v["enterprise_employees"], v["household_business_workers"], v["teachers_general"], v["doctors_public"]
        named = ent + hh + tea + doc
        scale = min(1.0, E / named)  # never more named workers than employed (2024 counts vs 2025 employment)
        ent, hh, tea, doc = ent * scale, hh * scale, tea * scale, doc * scale
        rest = E - (ent + hh + tea + doc)
        fish_t, cereal_t = v["capture_fishery"], v["cereal_production"] * 1000
        agri = min(rest, E * agri_share * (1 - st["urban"]) / (1 - urban_nat))
        fish = agri * fish_t / (fish_t + cereal_t) if fish_t + cereal_t else 0
        wpop = pop * working
        emp = min(0.95, E / (pop * (working + elder)))  # employed ÷ people 15+ (the employed count includes 65+)
        stu = min(st.get("students") or 0, wpop) / wpop
        stu = min(stu, 1 - emp)
        e = working * emp / E  # weight of one employed person
        jobs = {"pupil": child, "student": working * stu, "homemaker": working * (1 - emp - stu), "retired": elder,
                "factory": ent * factory_share * e, "office": ent * (1 - factory_share) * e, "trader": hh * e,
                "teacher": tea * e, "doctor": doc * e, "fisher": fish * e, "farmer": (agri - fish) * e,
                "worker": (rest - agri) * e}
        s = sum(jobs.values())
        provs[ab] = {
            "name": nm, "region": quests["scenes"][centre[ab]]["region"], "scene": centre[ab],
            "age": {"child": round(child, 4), "working": round(working, 4), "elderly": round(elder, 4)},
            "jobs": {k: round(x / s, 5) for k, x in jobs.items()},
            "counts": {"population": round(pop), "employed": round(E), "enterprise": round(v["enterprise_employees"]),
                       "household_business": round(v["household_business_workers"]), "teachers": round(v["teachers_general"]),
                       "doctors": round(v["doctors_public"]), "students": st.get("students"),
                       "capture_fishery_t": round(fish_t), "cereal_t": round(cereal_t)},
            "years": {"employed": years["employed_workers"], "enterprise": years["enterprise_employees"],
                      "household_business": years["household_business_workers"], "teachers": years["teachers_general"],
                      "doctors": years["doctors_public"], "fishery": years["capture_fishery"], "cereal": years["cereal_production"], "age": "2024-04-01",
                      "students": st.get("years", {}).get("students")},
            "formers": [[f, round(p / tot, 4)] for f, p in fm],
        }

    sn = surnames()
    ids = ["nso_yearbook", "nso_midcensus2024", "wikipedia_vi_surnames", "hcmc_school_hours", "sapnhap_bando_official", "osm_poi"]
    known = {**{s["id"]: s for s in rd("sources.json")}, **S.BY_ID}  # nso_yearbook is catalogued, not in a sources_*.py
    info = {i: dict(title=known[i]["title"], publisher=known[i]["publisher"], url=known[i]["homepage"],
                    license=known[i]["license"]) for i in ids if i in known}
    assert len(info) == len(ids), set(ids) - set(info)
    doc = {
        "version": 1, "built": time.strftime("%Y-%m-%d"), "sources": sorted(info), "source_info": info,
        "rules": {
            "persona": "Every local is fictional: drawn by a seeded generator from the weights below (the same scene, "
                       "slot and day give the same person). No real person, and no ethnicity, religion, politics, "
                       "health or gender is modelled; age and job are local to the page and never sent anywhere.",
            "names": "Surname by the share of the 16 most common surnames (Vietnamese Wikipedia's table from \"100 họ "
                     "phổ biến ở Việt Nam\", 2022), renormalised over those 16; Hoàng / Vũ in the north, Huỳnh / Võ in "
                     "the south (one Hán character, two regional spellings; region = the province centre's side of "
                     "16.2°N, as quests.json). Middle and given names: an unweighted illustrative list of names used "
                     "for anyone (no Văn / Thị). Any match with a real person is a coincidence. Limitation: the "
                     "surnames are the most common ones nationwide, the same in every province, and ethnicity is "
                     "deliberately not modelled, so names do not reflect the ethnic make-up of a province (in Cao "
                     "Bằng and Hà Giang, for example, 95% and 88% of the people belong to ethnic minorities: NSO 2019 census, "
                     "Table 2, the former provinces).",
            "names_vi": "Họ được chọn theo tỉ lệ của 16 họ phổ biến nhất (bảng của Wikipedia tiếng Việt lấy từ \"100 "
                        "họ phổ biến ở Việt Nam\", 2022), chuẩn hóa lại trên 16 họ đó; Hoàng / Vũ ở phía bắc, Huỳnh / "
                        "Võ ở phía nam (cùng một chữ Hán, hai cách viết theo vùng; vùng = phía của trung tâm tỉnh so với "
                        "vĩ tuyến 16,2°B, như quests.json). Tên đệm và tên: một danh sách minh họa, không trọng số, "
                        "gồm những tên ai cũng có thể mang (không có Văn / Thị). Nếu trùng tên người thật thì chỉ là "
                        "ngẫu nhiên. Hạn chế: các họ là những họ phổ biến nhất trên cả nước, giống nhau ở mọi tỉnh, và "
                        "dân tộc cố ý không được mô phỏng, nên tên không phản ánh thành phần dân tộc của một tỉnh (ví "
                        "dụ ở Cao Bằng và Hà Giang, 95% và 88% dân số là người dân tộc thiểu số: Tổng điều tra dân số 2019 "
                        "của Tổng cục Thống kê, Biểu 2, theo tỉnh cũ).",
            "age": "Age groups by the province's population-weighted mean of its former provinces' shares aged 0–14 "
                   "and 65+ (NSO 2024 intercensal survey, Table 5). Children are drawn as school pupils aged 6–14, "
                   "working age 15–64, elderly 65–89 (ages inside a group are uniform: illustrative).",
            "jobs": "Working age splits into employed (employed workers 2025 ÷ people 15+, at most 95%), university "
                    "students (students enrolled in the province, NSO 2023) and the rest (at home). Employed split "
                    "by the NSO appendix counts: enterprise employees (end 2024) as factory and office workers by the "
                    f"national ratio of industry to business-service jobs (PX-Web V02.42, 2025: {factory_share} "
                    "factory), household-business workers (2024) as traders, general-school teachers (30 Sep 2025), "
                    "State-sector doctors (2025); of the rest of the employed, farm and fishing work = employed × the "
                    "national agriculture share of jobs (V02.42, 2025) × (1 − urban share) ÷ (1 − national urban "
                    "share), at most the rest (illustrative scaling: NSO publishes no jobs by industry per province), "
                    "split into fishers by capture-fishery tonnes ÷ (that + cereal tonnes) and farmers; the remainder "
                    "as other workers (drivers, builders, hired help: illustrative). If the named counts exceed "
                    "employment they are scaled down to it. Elderly: retired.",
            "hometown": "One of the former provinces (before 1 July 2025) that make up the province, by its 2025 "
                        "population (cities.json).",
            "schedule": "Daily hours per job (web/js/ext/game/npc/schedule.js): school 7:00–16:30 (HCMC's 2025–2026 "
                        "rule: start 7:00–8:00, end 16:00–17:00), morning market and field hours as the tiny people "
                        "(people/plan.js), boats out from dusk (flows.json); other hours are illustrative.",
        },
        "names": {"surnames": [[n, s, p] for n, s, p in sn], "middle": MIDDLE, "given": GIVEN},
        "national": {"factory_share": factory_share, "jobs_year": "2025"},
        "provinces": provs,
    }
    OUT.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False))
    print(f"    npc.json: {len(provs)} provinces, {len(sn)} surnames, {OUT.stat().st_size // 1024} kB; {time.time() - t0:.1f} s")


if __name__ == "__main__":
    build()
