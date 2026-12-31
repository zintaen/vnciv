"""Contact sheets of the catalog vehicles as the game draws them, close on the parts added to a body (number plates, wheels),
to be looked through page by page: a number check cannot see a plate over a lamp.

    sh tools/heavy.sh uv run --no-project --with playwright==1.66.0 --with pillow python tools/vehicle_sheet.py OUTDIR \
        [--ids a,b] [--views front,rear,closeF,closeR,sideF,sideR,left] [--per-row 2] [--rows 10] [--port 8931] [--anchors]

--anchors draws the plates where the model files put them (before `plate_fit`), for a before picture. Views m3, m6, m12 …: as a player
with 1080 lines on the screen sees it from so many metres, a point a point; --light: the light level the streets show (tools/compose/street.mjs)."""
import argparse
import functools
import http.server
import io
import json
import threading
from pathlib import Path

from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

WEB = Path(__file__).resolve().parent.parent / "web"
PAGE = """<!doctype html><canvas id=c></canvas><script type=module>
import * as T from "/js/vendor/three/three.module.js";
import * as C from "/js/ext/game/chars.js";
import { loadCatalogManifest, catalogManifest } from "/js/ext/game/vehicles_catalog.js";
import { npcLayer } from "/js/ext/game/pose.js";
import { makePlateSpec } from "/js/ext/game/world/plates.js";
const base = location.origin + "/"; C.configure({ base, fetch: (u, o) => fetch(u, o) }); C.setCharQuality("real");
await C.loadChars(); await loadCatalogManifest();
const R = new T.WebGLRenderer({ canvas: document.getElementById("c"), antialias: true, preserveDrawingBuffer: true });
R.toneMapping = T.AgXToneMapping; R.toneMappingExposure = 1.15; R.setPixelRatio(1);
const S = new T.Scene(); S.background = new T.Color("#9fb0c0");
const env = new T.Scene(); env.background = new T.Color("#c3ccd6"); S.environment = new T.PMREMGenerator(R).fromScene(env).texture;
const sun = new T.DirectionalLight("#fff7ec", 2.2); S.add(sun, sun.target);
const ground = new T.Mesh(new T.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new T.MeshLambertMaterial({ color: "#77756f" })); ground.position.y = -0.002; S.add(ground);
const P = new T.PerspectiveCamera(16, 1, 0.05, 200), N = new T.PerspectiveCamera(55, 1, 0.05, 200), O = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 100), A = new T.Vector3();
window.shot = async (id, views, w, h, anchors, lit, rider, variant, person, light, paint) => {
  const m = catalogManifest().vehicles[id];
  if (anchors) { delete m.fit; delete m.lamps; }
  if (!await C.loadCatalogVehicle(id, light)) return null;
  const v = C.vehicle(id, { plateSpec: makePlateSpec({ kind: m.category === "moto" || m.category === "trike" ? "scooter" : m.category === "bus" ? "bus" : "sedan", stateAbbr: "HCM", seed: 7, id, variant }), beacon: false, variant, light, ...(paint && { paint, exactPaint: true }) });
  if (light !== v.light) return null;
  if (lit) v.setLights({ headlights: true, brake: true });
  let c = null;
  if (rider && await C.loadChar(rider)) {
    c = C.character(rider, { cards: false }); C.mount(c, v, "seat", 0); c.layer = npcLayer(c, C.rig());
    Object.assign(c.layer.st, { pose: "seat", dt: 1 / 30, living: { footDown: false, pedalPhase: v.crank ? 0.6 : null, vehKind: v.spec.class, vehSteer: 0, vehSpeed: 6 } });
  }
  let man = null; if (person && await C.loadChar(person)) { man = C.character(person, { cards: false }); man.object.position.set(-m.dims_m[1] / 2 - 0.3, 0, m.bbox_max[2] + 0.6); man.play("idle", { fade: 0 }); man.update(0.1); S.add(man.object); }
  S.add(v.object); v.update(0, 0, 0);
  for (let i = 0; c && i < 45; i++) { S.updateMatrixWorld(true); c.update(i ? 1 / 30 : 0.3); }
  const lo = m.bbox_min, hi = m.bbox_max, W = Math.max(hi[0] - lo[0], (hi[1] - lo[1]) * w / h), plate = (k) => v.object.getObjectByName(`_veh_plate_${k}`)?.getWorldPosition(A) || A.set(0, (hi[1] - lo[1]) * 0.35, k === "F" ? hi[2] : lo[2]);
  R.setSize(w * views.length, h, false); R.setScissorTest(true);
  const small = m.category === "moto" || m.category === "trike" || m.category === "bicycle";
  views.forEach((k, i) => {
    const s = k.endsWith("F") || k === "front" ? 1 : -1; let c = P;
    if (k === "front" || k === "rear") { const y = (lo[1] + hi[1]) / 2, d = W * 0.56 / Math.tan(8 * Math.PI / 180) / (w / h); c.position.set(0, y + d * 0.08, (s > 0 ? hi[2] : lo[2]) + s * d); c.lookAt(0, y, s > 0 ? hi[2] : lo[2]); }
    else if (k.startsWith("corner")) { const q = k.endsWith("R") ? -1 : 1, y = 1.2, d = 21; c.position.set(-d * 0.6, y + d * 0.14, (lo[2] + hi[2]) / 2 + q * d * 0.8); c.lookAt(0, y, (lo[2] + hi[2]) / 2); } // (one scale for all: --person for size)
    else if (/^m[0-9]/.test(k)) { const d = +k.slice(1), y = (lo[1] + hi[1]) / 2; c = N; c.fov = 2 * Math.atan(Math.tan(27.5 * Math.PI / 180) * h / 1080) * 180 / Math.PI; c.aspect = w / h; c.updateProjectionMatrix(); c.position.set(-d * 0.66, 1.6, hi[2] + d * 0.62); c.lookAt(0, y, hi[2] * 0.4); }
    else if (k.startsWith("close")) { const p = plate(k.slice(-1)), d = small ? 2.6 : 5; c.position.set(p.x + d * 0.62, p.y + d * 0.3, p.z + s * d * 0.75); c.lookAt(p); }
    else if (k.startsWith("face")) { const p = plate(k.slice(-1)), d = small ? 2.6 : 5; c.position.set(p.x, p.y, p.z + s * d); c.lookAt(p); }
    else if (k.startsWith("side")) { const p = plate(k.slice(-1)), r = small ? 0.3 : 0.45; c = O; c.left = -r * w / h; c.right = r * w / h; c.top = r; c.bottom = -r; c.position.set(8, p.y, p.z); c.lookAt(0, p.y, p.z); }
    else { c = O; const r = Math.max((hi[2] - lo[2]) * h / w, hi[1] - lo[1]) * 0.53; c.left = -r * w / h; c.right = r * w / h; c.top = r; c.bottom = -r; const y = (lo[1] + hi[1]) / 2, z = (lo[2] + hi[2]) / 2, x = k === "right" ? -9 : 9; c.position.set(x, y, z); c.lookAt(0, y, z); }
    if (c === P) c.aspect = w / h; c.updateProjectionMatrix();
    sun.position.set(3, 6, s * 7); sun.target.position.set(0, 0, 0);
    R.setViewport(i * w, 0, w, h); R.setScissor(i * w, 0, w, h); R.render(S, c);
  });
  S.remove(v.object); if (man) { S.remove(man.object); man.dispose(); } c?.dispose?.(); v.dispose();
  return R.domElement.toDataURL("image/jpeg", 0.92);
};
window.ready = 1;
</script>"""


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        if self.path != "/__sheet.html":
            return super().do_GET()
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(PAGE.encode())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out", type=Path)
    ap.add_argument("--ids")
    ap.add_argument("--views", default="front,rear,closeF,closeR")
    ap.add_argument("--per-row", type=int, default=2)
    ap.add_argument("--rows", type=int, default=10)
    ap.add_argument("--w", type=int, default=195)
    ap.add_argument("--h", type=int, default=150)
    ap.add_argument("--port", type=int, default=8931)
    ap.add_argument("--anchors", action="store_true")
    ap.add_argument("--light", action="store_true", help="the light level (vehicles/st/)")
    ap.add_argument("--paint", help="a body colour, e.g. #b82424 (whose paint has a mask: vehicles/paint/)")
    ap.add_argument("--lit", action="store_true", help="headlamps and brake lamps on")
    ap.add_argument("--variant", help="one for all, or one for each of --ids: police, police_moto, taxi, delivery, or another of core/priority.js SERVICES")
    ap.add_argument("--rider", help="a character on the driver's seat, e.g. man")
    ap.add_argument("--person", help="somebody standing beside it, for its size, e.g. man (views corner, cornerR)")
    a = ap.parse_args()
    man = json.loads((WEB / "assets/game/vehicles/manifest.json").read_text())["vehicles"]
    ids = a.ids.split(",") if a.ids else [k for k, v in man.items() if v["plates"]]
    views, per = a.views.split(","), a.per_row * a.rows
    a.out.mkdir(parents=True, exist_ok=True)
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", a.port), functools.partial(Quiet, directory=str(WEB)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    bad = []
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"])
        pg = b.new_context(bypass_csp=True).new_page()
        pg.on("console", lambda m: m.type in ("error", "warning") and bad.append(m.text))
        pg.on("pageerror", lambda e: bad.append(str(e)))
        pg.goto(f"http://127.0.0.1:{a.port}/__sheet.html")
        pg.wait_for_function("window.ready", timeout=120000)
        cw, ch = a.w * len(views) + 6, a.h + 14
        for n in range(0, len(ids), per):
            page = Image.new("RGB", (cw * a.per_row, ch * a.rows), "#1b2026")
            d = ImageDraw.Draw(page)
            for i, vid in enumerate(ids[n : n + per]):
                x, y = i % a.per_row * cw, i // a.per_row * ch
                kind = (a.variant or "").split(",")[(n + i) % len((a.variant or "").split(","))]
                d.text((x + 3, y + 1), f"{n + i + 1} {vid} {kind}", fill="#ffe08a")
                url = pg.evaluate("(a) => shot(...a)", [vid, views, a.w, a.h, a.anchors, a.lit, a.rider, kind or None, a.person, a.light, a.paint])
                if url:
                    import base64
                    page.paste(Image.open(io.BytesIO(base64.b64decode(url.split(",")[1]))), (x, y + 13))
                else:
                    bad.append(f"{vid}: not drawn")
            page.save(a.out / f"{n // per + 1:02d}.jpg", quality=88)
            print(f"{min(n + per, len(ids))}/{len(ids)}", flush=True)
        b.close()
    srv.shutdown()
    print("\n".join(sorted(set(bad))[:20]))


if __name__ == "__main__":
    main()
