import json

from pipeline import osm_fixes as F


def test_fixes(monkeypatch):
    clusters = F.Path(F.__file__).parent / "street/clusters.json"  # (the measured streets' own; not on every branch)
    J = {tuple(p) for c in (json.loads(clusters.read_text())["clusters"] if clusters.exists() else []) for s in c["stretches"] for p in [*s["ends"], *s.get("via", [])]}
    J |= {tuple(p) for w in F.FIX["ways"].values() for p in w["line"]}
    monkeypatch.setitem(F.FIX, "tags", {**F.FIX["tags"], "5": {"set": {"name": "Đường Thử", "noexit": "yes"}, "source": "photo", "date": "2026-12-24"}})
    assert F.tags(5, {"name": "x", "surface": "concrete"}) == {"name": "Đường Thử", "noexit": "yes", "surface": "concrete"}
    assert F.tags(1, {"a": "b"}) == {"a": "b"}
    for i, f in [*F.FIX["tags"].items(), *F.FIX["ways"].items()]:
        assert f["date"] and set(f["source"].split("; ")) <= {"photo", "survey", "own correction"}
    for i, w in F.FIX["ways"].items():
        assert int(i) < 0 and w["tags"]["highway"]
        assert tuple(w["line"][0]) in J, f"way {i} must start on a point of its neighbour"


def test_lines(monkeypatch):
    f = {"osm": [[106.1, 10.1], [106.2, 10.1], [106.3, 10.1]], "line": [[106.1, 10.1001], [106.15, 10.1], [106.3, 10.1002]], "refs": [0, None, 2], "width_m": 6.2}
    monkeypatch.setitem(F.FIX, "lines", {"7": f})
    monkeypatch.setitem(F.FIX, "ways", {"-9": {"tags": {"highway": "service"}, "line": [[106.3, 10.1], [106.4, 10.1]]}})
    monkeypatch.setattr(F, "MOVED", F._moved())
    pts = [(106.1, 10.1), (106.2, 10.1), (106.3, 10.1)]
    assert F.line(7, pts, [11, 12, 13]) == ([tuple(p) for p in f["line"]], [11, -7001, 13])
    assert F.line(8, [(106.3, 10.1), (106.5, 10.1)]) == [(106.3, 10.1002), (106.5, 10.1)]  # a neighbour follows its junction
    assert F.line(7, pts[:2]) == pts[:2]  # OpenStreetMap has changed the way: ours is not forced on it
    assert F.tags(7, {"width": "4"}) == {"width": "6.2"}
    assert list(F.ways()) == [(-9, {"highway": "service"}, [(106.3, 10.1002), (106.4, 10.1)])]


def test_the_corrected_lines_hold_together():
    seen = {}
    for i, f in F.FIX["lines"].items():
        assert len(f["refs"]) == len(f["line"]) and f["date"] and set(f["source"].split("; ")) <= {"photo", "survey", "own correction"}
        J = [j for j in f["refs"] if j is not None]
        assert J == sorted(set(J)) and J[0] == 0 and J[-1] == len(f["osm"]) - 1, f"way {i} must keep both its ends, in order"
        for k, j in enumerate(f["refs"]):
            if j is not None:
                assert seen.setdefault(F._key(f["osm"][j]), f["line"][k]) == f["line"][k], f"way {i}: a junction lies at two places"
