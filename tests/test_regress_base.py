"""The regress runner (and sweep2d, perf_heap, qa, artshot) uses a server already listening at its base only when that
server serves this checkout's web/: a run once hit another worktree's server on the same port and tested that tree."""
import http.server
import shutil
import sys
import tempfile
import threading
import unittest
from functools import partial
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from regress.common import WEB, serves_this_tree  # noqa: E402
from regress.runner import missing_assets, own_base  # noqa: E402


def serve(directory):
    h = partial(http.server.SimpleHTTPRequestHandler, directory=str(directory))
    h.log_message = lambda *a: None
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), h)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}/"


class RegressBase(unittest.TestCase):
    def test_this_tree(self):
        srv, base = serve(WEB)
        try:
            self.assertTrue(serves_this_tree(base))
            self.assertEqual(own_base(base), base)
        finally:
            srv.shutdown()

    def test_another_tree_with_the_same_files(self):
        other = Path(tempfile.mkdtemp())
        try:
            (other / "js/ext").mkdir(parents=True)
            shutil.copy(WEB / "js/ext/index.js", other / "js/ext/index.js")  # what the old check compared
            srv, base = serve(other)
            try:
                self.assertFalse(serves_this_tree(base))
                self.assertNotEqual(own_base(base), base)
            finally:
                srv.shutdown()
        finally:
            shutil.rmtree(other)

    def test_explicit_url(self):
        # the caller's choice (ci_memory: head's perf_heap against main's web/ served on a port it names), unless
        # nothing answers there
        other = Path(tempfile.mkdtemp())
        try:
            (other / "index.html").write_text("main's tree")
            srv, base = serve(other)
            try:
                self.assertEqual(own_base(base, explicit=True), base)
                self.assertNotEqual(own_base(base), base)
            finally:
                srv.shutdown()
                srv.server_close()
            self.assertNotEqual(own_base(base, explicit=True), base)
        finally:
            shutil.rmtree(other)

    def test_nothing_there(self):
        srv, base = serve(WEB)
        srv.shutdown()
        srv.server_close()
        self.assertFalse(serves_this_tree(base))
        self.assertFalse(list(WEB.glob(".serves-*")), "the probe file is removed")


class Assets(unittest.TestCase):
    def test_a_listed_file_that_is_absent_or_empty_is_named(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / "there").write_text("x")
            (root / "empty").touch()
            self.assertEqual(missing_assets({"there": {}, "empty": {}, "absent": {}}, root), ["absent", "empty"])


if __name__ == "__main__":
    unittest.main()
