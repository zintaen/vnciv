"""The repository carries no machine-local paths: no committed symlink (a local link to an archive folder was once
committed: broken in every clone, and it named a home folder) and no absolute home-folder path in any tracked text file."""
import pathlib
import shutil
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
HOME = "/" + "Users/"  # (split so this file does not match itself)


def git(*a):
    return subprocess.run(["git", *a], cwd=ROOT, capture_output=True, text=True).stdout


@unittest.skipUnless(shutil.which("git") and (ROOT / ".git").exists(), "not a git checkout")
class RepoHygiene(unittest.TestCase):
    def test_no_symlinks(self):
        self.assertEqual([l.split("\t")[-1] for l in git("ls-files", "-s").splitlines() if l.startswith("120000")], [])

    def test_the_owner_keeps_the_working_rules(self):
        """GitHub takes the last line that fits; a file moved or renamed would silently lose its keeper."""
        rows = [l.split() for l in (ROOT / ".github/CODEOWNERS").read_text().splitlines() if l and l[0] != "#"]
        for r in rows:
            self.assertTrue(r[0][0] != "/" or (ROOT / r[0].strip("/")).exists(), r[0])  # (without a slash in front: that name in any folder, there or not)

        def keeper(f):
            return next((r[1:] for r in reversed(rows) if ("/" + f).startswith(r[0]) or r[0][0] != "/" and "/" + r[0] in "/" + f), [])
        for f in ["AGENTS.md", ".github/CODEOWNERS", *(str(x.relative_to(ROOT)) for x in (ROOT / "docs/agents").glob("*.md") if x.name not in ("BACKLOG.md", "DEEP_CHECKS.md"))]:
            self.assertEqual(keeper(f), ["@zintaen"], f)

    def test_no_home_paths(self):
        self.assertEqual(git("grep", "-lI", "-F", HOME).split(), [])


if __name__ == "__main__":
    unittest.main()
