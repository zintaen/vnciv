"""walk.py OUT.jpg: she walks: how it looks at eight moments; what a dressing costs, what a frame costs"""
import sys,io; from playwright.sync_api import sync_playwright; from PIL import Image; import re
L=re.search(r'LOAD="""(.*?)"""',open("shot.py").read(),re.S).group(1).replace("OLD","''").replace("MID","false").replace("const f = old","const T0 = performance.now(); const f = old").replace("S.add(f.object);","window.dressMs = performance.now() - T0; S.add(f.object);")
with sync_playwright() as p:
    b=p.chromium.launch(channel="chromium",args=["--use-angle=metal"]); g=b.new_page(bypass_csp=True,viewport=dict(width=420,height=760)); g.goto("http://127.0.0.1:8797/web/dev/bodies.html?pr=1&hour=12"); g.wait_for_function("window.__ready",timeout=120000); g.evaluate(L,True); print("dress ms",g.evaluate("dressMs")); s=Image.new("RGB",(420*8,760)); 
    for i in range(8):
        v=(1.35,3.2) if i<4 else (0,3.2)
        ms=g.evaluate("([v,n]) => { const t0 = performance.now(); for (let t = 0; t < n; t++) { K.mover.update(1/60, v); } K.place(); return (performance.now()-t0)/n; }",[[1.35,3.4][i>3],60 if i in(0,4) else 9]); g.evaluate("() => { const X = K.mover.pos; __draw(X.x + 2.2, 1.35, X.z + 2.2, X.x, 0.85, X.z, 32, 1.6); }"); s.paste(Image.open(io.BytesIO(g.screenshot())),(i*420,0))
    print("mover ms",round(ms,3)); s.save(sys.argv[1]); b.close()
