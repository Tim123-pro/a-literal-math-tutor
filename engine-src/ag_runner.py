# Bridge between Math Path Tutor and the AlphaGeometry 2 symbolic engine (DDAR).
# Claude writes a construction (coordinates come from these helpers), the facts and
# the goal in the AlphaGeometry 2 language. We check every fact numerically, then run DDAR.
import json, math, time
import guard
import numpy as np
from fractions import Fraction
from parse import AGPoint, AGProblem, AGPredicate
from ddar import DDAR

TOL = 1e-7

# ---------- construction helpers (all return numpy points) ----------
def _p(v):
    a = np.array(v, dtype=float)
    if a.shape != (2,) or not np.all(np.isfinite(a)):
        raise ValueError("not a finite 2D point: %r" % (v,))
    return a

def Pt(x, y): return _p([x, y])
def Mid(a, b): return _p((a + b) / 2)
def OnLine(a, b, t): return _p(a + t * (b - a))
def Foot(p, a, b):
    d = b - a
    return _p(a + np.dot(p - a, d) / np.dot(d, d) * d)
def Reflect(p, a, b):
    f = Foot(p, a, b)
    return _p(2 * f - p)
def ReflectPoint(p, c): return _p(2 * c - p)
def Rotate(p, o, deg):
    t = math.radians(deg)
    r = np.array([[math.cos(t), -math.sin(t)], [math.sin(t), math.cos(t)]])
    return _p(o + r @ (p - o))
def Translate(p, a, b): return _p(p + (b - a))
def PerpPoint(p, a, b):
    d = b - a
    return _p(p + np.array([-d[1], d[0]]))
def LL(a, b, c, d):
    m = np.array([b - a, c - d]).T
    if abs(np.linalg.det(m)) < 1e-12: raise ValueError("lines are parallel")
    t, _ = np.linalg.solve(m, c - a)
    return _p(a + t * (b - a))
def Circumcenter(a, b, c):
    d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]))
    if abs(d) < 1e-12: raise ValueError("points are collinear")
    ux = (np.dot(a, a) * (b[1] - c[1]) + np.dot(b, b) * (c[1] - a[1]) + np.dot(c, c) * (a[1] - b[1])) / d
    uy = (np.dot(a, a) * (c[0] - b[0]) + np.dot(b, b) * (a[0] - c[0]) + np.dot(c, c) * (b[0] - a[0])) / d
    return _p([ux, uy])
def Orthocenter(a, b, c): return _p(a + b + c - 2 * Circumcenter(a, b, c))
def Centroid(a, b, c): return _p((a + b + c) / 3)
def Incenter(a, b, c):
    la, lb, lc = np.linalg.norm(b - c), np.linalg.norm(c - a), np.linalg.norm(a - b)
    return _p((la * a + lb * b + lc * c) / (la + lb + lc))
def Excenter(a, b, c):
    """Excenter opposite a."""
    la, lb, lc = np.linalg.norm(b - c), np.linalg.norm(c - a), np.linalg.norm(a - b)
    return _p((-la * a + lb * b + lc * c) / (-la + lb + lc))
def Bisector(a, b, c):
    """A second point on the internal bisector of angle abc (vertex b)."""
    u = (a - b) / np.linalg.norm(a - b) + (c - b) / np.linalg.norm(c - b)
    return _p(b + u)
def OnCircle(o, r, deg):
    """Point on the circle with center o through r, at angle deg (degrees) from o."""
    rad = np.linalg.norm(r - o)
    t = math.radians(deg)
    return _p(o + rad * np.array([math.cos(t), math.sin(t)]))
def _lc(a, b, o, r):
    rad = np.linalg.norm(r - o)
    d = b - a
    f = a - o
    A, B, C = np.dot(d, d), 2 * np.dot(f, d), np.dot(f, f) - rad * rad
    disc = B * B - 4 * A * C
    if disc < -1e-12: raise ValueError("line misses the circle")
    s = math.sqrt(max(disc, 0))
    return [_p(a + ((-B - s) / (2 * A)) * d), _p(a + ((-B + s) / (2 * A)) * d)]
def LC(a, b, o, r, k=0):
    """Intersection k (0 or 1) of line ab with the circle center o through r."""
    return _lc(a, b, o, r)[k]
def LCOther(a, b, o, r, known):
    """The intersection of line ab with circle (o through r) that is not `known`."""
    s = _lc(a, b, o, r)
    return s[0] if np.linalg.norm(s[0] - known) > np.linalg.norm(s[1] - known) else s[1]
def _cc(o1, r1, o2, r2):
    R1, R2 = np.linalg.norm(r1 - o1), np.linalg.norm(r2 - o2)
    d = np.linalg.norm(o2 - o1)
    if d < 1e-12: raise ValueError("concentric circles")
    a = (R1 * R1 - R2 * R2 + d * d) / (2 * d)
    h2 = R1 * R1 - a * a
    if h2 < -1e-12: raise ValueError("circles do not meet")
    h = math.sqrt(max(h2, 0))
    m = o1 + a * (o2 - o1) / d
    perp = np.array([-(o2 - o1)[1], (o2 - o1)[0]]) / d
    return [_p(m + h * perp), _p(m - h * perp)]
def CC(o1, r1, o2, r2, k=0):
    """Intersection k of circle (o1 through r1) and circle (o2 through r2)."""
    return _cc(o1, r1, o2, r2)[k]
def CCOther(o1, r1, o2, r2, known):
    s = _cc(o1, r1, o2, r2)
    return s[0] if np.linalg.norm(s[0] - known) > np.linalg.norm(s[1] - known) else s[1]
def Tangent(p, o, r, k=0):
    """Touch point k of a tangent from p to the circle center o through r."""
    rad = np.linalg.norm(r - o)
    d = np.linalg.norm(p - o)
    if d <= rad: raise ValueError("point is inside the circle")
    m = Mid(p, o)
    return CC(o, r, m, p, k)

HELPERS = {k: v for k, v in dict(globals()).items() if k[:1].isupper() and callable(v)}
HELPERS.update({"math": math, "sqrt": math.sqrt, "sin": lambda d: math.sin(math.radians(d)), "cos": lambda d: math.cos(math.radians(d)), "tan": lambda d: math.tan(math.radians(d)), "pi": math.pi})

# ---------- numeric meaning of each predicate ----------
def _dir(a, b):
    v = b - a
    return math.degrees(math.atan2(v[1], v[0])) % 180.0
def _mod180(x):
    x = x % 180.0
    return min(x, 180.0 - x)
def _len(a, b): return float(np.linalg.norm(b - a))
def _cross(u, v): return float(u[0] * v[1] - u[1] * v[0])
def _close(x, y, scale=1.0): return abs(x - y) <= TOL * max(1.0, scale)

def numeric_holds(pred, P):
    n, pts, c = pred.name, [P[x] for x in pred.points], [float(v) for v in pred.constants]
    if n == "coll":
        a, b = pts[0], pts[1]
        return all(abs(_cross(b - a, q - a)) <= TOL * max(1, _len(a, b) * _len(a, q)) for q in pts[2:])
    if n == "para":
        a, b, cc, d = pts
        return _mod180(_dir(a, b) - _dir(cc, d)) < 1e-6
    if n == "perp":
        a, b, cc, d = pts
        return _mod180(_dir(a, b) - _dir(cc, d) - 90) < 1e-6
    if n == "cong":
        a, b, cc, d = pts
        return _close(_len(a, b), _len(cc, d), _len(a, b))
    if n == "eqangle":
        a1, a2, b1, b2, c1, c2, d1, d2 = pts
        return _mod180((_dir(a1, a2) - _dir(b1, b2)) - (_dir(c1, c2) - _dir(d1, d2))) < 1e-6
    if n in ("aconst", "s_angle"):
        a, b, cc, d = pts
        return _mod180(_dir(a, b) - _dir(cc, d) - c[0]) < 1e-6
    if n == "eqratio":
        a, b, cc, d, e, f, g, h = pts
        return _close(_len(a, b) * _len(g, h), _len(e, f) * _len(cc, d), _len(a, b) * _len(g, h))
    if n == "rconst":
        a, b, cc, d = pts
        return _close(_len(a, b), c[0] * _len(cc, d), _len(a, b))
    if n == "cyclic":
        o = Circumcenter(pts[0], pts[1], pts[2])
        r = _len(o, pts[0])
        return all(_close(_len(o, q), r, r) for q in pts[3:])
    if n == "cyclic_with_centers":
        k = int(c[0]); centers, on = pts[:k], pts[k:]
        return all(_close(_len(o, q), _len(o, on[0]), _len(o, on[0])) for o in centers for q in on)
    if n == "overlap":
        return _len(pts[0], pts[1]) < 1e-7
    if n == "angeq":
        s = sum(coef * _dir(pts[2 * i], pts[2 * i + 1]) for i, coef in enumerate(c[:-1])) + c[-1]
        return _mod180(s) < 1e-6
    if n == "distmeq":
        s = sum(coef * math.log(_len(pts[2 * i], pts[2 * i + 1])) for i, coef in enumerate(c[:-1])) + math.log(c[-1])
        return abs(s) < 1e-6
    if n == "distseq":
        s = sum(coef * _len(pts[2 * i], pts[2 * i + 1]) for i, coef in enumerate(c))
        return abs(s) < 1e-6
    if n == "acompute":
        return True
    raise ValueError("unknown predicate " + n)

PRED_ARITY = {"coll": None, "para": 4, "perp": 4, "cong": 4, "eqangle": 8, "aconst": 4, "s_angle": 4, "eqratio": 8, "rconst": 4,
              "cyclic": None, "cyclic_with_centers": None, "overlap": 2, "angeq": None, "distmeq": None, "distseq": None, "acompute": 4}

def _split_preds(text):
    out = []
    for part in text.replace("\n", ",").replace(";", ",").split(","):
        part = part.strip()
        if part: out.append(part)
    return out

def build_points(construction, names):
    env = dict(HELPERS)
    exec(construction, env)
    P = {}
    for n in names:
        if n not in env: raise ValueError("point %s is not defined in the construction" % n)
        P[n] = _p(env[n])
    return P

def _prepare(job):
    """Build the figure and check every fact numerically. Returns (ctx, None) or (None, error_dict)."""
    names = list(job["points"])
    construction = job["construction"]
    facts_txt = list(_split_preds(job.get("facts", "")))
    for ax in job.get("aux") or []:
        construction += "\n" + ax["construction"]
        names += [n for n in ax["points"] if n not in names]
        facts_txt += _split_preds(ax.get("facts", ""))
    for n in names:
        if not (n[:1].isalpha() and n.replace("_", "").isalnum()) or n in HELPERS:
            return None, {"status": "bad_input", "message": "Bad point name: %s (use lowercase letters, optionally followed by digits)" % n}
    try:
        P = build_points(construction, names)
    except Exception as e:
        return None, {"status": "bad_construction", "message": "%s: %s" % (type(e).__name__, e)}
    for i in range(len(names)):
        for j in range(i + 1, len(names)):
            if _len(P[names[i]], P[names[j]]) < 1e-9:
                return None, {"status": "bad_construction", "message": "points %s and %s coincide; choose more generic free points" % (names[i], names[j])}
    preds, problems = [], []
    for t in facts_txt:
        try:
            pr = _parse_checked(t, P)
            if not numeric_holds(pr, P): problems.append("false in the figure: " + t)
            preds.append(t)
        except Exception as e:
            problems.append("%s: %s" % (t, e))
    coords = {n: [float(P[n][0]), float(P[n][1])] for n in names}
    if problems:
        return None, {"status": "facts_false", "message": "; ".join(problems[:8]), "coords": coords}
    return {"names": names, "P": P, "preds": preds, "coords": coords, "construction": construction}, None

def _parse_checked(t, P):
    pr = AGPredicate.parse(t.strip())
    if pr.name not in PRED_ARITY: raise ValueError("unknown predicate '%s'" % pr.name)
    ar = PRED_ARITY[pr.name]
    if ar and len(pr.points) != ar: raise ValueError("'%s' needs %d points" % (pr.name, ar))
    for x in pr.points:
        if x not in P: raise ValueError("unknown point '%s'" % x)
    return pr

def budget_closure(ddar, seconds):
    """Run DDAR's deduction closure under a time budget.

    The budget is cooperative (guard.soft_budget): DDAR checks guard.expired() between and inside its searches,
    and nothing is raised from the middle of an update, so the deduction state is never left half-written
    (run_auto keeps it and clones it for every candidate). A timeout only stops further deduction: every fact
    already found is still derived, and the caller treats an incomplete closure as unproven.
    Returns True if the closure finished."""
    with guard.soft_budget(max(1.0, float(seconds))):
        changed = True
        while changed:
            if guard.expired(): return False
            ddar.update_cache()
            changed = False
            for name, refresh in (("search_similar", True), ("search_concyclic", True), ("search_circles", False), ("search_power_of_point", False),
                                  ("search_tangent_chord", False), ("search_bisectors", True), ("merge_points", False), ("transfer_dist_add_mul", False), ("search_pythagoras", False), ("search_medians", False), ("transfer_dist_sq_mul", False), ("transfer_dist_arc_mul", False)):
                if guard.expired(): return False
                fn = getattr(ddar, name)
                c = fn(verbose=False) if name == "search_similar" else fn()
                changed = changed or c
                if c and refresh: ddar.update_cache()
            if not changed and not getattr(ddar, "no_theorems", False):
                # 2.6.0: named theorems (Simson, Miquel, nine-point circle, Euler line, Menelaus, Ceva, …) as extra
                # steps once the usual rules have nothing more to add; each needs every premise proven
                import theorems
                ddar.update_cache()
                changed = theorems.apply(ddar)
        return True

def _closure(names, P, preds, seconds=40, goals=()):
    steps = ["%s@%r_%r = " % (n, float(P[n][0]), float(P[n][1])) for n in names]
    pstring = "; ".join(steps) + ", ".join(preds)
    problem = AGProblem.parse(pstring)
    ddar = DDAR(problem.points)
    if any(str(g).split()[:1] in (["rconst"], ["eqratio"]) for g in goals):
        ddar.ratio_given = True   # a ratio goal: Menelaus/Ceva (theorems.py) may be what proves it
    for pr in problem.preds:
        ddar.force_pred(pr)
    ddar.complete = budget_closure(ddar, seconds)
    name_to_point = {p.name: p for p in problem.points}
    return ddar, name_to_point, pstring

def _named(ddar, claims):
    """Per claim: the named theorem (theorems.py) that gives it, as {name, points}, or None."""
    used = getattr(ddar, "theorems_used", None)
    if not used:
        return [None] * len(claims)
    import theorems
    out = []
    for c in claims:
        it = theorems.name_of(str(c).strip(), used)
        out.append({"name": it["name"], "points": it["points"]} if it else None)
    return out

def _check(ddar, name_to_point, pred_txt):
    pr = AGPredicate.parse(pred_txt.strip()).replace_points(name_to_point)
    return ddar.check_pred(pr), pr

def run(job):
    """Prove the goal from the facts (plus any auxiliary points)."""
    t0 = time.time()
    ctx, err = _prepare(job)
    if err: return err
    P = ctx["P"]
    try:
        goal = _parse_checked(job["goal"], P)
        goal_num = numeric_holds(goal, P)
    except Exception as e:
        return {"status": "bad_input", "message": "goal: %s" % e}
    if not goal_num:
        return {"status": "goal_false", "message": "The goal is false in the constructed figure, so the translation is probably wrong.", "coords": ctx["coords"]}
    closure_seconds = float(job.get("closure_seconds", 40))
    deadline = job.get("_deadline")
    if deadline is not None:
        remaining = float(deadline) - time.monotonic()
        if remaining < 1.0:
            return {"status": "not_proven", "coords": ctx["coords"],
                    "seconds": round(time.time() - t0, 2), "complete": False}
        closure_seconds = min(closure_seconds, remaining)
    ddar, n2p, pstring = _closure(ctx["names"], P, ctx["preds"], closure_seconds, [job["goal"]])
    res, g = _check(ddar, n2p, job["goal"])
    out = {"coords": ctx["coords"], "seconds": round(time.time() - t0, 2), "pstring": pstring + " ? " + job["goal"].strip(), "complete": ddar.complete,
           "theorems": [t for t in getattr(ddar, "theorems_used", []) if t.get("new")][:12],
           "named": _named(ddar, [job["goal"]])}
    if g.name == "acompute":
        if res is None: out["status"] = "not_proven"
        else: out.update(status="proven", value_deg=str(Fraction(res) * 180))
    else:
        out["status"] = "proven" if res else "not_proven"
    return out

# ---------- automatic auxiliary points (heuristic search, no language model) ----------
def _segments(preds_txt, goal_txt):
    """Pairs of points that the statement talks about, and the lines it mentions."""
    segs, lines = [], []
    def seg(a, b):
        if a != b and (a, b) not in segs and (b, a) not in segs: segs.append((a, b))
    for t in list(preds_txt) + [goal_txt]:
        try: pr = AGPredicate.parse(t)
        except Exception: continue
        pts = [str(x) for x in pr.points]
        if pr.name == "coll":
            for i in range(len(pts)):
                for j in range(i + 1, len(pts)): seg(pts[i], pts[j])
            if len(pts) >= 2: lines.append(tuple(pts[:2]))
        elif pr.name in ("para", "perp", "cong", "eqangle", "eqratio", "aconst", "rconst", "s_angle", "acompute"):
            for i in range(0, len(pts) - 1, 2):
                seg(pts[i], pts[i + 1]); lines.append((pts[i], pts[i + 1]))
        elif pr.name in ("cyclic",):
            for i in range(len(pts)):
                for j in range(i + 1, len(pts)): seg(pts[i], pts[j])
    uniq = []
    for l in lines:
        if l[0] != l[1] and l not in uniq and (l[1], l[0]) not in uniq: uniq.append(l)
    return segs, uniq

def _centers(preds_txt):
    """Points that are centres of circles: o with cong o a o b facts, or cyclic_with_centers."""
    eq = {}
    for t in preds_txt:
        try: pr = AGPredicate.parse(t)
        except Exception: continue
        pts = [str(x) for x in pr.points]
        if pr.name == "cong" and len(pts) == 4:
            a, b, c, d = pts
            for o, x, y in ((a, b, None), (b, a, None)):
                if o in (c, d):
                    other = d if o == c else c
                    eq.setdefault(o, set()).update([x, other])
        if pr.name == "cyclic_with_centers":
            k = int(pr.constants[0]); cs, on = pts[:k], pts[k:]
            for o in cs: eq.setdefault(o, set()).update(on)
    return {o: sorted(s) for o, s in eq.items() if len(s) >= 2}

def candidates(job, P, preds_txt):
    names = list(P.keys())
    goal_pts = [str(x) for x in AGPredicate.parse(job["goal"]).points]
    segs, lines = _segments(preds_txt, job["goal"])
    centers = _centers(preds_txt)
    fresh = iter("h%d" % i for i in range(1, 10000))
    def nm():
        n = next(fresh)
        while n in P: n = next(fresh)
        return n
    out = []
    def add(kind, cons_fn, facts_fn, why):
        n = nm()
        out.append({"kind": kind, "name": n, "construction": cons_fn(n), "points": [n], "facts": facts_fn(n), "why": why})
    U = lambda s: s.upper()
    goal_first = lambda ps: sorted(ps, key=lambda p: (0 if (p[0] in goal_pts or p[1] in goal_pts) else 1))
    for a, b in goal_first(segs):
        add("mid", lambda n, a=a, b=b: "%s = Mid(%s, %s)" % (n, a, b), lambda n, a=a, b=b: "coll %s %s %s, cong %s %s %s %s" % (a, n, b, a, n, n, b), "Midpoint of %s%s" % (U(a), U(b)))
    pts_order = sorted(names, key=lambda p: 0 if p in goal_pts else 1)
    for p in pts_order:
        for a, b in lines:
            if p in (a, b) or abs(_cross(P[b] - P[a], P[p] - P[a])) < 1e-9: continue
            add("foot", lambda n, p=p, a=a, b=b: "%s = Foot(%s, %s, %s)" % (n, p, a, b), lambda n, p=p, a=a, b=b: "coll %s %s %s, perp %s %s %s %s" % (a, b, n, p, n, a, b), "Foot of the perpendicular from %s to %s%s" % (U(p), U(a), U(b)))
    for i in range(len(lines)):
        for j in range(i + 1, len(lines)):
            (a, b), (c, d) = lines[i], lines[j]
            if len({a, b, c, d}) < 4: continue
            if abs(_cross(P[b] - P[a], P[d] - P[c])) < 1e-9: continue
            add("inter", lambda n, a=a, b=b, c=c, d=d: "%s = LL(%s, %s, %s, %s)" % (n, a, b, c, d), lambda n, a=a, b=b, c=c, d=d: "coll %s %s %s, coll %s %s %s" % (a, b, n, c, d, n), "Intersection of lines %s%s and %s%s" % (U(a), U(b), U(c), U(d)))
    tri = set()
    sset = set(segs) | set((b, a) for a, b in segs)
    for a in names:
        for b in names:
            for c in names:
                if len({a, b, c}) == 3 and (a, b) in sset and (b, c) in sset:
                    key = tuple(sorted((a, b, c)))
                    if key in tri: continue
                    tri.add(key)
                    if abs(_cross(P[b] - P[a], P[c] - P[a])) < 1e-9: continue
                    add("circ", lambda n, a=a, b=b, c=c: "%s = Circumcenter(%s, %s, %s)" % (n, a, b, c), lambda n, a=a, b=b, c=c: "cong %s %s %s %s, cong %s %s %s %s" % (n, a, n, b, n, b, n, c), "Circumcentre of triangle %s%s%s" % (U(a), U(b), U(c)))
                    add("para", lambda n, a=a, b=b, c=c: "%s = Translate(%s, %s, %s)" % (n, a, b, c), lambda n, a=a, b=b, c=c: "para %s %s %s %s, para %s %s %s %s" % (n, a, c, b, n, c, a, b), "Fourth vertex of the parallelogram %s%s%s" % (U(b), U(a), U(c)))
                    add("orth", lambda n, a=a, b=b, c=c: "%s = Orthocenter(%s, %s, %s)" % (n, a, b, c),
                        lambda n, a=a, b=b, c=c: "perp %s %s %s %s, perp %s %s %s %s" % (a, n, b, c, b, n, a, c),
                        "Orthocentre of triangle %s%s%s" % (U(a), U(b), U(c)))
                    add("inc", lambda n, a=a, b=b, c=c: "%s = Incenter(%s, %s, %s)" % (n, a, b, c),
                        lambda n, a=a, b=b, c=c: "eqangle %s %s %s %s %s %s %s %s, eqangle %s %s %s %s %s %s %s %s, eqangle %s %s %s %s %s %s %s %s" % (a, b, a, n, a, n, a, c, b, a, b, n, b, n, b, c, c, a, c, n, c, n, c, b),
                        "Incentre of triangle %s%s%s" % (U(a), U(b), U(c)))
                    for vertex, side1, side2 in ((a, b, c), (b, a, c), (c, a, b)):
                        add("bis", lambda n, vertex=vertex, side1=side1, side2=side2: "%s = Bisector(%s, %s, %s)" % (n, side1, vertex, side2),
                            lambda n, vertex=vertex, side1=side1, side2=side2: "eqangle %s %s %s %s %s %s %s %s" % (vertex, side1, vertex, n, vertex, n, vertex, side2),
                            "Internal angle bisector at %s in triangle %s%s%s" % (U(vertex), U(a), U(b), U(c)))
    for o, on in centers.items():
        for a in on:
            for b in names:
                if b in (a, o): continue
                add("lc", lambda n, a=a, b=b, o=o: "%s = LCOther(%s, %s, %s, %s, %s)" % (n, a, b, o, a, a), lambda n, a=a, b=b, o=o: "coll %s %s %s, cong %s %s %s %s" % (a, b, n, o, n, o, a), "Second intersection of line %s%s with the circle centred %s" % (U(a), U(b), U(o)))
        radius_point = on[0]
        radius = float(np.linalg.norm(P[radius_point] - P[o]))
        for p in names:
            if p == o or p in on:
                continue
            if float(np.linalg.norm(P[p] - P[o])) <= radius + 1e-9:
                continue
            for k in (0, 1):
                add("tangent", lambda n, p=p, o=o, r=radius_point, k=k: "%s = Tangent(%s, %s, %s, %d)" % (n, p, o, r, k),
                    lambda n, p=p, o=o, r=radius_point: "cong %s %s %s %s, perp %s %s %s %s" % (o, n, o, r, o, n, p, n),
                    "Touch point of a tangent from %s to the circle centred %s" % (U(p), U(o)))
    centred = sorted(centers.items())
    for i, (o1, on1) in enumerate(centred):
        for o2, on2 in centred[i + 1:]:
            if o1 == o2:
                continue
            r1, r2 = on1[0], on2[0]
            for k in (0, 1):
                add("cc", lambda n, o1=o1, r1=r1, o2=o2, r2=r2, k=k: "%s = CC(%s, %s, %s, %s, %d)" % (n, o1, r1, o2, r2, k),
                    lambda n, o1=o1, r1=r1, o2=o2, r2=r2: "cong %s %s %s %s, cong %s %s %s %s" % (o1, n, o1, r1, o2, n, o2, r2),
                    "Intersection of circles centred %s and %s" % (U(o1), U(o2)))
    for p in pts_order[:4]:
        for c in names:
            if c != p:
                add("refl", lambda n, p=p, c=c: "%s = ReflectPoint(%s, %s)" % (n, p, c), lambda n, p=p, c=c: "coll %s %s %s, cong %s %s %s %s" % (p, c, n, p, c, c, n), "Reflection of %s in %s" % (U(p), U(c)))
    # interleave kinds so the budget spreads over different ideas
    by = {}
    for c in out: by.setdefault(c["kind"], []).append(c)
    order = ["mid", "foot", "inter", "circ", "orth", "inc", "bis", "para", "lc", "tangent", "cc", "refl"]
    mixed, i = [], 0
    while any(by.get(k) for k in order):
        for k in order:
            if by.get(k): mixed.append(by[k].pop(0))
    return mixed

def _rank(cands, P, goal_pts, model=None, keep_features=False):
    """Order candidates by how many 'coincidences' the new point creates with the figure.
    A point that happens to lie on existing lines/circles, or makes new parallels/perpendiculars
    with the goal's segments, gives the deduction engine something new to work with."""
    names = list(P.keys())
    pts = np.array([P[n] for n in names], dtype=float)
    ctr = pts.mean(axis=0)
    scale = max(float(np.max(np.linalg.norm(pts - ctr, axis=1))), 1e-9)
    tol = 1e-7
    env0 = dict(HELPERS); env0.update({n: P[n] for n in names})
    seen, ranked = [], []
    # circles through three existing points, computed once
    circles = []
    for i in range(len(names)):
        for j in range(i + 1, len(names)):
            for k in range(j + 1, len(names)):
                A, B, C = P[names[i]], P[names[j]], P[names[k]]
                dd = 2 * _cross(B - A, C - A)
                if abs(dd) < 1e-9 * scale * scale: continue
                ox = ((A @ A) * (B[1] - C[1]) + (B @ B) * (C[1] - A[1]) + (C @ C) * (A[1] - B[1])) / dd
                oy = ((A @ A) * (C[0] - B[0]) + (B @ B) * (A[0] - C[0]) + (C @ C) * (B[0] - A[0])) / dd
                O = np.array([ox, oy]); r = float(np.linalg.norm(A - O))
                if r < 50 * scale: circles.append((O, r))
    if len(circles) > 600: circles = circles[:600]
    gsegs = [(a, b) for i, a in enumerate(goal_pts) for b in goal_pts[i + 1:] if a != b]
    CO = np.array([o for o, _ in circles]) if circles else np.zeros((0, 2))
    CR = np.array([r for _, r in circles]) if circles else np.zeros(0)
    gdirs = [P[b_] - P[a_] for a_, b_ in gsegs]
    idx_of = {n: i for i, n in enumerate(names)}
    def def_mask(defs):
        m = np.zeros(len(names), dtype=bool)
        for n in defs:
            if n in idx_of: m[idx_of[n]] = True
        return m
    for idx, c in enumerate(cands):
        env = dict(env0)
        try:
            exec(c["construction"], env)
            h = _p(env[c["name"]])
        except Exception:
            continue
        if not np.all(np.isfinite(h)) or float(np.linalg.norm(h - ctr)) > 4 * scale: continue
        if any(float(np.linalg.norm(h - P[n])) < 1e-6 * scale for n in names): continue
        if any(float(np.linalg.norm(h - q)) < 1e-6 * scale for q in seen): continue
        seen.append(h)
        defining = set(c["facts"].replace(",", " ").split())
        U = pts - h
        cr = np.abs(np.outer(U[:, 0], U[:, 1]) - np.outer(U[:, 1], U[:, 0]))
        hit = np.triu(cr < tol * scale * scale, 1)
        dm = def_mask(defining)
        hit &= ~np.outer(dm, dm)
        score = 2.0 * float(hit.sum())
        nz = np.linalg.norm(U, axis=1) > 1e-9
        gpar = gperp = 0.0
        for d in gdirs:
            cx = np.abs(d[0] * U[:, 1] - d[1] * U[:, 0]); dt = np.abs(U @ d)
            a_, b_ = float(np.sum((cx < tol * scale * scale) & nz)), float(np.sum((dt < tol * scale * scale) & nz))
            score += a_ + b_
            gpar += a_; gperp += b_
        chits = 0.0
        if len(CO):
            chits = float(np.sum(np.abs(np.linalg.norm(CO - h, axis=1) - CR) < tol * scale))
            score += 3.0 * chits
        if model is not None or keep_features:
            # the same measurements as a feature vector for the learned order (aux_model.py)
            gp = [P[g] for g in goal_pts if g in P]
            gc = np.mean(gp, axis=0) if gp else ctr
            used = set(x for x in defining if x in idx_of)
            st = {"heuristic": score, "coll_hits": float(hit.sum()), "goal_para": gpar, "goal_perp": gperp,
                  "circle_hits": chits, "goal_pts_used": float(len(used & set(goal_pts))), "def_pts": float(len(used)),
                  "dist_goal": float(np.linalg.norm(h - gc)) / scale, "dist_centre": float(np.linalg.norm(h - ctr)) / scale,
                  "order": idx / max(1, len(cands)), "n_points": float(len(names))}
            import aux_model
            c["_features"] = aux_model.features(c, st)
            if model is not None:
                score = aux_model.score(model, c["_features"])
        # Keep the numeric construction result with the ranked candidate.
        # run_auto can then avoid executing the same helper a second time.
        c["_value"] = h.tolist()
        ranked.append((-score, idx, c))
    ranked.sort(key=lambda t: (t[0], t[1]))
    return [c for _, _, c in ranked]

def _draw_for(c):
    import re
    m = re.match(r"\s*(\w+)\s*=\s*\w+\(([^)]*)\)", c["construction"])
    if not m: return ""
    h, args = m.group(1), [x.strip() for x in m.group(2).split(",")]
    k = c["kind"]
    if k == "mid": return "seg %s %s" % (args[0], args[1])
    if k == "foot": return "seg %s %s; seg %s %s" % (args[0], h, args[1], h)
    if k == "inter": return "seg %s %s; seg %s %s" % (args[0], h, args[2], h)
    if k == "circ": return "circle %s %s; seg %s %s" % (h, args[0], h, args[0])
    if k in ("orth", "inc"): return "seg %s %s; seg %s %s; seg %s %s" % (args[0], h, args[1], h, args[2], h)
    if k == "bis": return "seg %s %s" % (args[1], h)
    if k == "para": return "seg %s %s; seg %s %s" % (h, args[0], h, args[2])
    if k == "lc": return "seg %s %s" % (args[0], h)
    if k == "tangent": return "seg %s %s; seg %s %s; circle %s %s" % (args[0], h, args[1], h, args[1], args[2])
    if k == "cc": return "circle %s %s; circle %s %s; seg %s %s; seg %s %s" % (args[0], args[1], args[2], args[3], args[0], h, args[2], h)
    if k == "refl": return "seg %s %s" % (args[0], h)
    return ""

_AUTO_CACHE = {}

def run_auto(job):
    """Try standard auxiliary points one at a time until DDAR proves the goal.
    The search can run in slices: `start` is the first candidate to try, and the result's `next` says where to go on,
    so the app can stop between slices once another engine has settled the goal. `seconds` is when to stop starting
    candidates; `limit` (default `seconds`) is how long a candidate's deduction may run, from the start of the call,
    so short slices don't cut a long closure short. The ranked candidates of the last figure are kept, so later
    slices don't rank them again."""
    t0 = time.time()
    deadline_start = time.monotonic()
    budget = max(0.0, float(job.get("seconds", 40)))
    limit = max(0.0, float(job.get("limit", budget)))
    deadline = deadline_start + limit
    ctx, err = _prepare(job)
    if err: return err
    P = ctx["P"]
    geometry_key = [(name, float(P[name][0]), float(P[name][1])) for name in ctx["names"]]
    key = json.dumps([job.get("construction"), job.get("points"), job.get("facts"), job.get("goal"), job.get("aux") or [], geometry_key, int(job.get("max_candidates", 400)), bool(job.get("aux_model"))], sort_keys=True)
    cache = _AUTO_CACHE.get(key)
    if cache is None:
        cands = candidates(job, P, ctx["preds"])
        goal_pts = [str(x) for x in AGPredicate.parse(job["goal"]).points]
        model = None
        if job.get("aux_model"):   # 2.5.0: the learned order (aux_model.py), only when the job asks for it
            import aux_model
            model = aux_model.load(job.get("aux_model"))
        cands = _rank(cands[:2500], P, goal_pts, model)[: int(job.get("max_candidates", 400))]
        cache = {"candidates": cands, "base_ddar": None,
                 "base_n2p": None, "base_complete": False}
        _AUTO_CACHE.clear(); _AUTO_CACHE[key] = cache
    cands = cache["candidates"]

    # Keep the base state across run_auto slices. A later slice can continue an
    # incomplete closure; once complete, it is not repeated. Candidate branches
    # always clone this read-only base state.
    if cache["base_ddar"] is None:
        base_steps = ["%s@%r_%r = " % (n, float(P[n][0]), float(P[n][1])) for n in ctx["names"]]
        base_problem = AGProblem.parse("; ".join(base_steps) + ", ".join(ctx["preds"]))
        cache["base_ddar"] = DDAR(base_problem.points)
        cache["base_n2p"] = {p.name: p for p in base_problem.points}
        for pred in base_problem.preds:
            cache["base_ddar"].force_pred(pred)
    base_ddar = cache["base_ddar"]
    base_n2p = cache["base_n2p"]
    if not cache["base_complete"]:
        base_remaining = min(15.0, deadline - time.monotonic(),
                             budget - (time.monotonic() - deadline_start))
        if base_remaining < 1.0:
            return {"status": "not_proven", "tried": 0, "candidates": len(cands),
                    "next": max(0, int(job.get("start", 0))),
                    "seconds": round(time.time() - t0, 2)}
        try:
            cache["base_complete"] = budget_closure(base_ddar, base_remaining)
        except BaseException:
            # an outer hard budget stopped the closure mid-update: never reuse that state
            _AUTO_CACHE.clear()
            raise
    base_complete = cache["base_complete"]

    tried = 0
    start = max(0, int(job.get("start", 0)))
    nxt = start
    for c in cands[start:]:
        elapsed = time.monotonic() - deadline_start
        if elapsed >= budget:
            break
        remaining = deadline - time.monotonic()
        # budget_closure has a one-second minimum. Do not start work that cannot
        # receive that minimum without exceeding the caller's absolute deadline.
        if remaining < 1.0:
            break
        nxt += 1
        env = dict(HELPERS)
        env.update(P)
        try:
            if c.get("_value") is not None:
                candidate_value = np.asarray(c["_value"], dtype=float)
            else:
                exec(c["construction"], env)
                candidate_value = _p(env[c["name"]])
            if any(_len(candidate_value, P[n]) < 1e-9 for n in P):
                continue
            candidate_point = AGPoint(c["name"], candidate_value)
            candidate_preds = [_parse_checked(t, dict(P, **{c["name"]: candidate_value}))
                               for t in _split_preds(c["facts"])]
            if not all(numeric_holds(pred, dict(P, **{c["name"]: candidate_value}))
                       for pred in candidate_preds):
                continue
            candidate_ddar = base_ddar.clone()
            candidate_ddar.no_theorems = True   # the named-theorem pass ran on the base figure; per candidate it costs more than it finds
            candidate_ddar.add_points([candidate_point])
            candidate_n2p = dict(base_n2p)
            candidate_n2p[c["name"]] = candidate_point
            for pred in candidate_preds:
                candidate_ddar.force_pred(pred.replace_points(candidate_n2p))
        except Exception:
            continue
        candidate_complete = budget_closure(candidate_ddar, min(15.0, remaining))
        complete = base_complete and candidate_complete
        tried += 1
        result, goal = _check(candidate_ddar, candidate_n2p, job["goal"])
        coords = dict(ctx["coords"])
        coords[c["name"]] = [float(candidate_value[0]), float(candidate_value[1])]
        r = {"status": "proven" if result else "not_proven", "coords": coords,
             "complete": complete}
        if goal.name == "acompute" and result is not None:
            r["value_deg"] = str(Fraction(result) * 180)
        if r.get("status") == "proven":
            import re
            nice = next(n for n in ("h", "h1", "h2", "h3", "k", "k1", "q1", "q2") if n not in P and n not in HELPERS)
            ren = lambda t: re.sub(r"\b%s\b" % c["name"], nice, t)
            coords = {(nice if k == c["name"] else k): v for k, v in r["coords"].items()}
            return {"status": "proven", "aux": [{"construction": ren(c["construction"]), "points": [nice], "facts": ren(c["facts"]), "why": c["why"], "auto": True, "draw": ren(_draw_for(c))}],
                    "coords": coords, "value_deg": r.get("value_deg"), "tried": tried, "candidates": len(cands), "next": nxt, "seconds": round(time.time() - t0, 2)}
    return {"status": "not_proven", "tried": tried, "candidates": len(cands), "next": nxt, "seconds": round(time.time() - t0, 2)}

# ---------- checking the key claims of a written proof ----------
def run_claims(job):
    """For each claim: is it true in the figure, and does it follow from the facts (DDAR)?"""
    t0 = time.time()
    ctx, err = _prepare(job)
    if err: return err
    P = ctx["P"]
    ddar, n2p, _ = _closure(ctx["names"], P, ctx["preds"], job.get("closure_seconds", 50), job.get("claims", []))
    results, values = [], []
    for t in job.get("claims", []):
        val = None
        try:
            pr = _parse_checked(t, P)
            if pr.name != "acompute" and not numeric_holds(pr, P):
                results.append("false"); values.append(None); continue
            ok, _ = _check(ddar, n2p, t)
            if pr.name == "acompute":
                if ok is not None: val = str(Fraction(ok) * 180)
                results.append("follows" if ok is not None else "unconfirmed")
            else:
                results.append("follows" if ok else "unconfirmed")
        except Exception as e:
            results.append("bad: %s" % e)
        values.append(val)
    return {"status": "checked", "results": results, "values": values, "coords": ctx["coords"], "seconds": round(time.time() - t0, 2), "complete": ddar.complete,
            "theorems": [t for t in getattr(ddar, "theorems_used", []) if t.get("new")][:12],
            "named": _named(ddar, job.get("claims", []))}

# ---------- raw AlphaGeometry 2 problem strings (self-test) ----------
def run_pstring(job):
    t0 = time.time()
    problem = AGProblem.parse(job["pstring"])
    ddar = DDAR(problem.points)
    for pr in problem.preds: ddar.force_pred(pr)
    budget_closure(ddar, job.get("closure_seconds", 120))
    return {"status": "proven" if ddar.check_pred(problem.goal) else "not_proven", "seconds": round(time.time() - t0, 2)}

# ---------- exact random verification and lemma mining (exact_check.py, lemmas.py) ----------
def _exact(job):
    import exact_check
    return exact_check.run_exact(job)

def _mine(job):
    import lemmas
    return lemmas.run_mine(job)

def _chain(job):
    import lemmas
    return lemmas.run_chain(job)

def run_json(s):
    try:
        job = json.loads(s)
        mode = job.get("mode", "prove")
        fn = {"prove": run, "auto": run_auto, "claims": run_claims, "pstring": run_pstring, "exact": _exact, "mine": _mine, "chain": _chain}[mode]
        return json.dumps(fn(job))
    except Exception as e:
        return json.dumps({"status": "error", "message": "%s: %s" % (type(e).__name__, e)})
