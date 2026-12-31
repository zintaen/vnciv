"""load.py [scene]: the near woman loaded in the game itself while it runs: what each step takes, and the longest picture meanwhile"""
import sys, json
from playwright.sync_api import sync_playwright
import os; base=sys.argv[1] if len(sys.argv)>1 else "http://127.0.0.1:8797/web/"; scene=sys.argv[2] if len(sys.argv)>2 else "hcm"; O=os.environ.get("OUT","g")
JS="""async () => { const w = { scene: S, camera: cam }, r = R, q = (n) => import(`../js/ext/game/people/${n}.js`), v = '?' + Date.now(), A = (f) => fetch(`../assets/game/people/${f}${v}`);
 const [{ kept }, { dress }, { near, pictures }, { loadBase }] = await Promise.all(['keep','figure','near','street'].map(q)), out = {}, D0 = await loadBase(async (p) => fetch('../assets/game/people/' + p));
 let gaps = [], last = performance.now(), on = true; const tick = () => { const t = performance.now(); gaps.push(t - last); last = t; if (on) requestAnimationFrame(tick); }; requestAnimationFrame(tick); const wait = (n) => new Promise((ok) => { const f = () => (n-- ? requestAnimationFrame(f) : ok()); f(); });
 await wait(90); out.before = Math.max(...gaps.splice(0)).toFixed(1); const T = async (k, f) => { gaps = []; const t = performance.now(), x = await f(); out[k] = [+(performance.now() - t).toFixed(1)]; await wait(2); out[k].push(+Math.max(...gaps).toFixed(1)); return x; };
 const files = await T('fetch', () => Promise.all(['w24','w24-hair','jeans','tee','trainers'].map(async (n) => (await A(`near-${n}.gz`)).arrayBuffer())));
 const ms = []; for (const [i, f] of files.entries()) ms.push(await T('unpack ' + i, () => kept(new Response(f)))); const made = { ...ms[0], parts: ms.flatMap((x) => x.parts) };
 const list = [['strands','near-strands.webp'],['skin','near-w24-skin.jpg',true],['body','near-w24-body.jpg',true]]; for (const n of ['jeans','tee','trainers']) list.push([n, `near-${n}.jpg`, true], [n + 'H', `near-${n}-h.jpg`]);
 const pic = {}; for (const l of list) Object.assign(pic, await T('picture ' + l[0], () => pictures(A, [l]))); for (const k in pic) await T('upload ' + k, async () => r.initTexture(pic[k]));
 const f = await T('dress', async () => dress(D0.D, D0.M, made, { near: near(pic, D0.D.bones.length), look: { tone: '#c9a58d', hair: '#17120f' }, move: { easy: 1 } }));
 const p = w.camera.position, d = w.camera.getWorldDirection(p.clone()); f.object.position.copy(p).addScaledVector(d, 2.2); f.object.position.y -= 1.5; f.mover.update(1 / 60, 0); f.object.visible = true;
 await T('shaders', async () => { const S = w.scene, was = f.meshes.map((m) => m.visible); for (const m of f.meshes) await r.compileAsync(m, w.camera, S); });
 for (const [i, m] of f.meshes.entries()) { m.visible = false; } w.scene.add(f.object); for (const [i, m] of f.meshes.entries()) await T('show ' + (m.userData.kind || '') + (m.userData.name || '') + i, async () => { m.visible = true; });
 await wait(30); gaps = []; await wait(120); out.after = [Math.max(...gaps).toFixed(1), (gaps.reduce((a, b) => a + b) / gaps.length).toFixed(1)]; on = false; out.tris = f.meshes.reduce((t, m) => t + m.geometry.index.count / 3, 0); return out; }"""
with sync_playwright() as p:
    b=p.chromium.launch(channel="chromium",args=["--use-angle=metal"]); g=b.new_page(viewport=dict(width=1280,height=720),bypass_csp=True,service_workers="block"); g.on("pageerror",lambda e:print("ERR",str(e)[:300]))
    g.route("**/dev/bodies.html*", lambda q: (lambda a: q.fulfill(response=a, body=a.text().replace("window.__ready = true;","Object.assign(window, { R, cam, S }); window.__ready = true;")))(q.fetch()))
    g.goto("http://127.0.0.1:8797/web/dev/bodies.html?pr=1&hour=12"); g.wait_for_function("window.__ready",timeout=120000); g.wait_for_timeout(1500)
    g.evaluate("() => { const f = () => { __draw(0.5, 1.5, 2.6, 0, 1, 0, 40); requestAnimationFrame(f); }; f(); }"); g.wait_for_timeout(1500)
    o=g.evaluate(JS); [print(k,v) for k,v in o.items()]; b.close()
