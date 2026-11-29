"""sacred_quotes.json (stream N4): the crowd calendar of places of worship, cloud and fog places, snow in the northern
mountains and beach seasons, each quoted word for word from a downloaded Wikipedia article (the build checks every
quote is in its article's text) or marked illustrative. web/js/ext/sacred/plan.js (ruleOn, crowdLevel, inSeason,
snowShown) reads it."""
from __future__ import annotations

import datetime as dt
import json

from ..fetch import RAW, manifest
from ..sources_sacred import quote_file
from ..store import load_web
from .common import World
from .ext_sacred import write_web

DIR = RAW / "wikipedia_sacred_quotes"
CHURCH = ["nha_tho", "tin_lanh"]
PAGODA = ["chua", "hoa_hao"]
TEMPLES = ["chua", "chua_khmer", "hoa_hao", "den", "dinh", "mieu", "phu", "folk"]

# Crowd rules. basis: "quoted" = the days and the crowd are both in the quote; "quoted_days" = the days are quoted, that
# places of worship are busier then is our reading; hours are always illustrative (no source gives visiting hours).
CROWD = [
    dict(id="sóc_vọng", en="Mùng 1 and rằm (1st and 15th of each lunar month)", vi="Mùng 1 và rằm hằng tháng",
         types=TEMPLES, cal="lunar", days=[1, 15], hours=[5, 21], level=2, basis="quoted_days",
         article="Tín ngưỡng thờ cúng tổ tiên",
         quote="việc cúng tổ tiên còn được thực hiện đều đặn vào các ngày mồng một (còn gọi là ngày sóc), ngày rằm (còn gọi là ngày vọng)"),
    dict(id="tet", en="Tết: first outing of the year to a pagoda or temple", vi="Tết: xuất hành, lễ chùa, đền đầu năm",
         types=TEMPLES, cal="lunar", months=[1], days=[1, 2, 3], hours=[6, 22], level=3, basis="quoted",
         article="Tết Nguyên Đán",
         quote="Tại miền Bắc, nếu xuất hành ra chùa hay đền, sau khi lễ bái, người Việt còn có tục bẻ lấy một cành lộc",
         note="The quote names the custom, not the days: the first three days of Tết are our reading."),
    dict(id="phat_dan", en="Vesak (Phật Đản), 8th–15th of the 4th lunar month", vi="Lễ Phật Đản, 8–15 tháng Tư âm lịch",
         types=PAGODA + ["chua_khmer"], cal="lunar", months=[4], days=list(range(8, 16)), hours=[6, 22], level=3,
         basis="quoted_days", article="Phật Đản",
         quote="lễ được tổ chức từ 8 đến 15 tháng 4 (âm lịch), lễ chính vào ngày 15 tháng 4 âm lịch"),
    dict(id="vu_lan", en="Vu Lan, 15th of the 7th lunar month", vi="Lễ Vu Lan, rằm tháng Bảy",
         types=PAGODA, cal="lunar", months=[7], days=[15], hours=[6, 22], level=3, basis="quoted_days", article="Vu Lan",
         quote="ngày rằm tháng Bảy âm lịch"),
    dict(id="sunday_mass", en="Sunday Mass", vi="Thánh lễ Chúa nhật", types=CHURCH, cal="weekly", weekdays=[0],
         hours=[5, 20], level=3, basis="quoted", article="Thánh lễ",
         quote="Ngày chúa nhật do có nhiều giáo dân tham dự, các nhà thờ có nhiều Thánh lễ hơn."),
    dict(id="saturday_vigil", en="Saturday evening Mass", vi="Thánh lễ chiều thứ Bảy", types=["nha_tho"], cal="weekly",
         weekdays=[6], hours=[16, 20], level=2, basis="quoted_days", article="Thánh lễ",
         quote="Vào chiều thứ bảy có thể cử hành Thánh lễ theo ngày Chúa Nhật."),
    dict(id="christmas", en="Christmas Eve and Christmas Day", vi="Đêm Giáng sinh và lễ Giáng sinh", types=CHURCH,
         cal="solar", months=[12], days=[24, 25], hours=[16, 24], level=3, basis="quoted", article="Christmas in Vietnam",
         lang="en", quote="take pictures with friends in front of colorful displays, especially on 24 December"),
    dict(id="cao_dai_monthly", en="Cao Đài rites at midnight on the 1st and 15th lunar days",
         vi="Cúng Cao Đài lúc nửa đêm mùng 1 và rằm", types=["cao_dai"], cal="lunar", days=[1, 15], hours=[23, 1],
         level=3, basis="quoted", article="Caodaism", lang="en",
         quote="Monthly rituals take place at midnight on the 1st and 15th days of the lunar month."),
    dict(id="kate", en="Katê (Cham New Year), about 25 September to 25 October", vi="Lễ hội Katê, khoảng 25/9–25/10",
         types=["thap_cham"], cal="solar", range=["09-25", "10-25"], hours=[6, 20], level=3, basis="quoted",
         article="Lễ hội Katé", quote="Thường được tổ chức vào 1 tháng 7 theo lịch của người Chăm (khoảng 25/9 đến 25/10 dương lịch).",
         note="Each village holds it on one day in that window; the whole window is drawn."),
    dict(id="chol_chnam_thmay", en="Chôl Chnăm Thmây (Khmer New Year), mid-April, 3 days",
         vi="Tết Chôl Chnăm Thmây, giữa tháng 4, 3 ngày", types=["chua_khmer"], cal="solar", range=["04-13", "04-16"],
         hours=[6, 22], level=3, basis="quoted_days", article="Chôl Chnăm Thmây",
         quote="(khoảng giữa tháng 4 dương lịch, tương đương với tháng 3 âm lịch)",
         note="The article gives mid-April and 3 days (4 in a leap year); 13–16 April is our reading."),
]
# A crowd season at one place (not a type)
PLACE_CROWD = [
    dict(id="chua_huong", en="Hương pagoda festival", vi="Lễ hội chùa Hương", cal="lunar", months=[1, 2, 3], level=3,
         article="Chùa Hương", quote="Ngày mồng sáu tháng giêng là khai hội.",
         quote2="Lễ hội thường kéo dài đến hạ tuần tháng 3 âm lịch.", place=("relics", "Quần thể Hương Sơn (Chùa Hương)"),
         note="Opens on the 6th of the 1st lunar month; drawn from the 1st month to the end of the 3rd."),
]
# Cloud and fog places: months / hours only where the quote gives them (else null = no season quoted).
CLOUDS = [
    dict(id="ta_xua", vi="Tà Xùa", en="Tà Xùa", article="Pà Cò", place=("article", "Tà Xùa"),
         quote="Hang Kia là nơi săn mây nổi tiếng tại miền Bắc cùng với Tà Xùa."),
    dict(id="hang_kia", vi="Hang Kia (nay thuộc xã Pà Cò)", en="Hang Kia (now in Pà Cò commune)", article="Pà Cò", place=("article", "Hang Kia"),
         quote="Hang Kia là nơi săn mây nổi tiếng tại miền Bắc cùng với Tà Xùa."),
    dict(id="sa_mu", vi="Đèo Sa Mù", en="Sa Mù pass", article="Đèo Sa Mù", place=("article", "Đèo Sa Mù"),
         quote="nên thường có nhiệt độ mát lạnh và xuất hiện biển mây huyền ảo"),
    dict(id="pha_din", vi="Đèo Pha Đin", en="Pha Đin pass", article="Đèo Pha Đin", place=("pass", "Đèo Pha Đin"),
         quote="Trên lưng chừng đèo Pha Đin thường mịt mờ mây phủ"),
    dict(id="mau_son", vi="Mẫu Sơn", en="Mẫu Sơn", article="Mẫu Sơn", place=("article", "Mẫu Sơn"),
         quote="nhiều ngày trong năm mây trăng trải dưới các đỉnh núi"),
    dict(id="sa_pa", vi="Sa Pa", en="Sa Pa", article="Sa Pa (thị xã)", place=("article", "Sa Pa (thị xã)"),
         quote="Mùa đông thường có mây mù bao phủ và lạnh", months=[11, 12, 1, 2, 3], months_article="Bắc Bộ",
         months_quote="Mùa đông từ tháng 11 tới tháng 3"),
    dict(id="da_lat", vi="Đà Lạt", en="Đà Lạt", article="Đà Lạt", place=("article", "Đà Lạt"), months=[9, 10],
         quote="sương mù, trung bình 80 đến 85 ngày trong một năm, nhưng xuất hiện nhiều nhất vào khoảng thời gian từ tháng 9 tới tháng 10"),
    dict(id="ba_vi", vi="Ba Vì", en="Ba Vì", article="Núi Ba Vì", place=("article", "Núi Ba Vì"),
         quote="Khí hậu Ba Vì điển hình bởi sương mù bao phủ gần như quanh năm."),
    dict(id="tam_dao", vi="Tam Đảo", en="Tam Đảo", article="Tam Đảo", place=("article", "Tam Đảo"),
         quote="quanh năm có sương mù tạo cảnh quan đẹp"),
]
CLOUD_HOW = dict(article="Biển mây", quote="Một biển mây hình thành nói chung trong các thung lũng hoặc trên biển trong "
                 "điều kiện khối không khí rất ổn định, như lúc đảo ngược nhiệt độ.")
CLOUD_HOURS = [5, 9]  # illustrative: inversions clear after sunrise; no fetched source gives hours
# Snow: rare events at named places; the season (Nov–Mar) is quoted, every event is quoted with its date.
SNOW_SEASON = dict(months=[11, 12, 1, 2, 3], article="Bắc Bộ", quote="Mùa đông từ tháng 11 tới tháng 3 trời lạnh, khô, có mưa phùn.",
                   quote2="Thời gian này ở khu vực miền núi phía bắc (như Sa Pa, Tam Đảo, Hoàng Liên Sơn) có lúc nhiệt độ "
                          "còn lúc xuống dưới 0 độ C, xuất hiện băng giá và có thể có tuyết rơi.")
SNOW = [
    dict(id="sa_pa", vi="Sa Pa", en="Sa Pa", place=("article", "Sa Pa (thị xã)"), events=[
        ("Sa Pa (thị xã)", "Trong khoảng thời gian từ 1957 tới 2013, 21 lần tuyết rơi tại Sa Pa."),
        ("Sa Pa (thị xã)", "Lần tuyết rơi mạnh nhất vào ngày 13 tháng 2 năm 1968, liên tục từ 3 giờ sáng đến 14 giờ cùng ngày, dày tới 20 cm."),
        ("Sóng lạnh Đông Á tháng 1 năm 2016", "Sa Pa, Lào Cai có băng tuyết rơi rất dày tại khu vực thị trấn Sa Pa")]),
    dict(id="thac_bac", vi="Thác Bạc", en="Silver Falls", place=("article", "Thác Bạc (Sa Pa)"), events=[
        ("Thác Bạc (Sa Pa)", "vào tháng 3 năm 2011, khu vực thác có tuyết phủ dày tới trên 10 cm")]),
    dict(id="tam_dao", vi="Tam Đảo", en="Tam Đảo", place=("article", "Tam Đảo"), events=[
        ("Sóng lạnh Đông Á tháng 1 năm 2016", "đến cuối buổi sáng trên đỉnh cao nhất của Tam Đảo đã có tuyết rơi")]),
    dict(id="ba_vi", vi="Ba Vì", en="Ba Vì", place=("article", "Núi Ba Vì"), events=[
        ("Sóng lạnh Đông Á tháng 1 năm 2016", "Một số địa phương ở Việt Nam có tuyết rơi: núi Ba Vì, Hà Nội và núi Tản Viên ngày 24 tháng 1.")]),
    dict(id="mau_son", vi="Mẫu Sơn", en="Mẫu Sơn", place=("article", "Mẫu Sơn"), events=[
        ("Mẫu Sơn", "có băng giá và tuyết rơi, rất đẹp"),
        ("Sóng lạnh Đông Á tháng 1 năm 2016", "Tại Mẫu Sơn, Lạng Sơn, nhiệt độ xuống dưới mức -4 độ C, tuyết nhanh chóng phủ kín các sườn núi.")]),
    dict(id="muong_long", vi="Mường Lống", en="Mường Lống", place=("article", "Cổng trời Mường Lống"), events=[
        ("Sóng lạnh Đông Á tháng 1 năm 2016", "Tại xã Na Ngoi, Mường Lống của huyện Kỳ Sơn (Nghệ An) tuyết rơi kéo dài nhiều giờ từ ngày 24 tháng 1.")]),
]
# Beaches: "tourist" = the quote names the beach season; "dry" = the quote gives the dry season, which we read as the
# beach season (illustrative reading, quoted months).
BEACHES = [
    dict(id="cua_lo", vi="Cửa Lò", en="Cửa Lò", basis="tourist", months=[5, 6, 7, 8, 9], article="Bãi biển Cửa Lò",
         place=("article", "Cửa Lò"), quote="Mùa du lịch chính thường được khai trương vào dịp 30/4 và 1/5 hàng năm"),
    dict(id="nha_trang", vi="Nha Trang", en="Nha Trang", basis="dry", months=[1, 2, 3, 4, 5, 6, 7, 8],
         article="Vịnh Nha Trang", place=("article", "Vịnh Nha Trang"), quote="mùa khô kéo dài từ tháng 1 đến tháng 8"),
    dict(id="quy_nhon", vi="Quy Nhơn", en="Quy Nhơn", basis="dry", months=[3, 4, 5, 6, 7, 8, 9],
         article="Quy Nhơn (thành phố)", place=("article", "Quy Nhơn (thành phố)"), quote="mùa khô từ tháng 3 - 9"),
    dict(id="vung_tau", vi="Vũng Tàu", en="Vũng Tàu", basis="dry", months=[11, 12, 1, 2, 3, 4],
         article="Vũng Tàu (thành phố)", place=("article", "Vũng Tàu (thành phố)"), quote="mùa khô từ tháng 11 đến tháng 4 năm sau"),
    dict(id="con_dao", vi="Côn Đảo", en="Côn Đảo", basis="dry", months=[12, 1, 2, 3, 4], article="Côn Đảo",
         place=("article", "Côn Đảo"), quote="mùa khô kéo dài từ tháng 12 đến tháng 4 năm sau"),
    dict(id="phu_quoc", vi="Phú Quốc", en="Phú Quốc", basis="dry", months=[11, 12, 1, 2, 3, 4], article="Phú Quốc",
         place=("article", "Phú Quốc"), quote="Mùa khô (từ cuối tháng 10 đến tháng 4 năm sau)"),
]
RULES = {
    "crowd": "Crowd level 1 (quiet) to 3 (very busy) at a place of worship by its type (sacred.json worship.types). Each "
             "rule quotes a Wikipedia sentence: basis quoted = the days and the crowd are both in it; quoted_days = the "
             "days are quoted and that places of worship are busier then is our reading. Hours are illustrative (no "
             "source gives visiting hours). Lunar days use sacred.json calendar.lunar_months. Ramadan is left out: the "
             "Islamic calendar is not computed.",
    "place_crowd": "Festival seasons at one place, the months quoted from its article; placed at the national relic's "
                   "position (relics.json).",
    "clouds": "Places where Vietnamese Wikipedia says clouds or fog are common (sea of clouds, cloud hunting, fog), at the "
              "coordinates of the place's article (Đèo Pha Đin: geo.json's pass). months is set only where a quote gives "
              "the months (else the whole year); hours [5, 9] for a sea of clouds are illustrative (it forms under a "
              "temperature inversion, quoted in cloud_how).",
    "snow": "Snow is rare: places where an article records snow falling, each event quoted with its date. The season "
            "(November–March) is quoted from Bắc Bộ. Draw snow only on a live cold day at the place (≤ 0 °C), never from "
            "the month alone.",
    "beaches": "Beach season by town: basis tourist = the quote names the tourist season; dry = the quote gives the dry "
               "season, which we read as the beach season. Đà Nẵng is left out (its season sentence is marked "
               "'citation needed'); northern beaches are left out (no quote gives their season).",
}


def _page(title, lang="vi"):
    return json.loads((DIR / quote_file(title, lang)).read_text(encoding="utf-8"))["query"]["pages"][0]


def _src(page, lang="vi"):
    return f"https://{lang}.wikipedia.org/wiki/" + page["title"].replace(" ", "_")


def _cite(title, quote, lang="vi"):
    p = _page(title, lang)
    if quote not in p.get("extract", ""):
        raise SystemExit(f"ext_sacred_quotes: quote not in {title}: {quote}")
    return {"quote": quote, "source": _src(p, lang), "source_title": p["title"]}


def _place(W, spec):
    kind, key = spec
    if kind == "article":
        p = _page(key)
        if not p.get("coordinates"):
            return None
        c = p["coordinates"][0]
        x, y = W.proj(c["lon"], c["lat"])
        return {"lon": round(c["lon"], 5), "lat": round(c["lat"], 5), "x": round(x, 1), "y": round(y, 1),
                "place_source": _src(p)}
    if kind == "pass":
        r = next((r for r in load_web("geo.json")["passes"] if r["n"] == key), None)
        return r and {"x": r["x"], "y": r["y"], "place_source": "geo.json passes"}
    if kind == "relics":
        r = next((r for r in load_web("relics.json")["relics"] if r[2] == key and r[0] is not None), None)
        return r and {"x": r[0], "y": r[1], "place_source": "relics.json"}
    raise ValueError(kind)


def build():
    W = World()
    left_out = []
    keep = ("id", "vi", "en", "types", "cal", "months", "days", "weekdays", "range", "hours", "level", "basis", "note")
    crowd = [{**{k: r[k] for k in keep if k in r}, **_cite(r["article"], r["quote"], r.get("lang", "vi"))} for r in CROWD]
    place_crowd = []
    for r in PLACE_CROWD:
        pl = _place(W, r["place"])
        if not pl:
            left_out.append(r["id"])
            continue
        c = _cite(r["article"], r["quote"])
        c["quote"] += " … " + _cite(r["article"], r["quote2"])["quote"]
        place_crowd.append({**{k: r[k] for k in keep if k in r}, **c, **pl})
    clouds = []
    for r in CLOUDS:
        pl = _place(W, r["place"])
        if not pl:
            left_out.append("cloud:" + r["id"])
            continue
        e = {"id": r["id"], "vi": r["vi"], "en": r["en"], "months": r.get("months"), **_cite(r["article"], r["quote"]), **pl}
        if r.get("months_quote"):
            e["months_cite"] = _cite(r["months_article"], r["months_quote"])
        clouds.append(e)
    snow = []
    for r in SNOW:
        pl = _place(W, r["place"])
        if not pl:
            left_out.append("snow:" + r["id"])
            continue
        snow.append({"id": r["id"], "vi": r["vi"], "en": r["en"], "events": [_cite(a, q) for a, q in r["events"]], **pl})
    beaches = []
    for r in BEACHES:
        pl = _place(W, r["place"])
        if not pl:
            left_out.append("beach:" + r["id"])
            continue
        beaches.append({k: r[k] for k in ("id", "vi", "en", "basis", "months")} | _cite(r["article"], r["quote"]) | pl)
    season = _cite(SNOW_SEASON["article"], SNOW_SEASON["quote"])
    season["quote"] += " " + _cite(SNOW_SEASON["article"], SNOW_SEASON["quote2"])["quote"]
    out = {
        "version": 1, "built": dt.date.today().isoformat(),
        "vintage": "Wikipedia retrieved " + str(next(iter(manifest("wikipedia_sacred_quotes").values()), {}).get("retrieved", "")),
        "sources": ["wikipedia_sacred_quotes"],
        "rules": RULES, "left_out": left_out,
        "crowd": crowd, "place_crowd": place_crowd,
        "clouds": clouds, "cloud_how": {**_cite(CLOUD_HOW["article"], CLOUD_HOW["quote"]), "hours": CLOUD_HOURS},
        "snow_season": {"months": SNOW_SEASON["months"], **season, "max_temp_c": 0}, "snow": snow,
        "beaches": beaches,
    }
    out["counts"] = {k: len(out[k]) for k in ("crowd", "place_crowd", "clouds", "snow", "beaches")}
    write_web("sacred_quotes.json", out)
