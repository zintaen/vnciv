"""tools/regress checks: at= links."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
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
         steps=[("wait", 2500), ("js", "__app.setLens('poverty')"), ("wait", 1200), ("js", "__app.hash.flush()"), ("reload",), ("until", "__app.mode==='advisor' && __app.state.lens?.id==='poverty'", 20000)],
         expect="__app.state.lens?.id==='poverty' && __app.advisors.current==='culture' && __app.mode==='advisor'"),
]
