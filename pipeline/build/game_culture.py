"""Culture and landscapes of the role-play mode (web/data/game/culture.json, phase G5e): per province (34, with the 63
former provinces where an item has a place), sourced items the game turns into points of interest, NPC topics,
activities and travel-journal entries:

  ich          UNESCO intangible heritage of Viet Nam (ich.unesco.org), provinces named in the official summary
  dishes       Vietnamese Wikipedia "Danh sách món ăn Việt Nam" (name, place, kind) + Wikidata short descriptions
  crafts       Vietnamese Wikipedia "Làng nghề Việt Nam" (per province heading) + OpenStreetMap craft villages (geo.json)
  festivals    geo.json / seasons.json festivals (Vietnamese Wikipedia list, lunar day → solar dates)
  landscapes   Wikidata bays, beaches, caves, waterfalls, passes, lagoons (+ links to seasons.json sights, wonders.json)
  markets      floating markets (Vietnamese Wikipedia category, Wikidata positions)
  architecture building types written in our own words from their Vietnamese Wikipedia articles, with examples
  phrases      regional words (Vietnamese Wikipedia "Phương ngữ tiếng Việt", after Hoàng Thị Châu 1989), polite rows only

No fact is typed by hand except the architecture descriptions (own words, each with a phrase of its article that the
build checks) and the Vietnamese names of UNESCO elements that have no fetched article (their Wikidata labels).

    uv run python -m pipeline.build.game_culture      # ~10 s; needs data/interim/_world.json and the culture_* sources
"""
from __future__ import annotations

import hashlib
import html
import json
import re
import time
import urllib.parse

from .. import fetch
from ..admin import fold
from ..fetch import RAW, ROOT
from ..sources import BY_ID, sparql
from ..sources_game_culture import ICH_ELEMENTS, LANDSCAPE_CLASSES
from .common import World

OUT = ROOT / "web" / "data" / "game" / "culture.json"
UNESCO = "culture_unesco_ich"
WIKI = "culture_wikipedia_vi"
API = "culture_wikipedia_vi_api"
WD = "culture_wikidata"
VIWIKI = "https://vi.wikipedia.org/wiki/"


def wurl(title):
    return VIWIKI + urllib.parse.quote(title.replace(" ", "_"))


# ---------------------------------------------------------------------------------------------------------- fetching
def _bad(p):
    head = p.read_bytes()[:600]
    return not head.strip() or b"Wikimedia Error" in head or b"Too Many Requests" in head


def get(sid, url, name):
    """fetch.download with a check: an error page is forgotten and retried (Wikimedia rate limits)."""
    for k in range(4):
        p = fetch.download(sid, url, name)
        if not _bad(p):
            return p
        man = RAW / sid / "manifest.json"
        m = json.loads(man.read_text())
        m.pop(name, None)
        man.write_text(json.dumps(m, indent=1, ensure_ascii=False))
        p.unlink()
        time.sleep(5 * (k + 1))
    raise RuntimeError(f"{sid}/{name}: error page after retries")


def files(sid):
    s = BY_ID[sid]
    return {n: get(sid, u, n) for u, n in s["files"]}


def api_pages(name):
    """Pages of a Wikipedia API answer, following `continue` (extra pages saved as <name>_<n>.json)."""
    url = {n: u for u, n in BY_ID[API]["files"]}[name]
    pages, n, cont = {}, 0, None
    while True:
        u = url + ("&" + urllib.parse.urlencode(cont) if cont else "")
        d = json.loads(get(API, u, name if not n else name.replace(".json", f"_{n}.json")).read_text())
        for p in d.get("query", {}).get("pages", []):
            q = pages.setdefault(p["title"], {})
            for k, v in p.items():
                q.setdefault(k, v)
        if "continue" not in d:
            return list(pages.values())
        cont, n = d["continue"], n + 1


def wikidata(qids):
    """{qid: {lon, lat, vi, en, dvi, den}} for Wikidata items (CC0), queried in chunks and cached by content hash."""
    out = {}
    qids = sorted(set(qids))
    for i in range(0, len(qids), 200):
        part = qids[i:i + 200]
        q = ("SELECT ?s ?c ?vi ?en ?dvi ?den WHERE { VALUES ?s { " + " ".join(f"wd:{x}" for x in part) + " }"
             " OPTIONAL { ?s wdt:P625 ?c } OPTIONAL { ?s rdfs:label ?vi FILTER(lang(?vi) = 'vi') }"
             " OPTIONAL { ?s rdfs:label ?en FILTER(lang(?en) = 'en') }"
             " OPTIONAL { ?s schema:description ?dvi FILTER(lang(?dvi) = 'vi') }"
             " OPTIONAL { ?s schema:description ?den FILTER(lang(?den) = 'en') } }")
        name = "items_" + hashlib.sha256(q.encode()).hexdigest()[:10] + ".json"
        for r in json.loads(get(WD, sparql(q), name).read_text())["results"]["bindings"]:
            qid = r["s"]["value"].rsplit("/", 1)[1]
            o = out.setdefault(qid, {})
            for k in ("vi", "en", "dvi", "den"):
                if k in r:
                    o.setdefault(k, r[k]["value"])
            if "c" in r and "lon" not in o:
                lon, lat = point(r["c"]["value"])
                o["lon"], o["lat"] = lon, lat
    return out


def point(wkt):
    m = re.match(r"Point\(([-\d.eE]+) ([-\d.eE]+)\)", wkt)
    return float(m.group(1)), float(m.group(2))


# ------------------------------------------------------------------------------------------------------------ places
class Places:
    """Province names (34 and 63) → state abbr / former ISO; points → (cell, state, former); NSO regions."""

    def __init__(self):
        self.W = World()
        self.states = json.load(open(ROOT / "web/data/states.json"))
        self.cities = json.load(open(ROOT / "web/data/cities.json"))
        self.formers_of = {}
        for c in self.cities:
            self.formers_of.setdefault(c["states"][0], []).append(c["id"])
        self.former_state = {c["id"]: c["states"][0] for c in self.cities}
        self.former_name = {c["id"]: c["province_old"] for c in self.cities}
        names = {}
        for s in self.states:
            f = self.formers_of[s["abbr"]]
            names[key(s["name"])] = (s["abbr"], f[0] if len(f) == 1 else None)
        for c in self.cities:
            names[key(c["province_old"])] = (c["states"][0], c["id"])
        # the same provinces under other spellings used by the sources
        for alias, iso in (("Thành phố Hồ Chí Minh", "SG"), ("Tp Hồ Chí Minh", "SG"), ("Hồ Chí Minh", "SG"),
                           ("Ho Chi Minh City", "SG"), ("Hanoi", "HN"), ("Thừa Thiên – Huế", "26"),
                           ("Thua Thien Hue", "26"), ("Pho Tho", "68")):
            names[key(alias)] = (self.former_state[iso], iso)
        self.names = names
        # NSO PX-Web V02.09: provinces listed under their socio-economic region (region rows are the headings)
        vt = json.load(open(ROOT / "data/stats/px/V02.09.json"))["meta"]["variables"][0]["valueTexts"]
        heads = ["Đồng bằng sông Hồng", "Trung du và miền núi phía Bắc", "Bắc Trung Bộ và duyên hải miền Trung",
                 "Tây Nguyên", "Đông Nam Bộ", "Đồng bằng sông Cửu Long"]
        self.region, cur = {}, None
        for v in vt[1:]:
            if v in heads:
                cur = v
                continue
            hit = names.get(key(v))
            if hit and hit[1]:
                self.region[hit[1]] = cur
        assert len(self.region) == 63, len(self.region)
        self.region_sets = {h: sorted(f for f, r in self.region.items() if r == h) for h in heads}
        self.region_sets["Bắc Bộ"] = self.region_sets["Đồng bằng sông Hồng"] + self.region_sets["Trung du và miền núi phía Bắc"]
        self.region_sets["Nam Bộ"] = self.region_sets["Đông Nam Bộ"] + self.region_sets["Đồng bằng sông Cửu Long"]

    def name(self, s):
        """(state abbr, former ISO | None) for a province name, else None."""
        return self.names.get(key(s))

    def in_text(self, text):
        """Provinces named in a text: [(state, former | None)] in order, matched on folded words."""
        t = " " + key(text) + " "
        hits = []
        for k in sorted(self.names, key=len, reverse=True):
            i = t.find(" " + k + " ")
            if i >= 0:
                t = t[:i] + " " + "#" * len(k) + " " + t[i + len(k) + 2:]
                hits.append((i, self.names[k]))
        return [h for _, h in sorted(hits)]

    def in_links(self, targets):
        """Provinces that are wiki link targets (a province, or a region of region_sets spread to its provinces)."""
        out = []
        for t in targets:
            t = re.sub(r"\s*\((tỉnh|thành phố|Việt Nam)\)", "", t)
            hit = self.name(t)
            if hit:
                out.append(hit)
            for rg, fs in self.region_sets.items():
                if key(rg) == key(t):
                    out += [(self.former_state[f], f) for f in fs]
        return out

    def at(self, lon, lat, rings=3):
        """{cell, x, y, state, former} for a point, or None when it is not in Viet Nam (within `rings` hexes)."""
        W = self.W
        cell, k = W.place(lon, lat, rings)
        if cell is None or not W.land(cell):
            return None
        x, y = W.proj(lon, lat)
        former = W.counties[k] if k is not None and k >= 0 else W.city_of_cell(cell)
        st = W.state_abbr(cell)
        if not former or self.former_state.get(former) != st:  # no hex of the point's province nearby: the hex's own
            former = W.city_of_cell(cell)
        return dict(cell=cell, x=round(x, 1), y=round(y, 1), lon=round(lon, 5), lat=round(lat, 5), state=st,
                    former=former)


def key(s):
    s = re.sub(r"[–—-]", " ", s.replace("TP.", "").replace("Tp.", ""))
    return " ".join(re.sub(r"[^a-z0-9 ]", " ", fold(s)).split())


# ---------------------------------------------------------------------------------------------------------- wikitext
def strip(s):
    s = re.sub(r"<ref[^>]*/>|<ref.*?</ref>", "", s, flags=re.S)
    for _ in range(3):
        s = re.sub(r"\{\{[^{}]*\}\}", "", s)
    s = re.sub(r"\[\[(?:Tập tin|File|Hình|Image):[^\]]*\]\]", "", s)
    s = re.sub(r"\[\[([^|\]]*\|)?([^\]]*)\]\]", r"\2", s)
    s = re.sub(r"'{2,}|<[^>]+>", "", s)
    return re.sub(r"\s+", " ", s).strip()


def links(s):
    return [m.group(1).strip() for m in re.finditer(r"\[\[([^|\]#]+)(?:#[^|\]]*)?(?:\|[^\]]*)?\]\]", s)]


def tables(text):
    """Yield (section heading, [header], [[cells]]) for each wikitable."""
    sec = ""
    for part in re.split(r"(\n==[^=].*?==\s*\n|\{\||\n\|\})", text):
        if part.startswith("\n=="):
            sec = strip(part.strip().strip("="))
        elif part.startswith("{|") or part.startswith("\n|}"):
            continue
        elif "\n!" in part or part.lstrip().startswith("class="):
            head = [strip(re.sub(r"^.*\|", "", h)) for h in re.findall(r"\n!([^\n]*)", part)
                    for h in re.split(r"!!", h)]
            rows = []
            for r in re.split(r"\n\|-[^\n]*", part)[1:]:
                cells = [c for c in re.split(r"\n\|(?!\})", "\n" + r.strip()) if c.strip()]
                cells = [x for c in cells for x in c.split("||")]
                if cells and not cells[0].lstrip().startswith("!"):
                    rows.append([c.strip() for c in cells])
            yield sec, head, rows


# ---------------------------------------------------------------------------------------------------------- builders
def build_ich(P, wiki):
    """UNESCO elements: list, year, provinces named in the summary (else in the lead of the Vietnamese article)."""
    state = files(UNESCO)
    page = state["state_viet-nam.html"].read_text(encoding="utf-8")
    listed = set(re.findall(r'/en/((?:RL|USL|BSP)/[a-z0-9-]+-\d{5})"', page))
    unknown = listed - set(ICH_ELEMENTS)
    assert not unknown, f"new UNESCO elements for Viet Nam, add them to sources_game_culture.ICH_ELEMENTS: {unknown}"
    VI = {  # Vietnamese names: the Wikidata labels / Vietnamese Wikipedia titles of the elements
        "00074": ("Nhã nhạc cung đình Huế", "Nhã nhạc cung đình Huế"), "00120": ("Không gian văn hóa Cồng chiêng Tây Nguyên", "Không gian văn hóa Cồng chiêng Tây Nguyên"),
        "00183": ("Dân ca Quan họ Bắc Ninh", "Quan họ"), "00309": ("Ca trù", "Ca trù"),
        "00443": ("Hội Gióng ở đền Phù Đổng và đền Sóc", "Hội Gióng"), "01260": ("Hát Xoan Phú Thọ", "Hát xoan"),
        "00735": ("Tín ngưỡng thờ cúng Hùng Vương ở Phú Thọ", "Tín ngưỡng thờ cúng Hùng Vương"),
        "00733": ("Đờn ca tài tử Nam Bộ", "Đờn ca tài tử Nam Bộ"), "01008": ("Dân ca Ví, Giặm Nghệ Tĩnh", "Dân ca ví, giặm Nghệ Tĩnh"),
        "01080": ("Nghi lễ và trò chơi kéo co", "Kéo co"), "01064": ("Thực hành Tín ngưỡng thờ Mẫu Tam phủ của người Việt", "Tín ngưỡng thờ Mẫu Việt Nam"),
        "01222": ("Nghệ thuật Bài Chòi Trung Bộ", "Bài Chòi"), "01379": ("Thực hành Then của người Tày, Nùng, Thái", "Hát then"),
        "01575": ("Nghệ thuật Xòe Thái", "Xòe Thái"), "01574": ("Nghệ thuật làm gốm của người Chăm", "Nghệ thuật làm gốm của người Chăm"),
        "01999": ("Lễ hội Vía Bà Chúa Xứ núi Sam", "Lễ hội Vía Bà Chúa Xứ núi Sam"),
        "01737": ("Nghề làm tranh khắc gỗ dân gian Đông Hồ", "Tranh Đông Hồ"),
    }
    KIND = {"00074": "music", "00120": "music", "00183": "song", "00309": "song", "00443": "festival", "01260": "song",
            "00735": "belief", "00733": "music", "01008": "song", "01080": "game", "01064": "belief", "01222": "performance",
            "01379": "belief", "01575": "dance", "01574": "craft", "01999": "festival", "01737": "craft"}
    out = []
    for e in ICH_ELEMENTS:
        code = e[-5:]
        url = f"https://ich.unesco.org/en/{e}"
        s = state[e.replace("/", "_") + ".html"].read_text(encoding="utf-8")
        t = html.unescape(re.sub(r"<script.*?</script>|<style.*?</style>", "", s, flags=re.S))
        t = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", t))
        m = re.search(r"Inscribed in (\d{4}) \( ?(\d+)\.COM ?\) on the (.+?) of (?:the )?Intangible Cultural Heritage", t)
        assert m, e
        year, lst = int(m.group(1)), ("urgent" if "Need of Urgent" in m.group(3) + t[m.end():m.end() + 40] else "representative")
        title = html.unescape(re.search(r"<h1>(.*?)</h1>", s, re.S | re.I).group(1)).split(" - ")[0].strip()
        summary = html.unescape(re.search(r'<META NAME="DESCRIPTION" CONTENT="([^"]*)"', s, re.I).group(1))
        places = P.in_text(summary)
        basis = "unesco_summary"
        vi_name, article = VI[code]
        art = wiki.get("ich_" + article.replace(" ", "_") + ".wiki")
        if not places and art:
            lead = re.split(r"\n==", re.sub(r"<ref.*?</ref>|<ref[^>]*/>", "", art.read_text(encoding="utf-8"), flags=re.S), maxsplit=1)[0]
            places, basis = P.in_links(links(lead)), "wikipedia_lead"
        states = sorted({st for st, _ in places})
        out.append(dict(id=f"ich-{code}", vi=vi_name, en=title, kind=KIND[code], list=lst, year=year, states=states,
                        formers=sorted({f for _, f in places if f}), basis=basis if states else "national", url=url,
                        wiki=wurl(article), src=UNESCO))
    return out


def build_dishes(P, wiki):
    text = wiki["danh_sach_mon_an.wiki"].read_text(encoding="utf-8")
    pages = {p["title"]: p for p in api_pages("dish_links.json")}
    qids = [p["pageprops"]["wikibase_item"] for p in pages.values() if p.get("pageprops", {}).get("wikibase_item")]
    WDI = wikidata(qids)
    REGIONS = {"nam bo": "Nam Bộ", "mien nam": "Nam Bộ", "bac bo": "Bắc Bộ", "mien bac": "Bắc Bộ",
               "trung bo": "Trung Bộ", "mien trung": "Trung Bộ", "tay nguyen": "Tây Nguyên",
               "dong bang song cuu long": "Đồng bằng sông Cửu Long", "trung du va mien nui phia bac": "Trung du và miền núi phía Bắc",
               "tay bac bo": "Tây Bắc Bộ", "bac trung bo": "Bắc Trung Bộ", "duyen hai nam trung bo": "Nam Trung Bộ",
               "nam trung bo": "Nam Trung Bộ", "vinh bac bo": "vịnh Bắc Bộ"}
    out, seen = [], set()
    for sec, head, rows in tables(text):
        hk = [key(h) for h in head]
        try:
            ci = next(i for i, h in enumerate(hk) if h.startswith("dia phuong"))
        except StopIteration:
            continue
        ki = next((i for i, h in enumerate(hk) if h.startswith("phan loai")), None)
        ii = next((i for i, h in enumerate(hk) if h.startswith("hinh")), None)
        for r in rows:
            if len(r) != len(head) or ci >= len(r):
                continue
            name_cell, place = r[0], r[ci]
            name = strip(re.split(r"<br\s*/?>", name_cell)[0])
            if not name or len(name) > 60:
                continue
            ln = links(name_cell)
            title = ln[0] if ln else None
            pg = pages.get(title) if title else None
            if title and pg is None:
                title = None
            regions, states, formers, national = [], set(), set(), False
            if key(strip(place)).startswith("khap ca nuoc"):
                national = True
            for t in links(place) or [strip(place)]:
                k = key(re.sub(r"\(.*?\)", "", t))
                hit = P.name(re.sub(r"\s*\((tỉnh|thành phố)\)", "", t))
                if hit:
                    states.add(hit[0])
                    if hit[1]:
                        formers.add(hit[1])
                elif k in REGIONS:
                    regions.append(REGIONS[k])
                else:  # a city or district: its Wikidata position
                    q = (pages.get(t) or {}).get("pageprops", {}).get("wikibase_item")
                    w = WDI.get(q, {})
                    at = P.at(w["lon"], w["lat"], 1) if "lon" in w else None
                    if at:
                        states.add(at["state"])
                        formers.add(at["former"])
            for rg in regions:
                for f in P.region_sets.get(rg, []):
                    states.add(P.former_state[f])
            if not (states or regions or national):
                continue
            k = key(name)
            if k in seen:
                continue
            seen.add(k)
            q = (pg or {}).get("pageprops", {}).get("wikibase_item")
            w = WDI.get(q, {})
            out.append(dict(id="dish-" + k.replace(" ", "-"), vi=name, en=w.get("en"), kind=strip(r[ki]) if ki is not None and ki < len(r) else None,
                            group=sec, states=sorted(states), formers=sorted(formers), regions=regions, national=national,
                            dvi=w.get("dvi"), den=w.get("den"), wd=q, wiki=wurl(title) if title else None,
                            url=wurl("Danh sách món ăn Việt Nam"), src=WIKI))
    return out


CRAFT_WORDS = ["gốm", "lụa", "dệt", "thổ cẩm", "thêu", "mây tre", "đan", "mộc", "chạm", "rèn", "đúc", "đồng", "bạc",
               "vàng", "sơn mài", "tranh", "giấy", "hương", "nhang", "nón", "chiếu", "cói", "đá", "khảm", "trống",
               "bún", "miến", "phở", "bánh", "rượu", "chè", "nước mắm", "mắm", "muối", "đường", "hoa", "cây cảnh",
               "gạch", "ngói", "kèn", "rối", "thuốc"]


def craft_kind(name):
    n = " " + name.lower() + " "
    return next((w for w in CRAFT_WORDS if f" {w} " in n or f" {w}," in n), None)


def build_crafts(P, wiki, geo):
    text = wiki["lang_nghe.wiki"].read_text(encoding="utf-8")
    text = text[text.index("Những làng nghề nổi tiếng"):]  # the per-province lists follow this section
    out, seen = [], set()
    for m in re.finditer(r"\n===\s*([^=\n]+?)\s*===\n(.*?)(?=\n==)", text, re.S):
        hit = P.name(m.group(1))
        assert hit, f"craft heading not a province: {m.group(1)}"
        for line in re.findall(r"\n\*\s*(.+)", "\n" + m.group(2)):
            name = strip(line)
            if not name.lower().startswith("làng") or len(name) > 80:
                continue
            k = (hit[0], key(name))
            if k in seen:
                continue
            seen.add(k)
            out.append(dict(id="craft-" + hashlib.sha1("|".join(k).encode()).hexdigest()[:8], vi=name, kind=craft_kind(name),
                            states=[hit[0]], formers=[hit[1]] if hit[1] and len(P.formers_of[hit[0]]) == 1 else [],
                            url=wurl("Làng nghề Việt Nam"), src=WIKI))
    for c in geo["crafts"]:
        lon, lat = P.W.proj.inverse(c["x"], c["y"])
        at = P.at(lon, lat, 0)
        if not at:
            continue
        st = at["state"]
        k = (st, key(c["n"]))
        if k in seen:
            continue
        seen.add(k)
        out.append(dict(id="craft-" + hashlib.sha1("|".join(k).encode()).hexdigest()[:8], vi=c["n"], kind=craft_kind(c["n"]),
                        states=[st], formers=[at["former"]], at=at,
                        url="https://www.openstreetmap.org/copyright", src="osm_geo"))
    return out


def build_festivals(P, geo, seasons):
    solar = {f["n"]: f.get("solar") for f in seasons["festivals"]}
    out = []
    for f in geo["festivals"]:
        lon, lat = P.W.proj.inverse(f["x"], f["y"])
        at = P.at(lon, lat, 0)
        st = geo["states"][f["p"]]
        if at and at["state"] != st:  # geo.json's own province check (3 km) put it across a border: keep the province
            at = dict(at, former=None)
        out.append(dict(id="fest-" + key(f["n"]).replace(" ", "-") + "-" + st.lower(), vi=f["n"], cal=f["cal"], month=f["month"],
                        day=f["day"], solar=solar.get(f["n"]), states=[st], formers=[at["former"]] if at and at["former"] else [],
                        at=at, approx=f["pos"] == "place", wiki=wurl(f["article"]) if f.get("article") else None,
                        url=wurl("Lễ hội Việt Nam"), src="wikipedia_vi_festivals"))
    return out


# Festivals of ethnic minorities, which the Kinh festival list of geo.json does not carry. Names as the list of national
# intangible heritage words them; when_vi / when_en = the timing in our own words after the festival's article, each
# quote a phrase of that article the build checks; states = the provinces where the list inscribes it (listed = the
# list's rows matching `listed`), or for the Khmer New Year, not on that list, the region region_quote names.
MINORITY_FESTIVALS = [
    dict(id="kate", vi="Lễ hội Katê của người Chăm", en="Katê festival of the Chăm people", article="Lễ hội Katé",
         listed=r"^Lễ hội Kat[eéê]\b", cal="cham", month=7, day=1,
         quotes=["Thường được tổ chức vào 1 tháng 7 theo lịch của người Chăm (khoảng 25/9 đến 25/10 [[dương lịch]])"],
         when_vi="ngày 1 tháng 7 lịch Chăm (khoảng 25/9 đến 25/10 dương lịch)",
         when_en="day 1 of month 7 of the Chăm calendar (about 25 September to 25 October)"),
    dict(id="ok-om-bok", vi="Lễ hội Ok Om Bok của người Khmer", en="Ok Om Bok festival of the Khmer people",
         article="Lễ hội Ok om bok", listed=r"^Lễ hội Ok Om Bok\b", cal="lunar", month=10, day=15,
         quotes=["vào khoảng [[Rằm tháng 10]] [[Âm lịch]] hằng năm (do cách tính thời gian có sự chênh lệch)"],
         when_vi="khoảng rằm tháng 10 âm lịch (cách tính lịch khác nhau nên ngày có thể lệch)",
         when_en="around day 15 of lunar month 10 (calendars are reckoned differently, so the day can vary)"),
    dict(id="chol-chnam-thmay", vi="Lễ hội Chôl Chnăm Thmây của người Khmer",
         en="Chôl Chnăm Thmây, the Khmer New Year", article="Lễ hội Chol Chnam Thmay", listed=None, cal="khmer",
         month=None, day=None,
         quotes=["khoảng đầu [[tháng Chét]] của [[Phật lịch|lịch Phật giáo]] Khmer (khoảng giữa tháng 4 [[dương lịch]]",
                 "Kéo dài trong 3 ngày, [[năm nhuận]] kéo dài 4 ngày"],
         when_vi="đầu tháng Chét lịch Khmer (khoảng giữa tháng 4 dương lịch), 3 ngày (4 ngày vào năm nhuận)",
         when_en="early in the Khmer month of Chét (about mid-April), 3 days (4 in a leap year)",
         region_article="Người Khmer (Việt Nam)",
         region_quote="Người Khmer là dân tộc thiểu số sinh sống tại vùng [[Đồng bằng Sông Cửu Long]]"),
    dict(id="gau-tao", vi="Lễ hội Gầu Tào của người Mông", en="Gầu Tào festival of the Mông people",
         article="Lễ hội gầu tào", listed=r"^Lễ hội gầu tào\b", cal="lunar", month=1, day=1,
         quotes=["Thời gian mở hội thường trong khoảng từ ngày mồng một đến ngày 15 tháng giêng"],
         when_vi="thường trong khoảng mùng 1 đến 15 tháng Giêng âm lịch",
         when_en="usually between days 1 and 15 of the first lunar month"),
    dict(id="long-tong", vi="Lễ hội Lồng Tồng của người Tày", en="Lồng Tồng festival of the Tày people",
         article="Lễ hội Lồng tồng", listed=r"^Lễ hội Lồng tồng\b", cal="lunar", month=None, day=None,
         quotes=["Tùy theo từng nơi", "tại Chiêm Hóa thường tổ chức lễ hội vào mùng 8 tháng Giêng"],
         when_vi="ngày tùy từng nơi; ở Chiêm Hóa thường vào mùng 8 tháng Giêng âm lịch",
         when_en="the day varies from place to place; in Chiêm Hóa usually day 8 of the first lunar month"),
]
NATIONAL_ICH = "Danh sách Di sản văn hóa phi vật thể quốc gia (Việt Nam)"


def build_minority_festivals(P, wiki):
    art = lambda t: wiki["fest_" + t.replace(" ", "_") + ".wiki"].read_text(encoding="utf-8")
    rows = [r for _, head, rs in tables(art(NATIONAL_ICH)) if head[:3] == ["Tên di sản", "Loại hình", "Địa điểm"]
            for r in rs]
    assert len(rows) > 400, len(rows)
    out = []
    for f in MINORITY_FESTIVALS:
        text = art(f["article"])
        for q in f["quotes"]:
            assert q in text, f"{f['article']}: the quoted phrase is gone, re-read the article: {q!r}"
        if f["listed"]:
            hits = [r for r in rows if re.search(f["listed"], strip(r[0]), re.I)]
            listed = [dict(place=strip(r[2]), year=int(re.search(r"\d{4}", strip(r[3])).group())) for r in hits]
            places = [h for r in hits for h in P.in_text(strip(r[2]))]
            basis, url = "national_list", wurl(NATIONAL_ICH)
        else:
            assert f["region_quote"] in art(f["region_article"]), f"{f['region_article']}: region phrase gone"
            listed, places = [], P.in_links(links(f["region_quote"]))
            basis, url = "region", wurl(f["region_article"])
        assert places, f["id"]
        out.append(dict(id="fest-" + f["id"], vi=f["vi"], en=f["en"], cal=f["cal"], month=f["month"], day=f["day"],
                        solar=None, when_vi=f["when_vi"], when_en=f["when_en"], states=sorted({h[0] for h in places}),
                        formers=sorted({h[1] for h in places if h[1]}), at=None, approx=False, basis=basis,
                        listed=listed, wiki=wurl(f["article"]), url=url, src=WIKI))
    return out


def build_landscapes(P, wd_files):
    rows = json.loads(wd_files["landscapes.json"].read_text())["results"]["bindings"]
    order = ["waterfall", "cave", "beach", "lagoon", "pass", "bay"]  # an item in two classes takes the more specific
    best = {}
    for r in rows:
        qid = r["s"]["value"].rsplit("/", 1)[1]
        kind = LANDSCAPE_CLASSES[r["k"]["value"].rsplit("/", 1)[1]]
        o = best.setdefault(qid, dict(kinds=set(), r=r))
        o["kinds"].add(kind)
        for k, v in r.items():
            o["r"].setdefault(k, v)
    out = []
    for qid, o in best.items():
        r = o["r"]
        vi = r.get("vi", {}).get("value") or r.get("viT", {}).get("value")
        if not vi:
            continue
        lon, lat = point(r["c"]["value"])
        at = P.at(lon, lat, 4)
        if not at:
            continue
        kind = sorted(o["kinds"], key=order.index)[0]
        t = r.get("viT", {}).get("value")
        out.append(dict(id="land-" + qid, vi=vi, en=r.get("en", {}).get("value"), kind=kind,
                        dvi=r.get("dvi", {}).get("value"), den=r.get("den", {}).get("value"), sitelinks=int(r["sl"]["value"]),
                        states=[at["state"]], formers=[at["former"]], at=at, wd=qid, wiki=wurl(t) if t else None,
                        url=f"https://www.wikidata.org/wiki/{qid}", src=WD))
    out.sort(key=lambda x: (-x["sitelinks"], x["id"]))
    seen, uniq = set(), []
    for x in out:  # two items with one name in one province (duplicated in Wikidata): the better-linked one
        k = (key(x["vi"]), x["states"][0])
        if k not in seen:
            seen.add(k)
            uniq.append(x)
    return uniq


def place_pages(P, name, src_url):
    """Pages of an API answer placed by their Wikidata position; without one, by the provinces named in the title or
    the Wikidata description (CC0), with no position."""
    pages = api_pages(name)
    W = wikidata([p["pageprops"]["wikibase_item"] for p in pages if p.get("pageprops", {}).get("wikibase_item")])
    out = []
    for p in pages:
        q = p.get("pageprops", {}).get("wikibase_item")
        w = W.get(q, {})
        at = P.at(w["lon"], w["lat"], 1) if "lon" in w else None
        if at:
            states, formers = [at["state"]], [at["former"]]
        else:
            hits = P.in_text(p["title"] + " . " + (w.get("dvi") or ""))
            states, formers = sorted({h[0] for h in hits}), sorted({h[1] for h in hits if h[1]})
        if states:
            out.append(dict(vi=p["title"], en=w.get("en"), dvi=w.get("dvi"), den=w.get("den"), wd=q, at=at,
                            states=states, formers=formers, wiki=wurl(p["title"]), url=src_url, src=API))
    return out


def build_markets(P):
    out = []
    for m in place_pages(P, "cat_cho_noi.json", wurl("Thể loại:Chợ nổi Việt Nam")):
        if not key(m["vi"]).startswith("cho noi"):
            continue
        out.append(dict(id="market-" + m["wd"], kind="floating", **m))
    return out


# Building types. vi/en = our own words after the article; quote = a phrase the article must contain (checked);
# where = states named by that phrase or region of the article; examples = how its places are found.
ARCH = [
    dict(id="nha-rong", vi="Nhà rông", en="Rông communal house", article="Nhà rông",
         dvi="Ngôi nhà sàn chung của buôn làng ở Tây Nguyên: mái cao nhọn, nơi dân làng họp bàn, đón khách và tổ chức lễ hội.",
         den="The shared stilt house of a Central Highlands village: a tall pointed roof; villagers meet, receive guests and hold festivals there.",
         quote="đặc biệt ở hai tỉnh [[Gia Lai]] và [[Quảng Ngãi]]", where=["Gia Lai", "Quảng Ngãi"]),
    dict(id="nha-dai", vi="Nhà dài Ê Đê", en="Ê Đê longhouse", article="Nhà dài Ê Đê",
         dvi="Nhà sàn thấp và rất dài của người Ê Đê ở Tây Nguyên; nhà được nối dài thêm khi gia đình đông người hơn.",
         den="The low, very long stilt house of the Ê Đê people in the Central Highlands; it is extended as the family grows.",
         quote="Ở [[Tây Nguyên]]", region="Tây Nguyên"),
    dict(id="nha-san", vi="Nhà sàn", en="Stilt house", article="Nhà sàn",
         dvi="Kiểu nhà dựng trên cột, cao hơn mặt đất hoặc mặt nước.",
         den="A house built on posts, raised above the ground or the water.",
         quote="kiểu nhà được dựng trên các cột phía trên mặt đất hay mặt nước"),
    dict(id="nha-vuon-hue", vi="Nhà vườn Huế", en="Huế garden house", article="Nhà vườn Huế",
         dvi="Nhà truyền thống (thường là nhà rường) nằm giữa khu vườn cây, nhiều nhất ở Kim Long ven sông Hương.",
         den="A traditional house (often a wooden nhà rường) set in a garden, most of them in Kim Long along the Perfume River.",
         quote="ở thành phố [[Huế]]", where=["Huế"]),
    dict(id="dinh", vi="Đình làng", en="Village communal house", article="Đình",
         dvi="Công trình cổ ở làng quê Việt Nam, nơi thờ Thành hoàng và là chỗ dân làng hội họp.",
         den="The old building of a Vietnamese village where the tutelary spirit is worshipped and villagers gather.",
         quote="là một công trình [[kiến trúc]] cổ truyền ở [[làng]] quê [[Việt Nam]]", national=True, examples="wikidata_dinh"),
    dict(id="dinh-nam-bo", vi="Đình làng Nam Bộ", en="Southern communal house (đình thần)", article="Đình làng Nam Bộ",
         dvi="Ở Nam Bộ đình thường là một cụm nhà gỗ nối liền nhau, dựng nơi cao ráo; người miền Nam gọi là đình thần.",
         den="In the south a đình is usually a cluster of joined wooden halls on high ground; locals call it đình thần.",
         quote="Nhìn chung ở [[Nam Bộ]]", region="Nam Bộ"),
    dict(id="thap-cham", vi="Tháp Chăm", en="Cham tower", article="Tháp Chăm",
         dvi="Đền tháp gạch nung đỏ của người Chăm, đỉnh thon vút, cửa chính thường quay về hướng đông.",
         den="A red fired-brick temple tower of the Cham people, tapering to the top, its door usually facing east.",
         quote="sinh sống ở miền [[Nam Trung Bộ]]", examples="cat_thap_cham"),
    dict(id="chua-khmer", vi="Chùa Khmer Nam Bộ", en="Khmer pagoda of the south", article="Chùa Vàm Ray",
         dvi="Chùa của đồng bào Khmer Nam Bộ; chánh điện có cổng chính quay về hướng đông.",
         den="A pagoda of the Khmer community of the south; the main hall's gate faces east.",
         quote="cổng chính quay mặt về hướng đông theo như các chùa Khmer nam Bộ", region="Nam Bộ", examples="tpl_chua_khmer"),
    dict(id="pho-co-ha-noi", vi="Khu phố cổ Hà Nội", en="Hà Nội Old Quarter", article="Khu phố cổ Hà Nội",
         dvi="Khu đô thị lâu đời ngoài hoàng thành Thăng Long, mỗi phố từng gắn với một nghề buôn bán, thủ công.",
         den="The old town outside the Thăng Long citadel, where each street was once known for a trade or craft.",
         quote="nằm ở ngoài [[hoàng thành Thăng Long]]", where=["Hà Nội"]),
    dict(id="pho-co-hoi-an", vi="Phố cổ Hội An", en="Hội An Ancient Town", article="Phố cổ Hội An",
         dvi="Thương cảng cũ bên sông Thu Bồn, phần lớn nhà cổ có niên đại từ thế kỷ 17 trở đi.",
         den="A former trading port on the Thu Bồn River; most of its old houses date from the 17th century on.",
         quote="nằm ở hạ lưu [[sông Thu Bồn]]", where=["Đà Nẵng"], examples="wikidata_old_town"),
]


def build_arch(P, wiki, wd_files):
    ex_rows = json.loads(wd_files["arch_examples.json"].read_text())["results"]["bindings"]
    wd_ex = {"wikidata_dinh": "Q4161959", "wikidata_old_town": "Q676050"}
    out = []
    for a in ARCH:
        art = re.sub(r"<ref.*?</ref>|<ref[^>]*/>", "", wiki["arch_" + a["article"].replace(" ", "_") + ".wiki"].read_text(encoding="utf-8"), flags=re.S)
        assert a["quote"] in art, f"{a['id']}: quote no longer in the article"
        states = set()
        for n in a.get("where", []):
            states.add(P.name(n)[0])
        if a.get("region"):
            states |= {P.former_state[f] for f in P.region_sets[a["region"]]}
        examples = []
        e = a.get("examples")
        if e in wd_ex:
            seen = set()
            for r in ex_rows:
                qid = r["s"]["value"].rsplit("/", 1)[1]
                if r["k"]["value"].endswith("/" + wd_ex[e]) and qid not in seen and "vi" in r:
                    seen.add(qid)
                    at = P.at(*point(r["c"]["value"]), 1)
                    if at:
                        examples.append(dict(vi=r["vi"]["value"], wd=qid, at=at, states=[at["state"]], url=f"https://www.wikidata.org/wiki/{qid}", src=WD))
        elif e:
            src = {"cat_thap_cham": wurl("Thể loại:Tháp Chăm"), "tpl_chua_khmer": wurl("Bản mẫu:Chùa Khmer ở Nam Bộ")}[e]
            for p in place_pages(P, e + ".json", src):
                examples.append(dict(vi=p["vi"], wd=p["wd"], at=p["at"], states=p["states"], wiki=p["wiki"], url=p["url"], src=API))
        examples.sort(key=lambda x: x["vi"])
        states |= {st for x in examples if a.get("examples") != "wikidata_dinh" for st in x.get("states") or [x["at"]["state"]]}
        out.append(dict(id="arch-" + a["id"], vi=a["vi"], en=a["en"], dvi=a["dvi"], den=a["den"], quote=a["quote"],
                        states=sorted(states), national=bool(a.get("national")), region=a.get("region"),
                        examples=examples, wiki=wurl(a["article"]), url=wurl(a["article"]), src=WIKI,
                        own_words=True))
    return out


# Polite rows of the pronoun/demonstrative table only (tao/mày/nó forms are left out: casual or rude to strangers)
PHRASE_ROWS = ["này", "thế này", "ấy", "thế", "kia", "kìa", "đâu", "nào", "sao", "tôi", "chúng tôi",
               "ông ấy", "bà ấy", "cô ấy", "chị ấy", "anh ấy"]
EN = {"này": "this", "thế này": "like this", "ấy": "that", "thế": "so, like that", "kia": "that (over there)",
      "kìa": "look, over there", "đâu": "where", "nào": "which", "sao": "why, how", "tôi": "I", "chúng tôi": "we",
      "ông ấy": "he (an older man)", "bà ấy": "she (an older woman)", "cô ấy": "she (a young woman)",
      "chị ấy": "she (an elder sister)", "anh ấy": "he (an elder brother)"}
# area labels of the table → the former provinces they name (Thanh Nghệ Tĩnh = Thanh Hóa, Nghệ An, Hà Tĩnh; Bình Trị
# Thiên = Quảng Bình, Quảng Trị, Thừa Thiên Huế; the former provinces those names were made from)
AREAS = {"Thanh Nghệ Tĩnh": ["21", "22", "23"], "Nghệ Tĩnh": ["22", "23"], "Bình Trị Thiên": ["24", "25", "26"],
         "Bình Trị": ["24", "25"], "Đà Nẵng, Quảng Nam": ["DN", "27"], "Nghệ Tĩnh, Bình Trị Thiên": ["22", "23", "24", "25", "26"], "Nghệ Tĩnh, Bình Trị": ["22", "23", "24", "25"]}


def build_phrases(P, wiki):
    text = wiki["phuong_ngu.wiki"].read_text(encoding="utf-8")
    sec = text[text.index("Bảng so sánh các đại từ"):]
    sec = sec[:sec.index("|}")]
    rows = re.split(r"\n\|-\s*", sec)[1:]
    out = []
    for r in rows:
        cells = re.split(r"\|\||\n\|", "\n" + r.strip())
        cells = [c for c in cells if c.strip()]
        if len(cells) != 3:
            continue
        bac = [x.strip() for x in strip(cells[0]).split(",") if x.strip()]
        if not bac or not any(b in PHRASE_ROWS for b in bac):
            continue
        def forms(c):
            res = []
            for part in re.split(r"\n+", c.strip()):
                p = strip(part)
                if not p:
                    continue
                m = re.match(r"^(.*?)\s*\(([^)]*)\)\s*,?$", p)
                words, area = (m.group(1), m.group(2)) if m else (p, None)
                res.append(dict(words=[w.strip() for w in words.split(",") if w.strip()], area=area))
            return res
        trung, nam = forms(cells[1]), forms(cells[2])
        for f in trung + nam:
            assert f["area"] is None or f["area"] in AREAS, f"phrase area {f['area']!r}: add it to AREAS"
        out.append(dict(id="phr-" + key(bac[0]).replace(" ", "-"), bac=bac, trung=trung, nam=nam,
                        en=EN.get(bac[0]), url=wurl("Phương ngữ tiếng Việt"), src=WIKI))
    dialect = {}
    for f, rg in P.region.items():
        if any(f in v for k, v in AREAS.items() if k in ("Thanh Nghệ Tĩnh", "Bình Trị Thiên", "Đà Nẵng, Quảng Nam")):
            dialect[f] = "trung"
        elif rg in ("Đồng bằng sông Hồng", "Trung du và miền núi phía Bắc"):
            dialect[f] = "bac"
        elif rg in ("Bắc Trung Bộ và duyên hải miền Trung", "Đông Nam Bộ", "Đồng bằng sông Cửu Long"):
            dialect[f] = "nam"
    return out, dialect


def build():
    t0 = time.time()
    P = Places()
    wiki = files(WIKI)
    wd_files = files(WD)
    load = lambda n: json.load(open(ROOT / "web/data" / n))
    geo, seasons, wonders = load("geo.json"), load("seasons.json"), load("wonders.json")
    ich = build_ich(P, wiki)
    dishes = build_dishes(P, wiki)
    crafts = build_crafts(P, wiki, geo)
    festivals = build_festivals(P, geo, seasons) + build_minority_festivals(P, wiki)
    landscapes = build_landscapes(P, wd_files)
    def core(n):  # a festival's own name: without the leading "Lễ hội / Hội" and "miếu / đền / chùa"; two words at least
        w = key(n).split()
        while w and w[0] in ("le", "hoi"):
            w = w[1:]
        if w and w[0] in ("mieu", "den", "chua"):
            w = w[1:]
        return " ".join(w) if len(w) >= 2 else None
    for e in ich:  # an element that is a listed festival takes its province; else a province in its own name
        ek = " " + key(e["vi"]) + " "
        e["festivals"] = [f["id"] for f in festivals if core(f["vi"]) and " " + core(f["vi"]) + " " in ek]
        if not e["states"]:
            hits = [(st, fo) for f in festivals if f["id"] in e["festivals"] for st, fo in zip(f["states"], f["formers"] or [None])]
            basis = "festival"
            if not hits:
                hits, basis = P.in_text(e["vi"]), "name"
            if hits:
                e["states"], e["formers"], e["basis"] = sorted({h[0] for h in hits}), sorted({h[1] for h in hits if h[1]}), basis
    markets = build_markets(P)
    arch = build_arch(P, wiki, wd_files)
    phrases, dialect = build_phrases(P, wiki)
    sights = {}
    for s in seasons["sights"]:
        at = P.at(s["lon"], s["lat"], 1)
        if at:
            sights.setdefault(at["state"], []).append(s["id"])
    heritage = {}
    for w in wonders["wonders"]:
        if w["rule"] in ("world_heritage", "national_park"):
            heritage.setdefault(w["state"], []).append(w["id"])

    cats = dict(ich=ich, dishes=dishes, crafts=crafts, festivals=festivals, landscapes=landscapes, markets=markets,
                architecture=arch)
    provinces = {}
    for s in P.states:
        ab = s["abbr"]
        d = {c: [x["id"] for x in items if ab in x["states"]] for c, items in cats.items()}
        d["sights"] = sights.get(ab, [])
        d["wonders"] = heritage.get(ab, [])
        provinces[ab] = dict(name=s["name"], formers=[[f, P.former_name[f], P.region[f], dialect.get(f)]
                                                      for f in P.formers_of[ab]], **d)
    used = sorted({x["src"] for items in cats.values() for x in items} | {p["src"] for p in phrases} |
                  {e["src"] for a in arch for e in a["examples"]} | {"nso_yearbook"})
    info = {}
    for sid in used:
        s = BY_ID.get(sid)
        if not s:
            continue
        man = fetch.manifest(sid)
        dates = sorted({v["retrieved"] for v in man.values() if isinstance(v, dict) and "retrieved" in v})
        info[sid] = dict(title=s["title"], publisher=s["publisher"], url=s["homepage"], license=s["license"],
                         retrieved=dates[-1] if dates else None)
    doc = {
        "version": 1, "built": time.strftime("%Y-%m-%d"), "sources": used, "source_info": info,
        "rules": {
            "places": "states = the 34 provinces of 2025 an item belongs to; formers = the 63 former provinces (ISO "
                      "codes of cities.json) when the place is known that precisely; at = {cell, x, y (atlas map "
                      "units), lon, lat, state, former} for an item with a position: the province comes from the point "
                      "(official outlines), the hex is snapped to land within a few hexes (when no hex of that province is "
                      "within reach, near a border, the hex's own province is used). Province names in texts are "
                      "matched on folded words against the 34 and the 63 names (and a few spellings: Hanoi, TP. Hồ Chí "
                      "Minh, Thừa Thiên Huế).",
            "regions": "The six socio-economic regions of NSO PX-Web table V02.09 (the provinces listed under each); "
                       "Bắc Bộ = Đồng bằng sông Hồng + Trung du và miền núi phía Bắc, Nam Bộ = Đông Nam Bộ + Đồng bằng "
                       "sông Cửu Long. Other region names of the sources (Trung Bộ, Bắc/Nam Trung Bộ, Tây Bắc Bộ, coasts) "
                       "are kept as labels and not spread to provinces.",
            "ich": "Every element of Viet Nam on UNESCO's Representative List and List in Need of Urgent Safeguarding "
                   "(ich.unesco.org state page; the build fails on an element it does not know). Year and list from "
                   "the element's page. states = provinces named in UNESCO's summary (basis unesco_summary), else in the "
                   "lead of the element's Vietnamese Wikipedia article (provinces or regions that are link targets; "
                   "wikipedia_lead), else the province of a listed festival whose name the element's Vietnamese name "
                   "contains (festival; festivals = those ids), else a province in that name (name), else none "
                   "(national). "
                   "Vietnamese names = Wikidata / Vietnamese Wikipedia names. Nothing of UNESCO's text is copied.",
            "dishes": "Rows of the tables of the Vietnamese Wikipedia list Danh sách món ăn Việt Nam that have a place "
                      "column (Địa phương): the place's provinces (named provinces; cities and districts by their "
                      "Wikidata position; Bắc Bộ / Nam Bộ / the NSO regions spread to their provinces; 'Khắp cả nước' = "
                      "national). kind = the table's Phân loại, group = its section. dvi/den = the dish's Wikidata "
                      "description (CC0). The article's own descriptions are not copied. The list says itself that "
                      "places are only indicative.",
            "crafts": "Craft villages listed under each province heading of the Vietnamese Wikipedia article Làng "
                      "nghề Việt Nam (headings are 2025 provinces; no position), plus the OpenStreetMap craft villages "
                      "of geo.json (positions; its rule there) not already listed. kind = the first craft word of a "
                      "fixed list found in the name. Neither is the official register of recognised craft villages.",
            "festivals": "geo.json festivals (Vietnamese Wikipedia list of festivals, placed; its rule there) with "
                         "seasons.json solar dates for lunar years 2025–2028 (Hồ Ngọc Đức's calendar). approx = placed "
                         "at the most specific place named, not at the festival's own article. states = geo.json's province; "
                         "where the point's hex lies across a border (Yên Tử), at.state is the hex's and at.former is null. "
                         "That list holds Kinh festivals only, so five festivals of ethnic minorities are added from "
                         "their Vietnamese Wikipedia articles (Katê, Ok Om Bok, Chôl Chnăm Thmây, Gầu Tào, Lồng Tồng; "
                         "named as the list of national intangible heritage words them): when_vi / when_en = the timing "
                         "in our own words after the article (a quoted phrase of it is checked by the build; cal = lunar, "
                         "cham or khmer, month / day only where the article gives one; solar = null, as the articles "
                         "give an approximate or local day); states = the provinces where Danh sách Di sản văn hóa phi "
                         "vật thể quốc gia inscribes it (basis national_list; listed = those rows: place and year), or, "
                         "for Chôl Chnăm Thmây, which that list does not carry, the region where Người Khmer (Việt Nam) "
                         "says the Khmer live, Đồng bằng sông Cửu Long (basis region); no position.",
            "landscapes": "Wikidata items in Viet Nam with a coordinate that are instances of bay, bight, beach, "
                          "cave, waterfall, mountain pass, gap or lagoon, with a Vietnamese label, inside Viet Nam's "
                          "land or within four hexes (20 km) of it; one per item (kind: waterfall, cave, beach, lagoon, pass, bay, the first of its classes), sorted by "
                          "Wikipedia sitelinks (a rough fame measure). provinces[].sights = seasons.json seasonal "
                          "sights in the province; provinces[].wonders = wonders.json World Heritage sites and "
                          "national parks.",
            "markets": "Members of Thể loại:Chợ nổi Việt Nam (Vietnamese Wikipedia) named 'Chợ nổi …', placed at "
                       "their Wikidata coordinate (members without one are left out).",
            "architecture": "Building types, each described in our own words after its Vietnamese Wikipedia article "
                            "(own_words: true; quote = a phrase of the article the build checks is still there). "
                            "states = the provinces the article names for it, the region it names (NSO provinces), "
                            "or the provinces of its examples: Wikidata communal houses and old towns, members of "
                            "Thể loại:Tháp Chăm and pages linked from Bản mẫu:Chùa Khmer ở Nam Bộ with a Wikidata "
                            "coordinate. Đình are found across the country (national), examples only illustrate.",
            "phrases": "Rows of the pronoun and demonstrative comparison table of the Vietnamese Wikipedia article "
                       "Phương ngữ tiếng Việt (after Hoàng Thị Châu 1989): Northern (bac), Central (trung) and "
                       "Southern (nam) forms, a form's area when the table gives one (areas → former provinces in "
                       "phrase_areas). Only polite rows are kept (tao, mày, nó and their plurals are left out). "
                       "provinces[].formers[][3] = the dialect area by the article's lead (Bắc = Bắc Bộ; Trung = Bắc "
                       "Trung Bộ, with the table's Thanh Nghệ Tĩnh, Bình Trị Thiên and Đà Nẵng–Quảng Nam forms; Nam = "
                       "Nam Trung Bộ and Nam Bộ); null for Tây Nguyên, which the article does not place. Words of a "
                       "dialect, not a description of the people who speak it.",
            "people": "No person, ethnicity, religion or other sensitive attribute is attached to anyone. Ethnic "
                      "cultures appear only as the sources name them (UNESCO elements, building types, festivals) and are "
                      "described in neutral words.",
            "activities": "act per category for the game: dishes eat, crafts visit, festivals join, ich watch (craft "
                          "elements visit), landscapes view, markets ride (a boat), architecture visit.",
        },
        "acts": {"dishes": "eat", "crafts": "visit", "festivals": "join", "ich": "watch", "landscapes": "view",
                 "markets": "ride", "architecture": "visit"},
        "phrase_areas": AREAS,
        **cats,
        "phrases": phrases,
        "provinces": provinces,
        "stats": {**{c: len(v) for c, v in cats.items()}, "phrases": len(phrases),
                  "placed": {c: sum(1 for x in v if x.get("at")) for c, v in cats.items()},
                  "provinces_with": {c: sum(1 for p in provinces.values() if p[c]) for c in cats}},
    }
    OUT.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False))
    print(f"    culture.json: " + ", ".join(f"{c} {n}" for c, n in doc["stats"].items() if isinstance(n, int)) +
          f"; {OUT.stat().st_size // 1024} kB; {time.time() - t0:.1f} s")


if __name__ == "__main__":
    build()
