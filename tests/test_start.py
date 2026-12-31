"""START with a program that is no AI: a clean clone, and a script that types only commands START printed. The computer can tell it nothing about
who it is (`ps` is silent, as in a sandbox or on Windows): what works here works for any agent."""
import contextlib
import json
import os
import re
import shlex
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


@unittest.skipIf(os.name == "nt", "its stand-ins for gh and ps are shell scripts")
class Start(unittest.TestCase):
    def work(self, login, role):
        """one person's session from START to STOP"""
        with tempfile.TemporaryDirectory() as t:
            t = Path(t).resolve()
            git = lambda *a: subprocess.run(["git", *a], check=True, capture_output=True)
            git("clone", "-q", "--no-checkout", str(ROOT), str(t / "vnciv"))
            git("-C", str(t / "vnciv"), "sparse-checkout", "set", "pipeline", "docs/agents", ".github")
            git("-C", str(t / "vnciv"), "checkout", "-q")
            for f in ("AGENTS.md", "pipeline/__main__.py", "pipeline/progress.py", "pipeline/progress.html", "pipeline/talk.py", "pipeline/rights.py"):
                shutil.copy(ROOT / f, t / "vnciv" / f)  # (as they are here, committed or not)
            (t / "bin").mkdir()
            for name, does in (("gh", f"echo {login}"), ("ps", "exit 1")):
                (t / "bin" / name).write_text(f"#!/bin/sh\n{does}\n")
                (t / "bin" / name).chmod(0o755)
            env = {k: v for k, v in os.environ.items() if not k.startswith(("CLAUDE", "VNCIV"))} | {"PATH": f"{t / 'bin'}:{os.environ['PATH']}", "BROWSER": "true"}
            told, end = [(t / "vnciv/AGENTS.md").read_text()], ""

            def types(cmd, code=0):
                """only what was printed before may be typed, and only with the ending START asked for"""
                form = " ".join(cmd.split()[:2 if cmd.startswith("hq") else 1])
                self.assertRegex("\n".join(told), rf"(pipeline |`){form}\b")
                r = subprocess.run([sys.executable, "-m", "pipeline", *shlex.split(cmd + end)], cwd=t / "vnciv", env=env, capture_output=True, text=True, timeout=60)
                self.assertEqual(r.returncode, code, r.stdout + r.stderr)
                told.append(r.stdout)
                return r.stdout
            try:
                out = types("start")
                end = " " + re.search(r"`(--as \w+)`", out)[1]
                page = re.search(r"http://127\.0\.0\.1:\d+/", out)[0]
                for r in ("FIX", "FEAT"):
                    if role == "BUILD":
                        self.assertIn("GitHub refuses", types(f"start {r}", 1))
                self.assertIn(f"docs/agents/{role if role != 'FEAT' else 'FEATURE'}.md", types(f"start {role}"))
                self.assertIn("nothing written", types("hq next"))
                n = types(f'hq new {role} "mái nhà"').split()[0]
                types(f'hq step {n} "đo" --doing')

                def writes(text):
                    urllib.request.urlopen(urllib.request.Request(page + "say", json.dumps({"n": int(n), "text": text}).encode(), {"Content-Type": "application/json", "Origin": page[:-1]}))
                writes("dốc hơn một chút")
                out = types("hq next")
                self.assertIn("dốc hơn một chút", out)
                self.assertIn("nothing written", types("hq next"))
                types(re.search(r"answer: python3 -m pipeline (hq say \d+)", out)[1] + ' "đã rõ"')
                writes("thôi, giữ như cũ")
                self.assertIn("giữ như cũ", types("hq wait"))
                self.assertIn("nothing written", types("hq next"))  # what one of the two has said the other does not say again
                types(f'hq step {n} "đo" --done')
                types(f"hq set {n} --state done")
                second = types(f'hq new {role} "cửa sổ"').split()[0]
                self.assertIn("say how far", types("stop", 1))
                types(f'stop {second} "còn khung cửa" --as-is')
                end = ""
                self.assertIn("còn khung cửa", types("start"))  # the next session is told
                B = json.loads((t / "vnciv/data/interim/progress/board.json").read_text())
                self.assertEqual([(m["by"] == "person", m["text"]) for m in B["talk"]], [(True, "dốc hơn một chút"), (False, "đã rõ"), (True, "thôi, giữ như cũ")])
                self.assertEqual([x["state"] for x in B["items"]], ["done", "open"])
                return "\n".join(told[1:])
            finally:
                p = t / "vnciv/data/interim/progress/watch.pid"
                for _ in range(30):  # (the last START's own watcher takes the place as soon as the first is gone)
                    with contextlib.suppress(OSError, ValueError):
                        os.kill(int(p.read_text()), signal.SIGTERM)
                    time.sleep(.1)

    def test_the_owner(self):
        self.assertNotIn("never change them", self.work("zintaen ADMIN", "FIX"))

    def test_a_member(self):
        self.assertIn("never change them", self.work("friend WRITE", "FEAT"))

    def test_somebody_from_the_community(self):
        out = self.work("someone READ", "BUILD")
        self.assertIn("pull request", out)
        for w in ("FIX:", "FEAT:"):
            self.assertNotIn(w, out)


if __name__ == "__main__":
    unittest.main()
