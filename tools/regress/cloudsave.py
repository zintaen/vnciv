"""The cloud save end to end, against the Worker on this machine (worker/local.mjs: the real worker/index.js, D1 as
node:sqlite). A regress check of its own (checks/230_gamestate.py); BASE (argv[1], the suite's static server) serves
the page's files through the local Worker ("-": the Worker reads web/ itself). Checks, desktop and phone: the opt-in box is off on every sign-in form; signing up without it stores no
save; no request ever carries the raw PIN; with it ticked the save goes up as ciphertext only; a reload keeps it in
sync; a second device that signs in with the box ticked gets it back; a fresh browser signs in from the character
creation's "Sign in to restore" link and gets its character back with no second creation. --shots DIR writes the Account dialog's shots.

    uv run --with playwright python tools/regress/cloudsave.py - [--shots DIR] [--port 8783]
"""
import base64
import json
import os
import socket
import subprocess
import sys
import time
import traceback
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PIN = "135790"
SEED = ("localStorage.getItem('vnciv-save') || localStorage.setItem('vnciv-save', JSON.stringify({v: 2, at: 1, char: {name: '%s', home: 'HN', former: 'Huế', look: '021050'},"
        " city: 'hn', pos: null, stamps: %s, done: {}, trips: [], npcs: {}}))")


# Buttons and boxes are pressed from the page (dom() below): on CI's runners (fonts, software GL) a real click on the
# dialog timed out waiting to be actionable, which this check is not about.
# the toasts (mode.js toast) never cover a button of the top rows: each toast is measured as it is added (a slow software-GL
# frame can outlast its 3.5 s on screen), into window.__toasts [text, [button labels it overlaps]]
TOAST_WATCH = """window.__toasts = []; new MutationObserver((ms) => { for (const m of ms) for (const t of m.addedNodes) { const r = t.getBoundingClientRect();
  window.__toasts.push([t.textContent, [...document.querySelectorAll('.gm-top button, .gm-top a, .gm-speed:not([hidden])')].filter((b) => { const q = b.getBoundingClientRect();
  return q.width && r.left < q.right && q.left < r.right && r.top < q.bottom && q.top < r.bottom; }).map((b) => b.textContent.trim())]); } }).observe(document.querySelector('.gm-toast'), {childList: true})"""


# on a failure, what the page's crypto and storage do now (a hang in either stops the unlock)
PROBE = """async () => { const race = (p) => Promise.race([p, new Promise((r) => setTimeout(() => r('hang'), 20000))]), t0 = performance.now();
  const k = await race(crypto.subtle.importKey('raw', new TextEncoder().encode('1'), 'PBKDF2', false, ['deriveBits']).then((b) => crypto.subtle.deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt: new Uint8Array(16), iterations: 600000}, b, 256)).then(() => 'ok', (e) => String(e)));
  const t1 = performance.now(), i = await race(new Promise((ok) => { const r = indexedDB.open('vnciv-save', 1); r.onsuccess = () => { r.result.close(); ok('ok'); }; r.onerror = () => ok('err'); r.onblocked = () => ok('blocked'); }));
  return `pbkdf2 ${k} ${Math.round(t1 - t0)}ms, idb ${i} ${Math.round(performance.now() - t1)}ms, cloud ${!!window.__game?.cloud}, drawing ${!!window.__game?.raf}, dialog ${(() => { const d = document.querySelector('.gm-dialog'), e = d?.querySelector('input[name=email]');
  return d ? `${d.hidden ? 'hidden' : 'open'} ${d.querySelector('h2')?.textContent.slice(0, 20)} email ${e ? (e.getClientRects().length ? 'shown' : 'unrendered') + (e.disabled || e.readOnly ? ' locked' : '') : 'none'} el ${window.__game?.el?.className}` : 'none'; })()}`; }"""
# the scene draws no frames: this check is about the account flow, and on CI's loaded runners (and here at CPU throttle 6)
# one frame of the scene held the main thread for ~20 s, so a fill or a wait timed out. Through the page's own idle gate
# (mode.js kick: no frames while the window is not looked at): a window blur, with the focus handler unhooked so
# nothing wakes it. (Overriding __game.kick was not enough: the tile stream holds a bound kick and kept drawing.)
FREEZE = "removeEventListener('focus', __game.onFocus); dispatchEvent(new Event('blur'))"
# the form steps read and set the DOM from evaluate: on a loaded runner Playwright's locator polls (fill, is_checked)
# stalled for 30 s while the page answered evaluate at once (here at CPU throttle 4, the scene not drawing).
# ops: count, click (activation, as a dispatched click: on CI's fonts the form's sticky button row can cover a box),
# fill (value + input/change events), checked, text. One match is required, except for count.
DOM = """([s, op, v]) => { const all = document.querySelectorAll(s); if (op === 'count') return all.length;
  if (all.length !== 1) throw new Error(`${all.length} x ${s}`); const e = all[0];
  if (op === 'click') return void e.click();
  if (op === 'fill') { e.value = v; e.dispatchEvent(new Event('input', {bubbles: true})); e.dispatchEvent(new Event('change', {bubbles: true})); return; }
  return op === 'checked' ? e.checked : e.textContent; }"""


def dom(pg, sel, op="click", v=None):
    return pg.evaluate(DOM, [sel, op, v])


pages = []  # the flow's pages, newest last
codes = []  # the API answers of the current flow ("GET auth/me 200"), shown when it fails


def arg(name, default=None):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default


def main():
    port, shots = int(arg("--port", 8783)), arg("--shots")
    with socket.socket() as s:
        if s.connect_ex(("127.0.0.1", port)) == 0:
            sys.exit(f"port {port} is in use")
    up = [sys.argv[1]] if sys.argv[1:] and sys.argv[1].startswith("http") else []
    srv = subprocess.Popen(["node", str(ROOT / "worker/local.mjs"), str(port), *up], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        srv.stdout.readline()
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            # REGRESS_SW_GL=1: software GL (SwiftShader), as runner.py, to reproduce a runner without a GPU
            b = p.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] if os.environ.get("REGRESS_SW_GL") else [])
            for name, opts in (("desktop", dict(viewport={"width": 1440, "height": 900})),
                               ("phone", dict(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=3))):
                try:
                    flow(b, f"http://127.0.0.1:{port}/", name, opts, shots)
                except Exception as e:  # one line that names the step (the suite shows a cmd check's last line only)
                    at = [f for f in traceback.extract_tb(e.__traceback__) if f.filename == __file__][-1]
                    api = [c for c in codes if "game/" not in c and "presence" not in c][-5:]
                    try:
                        probe = pages[-1].evaluate(PROBE)
                    except Exception as pe:  # noqa: BLE001
                        probe = f"probe failed: {str(pe)[:60]}"
                    print(f"cloudsave {name}: {probe}; API {codes[-15:]}; {str(e)[:1500]}")  # (with Playwright's call log)
                    sys.exit(f"cloudsave {name} line {at.lineno}: API {api}; {" / ".join([x.strip() for x in str(e).splitlines() if "intercepts" in x or "Timeout" in x or "Error" in x][:2] or [type(e).__name__])[:90]}; {probe}")
            b.close()
    finally:
        srv.terminate()
    print("cloudsave ok")


def flow(b, base, name, opts, shots):
    email = f"lan.{name}@example.com"
    sent = []
    codes.clear()

    def device(seed, ready="__game.world && __game.cityId && __game.online === true"):
        ctx = b.new_context(**opts, bypass_csp=True)
        if seed:
            ctx.add_init_script(seed)
        pg = ctx.new_page()
        if os.environ.get("REGRESS_THROTTLE"):  # N: CDP CPU throttle (rate N), to reproduce a slow CI runner (as runner.py)
            ctx.new_cdp_session(pg).send("Emulation.setCPUThrottlingRate", {"rate": float(os.environ["REGRESS_THROTTLE"])})
        pg.on("request", lambda r: sent.append(r.post_data or "") if "/api/" in r.url else None)
        pages.append(pg)
        pg.on("request", lambda r: codes.append(f"> {r.method} {r.url.split('/api/')[1]}") if "/api/" in r.url and "game/" not in r.url else None)
        pg.on("response", lambda r: codes.append(f"{r.request.method} {r.url.split('/api/')[1]} {r.status}") if "/api/" in r.url else None)
        pg.goto(base + "?api=1&lang=en#game=hn")
        freeze(pg)
        pg.wait_for_function(f"window.__game && {ready}", timeout=90000, polling=250)
        return ctx, pg

    def freeze(pg):
        pg.wait_for_function("!!(window.__game && __game.onFocus)", timeout=90000, polling=100)
        pg.evaluate(FREEZE)

    def shot(pg, tag):
        if shots:
            Path(shots).mkdir(parents=True, exist_ok=True)
            pg.wait_for_timeout(400)
            pg.screenshot(path=f"{shots}/{name}-{tag}.png")

    def server(pg):  # the stored row as the signed-in page sees it (GET /api/save)
        return pg.evaluate("fetch('api/save').then((r) => r.json())")

    def form(pg, view, cloud):
        pg.evaluate(f"__game.accountDialog('{view}')")
        box = ".gm-dialog form input[name=cloud]"
        assert not dom(pg, box, "checked"), f"{name} {view}: the opt-in box is off by default"
        if cloud:
            dom(pg, box)
            assert dom(pg, box, "checked")
        dom(pg, ".gm-dialog form input[name=email]", "fill", email)
        dom(pg, ".gm-dialog form input[name=pin]", "fill", PIN)

    # device A: sign up without the box: no save on the server
    a_ctx, a = device(SEED % ("Lan", "{'city:hn': 1}"))
    form(a, "login", False)
    shot(a, "1-optin-off")
    form(a, "reset", False)
    form(a, "signup", False)
    dom(a, ".gm-dialog form input[name=pin2]", "fill", PIN)
    dom(a, ".gm-dialog form input[name=consent]")
    assert dom(a, ".gm-dialog form input[name=consent]", "checked")
    dom(a, ".gm-dialog form button[type=submit]")
    a.wait_for_function("__game.player", timeout=60000, polling=250)
    assert server(a)["save"] is None, f"{name}: no consent, no save"
    # sign out, sign in with the box ticked: the save goes up sealed
    a.evaluate("__game.accountDialog()")
    dom(a, "[data-x=logout]")
    a.wait_for_function("!__game.player", polling=250)
    form(a, "login", True)
    shot(a, "2-optin-on")
    a.evaluate(TOAST_WATCH)
    dom(a, ".gm-dialog form button[type=submit]")
    a.wait_for_function("__game.player && window.__toasts.length", timeout=90000, polling=250)
    hit = a.evaluate("__toasts.filter((t) => t[1].length)")
    assert hit == [], f"{name}: a toast covers the top buttons {hit}"
    a.wait_for_function("__game.player && __game.cloud && __game.cloud.html().includes('data-cloud=\"push\"')", timeout=90000, polling=250)
    row = server(a)["save"]
    assert row and row["rev"] >= 1 and row["v"] == 2, f"{name}: saved {row}"
    raw = base64.b64decode(row["data"])
    assert b"Lan" not in raw and b"city:hn" not in raw and "Huế".encode() not in raw, f"{name}: ciphertext only"
    # a change, saved from the Account dialog
    a.evaluate("__game.gs.dispatch({t: 'stamp', k: 'ps:e2e'})")
    a.evaluate("__game.accountDialog()")
    dom(a, "[data-cloud=push]")
    a.wait_for_function("(r) => fetch('api/save').then((x) => x.json()).then((j) => j.save.rev > r)", arg=row["rev"], timeout=60000, polling=500)
    a.evaluate("__game.accountDialog()")
    shot(a, "3-save-done")
    # reload: still signed in, the key kept on this device, nothing pulled over the newer local copy
    rev = server(a)["save"]["rev"]
    a.reload()
    freeze(a)
    a.wait_for_function("window.__game && __game.player && __game.cloud && __game.cloud.html().includes('data-cloud')", timeout=180000, polling=250)
    assert a.evaluate("!!__game.save.stamps['ps:e2e']"), f"{name}: kept after reload"
    assert server(a)["save"]["rev"] >= rev and not a.evaluate("localStorage.getItem('vnciv-save-backup')"), f"{name}: a reload pulls nothing over its own copy"
    # device B: another browser, another character; signing in with the box ticked restores A's game
    b_ctx, d = device(SEED % ("Binh", "{'city:dn': 1}"))
    form(d, "login", True)
    dom(d, ".gm-dialog form button[type=submit]")
    d.wait_for_function("__game.player && __game.save.stamps['ps:e2e']", timeout=90000, polling=250)
    assert d.evaluate("__game.save.char.former") == "Huế", f"{name}: the sealed former home came back"
    d.evaluate("__game.accountDialog()")
    assert dom(d, "[data-cloud=restore]", "count") == 1, f"{name}: B's own copy is kept as a backup"
    shot(d, "4-restore")
    d.reload()
    freeze(d)
    # the page's GameState as loaded from this browser (the scene need not be built for it: on CI that took > 90 s)
    d.wait_for_function("window.__game && __game.save", timeout=180000, polling=250)
    assert d.evaluate("!!__game.save.stamps['ps:e2e'] && __game.save.char.former === 'Huế'"), f"{name}: restored copy kept after reload"
    # device C: a fresh browser, no character: the creation's link opens the account dialog (Close goes back to the
    # creation), and signing in there brings the character back, no second creation
    c_ctx, c = device(None, "__game.mustCreate && __game.online === true && document.querySelector('.gm-dialog [data-x=restore]')")
    assert dom(c, ".gm-online", "text") == "", f"{name}: no 'Offline' pill before there is a character"
    shot(c, "5-create-restore-link")
    dom(c, ".gm-dialog [data-x=restore]")
    assert dom(c, ".gm-dialog form input[name=pin]", "count") == 1, f"{name}: the link opens the sign-in"
    dom(c, ".gm-dialog [data-act=close-dialog]")
    assert dom(c, ".gm-dialog [data-x=restore]", "count") == 1, f"{name}: Close goes back to the creation"
    dom(c, ".gm-dialog [data-x=restore]")
    box = ".gm-dialog form input[name=cloud]"
    assert not dom(c, box, "checked"), f"{name}: the opt-in box is off from the link too"
    dom(c, box)
    dom(c, ".gm-dialog form input[name=email]", "fill", email)
    dom(c, ".gm-dialog form input[name=pin]", "fill", PIN)
    dom(c, ".gm-dialog form button[type=submit]")
    c.wait_for_function("__game.player && !__game.mustCreate && __game.$('.gm-dialog').hidden", timeout=90000, polling=250)
    assert c.evaluate("__game.save.char.name === 'Lan' && __game.save.char.former === 'Huế' && !!__game.save.stamps['ps:e2e']"), f"{name}: the character came back"
    c.wait_for_function("__game.world && __game.cityId", timeout=180000, polling=250)
    shot(c, "6-restored")
    a_ctx.close()
    b_ctx.close()
    c_ctx.close()
    leaks = [x for x in sent if PIN in x]
    assert not leaks, f"{name}: the raw PIN was sent: {json.dumps(leaks)[:200]}"
    print(f"cloudsave {name}: ok ({len(sent)} API requests, none with the PIN)")


if __name__ == "__main__":
    main()
