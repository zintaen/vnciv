"""tools/regress checks: the sun's shadows are there on the frame right after a camera cut.

The sun is three's cascaded SunLight (systems/sky.js): its cascades are fitted to the camera, and world.js draws the
shadow map every second frame. A map drawn for the view before a cut, read on the first frame after it, has no shadows
where the new view looks (a camera turned round, a ride, a mode change: one flash of unshaded street). The check cuts
the camera from 200 m above the player's street view down to it at 15:00 (a turn on the spot stays inside the old far
cascade and shows nothing), once on each parity of the map's every-second-frame turn, and compares the lower part of the frame drawn right after the cut with the same view
two frames later (the map then fitted to it): the mean light differs by at most 1.5 of 255.
Game time steps every frame and only the frames that are read are drawn (CI's software GL draws ~1 s a frame).
"""
from regress.common import *  # noqa: F401,F403

_SAVE = ("localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn',"
         " pos: {city: 'hn', x: -140, y: 445, yaw: -0.4}})); localStorage.setItem('vnciv-game-gfx', 'real')")
_RUN = ("(async () => { const G = __game, w = G.world, gl = w.renderer.getContext(), C = w.camera, T = (ms) => new Promise((ok) => setTimeout(ok, ms));"
        " dispatchEvent(new Event('blur')); let ts = performance.now();"
        " const step = (n, drawn = 2) => { for (let i = 0; i < n; i++) { ts += 1000 / 30; G.update(1 / 30, ts / 1000); if (i >= n - drawn) G.render(); } };"
        " let W, H; const size = () => { W = gl.drawingBufferWidth; H = gl.drawingBufferHeight; }; size(); /* (asked again at each picture: it begins at 0.85 of its size on a slow start and grows back) */"
        " const low = () => { G.render(); size(); const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); let s = 0, n = 0;"
        "   for (let y = 0; y < Math.floor(H * 0.45); y += 2) for (let x = 0; x < W; x += 2) { const i = (y * W + x) * 4; s += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]; n++; } return s / n; };"
        " G.look?.force('real'); G.setHour(15); G.pitch = 0.16; G.dist = 7; G.camD = 7; G.yaw = -0.4; step(45, 0); await T(600); step(3, 1);"
        " const p0 = C.position.clone(), q0 = C.quaternion.clone(), out = [];"
        " for (const extra of [0, 1]) {"
        "   C.position.copy(p0).y += 200; C.quaternion.copy(q0); C.updateMatrixWorld(); G.render(); G.render(); for (let i = 0; i < extra; i++) G.render();"
        "   C.position.copy(p0); C.updateMatrixWorld();"
        "   const cut = low(); G.render(); const ref = low(); out.push([Math.round(cut * 10) / 10, Math.round(ref * 10) / 10]); }"
        " return out; })()")
CHECKS = [
    dict(name="shadowcut3d: the sun's shadows are drawn on the first frame after a camera cut (the cascades refitted at once)",
         url="#game=hn", ready="!!window.__app", init=_SAVE,
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 2500, "the player's first view after the load"),
                ("save", "r", _RUN), ("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.r.length === 2 && S.r.every(([c, r]) => Math.abs(c - r) <= 1.5) || (console.log(JSON.stringify(S)), false)"),
]
