"""tools/regress checks: the weather is seen in the sky, not in a darker street (owner, 2026-12-27: the real weather of the
hour stays, its light differs only slightly from a clear day's).

The street's lower half (road, pavement, house fronts: no sky) at 10:00, the same view in three weathers:
- a closed grey sky: its mean light within 10 % of the clear day's (until then 0.6 of it), its colours not washed out (the
  saturation of its most coloured twentieth, clothes, signs, leaves: at least 0.8 of the clear day's; grey paving only loses the sun's tint);
- hard rain: at least 0.75 of the clear day's (a wet road is darker by itself).
"""
import importlib.util
from pathlib import Path

from regress.common import *  # noqa: F401,F403

_spec = importlib.util.spec_from_file_location("regress.checks._light_for_weather", Path(__file__).with_name("260_light3d.py"))
_L = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_L)
_RUN = ("(async () => { " + _L._COMMON +
        " G.look?.force('real'); G.applyClock = async () => {}; G.setHour(10); const out = [];"
        " for (const [rain, cloud] of [[0, 15], [0, 100], [1, 100]]) {"
        "  G.rainFix = rain; w.setWeather({ rain, cloud }); step(rain ? 120 : 45); await T(600); step(2);"
        "  const px = grab(); let l = 0, n = 0; const c = [];"
        "  for (let y = 0; y < H * 0.5; y += 2) for (let x = 0; x < W; x += 2) { const i = (y * W + x) * 4, m = Math.max(px[i], px[i + 1], px[i + 2]); l += luma(px, i); c.push(m > 25 ? 1 - Math.min(px[i], px[i + 1], px[i + 2]) / m : 0); n++; }"
        "  out.push([Math.round(l / n * 10) / 10, Math.round(c.sort((a, b) => b - a).slice(0, n / 20 | 0).reduce((a, b) => a + b) / (n / 20 | 0) * 1000) / 1000]); }"
        " return out; })()")
CHECKS = [
    dict(name="weather light: a street under a closed grey sky is as bright as on a clear day (within 10 %) and keeps its colours, in hard rain at least 0.75 as bright",
         url="#game=hn", ready="!!window.__app", init=_L._SAVE(-140, 445, -0.4), vp=(640, 400),
         steps=[_L._LOADED, ("wait", 2500, "the player's first view after the load"),
                ("js", "__game.pitch = 0.16; __game.dist = 7; __game.camD = 7; __game.yaw = -0.4"), ("save", "r", _RUN)] + _L._END,
         expect="(([c, o, r]) => Math.abs(o[0] / c[0] - 1) <= 0.1 && o[1] >= 0.8 * c[1] && r[0] >= 0.75 * c[0])(S.r) || (console.log(JSON.stringify(S)), false)"),
]
