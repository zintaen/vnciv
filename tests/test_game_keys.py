"""The role-play's keys all go through keys.js and no two share a default (a key bound beside the registry, like the
quests' old hard-coded Q, took the press before a new binding on the same letter could see it)."""
import re
import unittest
from pathlib import Path

GAME = Path(__file__).resolve().parents[1] / "web" / "js" / "ext" / "game"
ROWS = [
    re.compile(r'addKey\(\{ action: "(\w+)", default: "([^"]*)"'),  # a feature's own key
    re.compile(r'\[\d+, "(\w+)", "([^"]*)", G\.'),  # mode/settings.js's table
    re.compile(r'\["(\w+)", "([^"]*)", \(\) => t\('),  # features/fun.js ACTS
]
# a key read straight off the event, beside the registry (a feature's key hook that claims y / n only on its own card is fine)
RAW = re.compile(r'e\.key(?:\.toLowerCase\(\))? [!=]==? "[a-z]"')


class GameKeys(unittest.TestCase):
    def test_game_key_defaults_are_unique_and_registered(self):
        seen, raw = {}, []
        for p in GAME.rglob("*.js"):
            s = p.read_text(encoding="utf-8")
            for rx in ROWS:
                for action, key in rx.findall(s):
                    assert key not in seen, f"default key {key!r}: {seen[key]} and {action} ({p.name})"
                    seen[key] = action
            raw += [f"{p.name}: {m}" for m in RAW.findall(s)]
        assert len(seen) >= 18, sorted(seen.items())  # (the scan still finds the tables)
        assert not raw, raw
