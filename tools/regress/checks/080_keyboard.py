"""tools/regress checks: keyboard, Esc order, focus."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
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
             ("until", "!document.querySelector('.hl-card').hidden", 10000), ("save", "card0", "!document.querySelector('.hl-card').hidden"), ("key", "Escape"),
             ("save", "a", "[document.querySelector('.hl-card').hidden, __app.state.selectedState != null]"), ("key", "Escape"),
             ("save", "b", "__app.state.selectedState"),
             ("js", "__app.explore.seasons.open()"), ("until", "__app.analysis.view === 'when' && __app.explore.seasons.on", 10000),
             ("save", "c0", "__app.explore.seasons.on"), ("key", "Escape"), ("wait", 300), ("save", "c", "__app.explore.seasons.on")],
         expect="S.card0 && S.a.join()==='true,true' && S.b==null && S.c0===true && S.c===false || (console.log(JSON.stringify(S)), false)"),
    dict(name="city view esc keeps at= and returns focus to its button", url="#city=HN",
         steps=[("settle",), ("js", "window.__at=new URLSearchParams(location.hash.slice(1)).get('at')"), ("click", ".cv-open"),
                ("until", "__app.mode==='city'"), ("wait", 1200), ("key", "Escape"), ("until", "__app.mode===null && !location.hash.includes('view=city') && document.activeElement.classList.contains('cv-open')", 10000)],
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
         steps=[("click", "#btn-more"), ("click", "#btn-lang"), ("wait", 1500), ("until", READY), ("until", "document.documentElement.lang==='en' && __app.state.lens?.id==='income' && __app.state.selectedCity?.id==='SG'", 20000)],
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
]
