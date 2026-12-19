"""Named theorems as extra deduction steps for DDAR (2.6.0).

DDAR chases angles, ratios and lengths with a fixed rule set. Well-known theorems that need many steps (or an
auxiliary point) on top of those rules are added here as single steps, in the spirit of theorem libraries such as
LeanGeo (260 Lean 4 geometry theorems, Menelaus, Miquel, …) and Newclid's rule list; the statements are classical
geometry, written here from scratch. Each theorem:

- finds its configuration in the drawn figure numerically (cheap filters first),
- applies only when DDAR has PROVEN every premise (so the step is a valid deduction, never a guess),
- adds its conclusion to DDAR, and records its name and points (ddar.theorems_used) for the solution write-up.

apply(ddar) is called by ag_runner.budget_closure when the usual rules have nothing more to add.
Stdlib + numpy only (runs in the Pyodide worker).
"""
import itertools
import math
from fractions import Fraction

import guard
from parse import AGPredicate

TOL = 1e-7


def _xy(p):
    return float(p.value[0]), float(p.value[1])


class _Fig:
    """Numeric view of the figure: points, collinear sets, concyclic sets, for matching."""

    def __init__(self, ddar):
        self.ddar = ddar
        self.pts = [p for p in ddar.points]
        self.n2p = {p.name: p for p in self.pts}
        self.xy = {p.name: _xy(p) for p in self.pts}
        xs = [v for xy in self.xy.values() for v in xy]
        self.scale = max(1e-9, max(xs) - min(xs)) if xs else 1.0
        self.names = [p.name for p in self.pts]
        self._seen_fact = set()
        self._lines = None
        self._circles = None
        self._mids = None
        self._inter = None

    def coll(self, a, b, c):
        (ax, ay), (bx, by), (cx, cy) = self.xy[a], self.xy[b], self.xy[c]
        return abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) < TOL * self.scale ** 2

    def perp(self, a, b, c, d):
        (ax, ay), (bx, by), (cx, cy), (dx, dy) = self.xy[a], self.xy[b], self.xy[c], self.xy[d]
        u, v = (bx - ax, by - ay), (dx - cx, dy - cy)
        return abs(u[0] * v[0] + u[1] * v[1]) < TOL * self.scale ** 2

    def dist(self, a, b):
        (ax, ay), (bx, by) = self.xy[a], self.xy[b]
        return math.hypot(ax - bx, ay - by)

    def circle(self, a, b, c):
        (ax, ay), (bx, by), (cx, cy) = self.xy[a], self.xy[b], self.xy[c]
        d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by))
        if abs(d) < 1e-9 * self.scale ** 2:
            return None
        ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d
        uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d
        return ux, uy, math.hypot(ax - ux, ay - uy)

    def on_circle(self, p, circ):
        x, y = self.xy[p]
        return abs(math.hypot(x - circ[0], y - circ[1]) - circ[2]) < TOL * self.scale

    def mid(self, m, a, b):
        (mx, my), (ax, ay), (bx, by) = self.xy[m], self.xy[a], self.xy[b]
        return abs(mx - (ax + bx) / 2) + abs(my - (ay + by) / 2) < TOL * self.scale

    def bisects(self, v, p, q, i):
        """Line vi bisects the angle between lines vp and vq (internal or external: directed angles mod pi)."""
        (vx, vy) = self.xy[v]
        ang = lambda w: math.atan2(self.xy[w][1] - vy, self.xy[w][0] - vx)
        d = (2 * ang(i) - ang(p) - ang(q)) % math.pi
        return min(d, math.pi - d) < 1e-7

    def isogonal(self, v, p, q, x, y):
        """Lines vx and vy are isogonal with respect to lines vp and vq: angle(vp, vx) = angle(vy, vq) mod pi."""
        (vx, vy) = self.xy[v]
        ang = lambda w: math.atan2(self.xy[w][1] - vy, self.xy[w][0] - vx)
        d = (ang(x) + ang(y) - ang(p) - ang(q)) % math.pi
        return min(d, math.pi - d) < 1e-7

    def lines(self):
        """Maximal collinear sets of >= 3 points, cached per figure."""
        if self._lines is not None:
            return self._lines
        out, seen = [], set()
        ns = self.names
        n = len(ns)
        for i in range(n):
            for j in range(i + 1, n):
                if (ns[i], ns[j]) in seen:
                    continue
                pts = [ns[i], ns[j]]
                for k in range(j + 1, n):
                    if self.coll(ns[i], ns[j], ns[k]):
                        pts.append(ns[k])
                if len(pts) >= 3:
                    for u, v in itertools.combinations(pts, 2):
                        seen.add((u, v))
                    out.append(tuple(pts))
        self._lines = out
        return out

    def pair_inters(self):
        """Map frozenset((a, b)) -> set of named points on line ab (when >= 3 points lie on ab)."""
        if self._inter is not None:
            return self._inter
        mp = {}
        for L in self.lines():
            s = frozenset(L)
            for u, v in itertools.combinations(L, 2):
                mp[(u, v)] = mp[(v, u)] = s
        self._inter = mp
        return mp

    def inter_pts(self, a, b, c, d, excl=()):
        """Named points on both line ab and line cd (not in excl)."""
        mp = self.pair_inters()
        s1, s2 = mp.get((a, b)), mp.get((c, d))
        if not s1 or not s2 or s1 is s2:
            return ()
        return [x for x in (s1 & s2) if x not in excl]

    def circles(self):
        """Maximal concyclic sets of >= 4 points as (circ_tuple, frozenset(names)), cached per figure."""
        if self._circles is not None:
            return self._circles
        out, sets = [], []
        ns = self.names
        n = len(ns)
        for i in range(n):
            if guard.expired():
                break
            for j in range(i + 1, n):
                for k in range(j + 1, n):
                    a, b, c = ns[i], ns[j], ns[k]
                    if any(a in s and b in s and c in s for s in sets):
                        continue
                    circ = self.circle(a, b, c)
                    if not circ:
                        continue
                    pts = [a, b, c]
                    for m in range(k + 1, n):
                        if self.on_circle(ns[m], circ):
                            pts.append(ns[m])
                    if len(pts) >= 4:
                        fs = frozenset(pts)
                        sets.append(fs)
                        out.append((circ, fs))
        self._circles = out
        return out

    def mids(self):
        """Map (u, v) (u < v) -> list of named midpoints of segment uv."""
        if self._mids is not None:
            return self._mids
        mp = {}
        ns = self.names
        for i, u in enumerate(ns):
            for v in ns[i + 1:]:
                ms = [m for m in ns if m not in (u, v) and self.mid(m, u, v)]
                if ms:
                    key = (u, v) if u < v else (v, u)
                    mp[key] = ms
        self._mids = mp
        return mp

    def orient(self, a, b, c):
        (ax, ay), (bx, by), (cx, cy) = self.xy[a], self.xy[b], self.xy[c]
        v = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
        return 1 if v > TOL * self.scale ** 2 else (-1 if v < -TOL * self.scale ** 2 else 0)

    def same(self, a, b):
        return self.dist(a, b) < TOL * self.scale

    # ---- DDAR side
    def proven(self, text):
        try:
            return bool(self.ddar.check_pred(AGPredicate.parse(text).replace_points(self.n2p)))
        except Exception:
            return False

    def force(self, text):
        if text in self._seen_fact or self.proven(text):
            return False
        self._seen_fact.add(text)
        self.ddar.force_pred(AGPredicate.parse(text).replace_points(self.n2p))
        return True


def _record(ddar, name, pts, fact, new=True):
    """new: the theorem added the fact; otherwise the fact was already derived and the theorem only names it."""
    used = ddar.__dict__.setdefault("theorems_used", [])
    for it in used:
        if it["name"] == name and it["fact"] == fact:
            it["new"] = it["new"] or new
            return
    used.append({"name": name, "points": list(pts), "fact": fact, "new": new})


def _feet(F, p, a, b):
    """Points of the figure on line ab that are the foot of the perpendicular from p (p not on ab)."""
    return [x for x in F.names if x not in (p,) and F.coll(a, b, x) and not F.same(x, p) and F.perp(p, x, a, b)]


# Each theorem lists its configurations in the drawn figure (numeric matching only): (name, points, premises,
# conclusions). A conclusion is an AG predicate, or ("ratio", triples) for Menelaus/Ceva. The lists depend only on
# the coordinates, so they are cached per figure: later closures of the same figure only check the premises.

def _simson(F):
    out = []
    for a, b, c in itertools.combinations(F.names, 3):
        circ = F.circle(a, b, c)
        if not circ:
            continue
        for p in F.names:
            if p in (a, b, c) or not F.on_circle(p, circ):
                continue
            for d, e, f in itertools.product(_feet(F, p, b, c), _feet(F, p, c, a), _feet(F, p, a, b)):
                if len({d, e, f}) == 3:
                    out.append(("Simson line", [p, a, b, c, d, e, f],
                                ["cyclic %s %s %s %s" % (p, a, b, c), "coll %s %s %s" % (b, c, d), "perp %s %s %s %s" % (p, d, b, c),
                                 "coll %s %s %s" % (c, a, e), "perp %s %s %s %s" % (p, e, c, a), "coll %s %s %s" % (a, b, f), "perp %s %s %s %s" % (p, f, a, b)],
                                ["coll %s %s %s" % (d, e, f)]))
    return out


def _miquel(F):
    out = []
    on = lambda u, v, excl: [x for x in F.names if x not in excl and F.coll(u, v, x)]
    for a, b, c in itertools.permutations(F.names, 3):
        if b > c or F.coll(a, b, c):
            continue
        for d in on(b, c, (a, b, c)):
            for e in on(c, a, (a, b, c)):
                for f in on(a, b, (a, b, c)):
                    if len({d, e, f}) < 3:
                        continue
                    ce, cd = F.circle(a, e, f), F.circle(b, f, d)
                    if not (ce and cd):
                        continue
                    for m in F.names:
                        if m not in (a, b, c, d, e, f) and F.on_circle(m, ce) and F.on_circle(m, cd):
                            out.append(("Miquel's theorem", [a, b, c, d, e, f, m],
                                        ["coll %s %s %s" % (b, c, d), "coll %s %s %s" % (c, a, e), "coll %s %s %s" % (a, b, f),
                                         "cyclic %s %s %s %s" % (a, e, f, m), "cyclic %s %s %s %s" % (b, f, d, m)],
                                        ["cyclic %s %s %s %s" % (c, d, e, m)]))
    return out


def _orth_candidates(F):
    out = []
    for a, b, c in itertools.combinations(F.names, 3):
        if F.coll(a, b, c):
            continue
        for h in F.names:
            if h not in (a, b, c) and F.perp(a, h, b, c) and F.perp(b, h, c, a):
                out.append((a, b, c, h))
    return out


def _nine_point(F):
    out = []
    for a, b, c, h in _orth_candidates(F):
        prem = ["perp %s %s %s %s" % (a, h, b, c), "perp %s %s %s %s" % (b, h, c, a)]
        pts = []
        for u, v in ((b, c), (c, a), (a, b), (a, h), (b, h), (c, h)):
            for m in F.names:
                if m not in (u, v) and m not in pts and F.mid(m, u, v):
                    pts.append(m); prem += ["coll %s %s %s" % (u, m, v), "cong %s %s %s %s" % (u, m, m, v)]
        for v, (u, w) in ((a, (b, c)), (b, (c, a)), (c, (a, b))):
            for x in _feet(F, v, u, w):
                if x not in (u, w) and x not in pts:
                    pts.append(x); prem += ["coll %s %s %s" % (u, w, x), "perp %s %s %s %s" % (v, x, u, w)]
        if len(pts) >= 4:
            out.append(("nine-point circle", [a, b, c, h] + pts, prem,
                        ["cyclic %s %s %s %s" % (pts[0], pts[1], pts[2], x) for x in pts[3:]]))
    return out


def _euler(F):
    out = []
    for a, b, c, h in _orth_candidates(F):
        gx = sum(F.xy[p][0] for p in (a, b, c)) / 3; gy = sum(F.xy[p][1] for p in (a, b, c)) / 3
        for o in F.names:
            if o in (a, b, c, h) or F.same(o, h) or abs(F.dist(o, a) - F.dist(o, b)) > TOL * F.scale or abs(F.dist(o, a) - F.dist(o, c)) > TOL * F.scale:
                continue
            for g in F.names:
                if g in (a, b, c, h, o) or abs(F.xy[g][0] - gx) + abs(F.xy[g][1] - gy) > TOL * F.scale:
                    continue
                meds = []
                for v, (u, w) in ((a, (b, c)), (b, (c, a)), (c, (a, b))):
                    m = next((m for m in F.names if F.mid(m, u, w)), None)
                    if m:
                        meds.append(["coll %s %s %s" % (u, m, w), "cong %s %s %s %s" % (u, m, m, w), "coll %s %s %s" % (v, g, m)])
                if len(meds) >= 2:
                    out.append(("Euler line", [a, b, c, o, g, h],
                                ["perp %s %s %s %s" % (a, h, b, c), "perp %s %s %s %s" % (b, h, c, a), "cong %s %s %s %s" % (o, a, o, b), "cong %s %s %s %s" % (o, a, o, c)] + meds[0] + meds[1],
                                ["coll %s %s %s" % (o, g, h), "rconst %s %s %s %s 2/1" % (h, g, g, o)]))
    return out


def _trillium(F):
    out = []
    for a, b, c in itertools.permutations(F.names, 3):
        if b > c or F.coll(a, b, c):
            continue
        circ = F.circle(a, b, c)
        if not circ:
            continue
        for i in F.names:
            if i in (a, b, c) or not (F.bisects(a, b, c, i) and F.bisects(b, a, c, i)):
                continue
            for m in F.names:
                if m not in (a, b, c, i) and F.on_circle(m, circ) and F.coll(a, i, m):
                    out.append(("incentre–excentre lemma", [a, b, c, i, m],
                                ["eqangle %s %s %s %s %s %s %s %s" % (a, b, a, i, a, i, a, c), "eqangle %s %s %s %s %s %s %s %s" % (b, a, b, i, b, i, b, c),
                                 "cyclic %s %s %s %s" % (a, b, c, m), "coll %s %s %s" % (a, i, m)],
                                ["cong %s %s %s %s" % (m, b, m, c), "cong %s %s %s %s" % (m, b, m, i)]))
    return out


def _menelaus_ceva(F):
    out = []
    for a, b, c in itertools.combinations(F.names, 3):
        if F.coll(a, b, c):
            continue
        on = lambda u, v: [x for x in F.names if x not in (u, v, a, b, c) and F.coll(u, v, x)]
        for d in on(b, c):
            for e in on(c, a):
                for f in on(a, b):
                    if len({d, e, f}) < 3:
                        continue
                    sides = ["coll %s %s %s" % (b, c, d), "coll %s %s %s" % (c, a, e), "coll %s %s %s" % (a, b, f)]
                    ratio = ("ratio", [(b, d, c), (c, e, a), (a, f, b)])
                    if F.coll(d, e, f):
                        out.append(("Menelaus' theorem", [a, b, c, d, e, f], sides + ["coll %s %s %s" % (d, e, f)], [ratio]))
                    for p in F.names:
                        if p not in (a, b, c, d, e, f) and F.coll(a, p, d) and F.coll(b, p, e) and F.coll(c, p, f):
                            out.append(("Ceva's theorem", [a, b, c, d, e, f, p], sides + ["coll %s %s %s" % t for t in ((a, p, d), (b, p, e), (c, p, f))], [ratio]))
    return out


def _orth_reflection(F):
    out = []
    for a, b, c, h in _orth_candidates(F):
        circ = F.circle(a, b, c)
        if not circ:
            continue
        for v, (u, w) in ((a, (b, c)), (b, (c, a)), (c, (a, b))):
            for x in F.names:
                if x not in (a, b, c, h) and F.on_circle(x, circ) and F.coll(v, h, x):
                    out.append(("reflection of the orthocentre", [a, b, c, h, x],
                                ["perp %s %s %s %s" % (a, h, b, c), "perp %s %s %s %s" % (b, h, c, a), "cyclic %s %s %s %s" % (a, b, c, x), "coll %s %s %s" % (v, h, x)],
                                ["cong %s %s %s %s" % (u, h, u, x), "cong %s %s %s %s" % (w, h, w, x)]))
    return out


def _pascal(F):
    out, seen = [], set()
    for _, cset in F.circles():
        if len(cset) < 6:
            continue
        cpts = sorted(cset)
        # Precompute chord pairs on this circle that meet at a named point outside the 4 endpoints
        chord_hits = {}
        pairs = list(itertools.combinations(cpts, 2))
        for i, (u, v) in enumerate(pairs):
            for w, z in pairs[i + 1:]:
                if u in (w, z) or v in (w, z):
                    continue
                ps = F.inter_pts(u, v, w, z, (u, v, w, z))
                if ps:
                    chord_hits.setdefault((u, v), []).append((w, z, ps))
                    chord_hits.setdefault((w, z), []).append((u, v, ps))
        if len(chord_hits) < 3:
            continue
        for (a, b), hits in chord_hits.items():
            for d, e, ps in hits:
                if a > d:
                    continue
                rem = [x for x in cpts if x not in (a, b, d, e)]
                for c in rem:
                    for f in rem:
                        if c == f:
                            continue
                        qs = F.inter_pts(b, c, e, f, (a, b, c, d, e, f))
                        if not qs:
                            continue
                        rs = F.inter_pts(c, d, f, a, (a, b, c, d, e, f))
                        if not rs:
                            continue
                        for p in ps:
                            if p in (c, f):
                                continue
                            for q in qs:
                                if q == p:
                                    continue
                                for r in rs:
                                    if r in (p, q) or not F.coll(p, q, r):
                                        continue
                                    sig = (frozenset((a, b, c, d, e, f)), frozenset((p, q, r)))
                                    if sig in seen:
                                        continue
                                    seen.add(sig)
                                    out.append(("Pascal's theorem", [a, b, c, d, e, f, p, q, r],
                                                ["cyclic %s %s %s %s" % (a, b, c, d), "cyclic %s %s %s %s" % (a, b, c, e), "cyclic %s %s %s %s" % (a, b, c, f),
                                                 "coll %s %s %s" % (a, b, p), "coll %s %s %s" % (d, e, p),
                                                 "coll %s %s %s" % (b, c, q), "coll %s %s %s" % (e, f, q),
                                                 "coll %s %s %s" % (c, d, r), "coll %s %s %s" % (f, a, r)],
                                                ["coll %s %s %s" % (p, q, r)]))
    return out


def _butterfly(F):
    out, seen = [], set()
    mids = F.mids()
    for _, cset in F.circles():
        if len(cset) < 6:
            continue
        cpts = sorted(cset)
        for p, q in itertools.combinations(cpts, 2):
            for m in mids.get((p, q), ()):
                if m in cset:
                    continue
                chords = [(u, v) for u, v in itertools.combinations(cpts, 2) if u not in (p, q) and v not in (p, q) and F.coll(u, m, v)]
                if len(chords) < 2:
                    continue
                for (a, b), (c, d) in itertools.combinations(chords, 2):
                    if a in (c, d) or b in (c, d):
                        continue
                    for aa, bb, cc, dd in ((a, b, c, d), (a, b, d, c)):
                        excl = (p, q, a, b, c, d, m)
                        xs = F.inter_pts(aa, dd, p, q, excl)
                        ys = F.inter_pts(bb, cc, p, q, excl)
                        for x in xs:
                            for y in ys:
                                if x == y or not F.mid(m, x, y):
                                    continue
                                sig = (m, frozenset((x, y)))
                                if sig in seen:
                                    continue
                                seen.add(sig)
                                out.append(("butterfly theorem", [p, q, m, aa, bb, cc, dd, x, y],
                                            ["cyclic %s %s %s %s" % (p, q, aa, bb), "cyclic %s %s %s %s" % (p, q, aa, cc), "cyclic %s %s %s %s" % (p, q, aa, dd),
                                             "coll %s %s %s" % (p, m, q), "cong %s %s %s %s" % (p, m, m, q),
                                             "coll %s %s %s" % (aa, m, bb), "coll %s %s %s" % (cc, m, dd),
                                             "coll %s %s %s" % (aa, dd, x), "coll %s %s %s" % (p, q, x),
                                             "coll %s %s %s" % (bb, cc, y), "coll %s %s %s" % (p, q, y)],
                                            ["cong %s %s %s %s" % (m, x, m, y)]))
    return out


def _radical_axis(F):
    out, seen = [], set()
    # Part A: radical centre (three common chords of three circles are concurrent)
    circs = F.circles()
    if len(circs) >= 3:
        for (c1, s1), (c2, s2), (c3, s3) in itertools.combinations(circs, 3):
            s12, s23, s31 = sorted(s1 & s2), sorted(s2 & s3), sorted(s3 & s1)
            if len(s12) < 2 or len(s23) < 2 or len(s31) < 2:
                continue
            for x1, y1 in itertools.combinations(s12, 2):
                for x2, y2 in itertools.combinations(s23, 2):
                    if x2 in (x1, y1) or y2 in (x1, y1):
                        continue
                    for x3, y3 in itertools.combinations(s31, 2):
                        if x3 in (x1, y1, x2, y2) or y3 in (x1, y1, x2, y2):
                            continue
                        # Lines x1y1 and x2y2 must be distinct
                        if F.coll(x1, y1, x2) and F.coll(x1, y1, y2):
                            continue
                        excl = (x1, y1, x2, y2, x3, y3)
                        for z in F.inter_pts(x1, y1, x2, y2, excl):
                            if not F.coll(x3, y3, z):
                                continue
                            cy = ["cyclic %s %s %s %s" % (x1, y1, x3, y3),
                                  "cyclic %s %s %s %s" % (x1, y1, x2, y2),
                                  "cyclic %s %s %s %s" % (x2, y2, x3, y3)]
                            for (u1, v1), (u2, v2), (u3, v3) in (
                                ((x1, y1), (x2, y2), (x3, y3)),
                                ((x2, y2), (x3, y3), (x1, y1)),
                                ((x3, y3), (x1, y1), (x2, y2)),
                            ):
                                sig = ("rc", z, frozenset((u3, v3)))
                                if sig in seen:
                                    continue
                                seen.add(sig)
                                out.append(("radical centre", [x1, y1, x2, y2, x3, y3, z],
                                            cy + ["coll %s %s %s" % (u1, v1, z), "coll %s %s %s" % (u2, v2, z)],
                                            ["coll %s %s %s" % (u3, v3, z)]))
    # Part B: radical axis equal tangents from a point M on the common chord PQ of two circles (o1, o2)
    by_centre = {}
    for o in F.names:
        rad = {}
        for x in F.names:
            if x == o:
                continue
            d = F.dist(o, x)
            for k, lst in rad.items():
                if abs(d - k) < TOL * F.scale:
                    lst.append(x)
                    break
            else:
                rad[d] = [x]
        big = [lst for lst in rad.values() if len(lst) >= 3]
        if big:
            by_centre[o] = big
    centres = sorted(by_centre)
    for i, o1 in enumerate(centres):
        for o2 in centres[i + 1:]:
            if F.same(o1, o2):
                continue
            for pts1 in by_centre[o1]:
                s1 = set(pts1)
                for pts2 in by_centre[o2]:
                    shared = sorted(s1 & set(pts2))
                    if len(shared) < 2:
                        continue
                    for p, q in itertools.combinations(shared, 2):
                        for m in F.names:
                            if m in (o1, o2, p, q) or not F.coll(p, q, m):
                                continue
                            t1s = [t for t in pts1 if t not in (p, q, m) and F.perp(o1, t, t, m)]
                            t2s = [t for t in pts2 if t not in (p, q, m) and F.perp(o2, t, t, m)]
                            for t1 in t1s:
                                for t2 in t2s:
                                    if t1 == t2 or abs(F.dist(m, t1) - F.dist(m, t2)) > TOL * F.scale:
                                        continue
                                    sig = ("ra", m, frozenset((t1, t2)))
                                    if sig in seen:
                                        continue
                                    seen.add(sig)
                                    out.append(("radical axis", [o1, o2, p, q, m, t1, t2],
                                                ["cong %s %s %s %s" % (o1, p, o1, q), "cong %s %s %s %s" % (o1, p, o1, t1),
                                                 "cong %s %s %s %s" % (o2, p, o2, q), "cong %s %s %s %s" % (o2, p, o2, t2),
                                                 "coll %s %s %s" % (p, q, m), "perp %s %s %s %s" % (o1, t1, t1, m), "perp %s %s %s %s" % (o2, t2, t2, m)],
                                                ["cong %s %s %s %s" % (m, t1, m, t2)]))
    return out


def _desargues(F):
    out, seen = [], set()
    lines = F.lines()
    by_pt = {}
    for idx, L in enumerate(lines):
        for x in L:
            by_pt.setdefault(x, []).append(idx)
    for o, lidxs in by_pt.items():
        if len(lidxs) < 3:
            continue
        for i1, i2, i3 in itertools.combinations(lidxs, 3):
            r1 = [x for x in lines[i1] if x != o]
            r2 = [x for x in lines[i2] if x != o]
            r3 = [x for x in lines[i3] if x != o]
            if len(r1) < 2 or len(r2) < 2 or len(r3) < 2:
                continue
            for a, a2 in itertools.combinations(r1, 2):
                for b, b2 in itertools.permutations(r2, 2):
                    if b in (a, a2) or b2 in (a, a2):
                        continue
                    rs = F.inter_pts(a, b, a2, b2, (o, a, b, a2, b2))
                    if not rs:
                        continue
                    for c, c2 in itertools.permutations(r3, 2):
                        if c in (a, a2, b, b2) or c2 in (a, a2, b, b2):
                            continue
                        if F.coll(a, b, c) or F.coll(a2, b2, c2):
                            continue
                        excl = (o, a, b, c, a2, b2, c2)
                        ps = F.inter_pts(b, c, b2, c2, excl)
                        if not ps:
                            continue
                        qs = F.inter_pts(c, a, c2, a2, excl)
                        if not qs:
                            continue
                        for p in ps:
                            for q in qs:
                                if q == p:
                                    continue
                                for r in rs:
                                    if r in (p, q, c, c2) or not F.coll(p, q, r):
                                        continue
                                    sig = (o, frozenset((p, q, r)))
                                    if sig in seen:
                                        continue
                                    seen.add(sig)
                                    out.append(("Desargues' theorem", [o, a, b, c, a2, b2, c2, p, q, r],
                                                ["coll %s %s %s" % (o, a, a2), "coll %s %s %s" % (o, b, b2), "coll %s %s %s" % (o, c, c2),
                                                 "coll %s %s %s" % (b, c, p), "coll %s %s %s" % (b2, c2, p),
                                                 "coll %s %s %s" % (c, a, q), "coll %s %s %s" % (c2, a2, q),
                                                 "coll %s %s %s" % (a, b, r), "coll %s %s %s" % (a2, b2, r)],
                                                ["coll %s %s %s" % (p, q, r)]))
    return out


def _pappus(F):
    out, seen = [], set()
    lines = F.lines()
    for i, L1 in enumerate(lines):
        s1_all = set(L1)
        for L2 in lines[i + 1:]:
            s2_all = set(L2)
            S1 = [x for x in L1 if x not in s2_all]
            S2 = [x for x in L2 if x not in s1_all]
            if len(S1) < 3 or len(S2) < 3:
                continue
            for a, b, c in itertools.combinations(S1, 3):
                for d, e, f in itertools.permutations(S2, 3):
                    excl = (a, b, c, d, e, f)
                    ps = F.inter_pts(a, e, b, d, excl)
                    if not ps:
                        continue
                    qs = F.inter_pts(a, f, c, d, excl)
                    if not qs:
                        continue
                    rs = F.inter_pts(b, f, c, e, excl)
                    if not rs:
                        continue
                    for p in ps:
                        for q in qs:
                            if q == p:
                                continue
                            for r in rs:
                                if r in (p, q) or not F.coll(p, q, r):
                                    continue
                                sig = (frozenset((a, b, c, d, e, f)), frozenset((p, q, r)))
                                if sig in seen:
                                    continue
                                seen.add(sig)
                                out.append(("Pappus' theorem", [a, b, c, d, e, f, p, q, r],
                                            ["coll %s %s %s" % (a, b, c), "coll %s %s %s" % (d, e, f),
                                             "coll %s %s %s" % (a, e, p), "coll %s %s %s" % (b, d, p),
                                             "coll %s %s %s" % (a, f, q), "coll %s %s %s" % (c, d, q),
                                             "coll %s %s %s" % (b, f, r), "coll %s %s %s" % (c, e, r)],
                                            ["coll %s %s %s" % (p, q, r)]))
    return out


def _symmedian(F):
    out, seen = [], set()
    mids = F.mids()
    if not mids:
        return out
    get_mids = lambda u, v: mids.get((u, v) if u < v else (v, u), ())
    # Part A: tangents to (ABC) at B and C meet at T -> AT is the A-symmedian
    for a, b, c in itertools.permutations(F.names, 3):
        if b > c or F.coll(a, b, c):
            continue
        ms = get_mids(b, c)
        if not ms:
            continue
        circ = F.circle(a, b, c)
        if not circ:
            continue
        os_ = [o for o in F.names if o not in (a, b, c) and abs(F.xy[o][0] - circ[0]) + abs(F.xy[o][1] - circ[1]) < TOL * F.scale]
        if not os_:
            continue
        for o in os_:
            ts = [t for t in F.names if t not in (a, b, c, o) and F.perp(o, b, b, t) and F.perp(o, c, c, t)]
            for t in ts:
                for m in ms:
                    if t == m or not F.isogonal(a, b, c, m, t):
                        continue
                    sig = ("sym_tan", a, b, c, m, t)
                    if sig in seen:
                        continue
                    seen.add(sig)
                    out.append(("symmedian point (Lemoine)", [a, b, c, o, m, t],
                                ["cong %s %s %s %s" % (o, a, o, b), "cong %s %s %s %s" % (o, a, o, c),
                                 "coll %s %s %s" % (b, m, c), "cong %s %s %s %s" % (b, m, m, c),
                                 "perp %s %s %s %s" % (o, b, b, t), "perp %s %s %s %s" % (o, c, c, t)],
                                ["eqangle %s %s %s %s %s %s %s %s" % (a, b, a, m, a, t, a, c)]))
    # Part B: three symmedians concur at the Lemoine point K
    for a, b, c in itertools.combinations(F.names, 3):
        if F.coll(a, b, c):
            continue
        mas, mbs, mcs = get_mids(b, c), get_mids(c, a), get_mids(a, b)
        if not (mas and mbs and mcs):
            continue
        for ma, mb, mc in itertools.product(mas, mbs, mcs):
            if len({ma, mb, mc}) < 3:
                continue
            mprem = ["coll %s %s %s" % (b, ma, c), "cong %s %s %s %s" % (b, ma, ma, c),
                     "coll %s %s %s" % (c, mb, a), "cong %s %s %s %s" % (c, mb, mb, a),
                     "coll %s %s %s" % (a, mc, b), "cong %s %s %s %s" % (a, mc, mc, b)]
            for k in F.names:
                if k in (a, b, c, ma, mb, mc):
                    continue
                if not (F.isogonal(a, b, c, ma, k) and F.isogonal(b, c, a, mb, k) and F.isogonal(c, a, b, mc, k)):
                    continue
                ea = "eqangle %s %s %s %s %s %s %s %s" % (a, b, a, ma, a, k, a, c)
                eb = "eqangle %s %s %s %s %s %s %s %s" % (b, c, b, mb, b, k, b, a)
                ec = "eqangle %s %s %s %s %s %s %s %s" % (c, a, c, mc, c, k, c, b)
                for p1, p2, con in ((ea, eb, ec), (eb, ec, ea), (ec, ea, eb)):
                    sig = ("sym_k", a, b, c, k, con)
                    if sig in seen:
                        continue
                    seen.add(sig)
                    out.append(("symmedian point (Lemoine)", [a, b, c, ma, mb, mc, k], mprem + [p1, p2], [con]))
    return out


def _feuerbach(F):
    out, seen = [], set()
    mids = F.mids()
    if not mids:
        return out
    get_mids = lambda u, v: mids.get((u, v) if u < v else (v, u), ())
    for a, b, c in itertools.combinations(F.names, 3):
        if F.coll(a, b, c):
            continue
        mas, mbs, mcs = get_mids(b, c), get_mids(c, a), get_mids(a, b)
        if not (mas and mbs and mcs):
            continue
        inc_list = [i for i in F.names if i not in (a, b, c) and F.bisects(a, b, c, i) and F.bisects(b, a, c, i)]
        if not inc_list:
            continue
        for ma, mb, mc in itertools.product(mas, mbs, mcs):
            if len({ma, mb, mc}) < 3:
                continue
            nc = F.circle(ma, mb, mc)
            if not nc:
                continue
            ns_ = [n for n in F.names if n not in (a, b, c, ma, mb, mc) and abs(F.xy[n][0] - nc[0]) + abs(F.xy[n][1] - nc[1]) < TOL * F.scale]
            if not ns_:
                continue
            mprem = ["coll %s %s %s" % (b, ma, c), "cong %s %s %s %s" % (b, ma, ma, c),
                     "coll %s %s %s" % (c, mb, a), "cong %s %s %s %s" % (c, mb, mb, a),
                     "coll %s %s %s" % (a, mc, b), "cong %s %s %s %s" % (a, mc, mc, b)]
            for n in ns_:
                for i in inc_list:
                    if i in (ma, mb, mc, n) or F.same(n, i):
                        continue
                    # Find a touch point d of circle (i) on any side of triangle abc
                    touch = None
                    for u, v in ((b, c), (c, a), (a, b)):
                        ds = _feet(F, i, u, v)
                        if ds:
                            touch = (u, v, ds[0])
                            break
                    if not touch:
                        continue
                    tu, tv, d = touch
                    r_inc = F.dist(i, d)
                    r_np = nc[2]
                    for fe in F.names:
                        if fe in (a, b, c, n, i):
                            continue
                        if abs(F.dist(n, fe) - r_np) > TOL * F.scale or abs(F.dist(i, fe) - r_inc) > TOL * F.scale or not F.coll(n, i, fe):
                            continue
                        base = mprem + [
                            "cong %s %s %s %s" % (n, ma, n, mb), "cong %s %s %s %s" % (n, ma, n, mc),
                            "eqangle %s %s %s %s %s %s %s %s" % (a, b, a, i, a, i, a, c),
                            "eqangle %s %s %s %s %s %s %s %s" % (b, a, b, i, b, i, b, c),
                            "coll %s %s %s" % (tu, tv, d), "perp %s %s %s %s" % (i, d, tu, tv),
                        ]
                        pts = [a, b, c, ma, mb, mc, n, i, d, fe]
                        for tag, extra, concl in (
                            ("coll", ["cong %s %s %s %s" % (n, fe, n, ma), "cong %s %s %s %s" % (i, fe, i, d)],
                             ["coll %s %s %s" % (n, i, fe)]),
                            ("np", ["coll %s %s %s" % (n, i, fe), "cong %s %s %s %s" % (i, fe, i, d)],
                             ["cong %s %s %s %s" % (n, fe, n, ma), "cyclic %s %s %s %s" % (ma, mb, mc, fe)]),
                            ("inc", ["coll %s %s %s" % (n, i, fe), "cong %s %s %s %s" % (n, fe, n, ma)],
                             ["cong %s %s %s %s" % (i, fe, i, d)]),
                        ):
                            sig = ("fe", tag, n, i, fe)
                            if sig in seen:
                                continue
                            seen.add(sig)
                            out.append(("Feuerbach's theorem", pts, base + extra, concl))
    return out


def _angle_bisector_named(F):
    out, seen = [], set()
    for a, b, c in itertools.permutations(F.names, 3):
        if b > c or F.coll(a, b, c):
            continue
        for d in F.names:
            if d in (a, b, c) or not F.coll(b, c, d) or not F.bisects(a, b, c, d):
                continue
            if abs(F.dist(d, b) * F.dist(a, c) - F.dist(d, c) * F.dist(a, b)) > TOL * F.scale ** 2:
                continue
            sig = (a, b, c, d)
            if sig in seen:
                continue
            seen.add(sig)
            out.append(("angle bisector theorem", [a, b, c, d],
                        ["coll %s %s %s" % (b, c, d), "eqangle %s %s %s %s %s %s %s %s" % (a, b, a, d, a, d, a, c)],
                        ["eqratio %s %s %s %s %s %s %s %s" % (d, b, d, c, a, b, a, c)]))
    return out


def _stewart_apollonius(F):
    """Stewart's theorem (for any rational ratio BD:DC = p:q proven by DDAR) and Apollonius' median formula."""
    out, seen = [], set()
    # Only emit when D is between B and C AND |BD|/|DC| is numerically close to a small rational p/q (p+q <= 12)
    for L in F.lines():
        for b, c in itertools.combinations(L, 2):
            dbc = F.dist(b, c)
            if dbc < TOL * F.scale:
                continue
            for d in L:
                if d in (b, c):
                    continue
                dbd, ddc = F.dist(b, d), F.dist(d, c)
                if abs(dbd + ddc - dbc) > TOL * F.scale or ddc < TOL * F.scale:
                    continue
                r = dbd / ddc
                frac = Fraction(r).limit_denominator(12)
                if frac.numerator <= 0 or frac.numerator + frac.denominator > 12 or abs(r - float(frac)) > 1e-4:
                    continue
                for a in F.names:
                    if a in L or F.coll(a, b, c):
                        continue
                    sig = (a, b, c, d)
                    if sig in seen:
                        continue
                    seen.add(sig)
                    name = "Apollonius' theorem" if F.mid(d, b, c) else "Stewart's theorem"
                    out.append((name, [a, b, c, d], ["coll %s %s %s" % (b, d, c)], [("stewart", (a, b, c, d))]))
    return out


def _power_of_point_named(F):
    """Tangent-secant power of a point (PT^2 = PA * PB) and named secant-secant."""
    out, seen = [], set()
    # Tangent-secant: circle centre o, tangent point t, secant p-a-b
    by_c = {}
    for o in F.names:
        rad = {}
        for x in F.names:
            if x == o:
                continue
            d = F.dist(o, x)
            for k, lst in rad.items():
                if abs(d - k) < TOL * F.scale:
                    lst.append(x)
                    break
            else:
                rad[d] = [x]
        big = [lst for lst in rad.values() if len(lst) >= 3]
        if big:
            by_c[o] = big
    for o, groups in by_c.items():
        for pts in groups:
            for t in pts:
                for a, b in itertools.combinations([x for x in pts if x != t], 2):
                    for p in F.names:
                        if p in (o, t, a, b) or not F.coll(p, a, b) or not F.perp(o, t, t, p):
                            continue
                        if abs(F.dist(p, t) ** 2 - F.dist(p, a) * F.dist(p, b)) > TOL * F.scale ** 2:
                            continue
                        sig = ("pow_ts", p, t, frozenset((a, b)))
                        if sig in seen:
                            continue
                        seen.add(sig)
                        out.append(("power of a point", [o, p, t, a, b],
                                    ["cong %s %s %s %s" % (o, t, o, a), "cong %s %s %s %s" % (o, t, o, b),
                                     "perp %s %s %s %s" % (o, t, t, p), "coll %s %s %s" % (p, a, b)],
                                    ["eqratio %s %s %s %s %s %s %s %s" % (p, t, p, a, p, b, p, t)]))
    return out


def _van_aubel(F):
    """Van Aubel's theorem: centres P, Q, R, S of squares built externally on sides AB, BC, CD, DA satisfy PR = QS and PR ⊥ QS."""
    out, seen = [], set()
    # Precompute all right-isosceles apexes p for each ordered pair (u, v): perp(p,u,p,v) & dist(p,u)=dist(p,v)
    ri = {}
    for u in F.names:
        for v in F.names:
            if u == v:
                continue
            ps = [p for p in F.names if p not in (u, v) and F.perp(p, u, p, v) and abs(F.dist(p, u) - F.dist(p, v)) < TOL * F.scale]
            if ps:
                ri[(u, v)] = ps
    if len(ri) < 4:
        return out
    for a in F.names:
        for b in F.names:
            if (a, b) not in ri:
                continue
            for p in ri[(a, b)]:
                ori = F.orient(a, b, p)
                if ori == 0:
                    continue
                for c in F.names:
                    if c in (a, b, p) or (b, c) not in ri:
                        continue
                    qs = [q for q in ri[(b, c)] if q not in (a, b, c, p) and F.orient(b, c, q) == ori]
                    if not qs:
                        continue
                    for d in F.names:
                        if d in (a, b, c, p) or (c, d) not in ri or (d, a) not in ri:
                            continue
                        if a > c or a > b or a > d:
                            continue
                        rs = [r for r in ri[(c, d)] if r not in (a, b, c, d, p) and F.orient(c, d, r) == ori]
                        ss = [s for s in ri[(d, a)] if s not in (a, b, c, d, p) and F.orient(d, a, s) == ori]
                        for q in qs:
                            if q == d:
                                continue
                            for r in rs:
                                if r == q:
                                    continue
                                for s in ss:
                                    if s in (q, r):
                                        continue
                                    if abs(F.dist(p, r) - F.dist(q, s)) > TOL * F.scale or not F.perp(p, r, q, s):
                                        continue
                                    sig = (frozenset((p, r)), frozenset((q, s)))
                                    if sig in seen:
                                        continue
                                    seen.add(sig)
                                    out.append(("Van Aubel's theorem", [a, b, c, d, p, q, r, s],
                                                ["perp %s %s %s %s" % (p, a, p, b), "cong %s %s %s %s" % (p, a, p, b),
                                                 "perp %s %s %s %s" % (q, b, q, c), "cong %s %s %s %s" % (q, b, q, c),
                                                 "perp %s %s %s %s" % (r, c, r, d), "cong %s %s %s %s" % (r, c, r, d),
                                                 "perp %s %s %s %s" % (s, d, s, a), "cong %s %s %s %s" % (s, d, s, a)],
                                                ["cong %s %s %s %s" % (p, r, q, s), "perp %s %s %s %s" % (p, r, q, s)]))
    return out


def _napoleon(F):
    """Napoleon's theorem: centres P, Q, R of equilateral triangles erected externally on BC, CA, AB form an equilateral triangle."""
    out, seen = [], set()
    # Find equilateral triangles (u, v, w) with centre x (cong x u x v, cong x u x w)
    eq_side = {}
    for u, v in itertools.combinations(F.names, 2):
        duv = F.dist(u, v)
        for w in F.names:
            if w in (u, v) or abs(F.dist(u, w) - duv) > TOL * F.scale or abs(F.dist(v, w) - duv) > TOL * F.scale:
                continue
            cx = (F.xy[u][0] + F.xy[v][0] + F.xy[w][0]) / 3.0
            cy = (F.xy[u][1] + F.xy[v][1] + F.xy[w][1]) / 3.0
            for x in F.names:
                if x not in (u, v, w) and abs(F.xy[x][0] - cx) + abs(F.xy[x][1] - cy) < TOL * F.scale:
                    eq_side.setdefault((u, v), []).append((w, x))
                    eq_side.setdefault((v, u), []).append((w, x))
    if len(eq_side) < 3:
        return out
    for a, b, c in itertools.combinations(F.names, 3):
        if F.coll(a, b, c) or (b, c) not in eq_side or (c, a) not in eq_side or (a, b) not in eq_side:
            continue
        ori = F.orient(a, b, c)
        for target_ori in (-ori, ori):
            for a2, p in eq_side[(b, c)]:
                if a2 in (a, b, c) or p in (a, b, c) or F.orient(b, c, p) != target_ori:
                    continue
                for b2, q in eq_side[(c, a)]:
                    if b2 in (a, b, c, a2, p) or q in (a, b, c, a2, p) or F.orient(c, a, q) != target_ori:
                        continue
                    for c2, r in eq_side[(a, b)]:
                        if c2 in (a, b, c, a2, b2, p, q) or r in (a, b, c, a2, b2, p, q) or F.orient(a, b, r) != target_ori:
                            continue
                        dpq = F.dist(p, q)
                        if abs(F.dist(q, r) - dpq) > TOL * F.scale or abs(F.dist(r, p) - dpq) > TOL * F.scale:
                            continue
                        sig = frozenset((p, q, r))
                        if sig in seen:
                            continue
                        seen.add(sig)
                        out.append(("Napoleon's theorem", [a, b, c, p, q, r],
                                    ["cong %s %s %s %s" % (b, c, b, a2), "cong %s %s %s %s" % (b, c, c, a2),
                                     "cong %s %s %s %s" % (p, b, p, c), "cong %s %s %s %s" % (p, b, p, a2),
                                     "cong %s %s %s %s" % (c, a, c, b2), "cong %s %s %s %s" % (c, a, a, b2),
                                     "cong %s %s %s %s" % (q, c, q, a), "cong %s %s %s %s" % (q, c, q, b2),
                                     "cong %s %s %s %s" % (a, b, a, c2), "cong %s %s %s %s" % (a, b, b, c2),
                                     "cong %s %s %s %s" % (r, a, r, b), "cong %s %s %s %s" % (r, a, r, c2)],
                                    ["cong %s %s %s %s" % (p, q, q, r), "cong %s %s %s %s" % (p, q, r, p)]))
    return out


def _carnot(F):
    """Carnot's theorem on perpendiculars to triangle sides:
    If D on BC, E on CA, F on AB, PD ⊥ BC, PE ⊥ CA, and |BD|^2 - |DC|^2 + |CE|^2 - |EA|^2 + |AF|^2 - |FB|^2 = 0
    is proven in elim_dist_sq, then PF ⊥ AB."""
    out, seen = [], set()
    lines = F.lines()
    if len(lines) < 3:
        return out
    on_line = lambda u, v: [x for x in F.names if x not in (u, v) and F.coll(u, v, x)]
    for a, b, c in itertools.combinations(F.names, 3):
        if F.coll(a, b, c):
            continue
        ds = [x for x in on_line(b, c) if x != a]
        es = [x for x in on_line(c, a) if x != b]
        fs = [x for x in on_line(a, b) if x != c]
        if not (ds and es and fs):
            continue
        for d in ds:
            for e in es:
                if e == d:
                    continue
                for f in fs:
                    if f in (d, e):
                        continue
                    val = (F.dist(b, d) ** 2 - F.dist(d, c) ** 2 + F.dist(c, e) ** 2
                           - F.dist(e, a) ** 2 + F.dist(a, f) ** 2 - F.dist(f, b) ** 2)
                    if abs(val) > TOL * F.scale ** 2:
                        continue
                    for p in F.names:
                        if p in (a, b, c, d, e, f):
                            continue
                        if not (F.perp(p, d, b, c) and F.perp(p, e, c, a) and F.perp(p, f, a, b)):
                            continue
                        for (u1, v1, x1), (u2, v2, x2), (u3, v3, x3) in (
                            ((b, c, d), (c, a, e), (a, b, f)),
                            ((c, a, e), (a, b, f), (b, c, d)),
                            ((a, b, f), (b, c, d), (c, a, e)),
                        ):
                            sig = ("carnot", p, x3, frozenset((u3, v3)))
                            if sig in seen:
                                continue
                            seen.add(sig)
                            out.append(("Carnot's theorem", [a, b, c, d, e, f, p],
                                        ["coll %s %s %s" % (b, c, d), "coll %s %s %s" % (c, a, e), "coll %s %s %s" % (a, b, f),
                                         "perp %s %s %s %s" % (p, x1, u1, v1), "perp %s %s %s %s" % (p, x2, u2, v2)],
                                        [("carnot", (a, b, c, d, e, f, p, u3, v3, x3))]))
    return out


def _newton_line(F):
    """Newton line: in a tangential quadrilateral ABCD (incircle centred I touching all 4 sides), midpoints M of AC, N of BD, and I are collinear."""
    out, seen = [], set()
    mids = F.mids()
    if len(mids) < 2:
        return out
    get_mids = lambda u, v: mids.get((u, v) if u < v else (v, u), ())
    # Find points I equidistant from >= 4 distinct lines via perpendicular feet
    for i in F.names:
        rad = {}
        for x in F.names:
            if x == i:
                continue
            d = F.dist(i, x)
            for k, lst in rad.items():
                if abs(d - k) < TOL * F.scale:
                    lst.append(x)
                    break
            else:
                rad[d] = [x]
        for pts in rad.values():
            if len(pts) < 4:
                continue
            # Each touch point t defines a tangent line perpendicular to it; find side vertices on those lines
            for a, b, c, d in itertools.permutations(F.names, 4):
                if a > b or a > c or a > d or b > d or i in (a, b, c, d):
                    continue
                ms, ns_ = get_mids(a, c), get_mids(b, d)
                if not (ms and ns_):
                    continue
                if F.coll(a, b, c) or F.coll(b, c, d) or F.coll(c, d, a) or F.coll(d, a, b):
                    continue
                t1 = next((t for t in pts if t not in (a, b) and F.coll(a, b, t) and F.perp(i, t, a, b)), None)
                if not t1: continue
                t2 = next((t for t in pts if t not in (b, c, t1) and F.coll(b, c, t) and F.perp(i, t, b, c)), None)
                if not t2: continue
                t3 = next((t for t in pts if t not in (c, d, t1, t2) and F.coll(c, d, t) and F.perp(i, t, c, d)), None)
                if not t3: continue
                t4 = next((t for t in pts if t not in (d, a, t1, t2, t3) and F.coll(d, a, t) and F.perp(i, t, d, a)), None)
                if not t4: continue
                for m in ms:
                    for n in ns_:
                        if m == n or i in (m, n) or not F.coll(m, n, i):
                            continue
                        sig = frozenset((m, n, i))
                        if sig in seen:
                            continue
                        seen.add(sig)
                        out.append(("Newton line", [a, b, c, d, i, m, n],
                                    ["coll %s %s %s" % (a, b, t1), "perp %s %s %s %s" % (i, t1, a, b),
                                     "coll %s %s %s" % (b, c, t2), "perp %s %s %s %s" % (i, t2, b, c),
                                     "coll %s %s %s" % (c, d, t3), "perp %s %s %s %s" % (i, t3, c, d),
                                     "coll %s %s %s" % (d, a, t4), "perp %s %s %s %s" % (i, t4, d, a),
                                     "cong %s %s %s %s" % (i, t1, i, t2), "cong %s %s %s %s" % (i, t1, i, t3), "cong %s %s %s %s" % (i, t1, i, t4),
                                     "coll %s %s %s" % (a, m, c), "cong %s %s %s %s" % (a, m, m, c),
                                     "coll %s %s %s" % (b, n, d), "cong %s %s %s %s" % (b, n, n, d)],
                                    ["coll %s %s %s" % (m, n, i)]))
    return out


def _gauss_line(F):
    """Newton–Gauss line: midpoints M of AC, N of BD, L of EF in complete quadrilateral ABCD (E = AB∩CD, F = AD∩BC) are collinear."""
    out, seen = [], set()
    mids = F.mids()
    if len(mids) < 3:
        return out
    get_mids = lambda u, v: mids.get((u, v) if u < v else (v, u), ())
    # Iterate over midpoints pairs directly so this runs in < 1 ms!
    mid_pairs = [(u, v, m) for (u, v), ms in mids.items() for m in ms]
    for i, (a, c, m) in enumerate(mid_pairs):
        for b, d, n in mid_pairs[i + 1:]:
            if len({a, b, c, d}) < 4 or m == n:
                continue
            if F.coll(a, b, c) or F.coll(b, c, d) or F.coll(c, d, a) or F.coll(d, a, b):
                continue
            excl = (a, b, c, d, m, n)
            for bb, dd in ((b, d), (d, b)):
                es = F.inter_pts(a, bb, c, dd, excl)
                if not es:
                    continue
                fs = F.inter_pts(a, dd, bb, c, excl)
                if not fs:
                    continue
                for e in es:
                    for f in fs:
                        if e == f:
                            continue
                        for l in get_mids(e, f):
                            if l in (m, n) or not F.coll(m, n, l):
                                continue
                            sig = frozenset((m, n, l))
                            if sig in seen:
                                continue
                            seen.add(sig)
                            out.append(("Newton–Gauss line", [a, bb, c, dd, e, f, m, n, l],
                                        ["coll %s %s %s" % (a, bb, e), "coll %s %s %s" % (c, dd, e),
                                         "coll %s %s %s" % (a, dd, f), "coll %s %s %s" % (bb, c, f),
                                         "coll %s %s %s" % (a, m, c), "cong %s %s %s %s" % (a, m, m, c),
                                         "coll %s %s %s" % (bb, n, dd), "cong %s %s %s %s" % (bb, n, n, dd),
                                         "coll %s %s %s" % (e, l, f), "cong %s %s %s %s" % (e, l, l, f)],
                                        ["coll %s %s %s" % (m, n, l)]))
    return out


def _brocard(F):
    """Brocard's theorem: for cyclic quadrilateral ABCD on circle (O), P = AB∩CD, Q = BC∩DA, R = AC∩BD -> O is orthocentre of PQR."""
    out, seen = [], set()
    for circ, cset in F.circles():
        if len(cset) < 4:
            continue
        os_ = [o for o in F.names if o not in cset and abs(F.xy[o][0] - circ[0]) + abs(F.xy[o][1] - circ[1]) < TOL * F.scale]
        if not os_:
            continue
        cpts = sorted(cset)
        for a, b, c, d in itertools.combinations(cpts, 4):
            # Try the 3 cyclic pairings of 4 points into opposite sides
            for x1, x2, x3, x4 in ((a, b, c, d), (a, b, d, c), (a, c, b, d)):
                excl = (x1, x2, x3, x4)
                ps = F.inter_pts(x1, x2, x3, x4, excl)
                if not ps:
                    continue
                qs = F.inter_pts(x2, x3, x4, x1, excl)
                if not qs:
                    continue
                rs = F.inter_pts(x1, x3, x2, x4, excl)
                if not rs:
                    continue
                for o in os_:
                    for p in ps:
                        if p == o: continue
                        for q in qs:
                            if q in (o, p): continue
                            for r in rs:
                                if r in (o, p, q) or F.coll(p, q, r): continue
                                if not (F.perp(o, p, q, r) and F.perp(o, q, r, p) and F.perp(o, r, p, q)):
                                    continue
                                sig = (o, frozenset((p, q, r)))
                                if sig in seen:
                                    continue
                                seen.add(sig)
                                out.append(("Brocard's theorem", [o, x1, x2, x3, x4, p, q, r],
                                            ["cong %s %s %s %s" % (o, x1, o, x2), "cong %s %s %s %s" % (o, x1, o, x3), "cong %s %s %s %s" % (o, x1, o, x4),
                                             "coll %s %s %s" % (x1, x2, p), "coll %s %s %s" % (x3, x4, p),
                                             "coll %s %s %s" % (x2, x3, q), "coll %s %s %s" % (x4, x1, q),
                                             "coll %s %s %s" % (x1, x3, r), "coll %s %s %s" % (x2, x4, r)],
                                            ["perp %s %s %s %s" % (o, p, q, r), "perp %s %s %s %s" % (o, q, r, p), "perp %s %s %s %s" % (o, r, p, q)]))
    return out


FINDERS = (_simson, _miquel, _nine_point, _euler, _trillium, _menelaus_ceva, _orth_reflection,
           _pascal, _butterfly, _radical_axis, _desargues, _pappus, _symmedian, _feuerbach,
           _angle_bisector_named, _stewart_apollonius, _power_of_point_named,
           _van_aubel, _napoleon, _carnot, _newton_line, _gauss_line, _brocard)
_CONFIGS = {}


def _ratio_product(F, triples):
    """Force |x1 y1|/|y1 z1| · |x2 y2|/|y2 z2| · |x3 y3|/|y3 z3| = 1 in DDAR's ratio table."""
    d = F.ddar
    rel = None
    for u, v, w in triples:
        r = d.dist_mul_cache[F.n2p[u], F.n2p[v]] / d.dist_mul_cache[F.n2p[v], F.n2p[w]]
        rel = r if rel is None else rel * r
    if abs(rel.value - 1.0) > 1e-6 or d.elim_dist_mul.simplify(rel).is_one():
        return False
    return bool(d.elim_dist_mul.force_one(rel))


def _stewart_apply(F, tup):
    """If DDAR has proven |BD|/|DC| = p/q (rational), force Stewart's squared-length identity into elim_dist_sq."""
    a, b, c, d = tup
    dd = F.ddar
    pa, pb, pc, pd = F.n2p[a], F.n2p[b], F.n2p[c], F.n2p[d]
    # Check proven rational ratio |BD| / |DC| in elim_dist_mul
    rat = dd.elim_dist_mul.simplify(dd.dist_mul_cache[pb, pd] / dd.dist_mul_cache[pd, pc])
    rest, coef = rat.normalize()
    if not rest.is_one():
        return False, None
    p, q = int(coef.numerator), int(coef.denominator)
    if p <= 0 or q <= 0 or p + q > 20:
        return False, None
    # (p+q)^2 |AD|^2 - q(p+q) |AB|^2 - p(p+q) |AC|^2 + pq |BC|^2 = 0
    s = p + q
    sq = dd.pair_to_dist_sq
    rel = sq[pa, pd] * (s * s) - sq[pa, pb] * (q * s) - sq[pa, pc] * (p * s) + sq[pb, pc] * (p * q)
    if abs(rel.value) ** 2 >= 1e-12:
        return False, None
    dd.sq_used = True
    if dd.elim_dist_sq.simplify(rel).is_zero():
        return False, "stewart %s %s %s %s" % tup
    changed = bool(dd.elim_dist_sq.force_zero(rel))
    if changed:
        dd.transfer_dist_sq_mul()
    return changed, "stewart %s %s %s %s" % tup


def _carnot_apply(F, tup):
    """If DDAR's elim_dist_sq proves |BD|^2 - |DC|^2 + |CE|^2 - |EA|^2 + |AF|^2 - |FB|^2 = 0, force PF ⊥ AB."""
    a, b, c, d, e, f, p, u3, v3, x3 = tup
    dd = F.ddar
    sq = dd.pair_to_dist_sq
    pa, pb, pc, pd, pe, pf = F.n2p[a], F.n2p[b], F.n2p[c], F.n2p[d], F.n2p[e], F.n2p[f]
    # Push any newly equal squared lengths from dist_mul first
    dd.sq_used = True
    dd.transfer_dist_sq_mul()
    rel = sq[pb, pd] - sq[pd, pc] + sq[pc, pe] - sq[pe, pa] + sq[pa, pf] - sq[pf, pb]
    if not dd.elim_dist_sq.simplify(rel).is_zero():
        return False, None
    pred = "perp %s %s %s %s" % (p, x3, u3, v3)
    return F.force(pred), pred


def apply(ddar):
    """One pass of every named theorem whose premises DDAR has proven. True if a new fact was added."""
    if len(ddar.points) > 26:          # matching grows like n^4: very large figures keep the plain rules
        return False
    F = _Fig(ddar)
    key = tuple((n, round(F.xy[n][0], 9), round(F.xy[n][1], 9)) for n in F.names)
    configs = _CONFIGS.get(key)
    if configs is None:
        configs = []
        for find in FINDERS:
            if guard.expired():
                return False
            try:
                configs += find(F)
            except Exception:
                continue
        if len(_CONFIGS) > 64:
            _CONFIGS.clear()
        _CONFIGS[key] = configs
    done = ddar.__dict__.setdefault("_thm_done", set())
    changed = False
    for i, (name, pts, prem, concl) in enumerate(configs):
        if guard.expired():
            break
        if name in ("Menelaus' theorem", "Ceva's theorem") and not getattr(ddar, "ratio_given", False):
            continue
        if i in done or not all(F.proven(x) for x in prem):
            continue
        fired = False
        for c in concl:
            if isinstance(c, tuple):
                kind = c[0]
                if kind == "ratio":
                    new = _ratio_product(F, c[1])
                    t = c[1]
                    fact = "(%s%s/%s%s)(%s%s/%s%s)(%s%s/%s%s) = 1" % (t[0][0], t[0][1], t[0][1], t[0][2], t[1][0], t[1][1], t[1][1], t[1][2], t[2][0], t[2][1], t[2][1], t[2][2])
                    fired = True
                elif kind == "stewart":
                    new, fact = _stewart_apply(F, c[1])
                    if fact is None:
                        continue
                    fired = True
                elif kind == "carnot":
                    new, fact = _carnot_apply(F, c[1])
                    if fact is None:
                        continue
                    fired = True
                else:
                    continue
            else:
                new = F.force(c)
                fact = "cyclic " + " ".join(pts[4:]) if name == "nine-point circle" else c
                fired = True
            changed = changed or new
            _record(ddar, name, pts, fact, new)
        if fired:
            done.add(i)
    return changed


def name_of(claim, used):
    """The named theorem whose conclusion is this claim (same predicate; for coll/cyclic the claim's points lie on
    the recorded line/circle; for cong/rconst the same segments), or None."""
    w = claim.split()
    if not w:
        return None
    for it in used:
        f = it["fact"].split()
        if not f or f[0] != w[0]:
            continue
        if w[0] in ("coll", "cyclic") and set(w[1:]) <= set(f[1:]):
            return it
        if w[0] in ("cong", "rconst", "para", "perp") and len(w) >= 5 and len(f) >= 5:
            segs = lambda t: frozenset((frozenset(t[1:3]), frozenset(t[3:5])))
            if segs(w) == segs(f) and w[5:] in (f[5:], []):
                return it
        if w[0] == "eqangle" and len(w) >= 9 and len(f) >= 9:
            ang = lambda t: frozenset(((frozenset(t[1:3]), frozenset(t[3:5])), (frozenset(t[5:7]), frozenset(t[7:9]))))
            if ang(w) == ang(f):
                return it
        if w[0] == "eqratio" and len(w) >= 9 and len(f) >= 9:
            rat = lambda t: frozenset(((frozenset(t[1:3]), frozenset(t[3:5])), (frozenset(t[5:7]), frozenset(t[7:9]))))
            if rat(w) == rat(f):
                return it
    return None
