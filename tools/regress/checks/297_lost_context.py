"""tools/regress checks: a lost WebGL context in the 3D game (a driver reset, the graphics process gone): the game notices,
holds still, and stands again in place, with the player, the view, the vehicle and his strength as they were, without a page
load; a second loss soon after the first asks before it builds again; a chip that never answers leaves a way out. Six times in
one session: what is held on the graphics chip and in memory does not grow, and no city that is gone is still held. (mode.js lost, found, rebuild)"""
import os

from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

N = 2 if os.environ.get("GITHUB_ACTIONS") else 6  # losses: the runner there draws in software on four cores and took 1,600 s and more for six; the bicycle and what piles up need six, in our own sandboxes
SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn', pos: {city: 'hn', x: 151.2, y: 28.1, yaw: 3.927}}))"
# (!!: the answer of a wait is kept by the browser driver: with the player's figure as the answer, the check itself held each city it lost)
UP = "!!(window.__game?.world && !__game.broken && !__game.entering && document.querySelector('.gm-loading').hidden && __game.me?.userData.char)"
SPREAD = "(() => { const G = __game; G.update(0, performance.now() / 1000); G.render(); const k = document.createElement('canvas'); k.width = 64; k.height = 40; const x = k.getContext('2d', {willReadFrequently: true}); x.drawImage(G.canvas, 0, 0, 64, 40); const d = x.getImageData(0, 0, 64, 40).data; let s = 0, s2 = 0, n = 0; for (let i = 0; i < d.length; i += 4) { const l = (d[i] + d[i + 1] + d[i + 2]) / 3; s += l; s2 += l * l; n++; } return [Math.round(s / n), Math.round(Math.sqrt(s2 / n - (s / n) ** 2))]; })()"
AT = "[__game.px, __game.py, __game.yaw, __game.pitch, __game.live.car?.st.kind ?? null, Math.round(__game.livingData?.vitals.hp ?? -1)]"
LOSE = "(window.__old ||= []).push(new WeakRef(__game.world)); window.__was = " + AT + "; window.__lose = __game.world.renderer.getContext().getExtension('WEBGL_lose_context'); __lose.loseContext()"
HELD = "(() => { const r = __game.world.renderer.info.memory; return [r.geometries, r.textures]; })()"


# the first picture and the first two rebuilt ones are compared, so all three wait until the square's trees are in their models: a round
# stand-in throws no leaf's shade, and beside a finished picture it read as 14 to 20 of brightness lost. Drawn in software the last of
# the five kinds come over three minutes after the start (187 s and more, 2026-12-28); at most this long. A player on a chip does not
# see them missing: a first entry on an M4 has them all 1.3 s after the game opens (2 of 2, the same day)
TREES = ("until", "(() => { const L = __game.world?.stage?.treeTiles; return !!L?.length && L.every((t) => !t.kind || t.has0); })()", 900000)  # (a waiting time, no measure: the models come one after another, drawn in software on four cores the last tree 190 to 230 s after opening, 320 to 360 s in 2026.12.6; GitHub draws three checks at once on its four)


def lose(i, ask=False):
    """Lose and give back; the third part of the wait is the build."""
    return [("js", LOSE), ("until", "!!__game.broken && !document.querySelector('.gm-loading').hidden", 60000), ("wait", 400, "the game stands still"),
            ("save", f"still{i}", "[__game.raf, __game.broken]"), ("js", "__lose.restoreContext()"),
            *([("until", "!document.querySelector('.gm-loading [data-act=retry]').closest('.gm-loading:not(.gm-stuck)')", 60000), ("wait", 1500, "it does not start by itself"), ("save", "asked", "[__game.broken, __game.lostN]"), ("click", ".gm-loading [data-act=retry]")] if ask else []),
            ("until", UP, 180000), *([TREES] if i < 3 else []), ("wait", 4000, "the late models"), ("save", f"now{i}", f"[__was, {AT}, {SPREAD}, {HELD}]")]


SAME = "((n) => { const [a, b] = S['now' + n]; return Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.6 && Math.abs(a[2] - b[2]) < 0.05 && Math.abs(a[3] - b[3]) < 0.05 && a[4] === b[4] && Math.abs(a[5] - b[5]) <= 12; })"
LIKE = "((n) => Math.abs(S['now' + n][2][0] - S.first[0]) < 14 && Math.abs(S['now' + n][2][1] - S.first[1]) < 14)"
CHECKS = [
    dict(name="lost context: the 3D game stands again in place, six times in a session, on foot and on a bicycle; the second soon after asks; nothing piles up",
         url="#game=hn", ready="!!window.__app", init=CLOCK + "; " + SAVE,
         steps=[("until", UP, 180000), TREES, ("wait", 6000, "the late models"), ("js", "window.__page = 1; __game.livingData.vitals.hp = 71; __game.pitch = 0.3"), ("save", "first", SPREAD), ("save", "held", HELD),
                # (the second right after the first, by the game's clock too: in software the trees between them can take minutes, then it was no longer "soon", the game did not ask, and the click on its button loaded the page anew)
                *lose(1), ("js", "__game.lostAt = performance.now()"), *lose(2, ask=True),
                # (from here each loss counts as long after the last)
                *([] if N < 3 else [("js", "__game.lostAt = -1e9; __game.near = null; const b = __game.live.callBike(__game.px, __game.py, __game.yaw); __game.live.getOn(b, __game.me)"), ("wait", 500, "seated"), *lose(3)]),
                *[x for i in range(4, N + 1) for x in (("js", "__game.lostAt = -1e9"), *lose(i))],
                ("gc",), ("save", "old", "window.__old.filter((r) => r.deref()).length"),
                ("save", "page", "[window.__page, __game.lostN]"),
                # a chip that does not come back: a word and a way out
                ("js", "__game.lostAt = -1e9; " + LOSE), ("until", "__game.broken === 'gone' && !!document.querySelector('.gm-loading.gm-stuck')", 15000), ("save", "gone", "getComputedStyle(document.querySelector('.gm-loading [data-act=retry]')).visibility"),
                # … and does after all: lost once only, it is built again without a question
                ("js", "__lose.restoreContext()"), ("until", UP, 180000), ("save", "late", "__game.lostN"),
                ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         # (what is held after the sixth, against the most of the start and the first two: drawn in software the first count is read while the late models still come in, 66 textures and 136 two and a half minutes later, never still. A set kept at each loss, a tenth of the scene, is over it by the sixth)
         expect=f"{list(range(1, N + 1))}.every((n) => {SAME}(n) && S['still' + n][0] === 0) && [1, 2].every({LIKE})" + (" && S.now3[1][4] === 'bicycle'" if N > 2 else "") + " && S.asked.join() === 'ask,1' && S.page.join() === '1,%d'" % N +
                f" && [0, 1].every((k) => S.now{N}[3][k] <= Math.max(S.held[k], S.now1[3][k], S.now2[3][k]) * 1.3)" + (f" && S.now{N}[3][1] <= S.now4[3][1] * 1.1" if N > 4 else "") +
                " && S.gone === 'visible' && S.old === 0 && S.late === %d || (console.log(JSON.stringify(S)), false)" % (N + 1)),  # (the bound of 1.3 over the first losses: a leak must be some 9 % of the scene per loss to turn it red)
]
