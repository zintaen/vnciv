"""The buffalo's scan looks over its shoulder: its neck and head turned ahead, so that it stands as the others do (raw units: 1 long, +z ahead)."""
import numpy as np

# (from z, to z: where the turn fades in along the neck; the pivot's x and z; degrees to the right), from the head back
TURNS = [(.20, .32, 0., .25, -22), (.06, .22, 0., .13, -16)]
ASIDE = (.19, .295, .058)  # what the turns leave: the head this far beside the middle, from z to z


def ahead(P):
    P = P.copy()

    def s(a, b, x):
        t = np.clip((x - a) / (b - a), 0, 1)
        return t * t * (3 - 2 * t)
    for z0, z1, x, z, deg in TURNS:
        w = np.radians(deg) * s(z0, z1, P[:, 2]) * s(-.14, -.02, P[:, 1])  # (each point turned by its own share of the angle: a bend, not a shear)
        a, b = P[:, 0] - x, P[:, 2] - z
        P[:, 0], P[:, 2] = x + a * np.cos(w) + b * np.sin(w), z - a * np.sin(w) + b * np.cos(w)
    z0, z1, off = ASIDE
    horn = (np.abs(P[:, 0] + off) > .09 + .9 * np.clip(.29 - P[:, 2], 0, .05)) & (P[:, 1] > .1785) & (P[:, 2] > .165)  # (the horns reach back over the neck and go with the head)
    P[:, 0] += off * np.where(horn, 1, s(z0, z1, P[:, 2]))
    return P
