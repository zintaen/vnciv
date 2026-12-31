"""joint_time.py BASE [scene]: what the last step over the joints (people/limits.js) costs in the game itself: the same crowd, by turns 120 drawn pictures with it and 120 without
(an empty joint list per figure). Prints the milliseconds of all figures' update a picture, each pair, and their mean difference. Alone on the machine, on a real graphics chip."""
import os, sys, statistics as st
from playwright.sync_api import sync_playwright
base, scene = (sys.argv[1:] + ["hcm"])[:2] if len(sys.argv) > 1 else ("http://127.0.0.1:8797/web/", "hcm")
JS = """async (pairs) => { const C = await import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => /ext\\/game\\/chars\\.js/.test(n)) || './js/ext/game/chars.js'), P = Object.getPrototypeOf(C.character('man', { lod: 1, hat: null })), was = P.update; let on = true, ms = 0, n = 0;
  P.update = function (dt) { const full = this.J; if (!on) this.J = []; const t = performance.now(); try { return was.call(this, dt); } finally { ms += performance.now() - t; n++; if (!on) this.J = full; } };
  const pics = (k) => new Promise((ok) => { let i = 0; const f = () => (++i > k ? ok() : requestAnimationFrame(f)); requestAnimationFrame(f); }), run = async (x) => { on = x; await pics(20); ms = n = 0; const t = performance.now(); await pics(120); return { ms: ms / 120, who: n / 120, frame: (performance.now() - t) / 120 }; }, out = [];
  try { for (let i = 0; i < pairs; i++) { const a = i % 2, p = {}; p[a ? 'on' : 'off'] = await run(!!a); p[a ? 'off' : 'on'] = await run(!a); out.push(p); } } finally { P.update = was; } return out; }"""
with sync_playwright() as p:
    b = p.chromium.launch(channel="chromium", args=["--use-angle=metal"]); g = b.new_page(viewport=dict(width=1280, height=720), bypass_csp=True, service_workers="block"); g.on("pageerror", lambda e: print("ERR", str(e)[:300]))
    g.goto(f"{base.rstrip('/')}/#game={scene}"); g.wait_for_function("window.__game?.world && document.querySelector('.gm-loading')?.hidden", timeout=300000); g.wait_for_timeout(20000)
    o = g.evaluate(JS, int(os.environ.get("PAIRS", 10))); b.close()
for x in o: print("figures %.0f  update ms: with %.2f without %.2f  picture ms: %.1f / %.1f" % (x["on"]["who"], x["on"]["ms"], x["off"]["ms"], x["on"]["frame"], x["off"]["frame"]))
d = [x["on"]["ms"] - x["off"]["ms"] for x in o]; assert o[0]["on"]["who"] > 5, "nobody in the street"; print("the joints' step: mean %.2f ms a picture, from %.2f to %.2f, of %.2f; %.0f figures" % (st.mean(d), min(d), max(d), st.mean(x["on"]["ms"] for x in o), st.mean(x["on"]["who"] for x in o)))
