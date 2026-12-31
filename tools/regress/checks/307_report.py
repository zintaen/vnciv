"""tools/regress checks: "Report a fault" (web/js/app/report.js, reportpanel.js) on the 2D map and in the role-play: the key and the
button take the picture before the window opens; the brush blacks it out; a failure keeps words and picture; the second try
goes; in the role-play the game stands still meanwhile and goes on after. The Worker is played here (nothing leaves the page);
its own side: worker/report.test.mjs."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# the Worker's place: the first report fails, the later ones go; what was sent is written down
API = ("window.__sent = []; { const f = window.fetch; window.fetch = async (u, o) => { if (!/api\\/report$/.test(String(u))) return f(u, o);"
       " const pic = o.body.get('picture'), i = pic && await createImageBitmap(pic); __sent.push({ ...JSON.parse(o.body.get('report')), pic: pic && [pic.type, pic.size, i.width, i.height] });"
       " return Response.json(__sent.length > 1 ? { ok: true, issue: 501, url: 'https://github.com/zintaen/vnciv/issues/501', picture: true } : { ok: false, error: 'github' }); }; }")
CHAR = " localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}));"
# how many colours stand on a grid of the picture (a picture lost to a cleared drawing buffer has one or two), and the pixel in its middle
SHOT = "(() => { const c = document.querySelector('.rp-pic canvas'), x = new OffscreenCanvas(c.width, c.height).getContext('2d', { willReadFrequently: true }), s = new Set(); x.drawImage(c, 0, 0); for (let i = 1; i < 30; i++) for (let j = 1; j < 20; j++) s.add(x.getImageData(c.width * i / 30, c.height * j / 20, 1, 1).data.join()); return { w: c.width, h: c.height, colours: s.size, mid: [...x.getImageData(c.width / 2, c.height / 2, 1, 1).data].slice(0, 3).join() }; })()"
SAID = "({ say: document.querySelector('.rp-say')?.textContent, form: document.querySelector('.rp-say a')?.href || '', words: document.querySelector('.rp textarea')?.value, go: document.querySelector('.rp-go')?.textContent })"
OPEN, SHUT = ("until", "!!document.querySelector('dialog.rp[open]')", 90000), ("until", "!document.querySelector('dialog.rp')", 90000)  # (software drawing: the frame the game draws as it goes on can take a minute)
STEPS = [OPEN, ("save", "shot", SHOT), ("save", "focus", "document.activeElement?.id"),
         ("key", "u"), ("key", "l"), ("key", "w"), ("save", "typed", "document.querySelector('.rp textarea').value"),
         ("click", ".rp-go"), ("save", "short", SAID), ("save", "none", "__sent.length"),
         ("js", "document.querySelector('.rp textarea').value = 'Con đường này bị đứt giữa chừng.'"), ("click", ".rp-pic canvas"), ("save", "black", SHOT),
         ("click", ".rp-go"), ("until", "document.querySelector('.rp-say a')?.href.includes('issues/new')"), ("save", "failed", SAID), ("js", "document.activeElement.blur()"),
         ("key", "Escape"), SHUT]
AGAIN = [OPEN, ("save", "back", SHOT), ("save", "kept", SAID), ("click", ".rp-go"), ("until", "document.querySelector('.rp-say a')?.href.endsWith('/501')"), ("save", "sent", "window.__sent"),
         ("click", ".rp [data-a=close]"), SHUT]
SAME = ("S.shot.w === 1440 && S.shot.h === 900 && S.shot.colours > 60 && S.focus === 'rp-m' && S.typed === 'ulw' && /10/.test(S.short.say) && S.none === 0 && S.black.mid === '0,0,0' && S.failed.words.startsWith('Con đường')"
        " && S.failed.form.includes('github.com/zintaen/vnciv/issues/new?') && S.failed.go === 'Thử lại' && S.kept.words === S.failed.words && S.back.mid === '0,0,0' && S.sent.length === 2 && S.sent[1].took > S.sent[0].took && S.sent[1].message === S.kept.words"
        " && S.sent[1].pic[0] === 'image/jpeg' && S.sent[1].pic[1] < 4e5 && S.sent[1].pic[2] === 1440 && !JSON.stringify(S.sent).includes('Lan') && S.sent[1].website === '' && /^\\d+\\.\\d{5}, \\d+\\.\\d{5}$/.test(S.sent[1].meta.pos)")
LOG = " || (console.log(JSON.stringify(S)), false)"

CHECKS = [
    dict(name="report a fault: 2D map: U takes the picture, the brush, a failure keeps all, the red bug opens it again and it goes", url="#at=3119,7510,5.05", init=API,
         steps=[("settle",), ("save", "lens", "__app.state.lens?.id || ''"), ("key", "u"), *STEPS, ("save", "lens2", "__app.state.lens?.id || ''"), ("click", "#btn-report"), *AGAIN],
         expect=SAME + " && S.sent[1].meta.mode === '2d' && S.sent[1].meta.place.startsWith('https://atlasvn.online/#') && S.lens === S.lens2" + LOG),
    dict(name="report a fault: an embed has neither the button nor the key", url="?embed=1", init=API, ready="!!window.__app",
         steps=[("wait", 1500, "the page's keys are on"), ("key", "u"), ("wait", 700, "a window that would open"), ("save", "n", "[document.querySelectorAll('dialog.rp').length, document.querySelector('#btn-report').getClientRects().length].join()")], expect="S.n === '0,0'" + LOG),
    dict(name="report a fault: role-play: the 3D picture, the game stands still and hears no key, then goes on", url="#game=hn", init=API + CHAR,
         steps=[("js", "__game.canvas.focus()"), ("save", "keys", "[...document.querySelectorAll('.gm [data-opens=game-report]')].length"), ("key", "u"), OPEN, ("save", "at", "[__game.px, __game.py, __game.frames].join()"), *STEPS[1:-2],
                ("wait", 1200, "frames a game that ran on would draw"), ("save", "at2", "[__game.px, __game.py, __game.frames].join()"), *STEPS[-2:], ("save", "stay", "!!document.querySelector('.gm')"),
                ("save", "f0", "__game.frames"), ("until", "(dispatchEvent(new Event('focus')), __game.frames > 3 && !__game.onHold && !!__game.raf)", 30000),
                ("js", "document.querySelector('.gm-bug').click()"), *AGAIN, ("save", "tab", "(() => { __game.panel(true); __game.renderTab('controls'); return document.querySelector('[data-rebind=report]')?.textContent; })()")],
         expect=SAME + " && S.keys === 1 && S.at === S.at2 && S.stay && S.tab === 'U' && S.sent[1].meta.mode === 'play' && S.sent[1].meta.graphics && S.sent[1].meta.place.startsWith('https://atlasvn.online/#at=')" + LOG),
]
