"""Sources of the story2 stream: the Wikipedia articles the journeys quote (web/js/ext/story/sources.js ARTICLES).

data/stats/history/articles.json lists them ({raw file: {lang, title}}); each is fetched through the MediaWiki API
with its plain-text extract, coordinates and current revision id, so every quote is checked against that revision
(tests/test_story2.py). `fetch_article` adds one (several helpers may run at once: the list and the manifest are locked).
"""
from __future__ import annotations

import fcntl
import json
import pathlib
import time
import urllib.error
import urllib.parse

ROOT = pathlib.Path(__file__).resolve().parent.parent
ARTICLES = ROOT / "data" / "stats" / "history" / "articles.json"
SOURCE = "wikipedia_events"


def api_url(lang: str, title: str) -> str:
    return (f"https://{lang}.wikipedia.org/w/api.php?action=query&prop=extracts|coordinates|revisions&rvprop=ids|timestamp"
            f"&explaintext=1&redirects=1&titles={urllib.parse.quote(title.replace(' ', '_'), safe='()')}&format=json&formatversion=2")


def _articles():
    return json.loads(ARTICLES.read_text(encoding="utf-8")) if ARTICLES.exists() else {}


def fetch_article(name: str, lang: str, title: str):
    """Register and download one article (cached); returns the page dict of the API response."""
    from . import fetch
    lock = open(ARTICLES.with_suffix(".lock"), "w")
    fcntl.flock(lock, fcntl.LOCK_EX)
    try:
        arts = _articles()
        old = arts.get(name)
        assert old in (None, {"lang": lang, "title": title}), f"{name} is already {old}"
        for k in range(6):  # Wikipedia answers 429 to bursts: back off (downloads are serialised by the lock)
            try:
                p = fetch.download(SOURCE, api_url(lang, title), name)
                break
            except urllib.error.HTTPError as e:
                if e.code != 429 or k == 5:
                    raise
                time.sleep(5 * 2 ** k)
        page = json.loads(p.read_text(encoding="utf-8"))["query"]["pages"][0]
        assert not page.get("missing"), f"{lang}:{title} does not exist"
        arts[name] = {"lang": lang, "title": title}
        ARTICLES.write_text(json.dumps(dict(sorted(arts.items())), ensure_ascii=False, indent=1), encoding="utf-8")
        return page
    finally:
        fcntl.flock(lock, fcntl.LOCK_UN)


SOURCES = [
    dict(id=SOURCE, title="Wikipedia articles quoted by the journeys",
         publisher="Wikipedia (English and Vietnamese), via the MediaWiki API", homepage="https://www.wikipedia.org/",
         license="CC BY-SA 4.0",
         description="Plain-text extracts and revision ids of the articles the journeys (🎬 Hành trình) quote: the Central "
         "Highlands and coffee production in Vietnam. Each quote is checked against the revision it was taken from.",
         used_for=["Journeys (the Central Highlands)"],
         files=[(api_url(a["lang"], a["title"]), name) for name, a in _articles().items()]),
]
