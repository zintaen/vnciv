"""tools/regress checks: everything wears the look's own material, also what arrives after the loading screen (look/shade.js track).

In the realistic level a plain (Lambert) material lacks the faint sheen that the sky gives every rough surface. The country's
tiles got theirs only when the whole scene happened to be swept after they came in, so one page load of a tea hill in Sơn La
was a sixth darker than the next (2026-12-28: 36 or 30 of 255). Here the player goes from the town to the open land, the tiles,
the plants and the street tiles come in, and nothing may be left plain. KEEP: the names of what may (none).
"""
from regress.common import *  # noqa: F401,F403

_PLAIN = """(() => { const KEEP = [], W = __game.world, Q = {}, seen = {}; W.scene.traverse((o) => { if (!o.isMesh || !o.material) return; let q = o, up = []; while ((q = q.parent) && q !== W.scene) up.push(q.name || '?');
 const k = `${o.name || o.userData.part || 'mesh'} < ${up.join('/')}`; for (const n of up) seen[n] = (seen[n] || 0) + 1;
 for (const m of [o.material].flat()) if (m?.isMeshLambertMaterial && m.userData.look !== false && !KEEP.includes(o.name)) Q[k] = (Q[k] || 0) + 1; }); return { plain: Q, country: seen.country || 0, cover: seen.cover || 0, tier: __game.look.state().tier }; })()"""
CHECKS = [
    dict(name="one light: in the realistic level nothing is left on a plain material, also what comes in after the loading (the open land, its plants, the street tiles)",
         url="#game=son-la", ready="!!window.__app", vp=(640, 400),
         init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'son-la'})); localStorage.setItem('vnciv-game-gfx', 'real')",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("js", "__game.look.force('real', 1)"), ("wait", 2000, "the first level"),
                ("js", "window.__was = __game.stream.stats.builds; __game.px = -3074; __game.py = 7538"),
                # (drawn in software the 32 tiles take 230 to 245 s, as with the archive before: at 240 s it was red by a hair)
                ("until", "__game.stream.stats.builds > __was + 8 && __game.stream.stats.queued === 0 && __game.world.scene.getObjectByName('cover')?.children.some((m) => m.count > 0)", 480000), ("wait", 3000, "the last of them"),
                ("save", "r", _PLAIN), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.r.tier === 'real' && S.r.country > 50 && S.r.cover > 0 && Object.keys(S.r.plain).length === 0 || (console.log(JSON.stringify(S.r).slice(0, 3000)), false)"),
]
