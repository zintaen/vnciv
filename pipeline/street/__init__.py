"""python -m pipeline street <start|setup|list|claim|measure|look|judge|entry|reread|check|news|update|change|submit|place|photos|area|game|level|state|rules> (docs/agents/BUILD.md)"""
import subprocess


def main(a):
    cmd, a = (a[0], a[1:]) if a else ("", [])
    if cmd == "start":  # what a new computer types first: what is missing here, then what can be built
        from .machine import main as f
        from .plan import show
        from ..model_gate import shut
        from ..say import say
        no = shut()
        print(say("Lần đầu? Hãy làm mẫu tập trước, vài phút, không cần tài khoản: python3 tools/blender/example_post.py\n"
                  + (f"Muốn dựng một mẫu vật? {no}\n" if no else "Muốn dựng một mẫu vật: chỉ cần Python, git và uv. Tìm việc: python3 -m pipeline catalogue free \"tên\"\n") +
                  "Muốn đo một con phố: trước hết hỏi xem phố có đủ ảnh 360 độ không: python3 -m pipeline street photos TỈNH \"TÊN PHỐ\" (không cần khóa, không tải gì)\n",
                  "The first time? The practice piece first, minutes, no account: python3 tools/blender/example_post.py\n"
                  + ("A model? Not open yet: the sample models are still to be approved.\n" if no else "A model needs only Python, git and uv. What is free: python3 -m pipeline catalogue free NAME\n") +
                  "First of all for a street: has it enough 360-degree photos to be measured? python3 -m pipeline street photos TOWN [STREET]   (needs no key, no download)\n"))
        f(a)
        print()
        show(["area"], first=True)
        return 0  # (what is missing for measuring is no failure: most people come for a model)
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
    elif cmd == "photos":
        from .cover import main as f
    elif cmd == "area":
        from .area import main as f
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
    except subprocess.TimeoutExpired as e:
        print(f"No answer in time from: {' '.join(map(str, e.cmd))}. Check the network and run it again.")
    finally:
        progress.street(cmd, a, code or 0)
    return code
