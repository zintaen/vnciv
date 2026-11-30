"""tools/regress checks: P1 'Hôm nay ở quê bạn' (ext/home: the welcome card's home)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # --- P1 "Hôm nay ở quê bạn" (ext/home: the welcome card's home) ---
    dict(name="home (P1): today in the home province (lunar date, rằm / mùng 1, weather or its stale note, Vietnam time labelled), no opener of its own; ✕ hides it until tomorrow",
         url="?lang=en", init="localStorage.setItem('vnciv-home', JSON.stringify({p: 'LCA', asked: 1}))",
         steps=[("settle",), ("js", "__app.homeToday.show()"), ("until", "!!document.querySelector('.hm-card .hm-fly')"),
                ("save", "t", "document.querySelector('.hm-card').textContent"), ("save", "opens", "document.querySelectorAll('.hm-card [data-opens]').length"),
                ("click", ".hm-card .hm-x"), ("save", "after", "[!!document.querySelector('.hm-card'), JSON.parse(localStorage.getItem('vnciv-home')).hid.length]")],
         expect="/Lào Cai/.test(S.t) && /lunar month/.test(S.t) && /Rằm/.test(S.t) && /Vietnam time/.test(S.t) && /(°C|No fresh weather)/.test(S.t) && S.opens === 0"
                " && S.after.join() === 'false,10' || (console.log(JSON.stringify(S)), false)"),
]
