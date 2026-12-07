"""tools/regress checks: links and history."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # --- links and history ---
    dict(name="slow extensions: a deep link keeps view=city (an old year= is dropped)", url="#lens=density&city=SG&view=city&year=2019",
         slow=["/js/ext/explore/index.js", "/js/ext/cityView/index.js"], steps=[("until", "__app.mode==='city' && !location.hash.includes('year=')", 30000)],
         expect="location.hash.includes('view=city') && !location.hash.includes('year=') && __app.mode==='city'"),
    dict(name="back/forward into an advisor restores the same link",
         steps=[("js", "__app.selectCity('SG')"), ("wait", 1500), ("js", "__app.advisors.open('economy')"), ("until", "__app.mode==='advisor' && location.hash.includes('advisor=economy')", 20000),
                ("js", "window.__h0=location.hash"), ("js", "history.back()"), ("wait", 1500), ("js", "history.forward()"), ("until", "__app.mode==='advisor' && location.hash===window.__h0", 20000)],
         expect="__app.mode==='advisor' && location.hash===window.__h0"),
    # (the link's rewrite lands with the explore extension, a few ms either side of READY: on main 1 of 3 local runs
    # under CPU ×4 read the hash 7 ms before it, so wait for it, up to 10 s, instead of racing it)
    dict(name="an old forest_loss link with a year shows the lens as published (2001–2025), the year dropped", url="?lang=en#lens=forest_loss&year=2003",
         steps=[("until", "!location.hash.includes('year=')", 10000)],
         expect="__app.state.lens?.id==='forest_loss' && !location.hash.includes('year=') && !/Forest loss in 2003/.test(document.getElementById('lens-area').innerText)"
                " || (console.log(JSON.stringify({ lens: __app.state.lens?.id, hash: location.hash, area: document.getElementById('lens-area').innerText.slice(0, 200) })), false)"),
]
