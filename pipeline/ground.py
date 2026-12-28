"""Ground out of a surface model: takes roofs (and crowns, where a height for them is given) off a height grid such as Copernicus.

ground(dsm, cell, cover, tall): arrays of the same shape; cell = metres a cell; cover = share of the cell that is built (0..1);
tall = how high the houses there are (m). Outside built-up land the grid stays as it is. Inside:
1. the broad relief is taken off, 2. what is left is opened (lowest value within REACH, then highest): anything narrower than
2 x REACH goes, 3. no cell is lowered by more than the houses there are tall, so that a real hill under houses stays,
4. smoothed over SMOOTH, 5. blended into the untouched grid over the edge of the built-up land.
In hills (broad slope from FLAT to HILLY) the grid stays: in built-up Da Lat it lies 1.1 m from an independent ground model (GEDTM30),
and taking roofs off there flattened streets whose mapped grade is 15 to 50 %.
ponytail: a block of roofs wider than 2 x REACH without one open cell keeps part of its height; a lidar ground model would settle it."""
import numpy as np

REACH, SMOOTH, BROAD = 165., 90., 600.  # metres
FLAT, HILLY = .01, .03  # broad slope
BUILT = .08  # share of the cell from which roofs matter


def ground(dsm, cell, cover, tall, crowns=3.):
    from scipy import ndimage as N
    z = np.asarray(dsm, float)
    r = max(1, round(REACH / cell))
    y, x = np.ogrid[-r:r + 1, -r:r + 1]
    disc = x * x + y * y <= r * r + r
    built = N.binary_dilation(cover > BUILT, iterations=max(1, round(60 / cell)))
    g = z
    for _ in range(2):  # the second round takes the broad relief from the first round's ground, not from the roofs
        broad = N.gaussian_filter(N.minimum_filter(g, 3), BROAD / cell / 2, mode="nearest")
        low = broad + N.grey_opening(z - broad, footprint=disc, mode="nearest")
        high = N.maximum_filter(np.nan_to_num(tall), 3) * 1.2 + crowns
        g = np.where(built, np.maximum(low, z - high), z)
    base = N.gaussian_filter(g, 200 / cell, mode="nearest")
    slope = N.maximum_filter(np.hypot(*np.gradient(base, cell)), max(1, round(BROAD / cell)))  # a crest is level too, but not flat land
    hilly = np.clip((slope - FLAT) / (HILLY - FLAT), 0, 1)
    s = N.gaussian_filter(g, SMOOTH / cell, mode="nearest")
    w = N.gaussian_filter(built.astype(float), 45 / cell, mode="nearest")
    w = np.clip(w * 2 - .5, 0, 1)
    return w * ((1 - hilly) * s + hilly * z) + (1 - w) * z


def banks(dsm, g, cell, lines, least=1.):
    """Puts back dykes, embankments and railway banks that ground() wore down. lines: [[(column, row), ...], ...] in cells, the OSM ways
    tagged embankment (yes, dyke, two_sided, left, right), man_made=dyke / embankment, and railways outside bridges and tunnels.
    The height is the lower quarter of the untouched grid along 300 m each way of the line itself, so that roofs beside it do not count."""
    from scipy import ndimage as N
    out = g.copy()
    for L in lines:
        L = np.asarray(L, float)
        d = np.r_[0, np.cumsum(np.hypot(*np.diff(L, axis=0).T))]
        if d[-1] < 1:
            continue
        s = np.arange(0, d[-1] + .25, .5)
        x, y = np.interp(s, d, L[:, 0]), np.interp(s, d, L[:, 1])
        k = (x > 0) & (y > 0) & (x < g.shape[1] - 1) & (y < g.shape[0] - 1)
        if k.sum() < 4:
            continue
        x, y = x[k], y[k]
        top = N.percentile_filter(N.map_coordinates(dsm, [y, x], order=1), 25, size=min(len(x), max(3, round(1200 / cell))), mode="nearest")
        top = N.uniform_filter1d(top, max(3, round(200 / cell)), mode="nearest")
        i, j = np.rint(y).astype(int), np.rint(x).astype(int)
        up = top > g[i, j] + least
        np.maximum.at(out, (i[up], j[up]), top[up])
    return out


if __name__ == "__main__":  # a flat town with roofs, and a bare ridge under houses
    n = 120
    rng = np.random.default_rng(1)
    c = np.zeros((n, n))
    c[20:100, 20:100] = .4
    roofs = np.where(rng.random((n, n)) < .7, 10., 0.) * (c > 0)
    out = ground(5 + roofs, 30, c, np.full((n, n), 10.))
    assert abs(out[30:90, 30:90] - 5).max() < 1.5 and abs(out[:10] - 5).max() < .1
    ridge = 100 * np.sin(np.arange(n) / 8)[:, None] + np.zeros((n, n))
    assert abs(ground(ridge, 30, c, np.full((n, n), 10.)) - ridge).max() < 6
    z = np.full((60, 60), 5.) + 6 * (np.arange(60) == 30)
    assert abs(banks(z, np.full((60, 60), 5.), 30, [[(30, 2), (30, 57)]])[10:50, 30] - 11).max() < .1  # a dyke comes back
