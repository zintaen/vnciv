"""tools/regress checks: whatever the game reads from the objects its modules share (S.live, S.phys, S.world, S.livingData) is really there in the running game. `S.live.mapTrafficKind?.(kind)`
was read in two places and given by a test's stub alone (29 Dec 2026): in the game every car and lorry was a scooter to the people on foot, and nothing was red."""
import re
from pathlib import Path

from regress.common import *  # noqa: F401,F403

_JS = Path(__file__).parents[3] / "web/js/ext/game"
_LATE = {"world.physBroke": "set when the engine has stopped once"}  # name: why it may be missing in a game that has just begun


def _read():
    names = {}
    for f in sorted(_JS.rglob("*.js")):
        s = re.sub(r"/\*.*?\*/", " ", f.read_text(encoding="utf-8"), flags=re.S)
        s = re.sub(r"(^|[^:\"'`])//[^\n]*", r"\1", s)
        for obj, name in re.findall(r"\bS\??\.(live|phys|world|livingData)\??\.([A-Za-z_$][\w$]*)", s):
            names.setdefault(f"{obj}.{name}", f.relative_to(_JS).as_posix())
        for al, obj in set(re.findall(r"\b([A-Za-z]\w*) = S\??\.(live|phys|world|livingData)\s*[,;]", s)):  # (read through a short name, where that name means nothing else in the file)
            if len(re.findall(rf"\b{al} = (?!S\??\.{obj}\s*[,;])|[({{,]\s*{al}\s*(?==>|[,)}}]|=[^=])(?=[^;]{{0,80}}=>)|\b{al} =>|\b{al} (?:of|in) ", s)):
                continue
            for name in re.findall(rf"(?<![\w.]){al}\??\.([A-Za-z_$][\w$]*)(?!\w*\s*=[^=])", s):
                names.setdefault(f"{obj}.{name}", f.relative_to(_JS).as_posix())
    return {k: v for k, v in names.items() if k not in _LATE}


_NAMES = _read()

CHECKS = [
    dict(name="shared names: what the game reads from its shared modules is given by them, not by a test's stub alone",
         url="#game=hcm", ready="!!window.__app",
         init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050'}, stamps: {}, city: 'hcm', pos: {city: 'hcm', x: 446.4, y: 90.9, yaw: 1.2}})); " + RUN_CLOCK,
         steps=[("save", "ready", PHYS_READY), ("wait", 3000, "what is set in the first steps"),
                ("save", "m", f"Object.entries({_NAMES!r}).filter(([k]) => {{ const [o, n] = k.split('.'), t = __game[o]; return !t || !(n in Object(t)); }}).map((q) => q.join(' in '))"),
                ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect=f"{len(_NAMES)} > 60 && S.m.length === 0 || (console.log(JSON.stringify(S.m)), false)"),
]
