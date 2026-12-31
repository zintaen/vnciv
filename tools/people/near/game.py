"""game.py BASE NAME [stills|film|probe]: the near woman in the game's own street, with its light, its ground and its air. Pictures go to $OUT.
(Settings may also stand among the arguments.) AT=x,y,yaw where she stands (metres of the city, compass radians), HOUR=7.5,16.3,19 (Vietnam), WEAR=silk,tunic,guoc COL=json PAT=suffix, VIEWS=..., SPEED=1.1"""
import base64, json, os, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

for a in [a for a in sys.argv[1:] if a.split('=')[0].isupper() and '=' in a]: sys.argv.remove(a); os.environ.update([a.split('=', 1)])
E = os.environ.get
base, name, mode = sys.argv[1].rstrip("/"), sys.argv[2], (sys.argv[3] if len(sys.argv) > 3 else "stills")
OUT = Path(E("OUT", "g")); OUT.mkdir(parents=True, exist_ok=True)
AT = [float(v) for v in E("AT", "461,106,1.2").split(",")]
VIEWS = dict(A=(4.2, 0, 1.05, .82, 24), B=(4.2, 1.57, 1.05, .82, 24), C=(4.2, 3.14, 1.05, .82, 24), E=(4.2, -1.57, 1.05, .82, 24), D=(1.5, .35, 1.34, 1.18, 28), F=(.95, .3, 1.50, 1.42, 24), S=(1.5, -.8, 1.12, 1.0, 26), T=(1.6, 2.6, 1.3, 1.15, 28), far=(15, .5, 1.6, .9, 14), mid=(6, .6, 1.5, .85, 34), up=(.02, 0, 22, 0, 50))  # metres away, round her from the front, eye height, height looked at, angle
INIT = """localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050'}, stamps: {}, city: 'hcm', pos: {city: 'hcm', x: %s, y: %s, yaw: %s}}));
{ const p0 = performance.now(), at = Date.parse('2027-01-15T00:00:00+07:00') + %s * 3600e3; Date.now = () => at + (performance.now() - p0); }"""
LOAD = """async ({ at, wear, col, pat }) => { const G = __game, w = G.world, v = '?' + Date.now(), q = (n) => import(`./js/ext/game/people/${n}.js`), A = (f) => fetch(`./assets/game/people/${f}${v}`);
 const [{ kept }, { dress }, { near, pictures, worn }, { loadBase }] = await Promise.all(['keep', 'figure', 'near', 'street'].map(q)), D0 = await loadBase(async (p) => fetch('./assets/game/people/' + p));
 const list = [['strands', 'near-strands.webp'], ['skin', 'near-w24-skin.jpg', true], ['body', 'near-w24-body.jpg', true]]; for (const n of wear) if ((await A(`near-${n}.jpg`)).ok) list.push([n, `near-${n}${n === 'tunic' ? pat : ''}.jpg`, true], [n + 'H', `near-${n}-h.jpg`]);
 const pic = await pictures(A, list), ms = await Promise.all(['w24', 'w24-hair', ...wear].map(async (n) => kept(await A(`near-${n}.gz`)))), made = { ...ms[0], parts: worn(ms.flatMap((x) => x.parts)) };
 const f = dress(D0.D, D0.M, made, { near: near(pic, D0.D.bones.length, col), look: { tone: '#c9a58d', hair: '#0e0b0a' }, move: { phase: 0.3, easy: 1 } }), B = D0.D.bone;
 for (let t = 0; t < 180; t++) f.mover.update(1 / 60, 0); f.place();
 f.object.visible = true; w.scene.add(f.object); let wall = Date.now(), ts = performance.now() / 1000; Date.now = () => wall; dispatchEvent(new Event('blur')); G.loop?.stop?.();
 const N = window.N = { f, x: at[0], y: at[1], yaw: at[2], dist: 0, step: async (n) => { for (let i = 0; i < n; i++) { wall += 1000 / 30; G.update(1 / 30, (ts += 1 / 30)); if (i % 10 === 9) await new Promise((k) => setTimeout(k, 0)); } },
  // she walks along her own way; the ground under her is the game's
  go: (dt, v, turn = 0) => { const m = f.mover; for (let i = 0; i < 2; i++) { m.update(dt / 2, v, turn); } f.place(); const o = f.object, up = o.position.y - m.pos.y, s = Math.sin(N.yaw), c = Math.cos(N.yaw), px = m.pos.x, pz = m.pos.z; o.rotation.y = Math.PI - N.yaw; // (made looking down +z; north is -z)
    const a = o.rotation.y, X = px * Math.cos(a) + pz * Math.sin(a), Z = -px * Math.sin(a) + pz * Math.cos(a); N.at = [N.x + X, N.y - Z]; o.position.set(N.at[0], w.surface(N.at[0], N.at[1]) + up, -N.at[1]); o.updateMatrixWorld(true); },
  shot: ([r, a, eye, look, fov]) => { const c = w.camera, k = N.yaw + a, [x, y] = N.at, g = w.surface(x, y); for (const o of N.hide || []) o.visible = false; const fv = c.fov, sv = [c.position.clone(), c.quaternion.clone()]; c.fov = fov; c.updateProjectionMatrix(); c.position.set(x + r * Math.sin(k), g + eye, -(y + r * Math.cos(k))); c.lookAt(x, g + look, -y); c.updateMatrixWorld(true); G.render(); const u = G.canvas.toDataURL('image/jpeg', 0.92); c.fov = fv; c.updateProjectionMatrix(); c.position.copy(sv[0]); c.quaternion.copy(sv[1]); return u; } };
 N.hide = [G.man, G.player, G.hero?.char, G.hero?.cape].flatMap((x) => [x?.object, x?.group, x?.fig?.object, x?.follow?.fig?.object, x?.isObject3D ? x : null]).filter((x) => x?.isObject3D); await N.step(60); N.go(1 / 60, 0); for (let i = 0; i < 24; i++) { N.shot([i % 2 ? 6 : 1.5, i, 1.3, 1.1, 30]); await new Promise((k) => setTimeout(k, 500)); } /* (her materials are made ready in the background: until then the game leaves her out) */ return { hidden: N.hide.length, man: Object.keys(G.man || {}).slice(0, 40), char: Object.keys(G.hero?.char || {}).slice(0, 40), at: [G.px, G.py, G.yaw], tris: f.meshes.reduce((t, m) => t + m.geometry.index.count / 3, 0) }; }"""


def save(u, f): f.parent.mkdir(parents=True, exist_ok=True); f.write_bytes(base64.b64decode(u.split(",", 1)[1]))


with sync_playwright() as p:
    b = p.chromium.launch(channel="chromium", args=["--use-angle=metal"])
    for h in E("HOUR", "7.5").split(","):
        g = b.new_page(viewport=dict(width=960, height=960) if mode == "film" else dict(width=900, height=1200), bypass_csp=True, service_workers="block")
        g.on("pageerror", lambda e: print("ERR", str(e)[:300])); g.add_init_script(INIT % (AT[0], AT[1], AT[2], h))
        g.goto(f"{base}/#game=hcm"); g.wait_for_function("window.__game?.world && document.querySelector('.gm-loading')?.hidden", timeout=600000); g.wait_for_timeout(20000)
        print(h, json.dumps(g.evaluate(LOAD, dict(at=AT, wear=E("WEAR", "silk,tunic,guoc").split(","), col=json.loads(E("COL", "{}")), pat=E("PAT", ""))))[:3000], flush=True)
        if mode == "why":  # her head with one part of the light after another left out
            for k, js in dict(all="", nocast="for (const m of N.f.meshes) m.castShadow = false", noreceive="for (const m of N.f.meshes) { m.castShadow = true; m.receiveShadow = false }", nosun="for (const m of N.f.meshes) m.receiveShadow = true; __game.world.scene.traverse((o) => { if (o.isDirectionalLight) o.visible = false; })").items():
                g.evaluate("(j) => { (0, eval)(j); }", js); g.wait_for_timeout(3000); g.evaluate("(q) => N.shot(q)", VIEWS["F"]); g.wait_for_timeout(3000); save(g.evaluate("(q) => N.shot(q)", VIEWS["F"]), OUT / name / f"{h}-{k}.jpg")
            print(json.dumps(g.evaluate("() => { const L = []; __game.world.scene.traverse((o) => { if (o.isLight) L.push([o.type, o.intensity, o.castShadow, o.position.toArray().map(Math.round), o.shadow?.camera?.right, o.shadow?.mapSize?.x, o.shadow?.bias, o.shadow?.normalBias]); }); return L; }"))[:900])
        elif mode == "film":
            v, n = 0.0, int(float(E("SECONDS", "10")) * 25)
            for k in range(n):
                t = k / 25; want = 0 if t < 1 or t > n / 25 - 1.5 else float(E("SPEED", "1.1")); v += (want - v) * 0.1
                g.evaluate("async ([v]) => { await N.step(1); N.go(1 / 25, v < 0.03 ? 0 : v); }", [v]); a = 0.55 + t * 0.30
                save(g.evaluate("(q) => N.shot(q)", [3.4, a, 1.15, .82, 32]), OUT / name / f"{k:03d}.jpg")
        else:
            for w in E("VIEWS", "up,mid,A" if mode == "probe" else "A,B,C,E,D,F,S,T,mid,far").split(","): save(g.evaluate("(q) => N.shot(q)", VIEWS[w]), OUT / name / f"{h}-{w}.jpg")
        g.close()
    b.close()
