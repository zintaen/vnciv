"""Shared helpers and constants of the regress checks (tools/regress/checks/*.py import them all with *)."""
import json
import os
import re
import secrets
import time
import urllib.request
from pathlib import Path

WEB = Path(__file__).resolve().parents[2] / "web"
BASE = os.environ.get("REGRESS_BASE", "http://127.0.0.1:8765/")
WEATHER = "https://lvnzcwjxreamelewdwql.supabase.co/storage/v1/object/public/vnciv-weather/now.json"
WEATHER_FIXTURE = WEB.parent / "tests/fixtures/weather_now.json"


def serves_this_tree(base):
    """Whether the server at base serves this checkout's web/: a one-off file written into web/ must come back from it.
    (Comparing one file's bytes, as before, accepted another worktree's server on the same port whenever that file was
    alike in both trees, and the run then tested the other tree's code.)"""
    p = WEB / f".serves-{secrets.token_hex(8)}"
    p.write_text(p.name)
    try:
        return urllib.request.urlopen(base + p.name, timeout=5).read().decode() == p.name
    except (OSError, ValueError, UnicodeDecodeError):
        return False
    finally:
        p.unlink(missing_ok=True)


READY = "!!(window.__app && __app.journeys && __app.analysis && __app.advisors && !document.getElementById('loading'))"
GAME_READY = "!!(window.__app && window.__game && __game.world && document.querySelector('.gm-loading')?.hidden)"
UP_S = 70  # ready_s of the eight checks that enter /travel without a graphics chip (277, 281, 300): until the page answers, drawn in software: 2026.12.7 itself needs 55.5 s in the middle of 72 loads and passes 60 s in 14 of them (69.6 at most), 2026-12-30; its middle + 25 %. With a graphics chip about 16 s.
SETTLED = "!__app.cam.moving && !__app.cam.flight"
CAM = "[__app.cam.x|0, __app.cam.y|0, +__app.cam.scale.toFixed(4)].join()"

# Counts animation frames and lets a check skip the clock ahead, so the one-minute idle pause (app/motion.js IDLE_MS)
# is tested without waiting a minute: window.__rafN counts frames, __skip(ms) moves performance.now() forward.
CLOCK = ("(()=>{performance.setResourceTimingBufferSize(1e5);const r=requestAnimationFrame.bind(window);window.__rafN=0;window.requestAnimationFrame=cb=>r(t=>{__rafN++;cb(t)});"
         "const pn=performance.now.bind(performance);let off=0;performance.now=()=>pn()+off;window.__skip=ms=>{off+=ms}})()")
FRAMES = "(ms) => new Promise((ok) => { const a = __rafN; setTimeout(() => ok(__rafN - a), ms); })"
# frames drawn from now until n of them or ms have passed (polled by timers, not frames): drawing is shown by n frames
# however slow the machine, instead of a count in a fixed window (CI's runners draw fewer frames a second)
NFRAMES = ("(n, ms) => new Promise((ok) => { const a = __rafN, t0 = Date.now();"
           " const f = () => (__rafN - a >= n || Date.now() - t0 > ms) ? ok(__rafN - a) : setTimeout(f, 50); f(); })")

FEET = ("(() => { const G = __game, W = G.world, v = new G.me.position.constructor(), d = []; W.scene.updateMatrixWorld(true);"
        " const roots = new Set([G.me]); W.scene.traverse((o) => { if (o.isSkinnedMesh) { let r = o; while (r.parent && !r.parent.isScene) r = r.parent; roots.add(r); } });"
        " for (const r of roots) { if (r.userData?.seated) continue; r.getWorldPosition(v); d.push(v.y - W.surface(v.x, -v.z)); }"
        " return { n: d.length, bad: d.filter((x) => x < -0.03 || x > 0.1).length, min: Math.min(...d), max: Math.max(...d) }; })()")


# Lazy loads (landmarks, sprite atlas, coast data ...) finish after READY, and each one's done-handler asks for one
# redraw. On a slow runner they land late, so a frame can come after the blur that no pause bug made. The check settles
# first: LOADED waits (before anything is counted) until no resource has finished for 3 s (max 60 s); QUIET, after the
# blur, until no frame has run and no resource has loaded for 1 s (max 60 s), which also covers a frame that was
# already queued. (CLOCK makes room for every resource: the browser lists 250 and no more, a close view loads more than
# that, and the later ones went unseen. The seconds are polls 50 ms apart, not the clock's: one task of 2 s on a slow machine
# passed for quiet, with its frames still to come.) A loop that never pauses never goes quiet and keeps counting, so the <= 1 limit still catches it.
_SEEN = "const seen = (r) => performance.getEntriesByType('resource').length + (r ? __rafN : 0);"
QUIET = ("new Promise((ok) => { " + _SEEN + " let n = seen(1), calm = 0, end = Date.now() + 60000;"
         " const k = setInterval(() => { if (seen(1) !== n) { n = seen(1); calm = 0; } else calm++;"
         " if (calm >= 20 || Date.now() > end) { clearInterval(k); ok(); } }, 50); })")
LOADED = QUIET.replace("seen(1)", "seen(0)").replace("calm >= 20", "calm >= 60")


def idle(name, url, live=None):
    """Ambient motion runs while the page is looked at; with the window unfocused no frames are drawn; focus wakes it."""
    return dict(name=name, url=url, init=CLOCK, steps=[
        ("mouse", 700, 450), ("mouse", 705, 452), ("wait", 2000), ("js", LOADED),
        # live: an expression true while the thing under test is drawing; without it the check could pass on nothing
        ("js", "window.__S = true" if not live else f"new Promise((ok) => {{ const e = Date.now() + 20000, k = setInterval(() => {{ let v = false; try {{ v = !!({live}); }} catch {{}} if (v || Date.now() > e) {{ clearInterval(k); window.__S = v; ok(); }} }}, 100); }})"),
        ("js", f"({NFRAMES})(20, 15000).then((n) => window.__A = n)"),
        ("js", "window.dispatchEvent(new Event('blur'))"), ("js", QUIET),
        ("js", f"({FRAMES})(3000).then((n) => window.__I = n)"), ("wait", 3100),
        ("js", "window.dispatchEvent(new Event('focus'))"), ("mouse", 600, 400), ("wait", 300),
        ("js", f"({NFRAMES})(20, 15000).then((n) => window.__W = n)")],
        expect="(window.__S || (console.log('nothing was drawing before the blur: the check would pass on nothing'), false)) && window.__I <= 1 && window.__A >= 20 && window.__W >= 20 || (console.log('frames', __A, __I, __W), false)")


# A daytime clock for checks that measure the 2D map's living layers (web/dev/probe2d.js, web/dev/sweep.js, pixels of the
# map): the regions' and wildlife's figures draw nothing at night, people and traffic follow the hour, so a check run in
# the evening measured an empty layer (loop 2D: the size-law check failed after dusk). tests/test_regress_clock.py keeps
# every such check pinned. Date.now only: performance.now still runs, so frames and waits go on. The "clock" event makes
# the day/night shading (ext/daynight) follow at once: it re-reads the time only on its minute tick, so a short check run
# in the evening drew the real dusk (2D snow: grey caps, no white pixels).
DAY = ("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z'); __app.emit?.('clock')")
# The same for a check's init (before the app loads, so every view starts on it; no "clock" event needed): Vietnam noon on
# 2027-01-15, running at real speed (waits and animations go on), after the weather fixture's 12 h (no live weather). The
# 3D look (light, fog, life) follows the hour the scene was entered at: unpinned, CI's shots depended on when it ran.
RUN_CLOCK = "{ const p0 = performance.now(); Date.now = () => Date.parse('2027-01-15T05:00:00Z') + (performance.now() - p0); }"
# The street's physics laid and still, or an error that says what it waited for (("save", "ready", PHYS_READY)): a busy
# machine may draw one frame a second, so the game's steps are run here.
PHYS_READY = """(async () => { const t0 = performance.now(), warned = [], w0 = console.warn; console.warn = (...a) => { warned.push(a.join(' ').slice(0, 160)); w0(...a); };
  const at = () => { const G = window.__game, W = G?.world, P = G?.phys; return !G ? 'the game was not opened' : !W ? 'no world: ' + (document.querySelector('.gm-loading')?.textContent || '').trim().slice(0, 120) : !document.querySelector('.gm-loading')?.hidden ? 'the loading screen: ' + document.querySelector('.gm-loading').textContent.trim().slice(0, 120) : !P ? 'the engine is not loaded (jolt)' : !P.ready ? `the ground: ${P.squares} squares laid, under the player: ${P.laid(G.px, -G.py)}` : W.measured?.parked?.waiting ? `the rows of parked vehicles: ${W.measured.parked.waiting} stretches are not drawn yet (their models)` : null; };
  let why, frames = 0, on = true; const f = () => { frames++; if (on) requestAnimationFrame(f); }; f(); let ts = performance.now() / 1000; let was = null, f0 = 0, t1 = t0; while ((why = at()) && !(frames - f0 > 900 && performance.now() - t1 > 240000) && performance.now() - t0 < 600000) { if (why !== was) { was = why; f0 = frames; t1 = performance.now(); } /* (gives up on 900 frames without a step on, or after ten minutes in all, with the reason) */ const G = window.__game; if (G?.phys && document.querySelector('.gm-loading')?.hidden) for (let i = 0; i < 20; i++) G.update(1 / 30, (ts += 1 / 30)); /* (its steps, whatever the screen shows) */ await new Promise((ok) => setTimeout(ok, G?.phys ? 20 : 500)); } on = false; console.warn = w0; const s = (performance.now() - t0) / 1000;
  if (why) throw new Error(`physics not ready after ${s.toFixed(0)} s, it waited for: ${why}; ${(frames / s).toFixed(1)} frames a second; warnings: ${warned.slice(-3).join(' | ') || 'none'}`); return +s.toFixed(1); })()"""
# The reason a wait before the expect may stay a fixed wait (tests/test_regress_waits.py: a wait there is a window on
# purpose, never a guess at how long something takes): after __game.exit(), whose teardown is synchronous, the history
# entry it drops and any error the teardown throws land in this window and fail the check.
TEARDOWN = "the game's teardown (its history.back, any error it throws) lands; the expect reads saved values"

AT = "'#at=3119,7510,5.05'"
# Map toggles: ON('id') → is that switch on; the default set the owner chose (the "Sinh động / Lively" preset).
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
# "One feature, one opener" (owner, 2026-11-30): every visible control that opens a feature carries data-opens="<feature>";
# no value may be on two visible elements at once. GONE: the second openers removed that day.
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
              ("data", [("key", "Escape"), ("click", "#btn-data"), ("until", "__app.mode==='analysis' && !!__app.analysis?.view && !!document.querySelector('.an-tabs')", 20000)]),
              ("share", [("key", "Escape"), ("click", "#btn-more"), ("click", "#btn-share"), ("wait", 300)]),
              ("help", [("key", "Escape"), ("click", "#btn-more"), ("click", "#btn-help"), ("wait", 300)]),
              ("notebook", [("key", "Escape"), ("click", "#btn-more"), ("click", "#btn-notebook"), ("until", "!!document.querySelector('.nb-root')"), ("wait", 300), ("key", "Escape"), ("wait", 300)]),
              ("province", [("key", "Escape"), ("key", "Escape"), ("js", "location.hash='#state=DNA'"), ("until", "__app.state.selectedState != null && !document.getElementById('city-panel').hidden", 20000)]),
              ("city", [("js", "location.hash='#city=HN'"), ("until", "__app.state.selectedCity?.id === 'HN' && !document.getElementById('city-panel').hidden", 20000)])]


def one_opener_steps():
    steps = [("settle",)]
    for name, st in ONE_STATES:
        for x in st:
            steps.append(x)
        steps.append(("save", name, ONE_OPENER))
    return steps


ONE_EXPECT = "Object.values(S).every((l) => !l.length) || (console.log(JSON.stringify(S)), false)"
# "No visible overlay overlaps" (round 16: the History chips over the list, the year label over ›, the weather badge
# over the clock all slipped through; round 17: the chips are static in the fixed #conditions row, which is what is checked): every visible top-level floating box (each .panel and the named overlays, not
# inside another one) must not overlap another by more than 2 px, except the pairs in ALLOW (a dialog meant to sit
# over a sheet). Transient popups (search results, menus, the tooltip, modals) are left out.
# the floating set, one definition: web/js/app/layout.js FLOATING (the zoombar avoids the same set)
FLOATING = re.search(r'export const FLOATING = "([^"]+)"', (WEB / "js/app/layout.js").read_text()).group(1)
OVERLAP = r"""((allow) => {
  const SEL = "@FLOATING@";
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
})""".replace("@FLOATING@", FLOATING)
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
                steps=[DAY, ("js", f"import('./dev/sweep.js').then(async (m) => {{ const F = []; for (const o of {frames_js}) F.push(await m.frame(o)); window.__SW = F; }})"),
                       ("until", "!!window.__SW", 120000)],
                expect=f"((F) => {{ const G = (f) => Math.max(0, ...Object.entries(f.biggest || {{}}).filter(([k]) => /^step:40:/.test(k) && !/:(coffee|cracks|ice|marsh|meadow|pasture|pond|suburbGround|suburbBuild)$/.test(k)).map(([, v]) => v));"
                       f" return ({expect}) || (console.log(JSON.stringify(F.map((f) => ({{cam: f.cam, err: f.error, seams: f.seams?.length, flat: f.holes?.flat, labels: f.overlaps?.labels.length, big: f.biggest, ms: f.staticMs}})))), false); }})(window.__SW)")


# The floating boxes at rest: every visible one's rectangle unchanged for 500 ms (a panel opened by a link or a script
# slides in over a few hundred ms, and a data-filled one grows when its data lands; a fixed wait measured some of them
# mid-way on a slow runner). The until's poll keeps the last layout in window.__still.
STILL = ("(() => { const k = [...document.querySelectorAll('" + FLOATING + "')]"
         ".map((e) => { const r = e.getBoundingClientRect(); return e.getClientRects().length ? [r.x, r.y, r.width, r.height].map(Math.round).join() : ''; }).join('|');"
         " const o = window.__still, t = performance.now(); if (!o || o.k !== k) { window.__still = { k, t }; return false; } return t - o.t >= 500; })()")


def overlaps(w, h):
    steps = []
    allow = OVERLAP_ALLOW
    for name, link, js in OVERLAP_STATES:
        steps += [("goto", link)] + ([("js", js)] if js else []) + [("wait", 300), ("until", STILL, 20000)]
        steps += [("save", name, f"{OVERLAP}({allow!r})")]
    return dict(name=f"no visible overlay overlaps at {w}x{h} (home, lens, province, journeys, data hub, guide, pair, split)",
                vp=(w, h), steps=steps,
                expect="Object.values(S).every((l) => !l.length) || (console.log(JSON.stringify(Object.fromEntries(Object.entries(S).filter(([, l]) => l.length)))), false)")


# Every rules-2D gate in models mode too (?twofive=1: the 3D models, the owner's machine), not only the baked sprites the
# headless default draws: the law-sized buildings over TP.HCM were invisible in sprites mode, so no gate saw them. Each
# loop-2D checks file ends with `CHECKS += models_variants(CHECKS)`.
def models_variants(checks):
    out = []
    for c in checks:
        if not c["name"].startswith("rules 2D") or "(models" in c["name"] or "twofive=1" in c.get("url", ""):
            continue
        u = c.get("url", "")
        out.append({**c, "name": c["name"] + " [models]", "url": "?twofive=1" + ("&" + u[1:] if u.startswith("?") else u)})
    return out
