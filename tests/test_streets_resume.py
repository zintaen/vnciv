"""A province's build that was stopped goes on from what it kept, and starts anew when anything it is made from changed."""
from pipeline.build import game_streets as gs


def test_goes_on_after_a_stop(tmp_path):
    d, keys, asked = tmp_path / "t", [(i, 0) for i in range(7)], []

    def work(lot):
        for k in lot:
            asked.append(k)
            if len(asked) == 6:
                raise KeyboardInterrupt
            yield k, "x"

    gs.same(d, "a")
    try:
        gs.in_lots(d, keys, work, lambda _: None, size=3)
    except KeyboardInterrupt:
        pass
    gs.same(d, "a")
    got = gs.in_lots(d, keys, work, lambda _: None, size=3)
    assert [k for k, _ in got] == keys and asked.count((0, 0)) == 1 and asked.count((3, 0)) == 2
    gs.same(d, "b")
    assert sorted(p.name for p in d.iterdir()) == ["made_from"]


def test_other_squares_are_another_part():
    assert gs.made_from("VN56", [(1, 1)]) != gs.made_from("VN56", [(1, 2)])
