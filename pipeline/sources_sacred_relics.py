"""Sources of the national relics layer (stream N4 "sacred"): the Vietnamese Wikipedia list of national relics (di tích
quốc gia), the coordinates of the articles its rows link to (GeoData, batched 50 titles per query, else Wikidata P625),
and the articles that place the special relics and festivals the earlier lists could not."""
import json
import re
import urllib.parse

from .fetch import RAW
from .sources import sparql

PAGE = "Danh sách Di tích quốc gia Việt Nam"
WP = "https://vi.wikipedia.org/w/api.php?"
DIR = RAW / "wikipedia_vi_national_relics"
BATCH = 50
LINK = re.compile(r"\[\[([^\]|#]+)")
SKIP_NS = re.compile(r"^(Tập tin|File|Hình|Image|Thể loại|Category|Bản mẫu|Template|Wikipedia):", re.I)


def _title(t):
    t = t.strip().replace("_", " ")
    return t[:1].upper() + t[1:] if t else t


def _wikitext(path, key="parse"):
    return json.loads(path.read_text())["parse"]["wikitext"] if path.exists() else ""


def row_link_titles():
    """Link targets in the relic cell of the downloaded list's table rows, plus the links of the special relic list's and festival table's rows; empty until fetched."""
    out = set()
    text = _wikitext(DIR / "national_list.json")
    for row in text.split("\n|-")[1:]:  # the relic's cell only: the first cell of a table row
        row = re.sub(r"<ref[^>]*/>|<ref[^>]*>.*?</ref>", "", row.strip(), flags=re.S)
        if row.startswith("|") and not row.startswith("|}"):
            out |= {_title(t) for t in LINK.findall(re.split(r"\|\||\n\|", row[1:])[0])}
    for p in (RAW / "wikipedia_vi_relics" / "relics_list.json", RAW / "wikipedia_vi_festivals" / "festivals_list.json"):
        for row in _wikitext(p).split("\n|-")[1:]:
            out |= {_title(t) for t in LINK.findall(row)}
    # a festival cell that links a whole phrase ("Hải Phòng, huyện [[Cát Hải, Thị trấn Cát Bà]]"): its parts too
    out |= {_title(p) for t in list(out) if "," in t for p in t.split(",")}
    return sorted(t for t in out if t and not SKIP_NS.match(t) and not re.fullmatch(r"[\d-]+", t)
                  and not re.search(r"\.(jpe?g|png|svg|gif)$", t, re.I))


def _geo_files():
    if not (DIR / "national_list.json").exists():
        return []
    titles = row_link_titles()
    return [(WP + "action=query&prop=coordinates%7Cpageprops&ppprop=wikibase_item&colimit=max&redirects=1&format=json"
             "&formatversion=2&titles=" + urllib.parse.quote("|".join(titles[i:i + BATCH])), f"geo_{i // BATCH:03d}.json")
            for i in range(0, len(titles), BATCH)]


def _wikidata_files():
    """Wikidata P625 for the linked articles without GeoData (built from the downloaded geo_*.json)."""
    files = _geo_files() + _extra_files()
    if not files or not all((DIR / n).exists() for _, n in files):
        return []
    q = set()
    for _, n in files:
        for pg in json.loads((DIR / n).read_text()).get("query", {}).get("pages", []):
            if "coordinates" not in pg and (pg.get("pageprops") or {}).get("wikibase_item"):
                q.add(pg["pageprops"]["wikibase_item"])
    q = sorted(q)
    return [(sparql("SELECT ?s ?c WHERE { VALUES ?s { " + " ".join("wd:" + x for x in q[i:i + 300]) + " } ?s wdt:P625 ?c. }"),
             f"wikidata_{i // 300}.json") for i in range(0, len(q), 300)]


# Festival articles read for where the festival is held (one query, wikitext of each)
FESTIVAL_ARTICLES = ["Đại lễ Đức Chí Tôn", "Lễ hội làm chay", "Lễ hội Katé", "Lễ hội nghinh Ông",
                     "Lễ hội Nghinh Ông Quan Thánh Đế Quân", "Lễ hội AHDT Nguyễn Trung Trực", "Lễ hội Làng cá",
                     "Lễ hội đua voi", "Lễ hội Chol Chnam Thmay"]
# Where a festival is held, as its own downloaded article says: {festival (as the festival table names it): (the place's
# article, the article's own words that say so)}. The builder checks the words are in festival_articles.json.
FESTIVAL_HELD = {
    "Lễ hội làm chay": [("Tầm Vu (xã)", "nhân dân thị trấn [[Tầm Vu (xã)|Tầm Vu]] ([[Châu Thành (huyện Long An)|Châu "
                                        "Thành]], [[Long An (tỉnh)|Long An]])")],
    "Hội đua voi": [("Buôn Đôn (huyện)", "Hội Đua Voi là một trong những hoạt động của Lễ hội văn hóa truyền thống các "
                     "dân tộc huyện [[Buôn Đôn (huyện)|Buôn Đôn]], tỉnh Đắk Lắk")],
    "Lễ hội Nghinh Ông (Quan Thánh Đế Quân)": [("Phan Thiết (thành phố)", "là một lễ hội của [[người Hoa]] tại "
                                                "[[Phan Thiết (thành phố)|Phan Thiết]], tỉnh Lâm Đồng")],
}
PREFIX = re.compile(r"^((di tích|danh lam thắng cảnh|khảo cổ|kiến trúc nghệ thuật|lịch sử|và|,)\s*)+", re.I)
MARKUP = re.compile(r"<ref[^>]*/>|<ref[^>]*>.*?</ref>|'{2,3}", re.S)


def extra_titles():
    """Titles looked up as they are: the special relic list's names that link no article (the relic may still have
    one by that name, with or without the category prefix), and the places the festival articles name."""
    out = set()
    for row in _wikitext(RAW / "wikipedia_vi_relics" / "relics_list.json").split("\n|-")[1:]:
        cells = re.split(r"\n\|", "\n" + row.strip("\n"))[1:]
        if len(cells) >= 4 and "[[" not in cells[0]:
            nm = MARKUP.sub("", cells[0]).strip()
            out |= {_title(nm), _title(PREFIX.sub("", nm))}
    out |= {p for v in FESTIVAL_HELD.values() for p, _ in v}
    return sorted(t for t in out if t and "|" not in t and "{" not in t)


def _extra_files():
    t = extra_titles()
    return [(WP + "action=query&prop=coordinates%7Cpageprops&ppprop=wikibase_item&colimit=max&redirects=1&format=json"
             "&formatversion=2&titles=" + urllib.parse.quote("|".join(t[i:i + BATCH])), f"extra_{i // BATCH}.json")
            for i in range(0, len(t), BATCH)]


SOURCES = [
    dict(id="wikipedia_vi_national_relics", title="Danh sách Di tích quốc gia Việt Nam", publisher="Wikipedia tiếng Việt",
         homepage="https://vi.wikipedia.org/wiki/" + urllib.parse.quote(PAGE.replace(" ", "_")), license="CC BY-SA 4.0",
         description="The Vietnamese Wikipedia list of national relics (di tích quốc gia), by region and province: name, "
         "place, category (special national relics marked đặc biệt) and year of recognition. Positions come from the "
         "articles its rows link to (GeoData coordinates queried 50 titles at a time, else the Wikidata item's P625). "
         "Wikipedia compiles the list from the Ministry of Culture's decisions; it is not itself an official register and "
         "may lag the latest decisions. Also: the wikitext of a few festival articles (where each festival is held).",
         used_for=["National relics"],
         files=[(WP + "action=parse&page=" + urllib.parse.quote(PAGE) + "&prop=wikitext&format=json&formatversion=2"
                 "&redirects=1", "national_list.json"),
                (WP + "action=query&prop=revisions&rvprop=content&rvslots=main&redirects=1&format=json&formatversion=2"
                 "&titles=" + urllib.parse.quote("|".join(FESTIVAL_ARTICLES)), "festival_articles.json")]
         + _geo_files() + _extra_files()),
    dict(id="wikidata_national_relics", title="Wikidata coordinates of national relic articles", publisher="Wikidata",
         homepage="https://www.wikidata.org/", license="CC0 1.0",
         description="Coordinate location (P625) of the Wikidata items of the national relic list's linked articles that "
         "have no coordinates on Wikipedia.",
         used_for=["National relics"], files=_wikidata_files()),
]
