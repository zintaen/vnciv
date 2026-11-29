"""Sources of stream N4 "sacred" (landscapes & sacred places): Wikidata mountain ranges, terraced fields and
lighthouses (light characteristic, range, focal height).

The builder (pipeline/build/ext_sacred.py) also reads sources registered elsewhere: the OpenStreetMap extract
"h3_osm_vietnam" (pipeline/sources_h3.py; waterways, waterfalls, ferries, ridges, valleys, lighthouses with their
seamark:light:* tags, cemeteries, tombs, flag towers, old houses and wells, islands), "osm_poi" (places of worship),
and Hồ Ngọc Đức's lunar year codes ("hnd_amlich", files in data/raw/living_refs) (mùng 1 / rằm dates)."""
import re
import urllib.parse

from .sources import sparql

VN_ITEM = "wdt:P17 wd:Q881"
LABELS = ('OPTIONAL { ?s rdfs:label ?vi FILTER(lang(?vi) = "vi") } '
          'OPTIONAL { ?s rdfs:label ?en FILTER(lang(?en) = "en") } '
          'OPTIONAL { ?a schema:about ?s; schema:isPartOf <https://vi.wikipedia.org/>; schema:name ?viwiki. }')
Q_RANGES = f"""SELECT ?s ?vi ?en ?c ?viwiki ?sl WHERE {{
  ?s wdt:P31/wdt:P279* wd:Q46831; {VN_ITEM}; wdt:P625 ?c; wikibase:sitelinks ?sl. {LABELS} }}"""
Q_TERRACES = f"""SELECT ?s ?vi ?en ?c ?viwiki WHERE {{
  ?s {VN_ITEM}; rdfs:label ?l. FILTER(lang(?l) = "vi" && STRSTARTS(?l, "Ruộng bậc thang"))
  OPTIONAL {{ ?s wdt:P625 ?c. }} {LABELS} }}"""
Q_LIGHTS = f"""SELECT ?s ?vi ?en ?c ?ch ?range ?height ?viwiki WHERE {{
  ?s wdt:P31/wdt:P279* wd:Q39715; {VN_ITEM}; wdt:P625 ?c.
  OPTIONAL {{ ?s wdt:P1030 ?ch. }} OPTIONAL {{ ?s wdt:P2929 ?range. }} OPTIONAL {{ ?s wdt:P2923 ?height. }} {LABELS} }}"""

SOURCES = [
    dict(id="wikidata_sacred", title="Wikidata: mountain ranges, terraced fields and lighthouses of Vietnam",
         publisher="Wikidata", homepage="https://www.wikidata.org/", license="CC0 1.0",
         description="Items in Vietnam (P17 = Q881) with a coordinate (P625) that are mountain ranges (instance of a "
         "subclass of Q46831), items whose Vietnamese label starts “Ruộng bậc thang” (terraced fields), and "
         "lighthouses (subclass of Q39715) with their light characteristic (P1030), nominal range (P2929, nautical "
         "miles) and focal height (P2923, metres), with Vietnamese/English labels and the Vietnamese Wikipedia title.",
         used_for=["Mountain ranges (labels)", "Terraced fields", "Lighthouse light characters (where OpenStreetMap has none)"],
         files=[(sparql(Q_RANGES), "ranges.json"), (sparql(Q_TERRACES), "terraces.json"), (sparql(Q_LIGHTS), "lights.json")]),
]

# Articles quoted in sacred_quotes.json (pipeline/build/ext_sacred_quotes.py): crowd calendar, cloud, snow and beach
# seasons. Plain-text extracts with coordinates (the build checks every quote is in its article's text).
QUOTE_ARTICLES_VI = [
    "Biển mây", "Pà Cò", "Hang Kia", "Tà Xùa", "Y Tý", "Đèo Sa Mù", "Đèo Pha Đin", "Mẫu Sơn", "Sa Pa (thị xã)", "Đà Lạt",
    "Núi Ba Vì", "Tam Đảo", "Bắc Bộ", "Lào Cai", "Sóng lạnh Đông Á tháng 1 năm 2016", "Thác Bạc (Sa Pa)",
    "Cổng trời Mường Lống", "Bãi biển Cửa Lò", "Cửa Lò", "Vịnh Nha Trang", "Quy Nhơn (thành phố)", "Vũng Tàu (thành phố)",
    "Côn Đảo", "Phú Quốc", "Chùa Hương", "Phật Đản", "Vu Lan", "Thánh lễ", "Lễ Giáng Sinh", "Tín ngưỡng thờ cúng tổ tiên",
    "Tết Nguyên Đán", "Lễ hội Katé", "Chôl Chnăm Thmây"]
QUOTE_ARTICLES_EN = ["Caodaism", "Christmas in Vietnam"]


def quote_file(title, lang="vi"):
    """Local file name of a quoted article's extract."""
    return f"{lang}_" + re.sub(r"[^\w]+", "_", title).strip("_").lower() + ".json"


def _extract(title, lang="vi"):
    return (f"https://{lang}.wikipedia.org/w/api.php?action=query&prop=extracts%7Ccoordinates&explaintext=1&redirects=1"
            f"&format=json&formatversion=2&titles=" + urllib.parse.quote(title), quote_file(title, lang))


SOURCES.append(
    dict(id="wikipedia_sacred_quotes", title="Wikipedia: crowd days, cloud, snow and beach seasons (quoted)",
         publisher="Wikipedia tiếng Việt; English Wikipedia", homepage="https://vi.wikipedia.org/", license="CC BY-SA 4.0",
         description="Sentences quoted word for word from Vietnamese (and two English) Wikipedia articles for the crowd "
         "calendar of places of worship (mùng 1 and rằm, Phật Đản, Vu Lan, Tết, Sunday Mass, Christmas, Cao Đài monthly "
         "rites, Katê, Chôl Chnăm Thmây, the Hương pagoda festival), the cloud-hunting and fog places, where and when snow "
         "has fallen in the northern mountains, and the dry or tourist season of beach towns; places at the articles' "
         "coordinates.",
         used_for=["Crowd calendar of places of worship", "Cloud, snow and beach seasons"],
         files=[_extract(t) for t in QUOTE_ARTICLES_VI] + [_extract(t, "en") for t in QUOTE_ARTICLES_EN]))
