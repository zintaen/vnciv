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

    def test_no_home_paths(self):
        self.assertEqual(git("grep", "-lI", "-F", HOME).split(), [])


if __name__ == "__main__":
    unittest.main()
