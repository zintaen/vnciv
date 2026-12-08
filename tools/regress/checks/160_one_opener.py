"""tools/regress checks: one feature, one opener (Anh, 2026-11-30)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # --- one feature, one opener (Anh, 2026-11-30) ---
    dict(name="one opener: desktop, each data-opens value on at most one visible control; the removed second openers stay gone", url="?lang=en",
         steps=one_opener_steps(), expect=ONE_EXPECT),
    dict(name="one opener: phone, the same", url="?lang=en", vp=(390, 844), phone=True, steps=one_opener_steps(True), expect=ONE_EXPECT),
    dict(name="one opener: role-play, each dialog on one control (the settings' foot pills and the chat pill); the cut extras (passport, travel, notebook, quests, party: owner 2026-12-08) have none",
         url="#game=hn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden"),
                ("until", "['game-account','game-char','game-chat','game-settings'].every((k) => !!document.querySelector(`.gm [data-opens=${k}]`))", 20000), ("save", "game", ONE_OPENER),
                ("save", "ids", "[...document.querySelectorAll('.gm [data-opens]')].map((b) => b.dataset.opens).sort().join()"), ("save", "jr", "!!document.querySelector('.gm .gm-jr, .gm .gm-jbtn, .gm [data-opens=game-journey]')"), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="!S.game.length && S.jr === false && ['game-account','game-char','game-chat','game-settings'].every((k) => S.ids.includes(k)) && !['notebook','game-quests','game-travel','game-passport','game-party'].some((k) => S.ids.includes(k)) || (console.log(JSON.stringify(S)), false)"),
]
