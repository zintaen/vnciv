"""tools/regress checks: no empty frame when the render size changes (found by the physics stream 2026-12-24: the look's
ladder, look/shade.js, sized the canvas after the scene was drawn into it, one black frame per step)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: RUN_CLOCK, TEARDOWN, …)

# The real ladder on a stepped clock (240 ms a frame: late, so it steps down), a dynamic-resolution step among them; the
# canvas's middle is read right after each draw, in the same task, as the browser would show it.
_RUN = ("(() => { const G = __game, W = G.world, gl = W.renderer.getContext(), c = W.renderer.domElement, px = new Uint8Array(64 * 64 * 4), now = performance.now, out = { frames: 0, empty: 0, sizes: [] };"
        " let t = now.call(performance); performance.now = () => t; try { G.look.set('real');"
        "   for (let i = 0; i < 60; i++) { t += 240; if (i === 5) W.chain()?.setDrs?.(0.84); W.draw(16);"
        "     if (out.sizes.at(-1) !== c.width) out.sizes.push(c.width);"
        "     gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels((c.width >> 1) - 32, (c.height >> 1) - 32, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, px);"
        "     out.frames++; if (!px.some((v, j) => j % 4 < 3 && v > 0)) out.empty++; }"
        " } finally { delete performance.now; } return out; })()")

CHECKS = [
    dict(name="resize3d: no frame is empty while the ladder and the dynamic resolution change the render size",
         url="#game=hn", ready="!!window.__app",
         init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'})); " + RUN_CLOCK,
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, "the player's first view after the load"),
                ("save", "r", _RUN), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.r.sizes.length >= 3 && S.r.empty === 0 || (console.log(JSON.stringify(S.r)), false)"),
]
