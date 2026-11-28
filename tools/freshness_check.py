"""Weekly data-freshness check (.github/workflows/freshness.yml): for each source with a machine-checkable "latest
version" signal, compare it with the vintage recorded in web/data (sources.json and the data files). Small requests
only (an API answer, a HEAD, a directory listing); nothing big is downloaded and nothing is changed.

    python3 tools/freshness_check.py                 # print the table (a dry run)
    python3 tools/freshness_check.py --out body.md   # also write the issue body; prints the number of newer sources

A check that cannot reach its source reports "error" and does not count as newer. OpenStreetMap is always live: skipped.
Each check's id is a `pipeline refresh <id>` source (pipeline/refresh.py, docs/DATA_REFRESH.md): the issue names the
command for every newer source, and `uv run python -m pipeline refresh --check` prints this same table.
"""
import datetime as dt
import email.utils
import json
import os
import re
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "web" / "data"
UA = {"User-Agent": "vnciv-freshness-check/1.0 (+https://github.com/zintaen/vnciv)"}
TIMEOUT = 40
SRC = {s["id"]: s for s in json.loads((DATA / "sources.json").read_text())}


def http(url, method="GET", data=None, headers=None, timeout=TIMEOUT):
    req = urllib.request.Request(url, data=data, method=method, headers={**UA, **(headers or {})})
    return urllib.request.urlopen(req, timeout=timeout)


def get_json(url, headers=None):
    with http(url, headers=headers) as r:
        return json.loads(r.read())


def exists(url, timeout=TIMEOUT):
    try:
        with http(url, "HEAD", timeout=timeout):
            return True
    except urllib.error.HTTPError as e:
        if e.code in (403, 404):
            return False
        raise


def urls(sid):
    return [f["url"] for f in SRC[sid].get("files", [])]


# --- checks: each returns (ours, latest, newer: bool) --------------------------------------------------------------

def worldbank_fx():
    ours = int(re.search(r"(\d{4})\s*$", SRC["worldbank_fx"]["vintage"]).group(1))
    d = get_json("https://api.worldbank.org/v2/country/VNM/indicator/PA.NUS.FCRF?format=json&mrnev=1")
    latest = int(d[1][0]["date"])
    return str(ours), str(latest), latest > ours


def nso_media(search):
    """NSO's WordPress media library: the newest uploads whose name matches `search`."""
    return get_json(f"https://www.nso.gov.vn/wp-json/wp/v2/media?search={search}&per_page=20&_fields=source_url,date",
                    {"User-Agent": "Mozilla/5.0 (compatible; vnciv-freshness-check)"})


def month_of(u):
    """(year, month) of a monthly-report workbook name ("...Bieu-thang-10.2026.xlsx"), else None."""
    m = re.search(r"thang-(\d{1,2})\.(\d{4})", u, re.I)
    return (int(m[2]), int(m[1])) if m else None


def nso_monthly_latest():
    """((year, month), url) of the newest monthly statistical-tables workbook (.xlsx) NSO lists, or None."""
    found = [(month_of(m["source_url"]), m["source_url"]) for m in nso_media("Bieu-thang")
             if month_of(m["source_url"]) and m["source_url"].lower().endswith(".xlsx")]
    return max(found) if found else None


def nso_monthly():
    ours = max(month_of(u) for u in urls("nso_monthly_2026"))
    found = nso_monthly_latest()
    latest = max(ours, found[0]) if found else ours
    fmt = lambda ym: f"{ym[1]}/{ym[0]}"
    return fmt(ours), fmt(latest), latest > ours


def ibtracs():
    f = SRC["ibtracs"]["files"][0]
    ours = dt.date.fromisoformat(f["retrieved"])
    with http(f["url"], "HEAD") as r:
        lm = email.utils.parsedate_to_datetime(r.headers["Last-Modified"]).date()
    return f"retrieved {ours}", f"file modified {lm}", lm > ours


def hansen_gfc():
    u = urls("hansen_gfc")[0]
    year, minor = map(int, re.search(r"GFC-(\d{4})-v1\.(\d+)", u).groups())
    latest = (year, minor)
    for y, m in ((year + 1, minor + 1), (year + 1, minor + 2), (year + 2, minor + 2)):  # the next one or two releases
        probe = re.sub(r"GFC-\d{4}-v1\.\d+", f"GFC-{y}-v1.{m}", u)
        if exists(probe):
            latest = max(latest, (y, m))
    fmt = lambda v: f"GFC-{v[0]}-v1.{v[1]}"
    return fmt((year, minor)), fmt(latest), latest > (year, minor)


def natural_earth():
    ours = re.search(r"/(v[\d.]+)/", urls("natural_earth")[0]).group(1)
    tok = os.environ.get("GITHUB_TOKEN")
    d = get_json("https://api.github.com/repos/nvkelso/natural-earth-vector/releases/latest",
                 {"Authorization": f"Bearer {tok}"} if tok else None)
    latest = d["tag_name"]
    ver = lambda s: tuple(int(x) for x in re.findall(r"\d+", s))
    return ours, latest, ver(latest) > ver(ours)


def worldpop():
    ours = re.search(r"/(R\d{4}[A-Z])/", urls("worldpop")[0]).group(1)
    with http("https://data.worldpop.org/GIS/Population/Global_2015_2030/") as r:
        rel = set(re.findall(r"R\d{4}[A-Z]", r.read().decode("utf-8", "replace")))
    latest = max(rel | {ours})
    return ours, latest, latest > ours


def nso_dvhc():
    """Today's register (code, type) against the units on the map (communes.json): any change = newer."""
    today = dt.date.today()
    body = ('<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">'
            f'<soap:Body><DanhMucPhuongXa xmlns="http://tempuri.org/"><DenNgay>{today:%d/%m/%Y}</DenNgay>'
            '<Tinh></Tinh><QuanHuyen></QuanHuyen><NguoiYeuCau></NguoiYeuCau></DanhMucPhuongXa></soap:Body></soap:Envelope>')
    with http("https://danhmuchanhchinh.nso.gov.vn/DMDVHC.asmx", "POST", body.encode(),
              {"Content-Type": "text/xml; charset=utf-8", "SOAPAction": '"http://tempuri.org/DanhMucPhuongXa"'}) as r:
        root = ET.fromstring(r.read())
    now = {t.findtext("MaPhuongXa"): (t.findtext("LoaiHinh") or "").strip().lower() for t in root.iter("TABLE")}
    if not now:
        raise RuntimeError("empty register answer")
    C = json.loads((DATA / "communes.json").read_text())
    ours = {c["id"] for c in C["communes"]}
    kind = lambda s: "ward" if s.startswith("phường") else "special" if s.startswith("đặc khu") else "commune"
    counts = {k: sum(1 for v in now.values() if kind(v) == k) for k in ("commune", "ward", "special")}
    off = C["official_now"]
    changed = set(now) != ours or (counts["commune"], counts["ward"], counts["special"]) != (off["communes"], off["wards"], off["special"])
    fmt = lambda n, c, w, s: f"{n} units ({c} communes, {w} wards, {s} special zones)"
    return (f"{C['as_of']}: " + fmt(off["total"], off["communes"], off["wards"], off["special"]),
            f"{today}: " + fmt(len(now), counts["commune"], counts["ward"], counts["special"]) +
            (f"; {len(set(now) ^ ours)} codes differ" if set(now) != ours else ""), changed)


def wikipedia_air_routes():
    arts = json.loads((DATA / "air_routes.json").read_text())["articles"]
    changed, by_lang = [], {}
    for key, a in arts.items():
        by_lang.setdefault(key.split(":")[0], []).append(a)
    for lang, items in by_lang.items():
        for k in range(0, len(items), 50):
            chunk = items[k:k + 50]
            q = urllib.parse.urlencode({"action": "query", "prop": "revisions", "rvprop": "ids", "redirects": 1, "format": "json",
                                        "formatversion": 2, "titles": "|".join(a["title"] for a in chunk)})
            pages = get_json(f"https://{lang}.wikipedia.org/w/api.php?{q}")["query"]["pages"]
            cur = {p["title"]: p["revisions"][0]["revid"] for p in pages if p.get("revisions")}
            changed += [f"{lang}:{a['title']}" for a in chunk if a["title"] in cur and cur[a["title"]] != a["revid"]]
    note = ", ".join(changed[:8]) + (f" and {len(changed) - 8} more" if len(changed) > 8 else "")
    return f"{len(arts)} article revisions", f"{len(changed)} edited since" + (f": {note}" if changed else ""), bool(changed)


def yearbook_latest():
    """{edition year: PDF url} of the full Statistical Yearbooks NSO's media library lists (names change every year:
    NG-TOAN-QUOC-2025-1.pdf, NG-TONG-CUC-2024_OKIN_Final.pdf, Nien-giam-thong-ke-day-du-2019.pdf)."""
    found = {}
    for q in ("NG-TOAN-QUOC", "NG-TONG-CUC", "Nien-giam"):
        for m in nso_media(q):
            u = m["source_url"]
            y = re.search(r"(?:NG|Nien-giam|NGTK)\D{0,30}?(20\d\d)", u.rsplit("/", 1)[-1], re.I)
            if y and u.lower().endswith(".pdf") and "tom-tat" not in u.lower():
                found.setdefault(int(y[1]), u)
    return found


def nso_yearbook():
    ours = int(re.search(r"Yearbook (\d{4})", SRC["nso_yearbook"]["vintage"])[1])
    found = yearbook_latest()
    latest = max([ours, *found])
    return str(ours), str(latest) + (f": {found[latest]}" if latest > ours else ""), latest > ours


CUSTOMS = "https://files.customs.gov.vn/CustomsCMS/TONG_CUC/{y}/{m}/{d}/{year}-t12-4(vn-sb).pdf"


def customs_find(year):
    """URL of Customs' December issue for `year` (form 019.T, 12 months by province), or None. It is published in
    January (or February) of the next year under that day's folder, so every day of both months is probed (HEAD), one
    at a time (the server answers parallel probes with 503)."""
    import time
    for m in (1, 2):
        for d in range(1, 32):
            u = CUSTOMS.format(y=year + 1, m=m, d=d, year=year)
            if exists(u, 15):
                return u
            time.sleep(0.2)
    return None


def customs_province_trade():
    ours = max(int(re.search(r"/(\d{4})-t12-", u)[1]) for u in urls("customs_province_trade"))
    nxt = ours + 1
    if dt.date.today() < dt.date(nxt + 1, 1, 1):
        return str(ours), f"the December {nxt} issue is due in January {nxt + 1}", False
    u = customs_find(nxt)
    return str(ours), f"{nxt}: {u}" if u else f"no December {nxt} issue yet", bool(u)


def pci_latest():
    """{year: {"Du lieu": xlsx url, "Bao cao": report pdf url}} linked from pcivietnam.vn's home page."""
    with http("https://pcivietnam.vn/") as r:
        page = r.read().decode("utf-8", "replace")
    out = {}
    for path in re.findall(r"[\"'](/data_pci_file/general_file/[^\"']+)[\"']", page):
        m = re.search(r"(Du lieu|Bao cao) PCI (\d{4})\.(?:xlsx|pdf)$", urllib.parse.unquote(path), re.I)
        if m:
            out.setdefault(int(m[2]), {})[m[1].capitalize()] = "https://pcivietnam.vn" + urllib.parse.quote(path)
    return out


def pci():
    ours = max(int(y) for y in re.findall(r"PCI(?:%20|_)?(\d{4})", " ".join(urls("pci"))))
    found = {y: f for y, f in pci_latest().items() if "Du lieu" in f}
    latest = max([ours, *found])
    return f"PCI {ours}", f"PCI {latest}" + (f": {found[latest]['Du lieu']}" if latest > ours else ""), latest > ours


CHECKS = [
    ("worldbank_fx", "World Bank exchange rate (PA.NUS.FCRF)", worldbank_fx),
    ("nso_monthly_2026", "NSO monthly socio-economic report", nso_monthly),
    ("ibtracs", "IBTrACS typhoon tracks", ibtracs),
    ("hansen_gfc", "Hansen Global Forest Change", hansen_gfc),
    ("natural_earth", "Natural Earth", natural_earth),
    ("worldpop", "WorldPop population", worldpop),
    ("nso_dvhc", "NSO administrative-unit register", nso_dvhc),
    ("wikipedia_air_routes", "Wikipedia airport articles (air routes)", wikipedia_air_routes),
    ("nso_yearbook", "NSO Statistical Yearbook (annual edition)", nso_yearbook),
    ("customs_province_trade", "Customs exports by province (December issue)", customs_province_trade),
    ("pci", "Provincial Competitiveness Index (VCCI)", pci),
]


def refresh_cmd(sid):
    return f"uv run python -m pipeline refresh {sid}"


def run(checks=None):
    """[(title, id, ours, latest, status)] of every check; status current | **newer** | error."""
    rows = []
    for sid, title, fn in checks or CHECKS:
        try:
            ours, latest, is_newer = fn()
            status = "**newer**" if is_newer else "current"
        except Exception as e:  # a source that cannot be reached is reported, not fatal (e.g. the NSO register from abroad)
            ours, latest, status = SRC.get(sid, {}).get("vintage") or "", f"{type(e).__name__}: {str(e)[:120]}", "error"
        rows.append((title, sid, ours, latest, status))
        print(f"{status:12} {title}: ours {ours} | latest {latest}", file=sys.stderr)
    return rows


def body(rows):
    """The issue body: the table, then the exact `pipeline refresh` command of every newer source."""
    cell = lambda s: str(s).replace("|", "\\|").replace("\n", " ")
    # "Latest seen" is text fetched from the sources: a code span, so it cannot @mention, link or embed an image
    code = lambda s: "`" + cell(s).replace("`", "'") + "`"
    run_url = f"{os.environ.get('GITHUB_SERVER_URL', 'https://github.com')}/{os.environ.get('GITHUB_REPOSITORY', 'zintaen/vnciv')}/actions/workflows/freshness.yml"
    newer = [r for r in rows if r[4] == "**newer**"]
    return (f"Weekly check of {dt.date.today()} ([workflow]({run_url})). Nothing is updated automatically: refresh each "
            "newer source with its command (it downloads, diffs, rebuilds the affected builders and runs the tests; "
            "see docs/DATA_REFRESH.md), review the change summary and commit what it lists.\n\n"
            "| Source | id | Our vintage | Latest seen | Status | Refresh |\n|---|---|---|---|---|---|\n"
            + "".join(f"| {' | '.join(code(c) if k == 3 else cell(c) for k, c in enumerate(r))} | "
                      f"{'`' + refresh_cmd(r[1]) + '`' if r[4] == '**newer**' else ''} |\n" for r in rows)
            + ("\nTo refresh:\n\n```sh\n" + "".join(refresh_cmd(r[1]) + "\n" for r in newer) + "```\n" if newer else "")
            + "\nOpenStreetMap layers are live data and are not checked.\n")


def main():
    out = sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else None
    rows = run()
    md = body(rows)
    if out:
        Path(out).write_text(md)
    else:
        print(md, file=sys.stderr)
    print(sum(r[4] == "**newer**" for r in rows))


if __name__ == "__main__":
    main()
