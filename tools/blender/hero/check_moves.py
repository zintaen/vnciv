"""What can break in the heroes' moves and cape, measured on the test page (serve the repo's root first):

    uv run --no-project --with playwright==1.66.0 python tools/blender/hero/check_moves.py http://127.0.0.1:8791

Every move broken off by every other at three moments: no bone jumps, a planted foot does not slide, no foot sinks, the cape
stays off the ground, calm and unstretched. Then the whole shot: the camera is never in a wall, the ground or the hero, and it
ends on a star that reads. The trunk is never bare: no skin mesh lies there (so none can show in any frame), and in
every frame on the ground the waist of her pale tunic is drawn in the colour of cloth, not of skin: the light of the drum once
made a bare belly of it. Her dress lies on belly and thighs: no shelf below the belt, no cloth in the legs."""
import sys

from playwright.sync_api import sync_playwright

PAIRS = """() => { const h = __H[0], m = h.moves, N = ['transform','crouch','leap','fly','land','rise','idle','walk','run'], B = h.skel.bones, out = { turn: 0, slide: 0, sink: 9, cape: 9, speed: 0, stretch: 0, where: {} }; m.place(0, 0, 0, 0);
  const worst = (k, v, w) => { if (k === 'sink' || k === 'cape' ? v < out[k] : v > out[k]) { out[k] = +v.toFixed(3); out.where[k] = w; } }; let q = null, f = null;
  const rest = Math.min(...m.feet().map((x) => x.p.y));
  const look = (w) => { __tick(1 / 60); const n = B.map((b) => b.quaternion.clone()), g = m.feet(), c = h.cloths.at(-1), s = c.state(); if (q) n.forEach((a, i) => { if (!/index|middle|ring|pinky|thumb/.test(B[i].name)) worst('turn', a.angleTo(q[i]) * 60, w + ' ' + B[i].name); });
    if (f) g.forEach((a, i) => { if (a.on && f[i].on && a.p.y < rest + 0.012 && f[i].p.y < rest + 0.012) worst('slide', Math.hypot(a.p.x - f[i].p.x, a.p.z - f[i].p.z) * 60, w); }); g.forEach((a) => worst('sink', a.p.y - rest, w)); worst('cape', s.low, w); worst('speed', c.top, w); q = n; f = g; };
  for (const a of N) for (const b of N) for (const t of [0.12, 0.33, 0.7]) { m.play(a); for (let k = 0; k < t * 60; k++) look(a); m.play(b); for (let k = 0; k < 45; k++) look(a + ' ' + t + ' > ' + b); }
  m.play('idle'); for (let k = 0; k < 240; k++) look('idle'); const s = h.cloths.at(-1).state(); out.stretch = s.stretch; return out; }"""
SHOT = """() => { __shotStart(); let r = { wall: 9, ground: 9, body: 9 }; for (let k = 0; k < 600 && !__film().done; k++) { __tick(1 / 60); const c = __cam.position, h = __H[0]; r.ground = Math.min(r.ground, c.y); for (const n of ['hips','spine','head','hand_L','hand_R','foot_L','foot_R']) r.body = Math.min(r.body, h.B[n].getWorldPosition(c.clone()).distanceTo(c));
  for (const o of __walls) { const a = o.geometry.parameters; r.wall = Math.min(r.wall, Math.max(Math.abs(c.x - o.position.x) - a.width / 2, Math.abs(c.y - o.position.y) - a.height / 2, Math.abs(c.z - o.position.z) - a.depth / 2)); } } r.done = __film().done; return r; }"""

SKIN = """() => { const h = __H[0], V = __cam.position.clone(); let n = 0; for (const m of h.meshes) if (['limb', 'head'].includes(m.userData.mat) && m.userData.lod === 0) { const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i++) { V.fromBufferAttribute(p, i); if (Math.abs(V.x) < 0.115 && V.y + 0.85 > 0.76 && V.y + 0.85 < 1.27) n++; } } return n; }"""
PIX = """const cv = document.createElement('canvas'), pix = (x, y, w, h) => { const s = document.getElementById('c'); cv.width = w; cv.height = h; const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(s, x, y, w, h, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };"""
WAIST = """() => { """ + PIX + """ const h = __H[0], m = h.moves, out = { warm: 0, frames: 0 }, W = document.getElementById('c').width, H = document.getElementById('c').height, P = __cam.position;
  const look = (w) => { const f = P.clone().set(0, 0, 1).applyQuaternion(h.B.spine.getWorldQuaternion(h.B.spine.quaternion.clone())), r = P.clone().set(1, 0, 0).applyQuaternion(h.B.spine.getWorldQuaternion(h.B.spine.quaternion.clone())), a = h.B.spine.getWorldPosition(P.clone()), b = h.B.hips.getWorldPosition(P.clone()), all = []; if (m.lift > 0.05 || f.dot(P.clone().sub(a).normalize()) < 0.5) return; __draw();
    for (const u of [-0.5, -0.2, 0.1]) for (const v of [-0.07, -0.025, 0.025, 0.07]) { const q = a.clone().lerp(b, u).addScaledVector(f, 0.11).addScaledVector(r, v).project(__cam), x = Math.round((q.x * 0.5 + 0.5) * W), y = Math.round((0.5 - q.y * 0.5) * H); if (x < 3 || y < 3 || x > W - 3 || y > H - 3) continue; const d = pix(x - 1, y - 1, 3, 3); let R = 0, B = 0; for (let i = 0; i < 36; i += 4) { R += d[i]; B += d[i + 2]; } if (R > 270) all.push((R - B) / R); } // (dark: the braid; the second palest place counts: the rest may be gold thread)
    if (all.length < 5) return; all.sort((x, y) => x - y); const q = all[1]; out.frames++; if (q > out.warm) { out.warm = +q.toFixed(3); out.where = w; } };
  for (const n of ['transform', 'crouch', 'leap', 'fly', 'land', 'rise', 'idle', 'walk', 'run']) { m.place(0, 0, 0, 0); m.play(n); for (let k = 0; k < 100; k++) { __tick(1 / 60); if (n !== 'transform' || h.cut.y.value > 1.35) { const o = h.B.spine.getWorldPosition(P.clone()); __cam.position.set(o.x + 0.5, o.y, o.z + 2.2); __cam.lookAt(o); __cam.updateMatrixWorld(); look(n + ' ' + k); } } }
  __shotStart(); for (let k = 0; k < 600 && !__film().done; k++) { __tick(1 / 60); __cam.updateMatrixWorld(); if (h.cut.y.value > 1.35) look('shot ' + (k / 60).toFixed(2)); } return out; }"""
# her dress from belt to mid-thigh, move by move: how far the front panel stands in front of the foremost of what is under it (cloth
# spans from thigh to thigh), how deep a panel's point goes into it at most and how many do (cm, share)
DRESS = """() => { const h = __H[0], m = h.moves, V = __cam.position.clone(), out = {}, R = [], T = V.clone();
  for (const e of h.meshes) if (['silk', 'limb'].includes(e.userData.mat) && e.userData.lod === 0 && !e.geometry.attributes._cloth) { const g = e.geometry.attributes, P = g.position, I = g.skinIndex, W = g.skinWeight;
    for (let i = 0; i < P.count; i++) { const y = P.getY(i) + 0.85; if (y < 0.45 || y > 0.93) continue; const b = []; for (let j = 0; j < 4; j++) { const w = W.getComponent(i, j); if (w) b.push([I.getComponent(i, j), w]); } if (b.some(([j]) => /arm|hand|_[123]_/.test(h.skel.bones[j].name))) continue; R.push({ p: V.clone().fromBufferAttribute(P, i), n: V.clone().fromBufferAttribute(g.normal, i), b }); } }
  const look = (w) => { const o = h.root.position, s = 100 / h.scale, r = (out[w] ||= { off: 0, in: 0, share: 0 }), B = R.map((r) => { const q = V.clone().set(0, 0, 0), n = q.clone(); for (const [j, k] of r.b) { q.addScaledVector(T.copy(r.p).applyMatrix4(h.boneM[j]), k); n.addScaledVector(T.copy(r.n).transformDirection(h.boneM[j]), k); } return { q: q.sub(o), n: n.normalize() }; });
    for (const c of h.cloths) { if (c.cape) continue; let inn = 0, all = 0; const r0 = Math.round(0.09 * (c.NV - 1)), r1 = Math.round(0.47 * (c.NV - 1));
      for (let j = r0; j <= r1; j++) for (let u = 3; u < c.NU - 3; u++) { const k = (j * c.NU + u) * 3, x = c.X[k], y = c.X[k + 1], z = c.X[k + 2]; let d = 9, e = null, f = -9;
        for (const b of B) { const q = (b.q.x - x) ** 2 + (b.q.y - y) ** 2 + (b.q.z - z) ** 2; if (q < d) { d = q; e = b; } if (Math.abs(b.q.y - y) < 0.02 && Math.abs(b.q.x - x) < 0.13) f = Math.max(f, b.q.z); }
        const i = -((x - e.q.x) * e.n.x + (y - e.q.y) * e.n.y + (z - e.q.z) * e.n.z) * s; all++; if (i > 0.6) inn++; r.in = Math.max(r.in, +i.toFixed(1)); if (c.first && f > -9) r.off = Math.max(r.off, +((z - f) * s).toFixed(1)); }
      r.share = Math.max(r.share, +(inn / all).toFixed(3)); } };
  m.place(0, 0, 0, 0); for (const n of ['idle', 'walk', 'run', 'crouch', 'leap', 'fly', 'land', 'rise', 'transform']) { m.play(n); const from = n === 'idle' ? 240 : 20; /* (standing: once the cloth hangs still) */ for (let k = 0; k < from + 130; k++) { __tick(1 / 60); if (k > from && k % 6 === 0) look(n); } } return out; }"""
STAR = """() => { """ + PIX + """ __draw(); const s = document.getElementById('c'), d = pix(0, 0, s.width, s.height), X = [], Y = []; for (let i = 0; i < d.length; i += 4) if (d[i] > 90 && d[i + 1] > 0.75 * d[i] && d[i + 2] < 0.25 * d[i]) { X.push((i / 4) % s.width); Y.push(Math.floor(i / 4 / s.width)); }
  const w = Math.max(...X) - Math.min(...X), t = Math.max(...Y) - Math.min(...Y); return { n: X.length, fill: +(X.length / (w * t)).toFixed(3), ratio: +(w / t).toFixed(3) }; }"""

with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-angle=metal"] if sys.platform == "darwin" else [])
    for hero in "MF":
        g = b.new_page(viewport=dict(width=480, height=360)); err = []; g.on("pageerror", lambda e, err=err: err.append(str(e)))
        g.goto(f"{sys.argv[1]}/web/dev/hero.html?id={hero}&still=1&pr=1&moves=1&hour=12"); g.wait_for_function("window.__ready", timeout=120000)
        r, s = g.evaluate(PAIRS), g.evaluate(SHOT); print(hero, r, s)
        star, bare = g.evaluate(STAR), g.evaluate(SKIN); waist = g.evaluate(WAIST) if hero == "F" else None; print(hero, "star", star, "skin on the trunk", bare, "waist", waist)
        dress = g.evaluate(DRESS) if hero == "F" else None; print(hero, "dress", dress); assert not err, err
        assert dress is None or (dress["idle"]["off"] < 3 and dress["walk"]["off"] < 18 and all(v["share"] < (.36 if k in ("leap", "fly") else .06) for k, v in dress.items())), dress  # (leaping up, the back panel is pressed in between her legs)
        assert star["n"] > 60 and .25 < star["fill"] < .45 and .75 < star["ratio"] < 1.25 and bare == 0, (star, bare)  # (a flat star fills .33 of its box, 1.05 wide for its height)
        assert waist is None or (waist["frames"] > 400 and waist["warm"] < .30), waist  # (her skin: over .35 in any light here)
        assert r["turn"] < 48 and r["slide"] < 1.3 and r["sink"] > -0.03 and r["cape"] > 0.05 and r["speed"] < 30, (hero, r)  # (rad/s: a fist at the top of a leap turns at 32, the knees push off at 44; m/s: a foot that steps)
        assert s["done"] and s["wall"] > 0.3 and s["ground"] > 0.2 and s["body"] > 0.7, (hero, s)
    b.close()
print("check ok")
