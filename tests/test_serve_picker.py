"""The game's picker (web/dev/inspect.js) is in the pages `pipeline serve` sends and nowhere in what is published."""
import functools
import http.server
import threading
import unittest
import urllib.request
from pathlib import Path

from pipeline.__main__ import _range_handler, _with_picker

WEB = Path(__file__).resolve().parents[1] / "web"


class Picker(unittest.TestCase):
    def test_only_the_local_server_adds_it(self):
        class Quiet(_with_picker(_range_handler())):
            def log_message(self, *a):
                pass
        s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(WEB)))
        threading.Thread(target=s.serve_forever, daemon=True).start()
        self.addCleanup(s.server_close)
        self.addCleanup(s.shutdown)
        get = lambda p: urllib.request.urlopen(f"http://127.0.0.1:{s.server_port}{p}", timeout=10).read()  # noqa: E731
        for p in ("/", "/travel", "/travel.html?a=1"):
            self.assertEqual(get(p).count(b"/dev/inspect.js"), 1, p)
        self.assertNotIn(b"/dev/inspect.js", get("/dev/assets.html"))
        for f in [WEB / "index.html", WEB / "travel.html", *(WEB / "js").rglob("*.js")]:
            self.assertNotIn(b"dev/inspect.js", f.read_bytes(), f)


if __name__ == "__main__":
    unittest.main()
