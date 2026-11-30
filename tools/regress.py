"""Browser regression suite: re-checks bugs fixed in earlier audit rounds (hash links, Back/Forward, docks, Esc order,
focus return, the journeys, share captions, idle frames, ...). Each check is a short Playwright journey that ends in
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
("download", selector) (file name in window.__dl). Or name, cmd ([script, args…]): a tool run as `python script BASE
args…` that fails the check with a non-zero exit (the phone heap budget, tools/perf_heap.py).
"""
import http.server
import json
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
READY = "!!(window.__app && __app.journeys && __app.analysis && __app.advisors && !document.getElementById('loading'))"
SETTLED = "!__app.cam.moving && !__app.cam.flight"
CAM = "[__app.cam.x|0, __app.cam.y|0, +__app.cam.scale.toFixed(4)].join()"

# Counts animation frames and lets a check skip the clock ahead, so the one-minute idle pause (app/motion.js IDLE_MS)
# is tested without waiting a minute: window.__rafN counts frames, __skip(ms) moves performance.now() forward.
CLOCK = ("(()=>{const r=requestAnimationFrame.bind(window);window.__rafN=0;window.requestAnimationFrame=cb=>r(t=>{__rafN++;cb(t)});"
         "const pn=performance.now.bind(performance);let off=0;performance.now=()=>pn()+off;window.__skip=ms=>{off+=ms}})()")
FRAMES = "(ms) => new Promise((ok) => { const a = __rafN; setTimeout(() => ok(__rafN - a), ms); })"

FEET = ("(() => { const G = __game, W = G.world, v = new G.me.position.constructor(), d = []; W.scene.updateMatrixWorld(true);"
        " const roots = new Set([G.me]); W.scene.traverse((o) => { if (o.isSkinnedMesh) { let r = o; while (r.parent && !r.parent.isScene) r = r.parent; roots.add(r); } });"
        " for (const r of roots) { if (r.userData?.seated) continue; r.getWorldPosition(v); d.push(v.y - W.surface(v.x, -v.z)); }"
        " return { n: d.length, bad: d.filter((x) => x < -0.03 || x > 0.1).length, min: Math.min(...d), max: Math.max(...d) }; })()")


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
# "Show on the map" is items (app/mapitems.js, owner 2026-11-30): one switch per item drives its members. The presets
# by item (from the owner's spec, not from the code under test); military and the Display settings are never touched.
CLEAN = ["places", "wonders", "roads", "rail", "rivers"]
# Sinh động is life only (owner, 2026-11-30, round 2): the live feeds (weather figures, air, storms and quakes, fires) are
# the "Lúc này" chip's, never a preset's; dense dashed routes (Transport flows) and the crop icons are Toàn cảnh's.
LIVELY = CLEAN + ["traffic", "boats", "people", "animals", "food", "architecture", "crops", "urban"]
EVERYTHING = LIVELY + ["today", "plants", "flows", "relics", "religion", "markets", "festivals", "crafts", "nature", "bridges", "hubs", "gates", "energy", "parks",
                       "hospitals", "universities", "lighthouses", "communes"]
PRESETS = {"clean": CLEAN, "lively": LIVELY, "everything": EVERYTHING}
# the layer items that are on (any member on), and the layer members that are off inside an item that is on
ONSET = ("__app.ui.mapItems().filter((x) => x.on && !['analysis', 'display', 'live'].includes(x.tier) && x.id !== 'military').map((x) => x.id).sort().join()"
         " + '|' + __app.ui.mapToggles().filter((x) => !x.on && __app.ui.mapItems().find((i) => i.id === x.item)?.on && !['analysis', 'display', 'live'].includes(x.tier)).map((x) => x.id).join()")
PRESET_STATE = (f"[{ONSET}, __app.ui.mapPreset(), [...document.querySelectorAll('.ml-preset[aria-pressed=true]')].map((b) => b.dataset.preset).join(),"
                f" {ON}('military'), history.length - window.__h0]")


def preset_steps():
    steps = [("settle",), ("click", "#btn-lenses"), ("wait", 300)]
    for k in ("clean", "everything", "lively"):
        steps += [("js", "window.__h0 = history.length"), ("click", f".ml-preset[data-preset='{k}']"), ("wait", 600), ("js", "__app.hash.flush()"),
                  ("save", k, PRESET_STATE)]
    return steps + [("click", ".ml-row[data-toggle='nature']"), ("wait", 300),
                    ("save", "custom", "[__app.ui.mapPreset(), !document.querySelector('.ml-custom').hidden, document.querySelectorAll('.ml-preset[aria-pressed=true]').length]")]


PRESET_EXPECT = " && ".join(
    f"S.{k}[0]==={','.join(sorted(v)) + '|'!r} && S.{k}[1]==='{k}' && S.{k}[2]==='{k}' && S.{k}[3]===false && S.{k}[4]<=1" for k, v in PRESETS.items()
) + " && S.custom.join()===',true,0' || (console.log(JSON.stringify(S)), false)"
# "One feature, one opener" (Anh, 2026-11-30): every visible control that opens a feature carries data-opens="<feature>";
# no value may be on two visible elements at once (the phone row's 🎬 🎮 🔍 ⋯ and the ⋯ menu's 📊 are the top bar's
# controls in the phone layout: only one of each pair is ever visible). GONE: the second openers removed that day.
GONE = ("#yields, [data-report], .cp-share, [data-share], .an-share, .an-open, .an-lg, .help-open, .wc-tour, .cv-hub, "
        "#city-panel [data-pedia], .tl-story, .tl-borders, .npc-story, .lv-cal, .tlx-vid, .yr-advisor, .gm-go, [data-x=acct], button.gm-pmap, button.gm-jr, "
        ".jr-end [data-act=video], .jr-end [data-act=cal], .ml-row[data-toggle=lang]")
ONE_OPENER = r"""(() => {
  const vis = (el) => {
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === "none" || cs.visibility === "hidden" || +cs.opacity === 0) return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
  };
  const n = {};
  for (const el of document.querySelectorAll("[data-opens]")) if (vis(el)) (n[el.dataset.opens] ||= []).push(el.id || el.className);
  const dup = Object.entries(n).filter(([, l]) => l.length > 1).map(([k, l]) => `${k}: ${l.join(" + ")}`);
  const gone = [...document.querySelectorAll(%r)].map((el) => el.id || el.className);
  return [...dup, ...gone.map((g) => "removed opener back: " + g)];
})()""" % GONE
ONE_STATES = [("rest", []), ("more", [("click", "#btn-more"), ("wait", 300)]), ("map", [("key", "Escape"), ("click", "#btn-lenses"), ("wait", 400)]),
              ("data", [("key", "Escape"), ("click", "#btn-data"), ("until", "__app.mode==='analysis'"), ("wait", 600)]),
              ("share", [("key", "Escape"), ("click", "#btn-more"), ("click", "#btn-share"), ("wait", 300)]),
              ("help", [("key", "Escape"), ("click", "#btn-more"), ("click", "#btn-help"), ("wait", 300)]),
              ("notebook", [("key", "Escape"), ("click", "#btn-more"), ("click", "#btn-notebook"), ("until", "!!document.querySelector('.nb-root')"), ("wait", 300), ("key", "Escape"), ("wait", 300)]),
              ("province", [("key", "Escape"), ("key", "Escape"), ("js", "location.hash='#state=DNA'"), ("wait", 1500)]),
              ("city", [("js", "location.hash='#city=HN'"), ("wait", 1500)])]


def one_opener_steps(phone=False):
    steps = [("settle",)]
    for name, st in ONE_STATES:
        for x in st:
            if phone and x[0] == "click" and x[1] in ("#btn-more", "#btn-data"):
                steps += [("click", "#btn-more-b")] + ([("click", "#btn-data-m")] if x[1] == "#btn-data" else [])
            else:
                steps.append(x)
        steps.append(("save", name, ONE_OPENER))
    return steps


ONE_EXPECT = "Object.values(S).every((l) => !l.length) || (console.log(JSON.stringify(S)), false)"
# "No visible overlay overlaps" (round 16: the History chips over the list, the year label over ›, the weather badge
# over the clock all slipped through; round 17: the chips are static in the fixed #conditions row, which is what is checked): every visible top-level floating box (each .panel and the named overlays, not
# inside another one) must not overlap another by more than 2 px, except the pairs in ALLOW (a dialog meant to sit
# over a sheet). Transient popups (search results, menus, the tooltip, modals) are left out.
OVERLAP = r"""((allow) => {
  const SEL = ".panel, #topbar, #conditions, #attrib-mini, .toast, #toast, .gd-tip, .gd-try";
  const SKIP = "#search-results, #share-pop, .tb-menu-list, #tooltip, .modal, [aria-modal='true'], .jr-lib-bg";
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
# phase W: opens a species card once wildlife.json is in (the switch on in the link loads it)
WILD_CARD = ("(async () => { for (let i = 0; i < 60 && !__app.wildlife?.data; i++) await new Promise((r) => setTimeout(r, 50)); "
             "__app.wildlife.card.openSpecies(__app.wildlife.data.species[0], 'tram_chim'); })()")
OVERLAP_STATES = [  # (name, link, js run after the load)
    ("home", "", None), ("lens", "#lens=density", None), ("province", "#state=HCM", None),
    # phase J: the journeys (a story chapter, a province under it, the flight)
    ("journey", "#journey=tet&js=2", None), ("journey+province", "#state=HN&journey=mekong&js=3", None), ("journey fly", "#journey=fly&js=3", None),
    ("analysis", "", "__app.analysis.open('chart')"),
    ("data", "#an=nation&st=gold", None), ("sources", "#an=sources&pg=lenses", None), ("seasons", "#an=when", None), ("npc", "#state=HCM", "__app.npc.open(__app.state.selectedState)"),
    ("pair", "#an=pair&pp=HN,HCM", None), ("split", "#an=split&cmp=poverty~2016", None),
    # round 18: the season calendar / rice card over the panel, the city view's map legend under the chips above 1600 px,
    # the Typhoons legend beside the data hub at 150 % zoom
    ("seasons+province", "#state=HN&an=when", None), ("rice+province", "#lens=density&state=HN", "__app.living.setMonth(8)"),
    ("city", "#city=HN&view=city", None), ("storms+analysis", "#lens=disasters", "__app.analysis.open('chart')"),
    # round 21: the calendar with the data hub + a province (1024–1440 px: a 26–107 px calendar)
    ("hub+province+seasons", "#state=HUE&an=when", None),
    # phase I (app/layout.js): the rice card and the checklist in play
    ("rice+guide", "#lens=density", "__app.living.setMonth(8); __app.guide.checklist()"),
    # P1 (ext/home): "Hôm nay ở quê bạn", the later visits' one card, in the checklist's slot (bl)
    ("home today+rice", "#lens=density", "localStorage.setItem('vnciv-home', JSON.stringify({p: 'LCA', asked: 1})); __app.homeToday.show(); __app.living.setMonth(8)"),
    # phase W: a species card (top-left slot) with a province open and the season calendar
    ("wildlife card+province+seasons", "#state=HN&layers=wildlife&an=when", WILD_CARD),
]


def sweep(name, frames, expect, vp=(1440, 900)):
    """A seamless-map check (tools/sweep2d.py's probe, web/dev/sweep.js): renders each frame {x, y, s} (map units, css px
    per unit) and records what was drawn; `expect` sees them as F[0], F[1], … (and G(f): the largest upright terrain
    stamp of frame f, css px)."""
    frames_js = json.dumps(frames)
    return dict(name=f"sweep: {name}", vp=vp,
                steps=[("js", f"import('./dev/sweep.js').then(async (m) => {{ const F = []; for (const o of {frames_js}) F.push(await m.frame(o)); window.__SW = F; }})"),
                       ("until", "!!window.__SW", 120000)],
                expect=f"((F) => {{ const G = (f) => Math.max(0, ...Object.entries(f.biggest || {{}}).filter(([k]) => /^step:40:/.test(k) && !/:(coffee|cracks|ice|marsh|meadow|pasture|pond|suburbGround|suburbBuild)$/.test(k)).map(([, v]) => v));"
                       f" return ({expect}) || (console.log(JSON.stringify(F.map((f) => ({{cam: f.cam, err: f.error, seams: f.seams?.length, flat: f.holes?.flat, labels: f.overlaps?.labels.length, big: f.biggest, ms: f.staticMs}})))), false); }})(window.__SW)")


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
    return dict(name=f"no visible overlay overlaps at {w}x{h} (home, lens, province, journeys, data hub, guide, pair, split)",
                vp=(w, h), phone=w < 900, steps=steps,
                expect="Object.values(S).every((l) => !l.length) || (console.log(JSON.stringify(Object.fromEntries(Object.entries(S).filter(([, l]) => l.length)))), false)")


CHECKS = [
    # --- layout ---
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
    idle("idle: wildlife (close, migrating flocks) stops drawing when unfocused and wakes on focus", "#layers=wildlife&at=4480,1940,3"),
    idle("idle: the streets' shared traffic (world core, Hà Nội close up) stops drawing when unfocused and wakes on focus", "#at=4131.5,1511,1000"),
    dict(name="world core: inside a scene square at street zoom the city art fades under the veil (smoothly by zoom) and the real streets and shared traffic show",
         url="#at=4131.5,1511,1000",
         steps=[("until", "__app.streets?.scenes.get('hn')?.state === 2 && Math.max(__app.streets.shown, __app.twofive?.shown ?? 0) > 100"),  # (past the sim's catch-up, when one placeholder counts)
                ("js", "import('./js/ext/world/index.js').then((m) => { window.__V = [100, 110, 140, 170, 1000].map(m.veilAlpha); })"), ("wait", 500)],
         expect="__app.staticLayers().find((l) => l.id === 'streets').z > 60 && __V[0] === 0 && __V[1] === 0 && __V[2] > 0 && __V[2] < 1 "
                "&& __V[3] === 1 && __V[4] === 1 && Math.max(__app.streets.shown, __app.twofive?.shown ?? 0) > 100 || (console.log(JSON.stringify(window.__V), __app.streets?.shown), false)"),  # (the 2.5D layer, ext/twofive, draws the shared traffic where it runs)
    # the world's invariants (web/js/core/rules.js) through the 2D probe (web/dev/probe2d.js) at the sweep's zooms (tools/
    # sweep2d.py L2–L5) over coasts, islets, a highway and Hà Nội's square, at the evening rush: no land vehicle off the
    # roads drawn at that zoom, no land figure or terrain stamp over the sea (owner 2026-11-30: cars through fields, trees
    # in the sea, Nam Du's trees), and a varied traffic, not a two-colour conveyor (catalog kinds only, gaps and platoons);
    # no baked figure blown up into a blurred block (a food stall at icon size between Mỹ Hào and Hải Phòng)
    dict(name="rules 2D: land vehicles on drawn roads, nothing land-based over the sea, a varied catalog mix in platoons",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T10:30:00Z')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y, s] of [[4164.9, 1777.2, 1.6], [4763.7, 1553.1, 1], [4763.7, 1553.1, 3.2], "
                       "[4797.7, 7449.5, 10], [3309.4, 7819.4, 3.2], [4190, 7878.4, 2], [4131, 1511, 40]]) R.push(await m.check({ x, y, s, ms: 900 })); window.__RU = R; })"),
                ("until", "!!window.__RU", 240000)],
         expect="__RU.every((r) => r.offRoad === 0 && r.overSea === 0 && r.stampsOverSea === 0 && r.blurred === 0 && r.unexpected.length === 0) && __RU[0].kinds >= 15 && __RU[0].headwayCv > 0.5 && __RU[5].kinds >= 10"
                " || (console.log(JSON.stringify(__RU.map((r) => ({ Rpx: r.Rpx, off: r.offRoad, sea: r.overSea, st: r.stampsOverSea, k: r.kinds, cv: r.headwayCv, u: r.unexpected, bl: r.blurred, at: [...r.offRoadAt, ...r.overSeaAt, ...r.stampsOverSeaAt].slice(0, 3) })))), false)"),
    # figures follow the zoom frame by frame (core/rules.js scaleContinuity through web/dev/probe2d.js zoomCheck): a wheel
    # zoom and a two-finger pinch, each figure followed from frame to frame at the 2.5D seam (the size every layer hands
    # it), on the baked sprites and on the models (?twofive=1: forced on the headless software renderer); no size that
    # steps while the zoom rests (owner 2026-11-30: figures kept their size through a pinch and snapped at its end); a
    # trackpad stream (small deltas, momentum, stop) over the cached map's symbol-scale stamps (icons, trees past
    # GROW_RPX), which no longer grow with the scaled bitmap and shrink back at the settle (main.js drawSymbols)
    *[dict(name=f"rules 2D: figure sizes follow a {how} zoom continuously ({path})", url=url, vp=vp, phone=phone,
           steps=[("js", f"import('./dev/probe2d.js').then(async (m) => {{ const R = []; for (const s of {zs}) R.push(await m.zoomCheck({{ x: 4131, y: 1511, s, how: '{how}' }})); window.__ZC = R; }})"),
                  ("until", "!!window.__ZC", 120000)],
           expect=f"__ZC.every((r) => r.nBad === 0 && r.followed > 1000 && r.s1 > r.s0 * 1.3) && __ZC.at(-1).symbols >= {nsym} || (console.log(JSON.stringify(__ZC.map((r) => ({{ f: r.followed, sym: r.symbols, n: r.nBad, s: [r.s0, r.s1], bad: r.bad }})))), false)")
      for how, path, url, vp, phone, zs, nsym in [("wheel", "baked sprites", "", (1440, 900), False, [0.9, 3], 0), ("pinch", "baked sprites, phone", "", (390, 844), True, [0.9, 3], 0),
                                                  ("wheel", "models", "?twofive=1", (1440, 900), False, [0.9, 3], 0),
                                                  ("trackpad", "the cached map's icons and upright art", "", (1440, 900), False, [3, 10], 50)]],
    # a Mac trackpad pinch (ctrlKey wheel events at ~60 Hz): every kind of figure stays drawn through it, as many as the
    # same view shows at rest (owner 2026-11-30: the buffalo vanished while pinching and came back on release; core/rules.js
    # countKept by catalog domain), and sizes stay continuous; the gesture and its views at rest under one held clock
    # (probe2d.js zoomCheck: else platoons driving in and out of view meanwhile read as vehicles lost, 1 run in 3)
    dict(name="rules 2D: figures stay drawn through a Mac trackpad pinch (no buffalo vanishing until release)",
         steps=[("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y, s] of [[4250, 1700, 2.6], [4131, 1511, 3]]) R.push(await m.zoomCheck({ x, y, s, how: 'macpinch' })); window.__MP = R; })"),
                ("until", "!!window.__MP", 180000)],
         expect="__MP.every((r) => r.lostShare <= 0.1 && r.nBad === 0 && r.s1 > r.s0 * 1.3) || (console.log(JSON.stringify(__MP.map((r) => ({ share: r.lostShare, n: r.nBad, still: r.still, lost: r.lost })))), false)"),
    # one size law for every figure (core/scale.js = the catalog's scale.symbol_px_by_zoom): people, animals and road
    # vehicles are drawn at css px per true metre that grows with the zoom (owner: a buffalo kept one size at every zoom)
    # free figures on the law; movers on a carrier (vehicles on their lanes, boats on their rivers) fitted to it and
    # never wider than 0.8 of it (core/rules.js vehicleFitsLane, core/scale.js carrierFit)
    dict(name="rules 2D: every figure layer is on the catalog's size law (free figures), every mover fits its carrier (vehicles, boats)",
         steps=[("js", "__app.ui.setMapToggle?.('wildlife', true); import('./dev/probe2d.js').then(async (m) => { window.__SL = [...await m.sizeLaw({ x: 4250, y: 1700, zooms: [1, 2.6, 4, 10] }),"
                       " ...await m.sizeLaw({ x: 4480, y: 1940, zooms: [3, 8] }), ...await m.sizeLaw({ x: 4131, y: 1511, zooms: [12, 40] })]; })"),
                ("until", "!!window.__SL", 180000)],
         expect="__SL.every((r) => !r.error && r.n > 50 && r.offFit === 0 && r.overLane === 0 && Object.values(r.layers).every(([a, b]) => a > 0.98 && b < 1.02)) && ['people', 'hexlife', 'wildlife', 'regions'].every((l) => __SL.some((r) => r.layers[l])) && __SL.some((r) => r.bound > 100)"
                " && __SL.slice(0, 4).every((r, i) => !i || r.want > __SL[i - 1].want) || (console.log(JSON.stringify(__SL)), false)"),
    # seamless map (tools/sweep2d.py): the scene square's veil and streets fade out (no box edge), terrain stamps and
    # close-zoom animals stop growing past hex radius 90 px, the shallows round Hoàng Sa and the shelf have no hex outline,
    # the national view has no label on a label, and the country-zoom render stays fast (it was 1.6 s: a dangling else)
    sweep("the closest zooms over Hà Nội's scene square: no straight seams, no stamp or animal bigger than its zoom calls for",
          [dict(x=4131, y=1511, s=40), dict(x=4131, y=1511, s=12), dict(x=4339.2, y=602.2, s=10)],
          "F.every((f) => !f.error && f.seams.length === 0 && G(f) <= 220 && (f.biggest.hexlife ?? 0) <= 96)"),
    sweep("Hoàng Sa and the shelf: no hex outline round the islands, no blank blocks on the shelf and coast (fewer than 6 flat 24 px blocks; open sea far out may be flat between wave marks); the world's edge fades",
          [dict(x=7608, y=3571, s=3.2), dict(x=7109, y=2934, s=0.3), dict(x=4056.6, y=7751.2, s=0.3)],
          "F.every((f) => !f.error && f.seams.length === 0) && F.slice(1).every((f) => f.holes.flat < 6)"),
    sweep("the national view: no label on another label; the country zoom renders the static map well under a second",
          [dict(x=5921.4, y=4500, s=0.0907), dict(x=4056.6, y=3416.2, s=0.3)],
          "F.every((f) => !f.error) && F[0].overlaps.labels.length === 0 && F[1].staticMs < 600"),
    sweep("icons of different layers never sit on each other (the shared declutter, app/declutter.js)",
          [dict(x=4056.6, y=1248.8, s=0.3), dict(x=4131, y=1511, s=3.2), dict(x=4550, y=7199, s=3.2)],
          "F.every((f) => !f.error) && F.reduce((n, f) => n + f.overlaps.markers.length, 0) <= 6"),
    sweep("Hoàng Sa's islets are drawn from their OpenStreetMap outlines (islands2d), not as hex pills",
          [dict(x=7560, y=3702, s=3.2)],
          "!F[0].error && F[0].seams.length === 0 && (__app.islands2d?.count ?? 0) > 1000"),
    # progressive static paint on a phone (main.js renderStaticSoon / pan prefetch, render/map.js glyph and city steps,
    # STATIC_DPR 2): a fast drag over the region zoom never blocks the main thread for long (origin/main: ~340 ms)
    dict(name="phone: a drag at region zoom never blocks the main thread for long (progressive static paint)", vp=(390, 844), phone=True,
         url="#at=4131,1511,25",
         steps=[("wait", 4000),
                ("js", "(async () => { const cam = __app.cam, lt = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) lt.push(e.duration); }).observe({ type: 'longtask' });"
                       " const raf = () => new Promise((r) => requestAnimationFrame(r)); for (let k = 0; k < 24; k++) { cam.x += 50 / cam.scale; __app.requestDraw(); await raf(); await raf(); }"
                       " await new Promise((r) => setTimeout(r, 1500)); window.__LT = Math.max(0, ...lt); })()"),
                ("until", "window.__LT != null", 30000)],
         expect="window.__LT < 200 || (console.log('longest task', __LT), false)"),
    idle("idle: an advisor stops drawing when unfocused and wakes on focus", "#advisor=land"),
    # round 20: the overlay states (all 0 frames unfocused then)
    idle("idle: a journey stops drawing when unfocused and wakes on focus", "#journey=tet&js=3"),
    idle("idle: the flight over Vietnam stops drawing when unfocused and wakes on focus", "#journey=fly"),
    # phase J: old links open the journeys and are rewritten (story=… step=…, tour=1); the present (Anh 2026-11-30): a
    # removed history journey's link (story=, journey=), borders=… and year=… open the map at now, the key dropped, no error
    dict(name="journeys: old story / tour links open the journey and are rewritten; removed history links (story=, journey=, borders=, year=) open the map at now",
         url="#story=rice&step=2", steps=[("until", "__app.journeys?.current?.id==='rice'"), ("wait", 900),
             ("save", "s", "[__app.journeys.shot, location.hash.includes('journey=rice'), location.hash.includes('story=')]"),
             ("goto", "#tour=1"), ("until", "__app.journeys?.current?.id==='fly'"), ("wait", 900),
             ("save", "t", "[location.hash.includes('journey=fly'), location.hash.includes('tour=')]"),
             ("goto", "#lens=income&story=yagi&step=2&borders=1976&year=2019"), ("wait", 2500),
             ("save", "gone", "[__app.mode, __app.journeys.current, __app.state.lens?.id, location.hash]"),
             ("goto", "#journey=bao2025&js=3"), ("wait", 2500)],
         expect="S.s.join()==='1,true,false' && S.t.join()==='true,false' && S.gone[0]===null && S.gone[1]===null && S.gone[2]==='income' "
                "&& S.gone[3]==='#lens=income' && __app.mode===null && !/journey=|js=/.test(location.hash) && !document.querySelector('#turn') "
                "|| (console.log(JSON.stringify(S), location.hash), false)"),
    dict(name="journeys: the library filters by category and search; Esc closes the journey, puts the theme back, focus returns",
         url="#lens=density", steps=[("settle",), ("click", "#btn-journeys"), ("wait", 400), ("click", ".jr-cat[data-cat=occasion]"),
             ("save", "cat", "[...document.querySelectorAll('.jr-card-btn')].map((b) => b.dataset.j).sort().join()"),
             ("save", "cats", "[...document.querySelectorAll('.jr-cat')].map((b) => b.dataset.cat).join()"),
             ("js", "const q = document.querySelector('.jr-q'); q.value = 'me kong'; q.dispatchEvent(new Event('input'))"),
             ("click", ".jr-cat[data-cat='']"), ("save", "q", "[...document.querySelectorAll('.jr-card-btn')].map((b) => b.dataset.j).join()"),
             ("click", ".jr-card-btn[data-j=mekong]"), ("until", "__app.journeys.current?.id==='mekong'"), ("wait", 1500),
             ("save", "on", "[__app.mode, __app.state.lens?.id ?? '']"), ("key", "Escape"), ("wait", 600)],
         expect="S.cat==='rice,tet' && S.cats===',fly,occasion' && S.q==='mekong' && S.on.join()==='story,' && __app.mode===null && __app.state.lens?.id==='density' "
                "&& document.activeElement?.id==='btn-journeys' && !location.hash.includes('journey=') || (console.log(JSON.stringify(S)), false)"),
    idle("idle: city view stops drawing when unfocused and wakes on focus", "#city=HN&view=city"),
    # --- map layers in the link ---
    dict(name="empty layers= means the defaults, layers=none turns every layer off", url="#layers=",
         steps=[("settle",), ("save", "empty", f"[{ON}('roads'), location.hash.includes('layers'), __app.state.showResources]"),
                ("goto", "#layers=none"), ("settle",)],
         expect=f"S.empty[0]===true && S.empty[1]===false && S.empty[2]===false && {ON}('roads')===false && location.hash.includes('layers=none')"),
    dict(name="each preset sets exactly its documented set, leaves military alone, one history entry; a switch after it is Custom",
         url="#layers=roads,rail", steps=preset_steps(), expect=PRESET_EXPECT),
    dict(name="collapsed groups: the four sections, header aria, remembered, and the filter opens a matching collapsed group", url="?lang=en",
         steps=[("settle",), ("click", "#btn-lenses"), ("wait", 300),
                ("save", "a", "[...document.querySelectorAll('.ml-sec')].map((b) => b.dataset.group + ':' + b.getAttribute('aria-expanded')).join()"),
                ("save", "ctl", "[...document.querySelectorAll('.ml-sec')].every((b) => document.getElementById(b.getAttribute('aria-controls'))?.hidden === (b.getAttribute('aria-expanded') === 'false'))"),
                ("save", "n", "[document.querySelectorAll('#lens-picker .ml-row, #lens-picker .ml-radio').length, document.querySelectorAll('#lens-picker [data-overlay]').length]"),
                ("click", ".ml-sec[data-group='places']"), ("key", "Escape"), ("reload",), ("settle",),
                ("click", "#btn-lenses"), ("wait", 300),
                ("save", "b", "['places','infra'].map((g) => document.querySelector(`.ml-sec[data-group=${g}]`).getAttribute('aria-expanded')).join()"),
                ("js", "(() => { const f = document.querySelector('.bp-filter'); f.value = 'battle'; f.dispatchEvent(new Event('input', {bubbles: true})); })()"),
                ("wait", 300)],
         expect="S.a==='now:true,places:true,infra:true,display:true' && S.ctl && S.n[0]<=40 && S.n[1]>=8 && S.b==='false,true' "
                "&& document.querySelector('.ml-sec[data-group=places]').getAttribute('aria-expanded')==='true' "
                "&& !!document.querySelector('.ml-row[data-toggle=relics]').getClientRects().length || (console.log(JSON.stringify(S)), false)"),
    dict(name="default layers are the Lively set; every switch has a tier; a shared layers= link (old ids too) overrides them and round-trips",
         steps=[("settle",), ("save", "def", f"[{ONSET}, __app.ui.mapPreset(), location.hash.includes('layers'), {ON}('military'), "
                                          "__app.ui.mapToggles().filter((x) => !['clean','lively','everything','analysis','display','live'].includes(x.tier)).map((x) => x.id).join(), "
                                          "__app.ui.mapItems().filter((x) => !['analysis','live'].includes(x.tier)).length, "
                                          "__app.ui.mapToggles().filter((x) => x.tier === 'live' && x.on).map((x) => x.id).join()]"),
                ("js", "__app.ui.applyPreset('everything')"), ("wait", 300),
                ("save", "all", "__app.ui.mapToggles().filter((x) => !x.on && !['analysis','display','live'].includes(x.tier) && x.id !== 'military').map((x) => x.id).join() + '|' + __app.ui.mapToggles().filter((x) => x.tier === 'live' && x.on).map((x) => x.id).join()"),
                ("goto", "#layers=resources,traffic,daynight"), ("settle",),
                ("save", "link", f"[{ON}('resources'), __app.state.showResources, {ON}('land-power'), {ON}('traffic'), {ON}('street'), {ON}('daynight'), {ON}('roads')]"),
                ("js", "__app.ui.setMapToggle('rail', true)"), ("wait", 600), ("js", "__app.hash.flush()")],
         expect=f"S.def[0]==={','.join(sorted(LIVELY)) + '|'!r} && S.def[1]==='lively' && !S.def[2] && S.def[3]===true && S.def[4]==='' && S.def[5]<=40 && S.def[6]==='' && S.all==='|' "
                "&& S.link.join()==='true,true,true,true,true,true,false' "
                "&& new URLSearchParams(location.hash.slice(1)).get('layers').split(',').sort().join()==='daynight,energy,rail,traffic' "
                "|| (console.log(JSON.stringify(S)), false)"),
    # --- "Lúc này": the one home of the live feeds (owner, 2026-11-30, round 2) ---
    dict(name="Lúc này: the live feeds' only opener (its switches, not the panel's or search's; no preset turns one on); an old layers=weather link opens the weather figures",
         url="?lang=en",
         steps=[("settle",), ("click", ".now-badge .cond-btn"), ("wait", 300),
                ("save", "sw", "[...document.querySelectorAll('.now-badge .now-t')].map((b) => b.dataset.item + '=' + b.getAttribute('aria-pressed')).join()"),
                ("click", ".now-t[data-item='air']"), ("wait", 600),
                ("save", "air", f"[{ON}('now-aq'), document.querySelector('.now-badge .now-n').textContent, document.querySelector('.now-t[data-item=air]').getAttribute('aria-pressed')]"),
                ("key", "Escape"), ("js", "__app.ui.applyPreset('everything')"), ("click", "#btn-lenses"), ("wait", 400),
                ("save", "panel", f"[[...document.querySelectorAll('#lens-picker .ml-row')].filter((r) => ['weather','air','hazards','fires'].includes(r.dataset.toggle)).length, "
                                  f"{ON}('now-aq'), {ON}('wind'), {ON}('weather-figures'), {ON}('nature-fires')]"),
                ("key", "Escape"), ("goto", "?lang=en#layers=weather,roads"), ("settle",),
                ("save", "link", f"[{ON}('weather-figures'), {ON}('wind'), {ON}('lightning'), {ON}('now-aq')]")],
         expect="S.sw==='weather=false,air=false,hazards=false,fires=false' && S.air.join()==='true,1,true' "
                "&& S.panel.join()==='0,true,false,false,false' && S.link.join()==='true,true,true,false' || (console.log(JSON.stringify(S)), false)"),
    dict(name="Lúc này: a strong quake now shows its alert and its mark with the switch off, in every preset",
         feeds={"quakes.json": lambda now: {"schema": 1, "generated": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now - 600)), "events": [
             {"id": "t1", "lat": 21.3, "lon": 105.1, "mag": 5.6, "depth": 10, "place": "Test, Vietnam", "time": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now - 7200))},
             {"id": "t2", "lat": 15.0, "lon": 108.0, "mag": 3.1, "depth": 10, "place": "Small, Vietnam", "time": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now - 7200))}]}},
         url="?lang=en",
         steps=[("settle",), ("until", "!document.querySelector('.now-alert').hidden", 15000), ("js", "__app.ui.applyPreset('clean')"), ("wait", 500),
                ("save", "a", f"[document.querySelector('.now-alert').innerText, {ON}('now-quakes'), __app.ui.mapPreset()]")],
         expect="/Strong earthquake M 5.6/.test(S.a[0]) && !/3.1/.test(S.a[0]) && S.a[1]===false && S.a[2]==='clean' || (console.log(JSON.stringify(S)), false)"),
    dict(name="city banners follow the preset: the name (Gọn), the name and one figure (Sinh động), every figure (Toàn cảnh); the 29 former seats name only, no (tỉnh cũ)",
         steps=[("settle",), ("save", "d", "[__app.state.mapDetail]"),
                ("js", "__app.ui.applyPreset('clean')"), ("wait", 300), ("js", "window.__d0 = __app.state.mapDetail"),
                ("js", "__app.ui.applyPreset('everything')"), ("wait", 300), ("js", "window.__d2 = __app.state.mapDetail"),
                ("save", "f", "[__app.state.bannerNameOnly.size, __app.state.cities.filter((c) => /former|tỉnh cũ/.test(c.name)).length]")],
         expect="S.d[0]===1 && window.__d0===0 && window.__d2===2 && S.f.join()==='29,0' || (console.log(JSON.stringify(S), __d0, __d2), false)"),
    dict(name="data overlays are themes: one at a time with the lenses, a legend with resolution and year, not layer rows",
         steps=[("settle",), ("click", "#btn-lenses"), ("wait", 300), ("click", "[data-overlay='commune_density']"), ("wait", 800),
                ("save", "ov", f"[{ON}('communes-density'), __app.state.lens?.id ?? null, document.querySelector('#legend .lg-year')?.textContent || '', "
                               "!!document.querySelector('#lens-picker .ml-row[data-toggle=\"communes-density\"]')]"),
                ("js", "__app.setLens('income')"), ("wait", 1500)],
         expect=f"S.ov[0]===true && S.ov[1]===null && /2025/.test(S.ov[2]) && S.ov[3]===false && {ON}('communes-density')===false && __app.state.lens?.id==='income' "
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
    dict(name="slow extensions: a deep link keeps view=city (an old year= is dropped)", url="#lens=density&city=SG&view=city&year=2019",
         slow=["/js/ext/explore/index.js", "/js/ext/cityView/index.js"], steps=[("wait", 3000)],
         expect="location.hash.includes('view=city') && !location.hash.includes('year=') && __app.mode==='city'"),
    dict(name="back/forward into an advisor restores the same link",
         steps=[("js", "__app.selectCity('SG')"), ("wait", 1500), ("js", "__app.advisors.open('economy')"), ("wait", 2500),
                ("js", "window.__h0=location.hash"), ("js", "history.back()"), ("wait", 1500), ("js", "history.forward()"), ("wait", 2500)],
         expect="__app.mode==='advisor' && location.hash===window.__h0"),
    dict(name="an old forest_loss link with a year shows the lens as published (2001–2025), the year dropped", url="?lang=en#lens=forest_loss&year=2003",
         expect="__app.state.lens?.id==='forest_loss' && !location.hash.includes('year=') && !/Forest loss in 2003/.test(document.getElementById('lens-area').innerText)"),
    # --- docks and framing ---
    dict(name="advisor dock: the Map button beside the dock, esc returns to the exact home camera",
         steps=[("settle",), ("js", f"window.__c0={CAM}"), ("js", "location.hash='#advisor=economy'"), ("wait", 2500),
                ("js", "window.__pill=document.getElementById('lens-dock').getBoundingClientRect().left>=document.querySelector('.adv-dock').getBoundingClientRect().right"),
                ("key", "Escape"), ("wait", 1000), ("settle",)],
         expect=f"window.__pill && __app.mode==null && {CAM}===window.__c0"),
    # --- keyboard, Esc order, focus ---
    dict(name="coffee dialog blocks map keys; esc closes it before the panel and returns focus", url="#city=SG",
         steps=[("click", "#btn-more"), ("click", "#btn-coffee"), ("click", ".coffee-lead"), ("key", "l"), ("key", "?"), ("key", "Escape")],
         expect="document.querySelector('.coffee-modal').hidden && document.getElementById('help').hidden && !document.getElementById('city-panel').hidden && __app.state.lens==null && document.activeElement.id==='btn-more'"),
    dict(name="map panel: a layer switch keeps focus after space; esc returns focus to the Map button",
         steps=[("focus", "#btn-lenses"), ("key", "Enter"), ("js", "document.querySelector('#lens-picker .ml-row').focus()"), ("key", "ArrowDown"), ("key", "Space"),
                ("js", "window.__f=document.activeElement.classList.contains('ml-row')"), ("key", "Escape")],
         expect="window.__f===true && document.getElementById('lens-picker').hidden && document.activeElement.id==='btn-lenses'"),
    dict(name="Esc closes only the topmost layer: hex card then province; the season calendar's tab (the data hub) then nothing else",
         url="#state=HCM", steps=[
             ("settle",), ("js", "__app.hexlife.open(__app.w.raw.owner.findIndex((o, i) => o === __app.state.selectedState && !__app.w.water[i]))"),
             ("wait", 800), ("save", "card0", "!document.querySelector('.hl-card').hidden"), ("key", "Escape"),
             ("save", "a", "[document.querySelector('.hl-card').hidden, __app.state.selectedState != null]"), ("key", "Escape"),
             ("save", "b", "__app.state.selectedState"),
             ("js", "__app.explore.seasons.open()"), ("until", "__app.analysis.view === 'when'"), ("wait", 500),
             ("save", "c0", "__app.explore.seasons.on"), ("key", "Escape"), ("wait", 300), ("save", "c", "__app.explore.seasons.on")],
         expect="S.card0 && S.a.join()==='true,true' && S.b==null && S.c0===true && S.c===false || (console.log(JSON.stringify(S)), false)"),
    dict(name="city view esc keeps at= and returns focus to its button", url="#city=HN",
         steps=[("settle",), ("js", "window.__at=new URLSearchParams(location.hash.slice(1)).get('at')"), ("click", ".cv-open"),
                ("until", "__app.mode==='city'"), ("wait", 1200), ("key", "Escape"), ("wait", 1500)],
         expect="__app.mode===null && document.activeElement.classList.contains('cv-open') && __app.state.selectedCity?.id==='HN' && !location.hash.includes('view=city') && new URLSearchParams(location.hash.slice(1)).get('at')===window.__at"),
    dict(name="focus returns to each top-bar control after enter then esc", url="?lang=en",
         steps=[s for sel in ["#btn-data", "#btn-lenses"]
                for s in [("focus", sel), ("key", "Enter"), ("wait", 900), ("key", "Escape"), ("wait", 250),
                          ("js", f"if (!(document.activeElement===document.querySelector('{sel}') && __app.mode===null)) (window.__lost ||= []).push('{sel}')")]]
               # Share, Help and the author sit in the ⋯ menu: Enter on the item, then Esc, returns focus to the ⋯ button
               + [s for sel in ["#btn-share", "#btn-help", "#btn-coffee"]
                  for s in [("focus", "#btn-more"), ("key", "Enter"), ("focus", sel), ("key", "Enter"), ("wait", 450), ("key", "Escape"), ("wait", 250),
                            ("js", f"if (!(document.activeElement.id==='btn-more' && __app.mode===null)) (window.__lost ||= []).push('{sel}')")]],
         expect="!window.__lost"),
    dict(name="back walks lens, city, city view in order",
         steps=[s for js in ["__app.setLens('income')", "__app.selectCity('HN')", "__app.setMode('city',{id:'HN'})", "__app.setMode(null)"]
                for s in [("js", js), ("wait", 1200)]]
               + [s for _ in range(4) for s in [("js", "history.back()"), ("wait", 1200),
                  ("js", "(window.__seq ||= []).push(`${__app.mode}/${__app.state.selectedCity?.id??null}/${__app.state.lens?.id??null}`)")]],
         expect="window.__seq.join(' ')==='city/HN/income null/HN/income null/null/income null/null/null'"),
    dict(name="language switch keeps lens and city", url="?lang=vi#lens=income&city=SG",
         steps=[("click", "#btn-more"), ("click", "#btn-lang"), ("wait", 1500), ("until", READY), ("wait", 1500)],
         expect="document.documentElement.lang==='en' && __app.state.lens?.id==='income' && __app.state.selectedCity?.id==='SG' && !window.__i18nMissing?.size"),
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
    dict(name="while lenses load: the Sources tab and the national report are clean, a pasted lens link waits and then applies",
         slow=["/data/lenses_index.json"], delay=8, ready="!!window.__app", steps=[
             ("save", "early", "__app.data.lenses.lenses.length"), ("js", "__app.pedia.open('Lenses')"), ("until", "!!document.querySelector('.an-dock .pd-body')"),
             ("save", "pedia", "/\\(\\)|undefined|NaN/.test(document.querySelector('.an-dock .pd-body').innerText)"),
             ("key", "Escape"), ("click", "#btn-data"), ("until", "!!document.querySelector('.an-dock .yr-root')"), ("save", "report", "/undefined|NaN/.test(document.querySelector('.yr-root').innerText)"), ("key", "Escape"),
             ("js", "location.hash='#lens=poverty&city=26'"), ("wait", 1500), ("save", "hash", "location.hash.includes('lens=poverty')"),
             ("until", "__app.data.lenses.lenses.length>0"), ("wait", 1000)],
         expect="S.early===0 && !S.pedia && !S.report && S.hash && __app.state.lens?.id==='poverty' && __app.state.selectedCity?.id==='26' && !document.getElementById('legend').hidden"),
    dict(name="while a lens's values load: the link keeps the lens, then it applies; a lens picked meanwhile wins",
         url="#lens=poverty", slow=["/data/lens/poverty.json", "/data/lens/gini.json"], delay=4, ready="!!window.__app", steps=[
             ("wait", 500), ("save", "early", "[__app.state.lens?.id ?? null, location.hash.includes('lens=poverty')]"),
             ("until", "__app.state.lens?.id==='poverty'"), ("js", "__app.setLens('gini')"), ("js", "__app.setLens('density')"), ("wait", 5500)],
         expect="S.early[1] && __app.state.lens?.id==='density' && location.hash.includes('lens=density') && !document.getElementById('legend').hidden"),
    dict(name="typhoons lens: the data hub stays clickable on a phone", url="#lens=disasters", vp=(390, 844), phone=True,
         steps=[("click", "#btn-more-b"), ("click", "#btn-data-m"), ("wait", 1500)], expect="__app.analysis.view!=null"),
    # --- share ---
    dict(name="share image file name and saved caption", url="?lang=en#state=HCM&lens=density",
         steps=[("wait", 1500), ("click", "#btn-more"), ("click", "#btn-share"), ("download", "#share-pop [data-act=image]")],
         expect="window.__dl==='vietnam-density-tp-ho-chi-minh.png' && document.querySelector('.sp-status').textContent.includes(window.__dl)"),
    # --- the data hub (phase G: "Dữ liệu & so sánh") ---
    dict(name="data hub: old story=pair / story=split links open the hub's tabs and are rewritten as an=",
         url="#story=pair&pp=DNA,HCM", steps=[("until", "__app.analysis?.view==='pair'"), ("wait", 900),
             ("save", "pair", "[__app.mode, location.hash.includes('an=pair'), location.hash.includes('pp=DNA%2CHCM') || location.hash.includes('pp=DNA,HCM'), location.hash.includes('story=')]"),
             ("goto", "#story=split&cmp=poverty~2016"), ("until", "__app.analysis?.view==='split'"), ("wait", 900)],
         expect="S.pair.join()==='analysis,true,true,false' && __app.analysis.split.on && __app.analysis.split.right.lens==='poverty' && location.hash.includes('cmp=poverty') && !location.hash.includes('~') "
                "&& location.hash.includes('an=split') && !location.hash.includes('story=') || (console.log(JSON.stringify(S), location.hash), false)"),
    dict(name="data hub: no compare entries left in the journeys library, the Map panel or the legend; no legend link (📊 is the one opener)",
         url="#lens=density", steps=[("settle",), ("click", "#btn-journeys"), ("wait", 300),
             ("save", "pick", "document.querySelectorAll('.jr-card-btn[data-j=split], .jr-card-btn[data-j=pair]').length"), ("key", "Escape")],
         expect="S.pick===0 && !__app.ui.mapToggles().some((x) => ['split','tableview'].includes(x.id)) "
                "&& !document.querySelector('#legend .an-lg, #legend .tv-open, #legend button[data-opens]')"),
    dict(name="data hub: Table view is a sortable table in the rank tab; never on Terrain",
         url="?lang=en#lens=density", steps=[("settle",), ("save", "terrain", "(__app.setLens(null), __app.tableView.open())"), ("wait", 600),
             ("save", "t0", "__app.mode"), ("js", "__app.setLens('density')"), ("js", "__app.tableView.open()"), ("until", "!!document.querySelector('.an-rt')"),
             ("click", ".an-rt [data-sort=name]"), ("wait", 300)],
         expect="S.t0 !== 'analysis' && __app.analysis.view==='rank' && document.querySelectorAll('.an-rt tbody tr').length===34 "
                "&& document.querySelector('.an-rt th[aria-sort]').getAttribute('aria-sort')==='ascending' && location.hash.includes('tb=1') "
                "|| (console.log(JSON.stringify(S)), false)"),
    dict(name="province panel tabs: Figures, Ask the guide (no figures repeated); no Charts / Compare / Share / Sources openers; 📊 opens its charts, Compare pre-filled",
         url="?lang=en#state=DNA", steps=[("wait", 1200), ("save", "tabs", "[...document.querySelectorAll('#city-panel .cp-tab')].map((b) => b.dataset.tab).join()"),
             ("click", "#city-panel .cp-tab[data-tab=ask]"), ("until", "!!document.querySelector('#city-panel .npc-line')"),
             ("save", "ask", "[document.querySelector('#city-panel .cp-section').getClientRects().length, /\\d/.test([...document.querySelectorAll('#city-panel .npc-line')].map((l) => l.textContent).join(' '))]"),
             ("key", "Escape"), ("wait", 300),
             ("save", "esc", "[!document.getElementById('city-panel').hidden, document.querySelector('#city-panel .cp-tab[data-tab=data]').getAttribute('aria-pressed')]"),
             ("save", "gone", "document.querySelectorAll('#city-panel .cp-share, #city-panel [data-pedia], #city-panel .an-open').length"),
             ("click", "#btn-data"), ("until", "__app.analysis?.view==='chart' && location.hash.includes('an=chart')"), ("save", "chart", "location.hash.includes('p=DNA')"),
             ("click", ".an-tabs [data-view=compare]"), ("wait", 300), ("click", ".an-sub [data-view=pair]"), ("until", "__app.analysis?.view==='pair' && location.hash.includes('pp=')")],
         expect="S.tabs==='data,ask' && S.ask.join()==='0,false' && S.esc.join()==='true,true' && S.gone===0 && S.chart && location.hash.includes('pp=DNA') || (console.log(JSON.stringify(S)), false)"),
    dict(name="Share & download: link, image, video, embed (data downloads: 📊 › Tải về only); no video item in the More menu", url="?lang=en",
         steps=[("settle",), ("click", "#btn-more"), ("click", "#btn-share"), ("wait", 300)],
         expect="!document.getElementById('btn-video') && [...document.querySelectorAll('#share-pop .sp-item')].map((b) => b.dataset.act || b.className.split(' ')[1]).join()==='copy,image,vd-share,embed' "
                "&& document.querySelector('#btn-share .lbl').textContent==='Share & download'"),
    # --- phase G: one "Đo & phạm vi" tool, grouped More menu, fly-alongs in their stories ---
    # --- phase J: the four-button top bar, 📊 Số liệu, measure / 3D gone ---
    dict(name="top bar: four buttons in order (Role-play accent, Journeys, Data, ⋯); the ⋯ menu holds share, help, language, the author",
         url="?lang=en", steps=[("settle",), ("click", "#btn-more"), ("wait", 200)],
         expect="[...document.querySelectorAll('#topbar .tb-primary > button, #topbar .tb-primary > .tb-menu > button')].map((b) => b.id).join()==='btn-game,btn-journeys,btn-data,btn-more' "
                "&& getComputedStyle(document.getElementById('btn-game')).backgroundImage.includes('gradient') && document.getElementById('btn-game').getAttribute('aria-label').startsWith('Role-play') "
                "&& ['btn-share','btn-help','btn-lang','btn-coffee'].every((id) => document.getElementById(id)?.closest('#tb-menu-list') && document.getElementById(id).getClientRects().length) "
                "&& [...document.querySelectorAll('#tb-menu-list .tbm-g:not([hidden])')].map((g) => g.dataset.section).join()==='share,app' "
                "&& !document.querySelector('#btn-pedia, #btn-measure, #btn-view3d, #btn-analysis, #pedia, #yield-report') && !document.querySelector('#topbar .tb-primary .btn-ext')"),
    dict(name="phone bottom row: Map, search, Journeys, Role-play, More; Data in the ⋯ menu", url="?lang=en", vp=(390, 844), phone=True,
         steps=[("click", "#btn-more-b"), ("wait", 300)],
         expect="[...document.querySelectorAll('#lens-dock > button')].filter((b) => b.getClientRects().length).map((b) => b.id).join()==='btn-lenses,btn-search-b,btn-journeys-b,btn-game-b,btn-more-b' "
                "&& !!document.getElementById('btn-data-m').getClientRects().length && !document.querySelector('#topbar .tb-primary').getClientRects().length"),
    dict(name="old measure=, travel= and view3d= links are ignored and dropped from the address; no 3D or measure modes",
         url="#state=HN&measure=r50@4000,2000&travel=4100,1500,car&view3d=1", steps=[("settle",), ("js", "__app.setLens('density')"), ("wait", 1200)],
         expect="!/measure=|travel=|view3d=/.test(location.hash) && location.hash.includes('state=HN') && __app.mode===null && !__app.hasMode('measure') && !__app.hasMode('travel') && !__app.view3d && !__app.travel"),
    dict(name="data hub: no yields row in the top bar; 📊 opens the National tab (pressed), a second press closes; Esc returns focus",
         url="?lang=en", steps=[("settle",), ("click", "#btn-data"), ("until", "__app.mode==='analysis' && location.hash.includes('an=')"), ("wait", 400),
             ("save", "a", "[__app.analysis.view, document.getElementById('btn-data').getAttribute('aria-pressed'), location.hash.includes('an=nation'), !!document.querySelector('.yr-root .yr-row')]"),
             ("click", "#btn-data"), ("wait", 500), ("save", "b", "[__app.mode, document.getElementById('btn-data').getAttribute('aria-pressed')]"),
             ("focus", "#btn-data"), ("key", "Enter"), ("wait", 600), ("key", "Escape"), ("wait", 300)],
         expect="!document.querySelector('#yields, [data-report]') && S.a.join()==='nation,true,true,true' && S.b.join()===',false' && __app.mode===null "
                "&& document.activeElement.id==='btn-data' || (console.log(JSON.stringify(S)), false)"),
    dict(name="data hub: seven tabs (with Mùa nào đi đâu); Compare holds two themes, two provinces, split; old an=overview and almanac= links redirect",
         url="?lang=en#an=overview", steps=[("until", "__app.analysis?.view==='nation'"), ("wait", 300),
             ("save", "tabs", "[...document.querySelectorAll('.an-tabs [data-view]')].map((b) => b.dataset.view).join()"),
             ("click", ".an-tabs [data-view=compare]"), ("wait", 500), ("save", "cmp", "[__app.analysis.view, [...document.querySelectorAll('.an-sub [data-view]')].map((b) => b.dataset.view).join()]"),
             ("goto", "?lang=en#almanac=Sources"), ("until", "__app.analysis?.view==='sources'"), ("wait", 600)],
         expect="S.tabs==='nation,chart,compare,rank,download,sources,when' && S.cmp.join()==='scatter,scatter,pair,split' "
                "&& document.querySelector('.an-pg [aria-pressed=true]').dataset.pg==='sources' && location.hash.includes('an=sources') && !location.hash.includes('almanac=') "
                "|| (console.log(JSON.stringify(S), location.hash), false)"),
    dict(name="data hub: Download tab: the province's profile as CSV, latest year only (no every-year table, no year select)", url="?lang=en#state=DNA&an=download",
         steps=[("until", "__app.analysis?.view==='download'"), ("wait", 600), ("save", "none", "!document.querySelector('.an-dl [data-what=series], .an-body select[data-k=year]')"),
                ("download", ".an-dl [data-what=province][data-fmt=csv]")],
         expect="S.none && window.__dl==='atlasvn_province_DNA.csv' || (console.log(window.__dl, JSON.stringify(S)), false)"),
    # owner 2026-11-30: the atlas shows the present: one frame (the 34 provinces), latest figures, stale themes hidden
    dict(name="data hub: Tỉnh is the province profile; an old 63-<iso> / lv= / year= link opens the 2025 province cleanly",
         url="?lang=en#an=chart&p=63-47&lv=63&year=2019", steps=[("until", "__app.analysis?.view==='chart' && !!document.querySelector('.an-prof')"), ("wait", 600),
                ("save", "rows", "document.querySelectorAll('.an-prof .an-prow').length"),
                ("save", "rank", "!!document.querySelector('.an-prof tbody tr td:nth-child(3)') && /\\d+ of 34/.test(document.querySelector('.an-prof').innerText)"),
                ("save", "lit", "/former provinces/.test([...document.querySelectorAll('.an-prof .an-prow')].map((r) => r.innerText).join(' '))"),
                ("save", "dead", "document.querySelectorAll('.an-body select[data-k=year], .an-body [data-lv], .an-card svg').length"),
                ("save", "hash", "[location.hash.includes('p=AGI'), location.hash.includes('lv='), location.hash.includes('63-')]"),
                ("click", ".an-tabs [data-view=rank]"), ("wait", 400), ("save", "rk", "document.querySelectorAll('.an-body select[data-k=year], .an-body [data-lv]').length")],
         expect="S.rows > 60 && S.rank && S.lit && S.dead === 0 && S.rk === 0 && S.hash.join() === 'true,false,false' "
                "|| (console.log(JSON.stringify(S), location.hash), false)"),
    dict(name="legend: every theme says its data year; a combined one says 'aggregated from the 63 former provinces', a 63-frame one 'published for the 63 former provinces'",
         url="?lang=en#lens=growth", steps=[("until", "!!document.querySelector('#legend .lg-year')"), ("save", "g", "document.querySelector('#legend .lg-year').innerText"),
                ("js", "__app.setLens(__app.data.lenses.lenses.find((l) => l.id === 'literacy'))"), ("wait", 900), ("save", "l", "document.querySelector('#legend .lg-year').innerText"),
                ("js", "__app.setLens(__app.data.lenses.lenses.find((l) => l.id === 'elevation'))"), ("wait", 900), ("save", "e", "document.querySelector('#legend .lg-year').innerText")],
         expect="/Data: 2019–2025/.test(S.g) && /aggregated from the 63 former provinces/.test(S.g) && /published for the 63 former provinces \\(2024\\)/.test(S.l) && /Terrain/.test(S.e) "
                "|| (console.log(JSON.stringify(S)), false)"),
    dict(name="freshness: a stale theme (census 2019) is not offered: no Map-panel tile, no data-hub theme; its #lens= link opens the default map",
         url="?lang=en#lens=ethnic_largest", steps=[("wait", 2500), ("save", "lens", "__app.state.lens?.id || null"), ("save", "hash", "location.hash.includes('ethnic_largest')"),
                ("js", "__app.analysis.open('rank')"), ("until", "__app.analysis?.view==='rank'"), ("wait", 300),
                ("save", "hub", "[...document.querySelectorAll('.an-body select[data-k=theme] option')].some((o) => /^ethnic_|^disaster_deaths$|^poverty_rate_income$/.test(o.value))"),
                ("save", "data", "__app.data.lenses.lenses.some((l) => ['ethnic_largest', 'ethnic_minority', 'disaster_deaths'].includes(l.id))")],
         expect="S.lens === null && !S.hash && !S.hub && !S.data || (console.log(JSON.stringify(S)), false)"),
    dict(name="province panel: Getting there (estimate) to Hà Nội and TP. Hồ Chí Minh by train, flight and road, from travel.json",
         url="?lang=en#state=DNA", steps=[("until", "!!document.querySelector('#city-panel .xp-trip')")],
         expect="/To Hà Nội/.test(document.querySelector('.xp-trip').innerText) && /To TP. Hồ Chí Minh/.test(document.querySelector('.xp-trip').innerText) "
                "&& /by train ≈ 791 km/.test(document.querySelector('.xp-trip').innerText) && /direct flight ≈ 630 km/.test(document.querySelector('.xp-trip').innerText) "
                "&& /not a timetable/i.test(document.querySelector('.xp-trip').innerText) || (console.log(document.querySelector('.xp-trip').innerText), false)"),
    dict(name="fly-alongs: the Mekong journey's end flies the route; fly= links still work",
         url="#journey=mekong&js=4", steps=[("until", "__app.journeys?.current?.id==='mekong'"), ("js", "__app.journeys.seek(__app.journeys.total - 1)"),
                ("until", "__app.journeys.ended"), ("click", ".jr-end [data-act=fly]"), ("wait", 1200), ("save", "a", "[__app.explore.flyer.active, __app.mode]"),
                ("key", "Escape"), ("goto", "#fly=rail_ns"), ("wait", 2500), ("save", "b", "__app.explore.flyer.active")],
         expect="S.a.join()==='mekong,' && S.b==='rail_ns' || (console.log(JSON.stringify(S)), false)"),
    dict(name="Back to the default layers does not pop up the rice card (only the reader's switch does)",
         steps=[("settle",), ("js", "location.hash='#layers=none'"), ("wait", 1200), ("js", "history.back()"), ("wait", 1500),
                ("save", "back", "[__app.living.on.seasons, document.querySelector('.lv-card').hidden]")],
         expect="S.back.join()==='true,true' || (console.log(JSON.stringify(S)), false)"),
    # owner 2026-11-30: one season calendar (📊 › Mùa nào đi đâu, an=when); the Map panel's Lịch mùa panel is folded in
    dict(name="season calendar: one home (📊 an=when); an old layers=…seasoncal link opens it, no Map-panel row; a picked month drives the rice layer",
         url="#layers=seasoncal", steps=[("until", "__app.analysis?.view === 'when' && !!document.querySelector('.wn-months')"),
                ("save", "row", "!!document.querySelector('[data-toggle=seasoncal]') || !!document.querySelector('.xp-cal')"),
                ("js", "document.querySelector(`.wn-months [data-v='${((new Date(Date.now() + 7 * 36e5)).getUTCMonth() + 1) % 12 + 1}']`).click()"), ("wait", 400),
                ("save", "m", "[__app.living.month(), +document.querySelector('.wn-months [aria-pressed=true]').dataset.v, ((new Date(Date.now() + 7 * 36e5)).getUTCMonth() + 1) % 12 + 1]"),
                ("js", "document.querySelector(`.wn-months [data-v='${((new Date(Date.now() + 7 * 36e5)).getUTCMonth() + 1)}']`).click()"), ("wait", 300)],
         expect="!S.row && S.m[0]===S.m[2] && S.m[1]===S.m[2] || (console.log(JSON.stringify(S)), false)"),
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
    dict(name="game: sound switch (3D-5): a restored 'on' is shown off until a press, the speaker's one click starts it (not off), "
              "a second click stops it; the atlas's own ambient sound is quiet under the game",
         url="#game=hn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'})); localStorage.setItem('vnciv-game-sound', 'on')",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden && __game.snd"),
                ("save", "r0", "[__game.snd.on, __game.snd.live, document.querySelector('.gm [data-act=sound]').getAttribute('aria-pressed')]"),
                ("click", ".gm [data-act=sound]"), ("wait", 400),
                ("save", "r1", "[__game.snd.live, document.querySelector('.gm [data-act=sound]').textContent, localStorage.getItem('vnciv-game-sound')]"),
                ("click", ".gm [data-act=sound]"), ("wait", 400),
                ("save", "r2", "[__game.snd.live, document.querySelector('.gm [data-act=sound]').getAttribute('aria-pressed'), localStorage.getItem('vnciv-game-sound')]"),
                ("js", "__app.atmos.sound.set(true)"), ("key", "Shift"), ("wait", 1500), ("save", "atlas", "__app.atmos.sound.playing"),
                ("js", "__app.atmos.sound.set(false); __game.exit()"), ("wait", 800)],
         expect="S.r0.join() === 'true,false,false' && S.r1.join() === 'true,🔊,on' && S.r2.join() === 'false,false,off' && S.atlas === false || (console.log(JSON.stringify(S)), false)"),
    # the phone's memory budget (ARCHITECTURE: ≤ ~250 MB): tools/perf_heap.py's journey (enter, street tiles, 4 switches,
    # 2 rides) on the 4×-throttled phone profile; it exits 1 when the sampled heap peak reaches 250 MB (~6 min)
    dict(name="game: phone heap peak under 250 MB (tools/perf_heap.py)", cmd=["tools/perf_heap.py"]),
    dict(name="game: feet on the drawn street (the player and the rigged locals: none > 3 cm under or > 10 cm over world.surface, the ribbons' top)",
         url="#game=hcm", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hcm', pos: {city: 'hcm', x: 470, y: 318, yaw: 0.6}}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 90000), ("wait", 6000), ("save", "f", FEET)],
         expect="S.f.n >= 3 && S.f.bad === 0 || (console.log(JSON.stringify(S)), false)"),
    dict(name="2D: a click opens the province the tooltip names, also where the real outline and the hex disagree (border cells)",
         steps=[("until", "__app.w.admin"), ("js", "__app.ui.setMapItem('crops', false)"),  # (a crop's own tooltip is not the province's)
                ("js", "__app.flyTo(__app.w.grid.cx(3507), __app.w.grid.cy(3507), 4, 0)"), ("wait", 1500),
                ("mouse", 720, 450), ("mouse", 721, 450), ("wait", 400), ("save", "tip", "document.getElementById('tooltip')?.innerText || ''"),
                ("click", "#map"), ("wait", 1200), ("save", "sel", "__app.state.selectedState == null ? null : __app.w.raw.states[__app.state.selectedState].name"),
                ("save", "hex", "__app.w.raw.states[__app.w.raw.owner[__app.w.grid.cellAt(...__app.cam.toWorld(720, 450))]].name")],
         expect="S.sel === S.hex && S.tip.includes(S.hex) || (console.log(JSON.stringify(S)), false)"),
    dict(name="links: removed keys (travel=, view3d=, measure=) leave the address on desktop; a corrected an= link adds no history entry",
         url="#lens=income&measure=1&travel=2&view3d=1", steps=[("wait", 2500), ("save", "old", "[location.hash, history.length]"),
                ("goto", "#an=sources&pg=bogus"), ("until", "__app.mode === 'analysis'"), ("wait", 2500), ("save", "an", "[location.hash, history.length]")],
         expect="!/measure|travel|view3d/.test(S.old[0]) && S.old[0].includes('lens=income') && S.old[1] === 2 && S.an[1] === 4 && !S.an[0].includes('bogus') || (console.log(JSON.stringify(S)), false)"),
    dict(name="2D: a national park's hexes give its tooltip (outline from OSM), none under a lens",
         steps=[("until", "__app.data?.wonders"), ("js", "window.__pk = __app.data.wonders.wonders.find((w) => w.name === 'Vườn quốc gia Cát Tiên'); window.__pc = __pk.cells.find((c) => c !== __pk.cell && !__app.w.cityByCell.has(c))"),
                ("js", "__app.flyTo(__app.w.grid.cx(__pc), __app.w.grid.cy(__pc), 5, 0)"), ("wait", 1500),
                ("mouse", 720, 450), ("mouse", 721, 450), ("wait", 400), ("save", "tip", "document.getElementById('tooltip')?.innerText || ''"),
                ("js", "__app.setLens('income')"), ("until", "__app.state.lens"), ("wait", 1500),
                ("mouse", 722, 450), ("mouse", 721, 451), ("wait", 400), ("save", "lens", "document.getElementById('tooltip')?.innerText || ''")],
         expect="/Cát Tiên/.test(S.tip) && !/Cát Tiên/.test(S.lens) || (console.log(JSON.stringify(S)), false)"),
    # --- review fixes (live deploy): the player's figure, vehicles, trips, sign-in on a new device ---
    dict(name="game: a look change keeps the rigged character, also on a vehicle, and getting off still works",
         url="#game=hn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden && __game.me.userData.char"),
                # (parked vehicles are planned once the world core's road graph and sim exist, in idle time: wait for them)
                ("until", "__game.live.parked.length > 0"), ("wait", 500), ("js", "window.dispatchEvent(new Event('blur'))"),  # (then no frames: software GL is slow)
                ("js", "__game.setLook('121050')"),
                # (humans: a look whose body part is not loaded yet streams in, then swaps in: wait for it)
                ("until", "__game.me.userData.char && __game.me.parent === __game.world.scene && __game.lookWant === '121050'", 30000), ("save", "rig", "!!__game.me.userData.char && __game.me.parent === __game.world.scene"),
                ("js", "window.__on = __game.live.getOn(__game.live.parked[0], __game.me); __game.setLook('221050')"),
                ("save", "seat", "[__on, !!__game.live.car, !!__game.me.userData.char, !!__game.me.parent && __game.me.parent !== __game.world.scene]"),
                ("js", "__game.live.car.st.v = 0; window.__off = __game.live.getOff(__game.me)"),
                ("save", "off", "[!!__off, !__game.live.car, __game.me.parent === __game.world.scene]"), ("js", "__game.exit()"), ("wait", 800)],
         expect="S.rig && S.seat.join() === 'true,true,true,true' && S.off.join() === 'true,true,true' || (console.log(JSON.stringify(S)), false)"),
    dict(name="game: a trip stays busy until the next scene settles; a destination that fails to load shows the player again",
         url="#game=hn", reduced=True, init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden"), ("wait", 500), ("js", "window.dispatchEvent(new Event('blur'))"),
                ("js", "__game.travelDialog().then(() => { const o = __game.trips[0]; __game.closeDialog(); __game.enter = () => new Promise((r) => setTimeout(() => r(false), 2500)); __game.trip(o); })"),
                ("wait", 3000), ("save", "rode", "!!__game.ride"), ("js", "__game.rideDone(__game.ride.step(0))"), ("wait", 300),  # (the ride's end, without its frames)
                ("save", "mid", "__game.riding"), ("js", "__game.travelDialog()"), ("wait", 400), ("save", "dlg", "__game.dialogOpen()"),
                ("wait", 2600), ("save", "end", "[!!__game.riding, __game.me.visible, __game.cityId]"), ("js", "__game.exit()"), ("wait", 800)],
         expect="S.rode && S.mid === true && S.dlg === false && S.end.join() === 'false,true,hn' || (console.log(JSON.stringify(S)), false)"),
    dict(name="game: signing in on a new device closes the forced character dialog and opens the home city with the account's look",
         steps=[("js", "localStorage.removeItem('vnciv-game')"), ("until", "__app.game"), ("js", "__app.game.open()"), ("until", "document.querySelector('.gm-dialog input[name=name]')"),
                ("js", "__game.signedIn({name: 'Lan', home: 'HN', look: '121050', email: 'lan@example.com'}, false)"),
                ("until", "__game.world && __game.cityId && document.querySelector('.gm-loading').hidden"),
                ("save", "s", "[document.querySelector('.gm-dialog').hidden, __game.save.char.look, !!__game.mustCreate]"), ("js", "__game.exit()"), ("wait", 800)],
         expect="S.s.join() === 'true,121050,false' || (console.log(JSON.stringify(S)), false)"),
    # (the download fails until __allow: every try while the scene opens fails, however its loads interleave)
    dict(name="game: a failed character download is tried again (rigged figures and vehicles not lost until a reload)",
         url="#game=hn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}));"
                              "(() => { const f = window.fetch, w = console.warn; let n = 0; window.fetch = (u, ...a) => (/chars\\/people-base\\.glb\\.gz/.test(String(u)) && !window.__allow && ++n ? Promise.resolve(new Response(null, {status: 503})) : f(u, ...a));"
                              " console.warn = (...a) => (/^game chars/.test(String(a[0])) ? 0 : w(...a)); })()",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden"), ("wait", 1500),
                ("save", "first", "!!__game.me.userData.char"), ("js", "window.__allow = true; __game.live.init().then((ok) => { window.__ok = ok; })"), ("until", "window.__ok !== undefined"),
                ("js", "__game.setLook(__game.lookCode())"), ("until", "!!__game.me.userData.char", 30000), ("save", "then", "[__ok, !!__game.me.userData.char]"), ("js", "__game.exit()"), ("wait", 800)],
         expect="S.first === false && S.then.join() === 'true,true' || (console.log(JSON.stringify(S)), false)"),
    # --- P1 "Hôm nay ở quê bạn" (ext/home: the welcome card's home) ---
    dict(name="home (P1): today in the home province (lunar date, rằm / mùng 1, weather or its stale note, Vietnam time labelled), no opener of its own; ✕ hides it until tomorrow",
         url="?lang=en", init="localStorage.setItem('vnciv-home', JSON.stringify({p: 'LCA', asked: 1}))",
         steps=[("settle",), ("js", "__app.homeToday.show()"), ("until", "!!document.querySelector('.hm-card .hm-fly')"),
                ("save", "t", "document.querySelector('.hm-card').textContent"), ("save", "opens", "document.querySelectorAll('.hm-card [data-opens]').length"),
                ("click", ".hm-card .hm-x"), ("save", "after", "[!!document.querySelector('.hm-card'), JSON.parse(localStorage.getItem('vnciv-home')).hid.length]")],
         expect="/Lào Cai/.test(S.t) && /lunar month/.test(S.t) && /Rằm/.test(S.t) && /Vietnam time/.test(S.t) && /(°C|No fresh weather)/.test(S.t) && S.opens === 0"
                " && S.after.join() === 'false,10' || (console.log(JSON.stringify(S)), false)"),
    # --- one feature, one opener (Anh, 2026-11-30) ---
    dict(name="one opener: desktop, each data-opens value on at most one visible control; the removed second openers stay gone", url="?lang=en",
         steps=one_opener_steps(), expect=ONE_EXPECT),
    dict(name="one opener: phone, the same", url="?lang=en", vp=(390, 844), phone=True, steps=one_opener_steps(True), expect=ONE_EXPECT),
    dict(name="one opener: role-play's top row, each dialog on one control; the quests follow-up, party map and account link are gone; no generation journey (removed 2026-11-30)",
         url="#game=hn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden"), ("wait", 1200), ("save", "game", ONE_OPENER),
                ("save", "ids", "[...document.querySelectorAll('.gm [data-opens]')].map((b) => b.dataset.opens).sort().join()"), ("save", "jr", "!!document.querySelector('.gm .gm-jr, .gm .gm-jbtn, .gm [data-opens=game-journey]')"), ("js", "__game.exit()"), ("wait", 800)],
         expect="!S.game.length && S.jr === false && ['game-account','notebook','game-quests','game-travel'].every((k) => S.ids.includes(k)) || (console.log(JSON.stringify(S)), false)"),
    # --- 📔 the notebook (one personal entry; personal data on-device; its map marks only while open or opted in) ---
    dict(name="notebook: ⋯ opens the dock; an old commune is placed in its 2025 ward and pinned; Esc closes it and the marks go; nothing personal in the URL",
         url="?lang=en", steps=[("settle",), ("click", "#btn-more"), ("click", "#btn-notebook"), ("until", "!!document.querySelector('.nb-add')"),
                                ("js", "const f = document.querySelector('.nb-add'); f.q.value = 'Phúc Xá'; f.q.dispatchEvent(new Event('input', {bubbles: true}))"),
                                ("until", "!!document.querySelector('.nb-hit')", 20000), ("click", ".nb-hit"), ("until", "!!document.querySelector('[data-a=save]')"),
                                ("save", "pick", "document.querySelector('.nb-pick').innerText"), ("click", "[data-a=save]"), ("wait", 600),
                                ("save", "kept", "JSON.parse(localStorage.getItem('vnciv-notebook')).places.map((p) => [p.old, p.unit].join()).join()"),
                                ("save", "open", "[__app.mode, !!__app.overlays().find((o) => o.id === 'notebook-pins')]"), ("key", "Escape"), ("wait", 400),
                                ("save", "closed", "[__app.mode, !!document.querySelector('.nb-root'), /Ph%C3%BAc|00001|vnciv/.test(location.href)]")],
         expect="/Hồng Hà/.test(S.pick) && S.kept === '00001,00097' && S.open.join() === 'notebook,true' && S.closed.join() === ',false,false' || (console.log(JSON.stringify(S)), false)"),
    dict(name="notebook: a postcard link opens a read-only card at its spot and changes nothing of the reader's (no game save, no notebook)",
         url="?lang=en#pc=eyJ2IjoxLCJwIjoiSOG7kyBHxrDGoW0iLCJjIjoiaG4iLCJ4Ijo0MTIwLjUsInkiOjE1MTAuMiwidCI6MTc3MTI5MzYwMDAwMCwidyI6WzE4LjQsMCw4MF0sIm4iOiJDaMO6YyBt4burbmcgbsSDbSBt4bubaSEifQ",
         steps=[("settle",), ("until", "!!document.querySelector('.nb-root canvas')", 20000), ("wait", 800),
                ("save", "v", "[__app.mode, document.querySelector('.nb-root h2').innerText, !document.querySelector('.nb-tabs'), localStorage.getItem('vnciv-game'), localStorage.getItem('vnciv-notebook'), /pc=/.test(location.hash)]"),
                ("key", "Escape"), ("wait", 600), ("save", "after", "[__app.mode, /pc=/.test(location.hash)]")],
         expect="S.v[0] === 'notebook' && /postcard/i.test(S.v[1]) && S.v[2] && S.v[3] === null && S.v[4] === null && S.v[5] && S.after.join() === ',false' || (console.log(JSON.stringify(S)), false)"),
    # --- motion (stream "motion"): the role-play's locals face where they walk, their clip covers the ground (no
    # moonwalk, no foot slide), animals face the way they stroll; game/motion.test.mjs checks the position functions.
    # Over 0.3 s windows of a member moving > 0.3 m/s: its heading (the target) within 20° of where it goes and the drawn
    # (smoothed, turning) yaw within 30°, each in ≥ 96 % (a crowd's sidestep round another walker, world/place.js separate,
    # and turning round at a sidewalk's end are the rest), facing back ≤ 1 %; clip × timeScale / ground speed 10th–90th
    # percentile in 0.9–1.1 outside turns (turning, the stride shortens by design: chars.js Crowd); animals ≤ 2 % off
    # 35°. The probe steps the scene itself at 30 fps (world.tick + live.frame, no drawing: headless software GL draws
    # ~1 fps, and the role-play caps dt at 0.1 s) ---
    # --- motion (2D): every moving map figure faces where it goes and walkers step with the ground (web/dev/motion.js) ---
    *[dict(name=f"motion2d: map figures face their velocity, walkers step with the ground ({when})", url=f"?daynight=t2026-02-10T{hh}",
           steps=[("js", f"import('./dev/motion.js').then(async (m) => {{ const F = []; for (const o of {views}) F.push(await m.frame(o)); window.__MO = F; }})"),
                  ("until", "!!window.__MO", 180000)],
           expect="((F) => { const mv = F.reduce((a, f) => a + f.moving, 0), wk = F.reduce((a, f) => a + f.walkers, 0), bad = F.flatMap((f) => f.bad);"
                  f" return mv > {mv} && wk > {wk} && bad.length <= Math.max(2, mv * 0.003) && (console.log('motion2d', mv, wk, bad.length), true)"
                  " || (console.log(JSON.stringify({ mv, wk, bad: bad.slice(0, 20) })), false); })(window.__MO)")
      for when, hh, views, mv, wk in [
          ("morning: traffic, boats, fields, buffalo", "07:30", "[{x: 4131, y: 1511, s: 3}, {x: 4131, y: 1511, s: 7}, {x: 4180, y: 1600, s: 4}, {x: 4250, y: 1700, s: 2.6}]", 3000, 40),
          ("evening: strollers, parks, night markets", "19:30", "[{x: 4131, y: 1511, s: 5}, {x: 4131, y: 1511, s: 10}]", 2000, 1000)]],
    dict(name="motion3d: role-play walkers and animals face their velocity; walk clip speed matches ground speed",
         url="#game=hn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden && __game.live.crowd && __game.live.crowd.members.size > 4", 60000), ("wait", 1500),
                ("js", "window.dispatchEvent(new Event('blur'))"), ("wait", 300),  # (no drawn frames: the probe steps the scene at 30 fps itself)
                ("js", "fetch('assets/game/chars/chars.json').then((r) => r.json()).then((m) => { window.__cm = m; const T = [], A = [], G = __game, eye = G.world.camera.position, c0 = (Date.now() / 1000) % 86400;"
                       " for (let k = 0; k <= 120; k++) { const t = k / 30; G.world.tick(c0 + t); G.live.frame(1 / 30, c0 + t, eye);"
                       " for (const h of G.live.crowd.members) T.push([h, t, h.x, h.z, h.ry, h.speed, h.ts, h.name, h.char, h.yaw]);"
                       " for (const o of G.world.life().animals) if (o.pose) A.push([o, t, ...o.pose]); } window.__mt = { T, A }; })"),
                ("until", "window.__mt", 20000),
                ("save", "r", "(() => { const D = 180 / Math.PI, ad = (a, b) => Math.abs(((((b - a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI) * D, by = new Map();"
                              " for (const r of __mt.T) (by.get(r[0]) || by.set(r[0], []).get(r[0])).push(r);"
                              " let mov = 0, bad = 0, tbad = 0, back = 0, worst = 0, sl = [];"
                              " for (const rs of by.values()) for (let i = 0, j = 0; i < rs.length; i++) { while (j < rs.length && rs[j][1] - rs[i][1] < 0.3) j++; if (j >= rs.length) break;"
                              "  const a = rs[i], b = rs[j], dt = b[1] - a[1], dx = b[2] - a[2], dz = b[3] - a[3], v = Math.hypot(dx, dz) / dt; if (v < 0.3) continue; mov++;"
                              "  const hv = Math.atan2(dx, dz), d = ad(b[4], hv); worst = Math.max(worst, d); if (d > 30) bad++; if (ad(b[9], hv) > 20) tbad++; if (d > 90) back++;"
                              "  const c = __cm.clips[b[7]]; if (c && c.speed && ad(b[4], b[9]) < 30) sl.push((b[6] * c.speed * __cm.characters[b[8]].scale) / v); }"
                              " sl.sort((p, q) => p - q); const q = (f) => +(sl[Math.floor(f * (sl.length - 1))] || 0).toFixed(2);"
                              " let am = 0, abad = 0; const ab = new Map(); for (const r of __mt.A) (ab.get(r[0]) || ab.set(r[0], []).get(r[0])).push(r);"
                              " for (const rs of ab.values()) for (let i = 0, j = 0; i < rs.length; i++) { while (j < rs.length && rs[j][1] - rs[i][1] < 0.5) j++; if (j >= rs.length) break;"
                              "  const a = rs[i], b = rs[j], dx = b[2] - a[2], dy = b[3] - a[3]; if (Math.hypot(dx, dy) / (b[1] - a[1]) < 0.1) continue; am++; if (ad(b[4], Math.atan2(dy, dx)) > 35) abad++; }"
                              " return { members: by.size, mov, bad, back, worst: Math.round(worst), tbad, slide: [q(0.1), q(0.5), q(0.9)], animals: ab.size, am, abad }; })()"),
                ("js", "__game.exit()"), ("wait", 800)],
         expect="S.r.mov > 200 && S.r.tbad <= S.r.mov * 0.04 && S.r.bad <= S.r.mov * 0.04 && S.r.back <= S.r.mov * 0.01 && S.r.slide[0] > 0.9 && S.r.slide[2] < 1.1 && S.r.am > 50 && S.r.abad <= S.r.am * 0.02"
                " && (console.log('motion3d', JSON.stringify(S.r)), true) || (console.log(JSON.stringify(S.r)), false)"),
    # --- panels ---
    dict(name="deep-linked province panel (phone) has the ethnic section", url="?lang=en#state=LCA", vp=(390, 844), phone=True,
         expect="!!document.querySelector('#city-panel .soc-ethnic') && /Kinh/.test(document.querySelector('#city-panel .soc-ethnic').innerText)"),
]


def serve_if_needed():
    global BASE
    try:  # a server that answers is used only when it serves this checkout's web/ (another worktree's server on the
        # same port tested the wrong code: a "failure" of a check that this tree passes)
        if urllib.request.urlopen(BASE + "js/ext/index.js", timeout=5).read() == (WEB / "js/ext/index.js").read_bytes():
            return
        print("the server at", BASE, "serves another tree; serving this one")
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
    # live feeds a check fixes (name → doc: the bucket's quakes.json, storms.json …), served instead of the bucket
    for name, doc in (c.get("feeds") or {}).items():
        body = json.dumps(doc(time.time()) if callable(doc) else doc)
        ctx.route(WEATHER.replace("now.json", name), (lambda b: lambda r: r.fulfill(body=b, headers={"Access-Control-Allow-Origin": "*", "Content-Type": "application/json"}))(body))
    saved = {}
    try:
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
        # (Chromium's software GL prints "GL Driver Message … GPU stall due to ReadPixels" for any WebGL page it
        # composites headless: a driver performance note, not a page error)
        pg.on("console", lambda m: errs.append(f"console {m.type}: {m.text}") if m.type in ("error", "warning") and "GL Driver Message" not in m.text else None)
        logs = []  # (an expect's `|| (console.log(…), false)`: the failing values, printed with the failure)
        pg.on("console", lambda m: logs.append(m.text[:2000]) if m.type == "log" else None)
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
            elif kind == "until":  # ("until", expr[, ms])
                pg.wait_for_function(arg, timeout=step[2] if len(step) > 2 else 15000)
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
            return f"expect false: {c['expect'][:160]}" + (f"\n     saved: {saved}" if saved else "") + "".join(f"\n     log: {x}" for x in logs[-3:])
        if errs:
            return "console: " + " | ".join(errs[:3])
        return None
    finally:
        ctx.close()


def run_cmd(c):
    """A check that is its own script (cmd: [path, args…], run with BASE first): fails on a non-zero exit, with its last line."""
    import subprocess
    r = subprocess.run([sys.executable, str(WEB.parent / c["cmd"][0]), BASE, *c["cmd"][1:]], capture_output=True, text=True, timeout=1800)
    return None if r.returncode == 0 else ((r.stdout + r.stderr).strip().splitlines() or [f"exit {r.returncode}"])[-1][:300]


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
                err = run_cmd(c) if c.get("cmd") else run(browser, c)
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
