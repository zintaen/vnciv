"""tools/regress checks: the lens-loading window (lenses_index.json still downloading)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # --- the lens-loading window (lenses_index.json still downloading) ---
    dict(name="while lenses load: the Sources tab and the national report are clean, a pasted lens link waits and then applies",
         slow=["/data/lenses_index.json"], delay=8, ready="!!window.__app", steps=[
             ("save", "early", "__app.data.lenses.lenses.length"), ("js", "__app.pedia.open('Lenses')"), ("until", "!!document.querySelector('.an-dock .pd-body')"),
             ("save", "pedia", "/\\(\\)|undefined|NaN/.test(document.querySelector('.an-dock .pd-body').innerText)"),
             ("key", "Escape"), ("click", "#btn-data"), ("until", "!!document.querySelector('.an-dock .yr-root')"), ("save", "report", "/undefined|NaN/.test(document.querySelector('.yr-root').innerText)"), ("key", "Escape"),
             ("js", "location.hash='#lens=poverty&city=26'"), ("wait", 1500, "the link must keep lens= while the index downloads: a window, nothing to wait on"), ("save", "hash", "location.hash.includes('lens=poverty')"),
             ("until", "__app.data.lenses.lenses.length>0"), ("until", "__app.state.lens?.id==='poverty' && __app.state.selectedCity?.id==='26' && !document.getElementById('legend').hidden", 20000)],
         expect="S.early===0 && !S.pedia && !S.report && S.hash && __app.state.lens?.id==='poverty' && __app.state.selectedCity?.id==='26' && !document.getElementById('legend').hidden"),
    dict(name="while a lens's values load: the link keeps the lens, then it applies; a lens picked meanwhile wins",
         url="#lens=poverty", slow=["/data/lens/poverty.json", "/data/lens/gini.json"], delay=4, ready="!!window.__app", steps=[
             ("wait", 500, "the link must keep lens= while the values download: a window, nothing to wait on"), ("save", "early", "[__app.state.lens?.id ?? null, location.hash.includes('lens=poverty')]"),
             ("until", "__app.state.lens?.id==='poverty'"), ("js", "__app.setLens('gini')"), ("js", "__app.setLens('density')"), ("wait", 5500, "gini's values arrive 4 s late: the window lets them land, and density must still win")],
         expect="S.early[1] && __app.state.lens?.id==='density' && location.hash.includes('lens=density') && !document.getElementById('legend').hidden"),
    dict(name="typhoons lens: the data hub stays clickable on a phone", url="#lens=disasters", vp=(390, 844), phone=True,
         steps=[("click", "#btn-more-b"), ("click", "#btn-data-m"), ("until", "__app.analysis.view!=null", 10000)], expect="__app.analysis.view!=null"),
]
