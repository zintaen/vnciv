"""shot.py OUT.jpg [hours] [views]: the near woman beside nothing: 1.1 m front / three quarter / side, 5 m, 15 m"""
import sys, io
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image
out=sys.argv[1]; hours=dict(trua=12,chieu=17.4,den=19.5); hs=(sys.argv[2] if len(sys.argv)>2 else "trua").split(","); views=(sys.argv[3] if len(sys.argv)>3 else "f,q,p").split(",")
LOAD="""async (skinpic) => { const v = '?' + Date.now(), q = (n) => import(`../js/ext/game/people/${n}.js`), { kept } = await q('keep'), { dress } = await q('figure'), { near, pictures, worn } = await q('near'), A = (f) => fetch(`../assets/game/people/${f}${v}`);
 const list = OLD ? [] : [['strands','near-strands.webp']]; if (skinpic && !OLD) list.push(['skin','near-w24-skin.jpg',true],['body','near-w24-body.jpg',true]); if (!OLD) for (const n of WEAR) if ((await A('near-' + n + '.jpg')).ok) list.push([n, 'near-' + n + (n === 'tunic' ? PAT : '') + '.jpg', true], [n + 'H', 'near-' + n + '-h.jpg']); const pic = await pictures(A, list), made = OLD ? null : await (async () => { const [m, ...o] = await Promise.all(['w24', 'w24-hair', ...WEAR].map(async (n) => kept(await A(`near-${n}.gz`)))); const parts = [m, ...o].flatMap((x) => x.parts); return { ...m, parts: worn ? worn(parts) : parts }; })();
 const old = OLD; const f = old ? dress(D, W, await kept(await A(old)), { move: { phase: 0.3 } }) : dress(D, W, made, { near: near(pic, D.bones.length, COL), look: { tone: '#c9a58d', hair: '#0e0b0a' }, move: { phase: 0.3, easy: 1 } }); for (const x of f.meshes) { const n = x.userData.name; if (x.userData.kind === 'wear') x.material.color.set(n === 'trousers' ? '#3a4250' : '#e8e4da'); }
 if (MID) for (const x of f.meshes) x.geometry = x.geometry.userData.far || x.geometry; S.add(f.object); window.K = f; for (let t = 0; t < 90; t++) f.mover.update(1/60, 0); for (let t = 0; t < 90 && !(f.mover.bend?.[32] < 0.01); t++) f.mover.update(1/60, 0); f.place(); }""".replace("COL",__import__("os").environ.get("COL","{}")).replace("PAT",repr(__import__("os").environ.get("PAT",""))).replace("MID","true" if __import__("os").environ.get("MID") else "false").replace("WEAR",repr(__import__("os").environ.get("WEAR","jeans,tee,trainers").split(","))).replace("OLD",repr(__import__("os").environ.get("OLD","")))
CAM=dict(f=(0.0,0.0,1.1,15.5),q=(0.72,0.03,0.83,15.5),p=(1.1,0.0,0.05,15.5),b=(-0.8,0.1,-0.8,17),e=(0.08,0.02,0.62,8),up=(0.45,1.1,0.6,17),h=(0.22,0.07,0.55,11,.075),hs=(0.55,0.03,0.05,14,.03),hb=(-.1,.1,-.6,16,.03),sl=(.62,.16,.22,13,-.19),bk=(0.0,0.05,-1.1,19))
with sync_playwright() as p:
    b=p.chromium.launch(channel="chromium",args=["--use-angle=metal"]); W0,H0=640,760; sheet=Image.new("RGB",(W0*len(views),H0*len(hs)))
    for j,h in enumerate(hs):
        g=b.new_page(bypass_csp=True,viewport=dict(width=W0,height=H0)); g.on("pageerror",lambda e:print("ERR",e)); g.on("console",lambda m:print("LOG",m.text[:1500]) if "program not valid" not in m.text else None if m.type in("error","warning") else None); g.goto(f"http://127.0.0.1:8797/web/dev/bodies.html?pr=1&hour={hours[h]}"); g.wait_for_function("window.__ready",timeout=120000); g.evaluate(LOAD, Path("../../../web/assets/game/people/near-w24-skin.jpg").exists())
        for i,v in enumerate(views):
            if v in CAM: x,y,z,f,*o=CAM[v]; g.evaluate("([x,y,z,f,o]) => { const h = K.mover.P[D.bone.head], X = h.x, y0 = h.y + 0.045 + o; __draw(X + x, y0 + y, h.z + z, X, y0, h.z + (z > 0.5 ? 0.05 : 0), f, 0.8); }",[x,y,z,f,o[0] if o else 0])
            elif v in("t","tb","j","s","n"): x,y,z=dict(t=(.45,1.12,1.75),tb=(-.7,1.15,-1.6),j=(.6,.55,2.0),s=(.35,.12,.8),n=(.28,1.30,.75))[v]; g.evaluate("([x,y,z]) => { const X = K.mover.pos.x; __draw(X + x, y + .1, z, X, y, 0, 26, 1.2); }",[x,y,z])
            elif v in("A","B","C","D","E"): x,y,z,t,f=dict(A=(.25,1.05,4.2,.80,24),B=(4.2,1.05,.1,.80,24),C=(-.25,1.05,-4.2,.80,24),D=(.45,1.30,1.35,1.16,26),E=(-1.25,1.15,.75,1.08,26))[v]; g.evaluate("([x,y,z,t,f]) => { const X = K.mover.pos.x; __draw(X + x, y, z, X, t, 0, f, 1.2); }",[x,y,z,t,f])
            elif v=="5": g.evaluate("() => { const X = K.mover.pos.x; __draw(X + 1.2, 1.5, 4.85, X, 0.85, 0, 22, 1.6); }")
            elif v=="b5": g.evaluate("() => { const X = K.mover.pos.x; __draw(X - 2.2, 1.5, -4.4, X, 0.85, 0, 22, 1.6); }")
            elif v=="15": g.evaluate("() => { const X = K.mover.pos.x; __draw(X + 3, 1.6, 14.7, X, 0.9, 0, 9, 2.4); }")
            sheet.paste(Image.open(io.BytesIO(g.screenshot())),(i*W0,j*H0))
        g.close()
    b.close(); sheet.save(out,quality=93)
