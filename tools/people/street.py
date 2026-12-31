"""Makes the people of the street (faces.js STREET, and HEADS: head, eyes and hair alone) once and keeps them as web/assets/game/people/street-ID.gz (js/ext/game/people/keep.js).
  python street.py PORT [far] [id …]     (far: the small figures for farther off) needs a server of the repository on PORT and playwright"""
import base64, gzip, json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parents[2] / "web/assets/game/people"
with sync_playwright() as p:
    b = p.chromium.launch(channel="chromium", args=["--use-angle=metal"]); g = b.new_page(); g.on("pageerror", lambda e: print("ERR", e)); g.on("console", lambda m: print("  ", m.text) if "-v" in sys.argv and m.type == "log" else None); g.goto(f"http://127.0.0.1:{sys.argv[1]}/web/dev/bodies.html?pr=1"); g.wait_for_function("window.__ready", timeout=90000)
    if "player" in sys.argv: # (player [mf][012] [garment or hair …]: the player's pieces, faces.js)
        def out(name, s): z = gzip.compress(base64.b64decode(s), 9, mtime=0); assert len(z) < 1e6, (name, len(z)); (OUT / f"{name}.gz").write_bytes(z); print(name, "gz", len(z), flush=True)
        g.expose_function("__out", out); k = sys.argv.index("player")
        for who in [sys.argv[k + 1]] if len(sys.argv) > k + 1 else [s + b for s in "mf" for b in "012"]:
            g.evaluate("""async ([who, only]) => (await import("../../tools/people/player.js")).pieces(D, W, who[0], +who[1], only, (n, u) => { let t = ""; for (let i = 0; i < u.length; i += 32768) t += String.fromCharCode(...u.subarray(i, i + 32768)); return __out(n, btoa(t)); })""", [who, sys.argv[k + 2:]])
        sys.exit(b.close())
    for i in [a for a in sys.argv[2:] if a not in ("-v", "far")] or ([] if "far" in sys.argv else g.evaluate("async () => { const f = await import('../js/ext/game/people/faces.js'); return [...f.STREET, ...f.HEADS].map((s) => s.id); }")):
        s = g.evaluate("""async (id) => { const q = (n) => import(`../js/ext/game/people/${n}.js`), { STREET, HEADS } = await q("faces"), { make } = await q("figure"), { pack } = await q("keep"), { thin } = await import("../../tools/people/thin.js"), face = HEADS.find((s) => s.id === id), m = make(D, W, face || STREET.find((s) => s.id === id)); if (face) m.parts = m.parts.filter(([k]) => k === "head" || k === "eye" || k === "hair"); await thin(m, [1, 2]); const u = pack(m); let t = ""; for (let i = 0; i < u.length; i += 32768) t += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(t); }""", i)
        raw = base64.b64decode(s); z = gzip.compress(raw, 9, mtime=0); assert len(z) < 1e6, (i, len(z)); (OUT / f"street-{i}.gz").write_bytes(z); print(i, len(raw), "gz", len(z))
    if "far" in sys.argv or len(sys.argv) == 2: # (all of them as the crowd draws those farther off, in three files)
        s = g.evaluate("""async () => { const q = (n) => import(`../js/ext/game/people/${n}.js`), { STREET } = await q("faces"), { kept, box } = await q("keep"), { far } = await import("../../tools/people/far.js"), parts = [], fits = {}; for (const s of STREET) for (const id of s.as) { const { out, ...fit } = await far(D, W, await kept(await fetch(`../assets/game/people/street-${s.id}.gz`)), id); fits[id] = fit; out.forEach((g, i) => parts.push([id, String(i + 1), g])); console.log(id, out.map((g) => g.index.count / 3).join(" ")); } const all = Object.keys(fits), third = Math.ceil(all.length / 3); return [0, 1, 2].map((k) => { const u = box(parts.filter((p) => Math.floor(all.indexOf(p[0]) / third) === k), k ? {} : { fits }); let t = ""; for (let i = 0; i < u.length; i += 32768) t += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(t); }); }""")
        for k, x in enumerate(s): z = gzip.compress(base64.b64decode(x), 9, mtime=0); assert len(z) < 1e6, len(z); (OUT / f"street-far{k}.gz").write_bytes(z); print("far", k, "gz", len(z))
    (OUT / "bones.json").write_text(json.dumps({"bones": g.evaluate("D.bones")}, separators=(",", ":"))); b.close()
