"""Where the person gets stuck in HQ (pipeline/stuck.py): grouped, dropped after 30 days, switched off for good, never what is not sent."""
import contextlib
import io
import json
import os
import re
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

from pipeline import progress, stuck, talk


class Stuck(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.f = Path(t.name) / "signs.jsonl"
        for p in (mock.patch.dict(os.environ, VNCIV_PROGRESS=t.name), mock.patch("pipeline.progress.wake")):
            p.start()
            self.addCleanup(p.stop)
        with progress.board():
            pass

    def note(self, *L):
        with progress.board() as B:
            for k, what in L:
                stuck.add(B, k, what)

    def groups(self):
        return [(g["k"], g["what"], g["times"]) for g in stuck.groups(progress.read(), progress.shelf())]

    def test_equal_signs_become_one_the_most_frequent_first(self):
        self.note(("search", "ảnh xe"), ("refused", "/say 400"), ("search", "Xe ảnh"), ("refused", "/say 403"), ("search", "anh xe"), ("said", "đâu rồi"))
        self.assertEqual(self.groups(), [("search", "ảnh xe", 3), ("refused", "/say 400", 2), ("said", "đâu rồi", 1)])

    def test_a_no_is_never_asked_again(self):
        self.note(("search", "a b"), ("search", "c d"), ("search", "e f"))
        i = {g["what"]: g["id"] for g in stuck.groups(progress.read())}
        self.f.write_text(re.sub(r'"at": (\d+)', lambda m: f'"at": {int(m[1]) - 120}', self.f.read_text()))
        with progress.board() as B:
            for what, kw in (("a b", dict(state="open", options=[["Không", "", ""]], answer="Không")), ("c d", dict(state="done")), ("e f", dict(state="open"))):
                progress.add(B, "FEAT", what, sign=i[what], **kw)
                B["items"][-1]["at_time"] = time.time() - 60
        self.note(("search", "b a"), ("search", "d c"), ("search", "f e"))
        self.assertEqual(self.groups(), [("search", "d c", 1)])  # (done, and stuck again after it)

    def test_dropped_after_30_days_and_switched_off(self):
        old = {"at": time.time() - 31 * 86400, "k": "search", "what": "cũ", "n": 0}
        self.f.write_text(json.dumps(old) + "\n{broken\n")
        self.note(("search", "mới"))
        self.assertEqual(self.groups(), [("search", "mới", 1)])
        self.assertNotIn("cũ", self.f.read_text())
        with progress.board() as B:
            stuck.switch(B, False)
        self.note(("search", "lúc tắt"))
        self.assertFalse(self.f.exists())
        self.assertEqual(self.groups(), [])
        with progress.board() as B:
            stuck.switch(B, True)
        self.note(("search", "bật lại"))
        self.assertEqual(self.groups(), [("search", "bật lại", 1)])

    def test_the_board_shows_what_is_hidden_and_unseen(self):
        with progress.board() as B:
            for t, kw in (("tài liệu", dict(state="doing", files=["1-1-1.md"])), ("vừa kèm", dict(state="doing", files=["2-1-1.md"])), ("hỏi", dict(state="open", options=[["Có", "", ""], ["Không", "", ""]]))):
                progress.add(B, "FEAT", t, **kw)
                B["items"][-1].update(at_time=time.time() - (0 if t == "vừa kèm" else 4 * 86400))
        self.assertEqual({(k, w) for k, w, _ in self.groups()}, {("hidden", "files of 1"), ("unseen", "question 3")})

    def test_start_tells_once_a_day_and_all_of_them(self):
        self.note(*[("search", f"chữ {c}") for c in "abcdefgh"])
        with progress.board() as B:
            t = stuck.told(B)
            self.assertEqual(stuck.told(B), "")
        self.assertEqual(t.count("searched and found nothing"), 8)
        self.assertIn("--sign ID", t)
        with contextlib.redirect_stdout(io.StringIO()) as o:
            progress.main(["sign", "đâu rồi"])
        self.assertIn("noted", o.getvalue())
        self.assertIn("hq sign", Path(progress.__file__).read_text(encoding="utf-8").split("def start", 1)[1])

    def test_the_page_writes_its_own_kinds_only_and_its_person_answers(self):
        talk.PORTS = (0,)
        url = talk.serve(progress.board, progress.home, progress.live)

        def post(path, v):
            try:
                with urllib.request.urlopen(urllib.request.Request(url + path, json.dumps(v).encode(), {"Content-Type": "application/json", "Origin": url[:-1]})) as a:
                    return a.status
            except urllib.error.HTTPError as e:
                with e:
                    return e.code
        self.assertEqual(post("sign", {"k": "search", "what": "không\nthấy" + "x" * 500, "text": "chưa gửi"}), 204)
        s = self.f.read_text()
        self.assertNotIn("chưa gửi", s)
        self.assertEqual((s.count("\n"), len(json.loads(s)["what"])), (1, 200))
        for v in ({"k": "said", "what": "x"}, {"k": "typing", "what": "x"}, {"what": "x"}):
            self.assertEqual(post("sign", v), 400, v)
        with progress.board() as B:
            B["level"] = "outside"
        with contextlib.redirect_stdout(io.StringIO()):
            progress.main(["ask", "FEAT", "Thêm ô tìm?", "--sign", "0a1b2c3d", "--context", "c", "--advice", "a", "--option", "Làm|a|b", "--option", "Không|a|b"])
        self.assertEqual(post("say", {"n": 1, "pick": 0}), 204)
        self.assertEqual(progress.read()["items"][0]["answer"], "Làm")


if __name__ == "__main__":
    unittest.main()
