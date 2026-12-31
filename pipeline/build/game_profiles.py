"""The long profile of every road and railway: how high each lies along its whole length, as it would have been built.

The ground (FABDEM, 30 m) under a road's middle is no road: its noise alone made expressways of 40 %. Here each class
keeps to the steepest slope its design standard allows, with cuttings and banks where the ground differs:

- expressways 6 % (TCVN 5729:2012: 4 to 6 % by speed), their ramps 7 %;
- roads outside towns, TCVN 4054:2005 table 15, plain or hill / mountain (the ground across the road steeper than 30 %, table 4);
- railways 1.2 %, 2.5 % on a pass.

A real pass is steeper than its class: where the ground itself climbs on for SUSTAIN m, a road may climb with it, to HARD.
Bridges and tunnels have no ground of their own: they run from end to end, tunnels at 4 % at most (4054, 5.7.3); a bridge
clears what passes under it, and its approaches begin as far back as the slope asks.

How: z is the middle between the highest line that slope allows under the ground's peaks and the lowest over its
hollows. Both are Lipschitz with the edge's own limit, so their middle is too, over every junction of the network; each is
one shortest-path run from a virtual node (scipy), minutes for the country.

    uv run --group h3 --with scipy python -m pipeline.build.game_profiles W,S,E,N [streets.pmtiles heights.pmtiles]
"""
from __future__ import annotations

import gc
import gzip
import hashlib
import json
import math
import os
import pickle
import sys
import time
from multiprocessing import get_context
from pathlib import Path

import numpy as np

from .game_city import PBF
from .game_streets import H as HALF, M, MANIFEST, SIDE, TILES_ORIGIN, Z as TZ, write_tiles
from ..sources_game_country import FABDEM_NOTICE
from .game_true_heights import fabdem

STEP = 20.0  # m between points
CLS = {"motorway": 0, "motorway_link": 1, "trunk": 2, "trunk_link": 2, "primary": 3, "primary_link": 3, "secondary": 4, "secondary_link": 4, "tertiary": 5, "tertiary_link": 5,
       "unclassified": 6, "residential": 6, "living_street": 6, "service": 6}
RAIL = 9
#            plain or hill, mountain (%): trunk as class III, primary III/IV, secondary IV/V, tertiary V, the rest VI
LIMIT = {0: (5, 6), 1: (6, 7), 2: (5, 7), 3: (6, 8), 4: (7, 10), 5: (7, 10), 6: (9, 11), RAIL: (1.2, 1.8)}
HARD = {0: 6, 1: 7, 2: 11, 3: 11, 4: 11, 5: 11, 6: 15, RAIL: 2.5}  # where the ground climbs on and on (4054, 5.7.1: never over 11 %; lanes are steeper; hand brakes are laid down for railways up to 25 per mille, QCVN 08)
CURVE = {0: 120, 1: 60, 2: 60, 3: 45, 4: 35, 5: 30, 6: 15, RAIL: 120}  # m along the road over which its slope changes
SUSTAIN = 300.0
TUNNEL, SLAB, CLEAR, CLEAR_BIG, CLEAR_RAIL = 4.0, 0.65, 4.5, 4.75, 6.0  # clear height: TCVN 4054:2005, 4.10.2 and figure 2: 4,75 m over roads of class I to III, 4,50 m over the rest (never under 4,30 m where an old road is rebuilt); people and cycles alone 2,50 m (4.10.3)
OVER_WATER = 1.2  # m: a bridge that crosses no road stands this high over the lowest ground along it, which is the water's: its slab and half a metre of air, our own choice (the small ones over the canals of the delta lay in the water)
WIDE = {0: 6.0, 1: 4.0, 2: 6.0, 3: 5.0, 4: 4.0, 5: 3.5, 6: 2.5, RAIL: 0.0}  # m from a road's middle to its edge, about: so far a road that joins it lies in its level carriageway
MOUTH = 3.0  # %: and climbs no more than this there
_KNOWN = json.loads(Path(__file__).with_name("bridge_heights.json").read_text())
TALL = {int(k): v["m"] for k, v in _KNOWN["ways"].items()}  # {way: m}: bridges whose height over the ground is published
SHIPS = {int(w): (r["m"], *at, r.get("derived", False)) for r in _KNOWN["clear"] for w, at in r["ways"].items()}  # {way: (m free over the water, lon, lat of the channel, from the waterway's class alone)}
BEAM, RAMP, RAMP_MOST, CREST, CHANNEL, BANK = 2.5, 4.0, 5.0, 150.0, 50.0, 2.0  # our own choice: m from a ship's clearance to the road; % at which the way up to it climbs, on every class, and at most, where the bridge would else end high in the air; m over which the crest is rounded; m from its middle that lie level; m a bank at the end of a bridge with a published clearance is high at most
EASY = 22.0  # %: a lane that joins the road whose bridge it passes under may be as steep as this, our own choice, where the bridge would else be too low (4.10.2 is kept, a lane has no class)

FOOT = 28.0  # %: and as this, our own choice again, where not even a person could else walk under it (2.05 m; three places in the country)


def lines(box):
    """The ways of the extract in box: [(id, class, bridge, tunnel, oneway, layer, refs, [(lon, lat)])]."""
    import osmium
    w, s, e, n = box
    out = []
    for o in osmium.FileProcessor(str(PBF)).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter("highway", "railway")):
        t = o.tags
        c = CLS.get(t.get("highway"))
        if c is None and t.get("railway") == "rail" and not t.get("service"):
            c = RAIL
        if c is None or t.get("area") == "yes":
            continue
        p = [(q.ref, q.lon, q.lat) for q in o.nodes if q.location.valid()]
        if len(p) < 2 or not any(w <= x <= e and s <= y <= n for _, x, y in p):
            continue
        try:
            lay = int(t.get("layer", "0"))
        except ValueError:
            lay = 0
        if c == 6 and t.get("highway") == "service" and (t.get("bridge", "no") == "no" or t.get("service") == "parking_aisle"):
            continue  # (yards and drives: no bridge climbs over a yard; the floors of a car park are no bridges)
        out.append((o.id, c, t.get("bridge", "no") != "no", t.get("tunnel", "no") not in ("no", "building_passage"), t.get("oneway") in ("yes", "-1") or c == 0, lay, [q[0] for q in p], [q[1:] for q in p]))
    # the small streets within some 400 m of a bridge alone: elsewhere they lie on the hill as it is, and there are ten times as many of them as of the rest
    cell = lambda q: (int(q[0] * 250), int(q[1] * 250))  # noqa: E731
    near = {(i + a, j + b) for v in out if v[2] for i, j in map(cell, v[7]) for a in (-1, 0, 1) for b in (-1, 0, 1)}
    return [v for v in out if v[1] != 6 or v[2] or any(cell(q) in near for q in v[7])]


def snapped(ways):
    """{(way, ref)}: where a bridge was drawn through a point of what passes under it (a mapper's snap, no junction): the bridge goes on there, and so does what lies on a lower layer.
    Only a through road's bridge, or one over a railway: a village path's "bridge" of two metres that meets a lane does meet it."""
    at = {}
    for k, w in enumerate(ways):
        if w[2]:
            for r in w[6][1:-1]:
                at[r] = []
    for k, w in enumerate(ways):
        for i, r in enumerate(w[6]):
            if r in at:
                at[r].append((k, 2 if 0 < i < len(w[6]) - 1 else 1))
    out = set()
    for r, l in at.items():
        for k, n in l:
            low = [(j, m) for j, m in l if ways[j][5] < ways[k][5]]
            if n == 2 and ways[k][2] and sum(m for _, m in low) >= 2 and (ways[k][1] <= 4 or any(ways[j][1] == RAIL for j, _ in low)):
                out.add((k, r))
    return out


def network(ways):
    """The ways cut every STEP m → points (x, y), edges (a, b, m, class, flag 1 bridge 2 tunnel), per way its points (x, y)."""
    from .h3grid import to_map
    mean = np.cumsum([0] + [len(w[7]) for w in ways])
    # (at a junction the greater road is level across its width: who joins it has that much less room to climb. A lane of 22 % rose by 36 % over its last metres)
    meet = {}
    for _, c, _, _, _, _, refs, _ in ways:
        for i, r in enumerate(refs):
            v = c + (0.5 if i in (0, len(refs) - 1) else 0)
            meet[r] = min(meet.get(r, 99), v)
    flat = np.array([p for w in ways for p in w[7]])
    flat = np.stack(to_map(flat[:, 0], flat[:, 1]), 1) * M  # (metres of the atlas's map: x east, y south)
    ll, at, ea, own, off = [], {}, [], [], snapped(ways)
    for k, (_, c, br, tu, _, _, refs, pts) in enumerate(ways):
        ids, last, gap = [], len(refs) - 1, 0.0
        for h, (r, p) in enumerate(zip(refs, flat[mean[k]:mean[k + 1]].tolist())):
            best = meet[r]
            new = WIDE[int(best)] if best < c + (0.5 if h in (0, last) else 0) and c != RAIL else 0.0
            if (k, r) in off:
                r = (ways[k][5], r)  # (the bridges of one layer still meet there)
            i = at.get(r)
            if i is None:
                i = at[r] = len(ll)
                ll.append(p)
            if ids:
                q = ll[ids[-1]]
                m = math.hypot(p[0] - q[0], p[1] - q[1])
                t0, t1 = min(gap, m), max(m - new, min(gap, m))
                n = max(1, math.ceil((t1 - t0) / STEP))
                stops = sorted({t for t in (t0, *(t0 + (t1 - t0) * j / n for j in range(1, n)), t1) if 0.5 < t < m - 0.5}) + [m]
                was = 0.0
                for t in stops:
                    if t < m:
                        ll.append((q[0] + (p[0] - q[0]) * t / m, q[1] + (p[1] - q[1]) * t / m))
                    to = i if t == m else len(ll) - 1
                    if to != ids[-1]:
                        ea.append((ids[-1], to, t - was, c, br | tu << 1, k, t <= t0 + 0.5 or was >= t1 - 0.5))
                        ids.append(to)
                    was = t
            if not ids or ids[-1] != i:
                ids.append(i)
            gap = new
        own.append(np.array(ids))
    return np.array(ll), np.array(ea, float), own


def envelope(n, a, b, cost, h):
    """min over all t of h[t] + the cheapest way from t: h where NaN counts for nothing."""
    from scipy.sparse import csr_matrix
    from scipy.sparse.csgraph import dijkstra
    ok = np.flatnonzero(np.isfinite(h))
    lo = h[ok].min() - 1
    G = csr_matrix((np.r_[cost, cost, h[ok] - lo], (np.r_[a, b, np.full(len(ok), n)], np.r_[b, a, ok])), shape=(n + 1, n + 1))
    return dijkstra(G, indices=n)[:n] + lo


def spread(n, a, b, w, z, turns):
    """z evened out along the edges, `turns` times (NaN: filled from its neighbours)."""
    ok = np.isfinite(z)
    v = np.where(ok, z, 0.0)
    for _ in range(turns):
        m = ok.astype(float)
        s = np.bincount(a, w * v[b] * m[b], n) + np.bincount(b, w * v[a] * m[a], n)
        c = np.bincount(a, w * m[b], n) + np.bincount(b, w * m[a], n)
        t = c > 0
        v = np.where(ok & t, 0.5 * v + 0.5 * s / np.maximum(c, 1e-9), np.where(t, s / np.maximum(c, 1e-9), v))
        ok = ok | t
    return np.where(ok, v, np.nan)


def round_off(n, a, b, L, z, cls):
    """z with its corners rounded: every class over its own CURVE m (table 19 of 4054 and its like ask for long curves on fast roads, short ones in a lane)."""
    s = np.array([CURVE[c] for c in cls.tolist()], float)
    k = np.zeros(n)
    np.maximum.at(k, a, s)
    np.maximum.at(k, b, s)
    k = 0.5 * (k / max(CURVE.values())) ** 2
    w = s ** 2 / L  # (evenly along unlike pieces; and at a junction the greater road goes its way)
    c = np.bincount(a, w, n) + np.bincount(b, w, n)
    for _ in range(int((max(CURVE.values()) / STEP) ** 2 * 2)):
        z = z + k * ((np.bincount(a, w * z[b], n) + np.bincount(b, w * z[a], n)) / np.maximum(c, 1e-9) - z)
    return z


def crossings(xy, E, ways):
    """Where a bridge passes over another line it shares no point with: [(edge over, edge under)]."""
    cell = {}
    A, B = E[:, 0].astype(int), E[:, 1].astype(int)
    mid = (xy[A] + xy[B]) / 2
    C = np.floor(mid / STEP).astype(np.int64)
    key = lambda c: c[:, 0] * 1_000_003 + c[:, 1]  # noqa: E731
    over = C[E[:, 4].astype(int) & 1 > 0]
    for i in np.flatnonzero(np.isin(key(C), np.concatenate([key(over + [x, y]) for x in (-1, 0, 1) for y in (-1, 0, 1)]))).tolist():
        cell.setdefault(tuple(C[i].tolist()), []).append(i)
    out = []
    for i in np.flatnonzero(E[:, 4].astype(int) & 1).tolist():
        u, v = (mid[i] // STEP).astype(int)
        lay = ways[int(E[i, 5])][5]
        p, r = xy[A[i]], xy[B[i]] - xy[A[i]]
        for x in (-1, 0, 1):
            for y in (-1, 0, 1):
                for j in cell.get((u + x, v + y), ()):
                    if j == i or int(E[j, 4]) & 2 or len({A[i], B[i], A[j], B[j]}) < 4 or (int(E[j, 4]) & 1 and ways[int(E[j, 5])][5] >= lay):
                        continue
                    q, s = xy[A[j]], xy[B[j]] - xy[A[j]]
                    k = r[0] * s[1] - r[1] * s[0]
                    if abs(k) < 1e-6:
                        continue
                    d = q - p
                    t, w = (d[0] * s[1] - d[1] * s[0]) / k, (d[0] * r[1] - d[1] * r[0]) / k
                    if 0 <= t <= 1 and 0 <= w <= 1:
                        out.append((i, j, *(p + t * r)))
    # (a road mapped twice: at one place its first copy goes over the second and its second over the first; no bridge at all)
    at = {}
    for q in out:
        at.setdefault((round(q[2] / 4), round(q[3] / 4)), []).append(q)
    # (not where three lie over one another, the middle one in both pairs: at Ngã ba Huế the top deck ran through the ring under it)
    twice = lambda q: any(o[1] != q[1] and E[o[0], 5] != E[q[0], 5] and E[o[0], 5] != E[q[1], 5] and E[o[1], 5] != E[q[0], 5] and math.hypot(o[2] - q[2], o[3] - q[3]) < 2 for u in (-1, 0, 1) for v in (-1, 0, 1) for o in at.get((round(q[2] / 4) + u, round(q[3] / 4) + v), ()))  # noqa: E731
    return [q[:2] for q in out if not twice(q)]


FOOT_M = 3.0  # m: nearer than this to the end of a bridge nothing passes under it (its abutment stands there), our own figure: half a lane and its verge


def at_foot(xy, E, X, ways=None):
    """Which crossings lie at a bridge's very end, where its road comes to the ground: the mapper drew the two lines 0.2 to 0.6 m over each other. The two roads meet there, level: a passage of 3 m under
    the bridge's end made a hump of 2 m in 3 m of road (9 of the 13 lowest passages of the country were such).
    Not so a motorway, a railway and a bridge two layers up: nothing joins those level. They pass over, and only their mapped end is a few metres short (some 30 in the country)."""
    A, B, bridge = E[:, 0].astype(int), E[:, 1].astype(int), E[:, 4].astype(int) & 1 > 0
    land = np.zeros(len(xy), bool)
    land[A[~bridge]] = land[B[~bridge]] = True
    out = []
    for i, j in X:
        if E[i, 3] in (0, RAIL) or (ways and ways[int(E[i, 5])][5] - ways[int(E[j, 5])][5] > 1):
            out.append(False)
            continue
        p, r, q, s = xy[A[i]], xy[B[i]] - xy[A[i]], xy[A[j]], xy[B[j]] - xy[A[j]]
        t = ((q[0] - p[0]) * s[1] - (q[1] - p[1]) * s[0]) / (r[0] * s[1] - r[1] * s[0])
        L = math.hypot(*r)
        out.append(bool((land[A[i]] and t * L < FOOT_M) or (land[B[i]] and (1 - t) * L < FOOT_M)))
    return np.array(out, bool)


def met(xy, E, own, X):
    """E and own with the road of each crossing in X (at_foot's) led through the bridge's end: one point, so one height. Left apart, the bridge's end stood 1.2 m over its water and the dyke's lane ran against its side."""
    A, B, bridge = E[:, 0].astype(int), E[:, 1].astype(int), E[:, 4].astype(int) & 1 > 0
    land = np.zeros(len(xy), bool)
    land[A[~bridge]] = land[B[~bridge]] = True
    via, more, own = {}, [], list(own)
    for i, j in X:
        r, q = xy[B[j]] - xy[A[j]], [v for v in (A[i], B[i]) if land[v]]
        t = lambda v: float((xy[v] - xy[A[j]]) @ r) / max(float(r @ r), 1e-9)  # noqa: E731, B023
        v = min(q, key=lambda v: float(np.hypot(*(xy[v] - xy[A[j]] - np.clip(t(v), 0, 1) * r))))  # noqa: B023
        if v not in own[int(E[j, 5])]:
            via.setdefault(j, {})[int(v)] = float(np.clip(t(v), 0, 1))
    E = E.copy()
    for j, q in via.items():
        ids, at = sorted(q, key=q.get), [0.0, *sorted(q.values()), 1.0]
        L, chain, k = E[j, 2], [A[j], *ids, B[j]], int(E[j, 5])
        rows = np.repeat(E[j:j + 1], len(chain) - 1, 0)
        rows[:, 0], rows[:, 1], rows[:, 2] = chain[:-1], chain[1:], np.diff(at) * L
        E[j] = rows[0]
        more.append(rows[1:])
        o = own[k]
        own[k] = np.insert(o, int(np.flatnonzero((o[:-1] == A[j]) & (o[1:] == B[j]))[0]) + 1, ids)
    return np.concatenate([E, *more]), own


def ways_round(n, a, b, cost, pairs, most):
    """For each (i, j) of edges: the most their heights can differ, by the shortest way along the roads from the one to the other; `most` where that is more; and that way's edges: (its two ends, the pair's number)."""
    import heapq
    from scipy.sparse import csr_matrix
    G = csr_matrix((np.r_[cost, cost], (np.r_[a, b], np.r_[b, a])), shape=(n, n))
    P, I, W = G.indptr, G.indices, G.data
    out, way = [], []
    for x, (i, j) in enumerate(pairs):
        ends, seen, heap, d = {int(a[j]), int(b[j])}, {int(a[i]): 0.0, int(b[i]): 0.0}, [(0.0, int(a[i])), (0.0, int(b[i]))], most
        back = {}
        while heap:
            c, u = heapq.heappop(heap)
            if c > seen[u]:
                continue
            if u in ends:
                d = c
                while u in back:
                    way.append((back[u], u, x))
                    u = back[u]
                break
            for v, w in zip(I[P[u]:P[u + 1]].tolist(), W[P[u]:P[u + 1]].tolist()):
                if c + w < seen.get(v, most):
                    seen[v] = c + w
                    back[v] = u
                    heapq.heappush(heap, (c + w, v))
        out.append(d)
    return np.array(out), way


def profiles(ways, log=print):
    t0 = time.time()
    from .game_country import to_lonlat
    xy, E, own = network(ways)
    X = crossings(xy, E, ways)
    foot = [x for x, q in zip(X, at_foot(xy, E, X, ways)) if q]
    log(f"{len(X):,} crossings, {len(foot)} at a bridge's very end: the two roads are one there")
    E, own = met(xy, E, own, foot)
    n, a, b, L = len(xy), E[:, 0].astype(int), E[:, 1].astype(int), np.maximum(E[:, 2], 0.05)
    cls, flag = E[:, 3].astype(int), E[:, 4].astype(int)
    log(f"{len(ways):,} ways, {n:,} points, {L.sum() / 1000:,.0f} km, {time.time() - t0:.0f} s")
    # the ground: across the road's width too, and how steep it lies across (4054, table 4: over 30 % is mountain)
    d = xy[b] - xy[a]
    d /= np.maximum(np.hypot(*d.T), 1e-6)[:, None]
    nx = np.zeros((n, 2))
    for q in (a, b):
        np.add.at(nx, q, np.where((d[:, :1] < 0) | ((d[:, :1] == 0) & (d[:, 1:] < 0)), -d, d))
    nx = np.c_[-nx[:, 1], nx[:, 0]] / np.maximum(np.hypot(*nx.T), 1e-6)[:, None]
    H = np.stack([fabdem(*to_lonlat(*((xy + nx * o) / M).T)) for o in (-60, -8, 0, 8, 60)])
    raw = H[1:4].mean(0)
    steep = np.abs(H[4] - H[0]) / 120 > 0.30
    # points in the air or under the hill have no ground: all their edges a bridge's or a tunnel's
    solid = np.zeros(n, bool)
    solid[a[flag == 0]] = solid[b[flag == 0]] = True
    from scipy.sparse import csr_matrix
    from scipy.sparse.csgraph import connected_components
    part = connected_components(csr_matrix((np.ones(len(a)), (a, b)), shape=(n, n)), directed=False)[1]
    solid |= np.bincount(part, solid)[part] == 0  # (a bridge joined to nothing)
    g = np.where(solid, raw, np.nan)
    calm = spread(n, a, b, 1 / L, g, 12)
    long_ = spread(n, a, b, 1 / L, calm, int((SUSTAIN / STEP) ** 2 / 2))
    mount = steep[a] | steep[b]
    base = np.array([LIMIT[c][int(m)] for c, m in zip(cls.tolist(), mount.tolist())])
    hard = np.array([HARD[c] for c in cls.tolist()], float)
    lim = np.clip(np.nan_to_num(np.abs(long_[b] - long_[a])) / L * 100 * 1.1 + 0.5, base, np.maximum(base, hard))
    lim = np.where(flag & 2, np.minimum(lim, TUNNEL), lim)
    # (two ways drawn over the same two points: envelope's matrix adds their costs, and a track there climbed as steeply as the road that shares it. Together they may climb as the easier of them)
    pair = np.minimum(a, b) * n + np.maximum(a, b)
    _, inv, many = np.unique(pair, return_inverse=True, return_counts=True)
    two = np.flatnonzero(many[inv] > 1)

    mouth = E[:, 6] > 0

    def climb(lim):
        c = np.where(mouth, np.minimum(lim, MOUTH), lim) / 100 * L
        least = np.full(len(many), np.inf)
        np.minimum.at(least, inv[two], c[two])
        c[two] = least[inv[two]] / many[inv[two]]
        return c
    cost = climb(lim)
    # (a road that passes under a bridge and joins it a few metres on rises with it: each turn raised both again, by 20 m in the end. The small roads of that way round climb as steeply as they may; and no more is asked for than that gives.)
    X = crossings(xy, E, ways)
    X = [x for x, q in zip(X, at_foot(xy, E, X, ways)) if not q]
    full = np.array([SLAB + (CLEAR_RAIL if cls[j] == RAIL else CLEAR_BIG if cls[j] <= 3 else CLEAR) for _, j in X])
    room, _ = ways_round(n, a, b, cost, X, 8.0)
    short = {(min(p[:2]), max(p[:2])) for p in ways_round(n, a, b, cost, [x for x, c, m in zip(X, full, room) if m < c], 8.0)[1]}
    at = np.isin(np.minimum(a, b) * n + np.maximum(a, b), [p * n + q for p, q in short]) & (cls >= 3) & (cls != RAIL) & (flag == 0)
    lim = np.where(at, np.maximum(lim, hard), lim)
    cost = climb(lim)
    # (the clear height comes first: the lanes of that way round give more still)
    room = ways_round(n, a, b, cost, X, 8.0)[0]
    key, was = np.minimum(a, b) * n + np.maximum(a, b), lim
    for turn in range(6):  # (another way round may be the shorter one then; the last three for who walks)
        want, most = (full + np.where(np.array([cls[i] for i, _ in X]) <= 2, 2.5, 0.3), EASY) if turn < 3 else (np.full(len(X), SLAB + 2.05), FOOT)
        low = [(x, t, m) for x, t, m in zip(X, want, room) if SLAB + 0.5 <= m < t]  # (over a lane by a main road well more: else the lane goes up with it by a storey)
        slope, more = {}, np.ones(len(a))  # (no more than it takes over the whole length of that way: it climbs evenly)
        for p, q, x in ways_round(n, a, b, cost, [x for x, _, _ in low], 8.0)[1]:
            k = min(p, q) * n + max(p, q)
            slope[k] = max(slope.get(k, 1), low[x][1] / low[x][2])
        for i in np.flatnonzero(np.isin(key, list(slope))):
            more[i] = slope[int(key[i])]
        lim = np.where((more > 1) & (cls == 6) & (flag == 0), np.clip(lim * more, was, np.maximum(lim, most)), lim)
        cost = climb(lim)
        room = ways_round(n, a, b, cost, X, 8.0)[0]
    # (the two roads join at the very foot of the bridge: a dyke's path at a bridge's end. No bridge can be there: they meet level)
    flat = room < SLAB + 0.5
    log(f"{len(X):,} crossings, of them {flat.sum()} level: " + ", ".join(f"{ways[int(E[i, 5])][0]}/{ways[int(E[j, 5])][0]}" for (i, j), q in zip(X, flat) if q))
    level = {E[x[0], 5] for x, q in zip(X, flat) if q}
    X, full, room = [x for x, q in zip(X, flat) if not q], full[~flat], room[~flat]
    mid = lambda h: (envelope(n, a, b, cost, h) - envelope(n, a, b, cost, -h)) / 2  # noqa: E731
    cap = np.full(n, np.nan)
    for k, w in enumerate(ways):
        if w[0] in TALL:
            cap[own[k]] = raw[own[k]] + TALL[w[0]]
    under = (lambda z: np.minimum(z, envelope(n, a, b, cost, cap))) if np.isfinite(cap).any() else (lambda z: z)
    z = z0 = under(mid(round_off(n, a, b, L, mid(calm), cls)))  # (where a corner is rounded over its limit it is brought back)
    # (and never over the ground by more than the storeys that lie under it, and 4 m, as a neighbour's ramp may lift what lies below: small bridges that lead round into each other went up by 1.5 m a turn)
    top = {}
    for _ in range(4):
        new = {}
        for (i, j), c in zip(X, full.tolist()):
            w = int(E[i, 5])
            new[w] = max(new.get(w, -1e9), z0[a[j]] + c, z0[b[j]] + c, top.get(int(E[j, 5]), -1e9) + c)
        top = new
    span = np.flatnonzero((flag & 1 > 0) & (cls != RAIL) & ~np.isin(E[:, 5], list(level)))
    low = np.full(len(ways), np.inf)
    np.minimum.at(low, np.r_[E[span, 5], E[span, 5]].astype(int), np.r_[raw[a[span]], raw[b[span]]])
    wet = np.full(n, np.nan)
    for q in (a, b):
        wet[q[span]] = np.fmax(wet[q[span]], low[E[span, 5].astype(int)] + OVER_WATER)
    from .h3grid import to_map
    known = {i: (m, *(float(np.ravel(v)[0]) * M for v in to_map(np.array([x]), np.array([y]))), q) for i, (m, x, y, q) in SHIPS.items()}
    high, rows = ships(n, a, b, L, E, flag, xy, raw, solid, cost, ways, own, known)
    wet = np.fmax(wet, high)
    log("ships pass under: " + ", ".join(f"{i} {m} m" + (f" (only {g})" if g < m else "") + (f" at {p} %" if p > RAMP else "") + (f" ENDS {e} m HIGH" if e else "") for i, m, g, p, e in rows))
    for turn in range(TURNS := 9):  # (a bridge over a bridge: from below upwards; and each time the crest is rounded, which takes a little of it off again)
        need = wet.copy()
        for (i, j), c, m in zip(X, full.tolist(), room.tolist()):
            v = max(z[a[j]], z[b[j]]) + (min(c + 0.5, m) if turn < TURNS - 4 else min(c, m))
            v = min(v, top[int(E[i, 5])] + 4)
            for q in (a[i], b[i]):
                need[q] = np.nanmax([need[q], v])
        if np.isfinite(need).any():
            z = np.maximum(z, -envelope(n, a, b, cost, -need))
            if turn < TURNS - 4:  # (the last ones without: they meet)
                z = mid(round_off(n, a, b, L, z, cls))
    log(f"{len(X):,} crossings; heights in {time.time() - t0:.0f} s")
    return dict(xy=xy, E=E, z=z, up=z - z0, raw=raw, calm=calm, lim=lim, own=own, X=np.array(X).reshape(-1, 2), room=room, solid=solid)


def told(ways, P):
    """Which ways the tiles are told of: every greater road and railway, and of the small streets those on a bridge or on the way up to one."""
    return {w[0]: P["own"][k] for k, w in enumerate(ways) if w[1] != 6 or w[2] or P["up"][P["own"][k]].max() > 0.2}


def ships(n, a, b, L, E, flag, xy, raw, solid, cost, ways, own, known):
    """How high the road lies at least so that ships pass under the bridges in known: level over the channel, then down at RAMP (up to RAMP_MOST where the bridge is short for it), along every way that goes on from there (NaN: nothing asked).
    And [(way, m asked, m got, % of its ramps, m its end lies over the ground)]. Where the clearance is only that of the waterway's class, no more than the bridge's own length lets it climb from the ground at its ends: what we only infer lifts no road before a measured house."""
    deck, dry = np.where(flag & 1, L, 1e6), np.where(solid, raw, np.nan)
    far = envelope(n, a, b, deck, np.where(solid, 0.0, np.nan))  # m along the bridge to where it ends
    foot = envelope(n, a, b, deck * RAMP / 100, dry) - far * RAMP / 100  # and the ground there
    top, rows, own_ramp = np.full(n, np.nan), [], np.full(len(a), RAMP)
    for k, w in enumerate(ways):
        if w[0] not in known:
            continue
        m, x, y, derived = known[w[0]]
        ids = own[k]
        s = np.r_[0, np.cumsum(np.hypot(*np.diff(xy[ids], axis=0).T))]
        mid = int(np.hypot(*(xy[ids] - (x, y)).T).argmin())
        low, run = raw[ids].min(), max(1.0, far[ids[mid]] - CHANNEL - CREST / 2)  # (the rounding takes half its length)
        rise = low + m + BEAM - (0 if derived else BANK) - foot[ids[mid]]
        ramp = float(np.clip(100 * rise / run, RAMP, RAMP_MOST))
        h, over = m + BEAM, max(0.0, rise - ramp / 100 * run)
        if derived:
            ramp, h, over = RAMP, min(h, h - rise + RAMP / 100 * run), 0.0
        own_ramp[E[:, 5] == k] = ramp
        d = np.maximum(np.abs(s - s[mid]) - CHANNEL, 0)
        q = d < CREST
        top[ids[q]] = np.fmax(top[ids[q]], low + h - ramp / 100 * d[q] ** 2 / (2 * CREST))
        rows.append((w[0], m, round(h - BEAM, 1), round(ramp, 1), round(float(over + BANK), 1) if over > 0.05 else 0))
    return (-envelope(n, a, b, np.minimum(cost, own_ramp / 100 * L), -top) if rows else top), rows


def low_signs(ways, P):
    """Where what drives under a bridge finds less than the tallest vehicle needs: [(x, y, heading in degrees, east 0, north 90, the height written)] of a P.117 for each way in, 20 m before the bridge (TCVN 4054:2005, 4.10.2).
    What is written is 0.3 m less than what is free, our own choice."""
    E, xy, z, out = P["E"], P["xy"], P["z"], []
    a, b = E[:, 0].astype(int), E[:, 1].astype(int)
    for i, j in P["X"].tolist():
        v = z[a[i]] - max(z[a[j]], z[b[j]]) - SLAB
        if v >= 4.45 or E[j, 3] == RAIL:
            continue
        ids = P["own"][int(E[j, 5])]
        for at, step in ((int(np.flatnonzero(ids == a[j])[0]), -1), (int(np.flatnonzero(ids == b[j])[0]), 1)):
            d, k = 0.0, at
            while d < 20 and 0 <= k + step < len(ids):
                d += float(np.hypot(*(xy[ids[k + step]] - xy[ids[k]])))
                k += step
            to = xy[ids[k - step]] - xy[ids[k]] if k != at else xy[ids[at]] - xy[ids[at + step]] if 0 <= at + step < len(ids) else xy[b[j]] - xy[a[j]]
            out.append((*xy[ids[k]].tolist(), round(math.degrees(math.atan2(-to[1], to[0]))), math.floor(v * 10 - 3) / 10))
    return out


def tile(raw, key, way, xy, z, rail=(), kind=None, low=()):
    """One street tile's heights: {number of the edge in its core: [dm, then each step less the one before]}, at equal steps of STEP m at most from the edge's one end to its other
    and "l": the heights written before low bridges [[x, y, heading, m], …]
    and "r": [[number of the row in its rail, [heights likewise], [m from, m to, 1 bridge or 2 tunnel, …]], …]
    (no places and no ids: with the archive it belongs to and without it nothing, so FABDEM's CC BY-NC-SA stays out of OpenStreetMap's data)."""
    doc, out, o = json.loads(raw), {}, (np.array(key) + 0.5) * SIDE * M
    core = doc.get("core") or dict(nodes=[], ways=[], edges=[])
    N, W = core["nodes"], core["ways"]
    for i, e in enumerate(core["edges"]):
        ids = way.get(W[e[2]][0])
        if ids is None:
            continue
        p = np.array([N[2 * e[0]:2 * e[0] + 2], *zip(e[3::2], e[4::2]), N[2 * e[1]:2 * e[1] + 2]], float)
        d = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
        g = (xy[ids] - o) * [1, -1]
        near = np.flatnonzero((np.abs(g) < HALF + 200).all(1))
        if len(near) < 2:
            continue
        g, h = g[max(0, near[0] - 1):near[-1] + 2], z[ids][max(0, near[0] - 1):near[-1] + 2]
        A, B = g[:-1], g[1:] - g[:-1]

        def lie(t):
            q = np.c_[np.interp(t, d, p[:, 0]), np.interp(t, d, p[:, 1])]
            u = np.clip(((q[:, None] - A) * B).sum(2) / np.maximum((B * B).sum(1), 1e-9), 0, 1)
            k = np.hypot(*np.moveaxis(A + u[..., None] * B - q[:, None], 2, 0)).argmin(1)
            return h[k] + u[np.arange(len(q)), k] * (h[k + 1] - h[k])
        # (as many pieces as the line needs to be followed to NEAR m: a steep lane's level mouth was cut off by a piece of 15 m)
        n, near_, full = max(1, math.ceil(d[-1] / STEP)), 0.12, np.linspace(0, d[-1], max(2, math.ceil(d[-1] / 1.5)) + 1)
        want = lie(full)
        while True:
            t = np.linspace(0, d[-1], n + 1)
            v = lie(t)
            if d[-1] / (n + 1) < 3 or np.abs(np.interp(full, t, v) - want).max() < near_:
                break
            n += 1
        v = np.rint(v * 10).astype(int)
        out[i] = [int(v[0]), *np.diff(v).tolist()]
    if low:
        out["l"] = [[round(float(x - o[0]), 1), round(float(o[1] - y), 1), h, v] for x, y, h, v in low]
    if rail and any(r[0] == 0 for r in doc.get("rail") or []):
        loc = [(xy[i] - o) * [1, -1] for _, i in rail]
        A, B = np.concatenate([g[:-1] for g in loc]), np.concatenate([np.diff(g, axis=0) for g in loc])
        h0, h1, f = np.concatenate([z[i][:-1] for _, i in rail]), np.concatenate([z[i][1:] for _, i in rail]), np.concatenate([np.full(len(i) - 1, kind[k]) for k, i in rail])
        m = (np.abs(A) < HALF + 200).all(1)
        A, B, h0, h1, f = A[m], B[m], h0[m], h1[m], f[m]
        for i, row in enumerate(doc["rail"]):
            if row[0] or not len(A):
                continue
            p = np.array(row[1:], float).reshape(-1, 2)
            d = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]

            def ask(t):
                q = np.c_[np.interp(t, d, p[:, 0]), np.interp(t, d, p[:, 1])]
                u = np.clip(((q[:, None] - A) * B).sum(2) / np.maximum((B * B).sum(1), 1e-9), 0, 1)
                far = np.hypot(*np.moveaxis(A + u[..., None] * B - q[:, None], 2, 0))
                k = far.argmin(1)
                r = np.arange(len(q))
                return h0[k] + u[r, k] * (h1[k] - h0[k]), f[k], far[r, k]
            v, _, far = ask(np.linspace(0, d[-1], max(1, math.ceil(d[-1] / STEP)) + 1))
            if far.max() > 12:  # (no line of ours: the ground's)
                continue
            t = np.arange(1, d[-1], 2.0)
            on, spans = ask(t)[1] if len(t) else [], []
            for s, k in zip(t.tolist(), np.asarray(on).tolist()):
                if k and spans and spans[-1][2] == k and s - spans[-1][1] < 2.5:
                    spans[-1][1] = round(s + 1)
                elif k:
                    spans.append([round(s - 1), round(s + 1), int(k)])
            v = np.rint(v * 10).astype(int)
            out.setdefault("r", []).append([i, [int(v[0]), *np.diff(v).tolist()], [x for s in spans for x in s]])
    return out or None


class Told:
    """The points of each told way, in three flat arrays: a dict of a million arrays was copied whole into every writer (its counts of references alter the pages), 8 times 4 GB."""

    def __init__(self, way):
        self.ids = np.array(sorted(way), np.int64)
        self.all = np.concatenate([way[i] for i in self.ids.tolist()]).astype(np.int32)
        self.end = np.cumsum([0] + [len(way[i]) for i in self.ids.tolist()])

    def get(self, i):
        k = int(np.searchsorted(self.ids, i))
        return self.all[self.end[k]:self.end[k + 1]] if k < len(self.ids) and self.ids[k] == i else None


def packed(ways, P):
    """What the tiles need of the solved roads, no street archive in it: solved once, any archive of the same extract is told of it, in parts on several machines."""
    way, xy, z = Told(told(ways, P)), P["xy"], P["z"]
    keys = set(map(tuple, np.unique(np.floor(xy[way.all] / (SIDE * M)).astype(int), axis=0).tolist()))
    keys |= {(x + i, y + j) for x, y in keys for i in (-1, 0, 1) for j in (-1, 0, 1)}  # (a tile's graph goes a little past its sides)
    kind, near = [1 if w[2] else 2 if w[3] else 0 for w in ways], {}
    for k, w in enumerate(ways):
        if w[1] == RAIL:
            for x, y in {(x + i, y + j) for x, y in np.unique(np.floor(xy[P["own"][k]] / (SIDE * M)).astype(int), axis=0).tolist() for i in (-1, 0, 1) for j in (-1, 0, 1)}:
                near.setdefault((x, y), []).append((k, P["own"][k]))
    low = {}
    for q in low_signs(ways, P):
        low.setdefault((int(q[0] // (SIDE * M)), int(q[1] // (SIDE * M))), []).append(q)
    used = np.unique(np.concatenate([way.all, *(i for v in near.values() for _, i in v)]))
    way.all = thin(np.searchsorted(used, way.all))
    return dict(way=way, xy=thin(xy[used] * 100), z=thin(z[used] * 100), keys=sorted(keys), kind=np.array(kind, np.int8), low=low, near={q: [(k, np.searchsorted(used, i).astype(np.int32)) for k, i in v] for q, v in near.items()})


def thin(v):
    """Whole numbers, each less the one before: the country's points go from machine to machine (383 MB in floats: no sandbox took it)."""
    return np.diff(np.rint(v).astype(np.int32), axis=0, prepend=np.zeros((1, *np.shape(v)[1:]), np.int32))


def tiles_of(S, archive, part=(0, 1)):
    """The tiles of heights of one part of the archive: every one of its tiles that a told way touches."""
    from pmtiles.reader import MmapSource, Reader
    global _job
    src = Reader(MmapSource(open(archive, "rb")))
    way, xy, z, keys, kind, near, low = (S[k] for k in ("way", "xy", "z", "keys", "kind", "near", "low"))
    keys, xy, z = keys[part[0]::part[1]], np.cumsum(xy, 0, np.int64) / 100, np.cumsum(z, 0, np.int64) / 100  # (cm: a tile holds dm)
    way.all = np.cumsum(way.all, dtype=np.int64).astype(np.int32)

    def _job(k):
        t = (b := src.get(TZ, *k)) and tile(gzip.decompress(b), k, way, xy, z, near.get(k, ()), kind, low.get(k, ()))
        return k, t and gzip.compress(json.dumps(t, separators=(",", ":")).encode(), 9, mtime=0)
    gc.collect()
    gc.freeze()
    with get_context("fork").Pool(int(os.environ.get("JOBS") or min(8, os.cpu_count()))) as pool:
        tiles, t0 = {}, time.time()
        for i, (k, t) in enumerate(pool.imap_unordered(_run, keys, 200)):
            if t:
                tiles[k] = t
            if i % 20000 == 0:
                print(f"{i:,} of {len(keys):,} tiles, {time.time() - t0:.0f} s", flush=True)
    return tiles


def finish(tiles, archive, out):
    write_tiles(out, tiles)
    b = out.read_bytes()
    sha = hashlib.sha256(b).hexdigest()
    out = out.replace(out.with_name(f"vnciv_road_heights_{sha[:10]}.pmtiles"))
    man = json.loads(MANIFEST.read_text())
    new = dict(file=out.name, url=f"{TILES_ORIGIN}/{out.name}", dev_url="dev/streets/" + out.name, bytes=len(b), sha256=sha, of=Path(archive).name, made_from="game_fabdem_30", licence="CC BY-NC-SA 4.0", attribution=FABDEM_NOTICE,
               assumed="Railways: metre gauge, 1.2 % (1.8 % in hills, 2.5 % on passes) and 6 m free under a road bridge are assumptions; no source for the real figures was found yet. The free heights under bridges, and with them the figures on the signs before low ones (P.117), are inferred from the terrain and the mapped ramps, not measured.")
    man.pop("heights", None)
    man = {q: v for k, u in man.items() for q, v in ([(k, u), ("heights", new)] if k == "archive" else [(k, u)])}
    MANIFEST.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n")
    print(f"{out.name}: {len(tiles):,} tiles, {out.stat().st_size / 1e6:.2f} MB, the largest {max(map(len, tiles.values()))} bytes")


def save(f, what):
    Path(f).write_bytes(gzip.compress(pickle.dumps(what, 5), 6, mtime=0))


def load(f):
    """(Files of our own run alone: a pickle can do anything.)"""
    return pickle.loads(gzip.decompress(Path(f).read_bytes()))


def _run(k):
    return _job(k)


def report(ways, P, log=print):
    E, z = P["E"], P["z"]
    a, b, L, cls, flag = E[:, 0].astype(int), E[:, 1].astype(int), np.maximum(E[:, 2], 0.05), E[:, 3].astype(int), E[:, 4].astype(int)
    for c in sorted(set(cls.tolist())):
        m = (cls == c) & (L > 5)
        s0, s1 = np.abs(P["raw"][b] - P["raw"][a])[m] / L[m] * 100, np.abs(z[b] - z[a])[m] / L[m] * 100
        k = L[m] / 1000
        dev = np.append(np.abs(z - P["raw"])[a][m & (flag == 0)], 0.0)  # (a class all on decks and in tunnels in a small box has none)
        log(f"class {c}: {k.sum():7.0f} km; over 6 % {k[s0 > 6].sum():6.1f} → {k[s1 > 6.05].sum():6.1f}, over 8 % {k[s0 > 8].sum():6.1f} → {k[s1 > 8.05].sum():6.1f}, over 12 % {k[s0 > 12].sum():6.1f} → {k[s1 > 12.05].sum():6.1f} km, steepest {s0.max():.0f} → {s1.max():.1f} %; off the ground: median {np.median(dev):.1f} m, 95 % {np.percentile(dev, 95):.1f}, 99 % {np.percentile(dev, 99):.1f}, most {dev.max():.1f}")
    low = [z[a[i]] - max(z[a[j]], z[b[j]]) - SLAB for i, j in P["X"].tolist()]
    want = [CLEAR_RAIL if cls[j] == RAIL else CLEAR_BIG if cls[j] <= 3 else CLEAR for _, j in P["X"].tolist()]
    if low:
        log(f"crossings {len(low)}: least clear {min(low):.2f} m, short of their own by more than 5 cm: {sum(v < w - 0.05 for v, w in zip(low, want))}")
        from .game_country import to_lonlat
        for v, (i, j), m, w in sorted(zip(low, P["X"].tolist(), P["room"].tolist(), want)):
            if v < w - 0.05:
                o, u = ways[int(E[i, 5])], ways[int(E[j, 5])]
                lon, lat = to_lonlat(*(P["xy"][a[i]] / M))
                log(f"  {v:5.2f} m  room {m - SLAB:.2f}  way {o[0]} class {o[1]} layer {o[5]} over {u[0]} class {u[1]} layer {u[5]} bridge {int(u[2])}  at {float(lat):.5f} {float(lon):.5f}, ground {P['raw'][a[i]]:.1f}, over {z[a[i]]:.1f}, under {z[a[j]]:.1f}")


def check():
    w = lambda i, c, br, lay, refs: (i, c, br, False, False, lay, refs, [])  # noqa: E731
    road, lane = w(1, 2, True, 1, [1, 2, 3]), w(2, 6, False, 0, [4, 2, 5])
    assert snapped([road, lane]) == {(0, 2)} and not snapped([w(1, 6, True, 1, [1, 2, 3]), lane]) and not snapped([road, w(2, 6, False, 0, [2, 5])])
    E = network([(1, 3, False, False, False, 0, [1, 2, 3], [(105, 20), (105.001, 20), (105.002, 20)]), (2, 6, False, False, False, 0, [2, 5], [(105.001, 20), (105.001, 20.0005)])])[1]
    assert not E[E[:, 5] == 0, 6].any() and [round(v) for v in E[(E[:, 5] == 1) & (E[:, 6] > 0), 2]] == [round(WIDE[3])] and abs(E[E[:, 5] == 1, 2].sum() - 55.5) < 2, E  # (a lane's mouth, level across the road it joins)
    """A bump of 10 m on a level expressway, and a bridge over a street that is level."""
    n = 101
    a, b = np.arange(n - 1), np.arange(1, n)
    h = np.zeros(n)
    h[50] = 10
    c = np.full(n - 1, 0.05 * 20)
    z = (envelope(n, a, b, c, h) - envelope(n, a, b, c, -h)) / 2
    assert np.abs(np.diff(z)).max() <= 1 + 1e-9 and abs(z[50] - 5.5) < 1e-9 and z[0] == 0
    need = np.full(n, np.nan)
    need[50] = 5.15
    z = np.maximum(0, -envelope(n, a, b, c, -need))
    assert z[50] == 5.15 and abs(z[45] - 0.15) < 1e-9 and z[44] == 0
    X = np.array([[0, 0], [100, 0], [50, 30], [50, 5], [50, -5], [50, -30.0]])
    q = low_signs([], dict(E=np.array([[0, 1, 100, 6, 1, 0], [2, 3, 25, 6, 0, 1], [3, 4, 10, 6, 0, 1], [4, 5, 25, 6, 0, 1.0]]), xy=X, z=np.array([4, 4, 0, 0, 0, 0.0]), X=np.array([[0, 2]]), own=[np.array([0, 1]), np.array([2, 3, 4, 5])]))
    assert q == [(50, 30, 90, 3.0), (50, -30, -90, 3.0)], q
    P, G = np.array([[0, 0], [20, 0], [40, 0], [0.4, 9], [0.4, -9], [10, 9], [10, -9.0]]), np.array([[0, 1, 20, 4, 1, 0, 0], [1, 2, 20, 4, 0, 1, 0], [3, 4, 18, 4, 0, 2, 0], [5, 6, 18, 4, 0, 3, 0], [2, 0, 40, 4, 0, 4, 0.0]])
    assert at_foot(P, G, [(0, 2), (0, 3)]).tolist() == [True, False]
    assert at_foot(P, np.where(np.arange(7) == 3, 0, G), [(0, 2)]).tolist() == [False]  # (a motorway passes over)
    G2, o = met(P, G, [np.array([0, 1]), np.array([1, 2]), np.array([3, 4]), np.array([5, 6]), np.array([2, 0])], [(0, 2)])
    assert o[2].tolist() == [3, 0, 4] and sorted(map(tuple, G2[G2[:, 5] == 2, :3].tolist())) == [(0, 4, 9), (3, 0, 9)] and len(G2) == 6, G2  # (the lane goes through the bridge's end)
    P3, G3 = np.array([[-9, 0], [9, 0], [0, -9], [0, 9], [-9, -9], [9, 9.0]]), np.array([[0, 1, 18, 3, 1, 0, 0], [2, 3, 18, 2, 1, 1, 0], [4, 5, 25, 3, 0, 2, 0.0]])
    three = crossings(P3, G3, [w(1, 3, True, 2, []), w(2, 2, True, 1, []), w(3, 3, False, 0, [])])
    assert sorted(three) == [(0, 1), (0, 2), (1, 2)], three  # (three levels at one spot)
    n, xs = 101, np.c_[np.arange(101) * 20.0, np.zeros(101)]  # (2 km, the bridge from 500 m to 1,500 m, the channel at 1,000 m)
    a, b, L = np.arange(n - 1), np.arange(1, n), np.full(n - 1, 20.0)
    on = np.where((a >= 25) & (b <= 75), 1, 0)
    dry = (np.arange(n) <= 25) | (np.arange(n) >= 75)
    go = lambda m, q: ships(n, a, b, L, np.c_[a, b, L, L, on, np.zeros(n - 1)], on, xs, np.where(dry, 2.0, 0.0), dry, 0.05 * L, [w(7, 3, True, 1, [])], [np.arange(25, 76)], {7: (m, 1000.0, 0.0, q)})  # noqa: E731
    top, got = go(15, False)
    assert got == [(7, 15, 15, RAMP, 0)] and top[50] == 15 + BEAM and np.abs(np.diff(top)).max() <= RAMP / 100 * 20 + 1e-6 and top[25] <= 2 + BANK + 1e-6, top
    top, got = go(20, False)
    assert got[0][2] == 20 and RAMP < got[0][3] < RAMP_MOST and got[0][4] == 0 and top[25] <= 2 + BANK + 0.1, (got, top[25])  # (a little steeper, and it comes down at its own end)
    top, got = go(39, False)
    assert got[0][2:4] == (39, RAMP_MOST) and got[0][4] > BANK and top[0] < top[25], got  # (named: its ramps go on past its end)
    top, got = go(39, True)
    assert got[0][2] == round(2 + 0.04 * (500 - 50 - 75) - BEAM, 1) and top[25] <= 2 + 1e-6, (got, top[25])  # (the class alone lifts no bank)
    d, w = ways_round(6, np.array([0, 1, 2, 3, 4]), np.array([1, 2, 3, 4, 5]), np.array([1, 1, 1, 1, 1.0]), [(0, 3), (0, 4)], 2.5)
    assert d.tolist() == [2, 2.5] and sorted(w) == [(1, 2, 0), (2, 3, 0)], (d, w)


# In one go: BOX STREETS OUT. In parts: BOX SOLVED; part SOLVED STREETS TILES i/n; join STREETS OUT TILES...
if __name__ == "__main__":
    sys.modules["pipeline.build.game_profiles"] = sys.modules["__main__"]
    Told.__module__ = "pipeline.build.game_profiles"  # (the solved file is read by its own name)
    if sys.argv[1:2] == ["part"]:
        save(sys.argv[4], tiles_of(load(sys.argv[2]), sys.argv[3], [int(v) for v in sys.argv[5].split("/")]))
        sys.exit()
    if sys.argv[1:2] == ["join"]:
        finish({k: t for f in sys.argv[4:] for k, t in load(f).items()}, sys.argv[2], Path(sys.argv[3]))
        sys.exit()
    check()
    box = [float(v) for v in sys.argv[1].split(",")]
    W = lines(box)
    P = profiles(W)
    report(W, P)
    S = packed(W, P)
    W, P = None, None
    if len(sys.argv) == 3:
        save(sys.argv[2], S)
    if len(sys.argv) > 3:  # the street archive, the file to write
        finish(tiles_of(S, sys.argv[2]), sys.argv[2], Path(sys.argv[3]))
