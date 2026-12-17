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


FINDERS = (_simson, _miquel, _nine_point, _euler, _trillium, _menelaus_ceva, _orth_reflection)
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
        done.add(i)
        for c in concl:
            if isinstance(c, tuple):
                new = _ratio_product(F, c[1])
                t = c[1]
                fact = "(%s%s/%s%s)(%s%s/%s%s)(%s%s/%s%s) = 1" % (t[0][0], t[0][1], t[0][1], t[0][2], t[1][0], t[1][1], t[1][1], t[1][2], t[2][0], t[2][1], t[2][1], t[2][2])
            else:
                new = F.force(c)
                fact = "cyclic " + " ".join(pts[4:]) if name == "nine-point circle" else c
            changed = changed or new
            _record(ddar, name, pts, fact, new)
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
    return None
