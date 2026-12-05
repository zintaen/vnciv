"""tools/regress checks: 'Lúc này': the one home of the live feeds (owner, 2026-11-30, round 2)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # --- "Lúc này": the one home of the live feeds (owner, 2026-11-30, round 2) ---
    dict(name="Lúc này: the live feeds' only opener (its switches, not the panel's or search's; no preset turns one on); an old layers=weather link opens the weather figures",
         url="?lang=en",
         steps=[("settle",), ("click", ".now-badge .cond-btn"), ("wait", 300),
                ("save", "sw", "[...document.querySelectorAll('.now-badge .now-t')].map((b) => b.dataset.item + '=' + b.getAttribute('aria-pressed')).join()"),
                ("click", ".now-t[data-item='air']"), ("until", f"{ON}('now-aq') === true", 10000),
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
         steps=[("settle",), ("until", "!document.querySelector('.now-alert').hidden", 15000), ("js", "__app.ui.applyPreset('clean')"), ("wait", 500, "the alert must still show after the preset turns the switch off: a window, nothing to wait on"),
                ("save", "a", f"[document.querySelector('.now-alert').innerText, {ON}('now-quakes'), __app.ui.mapPreset()]")],
         expect="/Strong earthquake M 5.6/.test(S.a[0]) && !/3.1/.test(S.a[0]) && S.a[1]===false && S.a[2]==='clean' || (console.log(JSON.stringify(S)), false)"),
    dict(name="city banners follow the preset: the name (Gọn), the name and one figure (Sinh động), every figure (Toàn cảnh); the 29 former seats name only, no (tỉnh cũ)",
         steps=[("settle",), ("save", "d", "[__app.state.mapDetail]"),
                ("js", "__app.ui.applyPreset('clean')"), ("wait", 300), ("js", "window.__d0 = __app.state.mapDetail"),
                ("js", "__app.ui.applyPreset('everything')"), ("wait", 300), ("js", "window.__d2 = __app.state.mapDetail"),
                ("save", "f", "[__app.state.bannerNameOnly.size, __app.state.cities.filter((c) => /former|tỉnh cũ/.test(c.name)).length]")],
         expect="S.d[0]===1 && window.__d0===0 && window.__d2===2 && S.f.join()==='29,0' || (console.log(JSON.stringify(S), __d0, __d2), false)"),
    dict(name="data overlays are themes: one at a time with the lenses, a legend with resolution and year, not layer rows",
         steps=[("settle",), ("click", "#btn-lenses"), ("wait", 300), ("click", "[data-overlay='commune_density']"), ("until", f"{ON}('communes-density') === true && /2025/.test(document.querySelector('#legend .lg-year')?.textContent || '')", 20000),
                ("save", "ov", f"[{ON}('communes-density'), __app.state.lens?.id ?? null, document.querySelector('#legend .lg-year')?.textContent || '', "
                               "!!document.querySelector('#lens-picker .ml-row[data-toggle=\"communes-density\"]')]"),
                ("js", "__app.setLens('income')"), ("until", "__app.state.lens?.id==='income'", 20000)],
         expect=f"S.ov[0]===true && S.ov[1]===null && /2025/.test(S.ov[2]) && S.ov[3]===false && {ON}('communes-density')===false && __app.state.lens?.id==='income' "
                "|| (console.log(JSON.stringify(S)), false)"),
]
