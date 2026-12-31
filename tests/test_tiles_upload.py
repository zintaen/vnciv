"""tools/tiles_upload.py --promote: the pending archive becomes live and the licence catalog follows it."""
import importlib.util
import json
import shutil
import tempfile
import unittest
from pathlib import Path

from pipeline import licences
from pipeline.fetch import ROOT

spec = importlib.util.spec_from_file_location("tiles_upload", ROOT / "tools" / "tiles_upload.py")
TU = importlib.util.module_from_spec(spec)
spec.loader.exec_module(TU)
MAN = ROOT / "web" / "data" / "game" / "streets.json"


class Promote(unittest.TestCase):
    def test_promote_leaves_the_licence_catalog_current(self):
        man = json.loads(MAN.read_text())
        pend = man.get("pending") or {**man, "sources": [s for s in man["sources"] if s != "game_google_buildings"] + ["game_google_buildings"]}  # (once promoted, no pending: a pretend one, the Google source last and once)
        with tempfile.TemporaryDirectory() as d:
            web = Path(d) / "data"
            (web / "game").mkdir(parents=True)
            shutil.copy(MAN, web / "game" / "streets.json")
            (web / "data-licences.json").write_text(json.dumps(licences.build(web)))  # (the catalog before the switch)
            TU.promote(web / "game" / "streets.json", pend, web)
            live = json.loads((web / "game" / "streets.json").read_text())
            cat = json.loads((web / "data-licences.json").read_text())
            self.assertEqual(live["archive"], pend["archive"])
            self.assertNotIn("pending", live)
            self.assertEqual(cat, json.loads(json.dumps(licences.build(web))), "the catalog is rebuilt after the switch")
            self.assertEqual(cat["files"]["game/streets.json"]["sources"], pend["sources"])
            self.assertIn("Google", cat["files"]["game/streets.json"]["attribution"])


class Beside(unittest.TestCase):
    """The fine ground and the roads' heights go up as what they are: named in the country's and the streets' manifests, beside the archive."""
    def said(self, *args):
        import contextlib
        import io
        out = io.StringIO()
        try:
            with contextlib.redirect_stdout(out):
                TU.main([*args, "--dry-run"])
        except SystemExit as e:
            return out.getvalue() + str(e)
        return out.getvalue()

    def test_the_wrong_pairs_are_refused(self):
        self.assertIn("goes with --country", self.said("--streets", "--fine"))
        self.assertIn("goes with --streets", self.said("--country", "--heights"))
        self.assertIn("goes with --streets", self.said("--country", "--streams"))
        for k in ("heights", "streams"):  # each beside the streets by its own flag, not the archive itself
            self.assertIn(json.loads(MAN.read_text())[k]["file"], self.said("--streets", f"--{k}"))
        self.assertIn("whole manifest", self.said("--country", "--fine", "--promote"))

    def test_the_fine_ground_goes_in_slices(self):
        arc = json.loads((ROOT / "web/data/game/country.json").read_text())["fine"]
        self.assertTrue(arc["bytes"] <= TU.WHOLE_MAX or arc.get("slice"), "over 500 MB: --country --fine --slice")
        if (ROOT / "web/dev/country" / arc["file"]).exists():
            said = self.said("--country", "--fine")
            for f, _, _ in TU.slices(arc):
                self.assertIn(f"{TU.BUCKET}/{f} ", said)


class Words(unittest.TestCase):
    def test_an_unknown_word_sends_nothing(self):
        """--help once uploaded the h3 archive again: help is printed, and any word the tool does not know stops it before anything is run."""
        import contextlib
        import io
        from unittest import mock
        with mock.patch.object(TU, "put") as put, mock.patch.object(TU, "run") as run, mock.patch.object(TU, "multipart") as many:
            with contextlib.redirect_stdout(io.StringIO()) as out:
                TU.main(["--streets", "--help"])
            self.assertIn("--dry-run", out.getvalue())
            for bad in (["--steets"], ["streets"], ["--streets", "--dryrun"]):
                with self.assertRaises(SystemExit) as e:
                    TU.main(bad)
                self.assertIn(bad[-1], str(e.exception))
            self.assertFalse(put.called or run.called or many.called)
            for k in ("heights", "streams"):  # (what lies beside the street archive is a word it knows)
                with contextlib.redirect_stdout(io.StringIO()):
                    try:
                        TU.main(["--streets", f"--{k}", "--dry-run"])
                    except SystemExit as e:
                        self.assertNotIn("unknown", str(e))


if __name__ == "__main__":
    unittest.main()
