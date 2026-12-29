"""python -m pipeline street <start|setup|list|claim|measure|look|judge|entry|reread|check|news|update|change|submit|place|game|level|state|rules> (docs/agents/BUILD.md)"""


def main(a):
    cmd, a = (a[0], a[1:]) if a else ("", [])
    if cmd == "start":  # what a new computer types first: what is missing here, then what can be built
        from .machine import main as f
        from .plan import show
        bad = f(a)
        print()
        show(["area"], first=True)
        return bad
    if cmd == "setup":
        from .machine import main as f
    elif cmd == "list":
        from .plan import show as f
    elif cmd == "claim":
        from .plan import claim as f
    elif cmd == "submit":
        from .plan import submit as f
    elif cmd == "state":
        from .state import main as f
    elif cmd == "game":
        from .game import main as f
    elif cmd == "level":
        from .level import main as f
    elif cmd == "place":
        from .place import main as f
    elif cmd == "rules":
        from .rules import version
        print(version())
        return 0
    elif cmd == "check":
        from .check import main as f
    elif cmd == "news":
        from .news import main as f
    elif cmd in ("update", "change"):
        from . import update
        f = getattr(update, cmd)
    elif cmd in ("measure", "look", "judge", "entry", "reread"):
        from . import work
        f = getattr(work, cmd if cmd != "look" else "look_at")
    else:
        print(__doc__)
        return 2
    from .. import progress
    held = progress.street(cmd, a)
    if held:
        print(held)
        return 1
    code = 1
    try:
        code = f(a)
    finally:
        progress.street(cmd, a, code or 0)
    return code
