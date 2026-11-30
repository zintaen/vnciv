"""Browser regression suite: the command line of tools/regress/ (runner.py documents it; one checks file per feature in
tools/regress/checks/).

    uv run --with playwright python tools/regress.py             # every check, against http://127.0.0.1:8765/
    uv run --with playwright python tools/regress.py back esc    # only checks whose name contains "back" or "esc"
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # (the package tools/regress/ shadows this file on import)
from regress import main  # noqa: E402

if __name__ == "__main__":
    main()
