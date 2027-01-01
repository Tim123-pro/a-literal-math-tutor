# Algebra engine for geometry problems that AlphaGeometry 2's language can't express:
# lengths and areas as numbers, trigonometric relations, inequalities, loci.
# Claude writes a coordinate model with free parameters; this module
#  - proves equalities as exact identities in the parameters (SymPy),
#  - finds and certifies exact values,
#  - searches inequalities numerically for the minimum, equality case or a counterexample,
#  - fits the curve traced by a moving point.
import json, math, random, time, itertools
import numpy as np
import sympy as sp

sqrt = sp.sqrt
Rational = sp.Rational
pi = sp.pi

def _s(x): return sp.nsimplify(x) if isinstance(x, float) else sp.sympify(x)
def P(x, y): return (_s(x), _s(y))
def vec(a, b): return (b[0] - a[0], b[1] - a[1])
def add(a, v): return (a[0] + v[0], a[1] + v[1])
def scale(v, k): return (v[0] * k, v[1] * k)
def dot(u, v): return u[0] * v[0] + u[1] * v[1]
def cross(u, v): return u[0] * v[1] - u[1] * v[0]
def dist2(a, b): return (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2
def dist(a, b): return sp.sqrt(dist2(a, b))
def mid(a, b): return ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
def onseg(a, b, t): return (a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))
def foot(p, a, b):
    d = vec(a, b)
    k = dot(vec(a, p), d) / dot(d, d)
    return (a[0] + k * d[0], a[1] + k * d[1])
def reflect(p, a, b):
    f = foot(p, a, b)
    return (2 * f[0] - p[0], 2 * f[1] - p[1])
def reflect_pt(p, c): return (2 * c[0] - p[0], 2 * c[1] - p[1])
def inter(a, b, c, d):
    """Intersection of lines ab and cd."""
    u, v, w = vec(a, b), vec(c, d), vec(a, c)
    k = cross(w, v) / cross(u, v)
    return (a[0] + k * u[0], a[1] + k * u[1])
def circumcenter(a, b, c):
    d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]))
    sa, sb, sc = dot(a, a), dot(b, b), dot(c, c)
    return ((sa * (b[1] - c[1]) + sb * (c[1] - a[1]) + sc * (a[1] - b[1])) / d,
            (sa * (c[0] - b[0]) + sb * (a[0] - c[0]) + sc * (b[0] - a[0])) / d)
def orthocenter(a, b, c):
    o = circumcenter(a, b, c)
    return (a[0] + b[0] + c[0] - 2 * o[0], a[1] + b[1] + c[1] - 2 * o[1])
def centroid(a, b, c): return ((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3)
def incenter(a, b, c):
    la, lb, lc = dist(b, c), dist(c, a), dist(a, b)
    s = la + lb + lc
    return ((la * a[0] + lb * b[0] + lc * c[0]) / s, (la * a[1] + lb * b[1] + lc * c[1]) / s)
def rot(p, o, c, s):
    """Rotate p about o by the angle with cosine c and sine s."""
    x, y = p[0] - o[0], p[1] - o[1]
    return (o[0] + c * x - s * y, o[1] + s * x + c * y)
def rot90(p, o): return rot(p, o, 0, 1)
def rotdeg(p, o, deg): return rot(p, o, sp.cos(sp.pi * _s(deg) / 180), sp.sin(sp.pi * _s(deg) / 180))
def unit(t):
    """Rational point on the unit circle: ((1-t^2)/(1+t^2), 2t/(1+t^2))."""
    return ((1 - t ** 2) / (1 + t ** 2), 2 * t / (1 + t ** 2))
def on_circle(o, r, t):
    """Point on the circle with centre o and radius r, rational in t."""
    u = unit(t)
    return (o[0] + r * u[0], o[1] + r * u[1])
def other_lc(p, q, o):
    """p is on a circle with centre o; the line pq meets the circle again here (rational)."""
    d = vec(p, q)
    k = -2 * dot(vec(o, p), d) / dot(d, d)
    return (p[0] + k * d[0], p[1] + k * d[1])
def other_cc(o1, o2, p):
    """p is on two circles with centres o1 and o2; their other common point is p mirrored in o1o2."""
    return reflect(p, o1, o2)
def area(a, b, c):
    """Signed area of triangle abc (positive when counter-clockwise)."""
    return cross(vec(a, b), vec(a, c)) / 2
def area_abs(*pts):
    """Area of a polygon given in order (absolute value)."""
    s = 0
    for i in range(len(pts)):
        x1, y1 = pts[i]; x2, y2 = pts[(i + 1) % len(pts)]
        s += x1 * y2 - x2 * y1
    return sp.Abs(s) / 2
def cos_angle(a, b, c):
    """Cosine of angle abc (vertex b)."""
    u, v = vec(b, a), vec(b, c)
    return dot(u, v) / sp.sqrt(dot(u, u) * dot(v, v))
def angle_deg(a, b, c): return sp.acos(cos_angle(a, b, c)) * 180 / sp.pi
def tangent_len2(p, o, r): return dist2(p, o) - r ** 2

HELPERS = {k: v for k, v in dict(globals()).items() if not k.startswith("_") and (callable(v) or k in ("sqrt", "Rational", "pi"))}
for k in ("json", "math", "random", "time", "np", "run", "run_json"):
    HELPERS.pop(k, None)
HELPERS.update({"sin": sp.sin, "cos": sp.cos, "tan": sp.tan, "atan": sp.atan, "Abs": sp.Abs, "S": sp.S})

def _is_pt(v): return isinstance(v, tuple) and len(v) == 2
def _num(f, vals):
    try:
        v = complex(f(*vals))
        if abs(v.imag) > 1e-9 * max(1.0, abs(v.real)) or not math.isfinite(v.real): return None
        return v.real
    except Exception:
        return None
def _sample(dom, names, rnd):
    return [rnd.uniform(*dom[n]) for n in names]

def _zero_algebraic(expr, deadline):
    """Exact, polynomial-only zero test. Each square root sqrt(b) becomes a new symbol s with s^2 = b;
    the numerator is reduced modulo these relations. A zero remainder proves expr == 0 identically
    (sound: the true square roots satisfy the relations). Returns True, or None when it can't decide."""
    e = sp.together(sp.sympify(expr))
    num, _den = sp.fraction(e)
    roots = {}
    def rep(q):
        if q.is_Pow and q.exp.is_Rational and q.exp.q == 2:
            b = q.base
            if b not in roots: roots[b] = sp.Symbol("s%d_" % len(roots))
            return roots[b] ** int(q.exp * 2)   # sqrt(b)^k with k odd/even
        return q
    for _ in range(3):
        new = num.replace(lambda q: q.is_Pow and q.exp.is_Rational and q.exp.q == 2, rep)
        if new == num: break
        num = new
    if time.time() > deadline: return None
    num = sp.expand(num)
    if num == 0: return True
    # reduce s_i^k with s_i^2 = b_i (negative powers: multiply through by s_i)
    for b, s in roots.items():
        if time.time() > deadline: return None
        k = 0
        for t in sp.Add.make_args(num):
            for f, pw in t.as_powers_dict().items():
                if f == s and pw.is_Integer and pw < 0: k = max(k, -int(pw))
        if k: num = sp.expand(num * s ** k)
        try:
            P = sp.Poly(num, s)
        except Exception:
            return None
        num = sp.expand(P.rem(sp.Poly(s ** 2 - b, s)).as_expr())
        if time.time() > deadline: return None
    if num == 0: return True
    if any(num.has(s) for s in roots.values()): return None
    try:
        return True if sp.expand(num) == 0 else None
    except Exception:
        return None

def _zero_highprec(fexpr, names, dom, rnd, n=6, dps=30):
    """Randomised identity test (Schwartz-Zippel style): evaluate at random points with 30 digits.
    Returns (all_zero, max_abs) or None if no point could be evaluated."""
    import mpmath
    mpmath.mp.dps = dps
    worst, got = 0, 0
    syms = [sp.Symbol(n_, real=True) for n_ in names]
    for _ in range(n * 3):
        if got >= n: break
        vals = [sp.Rational(rnd.randint(1, 10 ** 6), 10 ** 6) * sp.Rational(int((dom[k][1] - dom[k][0]) * 10 ** 6), 10 ** 6) + sp.Rational(int(dom[k][0] * 10 ** 6), 10 ** 6) for k in names]
        try:
            v = sp.N(fexpr.subs(dict(zip(syms, vals))), dps)
            v = complex(v)
        except Exception:
            continue
        if abs(v.imag) > 1e-12 or not math.isfinite(v.real): continue
        got += 1
        worst = max(worst, abs(v.real))
    if not got: return None
    return (worst < 10 ** (-(dps - 8)), worst)

def _zero(expr, deadline):
    """Hard-time-limited wrapper (guard.py): SymPy can't run past the deadline any more."""
    from guard import attempt
    return attempt(_zero_inner, max(0.3, deadline - time.time()), None, expr, deadline)

def _zero_inner(expr, deadline):
    """True if expr is identically 0. Cheap exact steps first; heavy SymPy only on small expressions."""
    try:
        if sp.cancel(sp.together(expr)) == 0: return True
    except Exception:
        pass
    if time.time() > deadline: return None
    try:
        z = _zero_algebraic(expr, min(deadline, time.time() + 12))
        if z: return True
    except Exception:
        pass
    # simplify/trigsimp can run for minutes on big expressions: only on small ones, and only with time left
    try:
        small = sp.count_ops(expr) < 250
    except Exception:
        small = False
    if not small or time.time() > deadline - 5: return None
    for t in (lambda e: sp.simplify(e), lambda e: sp.trigsimp(e)):
        if time.time() > deadline: return None
        try:
            if t(expr) == 0: return True
        except Exception:
            pass
    return None

def _nelder_mead(f, x0, dom, names, iters=300):
    n = len(x0)
    lo = np.array([dom[k][0] for k in names]); hi = np.array([dom[k][1] for k in names])
    clip = lambda x: np.minimum(np.maximum(x, lo), hi)
    def F(x):
        v = f(*clip(x))
        return v if v is not None else 1e18
    pts = [np.array(x0, float)]
    for i in range(n):
        y = np.array(x0, float); y[i] += 0.05 * (hi[i] - lo[i]) or 0.05; pts.append(y)
    vals = [F(p) for p in pts]
    for _ in range(iters):
        order = np.argsort(vals); pts = [pts[i] for i in order]; vals = [vals[i] for i in order]
        c = np.mean(pts[:-1], axis=0)
        r = c + (c - pts[-1]); fr = F(r)
        if fr < vals[0]:
            e = c + 2 * (c - pts[-1]); fe = F(e)
            pts[-1], vals[-1] = (e, fe) if fe < fr else (r, fr)
        elif fr < vals[-2]:
            pts[-1], vals[-1] = r, fr
        else:
            k = c + 0.5 * (pts[-1] - c); fk = F(k)
            if fk < vals[-1]: pts[-1], vals[-1] = k, fk
            else:
                pts = [pts[0] + 0.5 * (p - pts[0]) for p in pts]; vals = [F(p) for p in pts]
    i = int(np.argmin(vals))
    return clip(pts[i]), vals[i]

# ---------- inequality certificates over positive variables ----------
def _nonneg_coeffs(poly_expr, vs, deadline):
    """True if the expanded polynomial has only non-negative coefficients (so it is >= 0 for positive vs)."""
    if time.time() > deadline: return None
    p = sp.Poly(sp.expand(poly_expr), *vs)
    return all(c >= 0 for c in p.coeffs())

def _buffalo(poly_expr, vs, deadline):
    """Buffalo Way: for every ordering v1<=v2<=..., put v1=t, v2=t+u1, v3=t+u1+u2, ... and require all
    coefficients >= 0. Returns (ok, orderings_checked)."""
    import itertools
    t = sp.Symbol("t_", positive=True)
    us = [sp.Symbol("u%d_" % i, nonnegative=True) for i in range(len(vs) - 1)]
    n = 0
    for perm in itertools.permutations(vs):
        if time.time() > deadline: return None, n
        sub, acc = {}, t
        sub[perm[0]] = t
        for k in range(1, len(perm)):
            acc = acc + us[k - 1]; sub[perm[k]] = acc
        ok = _nonneg_coeffs(sp.expand(poly_expr.subs(sub)), [t] + us, deadline)
        n += 1
        if not ok: return False, n
    return True, n

def _cert_covers_domain(expr, subs, syms, vs, dom, deadline):
    """Prove that a positive-variable substitution covers the whole parameter box.

    Exact coverage is shown only when the inverse is a unique affine map and every
    inverse variable is >= 0 at every corner of the (open) domain box and not 0 at
    all of them: an affine function is then > 0 inside the box. Otherwise run()
    falls back to the sampled figures of the problem (which respect its own
    constraints, e.g. triangle sides for the Ravi substitution).
    """
    if time.time() > deadline:
        return False
    used = sorted((s for s in syms.values() if expr.has(s)), key=str)
    if not used or len(used) != len(vs) or any(s not in subs for s in used):
        return False
    try:
        equations = [sp.Eq(s, subs[s]) for s in used]
        solutions = sp.solve(equations, vs, dict=True, simplify=False)
        if len(solutions) != 1 or any(v not in solutions[0] for v in vs):
            return False
        for parameter in used:
            reconstructed = sp.cancel(subs[parameter].subs(solutions[0]))
            if sp.simplify(reconstructed - parameter) != 0:
                return False
        bounds = []
        for name, sym in syms.items():
            if sym not in used:
                continue
            lo, hi = dom[name]
            bounds.append((sym, sp.Rational(str(lo)), sp.Rational(str(hi))))
        if len(bounds) != len(used):
            return False
        corners = list(itertools.product(*[(lo, hi) for _, lo, hi in bounds]))
        substitutions = [dict(zip(used, corner)) for corner in corners]
        for v in vs:
            if time.time() > deadline:
                return False
            inverse = sp.cancel(solutions[0][v])
            poly = sp.Poly(inverse, *used)
            if poly.total_degree() > 1 or any(not c.is_Rational for c in poly.coeffs()):
                return False
            # the box is open (its ends are never sampled), so a corner value of 0 is fine; the inverse
            # must not vanish at every corner (then it is 0 on the whole box)
            values = [sp.simplify(inverse.subs(corner)) for corner in substitutions]
            if any(not value.is_Rational or value < 0 for value in values) or all(value == 0 for value in values):
                return False
        return True
    except Exception:
        return False


def certify(cert, expr, syms, dom, deadline, rnd, good=None):
    """cert = {vars: [...], subs: {param: expression in vars}, expr?: same goal written in vars}.
    Proves expr >= 0 on the image of the substitution with all vars > 0."""
    vs = [sp.Symbol(str(v), positive=True) for v in cert.get("vars", [])]
    if not vs or len(vs) > 4: return {"cert_status": "bad", "cert_message": "give 1 to 4 positive variables"}
    venv = {str(v): v for v in vs}; venv.update({"sqrt": sp.sqrt, "Rational": sp.Rational})
    try:
        subs = {syms[k]: sp.sympify(v, locals=venv) for k, v in (cert.get("subs") or {}).items()}
    except Exception as e:
        return {"cert_status": "bad", "cert_message": "subs: %s" % e}
    g = expr.subs(subs)
    if any(s in g.free_symbols for s in syms.values()):
        return {"cert_status": "bad", "cert_message": "the substitution must replace every parameter used by the goal"}
    if cert.get("expr"):
        try: g2 = sp.sympify(cert["expr"], locals=venv)
        except Exception as e: return {"cert_status": "bad", "cert_message": "expr: %s" % e}
        # A rewritten goal is part of the proof, so sampled agreement is not
        # enough: require an exact symbolic identity before certifying it.
        difference = sp.cancel(sp.together(g - g2))
        if difference != 0 and _zero(difference, deadline) is not True:
            return {"cert_status": "mismatch", "cert_message": "the rewritten expression is not proven exactly equal to the substituted goal"}
        g = g2
    out_mult = None
    # simplify square roots of perfect squares (positive variables), then drop positive radical factors
    def _fact_roots(e):
        return e.replace(lambda q: q.is_Pow and q.exp.is_Rational and q.exp.q == 2,
                         lambda q: sp.Pow(sp.factor(q.base), q.exp))
    g = sp.together(sp.radsimp(_fact_roots(sp.together(_fact_roots(g)))))
    num, den = sp.fraction(g)
    dropped = []
    def _strip(e):
        keep = []
        for f in sp.Mul.make_args(sp.factor(e)):
            base, ex = (f.base, f.exp) if f.is_Pow else (f, 1)
            if (not sp.sympify(ex).is_integer) and base.is_positive:
                dropped.append(f); continue
            if f.is_number and f.is_positive and not f.is_Rational:
                dropped.append(f); continue
            keep.append(f)
        return sp.Mul(*keep)
    num, den = _strip(num), _strip(den)
    if dropped: out_mult = sp.Mul(*dropped)
    g = num / den
    num, den = sp.fraction(g)
    if not (num.is_polynomial(*vs) and den.is_polynomial(*vs)):
        return {"cert_status": "not_polynomial", "cert_message": "after the substitution the goal still has roots or other functions; choose variables that make it a rational expression"}
    # numerator and denominator must both be >= 0 (or both <= 0)
    out = {"cert_vars": [str(v) for v in vs], "cert_subs": {str(k): str(v) for k, v in subs.items()}}
    if out_mult is not None: out["cert_multiplier"] = sp.latex(out_mult)
    res = None
    for sgn in (1, -1):
        dn = _nonneg_coeffs(sgn * den, vs, deadline)
        if not dn:
            dn, _ = _buffalo(sp.expand(sgn * den), vs, deadline)
        if not dn: continue
        if _nonneg_coeffs(sgn * num, vs, deadline):
            res = "positive_coefficients"; break
        ok, n = _buffalo(sp.expand(sgn * num), vs, deadline)
        if ok: res = "buffalo_way"; out["cert_orderings"] = n; break
    if res is None:
        out.update(cert_status="failed", cert_message="neither all-positive coefficients nor the Buffalo Way settles the numerator")
        if time.time() > deadline: out["cert_message"] = "ran out of time"
        return out
    out.update(cert_status="proven", cert_method=res, cert_numerator=sp.latex(sp.factor(num)) if len(str(num)) < 600 else None)
    # numeric evidence that the substitution covers the whole parameter range (linear case)
    try:
        sol = sp.solve([sp.Eq(k, v) for k, v in subs.items()], vs, dict=True)
        if sol and len(subs) == len(vs):
            inv = {v: sp.lambdify(list(syms.values()), sol[0][v], "numpy") for v in vs}
            names = list(syms.keys()); miss = 0; seen = 0
            pool = list(good or [])[:300] or [_sample(dom, names, rnd) for _ in range(300)]
            for vals in pool:
                try:
                    xs = [float(inv[v](*vals)) for v in vs]
                except Exception: continue
                seen += 1
                if min(xs) <= 0: miss += 1
            out["cert_cover"] = {"samples": seen, "outside": miss}
    except Exception:
        pass
    out.setdefault("cert_cover", {"samples": 0, "outside": 0})
    out["cert_cover"]["covers_domain"] = _cert_covers_domain(expr, subs, syms, vs, dom, deadline)
    return out


def _symbolic_locus(point, syms, mover, fixed):
    """Implicit algebraic closure of a one-parameter rational locus by exact elimination.

    Other parameters must be fixed explicitly as exact integers/rationals/radicals.
    Floating-point fixed values are refused: a numerical fit must never be upgraded
    to an exact locus. The returned equations are checked by substitution into the
    original parametrisation.
    """
    if mover not in syms or not (_is_pt(point)):
        return None
    fixed = fixed or {}
    if set(fixed) != (set(syms) - {mover}):
        if set(syms) - {mover}:
            return None
    fixed_subs = {}
    for name, value in fixed.items():
        if name not in syms or name == mover or isinstance(value, (float, bool)):
            return None
        try:
            if isinstance(value, int):
                exact = sp.Integer(value)
            elif isinstance(value, str):
                exact = sp.sympify(value, locals={"sqrt": sp.sqrt, "Rational": sp.Rational, "pi": sp.pi})
            elif isinstance(value, sp.Basic):
                exact = value
            else:
                return None
            if exact.free_symbols or exact.has(sp.Float) or exact.is_real is False:
                return None
            fixed_subs[syms[name]] = exact
        except Exception:
            return None
    t = syms[mover]
    try:
        px, py = [sp.cancel(sp.sympify(c).subs(fixed_subs)) for c in point]
        if px.free_symbols - {t} or py.free_symbols - {t} or px.has(sp.Float) or py.has(sp.Float):
            return None
        nx, dx = sp.fraction(sp.together(px))
        ny, dy = sp.fraction(sp.together(py))
        for part in (nx, dx, ny, dy):
            sp.Poly(part, t)
        if dx == 0 or dy == 0:
            return None
        X, Y = sp.symbols("X Y")
        equations = [sp.expand(X * dx - nx), sp.expand(Y * dy - ny)]
        G = sp.groebner(equations, t, X, Y, order="lex")
        eliminated = []
        for poly in G.polys:
            expr = sp.factor(poly.as_expr())
            if expr.has(t) or expr.is_number:
                continue
            if sp.cancel(expr.subs({X: px, Y: py})) != 0:
                continue
            if expr not in eliminated:
                eliminated.append(expr)
        if not eliminated:
            return None
        eliminated.sort(key=lambda e: (sp.Poly(e, X, Y).total_degree(), len(str(e))))
        return {
            "status": "locus_exact",
            "curve": "algebraic",
            "equation": ", ".join(sp.latex(e) + " = 0" for e in eliminated),
            "equations": [sp.latex(e) + " = 0" for e in eliminated],
            "implicit_polynomials": [sp.sstr(e) for e in eliminated],
            "parameterisation": [sp.latex(px), sp.latex(py)],
            "fixed_parameters": {str(name): sp.latex(value) for name, value in fixed_subs.items()},
            "verification": {"method": "Groebner elimination (lex)", "exact_substitution": True,
                             "object": "Zariski closure of the rational parametrisation"},
        }
    except Exception:
        return None


def run(job):
    t0 = time.time()
    budget = float(job.get("seconds", 40))
    names = [str(n) for n in job.get("params", [])]
    syms = {n: sp.Symbol(n, real=True) for n in names}
    dom = {}
    for n in names:
        lo, hi = (job.get("domain") or {}).get(n, [-2, 2])
        dom[n] = (float(lo), float(hi))
    env = dict(HELPERS); env.update(syms)
    try:
        exec(job["model"], env)
    except Exception as e:
        return {"status": "bad_model", "message": "%s: %s" % (type(e).__name__, e)}
    kind = job.get("kind", "identity")
    try:
        expr = sp.sympify(eval(job["goal"], env))
    except Exception as e:
        return {"status": "bad_model", "message": "goal: %s: %s" % (type(e).__name__, e)}
    plist = [syms[n] for n in names]
    f = sp.lambdify(plist, expr, "mpmath") if False else sp.lambdify(plist, expr, "numpy")
    rnd = random.Random(7)
    # points for the figure
    pnames = [p for p in job.get("points", []) if p in env and _is_pt(env[p])]
    pfun = {p: sp.lambdify(plist, list(env[p]), "numpy") for p in pnames}
    def coords_at(vals):
        out = {}
        for p, g in pfun.items():
            try:
                x, y = g(*vals); x, y = complex(x), complex(y)
                if abs(x.imag) < 1e-9 and abs(y.imag) < 1e-9 and math.isfinite(x.real) and math.isfinite(y.real): out[p] = [x.real, y.real]
            except Exception: pass
        return out
    good, samples = [], []
    tries = 0
    target = 40 if kind in ("identity", "value") else 1500
    while len(samples) < target and tries < target * 4 and time.time() - t0 < budget * 0.4:
        tries += 1
        vals = _sample(dom, names, rnd)
        v = _num(f, vals)
        if v is not None and pnames and len(coords_at(vals)) < len(pnames): v = None
        if v is not None: samples.append(v); good.append(vals)
    if not samples:
        return {"status": "bad_model", "message": "The model gives no real value anywhere in the parameter ranges."}
    fig_vals = good[len(good) // 2]
    res = {"kind": kind, "params": names, "samples": len(samples), "coords": coords_at(fig_vals), "figure_params": dict(zip(names, [round(x, 4) for x in fig_vals]))}
    deadline = t0 + budget
    numeric_only = job.get("phase") == "numeric"
    arr = np.array(samples)
    if kind == "identity":
        scale_ = max(1.0, float(np.max(np.abs(arr))))
        bad = [i for i, v in enumerate(samples) if abs(v) > 1e-7 * scale_]
        if bad:
            res.update(status="false", message="The expression is not zero in the figure.", counterexample=dict(zip(names, [round(x, 6) for x in good[bad[0]]])), value=float(samples[bad[0]]))
            res["coords"] = coords_at(good[bad[0]])
        else:
            hp = _zero_highprec(expr, names, dom, rnd) if names else (True, 0)
            if hp: res["highprec"] = {"zero": bool(hp[0]), "max": float(hp[1])}
            if hp and not hp[0]:
                res.update(status="false", message="Not exactly zero: at 30-digit precision the value is %.3g." % hp[1])
            else:
                z = None if numeric_only else (_zero(expr, deadline) if names else True)
                res.update(status="proven" if z else "numeric", symbolic=bool(z))
    elif kind == "value":
        m = float(np.median(arr)); spread = float(np.max(arr) - np.min(arr))
        res.update(value_float=m)
        if spread > 1e-7 * max(1.0, abs(m)):
            res.update(status="not_constant", message="The value changes with the figure: it ranges from %.6g to %.6g." % (float(np.min(arr)), float(np.max(arr))), min=float(np.min(arr)), max=float(np.max(arr)))
        else:
            guess = sp.nsimplify(m, [sp.pi, sp.sqrt(2), sp.sqrt(3), sp.sqrt(5), sp.sqrt(6), sp.sqrt(7)], tolerance=1e-9, rational=False)
            if abs(float(guess) - m) > 1e-8 * max(1.0, abs(m)): guess = sp.nsimplify(m, tolerance=1e-10)
            res["value_exact"] = sp.latex(guess)
            hp = _zero_highprec(expr - guess, names, dom, rnd) if names else (True, 0)
            if hp: res["highprec"] = {"zero": bool(hp[0]), "max": float(hp[1])}
            if hp and not hp[0]:
                res.update(status="numeric", symbolic=False, message="The closed form matches to about 9 digits but not to 30; the exact value may differ.")
            else:
                z = None if numeric_only else (_zero(expr - guess, deadline) if names else True)
                res.update(status="proven" if z else "numeric", symbolic=bool(z))
    elif kind == "inequality":
        order = np.argsort(arr)
        best_v, best_x = float(arr[order[0]]), good[order[0]]
        for i in order[:6]:
            if time.time() > deadline: break
            x, v = _nelder_mead(lambda *a: (None if pnames and len(coords_at(list(a))) < len(pnames) else _num(f, a)), good[i], dom, names)
            if v < best_v: best_v, best_x = float(v), list(map(float, x))
        scale_ = max(1.0, float(np.max(np.abs(arr))))
        res["min"] = best_v
        res["argmin"] = dict(zip(names, [round(x, 6) for x in best_x]))
        res["coords"] = coords_at(best_x)
        res["figure_params"] = res["argmin"]
        if best_v < -1e-7 * scale_:
            res.update(status="false", message="Counterexample found: the expression is negative here.")
        else:
            res.update(status="holds_numerically", equality=abs(best_v) <= 1e-6 * scale_)
            if job.get("cert") and not numeric_only:
                from guard import timed
                c, _st = timed(certify, max(0.5, deadline - time.time()), job["cert"], expr, syms, dom, deadline, rnd, good)
                if c is None: c = {"cert_status": "timeout" if _st == "timeout" else "error", "cert_message": "the certificate check ran out of time" if _st == "timeout" else _st}
                cov = c.get("cert_cover") or {}
                # Covered: exactly (affine inverse, positive on the box), or at every sampled figure of the
                # problem. The figures follow the problem's own constraints, which a box can't express (the
                # Ravi substitution covers exactly the triangles, not the box of side lengths).
                if c.get("cert_status") == "proven" and not cov.get("covers_domain", False):
                    if cov.get("samples", 0) >= 20 and not cov.get("outside", 0):
                        cov["covers"] = "sampled"
                    else:
                        c["cert_status"] = "partial_cover"
                        c["cert_message"] = ("the certificate is valid, but %d of %d sampled figures are not covered by the substitution" % (cov["outside"], cov["samples"])
                                             if cov.get("outside") else "the inequality is proven on the substitution image, but it was not shown to cover the problem's figures")
                elif c.get("cert_status") == "proven":
                    cov["covers"] = "exact"
                res.update(c)
                if c.get("cert_status") == "proven": res["status"] = "proven"
    elif kind == "locus":
        mover = job.get("move") or names[0]
        pt = job.get("locus_point")
        if pt not in pfun: return {"status": "bad_model", "message": "locus_point must be one of the listed points"}
        if mover not in syms:
            return {"status": "bad_model", "message": "move must name a model parameter"}
        fixed_spec = job.get("locus_fixed") or {}
        fixed = dict(zip(names, fig_vals))
        lo, hi = dom[mover]
        pts = []
        for k in range(160):
            fixed[mover] = lo + (hi - lo) * (k + 0.5) / 160
            c = coords_at([fixed[n] for n in names]).get(pt)
            if c: pts.append(c)
        if len(pts) < 12: return {"status": "bad_model", "message": "Too few positions of the moving point."}
        X = np.array(pts)
        x, y = X[:, 0], X[:, 1]
        res["coords"] = coords_at([fixed[n] for n in names])
        res["trace"] = [[round(a, 5), round(b, 5)] for a, b in pts[::4]]
        A = np.stack([x * x, x * y, y * y, x, y, np.ones_like(x)], axis=1)
        L = np.stack([x, y, np.ones_like(x)], axis=1)
        sv = np.linalg.svd(L / np.linalg.norm(L, axis=0).max(), compute_uv=False)
        if sv[-1] / sv[0] < 1e-9:
            _, _, vt = np.linalg.svd(L); c = vt[-1]
            res.update(status="locus", curve="line", equation="%.6g x + %.6g y + %.6g = 0" % tuple(c / np.max(np.abs(c))))
        else:
            _, s, vt = np.linalg.svd(A)
            c = vt[-1]; c = c / np.max(np.abs(c))
            if s[-1] / s[0] < 1e-8:
                a, b, cc = c[0], c[1], c[2]
                kindc = "circle" if abs(b) < 1e-6 and abs(a - cc) < 1e-6 else ("ellipse" if b * b - 4 * a * cc < 0 else "parabola" if abs(b * b - 4 * a * cc) < 1e-6 else "hyperbola")
                out = {"status": "locus", "curve": kindc, "equation": "%.6g x² + %.6g xy + %.6g y² + %.6g x + %.6g y + %.6g = 0" % tuple(c)}
                if kindc == "circle":
                    cx, cy = -c[3] / (2 * a), -c[4] / (2 * a)
                    out["center"] = [cx, cy]; out["radius"] = math.sqrt(max(cx * cx + cy * cy - c[5] / a, 0))
                res.update(out)
            else:
                res.update(status="locus", curve="other", equation="not a line or conic")
        # Review of #94: the exact implicit equation is ADDED to the numeric result (the page reads status "locus",
        # curve, centre, radius and the trace), within a short time limit so a hard elimination never delays it.
        if len(names) == 1 or (isinstance(fixed_spec, dict) and set(fixed_spec) == (set(names) - {mover})):
            from guard import attempt
            exact_locus = attempt(_symbolic_locus, min(3.0, max(0.2, deadline - time.time())), None,
                                  env[pt], syms, mover, fixed_spec)
            if exact_locus:
                res["exact_equation"] = exact_locus["equation"]
                res["exact_equations"] = exact_locus["equations"]
                res["verification"] = exact_locus["verification"]
                res["parameter_range"] = (job.get("domain") or {}).get(mover)
                # the exact equation also settles the kind of curve (the numeric fit called y = x^2 an ellipse)
                try:
                    Xs, Ys = sp.symbols("X Y")
                    Pc = sp.Poly(sp.sympify(exact_locus["implicit_polynomials"][0]), Xs, Ys)
                    if Pc.total_degree() == 1:
                        res["curve"] = "line"; res.pop("center", None); res.pop("radius", None)
                    elif Pc.total_degree() == 2:
                        A, B, C = Pc.coeff_monomial(Xs**2), Pc.coeff_monomial(Xs*Ys), Pc.coeff_monomial(Ys**2)
                        D, E, F = Pc.coeff_monomial(Xs), Pc.coeff_monomial(Ys), Pc.coeff_monomial(1)
                        disc = B * B - 4 * A * C
                        if B == 0 and A == C and A != 0:
                            r2 = (D * D + E * E) / (4 * A * A) - F / A
                            if r2 > 0:
                                res["curve"] = "circle"; res["center"] = [float(-D / (2 * A)), float(-E / (2 * A))]; res["radius"] = float(sp.sqrt(r2))
                        else:
                            res["curve"] = "ellipse" if disc < 0 else "parabola" if disc == 0 else "hyperbola"
                            res.pop("center", None); res.pop("radius", None)
                except Exception:
                    pass
    else:
        return {"status": "bad_model", "message": "unknown kind " + kind}
    res["seconds"] = round(time.time() - t0, 2)
    return res

def run_bash(job):
    import bash_engine
    return bash_engine.run_bash(job)

def run_json(s):
    from guard import budget, Deadline
    try:
        job = json.loads(s)
        import guard as _g
        _g.OFF[0] = bool(job.get("_noguard"))
        limit = float(job.get("seconds") or 40) + 8
        with budget(limit):
            if job.get("mode") == "bash": out = run_bash(job)
            elif job.get("mode") == "solve":
                import solver
                out = solver.run_solve(job)
            elif job.get("mode") == "routine":
                import routine
                out = routine.run(job)
            elif job.get("mode") == "variants":
                import variants
                out = variants.run(job)
            else: out = run(job)
    except Deadline:
        out = {"status": "timeout", "message": "stopped at the time limit"}
    except Exception as e:
        out = {"status": "error", "message": "%s: %s" % (type(e).__name__, e)}
    def clean(o):
        if isinstance(o, dict): return {k: clean(v) for k, v in o.items()}
        if isinstance(o, (list, tuple)): return [clean(v) for v in o]
        if isinstance(o, (np.floating,)): return float(o)
        if isinstance(o, (np.integer,)): return int(o)
        if isinstance(o, (np.bool_,)): return bool(o)
        return o
    return json.dumps(clean(out))
