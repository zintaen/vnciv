"""What copies of a model cost in one street: file size, triangles by level, memory, draw calls and (on a quiet machine) frame time.

    sh tools/heavy.sh uv run --offline --no-project --with playwright==1.66.0 python tools/model_cost.py \\
        --set "new=close.glb.gz#:6,near.glb.gz#honda_vision-0:16,near.glb.gz#honda_vision-1:9999" [--set "old=…"] [--n 1,30,200] [--gap 0.65] [--time]

A set: levels as file[#mesh or node name]:metres, each used to that distance from the eye (one mesh is one instanced draw per level);
names joined by | are shapes of one thing, copies take them in turn (triangles: their mean).
--time: 200 frames each, the GPU made to finish every one; other work on the machine spoils it."""
import argparse
import functools
import gzip
import http.server
import json
import sys
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAGE = """<!doctype html><body style="margin:0"><canvas id=c width=1920 height=1080></canvas>
<script type=module>
import * as T from "/web/js/vendor/three/three.module.js"; import { GLTFLoader } from "/web/js/vendor/three/addons/loaders/GLTFLoader.js";
const R = new T.WebGLRenderer({ canvas: document.querySelector("#c"), antialias: true }); R.setSize(1920, 1080, false); R.info.autoReset = false; R.shadowMap.enabled = true;
const files = new Map(), load = (f) => files.get(f) || files.set(f, fetch("/file?" + encodeURIComponent(f)).then((r) => r.arrayBuffer()).then((b) => new GLTFLoader().parseAsync(b, ""))).get(f);
window.cost = async (levels, n, gap, time) => {
  const S = new T.Scene(), C = new T.PerspectiveCamera(60, 16 / 9, 0.1, 600), sun = new T.DirectionalLight(0xffffff, 3); C.position.set(-2.2, 1.6, 4); C.lookAt(6, 0.9, -2); sun.position.set(20, 40, 25); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70 }); S.add(sun, new T.HemisphereLight(0xcfe3ff, 0x8a7f70, 1)); const g = new T.Mesh(new T.PlaneGeometry(400, 400), new T.MeshStandardMaterial({ color: 0x77736c })); g.rotation.x = -Math.PI / 2; g.receiveShadow = true; S.add(g);
  const at = Array.from({ length: n }, (_, i) => [(i % 100) * gap, 0, -Math.floor(i / 100) * 7]), geo = new Set(), tex = new Set(), tris = []; let from = 0;
  for (const [f, name, to] of levels) {
    const G = await load(f); G.scene.updateMatrixWorld(true); const names = name.split("|"); let t = 0; const reach = at.filter(([x, , z]) => { const d = Math.hypot(x - C.position.x, z - C.position.z); return d >= from && d < to; }); from = to;
    for (const [k, name] of names.entries()) { const top = name ? G.scene.getObjectByName(name) || G.scene.getObjectByName(T.PropertyBinding.sanitizeNodeName(name)) : G.scene; if (!top) throw new Error(f + ": no " + name);
    const mine = reach.filter((_, i) => i % names.length === k);
    top.traverse((m) => { if (!m.isMesh) return; t += (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3; if (!mine.length) return;
      const I = new T.InstancedMesh(m.geometry, m.material, mine.length); mine.forEach(([x, y, z], i) => I.setMatrixAt(i, new T.Matrix4().makeTranslation(x, y, z).multiply(m.matrixWorld))); I.castShadow = I.receiveShadow = true; I.frustumCulled = false; S.add(I); geo.add(m.geometry); for (const k in m.material) if (m.material[k]?.isTexture) tex.add(m.material[k]); });
    }
    tris.push(Math.round(t / names.length));
  }
  let mem = 0; for (const q of geo) { const seen = new Set(); for (const a of [...Object.values(q.attributes), q.index]) if (a) { const b = a.isInterleavedBufferAttribute ? a.data.array : a.array; if (!seen.has(b)) { seen.add(b); mem += b.byteLength; } } }
  for (const t of tex) mem += (t.image.width * t.image.height * 4 * 4) / 3;
  const gl = R.getContext(), px = new Uint8Array(4), one = () => { R.info.reset(); R.render(S, C); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }; for (let i = 0; i < 20; i++) one();
  const ms = []; if (time) for (let i = 0; i < 200; i++) { const t0 = performance.now(); one(); ms.push(performance.now() - t0); await new Promise(requestAnimationFrame); }
  const out = { tris, calls: R.info.render.calls, drawn: R.info.render.triangles, mb: +(mem / 1e6).toFixed(2), ms: ms.sort((a, b) => a - b)[ms.length >> 1]?.toFixed(2) }; S.traverse((o) => o.isInstancedMesh && o.dispose()); return out;
};
window.ready = 1;
</script>"""


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--set", action="append", required=True)
    ap.add_argument("--n", default="1,30,200")
    ap.add_argument("--gap", type=float, default=0.65)
    ap.add_argument("--time", action="store_true")
    a = ap.parse_args()
    sets = {}
    for s in a.set:
        name, _, rest = s.partition("=")
        sets[name] = [[f.partition("#")[0], f.partition("#")[2], float(to)] for f, _, to in (x.rpartition(":") for x in rest.split(","))]
    allowed = {f for L in sets.values() for f, _, _ in L}

    class H(http.server.SimpleHTTPRequestHandler):
        def do_GET(self):
            from urllib.parse import unquote
            p, _, q = self.path.partition("?")
            if p not in ("/page", "/file"):
                return super().do_GET()
            if p == "/file" and unquote(q) not in allowed:
                return self.send_error(404)
            b = PAGE.encode() if p == "/page" else Path(unquote(q)).read_bytes()
            b = gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b
            self.send_response(200)
            self.send_header("Content-Type", "text/html" if p == "/page" else "application/octet-stream")
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            self.wfile.write(b)

        def log_message(self, *_):
            pass

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(H, directory=ROOT))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--use-angle=metal" if sys.platform == "darwin" else "--use-angle=default", "--enable-gpu", "--disable-gpu-vsync", "--disable-frame-rate-limit"])
        pg = b.new_page(viewport={"width": 1920, "height": 1080})
        pg.on("pageerror", lambda e: print("PAGE", e))
        pg.goto(f"http://127.0.0.1:{srv.server_port}/page")
        pg.wait_for_function("window.ready")
        for name, L in sets.items():
            size = {f: Path(f).stat().st_size for f, _, _ in L}
            print(f"{name}: files {round(sum(size.values()) / 1000)} kB")
            for n in map(int, a.n.split(",")):
                print(f"  {n:4d} copies", json.dumps(pg.evaluate("(a) => cost(...a)", [L, n, a.gap, a.time])))
        b.close()
    srv.shutdown()


if __name__ == "__main__":
    main()
