"""Points in a ward's rings (counts.py, left_out.py)."""
import numpy as np


def inside(P, R):
    """Which points lie in the rings (even and odd)."""
    out = np.zeros(len(P), bool)
    for r in R:
        for (ax, ay), (bx, by) in zip(r, np.roll(r, -1, 0)):
            if ay != by:
                c = (P[:, 1] < ay) != (P[:, 1] < by)
                out[c] ^= P[c, 0] < ax + (P[c, 1] - ay) / (by - ay) * (bx - ax)
    return out
