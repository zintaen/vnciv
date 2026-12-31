"""How each four-legged species goes: one motor (four.py Clips.gait), a table per species. Run it for its own check.

What was measured, and where (each read in full unless marked):
 E  Usherwood & Self Davies, eLife 2017, "Work minimization accounts for footfall phasing": Table 1, walking: share of the stride a foot stands, and how long after a hind
    foot the fore foot of the same side lands. Cow .69/.29, goat .72/.23, pig .66/.26, cat .66/.21, horse .67/.24, American bison .71/.16.
 C  Tijssen et al., PLoS ONE 2021, sound dairy cows: fore feet stand .68-.69 of the stride, hind feet .64; both feet of one side alone .08, a crossed pair alone .11 (which gives
    a phase of .24); the shank leans 25 degrees at landing, 46 (fore) and 30 (hind) when it leaves; the rump goes up and down by .04-.05 m twice a stride, highest at .25 and
    .75; the withers highest at 0 and .5.
 G  Rifkin et al., PLoS ONE 2019, goats on a walkway: 1.0 s a stride, .80 m, .9 m/s, stance .67 of it.
 K  Kinetic and temporospatial parameters in cats, BMC Vet Res 2013: .62 m/s, .80 s, .47 m; fore feet stand .60, hind feet .55. Bishop et al., PLoS ONE 2008: walk becomes trot at 1 m/s
    (Froude .5); a crouched cat spaces its footfalls evenly.
 D  Andrada et al., Front Bioeng Biotechnol 2023: walk 1.2 and trot 2.5 m/s (Malinois), 1.0 and 2.2 (Beagle).
 P  BMC Vet Res 2014, 10:37: pigs of 6 to 34 kg trot at 1.5 m/s.
 H  The Characteristics ... of Alternative Lateral Horse Gaits, Animals 2023: walk 1.4-1.8 m/s, .70-.60, phase .25; trot 2.5-6.5 m/s, .55-.30, phase .50.
 T  Heglund & Taylor, J Exp Biol 1988 (read through a page reader, not by eye): the trot an animal prefers: 1.09 M^.222 m/s, 3.35 M^-.130 strides a second.
 N  Loscher et al., Proc R Soc B 2016 (its abstract only): the head goes up and down twice a stride, against the trunk.
Not measured by anybody we could read, set by eye: water buffalo (between cow and bison), every gallop, every limp, how high a foot is lifted.
Speeds and times are taken down from the measured animals' size to these (withers 1.15 and .60 m) by the root of the height.
"""
import math

G = 9.81
# v m/s, T s a stride, duty (fore, hind): the share a foot stands, phase: the fore foot after the hind foot of its side, up: m a fore foot is lifted, bob: m the rump goes up and down (each
# way), nod: degrees the neck goes against it, lean: the shank at landing, leaving, folded (degrees, fore and hind), twist and roll of the hips, out: m a foot swings outward
WALK = {
    "cow": dict(v=1., T=1.12, duty=(.685, .64), phase=.26, up=.075, bob=.018, nod=3.6, f=(22, -34, -66), h=(19, -29, -18), twist=2.5, roll=3.2, sway=.012, out=.022, neck=(-4, -3, 3)),
    "buffalo": dict(v=.92, T=1.30, duty=(.71, .68), phase=.22, up=.060, bob=.020, nod=4.6, f=(19, -36, -56), h=(16, -26, -14), twist=2., roll=4.0, sway=.020, out=.030, neck=(-9, -6, 9)),
    "goat": dict(v=.90, T=.82, duty=(.69, .68), phase=.23, up=.055, bob=.007, nod=2.6, f=(21, -36, -92), h=(18, -33, -26), twist=2., roll=1.4, sway=.003, out=.0, neck=(3, 3, -4)),
    "pig": dict(v=.82, T=.70, duty=(.67, .65), phase=.26, up=.026, bob=.006, nod=.8, f=(13, -28, -46), h=(13, -24, -12), twist=4.5, roll=3.0, sway=.010, out=.0, neck=(-9, -7, 6), flop=9),
}
TROT = {
    "cow": dict(v=2.6, T=.66, duty=.45, up=.12, bob=.020, f=(20, -44, -88), h=(18, -34, -26), neck=(-2, -2, 2)),
    "buffalo": dict(v=2.2, T=.72, duty=.47, up=.10, bob=.018, f=(17, -38, -78), h=(15, -30, -22), neck=(-6, -5, 8)),
    "goat": dict(v=2.3, T=.45, duty=.40, up=.085, bob=.022, f=(20, -46, -104), h=(18, -36, -34), neck=(5, 4, -6)),
    "pig": dict(v=1.75, T=.43, duty=.46, up=.045, bob=.010, f=(12, -34, -62), h=(12, -30, -18), neck=(-8, -6, 8), flop=16),
}
# the gallop: when each foot lands. A cow's is heavy, one end after the other; a goat's hind feet land together and it is thrown up between; a pig's is short and quick
RUN = {
    "cow": dict(v=4.5, T=.58, duty=.31, up=.19, land=(0., .14, .46, .62), bob=.040, pitch=6., flex=8., neck=(-3, -3, 5)),
    "buffalo": dict(v=4.0, T=.65, duty=.33, up=.16, land=(0., .15, .45, .62), bob=.035, pitch=5., flex=6., neck=(-8, -6, 10)),
    "goat": dict(v=4.4, T=.40, duty=.23, up=.13, land=(0., .03, .50, .56), bob=.045, pitch=9., flex=15., neck=(3, 2, -2)),
    "pig": dict(v=3.5, T=.35, duty=.30, up=.075, land=(0., .10, .45, .55), bob=.018, pitch=5., flex=9., neck=(-7, -5, 7), flop=22),
}
LIMP = {"cow": (.55, 1.45, .06), "buffalo": (.5, 1.55, .055), "goat": (.5, .95, .04), "pig": (.45, .90, .03)}
DOG = {"walk": dict(v=.95, T=.62, duty=.64, phase=.21), "trot": dict(v=2.2, T=.42, duty=.42)}


def gaits(sp, tail, long):
    """A species' four gaits in four.py's words. long: m from its hip to its withers (the back tips as rump and withers go up by turns)."""
    ge, n = {}, len(tail)
    w = WALK[sp]
    ge["walk"] = dict(v=w["v"], T=w["T"], duty=w["duty"][1], duties=dict.fromkeys(("fL", "fR"), w["duty"][0]), phase=dict(hL=0., fL=w["phase"], hR=.5, fR=w["phase"] + .5),
                      beat=2, bob=w["bob"], bobat=.75, pbeat=2, pitch=(math.degrees(1.8 * w["bob"] / long), .25), twist=w["twist"], flex=(0., 0.), roll=w["roll"], sway=w["sway"],
                      neck=(*w["neck"], .6, .75), bow=(w["nod"], .72), out=w["out"], flop=w.get("flop", 0), drop=-.012, wag=6, tail=[0] * n, up=w["up"], f=w["f"], h=w["h"])
    t = TROT[sp]
    ge["trot"] = dict(v=t["v"], T=t["T"], duty=t["duty"], phase=dict(hL=0., fR=.02, hR=.5, fL=.52), beat=2, bob=t["bob"], bobat=.52, pitch=(0., 0.), twist=2., flex=(.8, 0.), roll=1.2,
                      neck=(*t["neck"], 1.5, .1), flop=t.get("flop", 0), drop=-.015, wag=5, tail=[0] * n, up=t["up"], f=t["f"], h=t["h"])
    r = RUN[sp]
    ge["run"] = dict(v=r["v"], T=r["T"], duty=r["duty"], phase=dict(zip(("hL", "hR", "fR", "fL"), r["land"])), beat=1, bob=r["bob"], bobat=.45, pitch=(r["pitch"], .42), twist=1.,
                     flex=(r["flex"], .97), roll=1., neck=(*r["neck"], 2., .1), flop=r.get("flop", 0), ears=-12, drop=-.025, wag=8, tail=[-v for v in tail], up=r["up"], f=(12, -42, -96), h=(14, -40, -32))
    v, T, up = LIMP[sp]
    ge["limp"] = dict(v=v, T=T, duty=.68, duties=dict(fL=.44), phase=dict(hL=0., fL=w["phase"], hR=.5, fR=w["phase"] + .5), beat=2, bob=.004, bobat=.05, pitch=(1.2, .3), twist=2., flex=(.6, 0.), roll=2.4,
                      sway=-.006, neck=(*(x - 3 for x in w["neck"][:2]), w["neck"][2] + 4, 1., .15), lame=dict(fL=1.3), nod=7., nodat=.86, ears=-8, drop=-.008, wag=3, tail=[0] * n, up=up, f=(8, -28, -60), h=(8, -24, -16))
    for g in ge.values():
        up, f, h = g.pop("up"), g.pop("f"), g.pop("h")
        g |= dict(lift=dict(f=up, h=up * .85), lean=dict(f=f, h=h), toes=dict(f=-55, h=-45), over=34, mid=dict(f=0., h=0.), narrow=.9)
    return ge


def alone(d, ph, pair):
    """The share of a stride (feet stand d = (fore, hind) of it) in which only these two feet stand"""
    at = dict(hL=0., fL=ph, hR=.5, fR=ph + .5)
    up = [k for k in at if k not in pair]
    down = lambda k, x: (x - at[k]) % 1 < d[k[0] == "h"]  # noqa: E731
    return sum(all(down(k, i / 2000) for k in pair) and not any(down(k, i / 2000) for k in up) for i in range(2000)) / 2000


def track(sp, w, feet):
    """m the hind foot lands behind the print of the fore foot of its side (minus: past it). feet: (z of a fore, of a hind foot at rest)"""
    s = w["v"] * w["T"]
    return (feet[0] + s * w["duty"][0] / 2 - s * (1 - w["phase"])) - (feet[1] + s * w["duty"][1] / 2)


if __name__ == "__main__":
    assert abs(alone((.685, .64), .24, ("fL", "hL")) - .08) < .015 and abs(alone((.685, .64), .24, ("fL", "hR")) - .11) < .02, "the cow of C from its phase"
    import herd_numbers as HN
    for n, H in HN.HERD.items():
        sp, J = H["species"], H["joints"]
        w, t, hip = WALK[sp], TROT[sp], J["femur_L"][1]
        change = math.sqrt(w["v"] * t["v"])  # (where the game goes from walk to trot: boned.js)
        print(f"{n:11} a stride of the walk {w['v'] * w['T']:.2f} m, {1 / w['T']:.2f} a second; the hind foot lands {track(sp, w, (J['ftoe_L'][2], J['htoe_L'][2])) * 100:.0f} cm behind the fore foot's print; "
              f"walk Fr {w['v'] ** 2 / G / hip:.2f}, change at {change:.2f} m/s Fr {change ** 2 / G / hip:.2f}; trot as T says {1.09 * H['kg'] ** .222:.1f} m/s, {1 / (3.35 * H['kg'] ** -.13):.2f} s, here {t['v']}, {t['T']}")
        assert .2 < change ** 2 / G / hip < .6
        assert min(w["duty"]) > .55 and t["duty"] < .5
    v = [tuple(WALK[s][k] for k in ("phase", "nod", "f")) for s in WALK]
    assert len(set(v)) == len(v), "every species its own"
