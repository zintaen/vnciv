"""tools/regress checks: the role-play's dictionaries load with the mode, not at startup (vi-game*.js, vi-fun, vi-chat,
vi-playlife, vi-gamesave: mode.js imports them, i18n.js addDict). The atlas still shows its few role-play strings in
Vietnamese (vi-gameatlas.js); once the mode is in, no string the mode looked up was left untranslated while a
dictionary has it."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

_SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))"
_T = "(await import('./js/i18n.js')).t"
CHECKS = [
    dict(name="game i18n: at startup the menu item is in Vietnamese and the mode's own strings are not loaded yet",
         url="", steps=[("until", READY), ("until", "document.querySelector('#btn-game')?.textContent.includes('Nhập vai')", 30000),
                        ("save", "t", f"(async () => {{ const t = {_T}; return [t('Role-play (game)'), t('Fun mode'), t('Chat (Enter)'), t('My travel journal')]; }})()")],
         expect="S.t[0] === 'Nhập vai (trò chơi)' && S.t[1] === 'Fun mode' && S.t[2] === 'Chat (Enter)' && S.t[3] === 'Nhật ký du lịch của tôi'"
                " || (console.log(JSON.stringify(S)), false)"),
    dict(name="game i18n: in the mode its strings are Vietnamese, and none it looked up was missing while a dictionary has it",
         url="#game=hn", ready="!!window.__app", init=_SAVE,
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, "the HUD's first lines"),
                ("save", "t", f"(async () => {{ const miss = [...(window.__i18nMissing || [])], t = {_T}; const {{ VI }} = await import('./js/i18n/vi.js');"
                              " return [t('Fun mode'), t('Chat (Enter)'), miss.filter((k) => VI[k] != null)]; })()"),
                ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.t[0] === 'Chế độ vui' && S.t[1] === 'Trò chuyện (Enter)' && S.t[2].length === 0 || (console.log(JSON.stringify(S)), false)"),
]
