"""Browser regression suite: re-checks bugs fixed in earlier audit rounds (hash links, Back/Forward, docks, Esc order,
focus return, the timeline, share captions, idle frames, ...). Each check is a short Playwright journey that ends in
one JS assertion; any page error or console error/warning also fails it.

    uv run --with playwright python tools/regress.py             # every check, against http://127.0.0.1:8765/
    uv run --with playwright python tools/regress.py back esc    # only checks whose name contains "back" or "esc"
    REGRESS_BASE=http://127.0.0.1:8766/ uv run --with playwright python tools/regress.py

If nothing answers at REGRESS_BASE, the suite serves web/ itself on a free local port. Needs Playwright's Chromium
(`uv run --with playwright playwright install chromium` once). Takes a few minutes; exits 1 if any check fails.
Not run in CI (CI has no browser).

A check is a dict: name, url (query + hash after the base), vp (w, h), optional phone / reduced / slow (paths served
`delay` s late by a local slow server, default 1.5) / init (a script run before the page's own) /
ready (the load condition, default READY), steps, and expect (a JS expression that must be truthy at the end). Steps:
("wait", ms) ("js", expr) ("key", key) ("click", selector) ("focus", selector) ("until", expr) ("settle",) ("goto", url) ("reload",)
("save", name, expr) (expect reads it as S.name) ("fast",) (stop slowing) ("resize", w, h) ("mouse", x, y)
("download", selector) (file name in window.__dl).
"""
import http.server
import os
import sys
import threading
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

WEB = Path(__file__).resolve().parent.parent / "web"
BASE = os.environ.get("REGRESS_BASE", "http://127.0.0.1:8765/")
WEATHER = "https://lvnzcwjxreamelewdwql.supabase.co/storage/v1/object/public/vnciv-weather/now.json"
WEATHER_FIXTURE = WEB.parent / "tests/fixtures/weather_now.json"
READY = "!!(window.__app && __app.timeline && __app.advisors && !document.getElementById('loading'))"
SETTLED = "!__app.cam.moving && !__app.cam.flight"
CAM = "[__app.cam.x|0, __app.cam.y|0, +__app.cam.scale.toFixed(4)].join()"

# Counts animation frames and lets a check skip the clock ahead, so the one-minute idle pause (app/motion.js IDLE_MS)
# is tested without waiting a minute: window.__rafN counts frames, __skip(ms) moves performance.now() forward.
CLOCK = ("(()=>{const r=requestAnimationFrame.bind(window);window.__rafN=0;window.requestAnimationFrame=cb=>r(t=>{__rafN++;cb(t)});"
         "const pn=performance.now.bind(performance);let off=0;performance.now=()=>pn()+off;window.__skip=ms=>{off+=ms}})()")
FRAMES = "(ms) => new Promise((ok) => { const a = __rafN; setTimeout(() => ok(__rafN - a), ms); })"


def idle(name, url):
    """Ambient motion runs while the page is looked at; with the window unfocused no frames are drawn; focus wakes it."""
    return dict(name=name, url=url, init=CLOCK, steps=[
        ("mouse", 700, 450), ("mouse", 705, 452), ("wait", 2000),
        ("js", f"({FRAMES})(2000).then((n) => window.__A = n)"), ("wait", 2100),
        ("js", "window.dispatchEvent(new Event('blur'))"), ("wait", 1500),
        ("js", f"({FRAMES})(3000).then((n) => window.__I = n)"), ("wait", 3100),
        ("js", "window.dispatchEvent(new Event('focus'))"), ("mouse", 600, 400), ("wait", 300),
        ("js", f"({FRAMES})(2000).then((n) => window.__W = n)"), ("wait", 2100)],
        expect="window.__I <= 1 && window.__A >= 20 && window.__W >= 20 || (console.log('frames', __A, __I, __W), false)")


AT = "'#at=3119,7510,5.05'"
# Map toggles: ON('id') → is that switch on; the default set Anh chose (the "Sinh động / Lively" preset).
ON = "((id) => __app.ui.mapToggles().find((x) => x.id === id)?.on)"
DEFAULT_ON = (f"['roads','rail','hubs','rivers','wonders','places','ambient','trees','homes','seasons','boats','tet','military','traffic',"
              f"'hexlife','daynight','weather','wind','lightning','street','flows-roads','flows-water','flows-ports','land-industry','land-power',"
              f"'land-canopy','land-mist','land-water','people-markets','people-fields','people-commute','people-lamps','people-birds','people-festivals','people-exercise'].map({ON})")
DEFAULT_OFF = (f"['resources','trade','communes','relics','worship','hospitals','universities','markets','beaches','reserves','metro','bridges',"
               f"'peaks','passes','lakes','gates','parks','crafts','battles','festivals','sealevel','growth','npc','atmos-sound','now-aq','now-quakes','now-storms',"
               f"'seasoncal','communes-density','land-farms','h3'].map({ON})")
# The presets of "Show on the map" (app/api.js PRESETS, docs/DATA_CONTRACTS.md): the switches each one turns on, apart
# from military and the Display settings (Effects, sound, day–night, living tiles, palette, language), which a preset
# never touches.
LIVELY = ["roads", "rail", "hubs", "rivers", "wonders", "places", "traffic", "ambient", "trees", "homes", "seasons", "boats", "tet", "weather", "wind", "lightning", "street",
          "flows-roads", "flows-water", "flows-ports", "land-industry", "land-power", "land-canopy", "land-mist", "land-water",
          "people-markets", "people-fields", "people-commute", "people-lamps", "people-birds", "people-festivals", "people-exercise"]
PRESETS = {"clean": ["roads", "rail", "rivers", "places"], "lively": LIVELY,
           "everything": LIVELY + ["peaks", "passes", "lakes", "gates", "parks", "crafts", "festivals", "battles", "relics", "worship", "hospitals",
                                   "universities", "markets", "beaches", "reserves", "metro", "bridges", "communes", "land-farms"]}
ONSET = "__app.ui.mapToggles().filter((x) => x.on && !['motion', 'military', 'daynight', 'hexlife', 'atmos-sound', 'sky'].includes(x.id)).map((x) => x.id).sort().join()"
PRESET_STATE = (f"[{ONSET}, __app.ui.mapPreset(), [...document.querySelectorAll('.ml-preset[aria-pressed=true]')].map((b) => b.dataset.preset).join(),"
                f" {ON}('military'), history.length - window.__h0]")


def preset_steps():
    steps = [("settle",), ("click", "#btn-lenses"), ("wait", 300)]
    for k in ("clean", "everything", "lively"):
        steps += [("js", "window.__h0 = history.length"), ("click", f".ml-preset[data-preset='{k}']"), ("wait", 600), ("js", "__app.hash.flush()"),
                  ("save", k, PRESET_STATE)]
    return steps + [("click", ".ml-row[data-toggle='peaks']"), ("wait", 300),
                    ("save", "custom", "[__app.ui.mapPreset(), !document.querySelector('.ml-custom').hidden, document.querySelectorAll('.ml-preset[aria-pressed=true]').length]")]


PRESET_EXPECT = " && ".join(
    f"S.{k}[0]==={','.join(sorted(v))!r} && S.{k}[1]==='{k}' && S.{k}[2]==='{k}' && S.{k}[3]===false && S.{k}[4]<=1" for k, v in PRESETS.items()
) + " && S.custom.join()===',true,0' || (console.log(JSON.stringify(S)), false)"
# "No visible overlay overlaps" (round 16: the History chips over the list, the year label over ›, the weather badge
# over the clock all slipped through; round 17: the chips are static in the fixed #conditions row, which is what is checked): every visible top-level floating box (each .panel and the named overlays, not
# inside another one) must not overlap another by more than 2 px, except the pairs in ALLOW (a dialog meant to sit
# over a sheet). Transient popups (search results, menus, the tooltip, modals) are left out.
OVERLAP = r"""((allow) => {
  const SEL = ".panel, #topbar, #conditions, #attrib-mini, .toast, #toast, .gd-tip, .gd-try";
  const SKIP = "#search-results, #share-pop, .tb-menu-list, #tooltip, .modal, [aria-modal='true'], .story-pick-bg";
  const vis = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === "none" || cs.visibility === "hidden" || +cs.opacity === 0) return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 2 && r.height > 2 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
  };
  const all = [...document.querySelectorAll(SEL)].filter((el) => !el.closest(SKIP));
  const top = all.filter((el) => !all.some((o) => o !== el && o.contains(el)))
    .filter((el) => el.id === "topbar" || ["fixed", "absolute", "sticky"].includes(getComputedStyle(el).position)).filter(vis);
  const name = (el) => (el.id ? "#" + el.id : "." + [...el.classList].filter((c) => c !== "panel").join("."));
  const ok = (a, b) => allow.some(([x, y]) => (a.matches(x) && b.matches(y)) || (a.matches(y) && b.matches(x)));
  const out = [];
  for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) {
    const a = top[i].getBoundingClientRect(), b = top[j].getBoundingClientRect();
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (w > 2 && h > 2 && !ok(top[i], top[j])) out.push(`${name(top[i])} x ${name(top[j])} (${Math.round(w)}x${Math.round(h)})`);
  }
  return out;
})"""
# (the guide is a tab of the province panel since phase G: nothing floats over a sheet.) Round 17: on desktops up to
# 1180 px the province panel covers a right dock (a story, the borders) instead of leaving ~290 px of map beside both.
OVERLAP_ALLOW = [["#city-panel", ".app-dock-right"]]
OVERLAP_STATES = [  # (name, link, js run after the load)
    ("home", "", None), ("lens", "#lens=density", None), ("year", "#lens=income&year=2019", None),
    ("history", "", "document.querySelector('#turn .tl-hist-btn').click()"), ("province", "#state=HCM", None),
    ("story", "#story=yagi", None), ("story+province", "#state=HN&story=bao2025&step=3", None), ("borders", "", "__app.borders.show(null)"), ("analysis", "", "__app.analysis.open('chart')"),
    ("travel", "#travel=1", None), ("radius", "#measure=radius", None), ("seasons", "", "__app.explore.seasons.open()"), ("npc", "#state=HCM", "__app.npc.open(__app.state.selectedState)"),
    ("pair", "#an=pair&pp=HN,HCM", None), ("split", "#an=split&cmp=poverty~2016", None),
    # round 18: History + a province (the chips ran under the panel), the season calendar / rice card over the panel,
    # the city view's map legend under the chips above 1600 px, the storms card beside the data hub at 150 % zoom
    ("history+province", "#state=HN", "document.querySelector('#turn .tl-hist-btn').click()"),
    ("seasons+province", "#state=HN", "__app.explore.seasons.open()"), ("rice+province", "#lens=density&state=HN", "__app.living.setMonth(8)"),
    ("city", "#city=HN&view=city", None), ("storms+analysis", "#lens=disasters&year=2024", "__app.analysis.open('chart')"),
    # round 20: the city view's map legend under the History card, the merger replay bar under the season calendar and
    # over the minimap (1024 px), the calendar over the minimap and the wrapped year bar beside the data hub + a province
    ("history+city", "", "document.querySelector('#turn .tl-hist-btn').click(); location.hash = 'city=DN&view=city'"),
    ("seasons+merger", "", "__app.explore.seasons.open(); __app.timeline.replay.merger({home: true})"),
    ("hub+province+seasons", "#state=HUE&an=chart", "__app.explore.seasons.open()"),
    # round 21: History opened beside the calendar with the data hub + a province (1024–1440 px: a 26–107 px calendar)
    ("hub+province+seasons+history", "#state=HUE&an=chart", "__app.explore.seasons.open(); document.querySelector('#turn .tl-hist-btn').click()"),
    # round 21 (phone): the fast-forward card under the status chips when they wrap (360 px) and clear of the legend
    ("timelapse", "", "__app.timelapse.start()"),
    # phase I (app/layout.js): History under the chips with a replay bar, the rice card and the checklist in play
    ("history+merger", "", "document.querySelector('#turn .tl-hist-btn').click(); __app.timeline.replay.merger({home: true})"),
    ("rice+history+guide", "#lens=density", "__app.living.setMonth(8); __app.guide.checklist(); document.querySelector('#turn .tl-hist-btn').click()"),
]


def overlaps(w, h):
    steps = []
    # phones: a sheet opened over the province sheet stacks on it on purpose (the season calendar, like a dock; its
    # handle and z-order follow, round 18), and the rice card rides above the sheet's top edge
    # (sheets only where the app is in its phone layout, api.js PHONE_QUERY: a 768-820 px tablet has docks and cards)
    sheets = w <= 700 or (h <= 500 and w <= 1000)
    allow = OVERLAP_ALLOW + ([["#city-panel", ".xp-cal.app-sheet"], ["#city-panel", ".an-dock"], [".xp-cal.app-sheet", ".an-dock"]] if sheets else [])  # and the data hub sheet, the same way
    for name, link, js in OVERLAP_STATES:
        steps += [("goto", link)] + ([("js", js), ("wait", 1500)] if js else [("wait", 800)])
        steps += [("save", name, f"{OVERLAP}({allow!r})")]
    return dict(name=f"no visible overlay overlaps at {w}x{h} (home, lens, year, History, province, story, borders, analysis, travel, guide, pair, split)",
                vp=(w, h), phone=w < 900, steps=steps,
                expect="Object.values(S).every((l) => !l.length) || (console.log(JSON.stringify(Object.fromEntries(Object.entries(S).filter(([, l]) => l.length)))), false)")


CHECKS = [
    # --- layout ---
    dict(name="History card: search and chips stay opaque over the scrolled list, chips one row; the year label clears its buttons",
         vp=(340, 760), phone=True,
         steps=[("click", ".tl-hist-btn"), ("wait", 600), ("js", "document.querySelector('.tl-card').scrollTop = 300"), ("wait", 300)],
         expect="(() => { const c = getComputedStyle(document.querySelector('.tl-hist-ctl')).backgroundColor.match(/[\\d.]+/g).map(Number);"
                " const ch = document.querySelector('.tl-chips').getBoundingClientRect(), r = (s) => document.querySelector('#turn ' + s).getBoundingClientRect();"
                " return (c.length < 4 || c[3] > 0.9) && ch.height < 40 && document.elementFromPoint(ch.left + 30, ch.top + ch.height / 2)?.closest('.tl-chips')"
                " && r('.tl-yr').right <= r('.tl-next').left && r('.tl-prev').right <= r('.tl-yr').left; })()"),
    overlaps(1440, 900),
    overlaps(1024, 700),
    overlaps(1920, 1080),
    overlaps(390, 844),
    overlaps(844, 390),
    overlaps(960, 600),
    overlaps(1280, 720),
    # round 23: tablets in portrait, the data hub and the province panel leave History and the season calendar no room
    overlaps(768, 1024),
    overlaps(820, 1180),
    # --- battery ---
    idle("idle: home stops drawing when the window loses focus and wakes on focus", ""),
    # the system's reduced-motion setting is the Effects default (off, still map); turning Effects on is honoured
    dict(name="reduced motion: Effects start off and still; switching Effects on brings the motion back", url="", reduced=True, init=CLOCK,
         steps=[("wait", 3000), ("save", "off", "__app.ui.mapToggles().find((x) => x.id === 'motion').on"),
                ("js", f"({FRAMES})(2000).then((n) => window.__R0 = n)"), ("wait", 2100),
                ("js", "__app.ui.setMapToggle('motion', true)"), ("wait", 500),
                ("js", f"({FRAMES})(2000).then((n) => window.__R1 = n)"), ("wait", 2100)],
         expect="S.off === false && window.__R0 <= 1 && window.__R1 >= 20 && document.documentElement.classList.contains('no-motion') === false || (console.log(S.off, __R0, __R1), false)"),
    # opened from the address bar the document has no focus yet (hasFocus() false): motion still runs with no input
    dict(name="first load moves with no input even while the address bar holds focus", url="",
         init=CLOCK + ";Document.prototype.hasFocus = () => false",
         steps=[("wait", 3000), ("js", f"({FRAMES})(2000).then((n) => window.__F = n)"), ("wait", 2100)],
         expect="window.__F >= 20 || (console.log('frames', __F), false)"),
    # traffic (planes, ships, trains) is what animates over a lens (on by default)
    idle("idle: a lens stops drawing when unfocused and wakes on focus", "#lens=density&layers=traffic"),
    idle("idle: an advisor stops drawing when unfocused and wakes on focus", "#advisor=land"),
    # round 20: the overlay states (all 0 frames unfocused then; a running timelapse plays on, like a video)
    idle("idle: a story stops drawing when unfocused and wakes on focus", "#story=bao2025&step=3"),
    idle("idle: the borders view stops drawing when unfocused and wakes on focus", "#borders=1976"),
    idle("idle: city view stops drawing when unfocused and wakes on focus", "#city=HN&view=city"),
    # --- map layers in the link ---
    dict(name="empty layers= means the defaults, layers=none turns every layer off", url="#layers=",
         steps=[("settle",), ("save", "empty", f"[{ON}('roads'), location.hash.includes('layers'), __app.state.showResources]"),
                ("goto", "#layers=none"), ("settle",)],
         expect=f"S.empty[0]===true && S.empty[1]===false && S.empty[2]===false && {ON}('roads')===false && location.hash.includes('layers=none')"),
    dict(name="each preset sets exactly its documented set, leaves military alone, one history entry; a switch after it is Custom",
         url="#layers=roads,rail", steps=preset_steps(), expect=PRESET_EXPECT),
    dict(name="collapsed groups: header aria, remembered, and the filter opens a matching collapsed group", url="?lang=en",
         steps=[("settle",), ("click", "#btn-lenses"), ("wait", 300),
                ("save", "a", "[...document.querySelectorAll('.ml-sec')].filter((b) => b.getAttribute('aria-expanded') === 'false').map((b) => b.dataset.group).join()"),
                ("save", "ctl", "[...document.querySelectorAll('.ml-sec')].every((b) => document.getElementById(b.getAttribute('aria-controls'))?.hidden === (b.getAttribute('aria-expanded') === 'false'))"),
                ("click", ".ml-sec[data-group='culture']"), ("click", ".ml-sec[data-group='transport']"), ("key", "Escape"), ("reload",), ("settle",),
                ("click", "#btn-lenses"), ("wait", 300),
                ("save", "b", "['culture','transport'].map((g) => document.querySelector(`.ml-sec[data-group=${g}]`).getAttribute('aria-expanded')).join()"),
                ("js", "(() => { const f = document.querySelector('.bp-filter'); f.value = 'battle'; f.dispatchEvent(new Event('input', {bubbles: true})); })()"),
                ("wait", 300)],
         expect="S.a==='energy,nature,culture,history,everyday,economy,weather,places,military,Environment,now,h3' && S.ctl && S.b==='true,false' "
                "&& document.querySelector('.ml-sec[data-group=history]').getAttribute('aria-expanded')==='true' "
                "&& !!document.querySelector('.ml-row[data-toggle=battles]').getClientRects().length || (console.log(JSON.stringify(S)), false)"),
    dict(name="default layers are the Lively set; a shared layers= link overrides them and round-trips",
         steps=[("settle",), ("save", "def", f"[{DEFAULT_ON}, {DEFAULT_OFF}, location.hash.includes('layers')]"),
                ("goto", "#layers=resources,traffic,daynight"), ("settle",),
                ("save", "link", f"[{ON}('resources'), __app.state.showResources, {ON}('traffic'), {ON}('daynight'), {ON}('roads')]"),
                ("js", "__app.ui.setMapToggle('rail', true)"), ("wait", 600), ("js", "__app.hash.flush()")],
         expect="S.def[0].every(Boolean) && !S.def[1].some(Boolean) && !S.def[2] && S.link.join()==='true,true,true,true,false' "
                "&& new URLSearchParams(location.hash.slice(1)).get('layers').split(',').sort().join()==='daynight,rail,resources,traffic' "
                "|| (console.log(JSON.stringify(S)), false)"),
    # --- at= links ---
    dict(name="back from an advisor restores the at= link and its camera", url=AT.strip("'"),
         steps=[("settle",), ("js", f"window.__c0={CAM}"), ("js", "__app.advisors.open(null)"), ("wait", 2500), ("js", "history.back()"), ("wait", 3000), ("settle",)],
         expect=f"(__app.hash.flush(), location.hash==={AT}) && __app.mode==null && {CAM}===window.__c0"),
    dict(name="esc from an advisor restores the at= link", url=AT.strip("'"),
         steps=[("settle",), ("js", "__app.advisors.open(null)"), ("wait", 2500), ("key", "Escape"), ("wait", 2500), ("settle",)],
         expect=f"(__app.hash.flush(), location.hash==={AT}) && __app.mode==null"),
    dict(name="a link's at= is kept by city view, an advisor and a province", url="#city=HN&view=city&at=3000,2500,1",
         steps=[("wait", 3000), ("settle",), ("save", "cv", "[__app.mode, (__app.hash.flush(), new URLSearchParams(location.hash.slice(1)).get('at'))]"),
                ("goto", "#advisor=economy&at=3000,2500,1"), ("wait", 3000), ("settle",),
                ("save", "adv", "(__app.hash.flush(), new URLSearchParams(location.hash.slice(1)).get('at'))"),
                ("goto", "#state=11&at=3000,2500,1"), ("wait", 2000), ("settle",)],
         expect="S.cv[0]==='city' && S.cv[1]==='3000,2500,1' && S.adv==='3000,2500,1' && (__app.hash.flush(), new URLSearchParams(location.hash.slice(1)).get('at'))==='3000,2500,1'"),
    dict(name="a lens picked inside an advisor survives a reload", url="#advisor=culture",
         steps=[("wait", 2500), ("js", "__app.setLens('poverty')"), ("wait", 1200), ("js", "__app.hash.flush()"), ("reload",), ("wait", 2500)],
         expect="__app.state.lens?.id==='poverty' && __app.advisors.current==='culture' && __app.mode==='advisor'"),
    # --- links and history ---
    dict(name="slow extensions: a deep link keeps view=city and year", url="#lens=density&city=SG&view=city&year=2019",
         slow=["/js/ext/timeline/index.js", "/js/ext/cityView/index.js"], steps=[("wait", 3000)],
         expect="location.hash.includes('view=city') && location.hash.includes('year=2019') && __app.mode==='city' && __app.timeline.year===2019"),
    dict(name="back/forward into an advisor restores the same link",
         steps=[("js", "__app.selectCity('SG')"), ("wait", 1500), ("js", "__app.advisors.open('economy')"), ("wait", 2500),
                ("js", "window.__h0=location.hash"), ("js", "history.back()"), ("wait", 1500), ("js", "history.forward()"), ("wait", 2500)],
         expect="__app.mode==='advisor' && location.hash===window.__h0"),
    dict(name="forest_loss link keeps its year", url="?lang=en#lens=forest_loss&year=2003",
         expect="__app.timeline.year===2003 && location.hash.includes('year=2003') && /Forest loss in 2003/.test(document.getElementById('lens-area').innerText)"),
    # --- docks and framing ---
    dict(name="advisor dock: timeline beside the dock, esc returns to the exact home camera",
         steps=[("settle",), ("js", f"window.__c0={CAM}"), ("js", "location.hash='#advisor=economy'"), ("wait", 2500),
                ("js", "window.__pill=document.getElementById('turn').getBoundingClientRect().left>=document.querySelector('.adv-dock').getBoundingClientRect().right"),
                ("key", "Escape"), ("wait", 1000), ("settle",)],
         expect=f"window.__pill && __app.mode==null && {CAM}===window.__c0"),
    # --- keyboard, Esc order, focus ---
    dict(name="timeline slider keys move the year (no snap back to now)", url="?lang=en",
         steps=[("focus", ".tl-range"), ("key", "ArrowLeft"), ("js", "window.__y1=__app.timeline.year"), ("key", "Home")],
         expect="window.__y1===+document.querySelector('.tl-range').max-1 && __app.timeline.year===+document.querySelector('.tl-range').min && document.querySelector('.tl-label').textContent===document.querySelector('.tl-range').min"),
    dict(name="coffee dialog blocks map keys; esc closes it before the panel and returns focus", url="#city=SG",
         steps=[("click", "#btn-coffee"), ("click", ".coffee-lead"), ("key", "l"), ("key", "?"), ("key", "Escape")],
         expect="document.querySelector('.coffee-modal').hidden && document.getElementById('help').hidden && !document.getElementById('city-panel').hidden && __app.state.lens==null && document.activeElement.id==='btn-coffee'"),
    dict(name="map panel: a layer switch keeps focus after space; esc returns focus to the Map button",
         steps=[("focus", "#btn-lenses"), ("key", "Enter"), ("js", "document.querySelector('#lens-picker .ml-row').focus()"), ("key", "ArrowDown"), ("key", "Space"),
                ("js", "window.__f=document.activeElement.classList.contains('ml-row')"), ("key", "Escape")],
         expect="window.__f===true && document.getElementById('lens-picker').hidden && document.activeElement.id==='btn-lenses'"),
    dict(name="Esc closes only the topmost layer: hex card then province; season calendar then the Map panel",
         url="#state=HCM", steps=[
             ("settle",), ("js", "__app.hexlife.open(__app.w.raw.owner.findIndex((o, i) => o === __app.state.selectedState && !__app.w.water[i]))"),
             ("wait", 800), ("save", "card0", "!document.querySelector('.hl-card').hidden"), ("key", "Escape"),
             ("save", "a", "[document.querySelector('.hl-card').hidden, __app.state.selectedState != null]"), ("key", "Escape"),
             ("save", "b", "__app.state.selectedState"),
             ("click", "#btn-lenses"), ("click", ".ml-row[data-toggle=seasoncal]"), ("wait", 800),
             ("save", "c0", "[__app.explore.seasons.on, __app.lensDock.pickerOpen]"), ("key", "Escape"),
             ("save", "c", "[__app.explore.seasons.on, __app.lensDock.pickerOpen]"), ("key", "Escape")],
         expect="S.card0 && S.a.join()==='true,true' && S.b==null && S.c0.join()==='true,true' && S.c.join()==='false,true' "
                "&& !__app.lensDock.pickerOpen || (console.log(JSON.stringify(S)), false)"),
    # round 23: the Map panel opened over the season calendar ran under it (z 11 < 16; its right column unclickable)
    dict(name="Map panel: above the season calendar opened before it, under the one opened from it", vp=(1229, 691),
         steps=[("settle",), ("js", "__app.explore.seasons.open()"), ("wait", 600), ("click", "#btn-lenses"), ("wait", 400),
                ("save", "a", "(() => { const r = document.querySelector('.xp-cal').getBoundingClientRect(); return !!document.elementFromPoint(r.left + 40, r.top + 80)?.closest('#lens-picker'); })()"),
                ("key", "Escape"), ("key", "Escape"), ("click", "#btn-lenses"), ("wait", 300), ("click", ".ml-row[data-toggle=seasoncal]"), ("wait", 700),
                ("save", "b", "(() => { const r = document.querySelector('.xp-cal').getBoundingClientRect(); return !!document.elementFromPoint(r.left + 40, r.top + 80)?.closest('.xp-cal'); })()")],
         expect="S.a && S.b || (console.log(JSON.stringify(S)), false)"),
    dict(name="esc order: history card first, then the city", url="#city=HN",
         steps=[("click", ".tl-hist-btn"), ("click", ".tl-hist-item >> nth=3"), ("key", "Escape"),
                ("js", "window.__a=document.querySelector('.tl-card').hidden && __app.state.selectedCity?.id==='HN'"), ("key", "Escape")],
         expect="window.__a && __app.state.selectedCity===null"),
    dict(name="city view esc keeps at= and returns focus to its button", url="#city=HN",
         steps=[("settle",), ("js", "window.__at=new URLSearchParams(location.hash.slice(1)).get('at')"), ("click", ".cv-open"),
                ("until", "__app.mode==='city'"), ("wait", 1200), ("key", "Escape"), ("wait", 1500)],
         expect="__app.mode===null && document.activeElement.classList.contains('cv-open') && __app.state.selectedCity?.id==='HN' && !location.hash.includes('view=city') && new URLSearchParams(location.hash.slice(1)).get('at')===window.__at"),
    dict(name="focus returns to each top-bar control after enter then esc", url="?lang=en",
         steps=[s for sel in ["#btn-help", "#btn-pedia", "#btn-coffee", "#btn-tour", "#btn-lenses"]
                for s in [("focus", sel), ("key", "Enter"), ("wait", 450), ("key", "Escape"), ("wait", 250),
                          ("js", f"if (!(document.activeElement===document.querySelector('{sel}') && __app.mode===null)) (window.__lost ||= []).push('{sel}')")]]
               # Share and Advisors sit in the "More ▾" menu: Enter on the item, then Esc, returns focus to the More button
               + [s for sel in ["#btn-share", "#btn-analysis"]
                  for s in [("focus", "#btn-more"), ("key", "Enter"), ("focus", sel), ("key", "Enter"), ("wait", 450), ("key", "Escape"), ("wait", 250),
                            ("js", f"if (!(document.activeElement.id==='btn-more' && __app.mode===null)) (window.__lost ||= []).push('{sel}')")]],
         expect="!window.__lost"),
    dict(name="timeline twin buttons: focus moves to prev when next reaches now", url="?lang=en",
         steps=[("click", ".tl-prev"), ("focus", ".tl-next"), ("key", "Enter")],
         expect="__app.timeline.year===null && document.activeElement.classList.contains('tl-prev')"),
    dict(name="play from 2025 stops at now without wrapping or extra history", url="#lens=income",
         steps=[("js", "__app.timeline.setYear(2025)"), ("wait", 400), ("click", ".tl-play"),
                ("until", "__app.timeline.year===null && document.querySelector('.tl-play').getAttribute('aria-pressed')==='false'"), ("wait", 2600)],
         expect="__app.timeline.year===null && location.hash==='#lens=income' && history.length<=5"),
    dict(name="play from now back to now leaves no entry that Back steps through unchanged", url="#lens=income",
         steps=[("wait", 800), ("save", "i", "navigation.currentEntry.index"), ("click", ".tl-play"), ("wait", 26000),  # 2010 → now: 17 years × 1.2 s + the merger replay
                ("until", "__app.timeline.year===null && document.querySelector('.tl-play').getAttribute('aria-pressed')==='false'"), ("wait", 1500)],
         expect="navigation.currentEntry.index===S.i && location.hash==='#lens=income' || (console.log('entry', navigation.currentEntry.index, S.i), false)"),
    dict(name="back walks lens, city, city view in order",
         steps=[s for js in ["__app.setLens('income')", "__app.selectCity('HN')", "__app.setMode('city',{id:'HN'})", "__app.setMode(null)"]
                for s in [("js", js), ("wait", 1200)]]
               + [s for _ in range(4) for s in [("js", "history.back()"), ("wait", 1200),
                  ("js", "(window.__seq ||= []).push(`${__app.mode}/${__app.state.selectedCity?.id??null}/${__app.state.lens?.id??null}`)")]],
         expect="window.__seq.join(' ')==='city/HN/income null/HN/income null/null/income null/null/null'"),
    dict(name="language switch keeps lens, city and year", url="?lang=vi#lens=income&city=SG&year=2021",
         steps=[("click", "#btn-lang"), ("wait", 1500), ("until", READY), ("wait", 1500)],
         expect="document.documentElement.lang==='en' && __app.state.lens?.id==='income' && __app.state.selectedCity?.id==='SG' && __app.timeline.year===2021 && !window.__i18nMissing?.size"),
    dict(name="rotating a phone refits the untouched camera like a fresh load", url="", vp=(390, 844), phone=True,
         steps=[("resize", 844, 390), ("save", "rot", "[__app.cam.scale, __app.cam.x, __app.cam.y, location.hash]"), ("goto", "")],
         expect="S.rot[3]==='' && [__app.cam.scale, __app.cam.x, __app.cam.y].every((v, i) => Math.abs(v - S.rot[i]) <= 1e-6 * Math.max(1, Math.abs(v)))"),
    dict(name="city view deep link frames the metro even when its extension loads late", url="#city=HN&view=city",
         slow=["/js/ext/cityView/index.js"], steps=[("wait", 2500), ("settle",), ("save", "slow", "[__app.mode, location.hash]"), ("fast",),
                                                    ("goto", "#city=HN&view=city"), ("wait", 1000), ("settle",)],
         expect="S.slow[0]==='city' && S.slow[1]===location.hash"),
    dict(name="advisor deep link frames the nation even when its extension loads late", url="#advisor=economy",
         slow=["/js/ext/advisors/index.js"], steps=[("wait", 2500), ("settle",), ("save", "slow", f"[__app.mode, {CAM}]"), ("fast",),
                                                   ("goto", "#advisor=economy"), ("wait", 1000), ("settle",)],
         expect=f"S.slow[0]==='advisor' && S.slow[1]==={CAM}"),
    # --- the lens-loading window (lenses_index.json still downloading) ---
    dict(name="while lenses load: almanac and report are clean, a pasted lens link waits and then applies",
         slow=["/data/lenses_index.json"], delay=8, ready="!!window.__app", steps=[
             ("save", "early", "__app.data.lenses.lenses.length"), ("click", "#btn-pedia"), ("click", '#pedia-nav button[data-page="Lenses"]'),
             ("save", "pedia", "/\\(\\)|undefined|NaN/.test(document.getElementById('pedia-body').innerText)"), ("key", "Escape"),
             ("click", '[data-report="population"]'), ("save", "report", "!!document.querySelector('#yield-report .yr-lens')"), ("key", "Escape"),
             ("js", "location.hash='#lens=poverty&city=26'"), ("wait", 1500), ("save", "hash", "location.hash.includes('lens=poverty')"),
             ("until", "__app.data.lenses.lenses.length>0"), ("wait", 1000)],
         expect="S.early===0 && !S.pedia && !S.report && S.hash && __app.state.lens?.id==='poverty' && __app.state.selectedCity?.id==='26' && !document.getElementById('legend').hidden"),
    # --- timeline marks ---
    dict(name="while a lens's values load: the link keeps the lens, then it applies; a lens picked meanwhile wins",
         url="#lens=poverty", slow=["/data/lens/poverty.json", "/data/lens/gini.json"], delay=4, ready="!!window.__app", steps=[
             ("wait", 500), ("save", "early", "[__app.state.lens?.id ?? null, location.hash.includes('lens=poverty')]"),
             ("until", "__app.state.lens?.id==='poverty'"), ("js", "__app.setLens('gini')"), ("js", "__app.setLens('density')"), ("wait", 5500)],
         expect="S.early[1] && __app.state.lens?.id==='density' && location.hash.includes('lens=density') && !document.getElementById('legend').hidden"),
    dict(name="storm year: the data hub stays clickable on a phone", url="#lens=disasters&year=2017", vp=(390, 844), phone=True,
         steps=[("click", "#btn-more-b"), ("click", "#btn-analysis"), ("wait", 1500)], expect="__app.analysis.view!=null"),
    dict(name="storm year: timeline mark stays clickable on desktop", url="#lens=disasters&year=2017",
         steps=[("click", ".tl-mark"), ("wait", 800)], expect="location.hash.includes('lens=disasters')"),
    # --- share ---
    dict(name="share image file name and saved caption", url="?lang=en#state=HCM&lens=density",
         steps=[("wait", 1500), ("click", "#btn-more"), ("click", "#btn-share"), ("download", "#share-pop [data-act=image]")],
         expect="window.__dl==='vietnam-density-tp-ho-chi-minh.png' && document.querySelector('.sp-status').textContent.includes(window.__dl)"),
    # --- the data hub (phase G: "Dữ liệu & so sánh") ---
    dict(name="data hub: old story=pair / story=split links open the hub's tabs and are rewritten as an=",
         url="#story=pair&pp=DNA,HCM", steps=[("until", "__app.analysis?.view==='pair'"), ("wait", 900),
             ("save", "pair", "[__app.mode, location.hash.includes('an=pair'), location.hash.includes('pp=DNA%2CHCM') || location.hash.includes('pp=DNA,HCM'), location.hash.includes('story=')]"),
             ("goto", "#story=split&cmp=poverty~2016"), ("until", "__app.analysis?.view==='split'"), ("wait", 900)],
         expect="S.pair.join()==='analysis,true,true,false' && __app.analysis.split.on && __app.analysis.split.right.year===2016 "
                "&& location.hash.includes('an=split') && !location.hash.includes('story=') || (console.log(JSON.stringify(S), location.hash), false)"),
    dict(name="data hub: no compare entries left in the story picker, the Map panel or the legend; one legend link",
         url="#lens=density", steps=[("settle",), ("click", "#btn-story"), ("wait", 300),
             ("save", "pick", "document.querySelectorAll('.story-ch[data-go]').length"), ("key", "Escape")],
         expect="S.pick===0 && !__app.ui.mapToggles().some((x) => ['split','tableview'].includes(x.id)) "
                "&& document.querySelectorAll('#legend .an-lg').length===1 && !document.querySelector('#legend .tv-open')"),
    dict(name="data hub: Table view is a sortable table in the rank tab; never on Terrain",
         url="?lang=en#lens=density", steps=[("settle",), ("save", "terrain", "(__app.setLens(null), __app.tableView.open())"), ("wait", 600),
             ("save", "t0", "__app.mode"), ("js", "__app.setLens('density')"), ("js", "__app.tableView.open()"), ("until", "!!document.querySelector('.an-rt')"),
             ("click", ".an-rt [data-sort=name]"), ("wait", 300)],
         expect="S.t0 !== 'analysis' && __app.analysis.view==='rank' && document.querySelectorAll('.an-rt tbody tr').length===34 "
                "&& document.querySelector('.an-rt th[aria-sort]').getAttribute('aria-sort')==='ascending' && location.hash.includes('tb=1') "
                "|| (console.log(JSON.stringify(S)), false)"),
    dict(name="province panel tabs: Figures, Charts, Compare with… (pre-filled), Ask the guide (no figures repeated)",
         url="?lang=en#state=DNA", steps=[("wait", 1200), ("save", "tabs", "[...document.querySelectorAll('#city-panel .cp-tab')].map((b) => b.dataset.tab).join()"),
             ("click", "#city-panel .cp-tab[data-tab=ask]"), ("until", "!!document.querySelector('#city-panel .npc-line')"),
             ("save", "ask", "[document.querySelector('#city-panel .cp-section').getClientRects().length, /\\d/.test([...document.querySelectorAll('#city-panel .npc-line')].map((l) => l.textContent).join(' '))]"),
             ("key", "Escape"), ("wait", 300),
             ("save", "esc", "[!document.getElementById('city-panel').hidden, document.querySelector('#city-panel .cp-tab[data-tab=data]').getAttribute('aria-pressed')]"),
             ("click", "#city-panel .cp-tab[data-tab=compare]"), ("until", "__app.analysis?.view==='pair'")],
         expect="S.tabs==='data,chart,compare,ask' && S.ask.join()==='0,false' && S.esc.join()==='true,true' && location.hash.includes('pp=DNA') || (console.log(JSON.stringify(S)), false)"),
    dict(name="Share & download: link, image, video, embed, data; no video item in the More menu", url="?lang=en",
         steps=[("settle",), ("click", "#btn-more"), ("click", "#btn-share"), ("wait", 300)],
         expect="!document.getElementById('btn-video') && [...document.querySelectorAll('#share-pop .sp-item')].map((b) => b.dataset.act || b.className.split(' ')[1]).join()==='copy,image,vd-share,embed,an-share' "
                "&& document.querySelector('#btn-share .lbl').textContent==='Share & download'"),
    # --- phase G: one "Đo & phạm vi" tool, grouped More menu, fly-alongs in their stories ---
    dict(name="measure & range: one menu item, three tabs in the right dock, the radius centre carries to travel, esc closes and returns focus",
         url="#state=HN", steps=[("settle",), ("click", "#btn-more"), ("click", "#btn-measure"), ("wait", 500),
                ("save", "m", "[__app.mode, !!document.querySelector('.app-dock-right.xp-dock .xp-tabs [aria-selected=true][data-tab=measure]')]"),
                ("js", "__app.explore.radius({centre: [__app.cam.x, __app.cam.y]})"), ("wait", 400), ("click", ".xp-tabb[data-tab=travel]"), ("wait", 2500),
                ("save", "t", "[__app.mode, __app.travel.state.start != null, document.activeElement.dataset.tab]"),
                ("key", "Escape"), ("wait", 500)],
         expect="S.m.join()==='measure,true' && S.t.join()==='travel,true,travel' && __app.mode===null && document.querySelector('.app-dock-right').hidden "
                "&& document.activeElement.id==='btn-more' && !document.getElementById('btn-radius') && !document.getElementById('btn-travel') "
                "&& [...document.querySelectorAll('#tb-menu-list .tbm-g')].map((g) => g.dataset.section).join()==='data,map,share,app' || (console.log(JSON.stringify(S)), false)"),
    dict(name="fly-alongs: the railway story's last step flies the route; fly= links still work; no fly section in the Story picker",
         url="#story=railway&step=99", steps=[("wait", 1500), ("click", ".story-fly"), ("wait", 1200), ("save", "a", "[__app.explore.flyer.active, __app.mode]"),
                ("key", "Escape"), ("goto", "#fly=mekong"), ("wait", 2500), ("save", "b", "__app.explore.flyer.active"),
                ("key", "Escape"), ("js", "__app.story.openPicker()"), ("wait", 300)],
         expect="S.a.join()==='rail_ns,' && S.b==='mekong' && !document.querySelector('.story-ch[data-fly]') || (console.log(JSON.stringify(S)), false)"),
    dict(name="season calendar ends above the lens legend at the bottom right (no dock), below it beside the data hub",
         url="#lens=density", steps=[("settle",), ("until", "!!__app.explore?.seasons && !!__app.analysis"), ("js", "__app.explore.seasons.open()"), ("wait", 1200),
             ("save", "home", "(() => { const c = document.querySelector('.xp-cal').getBoundingClientRect(), l = document.getElementById('legend').getBoundingClientRect(); return c.bottom <= l.top; })()"),
             ("js", "__app.analysis.open('rank')"), ("wait", 1500)],
         expect="S.home && document.querySelector('.xp-cal').getBoundingClientRect().top >= document.getElementById('legend').getBoundingClientRect().bottom || (console.log(JSON.stringify(S)), false)"),
    dict(name="Back to the default layers does not pop up the rice card (only the reader's switch does)",
         steps=[("settle",), ("js", "location.hash='#layers=none'"), ("wait", 1200), ("js", "history.back()"), ("wait", 1500),
                ("save", "back", "[__app.living.on.seasons, document.querySelector('.lv-card').hidden]")],
         expect="S.back.join()==='true,true' || (console.log(JSON.stringify(S)), false)"),
    dict(name="season calendar: a button row, not a switch; its month drives the rice layer (one stepper)",
         steps=[("click", "#btn-lenses"), ("wait", 300), ("js", "document.querySelector('.ml-sec[data-group=living][aria-expanded=false]')?.click()"),
                ("save", "row", "document.querySelector('[data-toggle=seasoncal]')?.getAttribute('role')"),
                ("click", "[data-toggle=seasoncal]"), ("wait", 1500), ("click", ".xp-cal .xp-nm"), ("wait", 300),
                ("save", "m", "[__app.living.month(), __app.explore.seasons.month[1], !!document.querySelector('.lv-card .lv-next, .lv-card .lv-prev')]")],
         expect="S.row!=='switch' && S.m[0]===S.m[1] && S.m[2]===false && !__app.explore.seasons.panel.hidden || (console.log(JSON.stringify(S)), false)"),
    # --- role-play (G1) ---
    dict(name="game: a game= link resumes the player's own scene (no teleport); Back closes the card, then leaves to the atlas the link showed",
         url="#at=4588,7227,2&game=hn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden && __game.cityId === 'hn'"),
                ("save", "h", "location.hash"), ("js", "history.back()"), ("wait", 600), ("save", "card", "!!document.querySelector('.gm') && document.querySelector('.gm-card').hidden"),
                ("js", "history.back()"), ("wait", 1200), ("save", "out", "[!!document.querySelector('.gm'), location.hash.includes('game=')]")],
         expect="/game=hn/.test(S.h) && S.card === true && S.out.join() === 'false,false' || (console.log(JSON.stringify(S)), false)"),
    dict(name="game: a first visit asks for the character before any city, then opens the home province centre (Nghệ An → Vinh)",
         steps=[("js", "localStorage.removeItem('vnciv-game')"), ("until", "__app.game"), ("js", "__app.game.open()"), ("until", "document.querySelector('.gm-dialog input[name=name]')"),
                ("save", "w0", "!!__game.world"), ("js", "const f = document.querySelector('.gm-form'); f.name.value = 'Lan'; f.home.value = 'NAN'; f.requestSubmit()"),
                ("until", "__game.world && __game.cityId && document.querySelector('.gm-loading').hidden"), ("save", "c", "__game.cityId"), ("js", "__game.exit()"), ("wait", 800)],
         expect="S.w0 === false && S.c === 'vinh' && !document.querySelector('.gm') || (console.log(JSON.stringify(S)), false)"),
    dict(name="game: no teleport: a link to another scene keeps the player where they were and names the trip; no Change city button",
         url="#game=dn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn', pos: {city: 'hn', x: -125, y: -137, yaw: 1}}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden"), ("wait", 1500),
                ("save", "c", "[__game.cityId, Math.round(__game.px), Math.round(__game.py)]"), ("save", "note", "document.querySelector('.gm-toast').innerText"),
                ("save", "btn", "!!document.querySelector('.gm [data-act=city]')"), ("js", "__game.exit()"), ("wait", 800)],
         expect="S.c[0] === 'hn' && Math.abs(S.c[1] + 125) < 3 && Math.abs(S.c[2] + 137) < 3 && /Đà Nẵng/.test(S.note) && S.btn === false || (console.log(JSON.stringify(S)), false)"),
    dict(name="game: no frames while the window is unfocused, frames again on focus; walking 4 s never ends inside a building",
         url="#game=hn", init=CLOCK + ";localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden"), ("wait", 1000),
                ("js", "window.dispatchEvent(new Event('blur'))"), ("wait", 500), ("js", f"({FRAMES})(2000).then((n) => window.__I = n)"), ("wait", 2100),
                ("js", "window.dispatchEvent(new Event('focus'))"), ("wait", 300), ("js", f"({FRAMES})(1500).then((n) => window.__W = n)"), ("wait", 1600),
                ("js", "__game.keys.add('f'); __game.kick()"), ("wait", 4000), ("js", "__game.keys.clear()"), ("save", "wall", "!__game.world.block.hit(__game.px, __game.py, 0.39)")],
         expect="window.__I <= 1 && window.__W >= 2 && S.wall || (console.log(__I, __W, S.wall), false)"),  # software GL: a few frames a second
    # --- panels ---
    dict(name="deep-linked province panel (phone) has the ethnic section", url="?lang=en#state=LCA", vp=(390, 844), phone=True,
         expect="!!document.querySelector('#city-panel .soc-ethnic') && /Kinh/.test(document.querySelector('#city-panel .soc-ethnic').innerText)"),
]


def serve_if_needed():
    global BASE
    try:
        urllib.request.urlopen(BASE, timeout=2)
        return
    except OSError:
        pass
    BASE = slow_base()  # with nothing slowed it is a plain static server
    print("serving web/ at", BASE)


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 256  # the default 5 resets connections when the page asks for its ~100 modules at once
    daemon_threads = True


class SlowHandler(http.server.SimpleHTTPRequestHandler):
    """Serves web/, answering paths that end with one of SLOW's keys that many seconds late (in its own thread, so the
    page and the checks keep running meanwhile: a slow network for one file)."""
    SLOW = {}

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(WEB), **kw)

    def log_message(self, *a):
        pass

    def do_GET(self):
        path = self.path.split("?")[0]
        delay = max((d for k, d in self.SLOW.items() if path.endswith(k)), default=0)
        if delay:
            time.sleep(delay)
        super().do_GET()


_slow_base = None


def slow_base():
    global _slow_base
    if not _slow_base:
        # with byte ranges (pipeline serve's handler): the detailed grid and the role-play scenes read PMTiles archives
        sys.path.insert(0, str(WEB.parent))
        from pipeline.__main__ import _range_handler
        handler = type("SlowRangeHandler", (SlowHandler, _range_handler()), {})
        srv = Server(("127.0.0.1", 0), handler)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        _slow_base = f"http://127.0.0.1:{srv.server_address[1]}/"
    return _slow_base


def run(browser, c):
    w, h = c.get("vp", (1440, 900))
    opts = dict(viewport={"width": w, "height": h}, bypass_csp=True)
    if c.get("phone"):
        opts.update(has_touch=True, is_mobile=True, device_scale_factor=3)
    if c.get("reduced"):
        opts["reduced_motion"] = "reduce"
    ctx = browser.new_context(**opts, accept_downloads=True)
    # The weather layer is on by default: serve the GFS fixture instead of the live bucket (deterministic, offline-safe).
    ctx.route(WEATHER, lambda r: r.fulfill(path=str(WEATHER_FIXTURE), headers={"Access-Control-Allow-Origin": "*", "Content-Type": "application/json"}))
    saved = {}
    try:
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
        # (Chromium's software GL prints "GL Driver Message … GPU stall due to ReadPixels" for any WebGL page it
        # composites headless: a driver performance note, not a page error)
        pg.on("console", lambda m: errs.append(f"console {m.type}: {m.text}") if m.type in ("error", "warning") and "GL Driver Message" not in m.text else None)
        base = BASE
        if c.get("slow"):
            SlowHandler.SLOW = {k: c.get("delay", 1.5) for k in c["slow"]}
            base = slow_base()
        if c.get("init"):
            pg.add_init_script(c["init"])

        def goto(u):
            pg.goto(base + u)
            pg.wait_for_function(c.get("ready", READY), timeout=60000)
            pg.wait_for_timeout(1500)

        goto(c.get("url", ""))
        for step in c.get("steps", []):
            kind, arg = step[0], (step[1] if len(step) > 1 else None)
            if kind == "wait":
                pg.wait_for_timeout(arg)
            elif kind == "js":
                pg.evaluate(arg)
            elif kind == "key":
                pg.keyboard.press(arg)
                pg.wait_for_timeout(250)
            elif kind == "click":
                pg.click(arg)
                pg.wait_for_timeout(250)
            elif kind == "focus":
                pg.focus(arg)
            elif kind == "until":
                pg.wait_for_function(arg, timeout=15000)
            elif kind == "settle":
                pg.wait_for_function(SETTLED, timeout=15000)
                pg.wait_for_timeout(900)
            elif kind == "goto":  # a real load, even when only the hash differs
                pg.goto("about:blank")
                goto(arg)
            elif kind == "save":  # ("save", name, expr): keep a value across reloads; expect sees it as S.name
                saved[arg] = pg.evaluate(step[2])
            elif kind == "fast":  # stop slowing the extension files (for a reference load)
                SlowHandler.SLOW = {}
            elif kind == "reload":
                pg.reload()
                pg.wait_for_function(READY, timeout=60000)
                pg.wait_for_timeout(1500)
            elif kind == "mouse":  # ("mouse", x, y): move the real pointer
                pg.mouse.move(arg, step[2])
                pg.wait_for_timeout(100)
            elif kind == "resize":
                pg.set_viewport_size({"width": arg, "height": step[2]})
                pg.wait_for_timeout(1500)
            elif kind == "download":  # click a selector that downloads a file; its name goes to window.__dl
                with pg.expect_download() as d:
                    pg.click(arg)
                pg.evaluate("(f) => { window.__dl = f; }", d.value.suggested_filename)
            else:
                raise ValueError(f"unknown step {kind}")
        ok = pg.evaluate(f"(S) => ({c['expect']})", saved)
        if not ok:
            return f"expect false: {c['expect'][:160]}" + (f"\n     saved: {saved}" if saved else "")
        if errs:
            return "console: " + " | ".join(errs[:3])
        return None
    finally:
        ctx.close()


def main():
    sys.path.insert(0, str(WEB.parent))
    from pipeline.build import pack
    pack.ensure()  # the page loads lenses_index.json + lens/<id>.json, made from lenses.json
    serve_if_needed()
    sel = [a.lower() for a in sys.argv[1:]]
    todo = [c for c in CHECKS if not sel or any(s in c["name"].lower() for s in sel)]
    fails = []
    t0 = time.time()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for c in todo:
            t = time.time()
            try:
                err = run(browser, c)
            except Exception as e:  # a timeout or a selector that no longer exists
                err = f"{type(e).__name__}: {str(e).splitlines()[0][:200]}"
            if err:
                fails.append(c["name"])
            print(f"{'FAIL' if err else 'PASS'} {c['name']} ({time.time() - t:.1f}s)" + (f"\n     {err}" if err else ""))
        browser.close()
    print(f"\n{len(todo) - len(fails)}/{len(todo)} passed in {time.time() - t0:.0f}s" + (f"; failed: {', '.join(fails)}" if fails else ""))
    sys.exit(1 if fails or not todo else 0)


if __name__ == "__main__":
    main()
