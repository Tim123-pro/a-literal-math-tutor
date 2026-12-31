"""Portfolio solver for high-school and olympiad algebra, run in the browser (Pyodide, SymPy 1.13, mpmath, numpy).

Claude translates each part of a problem into a small task (kind, variables, domain, givens, goal). For every
task several methods run in order, cheapest first, each with its own hard time limit (guard.py), so a slow
method only loses its slice of the time:

  1. numeric:  high-precision numeric search (multistart Newton, sign scans, local minimisation, brute force)
               — always answers within a few seconds;
  2. exact:    SymPy / Sturm / resultants / Gröbner / certificates, run only inside their budget;
  3. recognise: numeric values turned into exact numbers (rationals, square roots, minimal polynomials via
               PSLQ/findpoly), then checked back in the ORIGINAL problem.

Every answer carries how sure it is: exact+checked, numeric (evidence), or nothing. What the engine can't
settle is reported as such, so Claude fills the gap (and the geometry engines can hand parts here).
"""
import json, math, random, time
import sympy as sp
import mpmath
from sympy.parsing.sympy_parser import parse_expr, standard_transformations, convert_xor
from guard import budget, attempt, timed, left, Deadline

TRANS = standard_transformations + (convert_xor,)
REL_OPS = ["<=", ">=", "!=", "==", "<", ">", "="]
DPS = 40

# ---------------------------------------------------------------- parsing
class BadInput(Exception):
    pass

def _symbols(task):
    dom = (task.get("domain") or "real").lower()
    syms = {}
    for raw in task.get("vars") or []:
        name, _, d = str(raw).partition(":")
        name = name.strip(); d = (d.strip().lower() or dom)
        if not name: continue
        kw = {"real": True}
        if d in ("positive", "pos"): kw = {"positive": True}
        elif d in ("nonnegative", "nonneg"): kw = {"nonnegative": True}
        elif d in ("integer", "int", "z"): kw = {"integer": True}
        elif d in ("natural", "n", "positive_integer"): kw = {"integer": True, "positive": True}
        elif d in ("nonnegative_integer",): kw = {"integer": True, "nonnegative": True}
        elif d in ("complex", "c"): kw = {}
        syms[name] = sp.Symbol(name, **kw)
    return syms

def _locals(syms):
    loc = {"ln": sp.log, "abs": sp.Abs, "Abs": sp.Abs, "sqrt": sp.sqrt, "cbrt": lambda x: sp.real_root(x, 3),
           "root": lambda x, n: sp.real_root(x, n), "pi": sp.pi, "e": sp.E, "E": sp.E, "I": sp.I,
           "floor": sp.floor, "ceil": sp.ceiling, "ceiling": sp.ceiling, "Mod": sp.Mod, "mod": sp.Mod,
           "gcd": sp.gcd, "lcm": sp.lcm, "binomial": sp.binomial, "C": sp.binomial, "factorial": sp.factorial,
           "f": sp.Function("f"), "g": sp.Function("g"), "h": sp.Function("h"),
           "Sum": sp.Sum, "Product": sp.Product, "oo": sp.oo, "inf": sp.oo,
           "sin": sp.sin, "cos": sp.cos, "tan": sp.tan, "cot": sp.cot, "asin": sp.asin, "acos": sp.acos, "atan": sp.atan,
           "log": sp.log, "exp": sp.exp, "Max": sp.Max, "Min": sp.Min, "max": sp.Max, "min": sp.Min, "sign": sp.sign}
    loc.update(syms)
    return loc

def _split_rel(s):
    depth = 0
    for i, ch in enumerate(s):
        if ch in "([{": depth += 1
        elif ch in ")]}": depth -= 1
        elif depth == 0:
            for op in REL_OPS:
                if s.startswith(op, i):
                    if op == "=" and i > 0 and s[i - 1] in "<>!=": continue
                    if op in ("<", ">") and s.startswith(op + "=", i): continue
                    return s[:i], ("==" if op == "=" else op), s[i + len(op):]
    return s, None, None

def _expr(s, loc):
    s = str(s).strip().replace("−", "-").replace("·", "*").replace("×", "*").replace("√", "sqrt")
    if not s: raise BadInput("empty expression")
    try:
        return parse_expr(s, local_dict=loc, transformations=TRANS, evaluate=True)
    except Exception as e:
        raise BadInput("can't read '%s': %s" % (s[:80], str(e)[:80]))

def _rel(s, loc):
    """'lhs op rhs' -> (lhs - rhs, op).  A bare expression means expr == 0."""
    a, op, b = _split_rel(str(s))
    if op is None: return _expr(a, loc), "=="
    return sp.sympify(_expr(a, loc) - _expr(b, loc)), op

# ---------------------------------------------------------------- numeric helpers
def _mp(x):
    return mpmath.mpf(x) if not isinstance(x, mpmath.mpf) else x

def _evalf(expr, subs, dps=30):
    """Real value of expr at subs (dict Symbol->number) with dps digits, or None."""
    try:
        v = sp.N(expr.subs(subs), dps) if subs else sp.N(expr, dps)
        if v.has(sp.zoo, sp.nan, sp.oo, -sp.oo): return None
        c = complex(v)
        if abs(c.imag) > 1e-12 * max(1.0, abs(c.real)): return None
        return c.real if math.isfinite(c.real) else None
    except Exception:
        return None

import cmath
_CMATH = {k: getattr(cmath, k) for k in ("sqrt", "log", "log10", "exp", "sin", "cos", "tan", "asin", "acos", "atan",
                                          "sinh", "cosh", "tanh", "asinh", "acosh", "atanh", "pi", "e")}
_CMATH.update({"Abs": abs, "sign": lambda x: (complex(x).real > 0) - (complex(x).real < 0)})

def _lam(expr, syms):
    """Fast float function (math) returning nan where expr isn't real. Outside the real domain (sqrt or log of a
    negative, acos(2)…) math raises; the same expression in complex arithmetic (cmath) then decides in microseconds
    whether the value is real, instead of a SymPy evaluation per point (≈1000× slower, seconds per sign chart)."""
    try:
        f = sp.lambdify(syms, expr, modules=["math", {"Abs": abs, "sign": lambda x: (x > 0) - (x < 0)}])
    except Exception:
        f = None
    fcs = []                      # the complex version, compiled on first need (most expressions never need it)
    def fc_get():
        if not fcs:
            try:
                fcs.append(sp.lambdify(syms, expr, modules=[_CMATH, "math"]))
            except Exception:
                fcs.append(None)
        return fcs[0]
    def real_or_nan(v):
        v = complex(v)
        if abs(v.imag) > 1e-9 * max(1.0, abs(v.real)) or not math.isfinite(v.real): return float("nan")
        return v.real
    def F(*a):
        try:
            if f is None: raise ValueError
            return real_or_nan(f(*a))
        except ZeroDivisionError:
            return float("nan")
        except Exception:
            pass
        fc = fc_get()
        if fc is not None:
            try:
                return real_or_nan(fc(*a))
            except ZeroDivisionError:
                return float("nan")
            except Exception:
                pass
        try:
            c = complex(sp.N(expr.subs(dict(zip(syms, a))), 15))
            return c.real if abs(c.imag) < 1e-9 * max(1.0, abs(c.real)) else float("nan")
        except Exception:
            return float("nan")
    return F

def _ranges(task, syms):
    rng = task.get("range") or {}
    out = {}
    for n, s in syms.items():
        r = rng.get(n) if isinstance(rng, dict) else None
        if r and len(r) == 2:
            out[s] = (float(r[0]), float(r[1]))
        elif s.is_positive:
            out[s] = (1e-3, 12.0)
        elif s.is_nonnegative:
            out[s] = (0.0, 12.0)
        else:
            out[s] = (-15.0, 15.0)
    return out

def _sample_point(syms, rngs, rnd):
    p = []
    for s in syms:
        lo, hi = rngs[s]
        if rnd.random() < 0.25 and lo >= 0 and hi > 1:      # log-uniform part for positive ranges
            p.append(math.exp(rnd.uniform(math.log(max(lo, 1e-3)), math.log(hi))))
        else:
            p.append(rnd.uniform(lo, hi))
    return p

def _constraints_ok(cons, subs, tol=1e-9):
    for e, op in cons:
        v = _evalf(e, subs, 20)
        if v is None: return False
        if op == ">=" and v < -tol: return False
        if op == ">" and v <= tol * 0: return False if v <= 0 else True
        if op == "<=" and v > tol: return False
        if op == "<" and v >= 0: return False
        if op == "==" and abs(v) > 1e-7: return False
        if op == "!=" and abs(v) < 1e-9: return False
    return True

# ---------------------------------------------------------------- exact recognition
SURDS = [sp.sqrt(2), sp.sqrt(3), sp.sqrt(5), sp.sqrt(6), sp.sqrt(7), sp.pi]

def denest(e):
    """sqrt(a + b*sqrt(c)) = sqrt((a+d)/2) + sign(b)*sqrt((a-d)/2) when a^2 - b^2 c = d^2 (SymPy 1.12 misses many)."""
    def rep_(q):
        if not (isinstance(q, sp.Pow) and q.exp == sp.Rational(1, 2)): return q
        a, rest = q.base.as_coeff_Add()
        if not a.is_Rational: return q
        b, r = rest.as_coeff_Mul()
        if not (b.is_Rational and isinstance(r, sp.Pow) and r.exp == sp.Rational(1, 2) and r.base.is_Rational): return q
        c = r.base
        D = a ** 2 - b ** 2 * c
        if D < 0: return q
        d = sp.sqrt(D)
        if not d.is_Rational or a + d < 0 or a - d < 0: return q
        return sp.sqrt((a + d) / 2) + sp.sign(b) * sp.sqrt((a - d) / 2)
    try:
        return sp.expand(e.replace(lambda q: isinstance(q, sp.Pow) and q.exp == sp.Rational(1, 2), rep_))
    except Exception:
        return e

def recognise(x, maxdeg=4, maxcoeff=2000, tol=None):
    """Exact candidates for the real number x (mpf, ~40 digits): rational, quadratic surd, small algebraic,
    simple pi multiples. Returns a SymPy number or None. Candidates must still be checked by the caller."""
    x = _mp(x)
    if not mpmath.isfinite(x): return None
    lowprec = tol is not None and tol > 1e-20
    tol = tol or mpmath.mpf(10) ** (-28)
    if abs(x) < tol: return sp.Integer(0)
    qmax = 1000 if lowprec else 10 ** 6
    # rational (continued fractions)
    fr = sp.Rational(str(mpmath.nstr(x, 35))).limit_denominator(qmax)
    if abs(sp.N(fr, DPS) - sp.Float(x, DPS)) < tol * (1 + abs(x)) and abs(fr.p) <= 10 ** 9:
        return fr
    if lowprec: maxdeg, maxcoeff = min(maxdeg, 2), 200
    # minimal polynomial of small degree, then the matching radical root
    for deg in range(2, maxdeg + 1):
        try:
            cs = mpmath.findpoly(x, deg, maxcoeff=maxcoeff, tol=tol) if lowprec else mpmath.findpoly(x, deg, maxcoeff=maxcoeff)
        except Exception:
            cs = None
        if not cs: continue
        t = sp.Symbol("t")
        poly = sp.Poly([sp.Integer(c) for c in cs], t)
        best = None
        for fac, _m in sp.factor_list(poly.as_expr())[1]:
            fp = sp.Poly(fac, t)
            if fp.degree() < 1: continue
            if fp.degree() > 2 and best is None:
                # cubic/quartic: radicals are ugly; keep a CRootOf only if nothing nicer
                pass
            try:
                rts = sp.roots(fp, multiple=True) if fp.degree() <= 2 else sp.Poly(fp).all_roots()
            except Exception:
                continue
            for r in rts:
                rv = _evalf(r, {}, DPS)
                if rv is not None and abs(rv - float(x)) < 1e-7 and abs(sp.N(r, DPS) - sp.Float(x, DPS)) < (tol * 10 if lowprec else 1e-25):
                    best = r
                    break
            if best is not None: break
        if best is not None:
            return sp.nsimplify(best) if best.is_number and not isinstance(best, sp.CRootOf) else best
    # simple constants
    try:
        if not lowprec:
            g = sp.nsimplify(sp.Float(x, DPS), SURDS, tolerance=mpmath.mpf(10) ** (-25))
            if g.is_number and sp.count_ops(g) < 25 and not (g.is_Rational and g.q > 10 ** 6) and abs(sp.N(g, DPS) - sp.Float(x, DPS)) < 1e-25: return g
    except Exception:
        pass
    return None

def _is_zero_exact(expr, seconds=3.0):
    """True when expr is exactly 0 (cheap SymPy first, heavier only within the budget); None if unknown."""
    def go():
        e = sp.sympify(expr)
        if e == 0: return True
        c = sp.cancel(sp.together(e))
        if c == 0: return True
        if sp.count_ops(c) < 200:
            if sp.nsimplify(sp.simplify(c)) == 0: return True
            if e.has(sp.sqrt) or any(isinstance(a, sp.Pow) and not a.exp.is_Integer for a in e.atoms(sp.Pow)):
                if sp.radsimp(sp.sqrtdenest(c)) == 0: return True
        try:
            mp = sp.minimal_polynomial(c, sp.Symbol("t"))
            if sp.Poly(mp).degree() == 1 and sp.Poly(mp).TC() == 0: return True
        except Exception:
            pass
        return None
    return attempt(go, seconds, None)

def _check_value(expr, subs, dps=50):
    """|expr(subs)| at dps digits, or None."""
    v = _evalf(expr, subs, dps)
    return None if v is None else abs(v)

# ---------------------------------------------------------------- results
class Result:
    def __init__(self, task):
        self.task = task
        self.out = {"id": task.get("id"), "part": task.get("part", ""), "kind": task.get("kind"), "status": "unknown",
                    "methods": [], "notes": []}
    def method(self, name, status, t0, info=""):
        self.out["methods"].append({"name": name, "status": status, "seconds": round(time.perf_counter() - t0, 2), "info": str(info)[:200]})
    def set(self, **kw):
        self.out.update(kw)
    def note(self, s):
        self.out["notes"].append(s)

def _latex(x):
    try:
        if isinstance(x, sp.CRootOf):
            # SymPy prints \operatorname{CRootOf}{(…, 2)}: say what it is instead
            v = complex(sp.N(x, 15))
            num = ("%.10g" % v.real) if abs(v.imag) < 1e-12 else sp.latex(sp.N(x, 10))
            return "%s \\ \\left(\\text{root of } %s = 0\\right)" % (num, sp.latex(x.expr))
        return sp.latex(x)
    except Exception: return str(x)

# ================================================================ EQUATIONS
def _poly_num(e, syms):
    """Numerator polynomial of e after clearing denominators, or None if e isn't rational."""
    try:
        n, d = sp.fraction(sp.together(e))
        if all(sp.Poly(n, *syms).is_polynomial if True else False for _ in [0]):
            return sp.Poly(n, *syms), d
    except Exception:
        return None
    return None

def _valid_solution(eqs, cons, subs, dps=40, tol=1e-25):
    """Check a candidate in the ORIGINAL equations (catches extraneous roots from squaring / denominators)."""
    for e in eqs:
        v = _evalf(e, subs, dps)
        if v is None or abs(v) > tol: return False
    return _constraints_ok(cons, subs)

def _numeric_roots_1d(e, s, lo, hi, deadline, n=1200):
    """All real roots of e(s)=0 on [lo, hi] found by a sign scan plus minima of |e| (double roots)."""
    F = _lam(e, [s])
    xs = [lo + (hi - lo) * i / n for i in range(n + 1)]
    ys = [F(x) for x in xs]
    cands = []
    for i in range(n):
        if time.perf_counter() > deadline: break
        a, b, fa, fb = xs[i], xs[i + 1], ys[i], ys[i + 1]
        if not (math.isfinite(fa) and math.isfinite(fb)): continue
        if fa == 0: cands.append(a)
        if fa * fb < 0: cands.append((a + b) / 2)
        if i > 0 and math.isfinite(ys[i - 1]):
            if abs(fa) < abs(ys[i - 1]) and abs(fa) < abs(fb) and abs(fa) < 1e-2 * (1 + abs(ys[i - 1]) + abs(fb)):
                cands.append(a)
    roots = []
    for c in cands:
        if time.perf_counter() > deadline: break
        try:
            mpmath.mp.dps = DPS
            f = lambda t: sp.N(e.subs(s, t), DPS)
            r = mpmath.findroot(lambda t: mpmath.mpf(str(f(sp.Float(t, DPS)))), mpmath.mpf(c), tol=mpmath.mpf(10) ** (-30), maxsteps=60)
        except Exception:
            # double roots: minimise |e| instead
            try:
                r = mpmath.findroot(lambda t: mpmath.diff(lambda u: mpmath.mpf(str(sp.N(e.subs(s, sp.Float(u, DPS)), DPS))), t), mpmath.mpf(c), maxsteps=40)
            except Exception:
                continue
        try:
            r = mpmath.mpf(r)
        except Exception:
            continue
        if not (lo - 1e-9 <= r <= hi + 1e-9): continue
        if all(abs(r - q) > 1e-12 * (1 + abs(q)) for q in roots):
            roots.append(r)
    return sorted(roots)

def _newton_multi(eqs, syms, rngs, cons, deadline, rnd, starts=300):
    """Real solutions of a square-ish system by multistart Newton (numpy), polished with mpmath."""
    import numpy as np
    k = len(syms)
    Fs = [_lam(e, syms) for e in eqs]
    J = [[_lam(sp.diff(e, s), syms) for s in syms] for e in eqs]
    found = []
    for it in range(starts):
        if time.perf_counter() > deadline: break
        x = np.array(_sample_point(syms, rngs, rnd), dtype=float)
        ok = False
        for _ in range(60):
            fv = np.array([f(*x) for f in Fs]);
            if not np.all(np.isfinite(fv)): break
            if np.max(np.abs(fv)) < 1e-12: ok = True; break
            Jm = np.array([[j(*x) for j in row] for row in J])
            if not np.all(np.isfinite(Jm)): break
            try:
                dx = np.linalg.lstsq(Jm, -fv, rcond=None)[0]
            except Exception:
                break
            x = x + dx
            if np.max(np.abs(x)) > 1e8: break
        if not ok: continue
        subs = dict(zip(syms, [sp.Float(v, 20) for v in x]))
        if any(all(abs(float(subs[s]) - float(q[s])) < 1e-7 * (1 + abs(float(q[s]))) for s in syms) for q in found): continue
        # polish with mpmath
        try:
            mpmath.mp.dps = DPS
            fl = [sp.lambdify(syms, e, "mpmath") for e in eqs]
            if len(eqs) == k:
                r = mpmath.findroot(fl if k > 1 else fl[0], [mpmath.mpf(v) for v in x] if k > 1 else mpmath.mpf(x[0]), tol=mpmath.mpf(10) ** (-30), maxsteps=50)
                vals = [mpmath.mpf(r[i]) for i in range(k)] if k > 1 else [mpmath.mpf(r)]
            else:
                vals = [mpmath.mpf(v) for v in x]
        except Exception:
            vals = [mpmath.mpf(v) for v in x]
        cand = dict(zip(syms, [sp.Float(v, DPS) for v in vals]))
        if not _constraints_ok(cons, cand): continue
        if all(abs(_evalf(e, cand, 30) or 1) < 1e-15 for e in eqs):
            found.append(cand)
    return found

def solve_equation(task, R, budget_s):
    syms_d = _symbols(task); syms = list(syms_d.values()); loc = _locals(syms_d)
    eqs, cons = [], []
    for s in (task.get("equations") or ([task["goal"]] if task.get("goal") else [])):
        e, op = _rel(s, loc)
        if op == "==": eqs.append(e)
        else: cons.append((e, op))
    for g in task.get("given") or []:
        e, op = _rel(g, loc)
        cons.append((e, op)) if op != "==" else eqs.append(e)
    if not eqs: raise BadInput("no equation found")
    if not syms: syms = sorted(set().union(*[e.free_symbols for e in eqs]), key=str)
    dom = (task.get("domain") or "real").lower()
    if all(s.is_integer for s in syms) or dom in ("integer", "natural"):
        return solve_integer(task, R, budget_s, eqs, cons, syms)
    rngs = _ranges(task, syms_d)
    rnd = random.Random(7)
    t_end = time.perf_counter() + budget_s
    exact_sols, exact_complete = None, False
    numeric = []

    # --- exact 1: univariate rational -> polynomial numerator, Sturm-certified complete root set
    if len(syms) == 1 and len(eqs) == 1:
        s = syms[0]; e = eqs[0]
        t0 = time.perf_counter()
        def exact1():
            n, d = sp.fraction(sp.together(e))
            P = sp.Poly(n, s)              # fails for non-polynomial (radicals, abs, trig)
            out = []
            for r in sp.Poly(P).real_roots() if dom != "complex" else sp.Poly(P).all_roots():
                r2 = r
                if isinstance(r, sp.CRootOf) and sp.Poly(P).degree() <= 4:
                    pass
                out.append(r2)
            # nicer radicals for low degree factors
            nice = []
            for fac, _m in sp.factor_list(P.as_expr())[1]:
                fp = sp.Poly(fac, s)
                if fp.degree() <= 2 or (fp.degree() <= 4 and fp.length() <= 3):
                    rr = sp.roots(fp, filter=None if dom == "complex" else "R", multiple=True)
                    if len(rr) == (fp.degree() if dom == "complex" else len([q for q in fp.real_roots()])):
                        nice += rr; continue
                if fp.degree() == 3 and dom != "complex" and len(fp.real_roots()) == 3:
                    tr = _cubic_trig(fp, s)
                    if tr: nice += tr; continue
                nice += list(fp.real_roots() if dom != "complex" else fp.all_roots())
            sols = []
            for r in nice:
                subs = {s: r}
                if _evalf(d, subs, 30) in (None, 0.0) or (abs(_evalf(d, subs, 30) or 0) < 1e-25): continue
                if not _constraints_ok(cons, subs): continue
                if r not in sols: sols.append(r)
            return sols
        v, st = timed(exact1, min(budget_s * 0.4, 6))
        if st.startswith("error") and ("generator" in st or "polynomial" in st.lower()): st = "not applicable (not a polynomial equation)"
        R.method("exact polynomial roots (Sturm, complete)", "ok" if v is not None else st, t0, "" if v is None else str(len(v)) + " root(s)")
        if v is not None:
            exact_sols, exact_complete = [{s: r} for r in v], True

    # --- numeric: always (gives evidence and catches what exact methods miss)
    t0 = time.perf_counter()
    def numeric_run():
        if len(syms) == 1 and len(eqs) == 1:
            s = syms[0]; lo, hi = rngs[s]
            lo2, hi2 = (lo, hi) if task.get("range") else (min(lo, -60.0) if not s.is_nonnegative else lo, max(hi, 60.0))
            rts = _numeric_roots_1d(eqs[0], s, lo2, hi2, time.perf_counter() + max(1.0, min(left(), budget_s * 0.35)))
            return [{s: sp.Float(r, DPS)} for r in rts if _valid_solution(eqs, cons, {s: sp.Float(r, DPS)}, 30, 1e-15)]
        return _newton_multi(eqs, syms, rngs, cons, time.perf_counter() + max(1.0, budget_s * 0.35), rnd)
    v, st = timed(numeric_run, max(1.5, budget_s * 0.4))
    numeric = v or []
    R.method("numeric search", "ok" if v is not None else st, t0, "%d solution(s) found" % len(numeric))

    # --- exact 2: SymPy solve (systems, radicals, abs) inside a budget
    if exact_sols is None and time.perf_counter() < t_end - 0.5:
        t0 = time.perf_counter()
        def exact2():
            res = sp.solve(eqs if len(eqs) > 1 else eqs[0], syms, dict=True, check=False)
            out = []
            for d in res:
                if any(not val.is_real for val in d.values()) and dom != "complex":
                    if any(_evalf(val, {}, 30) is None for val in d.values()): continue
                if not _valid_solution(eqs, cons, d, 40, 1e-20): continue
                out.append(d)
            return out
        v, st = timed(exact2, min(6.0, max(1.0, t_end - time.perf_counter())))
        R.method("SymPy solve (checked in the original equations)", "ok" if v is not None else st, t0, "" if v is None else str(len(v)) + " solution(s)")
        if v is not None and dom != "complex" and any(val.has(sp.I) for d in v for val in d.values()):
            # real roots in Cardano form (with i): rewrite them as real expressions
            t0 = time.perf_counter()
            v2 = attempt(_realify, min(4.0, max(0.5, t_end - time.perf_counter())), None, v, eqs, cons, syms)
            R.method("real form of roots written with i (eliminant, then Viète/trig or root isolation)", "ok" if v2 is not None else "not finished", t0)
            if v2 is not None: v = v2
        if v is not None:
            exact_sols = v
            # complete only if it agrees with the numeric search
            exact_complete = len(v) >= len(numeric)

    # --- exact 3: Gröbner basis for polynomial systems
    if exact_sols is None and len(eqs) > 1 and time.perf_counter() < t_end - 0.5:
        t0 = time.perf_counter()
        def gb():
            nums = [sp.fraction(sp.together(e))[0] for e in eqs]
            G = sp.groebner(nums, *syms, order="lex")
            return sp.solve(list(G), syms, dict=True, check=False)
        v, st = timed(gb, min(6.0, max(1.0, t_end - time.perf_counter())))
        R.method("Gröbner basis (lex)", "ok" if v is not None else st, t0)
        if v is not None:
            v = [d for d in v if _valid_solution(eqs, cons, d, 40, 1e-20) and (dom == "complex" or all(_evalf(x, {}, 30) is not None for x in d.values()))]
            exact_sols, exact_complete = v, True

    if exact_sols is not None and not exact_sols and numeric:
        R.note("the exact method returned no solution but the numeric search found %d; using the numeric results" % len(numeric))
        exact_sols = None
    # --- recognise numeric solutions exactly when no exact method finished
    recog = []
    if exact_sols is None and numeric:
        t0 = time.perf_counter()
        def rec():
            out = []
            for d in numeric:
                ex = {}
                for s in syms:
                    r = recognise(mpmath.mpf(str(d[s])))
                    if r is None: return out
                    ex[s] = r
                if _valid_solution(eqs, cons, ex, 50, 1e-35): out.append(ex)
            return out
        recog = attempt(rec, min(4.0, max(1.0, t_end - time.perf_counter())), []) or []
        R.method("exact recognition of numeric roots (checked to 50 digits)", "ok", t0, "%d of %d recognised" % (len(recog), len(numeric)))

    def fmt(d):
        return {str(s): {"latex": _latex(d[s]), "approx": _real_part(d[s], 15) if dom != "complex" else str(sp.N(d[s], 12))} for s in syms if s in d}

    if exact_sols is not None:
        # cross-check: numeric solutions not covered by the exact list mean the exact list is incomplete
        missing = [d for d in numeric if not any(all(abs(_real_part(e[s]) - float(d[s])) < 1e-6 * (1 + abs(float(d[s]))) for s in syms if s in e) for e in exact_sols)]
        if missing:
            exact_complete = False
            R.note("the numeric search found %d solution(s) the exact method missed" % len(missing))
        R.set(status="solved_exact" if exact_complete else "partial",
              solutions=[fmt(d) for d in exact_sols], extra_numeric=[fmt(d) for d in missing], complete=exact_complete,
              answer_latex=_sol_latex(exact_sols, syms))
    elif recog and len(recog) == len(numeric):
        R.set(status="solved_recognised", solutions=[fmt(d) for d in recog], complete=False,
              answer_latex=_sol_latex(recog, syms),
              evidence="exact values recognised from 40-digit numerics and checked to 50 digits in the original equation; completeness from a numeric search on %s" % ", ".join("%s∈[%g,%g]" % (s, *rngs[s]) for s in syms))
    elif numeric:
        R.set(status="solved_numeric", solutions=[fmt(d) for d in numeric], complete=False,
              answer_latex=_sol_latex(numeric, syms, approx=True))
    else:
        R.set(status="no_real_solution_found", solutions=[], complete=False,
              evidence="no solution found numerically on " + ", ".join("%s∈[%g,%g]" % (s, *rngs[s]) for s in syms))
    _check_claim(task, R, syms, eqs, cons, loc)

def _real_part(v, dps=20):
    """Float value of a real number SymPy may write with i (Cardano form): float(re(v)) can't, as re(...) stays
    unevaluated and N leaves a tiny imaginary part."""
    return complex(sp.N(v, dps)).real

def _realify(sols, eqs, cons, syms):
    """Solutions of a real polynomial problem whose values SymPy wrote with i (casus irreducibilis) rewritten as
    real numbers: eliminate down to one variable (lex Gröbner basis), factor, and take each root in the nicest
    exact real form (radicals up to degree 2, Viète's cosine form for a cubic with three real roots, otherwise an
    isolated root). Each value is matched to its root numerically and the rewritten solution is checked again in
    the original equations; anything that doesn't match is left as it was."""
    nums = [sp.fraction(sp.together(e))[0] for e in eqs]
    cand = {}
    for s in syms:
        if not any(s in d and d[s].has(sp.I) for d in sols): continue
        others = [q for q in syms if q != s]
        G = sp.groebner(nums, *(others + [s]), order="lex") if others else [nums[0]]
        uni = [g for g in (G.exprs if hasattr(G, "exprs") else G) if g.free_symbols <= {s} and g.has(s)]
        if not uni: continue
        vals = []
        for fac, _m in sp.factor_list(uni[-1], s)[1]:
            fp = sp.Poly(fac, s)
            if fp.degree() < 1: continue
            if fp.degree() <= 2: rts = sp.roots(fp, filter="R", multiple=True)
            elif fp.degree() == 3 and len(fp.real_roots()) == 3: rts = _cubic_trig(fp, s) or fp.real_roots()
            else: rts = fp.real_roots()
            vals += [(r, _real_part(r, 30)) for r in rts]
        cand[s] = vals
    out = []
    for d in sols:
        d2 = dict(d)
        for s, vals in cand.items():
            if s in d and d[s].has(sp.I):
                x0 = _real_part(d[s], 30)
                hit = [r for r, rv in vals if abs(rv - x0) < 1e-15 * (1 + abs(x0))]
                if hit: d2[s] = hit[0]
        out.append(d2 if d2 != d and _valid_solution(eqs, cons, d2, 40, 1e-20) else d)
    return out

def _cubic_trig(fp, s):
    """Three real roots of a rational cubic in the trigonometric (Viète) form, checked numerically."""
    a3, a2, a1, a0 = [sp.nsimplify(c) for c in fp.all_coeffs()]
    b, c, d = a2 / a3, a1 / a3, a0 / a3
    p = c - b ** 2 / 3
    q = 2 * b ** 3 / 27 - b * c / 3 + d
    if p >= 0: return None
    m = 2 * sp.sqrt(-p / 3)
    arg = sp.Rational(3) * q / (p * m) 
    th = sp.acos(arg)
    out = [sp.simplify(m * sp.cos((th - 2 * sp.pi * k) / 3) - b / 3) for k in range(3)]
    num = sorted(float(sp.N(r)) for r in out)
    ref = sorted(float(sp.N(r)) for r in fp.real_roots())
    if all(abs(u - v) < 1e-9 for u, v in zip(num, ref)): return out
    return None

def _sol_latex(sols, syms, approx=False):
    if not sols: return "\\varnothing"
    parts = []
    for d in sols:
        if len(syms) == 1:
            parts.append(("%.10g" % float(d[syms[0]])) if approx else _latex(d[syms[0]]))
        else:
            parts.append("(" + ", ".join(("%.10g" % float(d[s])) if approx else _latex(d[s]) for s in syms if s in d) + ")")
    return ", ".join(parts)

def _check_claim(task, R, syms, eqs, cons, loc):
    """Claude's own answer (task['claim'], e.g. 'x = 2; x = -3' or '(1,2),(2,1)') checked in the original equations."""
    claim = task.get("claim")
    if not claim: return
    try:
        vals = []
        for chunk in str(claim).replace(" or ", ";").split(";"):
            chunk = chunk.strip()
            if not chunk: continue
            if "=" in chunk and len(syms) >= 1:
                d = {}
                for a in chunk.split(","):
                    if "=" in a:
                        k, v = a.split("=", 1); k = k.strip()
                        for s in syms:
                            if str(s) == k: d[s] = _expr(v, loc)
                vals.append(d)
            else:
                xs = [_expr(v, loc) for v in chunk.strip("()").split(",")]
                vals.append(dict(zip(syms, xs)))
        bad = [d for d in vals if not _valid_solution(eqs, cons, d, 40, 1e-20)]
        ok = len(vals) - len(bad)
        n_engine = len(R.out.get("solutions") or [])
        R.set(claim_check={"checked": len(vals), "valid": ok, "invalid": [{str(k): _latex(v) for k, v in d.items()} for d in bad],
                           "engine_count": n_engine, "count_matches": (n_engine == len(vals)) if R.out.get("complete") else None})
    except Exception as e:
        R.set(claim_check={"error": str(e)[:120]})

# ================================================================ INTEGERS / NUMBER THEORY
def _int_code(e, syms):
    """Exact integer evaluator for numerator/denominator of e (Python ints, no floats)."""
    n, d = sp.fraction(sp.together(e))
    def mk(x):
        x = sp.expand(x)
        den = 1
        if x.is_polynomial(*syms):
            for c in sp.Poly(x, *syms).coeffs(): den = sp.ilcm(den, sp.fraction(c)[1])
        x = sp.expand(x * den)
        code = sp.pycode(x, fully_qualified_modules=False)
        names = [str(s) for s in syms]
        fn = eval("lambda %s: %s" % (", ".join(names) if names else "", code), {"math": math, "Mod": lambda a, b: a % b, "floor": math.floor, "factorial": math.factorial, "binomial": math.comb, "gcd": math.gcd, "lcm": math.lcm, "sqrt": math.isqrt})
        return fn
    return mk(n), mk(d)

def solve_integer(task, R, budget_s, eqs=None, cons=None, syms=None):
    syms_d = _symbols(task); loc = _locals(syms_d)
    if eqs is None:
        eqs, cons = [], []
        for s in (task.get("equations") or ([task["goal"]] if task.get("goal") else [])) + (task.get("given") or []):
            e, op = _rel(s, loc)
            (eqs.append(e) if op == "==" else cons.append((e, op)))
        syms = list(syms_d.values())
    t_end = time.perf_counter() + budget_s
    # bounded brute force with exact integer arithmetic
    rng = task.get("range") or {}
    k = len(syms)
    default = {1: 10000, 2: 300, 3: 60, 4: 22}.get(k, 12)
    bounds = []
    for s in syms:
        r = rng.get(str(s)) if isinstance(rng, dict) else None
        lo, hi = (int(r[0]), int(r[1])) if r else ((1 if s.is_positive else 0 if s.is_nonnegative else -default), default)
        bounds.append((lo, hi))
    t0 = time.perf_counter()
    sols, complete = [], True
    try:
        evs = [_int_code(e, syms) for e in eqs]
        cvs = [(_int_code(e, syms), op) for e, op in cons]
    except Exception as ex:
        evs = None
        R.method("exact integer search", "error: " + str(ex)[:100], t0)
    if evs is not None:
        import itertools
        def ok_cons(vals):
            for (fn, fd), op in cvs:
                n = fn(*vals); d = fd(*vals)
                if d == 0: return False
                v = n * (1 if d > 0 else -1)
                if op == ">=" and v < 0: return False
                if op == ">" and v <= 0: return False
                if op == "<=" and v > 0: return False
                if op == "<" and v >= 0: return False
                if op == "!=" and v == 0: return False
            return True
        def search():
            cnt = 0
            for vals in itertools.product(*[range(lo, hi + 1) for lo, hi in bounds]):
                cnt += 1
                if not (cnt & 4095) and time.perf_counter() > t_end - budget_s * 0.35:
                    return False
                good = True
                for fn, fd in evs:
                    try:
                        if fn(*vals) != 0 or fd(*vals) == 0: good = False; break
                    except (ZeroDivisionError, ValueError, OverflowError):
                        good = False; break
                if good and ok_cons(vals):
                    sols.append(vals)
                    if len(sols) > 400: return False
            return True
        res, st = timed(search, budget_s * 0.65)
        complete = bool(res)
        R.method("exact integer search on " + ", ".join("%s∈[%d,%d]" % (s, lo, hi) for s, (lo, hi) in zip(syms, bounds)), "ok" if res is not None else st, t0, "%d solution(s)%s" % (len(sols), "" if complete else " (search stopped early)"))
    # modular obstruction: no solutions mod m proves there are none at all (for equations over all integers)
    obstruction = None
    if not sols and eqs and k <= 3:
        t0 = time.perf_counter()
        def modsearch():
            import itertools
            fns = [_int_code(e, syms)[0] for e in eqs]
            for m in [2, 3, 4, 5, 7, 8, 9, 11, 13, 16, 17, 19, 25, 27, 32, 37, 49]:
                if m ** k > 40000: continue
                if all(any(fn(*v) % m != 0 for fn in fns) for v in itertools.product(range(m), repeat=k)):
                    return m
            return None
        obstruction = attempt(modsearch, min(3.0, max(0.5, t_end - time.perf_counter())), None)
        R.method("modular obstruction search", "ok", t0, ("no solutions modulo %d" % obstruction) if obstruction else "none found")
    # SymPy's diophantine for the classical forms
    dio = None
    if len(eqs) == 1 and time.perf_counter() < t_end - 0.3:
        t0 = time.perf_counter()
        dio = attempt(lambda: sp.diophantine(sp.fraction(sp.together(eqs[0]))[0], syms=syms), min(3.0, max(0.5, t_end - time.perf_counter())), None)
        R.method("SymPy diophantine (parametric families)", "ok" if dio is not None else "timeout/unsupported", t0, "" if dio is None else str(list(dio))[:160])
    fmt = lambda v: {str(s): x for s, x in zip(syms, v)}
    if obstruction:
        R.set(status="proven_none", solutions=[], complete=True, answer_latex="\\varnothing",
              evidence="every value of the left side is non-zero modulo %d, so there are no integer solutions" % obstruction, modulus=obstruction)
    else:
        R.set(status="solved_search" if sols else "no_solution_in_range", solutions=[fmt(v) for v in sols[:60]], count=len(sols),
              complete_in_range=complete, search_box={str(s): b for s, b in zip(syms, bounds)},
              answer_latex=", ".join("(" + ", ".join(str(x) for x in v) + ")" if k > 1 else str(v[0]) for v in sols[:30]) if sols else "\\varnothing",
              evidence=("all solutions with " + ", ".join("%s∈[%d,%d]" % (s, lo, hi) for s, (lo, hi) in zip(syms, bounds))) if complete else "search stopped early")
        if dio:
            R.set(families=[[_latex(x) for x in t] for t in list(dio)[:6]])
    if task.get("claim"):
        _check_claim(task, R, syms, eqs, cons, loc)

# ================================================================ INEQUALITY: solve for the set
def solve_inequality_set(task, R, budget_s):
    syms_d = _symbols(task); loc = _locals(syms_d); syms = list(syms_d.values())
    e, op = _rel(task.get("goal"), loc)
    if op not in ("<", ">", "<=", ">="): raise BadInput("goal must be an inequality")
    if len(syms) != 1: raise BadInput("inequality solving needs exactly one variable")
    s = syms[0]
    cons = [_rel(g, loc) for g in task.get("given") or []]
    t0 = time.perf_counter()
    rel = {"<": sp.Lt, ">": sp.Gt, "<=": sp.Le, ">=": sp.Ge}[op](e, 0)
    sR = sp.Symbol(str(s), real=True)
    def ex():
        return sp.solve_univariate_inequality(rel.subs(s, sR), sR, relational=False)
    v, st = timed(ex, min(budget_s * 0.5, 6))
    R.method("SymPy univariate inequality", "ok" if v is not None else st, t0)
    # numeric sign chart as an independent check
    t0 = time.perf_counter()
    F = _lam(e, [s])
    def chart():
        lo, hi = -60.0, 60.0
        n = 6000
        xs = [lo + (hi - lo) * i / n for i in range(n + 1)]
        good = []
        for x in xs:
            y = F(x)
            okc = math.isfinite(y) and ((op == "<" and y < 0) or (op == ">" and y > 0) or (op == "<=" and y <= 1e-12) or (op == ">=" and y >= -1e-12))
            good.append(okc)
        return xs, good
    ch = attempt(chart, 3.0, None)
    R.method("numeric sign chart on [-60, 60]", "ok" if ch else "timeout", t0)
    agree = None
    if v is not None and ch:
        xs, good = ch
        mism = 0
        step = max(1, len(xs) // 400)
        for x, g in list(zip(xs, good))[::step]:
            try:
                inside = bool(v.contains(sp.Float(x)))
            except Exception:
                continue
            if inside != g:
                # boundary points can differ by rounding
                if abs(F(x)) > 1e-7: mism += 1
        agree = mism == 0
    if v is not None:
        if cons:
            try:
                for ce, cop in cons:
                    cs = sp.solve_univariate_inequality({"<": sp.Lt, ">": sp.Gt, "<=": sp.Le, ">=": sp.Ge, "==": sp.Eq, "!=": sp.Ne}[cop](ce.subs(s, sR), 0), sR, relational=False)
                    v = v.intersect(cs)
            except Exception:
                pass
        R.set(status="solved_exact" if agree is not False else "partial", answer_latex=_latex(v), set=str(v), numeric_agrees=agree)
    elif ch:
        xs, good = ch
        ivs, start = [], None
        for x, g in zip(xs, good):
            if g and start is None: start = x
            if not g and start is not None: ivs.append((start, x)); start = None
        if start is not None: ivs.append((start, xs[-1]))
        R.set(status="solved_numeric", intervals=[[round(a, 6), round(b, 6)] for a, b in ivs][:20],
              answer_latex=" \\cup ".join("[%.6g, %.6g]" % iv for iv in ivs[:20]))
        # SymPy couldn't solve it (2^x > x + 1, mixed exponentials and polynomials …): refine every boundary of
        # the sign chart, recognise it exactly, prove it's a root (or the edge of the domain), and decide whether
        # it belongs to the set by evaluating the inequality AT it
        t0 = time.perf_counter()
        out = attempt(_ineq_boundaries, min(5.0, max(0.5, budget_s * 0.4)), None, e, s, op, cons, xs, good, F)
        R.method("exact boundaries (bisection, recognised, checked exactly)", "ok" if out else "not finished", t0,
                 "" if not out else ", ".join(_latex(b) for b in out[2]))
        if out:
            S, all_exact, _bs = out
            ends = [w for w, g in (("−∞", good[0]), ("+∞", good[-1])) if g]
            R.set(status="solved_recognised" if all_exact else "solved_numeric", answer_latex=_latex(S), set=str(S),
                  evidence=("every boundary is an exact root (or end of the domain) found by bisection and checked exactly; " if all_exact else "")
                  + "the sign chart on [-60, 60] decides the pieces" + ("; the set continues to " + " and ".join(ends) + " (assumed from the chart's ends)" if ends else ""))

def _ineq_boundaries(e, s, op, cons, xs, good, F):
    """Exact solution set of e op 0 from a sign chart (xs, good): (set, all boundaries exact, boundaries) or None."""
    cons_f = [(_lam(ce, [s]), cop) for ce, cop in cons]
    def sat(y, cop):
        # no tolerance: tiny values far out (2^x + 3^x - 5^x near x = -40) are not zeros; true zeros are decided
        # exactly at the boundaries below
        return math.isfinite(y) and ((cop == "<" and y < 0) or (cop == ">" and y > 0) or (cop == "<=" and y <= 0) or (cop == ">=" and y >= 0) or (cop == "==" and abs(y) < 1e-9) or (cop == "!=" and abs(y) > 1e-9))
    def holds(x):
        return sat(F(x), op) and all(sat(fc(x), cop) for fc, cop in cons_f)
    good = [holds(x) for x in xs]
    flips = [i for i in range(len(xs) - 1) if good[i] != good[i + 1]]
    if len(flips) > 24: return None
    bounds, all_exact = [], True
    for i in flips:
        a, b, ga = xs[i], xs[i + 1], good[i]
        for _ in range(64):
            mid = (a + b) / 2
            if holds(mid) == ga: a = mid
            else: b = mid
        x0 = (a + b) / 2
        exact = False
        # a double root (log x = x - 1 at 1) is found only to ~1e-8 in floats, so a looser recognition is tried too;
        # it is safe because every candidate is then checked exactly
        for tol, near in ((1e-9, 1e-7), (1e-6, 1e-5)):
            r = recognise(mpmath.mpf(x0), tol=tol)
            if r is None or abs(float(sp.N(r)) - x0) >= near * (1 + abs(x0)): continue
            if _is_zero_exact(e.subs(s, r), 1.5):
                exact = True                                   # a root of e
            elif sum(1 for d in (-1e-7, 1e-7) if math.isfinite(F(float(sp.N(r)) + d))) == 1:
                exact = True                                   # the edge of e's domain (sqrt(x + 2) at -2, log x at 0)
            elif cons and any(_is_zero_exact(ce.subs(s, r), 1.0) for ce, _cop in cons):
                exact = True                                   # the edge of a given condition
            if exact: break
        if not exact:
            all_exact = False
            r = sp.Float(x0, 12)
        bounds.append(r)
    def at(b):
        """does the boundary point itself satisfy everything? (exactly when b is exact)"""
        if isinstance(b, sp.Float): return False
        for ex_, cop in [(e, op)] + list(cons):
            v = ex_.subs(s, b)
            if _is_zero_exact(v, 1.0):
                if cop in ("<", ">", "!="): return False
                continue
            fv = _evalf(ex_, {s: b}, 30)
            if fv is None or not sat(fv, cop): return False
        return True
    edges = [-sp.oo] + bounds + [sp.oo]
    pieces = [good[0]] + [good[i + 1] for i in flips]          # truth on each open piece, left to right
    S = sp.EmptySet
    for k, g in enumerate(pieces):
        if not g: continue
        L, Rr = edges[k], edges[k + 1]
        S = S.union(sp.Interval(L, Rr, not (L.is_finite and at(L)), not (Rr.is_finite and at(Rr))))
    for k, b in enumerate(bounds):                          # an isolated point where the set touches (x = 1 in (x-1)^2 <= 0)
        if not pieces[k] and not pieces[k + 1] and at(b): S = S.union(sp.FiniteSet(b))
    return S, all_exact, bounds

# ================================================================ PROVE: inequality / identity for all values
def _eliminate_equalities(goal, cons, syms):
    """Use linear equality constraints (a+b+c=3, xyz=1 is kept) to eliminate one variable each."""
    goal = sp.sympify(goal); rest = []; free = list(syms); subs = {}
    for e, op in cons:
        if op != "==": rest.append((e, op)); continue
        done = False
        for s in list(free):
            try:
                if sp.degree(e, s) == 1:
                    sol = sp.solve(e, s)
                    if len(sol) == 1:
                        subs[s] = sol[0]; free.remove(s); goal = goal.subs(s, sol[0])
                        rest = [(x.subs(s, sol[0]), o) for x, o in rest]
                        done = True; break
            except Exception:
                continue
        if not done: rest.append((e, op))
    rest = [(x.subs(subs), o) for x, o in rest]
    # the eliminated variable keeps its sign condition
    for s, val in subs.items():
        if s.is_positive: rest.append((val, ">"))
        elif s.is_nonnegative: rest.append((val, ">="))
    return goal, rest, free, subs

def _minimise(F, syms, rngs, cons_f, deadline, rnd, starts=60):
    """Smallest value of F on the box subject to cons (penalty), multistart Nelder–Mead. Returns (val, point)."""
    import numpy as np
    lo = np.array([rngs[s][0] for s in syms]); hi = np.array([rngs[s][1] for s in syms])
    def G(x):
        x = np.minimum(np.maximum(x, lo), hi)
        for c in cons_f:
            if c(*x) is False: return float("inf")
        v = F(*x)
        return v if math.isfinite(v) else float("inf")
    best = (float("inf"), None)
    pts = []
    for _ in range(600):
        if time.perf_counter() > deadline: break
        p = np.array(_sample_point(syms, rngs, rnd)); v = G(p)
        if math.isfinite(v): pts.append((v, p))
    pts.sort(key=lambda t: t[0])
    # symmetric points (all equal) are where olympiad equality cases live
    for t in [0.25, 0.5, 1.0, 1.5, 2.0, 3.0]:
        p = np.array([min(max(t, rngs[s][0]), rngs[s][1]) for s in syms]); v = G(p)
        if math.isfinite(v): pts.insert(0, (v, p))
    n = len(syms)
    hits = 0
    for v0, p0 in pts[:starts]:
        if time.perf_counter() > deadline: break
        if hits >= 6: break          # six local searches agreed on the best value: stop early
        simplex = [p0] + [p0 + np.eye(n)[i] * 0.1 * (hi[i] - lo[i] if math.isfinite(hi[i] - lo[i]) else 1) for i in range(n)]
        vals = [G(x) for x in simplex]
        for _ in range(250 * n):
            order = np.argsort(vals); simplex = [simplex[i] for i in order]; vals = [vals[i] for i in order]
            if abs(vals[-1] - vals[0]) < 1e-13 * (1 + abs(vals[0])): break
            c = np.mean(simplex[:-1], axis=0)
            xr = c + (c - simplex[-1]); fr = G(xr)
            if fr < vals[0]:
                xe = c + 2 * (c - simplex[-1]); fe = G(xe)
                simplex[-1], vals[-1] = (xe, fe) if fe < fr else (xr, fr)
            elif fr < vals[-2]:
                simplex[-1], vals[-1] = xr, fr
            else:
                xc = c + 0.5 * (simplex[-1] - c); fc = G(xc)
                if fc < vals[-1]: simplex[-1], vals[-1] = xc, fc
                else:
                    simplex = [simplex[0] + 0.5 * (x - simplex[0]) for x in simplex]; vals = [G(x) for x in simplex]
        i = int(np.argmin(vals))
        if vals[i] < best[0] - 1e-10 * (1 + abs(best[0])) if math.isfinite(best[0]) else True:
            best = (vals[i], np.minimum(np.maximum(simplex[i], lo), hi)); hits = 1
        elif abs(vals[i] - best[0]) <= 1e-8 * (1 + abs(best[0])):
            hits += 1
            if vals[i] < best[0]: best = (vals[i], np.minimum(np.maximum(simplex[i], lo), hi))
    return best

def _cert_positive_coeffs(num, syms):
    P = sp.Poly(sp.expand(num), *syms)
    cs = P.coeffs()
    return bool(cs) and all(c >= 0 for c in cs)

def _cert_buffalo(num, syms):
    """Buffalo Way: for every ordering x1<=x2<=..., put x_{i+1} = x_i + d_i (d_i >= 0); all coefficients >= 0 => proof."""
    import itertools
    syms = list(syms)
    n = len(syms)
    if n > 4: return False
    ds = sp.symbols("d0:%d" % n, nonnegative=True)
    for perm in itertools.permutations(range(n)):
        sub = {}
        acc = ds[0]
        sub[syms[perm[0]]] = acc
        for j in range(1, n):
            acc = acc + ds[j]; sub[syms[perm[j]]] = acc
        if not _cert_positive_coeffs(sp.expand(num.subs(sub, simultaneous=True)), ds):
            return False
    return True

def _interval_of(s, cons, lo):
    """Interval for s from linear constraints like 1 - s > 0 (and s > 0 from its sign)."""
    hi = None
    for e, op in cons:
        try:
            P = sp.Poly(sp.expand(e), s)
        except Exception:
            return None
        if P.degree() != 1: return None
        a_, b_ = P.all_coeffs()
        r = -b_ / a_
        if op in (">", ">="):
            if a_ > 0: lo = r if lo is None else sp.Max(lo, r)
            else: hi = r if hi is None else sp.Min(hi, r)
        elif op in ("<", "<="):
            if a_ > 0: hi = r if hi is None else sp.Min(hi, r)
            else: lo = r if lo is None else sp.Max(lo, r)
        else:
            return None
    return lo, hi

# ---------------------------------------------------------------- sum of squares (SOS) with an exact certificate
def _ldl_exact(G):
    """Exact LDLᵀ of a symmetric matrix of Fractions; None if it isn't positive semidefinite."""
    from fractions import Fraction
    n = len(G)
    L = [[Fraction(int(i == j)) for j in range(n)] for i in range(n)]
    D = [Fraction(0)] * n
    for j in range(n):
        D[j] = G[j][j] - sum(L[j][k] ** 2 * D[k] for k in range(j))
        if D[j] < 0: return None
        for i in range(j + 1, n):
            v = G[i][j] - sum(L[i][k] * L[j][k] * D[k] for k in range(j))
            if D[j] == 0:
                if v != 0: return None
            else:
                L[i][j] = v / D[j]
    return L, D

def sos_certificate(P, X, zeros=(), deadline=None):
    """Write the polynomial P (in X) as Σ d_k·u_k² with rational d_k ≥ 0, exactly.
    Numerics find a Gram matrix (alternating projections between the linear constraints and the PSD cone);
    known zeros of P shrink the basis first (facial reduction), so equality cases don't block the rounding;
    the matrix is then rounded to rationals, projected back exactly, and factored exactly (LDLᵀ).
    Returns [(d_k, u_k)] or None. The identity P = Σ d_k u_k² is re-checked symbolically."""
    import numpy as np, itertools
    from fractions import Fraction
    from sympy.polys.matrices import DomainMatrix
    from sympy import QQ
    deadline = deadline or (time.perf_counter() + 5)
    Pp = sp.Poly(sp.expand(P), *X)
    if Pp.is_zero: return []
    terms = {m: Fraction(int(sp.fraction(c)[0]), int(sp.fraction(c)[1])) for m, c in Pp.terms()}
    D = Pp.total_degree()
    if D % 2: return None
    d, k = D // 2, len(X)
    maxe = [max(m[i] for m in terms) for i in range(k)]
    mine = [min(m[i] for m in terms) for i in range(k)]
    lo_tot = (min(sum(m) for m in terms) + 1) // 2
    basis = []
    for tot in range(d if Pp.is_homogeneous else lo_tot, d + 1):
        for c in itertools.combinations_with_replacement(range(k), tot):
            a = [0] * k
            for i in c: a[i] += 1
            if all(2 * a[i] <= maxe[i] and 2 * a[i] >= mine[i] for i in range(k)): basis.append(tuple(a))
    n = len(basis)
    if n == 0 or n > 36: return None
    # facial reduction: P(z) = 0 forces Q·m(z) = 0
    B = sp.eye(n)
    if zeros:
        V = sp.Matrix([[sp.prod([sp.Integer(zi) ** ai for zi, ai in zip(z, a)]) for a in basis] for z in zeros])
        ns = V.nullspace()
        if not ns: return None
        B = sp.Matrix.hstack(*ns)
    r = B.shape[1]
    Bf = [[Fraction(int(sp.fraction(B[i, j])[0]), int(sp.fraction(B[i, j])[1])) for j in range(r)] for i in range(n)]
    pairs = [(a, b) for a in range(r) for b in range(a, r)]
    gam = {}
    for i in range(n):
        for j in range(n):
            g = tuple(x + y for x, y in zip(basis[i], basis[j]))
            gam.setdefault(g, []).append((i, j))
    if any(m not in gam for m in terms): return None
    rows = list(gam)
    A = [[sum((Bf[i][a] * Bf[j][b] + (Bf[i][b] * Bf[j][a] if a != b else 0)) for i, j in gam[g]) for (a, b) in pairs] for g in rows]
    c = [terms.get(g, Fraction(0)) for g in rows]
    An = np.array([[float(x) for x in row] for row in A]); cn = np.array([float(x) for x in c])
    Ap = np.linalg.pinv(An)
    def unvec(v):
        G = np.zeros((r, r))
        for t, (a, b) in enumerate(pairs): G[a, b] = G[b, a] = v[t]
        return G
    def vec(G): return np.array([G[a, b] for a, b in pairs])
    g = Ap @ cn
    scale = max(1.0, float(np.max(np.abs(cn))))
    ok = False
    for it in range(1500):
        if time.perf_counter() > deadline: return None
        w, U = np.linalg.eigh(unvec(g))
        if w.min() > 1e-9 * scale and np.linalg.norm(An @ g - cn) < 1e-9 * scale: ok = True; break
        G2 = (U * np.maximum(w, 1e-6 * scale)) @ U.T
        g2 = vec(G2)
        g = g2 - Ap @ (An @ g2 - cn)
    if not ok:
        w = np.linalg.eigvalsh(unvec(g))
        if w.min() < -1e-7 * scale: return None
    # exact: keep independent constraint rows, round, project back exactly, factor exactly
    Mq = DomainMatrix([[QQ(x.numerator, x.denominator) for x in row] for row in A], (len(A), len(pairs)), QQ)
    _rref, piv = Mq.transpose().rref()
    idx = list(piv)
    Ai = [A[t] for t in idx]; ci = [c[t] for t in idx]
    AAt = DomainMatrix([[QQ(sum(x * y for x, y in zip(Ai[p_], Ai[q_])).numerator, sum(x * y for x, y in zip(Ai[p_], Ai[q_])).denominator) for q_ in range(len(Ai))] for p_ in range(len(Ai))], (len(Ai), len(Ai)), QQ)
    for den in (2, 4, 6, 12, 24, 60, 120, 10 ** 3, 10 ** 4, 10 ** 6, 10 ** 9):     # small denominators first: a readable certificate
        if time.perf_counter() > deadline: return None
        gr = [Fraction(float(x)).limit_denominator(den) for x in g]
        res = [sum(a * b for a, b in zip(row, gr)) - cc for row, cc in zip(Ai, ci)]
        rhs = DomainMatrix([[QQ(x.numerator, x.denominator)] for x in res], (len(res), 1), QQ)
        try:
            y = AAt.lu_solve(rhs)
        except Exception:
            return None
        yv = [Fraction(int(y[i, 0].element.numerator), int(y[i, 0].element.denominator)) for i in range(len(res))]
        ge = [gr[t] - sum(Ai[q_][t] * yv[q_] for q_ in range(len(Ai))) for t in range(len(pairs))]
        G = [[Fraction(0)] * r for _ in range(r)]
        for t, (a, b) in enumerate(pairs): G[a][b] = G[b][a] = ge[t]
        f = _ldl_exact(G)
        if f is None: continue
        Lm, Dg = f
        mono = [sp.prod([x ** e for x, e in zip(X, a)]) for a in basis]
        z = [sum(sp.Rational(Bf[i][j].numerator, Bf[i][j].denominator) * mono[i] for i in range(n)) for j in range(r)]   # Bᵀ m
        out = []
        for kk in range(r):
            if Dg[kk] == 0: continue
            u = sp.expand(sum(sp.Rational(Lm[j][kk].numerator, Lm[j][kk].denominator) * z[j] for j in range(r)))
            out.append((sp.Rational(Dg[kk].numerator, Dg[kk].denominator), u))
        if sp.expand(sum(dk * u ** 2 for dk, u in out) - sp.expand(P)) == 0:
            return out
    return None

def _sos_zero_candidates(P, X):
    """Typical olympiad equality points (all equal, one zero, two zeros, ±1 signs) where P vanishes exactly."""
    import itertools
    k = len(X); cands = set()
    for pat in itertools.product((0, 1, -1), repeat=k):
        if not any(pat): continue
        if sp.expand(P.subs(dict(zip(X, pat)), simultaneous=True)) == 0: cands.add(pat)
    return sorted(cands)

def _try_sos(num, syms, positive, deadline):
    """SOS for num ≥ 0: over the reals directly, or for positive variables after x = w² (degree doubles)."""
    W = sp.symbols("w0:%d" % len(syms), real=True) if positive else tuple(syms)
    P = sp.expand(num.subs({s: w ** 2 for s, w in zip(syms, W)}, simultaneous=True)) if positive else sp.expand(num)
    for mult in (1, sum(w ** 2 for w in W)):
        Q = sp.expand(P * mult)
        zs = _sos_zero_candidates(Q, W) if len(W) <= 4 else []
        cert = sos_certificate(Q, W, zs, deadline)
        if cert is not None:
            return cert, W, mult
        if time.perf_counter() > deadline: break
    return None

def _back_to_vars(dk, u, W, syms):
    """d·u² in the w-variables (x = w²) rewritten as d·m·v² in the original ones when possible, e.g. (w0·w1² − w0·w2²)² = x(y − z)²."""
    terms = sp.Poly(u, *W).terms()
    g = [min(m[i] for m, _ in terms) for i in range(len(W))]
    mono = sp.prod([w ** e for w, e in zip(W, g)])
    v = sp.expand(u / mono)
    vp = sp.Poly(v, *W)
    if any(e % 2 for m, _ in vp.terms() for e in m): return None
    back = {w: sp.sqrt(s) for w, s in zip(W, syms)}
    vv = sp.factor(sp.expand(v.subs(back)))
    mm = sp.expand(mono ** 2).subs({w ** 2: s for w, s in zip(W, syms)})
    mm = sp.expand(mm.subs(back))
    if mm.has(sp.sqrt) or vv.has(sp.sqrt): return None
    return dk * mm, vv

def _sos_text(cert, W, syms, positive, mult):
    parts, plain = [], True
    for dk, u in cert[:12]:
        if positive:
            bk = _back_to_vars(dk, u, W, syms)
            if bk is not None:
                coef, vv = bk
                parts.append(("" if coef == 1 else sp.latex(coef)) + "\\left(" + sp.latex(vv) + "\\right)^2")
                continue
            plain = False
        parts.append(("" if dk == 1 else sp.latex(dk)) + "\\left(" + sp.latex(u) + "\\right)^2")
    terms = " + ".join(parts)
    if positive and plain and mult != 1:
        mult = sp.expand(mult.subs({w ** 2: s for w, s in zip(W, syms)}))
    lhs = ("\\left(" + sp.latex(mult) + "\\right)\\cdot " if mult != 1 else "") + "P"
    sub = (", with " + ", ".join("%s = %s^2" % (s, w) for s, w in zip(syms, W))) if positive and not plain else ""
    return "$" + lhs + " = " + terms + (" + \\dots" if len(cert) > 12 else "") + "$" + sub

def _cert_univariate(num, den, s, lo_strict, cons, strict=False):
    """One variable: a polynomial with no real root of odd multiplicity inside the domain, and of the right
    sign at one point, keeps that sign there (exact real-root isolation)."""
    P = sp.Poly(sp.expand(num), s)
    sq = sp.Poly(sp.sqf_part(P.as_expr()), s)
    iv = _interval_of(s, cons, 0 if lo_strict is not None else None)
    if iv is None: return False
    lo, hi = iv
    roots = [r for r in sq.real_roots() if (lo is None or r > lo) and (hi is None or r < hi)]
    if strict and (roots or (lo is not None and P.eval(lo) == 0 and not (s.is_positive and lo == 0)) or (hi is not None and P.eval(hi) == 0)):
        return False                     # > 0 needs no root at all (an open end with a root is left undecided)
    for r in roots:
        # every root inside must have even multiplicity in P
        m = 0; Q = P
        while Q.eval(r) == 0 if r.is_Rational else abs(sp.N(Q.as_expr().subs(s, r), 40)) < 1e-30:
            m += 1; Q = Q.diff(s)
            if m > P.degree(): break
        if m % 2: return False
    if lo is not None and hi is not None: t = (lo + hi) / 2
    elif lo is not None: t = lo + 1
    elif hi is not None: t = hi - 1
    else: t = sp.Integer(0)
    for _ in range(50):
        if all(t != r for r in roots): break
        t = (t + (hi if hi is not None else t + 1)) / 2 if hi is not None else t + sp.Rational(1, 7)
    return sp.sign(P.eval(t)) * sp.sign(den.subs(s, t)) > 0 or (sp.sign(P.eval(t)) > 0 and den.is_positive)

# ---------------------------------------------------------------- inequality lemma library (2.7.0)
LEMMA_SEARCH_SECONDS = 2.5   # cap: the step check calls prove for every step
LEMMA_SEARCH_SECONDS_EXT = 8.0   # escalation strategy "lemmas": all lemmas, more time
_IL = None
def _ineq_lib():
    global _IL
    if _IL is None:
        import ineq_lib as _m
        _IL = _m
    return _IL

def _lemma_search(task, R, loc, free, rngs, argd, rnd, t_end):
    il = _ineq_lib()
    t0 = time.perf_counter()
    a, op, b = _split_rel(str(task.get("goal")))
    A_, B_ = _expr(a, loc), _expr(b, loc)
    Lg, Rg = (B_, A_) if op in (">=", ">") else (A_, B_)
    pts = [tuple(_sample_point(free, rngs, rnd)) for _ in range(160)]
    if argd and all(str(s_) in argd for s_ in free):
        x0 = [argd[str(s_)] for s_ in free]
        pts.append(tuple(x0))
        for _ in range(40): pts.append(tuple(v * (1 + rnd.uniform(-0.3, 0.3)) for v in x0))
    allpos = all(s_.is_positive or s_.is_nonnegative for s_ in free)
    def closer(L2, R2):
        if time.perf_counter() > t_end - 0.2: return None
        g = sp.together(R2 - L2)
        num, den = sp.fraction(g)
        num = sp.expand(num)
        if not num.is_polynomial(*free): return None
        if not (il.positive(den) or il.positive(sp.factor(den))):
            dp = sp.Poly(sp.expand(den), *free)
            if not (allpos and all(c_ > 0 for c_ in dp.coeffs())): return None
        if allpos and _cert_positive_coeffs(num, free): return ("positive_coefficients", "every coefficient is non-negative")
        if allpos and len(free) <= 4 and _cert_buffalo(num, free): return ("buffalo_way", "Buffalo Way: only non-negative coefficients")
        if allpos and len(free) <= 4:
            am = il.cert_amgm(num, list(free), min(t_end - 0.2, time.perf_counter() + 2.0))
            if am: return ("buffalo_amgm", "Buffalo Way + weighted AM-GM: " + am)
        return None
    ext = bool(task.get("extended_lemmas"))   # 2.16.0: the extended set only when a claim is stuck (escalation)
    cap = LEMMA_SEARCH_SECONDS_EXT if ext else LEMMA_SEARCH_SECONDS
    res = il.search(Lg, Rg, list(free), pts, closer, min(t_end - 0.3, time.perf_counter() + min(cap, max(1.0, (t_end - time.perf_counter()) * 0.8))), extended=ext)
    steps = res.get("steps") if res else None
    if not steps:
        R.method("lemma library search", "none", t0, "%d lemma applications tried (134 scaling lemmas)" % (res or {}).get("tried", 0)); return
    chain = ["%d. %s (%s) on the %s side; now %s" % (i + 1, st["family"], st["lemma"], "smaller" if st["side"] == "left" else "larger", st["goal"]) for i, st in enumerate(steps)]
    name, txt = res["closed_by"]
    R.set(lemma_chain=[{"lemma": st["lemma"], "family": st["family"], "goal": st["goal"], "premises": st["premises"]} for st in steps])
    if res.get("proved"):
        R.method("lemma library search", "proved", t0, " | ".join(chain) + " | closed by " + name)
        notes = il.theorem_note([st["family"] for st in steps])
        R.set(status="proven", certificate="lemma_chain", evidence="chain of named inequalities: " + " ; ".join(chain) + " ; the last goal: " + txt
              + ((" ; statements (IneqMath): " + " | ".join(notes)) if notes else ""))
    else:
        R.method("lemma library search", "chain found, some premises only checked numerically", t0, " | ".join(chain))
        R.note("a chain of named inequalities works numerically: " + " ; ".join(chain))

# ---------------------------------------------------------------- step check helpers (2.8.0): readable counterexamples, tightness
def _num_text(v):
    """A value for a note: exact when it is a small rational, else 6 significant digits."""
    try:
        q = sp.nsimplify(v, rational=False) if not isinstance(v, sp.Basic) else v
        if isinstance(q, sp.Rational) and abs(q.q) <= 1000 and abs(q.p) < 10 ** 9: return sp.sstr(q)
        f = _evalf(q, None, 30)
        return ("%.6g" % f) if f is not None else str(q)
    except Exception:
        return str(v)

def _sides(goal, loc):
    a, op, b = _split_rel(str(goal))
    if op is None: return None
    return _expr(a, loc), _expr(b, loc)

def _in_domain(s, v, rngs, explicit):
    if s.is_integer and v != int(v): return False
    if s.is_positive and not v > 0: return False
    if s.is_nonnegative and not v >= 0: return False
    if explicit and s in rngs:
        lo, hi = rngs[s]
        if not (lo - 1e-12 <= v <= hi + 1e-12): return False
    return True

def _nice_counterexample(task, g, free, elim, rest, rngs, Fg, cons_f, x, deadline):
    """A simple point where g < 0 (small integers and halves first, then the minimiser snapped and rescaled),
    verified with 50-digit evaluation of the exact expression. Returns {symbol: Rational} for every variable or None."""
    from fractions import Fraction as Fr
    import itertools
    explicit = isinstance(task.get("range"), dict) and bool(task.get("range"))
    n = len(free)
    cands = set()
    def add(vals):
        try:
            t = tuple(Fr(v).limit_denominator(12) if not isinstance(v, Fr) else v for v in vals)
            if all(_in_domain(s, float(v), rngs, explicit) for s, v in zip(free, t)): cands.add(t)
        except Exception:
            pass
    if x is not None and n:
        vecs = [list(x)] + [[v / abs(x[i]) for v in x] for i in range(n) if abs(x[i]) > 1e-6]
        for vec in vecs:
            for d in (1, 2, 3, 4):
                add([Fr(round(v * d), d) for v in vec])
            add([Fr(v).limit_denominator(10) for v in vec])
    if 1 <= n <= 4:
        def vals(s):
            if s.is_integer: base = [1, 2, 3, 0, -1, 4, -2, 5]
            elif s.is_positive: base = [1, 2, 3, Fr(1, 2), 4, 5]
            elif s.is_nonnegative: base = [0, 1, 2, 3, Fr(1, 2), 4]
            else: base = [0, 1, -1, 2, -2, 3, -3, Fr(1, 2)]
            return base[:6 if n <= 3 else 4]
        for t in itertools.product(*[vals(s) for s in free]): add(t)
    def cost(t): return (sum(v.denominator for v in t), sum(abs(v.numerator) for v in t))      # integers first
    tried = 0
    for t in sorted(cands, key=cost):
        if time.perf_counter() > deadline or tried >= 8: break
        fv = [float(v) for v in t]
        if any(c(*fv) is False for c in cons_f): continue
        v = Fg(*fv)
        if not (math.isfinite(v) and v < -1e-12): continue
        tried += 1
        subs = {s: sp.Rational(v_.numerator, v_.denominator) for s, v_ in zip(free, t)}
        ex = _evalf(g, subs, 50)
        if ex is None or not ex < -1e-40: continue
        pt = dict(subs)
        for s, val in elim.items():
            pt[s] = sp.nsimplify(sp.sympify(val).subs(subs))
        if not _constraints_ok(rest, subs): continue
        return pt
    return None

def _relative_hessian(Fg, x, scale):
    """Hessian of g/scale at x in relative coordinates (x_i x_j H_ij when every x_i > 0), by central differences."""
    import numpy as np
    n = len(x); x = np.array(x, dtype=float)
    rel = all(v > 0 for v in x)
    h = np.array([1e-3 * (abs(v) if rel else max(1.0, abs(v))) for v in x])
    def F(y): return Fg(*y)
    f0 = F(x)
    H = np.zeros((n, n))
    for i in range(n):
        for j in range(i, n):
            if i == j:
                e = np.zeros(n); e[i] = h[i]
                H[i, i] = (F(x + e) - 2 * f0 + F(x - e)) / h[i] ** 2
            else:
                ei = np.zeros(n); ei[i] = h[i]; ej = np.zeros(n); ej[j] = h[j]
                H[i, j] = H[j, i] = (F(x + ei + ej) - F(x + ei - ej) - F(x - ei + ej) + F(x - ei - ej)) / (4 * h[i] * h[j])
    if not np.all(np.isfinite(H)): return None, rel
    if rel: H = H * np.outer(x, x)
    return H / scale, rel

def _tightness(R, task, loc, f, free, elim, Fg, cons_f, argd, x):
    """Layer 1 of the algebra plan: how much room an inequality leaves at its equality case, so a solution
    knows which estimates it can afford. Sets R.out['tightness'] = {at, eigen, nearby, homogeneous, tight, text}."""
    import numpy as np
    sd = _sides(task.get("goal"), loc)
    if not sd or x is None: return
    L, Rr = sd
    allv = list(free) + list(elim.keys())
    FR = _lam(Rr, allv)          # one side only: the other is R ± g (g = Fg, already compiled)
    FE = [_lam(sp.sympify(val), free) for val in elim.values()]
    sgn = 1.0 if _split_rel(str(task.get("goal")))[1] in (">=", ">") else -1.0
    def sides_at(y):
        r_ = FR(*(list(y) + [fe(*y) for fe in FE]))
        return r_ + sgn * Fg(*y), r_
    Lv, Rv = sides_at([float(v) for v in x])
    if not (math.isfinite(Lv) and math.isfinite(Rv)): return
    scale = max(abs(Lv), abs(Rv), 1e-12)
    H, rel = _relative_hessian(Fg, x, scale)
    if H is None: return
    ev = sorted(float(e) for e in np.linalg.eigvalsh((H + H.T) / 2))
    big = max(abs(e) for e in ev) if ev else 0
    soft = [e for e in ev if e > 1e-6 * max(big, 1e-9)]
    # LHS/RHS when one variable moves 20 % away from the equality case (the student-level picture of tightness)
    nearby = None
    if Lv > 0 and Rv > 0:
        for i in range(len(free)):
            for k in (1.2, 0.8):
                y = [float(v) for v in x]; y[i] = y[i] * k if abs(y[i]) > 1e-9 else y[i] + (k - 1)
                if any(c(*y) is False for c in cons_f): continue
                l_, r_ = sides_at(y)
                if not (math.isfinite(l_) and math.isfinite(r_)) or l_ <= 0 or r_ <= 0: continue
                q = max(l_ / r_, r_ / l_)
                if nearby is None or q < nearby[0]: nearby = (q, {str(s): round(v, 4) for s, v in zip(free, y)})
    homog = False
    if not elim and free:
        rr = random.Random(3); ratios = []
        for _ in range(3):
            p = [rr.uniform(0.5, 2.0) for _ in free]
            g1, g2 = Fg(*p), Fg(*[2 * v for v in p])
            if math.isfinite(g1) and math.isfinite(g2) and abs(g1) > 1e-9: ratios.append(g2 / g1)
        homog = len(ratios) >= 2 and max(ratios) - min(ratios) < 1e-6 * max(abs(r_) for r_ in ratios)
    tight = (nearby is not None and nearby[0] < 1.005) or (soft and soft[0] < 0.02)
    at_txt = ", ".join("%s = %s" % (k, _num_text(v)) for k, v in (R.out.get("equality_case") or {k: v for k, v in argd.items()}).items())
    txt = "equality at " + at_txt
    if nearby: txt += "; moving one variable by 20%% from there changes LHS/RHS only to %.5g (at %s)" % (nearby[0], ", ".join("%s = %s" % kv for kv in nearby[1].items()))
    if soft: txt += "; second-order margin (eigenvalues of the %sHessian of (LHS - RHS)/RHS): %s" % ("relative " if rel else "", ", ".join("%.3g" % e for e in soft[:4]))
    if tight: txt += ". VERY TIGHT: an estimate that is not exact to second order at the equality case (most AM-GM, Cauchy, Hölder, power-mean or tangent-line steps applied to whole terms) makes the inequality false; check every intermediate inequality numerically before using it"
    R.set(tightness={"at": {k: float(v) for k, v in argd.items()}, "eigen": soft[:6], "nearby": nearby[0] if nearby else None, "homogeneous": homog, "tight": bool(tight), "text": txt})

def _explain_counterexample(task, R, loc, g, free, elim, rest, rngs, Fg, cons_f, arg, t_end):
    """Replace the minimiser's float point by a simple exact one when there is one, and give both sides there."""
    pt = attempt(lambda: _nice_counterexample(task, g, free, elim, rest, rngs, Fg, cons_f, arg, min(t_end - 0.2, time.perf_counter() + 1.5)), 2.0, None)
    sd = _sides(task.get("goal"), loc)
    if pt is None:
        if arg is None or not sd: return
        pt = dict(zip(free, [sp.Float(v, 15) for v in arg]))
        for s_, val in elim.items(): pt[s_] = sp.sympify(val).subs(pt)
        exact = False
    else:
        exact = True
    order = [str(raw).partition(":")[0].strip() for raw in task.get("vars") or []]
    pt = dict(sorted(pt.items(), key=lambda kv: order.index(str(kv[0])) if str(kv[0]) in order else 99))
    where = ", ".join("%s = %s" % (str(s_), sp.sstr(v) if exact else "%.6g" % float(v)) for s_, v in pt.items())
    sides = ""
    if sd:
        Lv, Rv = sd[0].subs(pt), sd[1].subs(pt)
        sides = ": left side %s, right side %s" % (_num_text(sp.nsimplify(Lv) if exact else Lv), _num_text(sp.nsimplify(Rv) if exact else Rv))
    R.set(evidence="the inequality fails at " + where + sides + (" (exact point, checked to 50 digits)" if exact else ""),
          argmin={str(s_): float(v) for s_, v in pt.items()})
    if exact: R.set(counterexample={str(s_): _latex(v) for s_, v in pt.items()})

def _lossy_check(R, task, loc, f, syms_d, cons, mn_ok):
    """A true step whose two sides differ at the PROBLEM's equality case (task.equality_at) loses there: a chain
    through it can't reach a tight target. Also catches a step that is false at that point."""
    eq = task.get("equality_at")
    if not isinstance(eq, dict) or not eq: return
    if any(k not in eq for k in syms_d): return
    sd = _sides(task.get("goal"), loc)
    if not sd: return
    L, Rr = sd
    if L.is_number or Rr.is_number: return          # a sign fact (… > 0), not an estimate
    base = {syms_d[k]: sp.Float(float(eq[k]), 20) for k in syms_d}
    pts = [base]
    if task.get("equality_ray"):
        t = sp.Symbol("t", positive=True)
        for ce, op in cons:
            if op != "==": continue
            try:
                ray = sp.expand(ce.subs({s: t * v for s, v in base.items()}))
                for r_ in sp.Poly(ray, t).nroots(n=20):
                    if abs(sp.im(r_)) < 1e-12 and sp.re(r_) > 0: pts.append({s: v * sp.re(r_) for s, v in base.items()})
            except Exception:
                pass
    for P in pts:
        if any(not _in_domain(s, float(v), {}, False) for s, v in P.items()): continue
        if cons and not _constraints_ok(cons, P, 1e-7): continue
        Lv, Rv, fv = _evalf(L, P, 30), _evalf(Rr, P, 30), _evalf(f, P, 30)
        if Lv is None or Rv is None or fv is None: return
        scale = max(abs(Lv), abs(Rv), 1e-12)
        where = ", ".join("%s = %s" % (str(s), _num_text(sp.nsimplify(float(v), tolerance=1e-9, rational=True))) for s, v in P.items())
        if fv / scale < -1e-7:
            R.set(status="false", answer_latex="\\text{counterexample}", argmin={str(s): float(v) for s, v in P.items()},
                  counterexample={str(s): _latex(sp.nsimplify(float(v), tolerance=1e-9, rational=True)) for s, v in P.items()},
                  evidence="the inequality fails at the problem's equality case %s: left side %s, right side %s" % (where, _num_text(sp.Float(Lv, 15)), _num_text(sp.Float(Rv, 15))))
            return
        if fv / scale > 1e-6 and mn_ok:
            R.set(lossy={"at": {str(s): float(v) for s, v in P.items()}, "gap": fv / scale, "left": Lv, "right": Rv})
            R.note("true, but it is not an equality at the problem's equality case %s (left side %s, right side %s): it loses there, so a chain of estimates through it cannot reach a target that is an equality at that point" % (where, _num_text(sp.Float(Lv, 15)), _num_text(sp.Float(Rv, 15))))
        return

_PB = None
def _proof_bank():
    global _PB
    if _PB is None:
        try:
            import proof_bank as _m
            _PB = _m if _m.entries() else False
        except Exception:
            _PB = False
    return _PB or None

def _fc_cacheable(out):
    """Only plain proven / false results go into the fact cache. A result that carries its own proof (proof bank,
    SOS, substitution, interval ... with engine_proof / a stored solution) is not: a cache hit would drop that proof,
    and the proof bank already re-checks and caches its entries itself."""
    if out.get("engine_proof") or out.get("solution") or out.get("bank"):
        return False
    return str(out.get("certificate") or "") not in ("proof_bank", "sos_radical", "interval", "difference_substitution", "bernstein", "power_weights")
_FC = None
def _fact_cache():
    global _FC
    if _FC is None:
        try:
            import fact_cache as _m
            _FC = _m
        except Exception:
            _FC = False
    return _FC or None

BANK_SECONDS = 8.0    # the first match re-checks every certificate of the entry (cached for the worker's lifetime)
def _bank_lookup(task, R, syms, loc, t_end):
    """A goal (or a lemma of a stored proof) recognised in the verified proof bank: proven, with the stored solution."""
    pb = _proof_bank()
    if not pb: return False
    t0 = time.perf_counter()
    left = max(0.5, min(BANK_SECONDS, t_end - time.perf_counter() - 0.2))
    hit = attempt(lambda: pb.lookup(task, syms, loc, deadline=time.perf_counter() + left), left + 0.5, None)
    if not hit:
        return False
    if hit.get("failed"):
        R.method("proof bank", "not used", t0, "entry %s: %s" % (hit["entry"], hit["report"]))
        R.note("a stored proof matched, but its check failed (%s), so it was not used" % hit["report"])
        return False
    R.method("proof bank", "proved", t0, "entry %s, statement %s: %s" % (hit["entry"], hit["statement"], hit["report"]))
    R.set(status="proven", certificate="proof_bank",
          evidence="a stored proof of this statement, re-checked now (proof bank: %s)" % hit["report"],
          proof_bank={"entry": hit["entry"], "statement": hit["statement"], "equality": hit["equality"],
                      "renamed": hit["renamed"], "vi": hit["vi"], "en": hit["en"]})
    return True

_SR = None
def _sos_radical(task, R, loc, free, t_end):
    global _SR
    if _SR is None:
        try:
            import sos_radical as _m; _SR = _m
        except Exception:
            _SR = False
    if not _SR: return
    t0 = time.perf_counter()
    a, op, b = _split_rel(str(task.get("goal")))
    big, small = (_expr(a, loc), _expr(b, loc)) if op in (">=", ">") else (_expr(b, loc), _expr(a, loc))
    ren = dict(zip(free, _SR.ABC))
    try:
        res = _SR.prove(sp.sympify(big).xreplace(ren), sp.sympify(small).xreplace(ren), t_end - 0.3)
    except _SR.Stop as e:
        R.method("SOS with radicals", "stopped (%s)" % e, t0); return
    if not res:
        R.method("SOS with radicals", "not this form", t0); return
    text = res["text"]
    names = [str(v) for v in free]
    if names != ["a", "b", "c"]:
        text += "\n(Here a, b, c stand for %s.)" % ", ".join(names)
    R.method("SOS with radicals", "proved", t0)
    R.set(status="proven", certificate="sos_radical",
          evidence="an SOS proof found by the engine (Lagrange form, SOS criteria, local bounds, Buffalo Way + AM-GM), every identity and polynomial checked exactly",
          engine_proof={"en": text, "kind": "sos_radical"})

# ---------------------------------------------------------------- radicals: isolation and termwise bounds (2.18.0)
TW_SECONDS = 6.0          # the whole termwise attempt (top level); its sub-claims share it
TW_SUB_SECONDS = 2.5      # one sub-claim (a bound, a radical-free inequality)
_TW = None
def _has_radical(e):
    return any(p_.exp.is_Rational and not p_.exp.is_Integer for p_ in e.atoms(sp.Pow))

def _termwise(task, R, syms_d, f, cons, t_end):
    global _TW
    if _TW is None:
        try:
            import termwise as _m; _TW = _m
        except Exception:
            _TW = False
    if not _TW: return
    t0 = time.perf_counter()
    depth = int(task.get("_tw") or 0)
    deadline = min(t_end - 0.3, t0 + (TW_SECONDS if depth == 0 else TW_SUB_SECONDS))
    decl = []
    for v in syms_d.values():
        decl.append(str(v) + (":positive" if v.is_positive else ":nonnegative" if v.is_nonnegative else ""))
    def sub(expr, givens, dl):
        left = min(dl, t_end - 0.3) - time.perf_counter()
        if left < 0.3: return False
        names = {str(x) for x in expr.free_symbols}
        for ge, _op in givens: names |= {str(x) for x in ge.free_symbols}
        T = {"kind": "prove", "vars": [d for d in decl if d.split(":")[0] in names], "goal": sp.sstr(expr) + " >= 0",
             "given": [sp.sstr(ge) + " " + op_ + " 0" for ge, op_ in givens], "_tw": depth + 1}
        R2 = Result(T)
        try:
            prove(T, R2, min(left, TW_SUB_SECONDS))
        except Deadline:
            raise
        except Exception:
            return False
        return R2.out.get("status") == "proven"
    res = _TW.one_radical(f, cons, sub, deadline)
    if not res and depth == 0:                # quick to see that it doesn't apply, so before the numeric search for a slope
        res = _power_weights(f, cons, list(syms_d.values()), sub, deadline)
    if not res and depth == 0:
        res = _TW.termwise(f, list(syms_d.values()), cons, sub, deadline)
    if not res:
        R.method("radical isolation / termwise bounds", "no", t0); return
    name = {"power_weights": "termwise bounds by a share of a power sum", "termwise": "termwise bounds (tangent / secant line trick)", "radical_isolation": "one radical isolated"}[res["kind"]]
    R.method(name, "proved", t0)
    R.set(status="proven", certificate=res["kind"], evidence=name + ", every step checked exactly",
          engine_proof={"en": res["text"], "kind": res["kind"]})

# ---------------------------------------------------------------- exact subdivision of polynomial inequalities (step E3)
DS_SECONDS = 1.0          # native: 0.01-0.1 s when it works; the cap is for the ones where it doesn't
DS_WRITE_CASES, DS_WRITE_CHARS = 8, 2500
_DS = None
def _diffsub():
    global _DS
    if _DS is None:
        try:
            import diffsub as _m; _DS = _m
        except Exception:
            _DS = False
    return _DS or None

PRODUCT_SUBS = (("x*y/z^2", lambda x, y, z: (y * z / x ** 2, z * x / y ** 2, x * y / z ** 2)),
                ("x/y", lambda x, y, z: (x / y, y / z, z / x)),
                ("x^2/(y*z)", lambda x, y, z: (x ** 2 / (y * z), y ** 2 / (z * x), z ** 2 / (x * y))))

def _product_subs(f, cons, syms):
    """abc = k^3 (the only condition, three positive variables): f with a = k*yz/x^2 etc., a = k*x/y etc., a = k*x^2/(yz) etc.;
    each reaches every triple with that product. Yields (new f, new variables, the substitution as text)."""
    if len(cons) != 1 or cons[0][1] != "==" or len(syms) != 3 or not all(s.is_positive for s in syms): return
    try: P = sp.Poly(sp.expand(cons[0][0]), *syms)
    except Exception: return
    c1, c0 = P.coeff_monomial((1, 1, 1)), P.coeff_monomial(1)
    if len(P.terms()) != 2 or c1 == 0 or c0 == 0: return
    k = sp.root(-c0 / c1, 3)
    if not k.is_Rational or k <= 0: return
    v = sp.symbols("x y z", positive=True)
    for _name, fn in PRODUCT_SUBS:
        sub = {s: k * e for s, e in zip(syms, fn(*v))}
        yield f.subs(sub, simultaneous=True), list(v), ", ".join("%s = %s" % (s, sp.sstr(e)) for s, e in sub.items())

def _subdivide(g, free, rest, f, cons, syms, strict, deadline):
    """g >= 0 (g > 0 when strict) by difference substitution / Bernstein subdivision (diffsub.py), directly or after the
    substitutions for abc = k^3. Returns ("proven", certificate, text, number of cases) | ("false", {symbol: Rational}) | None."""
    D = _diffsub()
    if not D: return None
    def one(h, vs, cs, dl):
        num, den = sp.fraction(sp.together(h))
        num, den = sp.expand(num), sp.expand(den)
        if not num.is_polynomial(*vs) or not den.is_polynomial(*vs): return None
        note = ""
        if not (den.is_positive or (all(s.is_positive for s in vs) and all(c > 0 for c in sp.Poly(den, *vs).coeffs()))):
            r = D.prove(-den, vs, cs, dl, 200, strict=True) if den.is_polynomial(*vs) else None
            if r and r["status"] == "proven": num = -num
            else:
                r = D.prove(den, vs, cs, dl, 200, strict=True)
                if not (r and r["status"] == "proven"):
                    num = sp.expand(num * den); note = " (numerator times denominator, which has the sign of the fraction)"
        r = D.prove(num, vs, cs, dl, strict=strict)
        if r and r["status"] == "proven": r["text"] = "Clear denominators" + note + ". " + r["text"]
        return r
    r = one(g, list(free), list(rest), deadline)
    if r and r["status"] == "false":
        pt = r["point"]
        if all(bool(sp.Rel(e.subs(pt), 0, op)) for e, op in rest) and sp.nsimplify(g.subs(pt)) < 0: return ("false", pt)
        r = None
    if r: return ("proven", r["certificate"], r["text"], r["leaves"])
    for h, vs, text in _product_subs(f, cons, syms):
        if time.perf_counter() > deadline: return None
        r = one(h, vs, [], deadline)
        if r and r["status"] == "proven":
            return ("proven", r["certificate"], "Because of the condition on the product we may substitute %s with x, y, z > 0. " % text + r["text"], r["leaves"])
    return None

DS_NAMES = {"difference_substitution": "successive difference substitution", "bernstein": "Bernstein form with subdivision"}
def _set_subdivision(R, res, t0):
    _st, cert, text, cases = res
    R.method(DS_NAMES[cert], "proved", t0)
    R.set(status="proven", certificate=cert, evidence=DS_NAMES[cert] + ": %s; exact, and the certificate was checked again" % ("all coefficients are non-negative" if cases == 1 else "%d cases, in each of them all coefficients are non-negative" % cases))
    # a proof of a few cases can be written out by a person and goes into the prompts that write the solution; a long one
    # stays a certificate (like the Buffalo Way), so nobody is asked to write twenty cases
    if cases <= DS_WRITE_CASES and len(text) <= DS_WRITE_CHARS: R.set(engine_proof={"en": text, "kind": cert})
    else: R.set(certificate_text=text[:6000])

def _equal_point(g, free, rest, arg, rngs, explicit):
    """An exact point of the region where g = 0: it refutes a strict inequality. Only simple rational points are tried."""
    from fractions import Fraction as Fr
    cands = [[Fr(1)] * len(free), [Fr(0)] * len(free)]
    if arg is not None:
        vecs = [list(arg)] + [[v / arg[i] for v in arg] for i in range(len(arg)) if abs(arg[i]) > 1e-6]
        cands = [[Fr(float(v)).limit_denominator(d) for v in vec] for vec in vecs for d in (1, 2, 12, 60)] + cands
    seen = set()
    for c in cands:
        if tuple(c) in seen or not all(_in_domain(s, float(v), rngs, explicit) for s, v in zip(free, c)): continue
        seen.add(tuple(c))
        pt = {s: sp.Rational(v.numerator, v.denominator) for s, v in zip(free, c)}
        v = _evalf(g, pt, 40)
        if v is None or abs(v) > 1e-25 or not _constraints_ok(rest, pt): continue
        if _is_zero_exact(g.subs(pt), 1.0): return pt
    return None

def _power_weights(f, cons, syms, sub, deadline):
    if not cons: return _TW.power_weights(f, syms, sub, deadline)
    for h, vs, text in _product_subs(f, cons, syms):         # abc = k^3: homogeneous after the substitution
        if time.perf_counter() > deadline: return None
        def sub2(expr, givens, dl):                          # the new variables x, y, z are positive
            T = {"kind": "prove", "vars": ["%s:positive" % v for v in vs], "goal": sp.sstr(expr) + " >= 0",
                 "given": [sp.sstr(ge) + " " + op_ + " 0" for ge, op_ in givens], "_tw": 1}
            left = dl - time.perf_counter()
            if left < 0.3: return False
            R2 = Result(T)
            try: prove(T, R2, min(left, TW_SUB_SECONDS))
            except Deadline: raise
            except Exception: return False
            return R2.out.get("status") == "proven"
        res = _TW.power_weights(sp.powdenest(h, force=True), vs, sub2, deadline)
        if res:
            res["text"] = "Because of the condition on the product we may substitute %s with x, y, z > 0. " % text + res["text"]
            return res
    return None

# ---------------------------------------------------------------- escalation (2.13.0)
# Before the research loop reports a gap as open it hands the claim back with task["escalate"] = the strategies to
# try in order, with the whole time budget: the proof bank, the SOS module, a substitution x = t^2 for variables
# under square roots, and (Deep only) an interval-arithmetic proof ("proved by computer").
ESCALATE = ("bank", "sos", "subst", "lemmas", "interval")

def _subst(task, R, syms_d, loc, t_end):
    """x = t^2 for every variable that appears under a square root, then the ordinary prove on what is left."""
    a, op, b = _split_rel(str(task.get("goal")))
    e = _expr(a, loc) - _expr(b, loc)
    under = set()
    for p_ in e.atoms(sp.Pow):
        if p_.exp.is_Rational and not p_.exp.is_Integer and p_.exp.q % 2 == 0: under |= p_.base.free_symbols
    xs = [v for v in syms_d.values() if v in under and v.is_positive]
    if not xs: return False
    sub = {v: sp.Symbol(str(v), positive=True) ** 2 for v in xs}
    A2, B2 = sp.sympify(_expr(a, loc)).xreplace(sub), sp.sympify(_expr(b, loc)).xreplace(sub)
    if any(p_.exp.is_Rational and not p_.exp.is_Integer and p_.exp.q % 2 == 0 for p_ in (A2 - B2).atoms(sp.Pow)) and \
            len((A2 - B2).atoms(sp.Pow)) >= len(e.atoms(sp.Pow)):
        return False                                        # no square root went away
    t2 = dict(task, goal="%s %s %s" % (sp.sstr(A2), op, sp.sstr(B2)), given=[sp.sstr(_rel(g, loc)[0].xreplace(sub)) + " " + _rel(g, loc)[1] + " 0" for g in task.get("given") or []])
    t2.pop("escalate", None); t2.pop("interval", None)
    R2 = Result(t2)
    try:
        with budget(max(0.5, t_end - time.perf_counter())):
            prove(t2, R2, max(0.5, t_end - time.perf_counter() - 0.2))
    except Deadline:
        pass
    if R2.out["status"] != "proven": return False
    names = ", ".join("%s = %s^2" % (v, v) for v in xs)
    inner = (R2.out.get("engine_proof") or {}).get("en") or R2.out.get("evidence") or R2.out.get("certificate") or ""
    R.set(status="proven", certificate="substitution", evidence="substituting %s (each > 0) removes the square roots; the result is proved: %s" % (names, R2.out.get("certificate")),
          engine_proof={"en": "Substitute %s (each variable stays positive). The inequality becomes %s, which is proved: %s" % (names, t2["goal"], inner), "kind": "substitution"})
    return True

def _interval(task, R, syms_d, loc, t_end):
    try:
        import ivproof, sos_radical as SR
    except Exception:
        return False
    syms = list(syms_d.values())
    if len(syms) != 3 or not all(v.is_positive for v in syms) or task.get("given"): return False
    a, op, b = _split_rel(str(task.get("goal")))
    if op not in (">=", "<=", ">", "<"): return False
    big, small = (_expr(a, loc), _expr(b, loc)) if op in (">=", ">") else (_expr(b, loc), _expr(a, loc))
    ren = dict(zip(syms, SR.ABC))
    prep, why = ivproof.prepare(sp.sympify(big).xreplace(ren), sp.sympify(small).xreplace(ren))
    if not prep:
        R.note("interval proof: " + why); return False
    f, M, eq = prep
    if eq and op in (">", "<"): return False                # strict, but equal at a = b = c
    txt = ivproof.prove(f, SR.ABC, eq, t_end - 0.2)
    if not txt: return False
    names = [str(v) for v in syms]
    R.set(status="proven", certificate="interval",
          evidence="proved by computer: interval arithmetic with outward rounding (branch and bound, Hessian at the equality case)",
          engine_proof={"en": ("Multiply both sides by M = %s > 0: it is f >= 0 with f = %s. " % (sp.sstr(M), sp.sstr(f)) if M != 1 else "") + txt +
                        ("" if names == ["a", "b", "c"] else " (Here a, b, c stand for %s.)" % ", ".join(names)), "kind": "interval", "computer": True})
    return True

def _escalate(task, R, syms_d, loc, budget_s):
    t_end = time.perf_counter() + budget_s
    syms = list(syms_d.values())
    a, op, b = _split_rel(str(task.get("goal")))
    log = []
    for st in [x for x in task.get("escalate") or [] if x in ESCALATE]:
        if time.perf_counter() > t_end - 0.5: break
        t0 = time.perf_counter()
        ok = False
        try:
            if st == "bank":
                ok = _bank_lookup(task, R, syms, loc, t_end)
            elif st == "sos":
                if op in (">=", "<=") and len(syms) == 3 and all(v.is_positive for v in syms) and not task.get("given"):
                    _sos_radical(task, R, loc, syms, t_end)
                    ok = R.out.get("status") == "proven"
            elif st == "subst":
                ok = _subst(task, R, syms_d, loc, t_end)
            elif st == "lemmas":                       # the ordinary prove again, with every lemma and more time
                t2 = dict(task); t2.pop("escalate", None); t2["extended_lemmas"] = True
                prove(t2, R, max(1.0, t_end - time.perf_counter() - 0.3))
                ok = R.out.get("status") == "proven"
            elif st == "interval":
                ok = _interval(task, R, syms_d, loc, t_end)
        except (Deadline, Exception) as e:
            if isinstance(e, Deadline): log.append({"strategy": st, "result": "time", "seconds": round(time.perf_counter() - t0, 2)}); break
            ok = False
        log.append({"strategy": st, "result": "proved" if ok else "no", "seconds": round(time.perf_counter() - t0, 2)})
        if ok: break
    R.set(escalation=log)
    if R.out.get("status") != "proven":
        R.set(status="unknown", message="no engine strategy proved it (" + ", ".join(x["strategy"] for x in log) + ")")

def prove(task, R, budget_s):
    syms_d = _symbols(task); loc = _locals(syms_d); syms = list(syms_d.values())
    if task.get("escalate"):
        return _escalate(task, R, syms_d, loc, budget_s)
    # Proven-fact cache (Job 7): O(1) hit when assumptions are the same or stronger
    fc = _fact_cache()
    if fc is not None and not task.get("equality_at"):
        t_fc = time.perf_counter()
        hit = attempt(lambda: fc.lookup_task(task), 0.15, None)
        if hit and hit.get("status") in ("proven", "false"):
            if hit["status"] == "proven":
                R.set(status="proven", certificate=hit.get("certificate") or "exact",
                      evidence=hit.get("evidence") or ("cached proof (%s)" % (hit.get("certificate") or "exact")),
                      from_cache=True)
                R.method("fact cache", "hit", t_fc, hit.get("certificate") or "proven")
            else:
                R.set(status="false", answer_latex="\\text{counterexample}",
                      evidence=hit.get("evidence") or "cached counterexample", from_cache=True)
                if hit.get("counterexample"): R.set(counterexample=hit["counterexample"])
                if hit.get("argmin"): R.set(argmin=hit["argmin"])
                R.method("fact cache", "hit (false)", t_fc)
            return
    e, op = _rel(task.get("goal"), loc)
    cons = [_rel(g, loc) for g in task.get("given") or []]
    t_end = time.perf_counter() + budget_s
    rnd = random.Random(11)
    if op == "==":
        return prove_identity(task, R, budget_s, e, syms, cons)
    if op not in (">=", ">", "<=", "<"): raise BadInput("goal must be an inequality or an identity")
    if not task.get("_bound_check") and _bank_lookup(task, R, syms, loc, t_end):
        return
    f = e if op in (">=", ">") else -e                       # want f >= 0 (or > 0)
    strict = op in (">", "<")
    g, rest, free, elim = _eliminate_equalities(f, cons, syms)
    rngs = _ranges(task, syms_d)
    cons_f = []
    for ce, cop in rest:
        F_ = _lam(ce, free)
        cons_f.append((lambda F_, cop: (lambda *x: (lambda v: (math.isfinite(v) and ((cop == ">" and v > 0) or (cop == ">=" and v >= -1e-12) or (cop == "<" and v < 0) or (cop == "<=" and v <= 1e-12) or (cop == "!=" and abs(v) > 1e-12) or (cop == "==" and abs(v) < 1e-7))) or False)(F_(*x))))(F_, cop))
    # --- numeric: search for a counterexample and the equality case
    t0 = time.perf_counter()
    Fg = _lam(g, free)
    quick = task.get("_bound_check")      # called from extremum: the minimum is already known, so search briefly
    v, st = timed(lambda: _minimise(Fg, free, rngs, cons_f, time.perf_counter() + (0.6 if quick else min(budget_s * 0.35, 8)), rnd, starts=8 if quick else 60), 1.0 if quick else min(budget_s * 0.4, 9))
    if v is None or v[1] is None:
        R.method("numeric minimum search", st if v is None else "no valid point", t0)
        mn, arg = None, None
    else:
        mn, arg = float(v[0]), [float(t) for t in v[1]]
        R.method("numeric minimum search", "ok", t0, "smallest value %.6g" % mn)
    argd = {str(s): float(x) for s, x in zip(free, arg)} if arg is not None else {}
    for s, val in elim.items():
        if arg is not None: argd[str(s)] = float(sp.N(val.subs(dict(zip(free, [float(x) for x in arg])))))
    if mn is not None and mn < -1e-7:
        R.set(status="false", min=mn, argmin=argd, answer_latex="\\text{counterexample}",
              evidence="the inequality fails at " + ", ".join("%s = %.6g" % kv for kv in argd.items()))
        if not quick:
            _explain_counterexample(task, R, loc, g, free, elim, rest, rngs, Fg, cons_f, arg, t_end)
        return
    if not quick and (mn is None or mn >= -1e-7):
        # the minimiser can stop at the equality case and miss a negative region: small exact points as a second net
        pt = attempt(lambda: _nice_counterexample(task, g, free, elim, rest, rngs, Fg, cons_f, arg, time.perf_counter() + 0.8), 1.0, None)
        if pt:
            R.method("simple exact points", "counterexample", t0)
            R.set(status="false", answer_latex="\\text{counterexample}")
            _explain_counterexample(task, R, loc, g, free, elim, rest, rngs, Fg, cons_f, [float(pt[s_]) for s_ in free], t_end)
            return
    explicit = isinstance(task.get("range"), dict) and bool(task.get("range"))
    if strict and mn is not None and abs(mn) < 1e-6:
        # a strict inequality whose two sides are EQUAL somewhere is false: look for that point exactly
        pt = attempt(lambda: _equal_point(g, free, rest, arg, rngs, explicit), 1.5, None)
        if pt:
            for s_, val in elim.items(): pt[s_] = sp.nsimplify(sp.sympify(val).subs(pt))
            R.method("exact equality point", "counterexample", t0)
            R.set(status="false", min=0.0, answer_latex="\\text{counterexample}", argmin={str(s_): float(v_) for s_, v_ in pt.items()},
                  counterexample={str(s_): _latex(v_) for s_, v_ in pt.items()},
                  evidence="the strict inequality fails at %s: both sides are equal there (exact point)" % ", ".join("%s = %s" % (s_, sp.sstr(v_)) for s_, v_ in pt.items()))
            return
    if mn is not None and strict and abs(mn) < 1e-9:
        R.note("the difference reaches 0 numerically: the strict inequality may fail at the equality point")
    equality = mn is not None and abs(mn) < 1e-7
    R.set(status="holds_numerically" if mn is not None else "unknown", min=mn, argmin=argd, equality=equality)
    if equality:
        R.set(equality_case={k: _latex(attempt(recognise, 0.5, None, mpmath.mpf(v_), 2, 200, 1e-6) or sp.Float(v_, 6)) for k, v_ in argd.items()})
    if not quick and task.get("equality_at"):
        attempt(lambda: _lossy_check(R, task, loc, f, syms_d, cons, True), 2.0, None)
        if R.out["status"] == "false": return
    if equality and not quick and not task.get("step") and 1 <= len(free) <= 4 and time.perf_counter() < t_end - 1.0:
        attempt(lambda: _tightness(R, task, loc, f, free, elim, Fg, cons_f, argd, arg), 1.5, None)
    # --- exact subdivision (difference substitution / Bernstein): 0.01-0.1 s when it applies. A classical certificate below
    # is easier to read, so it is still tried, but briefly when the proof is already there
    ds = None
    if time.perf_counter() < t_end - 0.5 and 1 <= len(free) <= 4 and g.is_rational_function(*free):
        t0 = time.perf_counter()
        ds = attempt(lambda: _subdivide(g, free, rest, f, cons, syms, strict, min(t_end - 0.3, time.perf_counter() + DS_SECONDS)), min(DS_SECONDS + 0.3, t_end - time.perf_counter() - 0.2), None)
        if ds and ds[0] == "false":
            pt = dict(ds[1])
            if all(_in_domain(s_, float(v_), rngs, explicit) for s_, v_ in pt.items()):
                for s_, val in elim.items(): pt[s_] = sp.nsimplify(sp.sympify(val).subs(pt))
                R.method("exact subdivision", "counterexample", t0)
                R.set(status="false", answer_latex="\\text{counterexample}", argmin={str(s_): float(v_) for s_, v_ in pt.items()},
                      counterexample={str(s_): _latex(v_) for s_, v_ in pt.items()},
                      evidence="the inequality fails at %s (exact point, found by subdivision; exact arithmetic)" % ", ".join("%s = %s" % (s_, sp.sstr(v_)) for s_, v_ in pt.items()))
                return
            ds = None
    # --- certificates, cheapest first
    def denom_sign_ok(den):
        if den.is_positive: return True
        try:
            Pd = sp.Poly(sp.expand(den), *free)
            return all(c > 0 for c in Pd.coeffs()) and all(s.is_positive for s in free)
        except Exception:
            return False
    def certs():
        num, den = sp.fraction(sp.together(sp.expand(g) if g.is_polynomial(*free) else g))
        num = sp.expand(num)
        if not denom_sign_ok(den):
            # move a negative-or-unknown denominator: multiply by den^2 keeps the sign of the fraction
            num, den = sp.expand(num * den), sp.expand(den ** 2)
        if not num.is_polynomial(*free):
            return None, "not a polynomial after clearing denominators (roots or absolute values: substitute first)"
        allpos = all(s.is_positive or s.is_nonnegative for s in free) and not rest
        if allpos and _cert_positive_coeffs(num, free):
            return "positive_coefficients", "after clearing positive denominators every coefficient is non-negative"
        if len(free) == 1:
            s = free[0]
            if True:
                if _cert_univariate(num, den, s, 0 if (s.is_positive or s.is_nonnegative) else None, rest, strict):
                    return "sturm", "one variable: the numerator has no real root of odd multiplicity in the domain (Sturm count) and is positive at a test point"
        if not rest and len(free) <= 4 and time.perf_counter() < t_end - 0.5 and not (ds and sp.Poly(num, *free).total_degree() > 6):
            cap_s = max(0.5, min(1.0 if ds else 6.0, (t_end - time.perf_counter()) * 0.5))
            sres = attempt(_try_sos, cap_s, None, num, free, allpos, time.perf_counter() + cap_s)
            if sres:
                cert, W, mult = sres
                R.set(sos=_sos_text(cert, W, free, allpos, mult))
                return "sos", "sum of squares (SOS), checked exactly: after clearing positive denominators the numerator P satisfies " + _sos_text(cert, W, free, allpos, mult)
        if allpos and len(free) <= 4 and _cert_buffalo(num, free):
            return "buffalo_way", "Buffalo Way: for every ordering of the variables, writing each as the smaller plus a non-negative gap gives only non-negative coefficients"
        if allpos and not ds and len(free) <= 4 and time.perf_counter() < t_end - 0.5:
            am = attempt(lambda: _ineq_lib().cert_amgm(num, list(free), time.perf_counter() + min(4.0, (t_end - time.perf_counter()) * 0.3)), max(0.5, min(5.0, (t_end - time.perf_counter()) * 0.35)), None)
            if am:
                return "buffalo_amgm", "Buffalo Way + weighted AM-GM (exact rational weights): " + am
        # homogenise with a linear equality L = k (a+b+c = 3 etc.): every monomial of degree j is multiplied by
        # (L/k)^(D-j); on the constraint surface nothing changes, and the result is homogeneous in ALL variables
        lin = [(ce, op) for ce, op in cons if op == "=="]
        if lin and all(s.is_positive or s.is_nonnegative for s in syms) and len(syms) <= 4:
            fe = f
            for ce, _op in lin[:1]:
                Lp = sp.Poly(sp.expand(ce), *syms)
                if Lp.total_degree() == 1:
                    k = -Lp.coeff_monomial(1)
                    L = sp.expand(ce + k)
                    if k != 0:
                        nf, df = sp.fraction(sp.together(fe))
                        P = sp.Poly(sp.expand(nf), *syms); Q = sp.Poly(sp.expand(df), *syms)
                        D = max(P.total_degree(), Q.total_degree())
                        def hom(Pp):
                            return sp.expand(sum(c * sp.prod([v_ ** e_ for v_, e_ in zip(syms, m)]) * (L / k) ** (D - sum(m)) for m, c in Pp.terms()))
                        hn, hd = hom(P), hom(Q)
                        if all(c > 0 for c in sp.Poly(hd, *syms).coeffs()) or hd.is_positive:
                            if _cert_positive_coeffs(hn, syms):
                                return "positive_coefficients", "using %s = %s to make the inequality homogeneous, every coefficient is non-negative" % (sp.sstr(L), sp.sstr(k))
                            if _cert_buffalo(hn, syms):
                                return "buffalo_way", "using %s = %s to make the inequality homogeneous, the Buffalo Way (each variable = the smaller one + a non-negative gap, for every ordering) gives only non-negative coefficients" % (sp.sstr(L), sp.sstr(k))
        # product constraint xyz = k^3 (or xy = k^2): the classical substitution x = k·a/b, y = k·b/c, z = k·c/a
        prod = [(ce, op) for ce, op in cons if op == "=="]
        if prod and all(s.is_positive for s in syms) and len(syms) in (2, 3):
            ce = sp.expand(prod[0][0])
            Pp = sp.Poly(ce, *syms)
            terms = Pp.terms()
            mono = [m for m, c in terms if sum(m) > 0]
            if len(terms) == 2 and len(mono) == 1 and all(e == 1 for e in mono[0]):
                k_ = -Pp.coeff_monomial(1) / Pp.coeff_monomial(mono[0])
                root = sp.root(k_, len(syms))
                if k_ > 0 and root.is_Rational:
                    abc = sp.symbols("p q r", positive=True)[:len(syms)]
                    sub = {syms[i]: root * abc[i] / abc[(i + 1) % len(syms)] for i in range(len(syms))}
                    hn, hd = sp.fraction(sp.together(f.subs(sub)))
                    hn, hd = sp.expand(hn), sp.expand(hd)
                    if hd.is_positive or all(c > 0 for c in sp.Poly(hd, *abc).coeffs()):
                        if _cert_positive_coeffs(hn, abc):
                            return "positive_coefficients", "substituting %s, every coefficient is non-negative" % ", ".join("%s = %s" % (k, sp.sstr(v)) for k, v in sub.items())
                        if _cert_buffalo(hn, abc):
                            return "buffalo_way", "substituting %s (allowed because the product is %s), the Buffalo Way gives only non-negative coefficients" % (", ".join("%s = %s" % (k, sp.sstr(v)) for k, v in sub.items()), sp.sstr(k_))
        return None, "no certificate found among: positive coefficients, Sturm (one variable), Buffalo Way, homogenising with the constraint, the substitution for a product constraint"
    t0 = time.perf_counter(); weak = None
    if time.perf_counter() < t_end - 0.3:
        v, st = timed(certs, max(0.5, min(2.5, t_end - time.perf_counter()) if ds else t_end - time.perf_counter()))
        if v is None:
            R.method("certificates", st, t0)
        else:
            name, msg = v
            R.method("certificates", "proved" if name else "none", t0, msg)
            if name and (mn is None or mn > -1e-7):
                # these certificates show >= 0. For a strict goal that is not enough: positive coefficients with positive
                # variables and the Sturm test (asked for no root at all) do show > 0, the others need the strict subdivision
                if not strict or name == "sturm" or (name == "positive_coefficients" and all(s_.is_positive for s_ in syms)):
                    R.set(status="proven", certificate=name, evidence=msg)
                elif not ds:
                    weak = (name, msg)
    if ds and R.out["status"] != "proven":
        _set_subdivision(R, ds, t0)
    if weak and R.out["status"] != "proven" and time.perf_counter() < t_end - 0.5:
        # strict goal: leave a margin. num - d*S >= 0 with d > 0 and S > 0 everywhere shows num > 0
        def margin():
            num, den = sp.fraction(sp.together(g)); num = sp.expand(num)
            if not denom_sign_ok(den): num = sp.expand(num * den)
            allpos = all(s_.is_positive for s_ in free); P = sp.Poly(num, *free); deg_ = P.total_degree()
            if rest or (P.is_homogeneous and not (allpos and deg_ > 0)): return None
            S = sum(s_ ** deg_ for s_ in free) if P.is_homogeneous else sp.Integer(1)
            for d_ in (sp.Rational(1, 10), sp.Rational(1, 1000)):
                Q = sp.expand(num - d_ * S)
                if allpos and _cert_buffalo(Q, free): return d_, S, "Buffalo Way"
                if attempt(_try_sos, 1.0, None, Q, free, allpos, time.perf_counter() + 1.0): return d_, S, "sum of squares"
            return None
        mg = attempt(margin, min(3.0, max(0.5, t_end - time.perf_counter() - 0.3)), None)
        if mg:
            R.set(status="proven", certificate="strict_margin", evidence="after clearing denominators the difference stays >= 0 when %s*(%s) > 0 is subtracted from it (%s, exact), so it is > 0" % (mg[0], sp.sstr(mg[1]), mg[2]))
    if weak and R.out["status"] != "proven":
        R.note("with >= instead of > it is proved exactly (%s: %s); that the two sides are never equal was only checked numerically" % weak)
    # one radical isolated and raised to its power; bounds term by term (tangent / secant line trick) (2.18.0)
    if R.out["status"] == "holds_numerically" and not quick and not strict and int(task.get("_tw") or 0) < 2 \
            and time.perf_counter() < t_end - 0.8 and _has_radical(f):
        attempt(lambda: _termwise(task, R, syms_d, f, cons, t_end), max(0.5, min(TW_SECONDS + 0.5, t_end - time.perf_counter() - 0.3)), None)
    # lemma library (NeqLIPS scaling lemmas): chains of AM-GM / Cauchy / Hölder / Schur ... steps, each new goal
    # screened on sample points, closed by the certificates above (2.7.0)
    # SOS for symmetric 3-variable inequalities with radicals (2.12.0): Lagrange form -> S_a, S_b, S_c -> local bounds.
    # Before the lemma search: it recognises its form in ~0.1 s, and the lemma search is lossy on tight radical goals.
    if R.out["status"] == "holds_numerically" and not quick and not rest and not elim and not strict and len(free) == 3 \
            and all(s_.is_positive for s_ in free) and time.perf_counter() < t_end - 1.0 \
            and any(p_.exp.is_Rational and not p_.exp.is_Integer for p_ in g.atoms(sp.Pow)):
        attempt(lambda: _sos_radical(task, R, loc, free, t_end), max(0.5, t_end - time.perf_counter() - 0.3), None)
    # theorem KB (Job 6): instantiate + backward-chain general theorems (algebra, NT, trig, metric geometry, inequalities)
    if R.out["status"] == "holds_numerically" and not quick and time.perf_counter() < t_end - 0.5:
        def _try_kb():
            import theorem_kb
            kb_deadline = min(t_end - 0.3, time.perf_counter() + 0.45)
            res = theorem_kb.prove_task(task, deadline=kb_deadline, max_depth=1, skip_ineq_lib=True)
            if res and res.get("status") == "proven":
                R.set(status="proven", certificate="theorem_chain", evidence=res["evidence"], theorem_chain=res)
                R.method("theorem KB", "proved", t0, res["theorem_name"])
        t0 = time.perf_counter()
        attempt(_try_kb, min(0.6, max(0.3, t_end - time.perf_counter() - 0.3)), None)
    if R.out["status"] == "holds_numerically" and not quick and not strict and not rest and not elim and time.perf_counter() < t_end - 1.0:
        # not for strict goals: the last step of a chain only shows >=
        attempt(lambda: _lemma_search(task, R, loc, free, rngs, argd, rnd, t_end), max(0.5, t_end - time.perf_counter() - 0.3), None)
    if strict and R.out["status"] == "proven" and R.out.get("notes"):       # the early warning is settled
        R.out["notes"] = [n_ for n_ in R.out["notes"] if not n_.startswith("the difference reaches 0 numerically")]
    # SOS-Schur hint for three symmetric variables: report the Schur-like decomposition test numerically
    if R.out["status"] != "proven" and len(free) == 3 and equality:
        R.note("equality at %s: try SOS / Schur / tangent-line around that point" % ", ".join("%s=%.4g" % kv for kv in argd.items()))
    if fc is not None and R.out.get("status") in ("proven", "false") and not R.out.get("from_cache") and _fc_cacheable(R.out):
        attempt(lambda: fc.store_task(task, R.out), 0.15, None)

def prove_identity(task, R, budget_s, e, syms, cons):
    t0 = time.perf_counter()
    rnd = random.Random(3)
    worst, got = 0.0, 0
    rngs = _ranges(task, _symbols(task))
    for _ in range(40):
        if got >= 8: break
        subs = {s: sp.Rational(rnd.randint(1, 10 ** 6), 10 ** 6) * sp.Rational(int((rngs[s][1] - rngs[s][0]) * 1000), 1000) + sp.Rational(int(rngs[s][0] * 1000), 1000) for s in syms}
        if not _constraints_ok(cons, subs): continue
        v = _evalf(e, subs, 40)
        if v is None: continue
        got += 1; worst = max(worst, abs(v))
    R.method("random 40-digit test at %d points" % got, "ok", t0, "largest |difference| %.3g" % worst)
    if got and worst > 1e-25:
        R.set(status="false", evidence="the two sides differ, e.g. by %.6g" % worst); return
    t0 = time.perf_counter()
    z = _is_zero_exact(e, max(1.0, budget_s * 0.7)) if not cons else None
    R.method("exact simplification", "proved" if z else "not finished", t0)
    if not z and budget_s > 0.5:
        t_kb = time.perf_counter()
        def _try_kb_id():
            import theorem_kb
            res = theorem_kb.prove_task(task, seconds=min(2.0, budget_s * 0.45))
            if res and res.get("status") == "proven":
                R.set(status="proven", certificate="theorem_chain", evidence=res["evidence"], theorem_chain=res)
                R.method("theorem KB", "proved", t_kb, res["theorem_name"])
                return True
            return False
        if attempt(_try_kb_id, min(2.2, max(0.5, budget_s * 0.5)), False):
            fc = _fact_cache()
            if fc is not None and R.out.get("status") == "proven" and not R.out.get("from_cache") and _fc_cacheable(R.out):
                attempt(lambda: fc.store_task(task, R.out), 0.15, None)
            return
    R.set(status="proven" if z else ("holds_numerically" if got else "unknown"),
          evidence="the difference simplifies to 0 exactly" if z else "zero to 30+ digits at %d random points" % got)
    fc = _fact_cache()
    if fc is not None and R.out.get("status") in ("proven", "false") and not R.out.get("from_cache") and _fc_cacheable(R.out):
        attempt(lambda: fc.store_task(task, R.out), 0.15, None)

# ================================================================ EXTREMUM
def extremum(task, R, budget_s):
    syms_d = _symbols(task); loc = _locals(syms_d); syms = list(syms_d.values())
    want = (task.get("want") or "min").lower()
    obj = _expr(task.get("goal"), loc)
    cons = [_rel(g, loc) for g in task.get("given") or []]
    f = obj if want.startswith("min") else -obj
    g, rest, free, elim = _eliminate_equalities(f, cons, syms)
    rngs = _ranges(task, syms_d)
    rnd = random.Random(5)
    t_end = time.perf_counter() + budget_s
    cons_f = []
    for ce, cop in rest:
        F_ = _lam(ce, free)
        cons_f.append((lambda F_, cop: (lambda *x: (lambda v: (math.isfinite(v) and ((cop == ">" and v > 0) or (cop == ">=" and v >= -1e-12) or (cop == "<" and v < 0) or (cop == "<=" and v <= 1e-12) or (cop == "==" and abs(v) < 1e-7))) or False)(F_(*x))))(F_, cop))
    t0 = time.perf_counter()
    v, st = timed(lambda: _minimise(_lam(g, free), free, rngs, cons_f, time.perf_counter() + min(budget_s * 0.4, 9), rnd, starts=80), min(budget_s * 0.45, 10))
    if v is not None and v[1] is not None: v = (float(v[0]), [float(t) for t in v[1]])
    if v is None or v[1] is None:
        R.method("numeric optimisation", st, t0); R.set(status="unknown"); return
    mn, arg = v
    R.method("numeric optimisation", "ok", t0, "%s ≈ %.10g" % (want, mn if want.startswith("min") else -mn))
    # is it on the boundary of the search box? then it may be an infimum / unbounded
    edge = any(abs(float(x) - rngs[s][0]) < 1e-6 or abs(float(x) - rngs[s][1]) < 1e-6 for s, x in zip(free, arg))
    # polish the value with 40 digits at the recognised point
    point = {}
    for s, x in zip(free, arg):
        r = attempt(recognise, 0.6, None, mpmath.mpf(float(x)), 2, 200, 1e-6)
        point[s] = r if r is not None and abs(float(sp.N(r)) - float(x)) < 1e-5 else sp.Float(float(x), 15)
    val_exact = None
    t0 = time.perf_counter()
    def exact_val():
        val = sp.nsimplify(sp.simplify(g.subs(point))) if all(not isinstance(p, sp.Float) for p in point.values()) else None
        if val is not None and abs(float(sp.N(val)) - mn) < 1e-6: return val
        return recognise(mpmath.mpf(mn), maxdeg=4, tol=1e-8)
    val_exact = attempt(exact_val, min(3.0, max(0.5, t_end - time.perf_counter())), None)
    if val_exact is not None and abs(float(sp.N(val_exact)) - mn) > 1e-6: val_exact = None
    R.method("exact value", "ok" if val_exact is not None else "not recognised", t0, _latex(val_exact) if val_exact is not None else "")
    # Lagrange / critical points exactly (small problems)
    if val_exact is None and len(free) <= 2 and not rest and time.perf_counter() < t_end - 1:
        t0 = time.perf_counter()
        def lag():
            crit = sp.solve([sp.diff(g, s) for s in free], free, dict=True)
            best = None
            for c in crit:
                vv = g.subs(c)
                fv = _evalf(vv, {}, 30)
                if fv is not None and abs(fv - mn) < 1e-6: best = sp.nsimplify(sp.simplify(vv)); break
            return best
        val_exact = attempt(lag, min(4.0, t_end - time.perf_counter()), None)
        R.method("critical points (derivative = 0)", "ok" if val_exact is not None else "not finished", t0)
    sign = 1 if want.startswith("min") else -1
    ans = (sign * val_exact) if val_exact is not None else None
    argd = {str(s): (_latex(point[s]) if not isinstance(point[s], sp.Float) else "%.8g" % float(point[s])) for s in free}
    for s, val in elim.items():
        try: argd[str(s)] = _latex(sp.nsimplify(val.subs(point)))
        except Exception: pass
    R.set(status="value_numeric", value_float=sign * mn, at=argd, on_box_edge=edge,
          answer_latex=_latex(ans) if ans is not None else "%.10g" % (sign * mn))
    if ans is not None:
        R.set(status="value_recognised", value_latex=_latex(ans))
        # prove the bound: obj - ans >= 0 (min) or ans - obj >= 0 (max)
        sub = dict(task); sub["_bound_check"] = True; sub["goal"] = ("(%s) - (%s) >= 0" if want.startswith("min") else "(%s) - (%s) >= 0") % ((task.get("goal"), sp.sstr(ans)) if want.startswith("min") else (sp.sstr(ans), task.get("goal")))
        R2 = Result(sub)
        if time.perf_counter() < t_end - 0.5:
            try:
                prove(sub, R2, max(0.5, t_end - time.perf_counter()))
            except (BadInput, Exception) as ex:
                R2.set(status="unknown")
            R.out["methods"] += [dict(m, name="bound: " + m["name"]) for m in R2.out["methods"]]
            if R2.out["status"] == "proven":
                R.set(status="value_proven", certificate=R2.out.get("certificate"), evidence="the bound holds by " + str(R2.out.get("evidence")) + " and is attained at " + ", ".join("%s = %s" % kv for kv in argd.items()))
            elif R2.out["status"] == "false":
                R.set(status="value_numeric", notes=R.out["notes"] + ["the recognised value fails as a bound; trust only the numeric value"])
    if edge:
        R.note("the optimum sits on the edge of the search box: the true " + want + " may not be attained (infimum/supremum) or may lie outside the box")

# ================================================================ EVALUATE (expressions, sums, limits, integrals)
def evaluate(task, R, budget_s):
    syms_d = _symbols(task); loc = _locals(syms_d)
    e = _expr(task.get("goal"), loc)
    t_end = time.perf_counter() + budget_s
    # numeric first: 50 digits
    t0 = time.perf_counter()
    def num():
        if isinstance(e, sp.Sum) and any(l[2] == sp.oo for l in e.limits):
            mpmath.mp.dps = 30
            return sp.Float(sp.N(e, 30), 30)
        if isinstance(e, sp.Limit):
            return sp.N(e.doit(), 30)
        return sp.N(e, 50)
    v, st = timed(num, min(budget_s * 0.35, 6))
    vf = None
    if v is not None:
        try: vf = complex(v)
        except Exception: vf = None
    R.method("numeric value (50 digits)", "ok" if vf is not None else st, t0, "" if vf is None else "%.15g" % vf.real)
    # exact
    t0 = time.perf_counter()
    def ex():
        w = e.doit() if hasattr(e, "doit") else e
        if sp.count_ops(w) < 300: w = sp.simplify(w)
        if any(isinstance(q, sp.Pow) and q.exp == sp.Rational(1, 2) for q in w.atoms(sp.Pow)):
            w2 = sp.radsimp(denest(sp.sqrtdenest(w)))
            if sp.count_ops(w2) <= sp.count_ops(w): w = sp.simplify(w2) if sp.count_ops(w2) < 120 else w2
        return w
    w, st = timed(ex, max(0.5, min(budget_s * 0.45, t_end - time.perf_counter())))
    R.method("exact evaluation", "ok" if w is not None else st, t0, _latex(w) if w is not None else "")
    exact = None
    if w is not None and w.is_number and not w.has(sp.Sum, sp.Integral, sp.Limit):
        wf = _evalf(w, {}, 40)
        if vf is None or (wf is not None and abs(wf - vf.real) < 1e-12 * (1 + abs(vf.real))):
            exact = w
        else:
            R.note("SymPy's exact form disagrees with the numeric value; it was discarded")
    if exact is None and vf is not None and abs(vf.imag) < 1e-20:
        r = attempt(lambda: recognise(mpmath.mpf(str(sp.re(v)))), 3.0, None)
        if r is not None:
            exact = r; R.method("recognised from the digits", "ok", time.perf_counter(), _latex(r))
    if exact is not None:
        R.set(status="value_exact", answer_latex=_latex(exact), value_float=float(sp.N(sp.re(exact), 15)))
    elif vf is not None:
        R.set(status="value_numeric", value_float=vf.real, answer_latex="%.12g" % vf.real)
    if task.get("claim"):
        try:
            c = _expr(task["claim"], loc)
            cv = _evalf(c, {}, 40)
            R.set(claim_check={"matches": cv is not None and vf is not None and abs(cv - vf.real) < 1e-9 * (1 + abs(vf.real))})
        except Exception:
            pass

# ================================================================ SEQUENCES
def _constant_linear_recurrence(body, offsets, symbols):
    """Return exact rational coefficients for a homogeneous/affine linear recurrence."""
    if not offsets:
        return None
    try:
        variables = [symbols[k] for k in offsets]
        poly = sp.Poly(body, *variables)
        if poly.total_degree() > 1:
            return None
        constant = poly.coeff_monomial(1)
        if not constant.is_Rational:
            return None
        order = max(offsets)
        coeffs = [sp.Rational(0)] * order
        for offset in offsets:
            coefficient = poly.coeff_monomial(symbols[offset])
            if not coefficient.is_Rational:
                return None
            coeffs[offset - 1] = coefficient
        return coeffs, constant
    except Exception:
        return None


def _integer_digits(value):
    n = abs(int(value))
    if n == 0:
        return 1
    digits = int((n.bit_length() - 1) * math.log10(2)) + 1
    while n >= 10 ** digits:
        digits += 1
    while n < 10 ** (digits - 1):
        digits -= 1
    return digits


def _integer_preview(value, limit=400):
    n = abs(int(value))
    digits = _integer_digits(n)
    sign = "-" if int(value) < 0 else ""
    if digits <= limit:
        return sign + str(n), digits
    prefix = n // (10 ** (digits - limit))
    return sign + str(prefix) + "…", digits


def _exact_preview(value, limit=400):
    value = sp.sympify(value)
    if value.is_Integer:
        return _integer_preview(value, limit)
    if value.is_Rational:
        numerator, nd = _integer_preview(value.p, limit)
        denominator, dd = _integer_preview(value.q, limit)
        return numerator + "/" + denominator, {"numerator": nd, "denominator": dd}
    try:
        text = str(value)
        return text[:limit], len(text)
    except ValueError:
        return "exact value omitted; see the recurrence matrix expression", None


def _matrix_recurrence_latex(coeffs, constant, initial, start, target):
    order = len(coeffs)
    matrix = sp.zeros(order + 1)
    for j, coefficient in enumerate(coeffs):
        matrix[0, j] = coefficient
    matrix[0, order] = constant
    for row in range(1, order):
        matrix[row, row - 1] = 1
    matrix[order, order] = 1
    state = sp.Matrix([initial[start - 1 - j] for j in range(order)] + [1])
    exponent = target - start + 1
    return r"\left(" + sp.latex(matrix) + r"^{" + str(exponent) + r"}" + sp.latex(state) + r"\right)_1"


def _matrix_recurrence_value(coeffs, constant, initial, start, target):
    """Evaluate a constant-coefficient recurrence by exact binary matrix powering."""
    order = len(coeffs)
    if order < 1 or target < start:
        raise ValueError("invalid recurrence matrix range")
    matrix = sp.zeros(order + 1)
    for j, coefficient in enumerate(coeffs):
        matrix[0, j] = coefficient
    matrix[0, order] = constant
    for row in range(1, order):
        matrix[row, row - 1] = 1
    matrix[order, order] = 1
    state = sp.Matrix([initial[start - 1 - j] for j in range(order)] + [1])
    result = matrix ** (target - start + 1) * state
    return sp.cancel(result[0])


def sequence(task, R, budget_s):
    """task: vars ['n'], recurrence 'a(n) = 2*a(n-1) + a(n-2)', initial {'a(0)': 1, 'a(1)': 1}, goal 'a(2024)' or 'closed form'."""
    t_end = time.perf_counter() + budget_s
    n = sp.Symbol("n", integer=True)
    a = sp.Function("a")
    loc = {"n": n, "a": a, "sqrt": sp.sqrt, "floor": sp.floor, "Mod": sp.Mod, "binomial": sp.binomial, "factorial": sp.factorial}
    rec_l, op, rec_r = _split_rel(task.get("recurrence") or "")
    if op != "==": raise BadInput("recurrence must look like a(n) = …")
    rhs = parse_expr(rec_r, local_dict=loc, transformations=TRANS)
    init = {}
    for k, v_ in (task.get("initial") or {}).items():
        idx = int(str(k).split("(")[1].split(")")[0]) if "(" in str(k) else int(k)
        init[idx] = sp.nsimplify(parse_expr(str(v_), local_dict=loc, transformations=TRANS))
    if not init: raise BadInput("initial values missing")
    start = max(init) + 1
    terms = dict(init)
    # dependencies: a(n-k)
    t0 = time.perf_counter()
    target = None
    gl = str(task.get("goal") or "")
    if gl.startswith("a(") and gl.endswith(")"):
        try:
            tv = sp.sympify(gl[2:-1], locals={"n": n})      # a(2024), also a(10**6) or a(2*1012)
            if tv.is_Integer: target = int(tv)
        except Exception:
            pass
    limit_n = min(max(60, (target or 0) + 1), 20000)
    # the recurrence as a function of n and the previous terms a(n-1)…a(n-K): one call per term instead of
    # substituting into the expression (≈50× faster); falls back to substitution for anything else
    fast, offs, cycle = None, [], None
    try:
        AU = sp.core.function.AppliedUndef
        ks = set()
        for q in rhs.atoms(AU):
            if q.func != a: raise ValueError
            d = sp.expand(n - q.args[0])
            if not (d.is_Integer and d > 0): raise ValueError
            ks.add(int(d))
        offs = sorted(ks)
        U = {j: sp.Symbol("u%d_" % j) for j in offs}
        body = rhs.replace(lambda q: isinstance(q, AU) and q.func == a, lambda q: U[int(sp.expand(n - q.args[0]))])
        fast = sp.lambdify([n] + [U[j] for j in offs], body, modules="sympy")
        autonomous = bool(offs) and not body.has(n)
    except Exception:
        fast, autonomous = None, False
    K = max(offs) if offs else 0
    # For large targets, exact matrix powering avoids iterating thousands or
    # millions of terms. Restrict it to affine linear recurrences with rational
    # constant coefficients and a complete rational initial state; everything
    # else keeps the existing direct/cycle-detection path.
    matrix_far = None
    if (target is not None and target > 5000 and fast is not None
            and autonomous and K > 0):
        linear = _constant_linear_recurrence(body, offs, U)
        if linear is not None:
            coeffs, constant = linear
            initial_range = range(start - K, start)
            if (all(i in init for i in initial_range)
                    and all(sp.sympify(init[i]).is_Rational for i in initial_range)):
                left = min(2.5, max(0.5, t_end - time.perf_counter()))
                value, state = timed(
                    lambda: _matrix_recurrence_value(coeffs, constant, init, start, target),
                    left,
                )
                if state == "ok":
                    matrix_far = value
                    R.method("exact matrix exponentiation", "ok", t0,
                             "order %d, exponent %d" % (K, target - start + 1))
                    R.set(matrix_exponentiation=True, matrix_order=K)
                    limit_n = min(limit_n, max(60, start + 40))
    seen = {}
    def compute():
        nonlocal cycle
        for k in range(start, limit_n):
            if not (k & 63) and time.perf_counter() > t_end - budget_s * 0.4: break
            if fast is not None:
                val = sp.sympify(fast(sp.Integer(k), *[terms[k - j] for j in offs]))
            else:
                val = rhs.subs(n, k)
                val = val.replace(lambda q: isinstance(q, sp.core.function.AppliedUndef) and q.func == a, lambda q: terms[int(q.args[0])])
            terms[k] = sp.nsimplify(val) if not val.is_Rational else val
            # a(n) depends only on the previous K terms: once K consecutive terms repeat, the sequence repeats from
            # there on (a proof, not a guess), so a far-away term is read off the cycle
            if autonomous and target is not None and target > k and k - K + 1 >= min(terms):
                state = tuple(terms[k - i] for i in range(K))
                if state in seen:
                    cycle = (seen[state], k - seen[state], k)
                    break
                seen[state] = k
        return len(terms)
    timed(compute, budget_s * 0.5)
    R.method("exact terms", "ok", t0, "%d terms" % len(terms) + (", the last %d repeat from n = %d" % (K, cycle[0]) if cycle else ""))
    far = matrix_far
    if cycle and target is not None and target not in terms and far is None:
        j0, p, k_end = cycle
        # terms j0-K+1 … j0 equal terms k_end-K+1 … k_end, so a(m) = a(m - p) for every m > j0
        idx = target - ((target - k_end + p - 1) // p) * p
        far = terms[idx]
        R.set(period=p, cycle_evidence="a(%d) = a(%d) because a(n) = a(n - %d) for n > %d" % (target, idx, p, j0))
        R.note("the sequence is periodic with period %d from n = %d on: %d consecutive terms repeat and a(n) depends only on the previous %d" % (p, j0 - K + 1, K, K))
    seq = [terms[i] for i in sorted(terms)]
    first = sorted(terms)[0]
    R.set(first_terms=[_latex(x) for x in seq[:12]], first_index=first)
    # period
    for p in range(1, min(60, len(seq) // 3) if far is None else 0):
        if all(seq[i] == seq[i + p] for i in range(len(seq) - p)):
            R.set(period=p); R.note("the sequence is periodic with period %d" % p); break
    # linear recurrence with constant coefficients (guessing)
    t0 = time.perf_counter()
    lr = attempt(lambda: sp.sequence(0).find_linear_recurrence if False else _guess_linear(seq[:40]), 2.0, None)
    if lr: R.method("guess a linear recurrence", "ok", t0, str(lr)); R.set(linear_recurrence=[_latex(c) for c in lr])
    # closed form by rsolve
    t0 = time.perf_counter()
    def cf():
        expr = a(n) - rhs
        return sp.rsolve(expr, a(n), {a(k): v for k, v in init.items()})
    closed = attempt(cf, min(4.0, max(0.5, t_end - time.perf_counter())), None)
    if closed is not None:
        ok = all(sp.simplify(closed.subs(n, k) - terms[k]) == 0 for k in sorted(terms)[:8])
        R.method("closed form (rsolve), checked on the first terms", "ok" if ok else "mismatch", t0, _latex(closed))
        if ok: R.set(closed_form=_latex(sp.simplify(closed)))
    if target is not None:
        if target in terms:
            R.set(status="value_exact", answer_latex=_latex(terms[target]), value=str(terms[target])[:400])
        elif far is not None:
            preview, digits = _exact_preview(far)
            if matrix_far is not None:
                large = (
                    (isinstance(digits, int) and digits > 3500)
                    or (isinstance(digits, dict) and max(digits.values()) > 3500)
                )
                if large:
                    formula = _matrix_recurrence_latex(coeffs, constant, init, start, target)
                    R.set(status="value_exact", answer_latex=formula, value=preview,
                          value_digits=digits, matrix_expression=formula,
                          evidence="computed by exact rational matrix exponentiation")
                else:
                    R.set(status="value_exact", answer_latex=_latex(far), value=preview,
                          value_digits=digits, evidence="computed by exact rational matrix exponentiation")
            else:
                R.set(status="value_exact", answer_latex=_latex(far), value=preview,
                      value_digits=digits, evidence=R.out["cycle_evidence"])
        elif R.out.get("period"):
            p = R.out["period"]; idx = first + ((target - first) % p)
            R.set(status="value_exact", answer_latex=_latex(terms[idx]), evidence="period %d" % p)
        elif R.out.get("closed_form") and closed is not None:
            R.set(status="value_exact", answer_latex=_latex(sp.simplify(closed.subs(n, target))))
        else:
            R.set(status="partial")
    else:
        R.set(status="solved_exact" if R.out.get("closed_form") else "partial")

def _guess_precursive(ns, seq):
    """a(n) = sum_{i=1..r} p_i(n) a(n-i), p_i of degree <= d (r <= 2, d <= 2), fitted exactly and checked on spare terms."""
    n = sp.Symbol("n")
    vals = dict(zip(ns, seq))
    for r in (1, 2):
        for d in (1, 2):
            unk = sp.symbols("u0:%d" % (r * (d + 1)))
            rows = [k for k in ns if all((k - i) in vals for i in range(1, r + 1))]
            if len(rows) < len(unk) + 2: continue
            eqs = []
            for k in rows:
                e = -vals[k]
                for i in range(1, r + 1):
                    for j in range(d + 1):
                        e += unk[(i - 1) * (d + 1) + j] * k ** j * vals[k - i]
                eqs.append(e)
            sol = sp.solve(eqs, unk, dict=True)
            if len(sol) != 1 or len(sol[0]) < len(unk): continue
            co = [[sol[0][unk[(i - 1) * (d + 1) + j]] for j in range(d + 1)] for i in range(1, r + 1)]
            if all(all(c == 0 for c in row) for row in co): continue
            return [sp.factor(sum(c * n ** j for j, c in enumerate(row))) for row in co]
    return None

def pr_latex(form):
    return " + ".join("\\left(%s\\right) a(n-%d)" % (sp.latex(c), i + 1) for i, c in enumerate(form) if c != 0)

def _guess_linear(seq):
    """Smallest order-k constant-coefficient recurrence fitting the terms (exact rational linear algebra)."""
    for k in range(1, min(8, len(seq) // 2 - 1)):
        M = sp.Matrix([[seq[i + j] for j in range(k)] for i in range(k)])
        if M.det() == 0: continue
        c = M.solve(sp.Matrix([seq[i + k] for i in range(k)]))
        if all(sum(c[j] * seq[i + j] for j in range(k)) == seq[i + k] for i in range(len(seq) - k)):
            return list(reversed(list(c)))
    return None

# ================================================================ FUNCTIONAL EQUATIONS
def functional(task, R, budget_s):
    """Find all f among small families (polynomials up to degree 3, c/x, a*x + b/x) satisfying the equation identically."""
    syms_d = _symbols(task); loc = _locals(syms_d); syms = list(syms_d.values())
    eqs = [_rel(s, loc)[0] for s in (task.get("equations") or [task.get("goal")])]
    f = loc["f"]
    t_end = time.perf_counter() + budget_s
    found = []
    x = sp.Symbol("x_")
    cs = sp.symbols("c0:5")
    fams = [("polynomial of degree ≤ 3", cs[0] + cs[1] * x + cs[2] * x ** 2 + cs[3] * x ** 3, cs[:4]),
            ("c/x", cs[0] / x, cs[:1]), ("a·x + b/x", cs[0] * x + cs[1] / x, cs[:2]), ("a·x^k", cs[0] * x ** cs[1], cs[:2])]
    for name, form, unk in fams:
        if time.perf_counter() > t_end - 0.3: break
        t0 = time.perf_counter()
        def fit():
            lam = sp.Lambda(x, form)
            exprs = [sp.expand(e.replace(f, lam)) for e in eqs]
            # coefficients of the free variables must all vanish
            conds = []
            rnd = random.Random(2)
            for ex in exprs:
                try:
                    P = sp.Poly(sp.together(ex).as_numer_denom()[0], *syms)
                    conds += [c for c in P.coeffs()]
                except Exception:
                    for _ in range(len(unk) + 3):
                        conds.append(ex.subs({s: sp.Rational(rnd.randint(1, 30), rnd.randint(1, 7)) for s in syms}))
            sols = sp.solve(conds, unk, dict=True)
            out = []
            for sd in sols:
                cand = sp.simplify(form.subs(sd))
                lamc = sp.Lambda(x, cand)
                if all(_is_zero_exact(sp.expand(e.replace(f, lamc)), 2.0) for e in eqs):
                    out.append(cand)
            return out
        v, st = timed(fit, min(4.0, max(0.5, t_end - time.perf_counter())))
        R.method("try f = " + name, "ok" if v is not None else st, t0, ", ".join(_latex(c.subs(x, sp.Symbol("x"))) for c in (v or [])))
        for c in v or []:
            c2 = c.subs(x, sp.Symbol("x"))
            if all(sp.simplify(c2 - q) != 0 for q in found): found.append(c2)
    R.set(status="candidates" if found else "none_in_families", candidates=[_latex(c) for c in found],
          answer_latex=", ".join("f(x) = " + _latex(c) for c in found),
          evidence="these satisfy the equation identically; that there are no other solutions still needs a proof")

# ================================================================ CODE (tool-integrated reasoning)
def run_code(task, R, budget_s):
    """Claude's own Python (SymPy/mpmath/itertools available) run under the time guard: the gap-filler for
    counting, brute force and anything without a dedicated method. The program sets `answer` (and may print)."""
    import io, contextlib, itertools, fractions, functools
    code = str(task.get("code") or "")
    if not code.strip(): raise BadInput("no code")
    env = {"sp": sp, "sympy": sp, "mpmath": mpmath, "math": math, "itertools": itertools, "fractions": fractions,
           "Fraction": fractions.Fraction, "functools": functools, "random": random.Random(1), "__name__": "__task__"}
    exec("from sympy import *", env)
    buf = io.StringIO()
    t0 = time.perf_counter()
    def go():
        with contextlib.redirect_stdout(buf):
            import guard as _g
            cc = compile(code, "<claude>", "exec")
            _g.watch_code(cc)
            exec(cc, env)
        return env.get("answer", None)
    v, st = timed(go, budget_s)
    printed = buf.getvalue()[-3000:]
    R.method("run Claude's program", "ok" if st == "ok" else st, t0, printed[-160:])
    if st != "ok":
        R.set(status="timeout" if st == "timeout" else "error", message=st, output=printed); return
    ans = v
    try:
        lat = _latex(sp.sympify(ans)) if ans is not None else ""
    except Exception:
        lat = str(ans)
    R.set(status="computed", answer_latex=lat, answer=str(ans)[:2000] if ans is not None else None, output=printed)
    if task.get("claim") and ans is not None:
        try:
            R.set(claim_check={"matches": sp.simplify(sp.sympify(task["claim"]) - sp.sympify(ans)) == 0})
        except Exception:
            R.set(claim_check={"matches": str(task["claim"]).strip() == str(ans).strip()})


def _parameter_critical_values(expressions, x, m, xlo=None, xhi=None):
    """Return every algebraic parameter value where the real-root arrangement can change.

    For each numerator and denominator in x, include its discriminant, leading
    coefficient and values at finite domain ends. Pairwise resultants capture
    collisions between roots (including numerator/denominator and given
    constraints). A degree-zero polynomial is included directly because it can
    vanish for an isolated parameter value. None means the input is outside the
    supported Q[m][x] family, so callers must not claim an exact decomposition.
    """
    polys = []
    for label, expr in expressions:
        try:
            numerator, denominator = sp.fraction(sp.together(expr))
            for suffix, piece in (("numerator", numerator), ("denominator", denominator)):
                P = sp.Poly(piece, x)
                if P.is_zero:
                    continue
                if any(not coefficient.free_symbols <= {m} for coefficient in P.all_coeffs()):
                    return None
                if suffix == "denominator" and P.degree() == 0 and P.as_expr() == 1:
                    continue
                polys.append((label + " " + suffix, P))
        except Exception:
            return None
    critical = {}
    conditions = []
    for label, P in polys:
        if P.degree() <= 0:
            conditions.append((label + " vanishes", P.as_expr()))
            continue
        conditions.append((label + " leading coefficient", P.LC()))
        if P.degree() >= 2:
            conditions.append((label + " discriminant", sp.discriminant(P.as_expr(), x)))
        if xlo is not None:
            conditions.append((label + " at lower domain boundary", P.as_expr().subs(x, xlo)))
        if xhi is not None:
            conditions.append((label + " at upper domain boundary", P.as_expr().subs(x, xhi)))
    for i, (label_a, A) in enumerate(polys):
        for label_b, B in polys[i + 1:]:
            if A.as_expr() == B.as_expr():
                continue
            try:
                conditions.append((label_a + " / " + label_b + " resultant", sp.resultant(A.as_expr(), B.as_expr(), x)))
            except Exception:
                return None
    for label, condition in conditions:
        try:
            condition = sp.factor(condition)
            if condition == 0 or m not in condition.free_symbols:
                continue
            if not condition.free_symbols <= {m}:
                return None
            Pm = sp.Poly(condition, m)
            if Pm.is_zero or Pm.degree() <= 0:
                continue
            for root in Pm.real_roots():
                critical.setdefault(root, set()).add(label)
        except Exception:
            return None
    return {root: sorted(labels) for root, labels in critical.items()}


def _rational_between_parameter_values(a, b):
    """Choose an exact rational sample strictly between two real algebraic endpoints."""
    if a == -sp.oo and b == sp.oo:
        return sp.Integer(0)
    if a == -sp.oo:
        q = sp.Integer(math.floor(float(b)) - 1)
        while not q < b:
            q -= 1
        return q
    if b == sp.oo:
        q = sp.Integer(math.ceil(float(a)) + 1)
        while not a < q:
            q += 1
        return q
    mid = (a + b) / 2
    scale = 1
    for _ in range(18):
        q = sp.Rational(math.floor(float(mid) * scale), scale)
        if a < q < b:
            return q
        q = sp.Rational(math.ceil(float(mid) * scale), scale)
        if a < q < b:
            return q
        scale *= 10
    raise ValueError("could not choose a rational sample between critical values")


def _exact_parameter_solution_set(critical, count_solutions, want, kreq, holds_fn=None):
    """Decompose the whole real parameter line into exact open cells and exact critical points.
    holds_fn(m value) -> bool replaces the solution count when given (inequalities)."""
    cuts = sorted(critical, key=lambda z: float(z))
    edges = [-sp.oo] + cuts + [sp.oo]
    def holds(v):
        if holds_fn is not None:
            return holds_fn(v)
        count = count_solutions(v)
        return (count == kreq) if want == "count" else (count == 1) if want in ("unique", "one") else (count >= 1)
    S = sp.EmptySet
    if not cuts:
        return (sp.S.Reals if holds(sp.Integer(0)) else sp.EmptySet), cuts
    for a, b in zip(edges, edges[1:]):
        if holds(_rational_between_parameter_values(a, b)):
            S = sp.Union(S, sp.Interval.open(a, b))
    for value in cuts:
        if holds(value):
            S = sp.Union(S, sp.FiniteSet(value))
    return S, cuts


def _poly_ineq_exact(P, x, op, mode, in_dom, xlo, xhi):
    """Does P(x) op 0 hold for all x (mode all_x) / some x (exists_x) of the domain? Exact, for a polynomial
    with rational coefficients: the sign of P is constant between consecutive real roots, so the roots, the
    domain's ends and one rational point in each gap decide it."""
    test = {">=": lambda v: v >= 0, ">": lambda v: v > 0, "<=": lambda v: v <= 0, "<": lambda v: v < 0}[op]
    if P.is_zero:
        ok = test(0)
        return ok
    if any(not c.is_Rational for c in P.all_coeffs()):
        raise ValueError("algebraic coefficients")
    lo = xlo if xlo is not None else -sp.oo
    hi = xhi if xhi is not None else sp.oo
    roots = [] if P.degree() <= 0 else sorted(set(r for r in sp.Poly(sp.sqf_part(P.as_expr()), x).real_roots() if lo <= r <= hi), key=lambda z: float(z))
    marks = [lo] + [r for r in roots if r != lo and r != hi] + [hi]
    pts = [r for r in roots] + [b for b in (xlo, xhi) if b is not None]
    for a, b in zip(marks, marks[1:]):
        pts.append(_rational_between_parameter_values(a, b))
    vals = [test(P.eval(v)) for v in pts if in_dom(v)]
    if not vals:
        raise ValueError("empty domain")
    return all(vals) if mode == "all_x" else any(vals)


# ================================================================ PARAMETER (tìm m để …)
def parameter(task, R, budget_s):
    """All values of a parameter m for which an equation / inequality in x has a property:
    want = has_solution | count (exactly k solutions) | all_x (inequality true for every x in the domain) | exists_x.
    The property is computed on a fine scan of m (exact Sturm root counts when the equation is polynomial in x),
    change points are refined by bisection, snapped to exact critical values (discriminant, leading coefficient,
    roots at the domain's ends) and the property is evaluated AT each boundary to decide open/closed ends."""
    t_end = time.perf_counter() + budget_s
    syms_d = _symbols(task)
    pname = str(task.get("param") or "m")
    m = sp.Symbol(pname, real=True)
    syms_d.pop(pname, None)
    loc = _locals(syms_d); loc[pname] = m
    xs = list(syms_d.values())
    if len(xs) != 1: raise BadInput("parameter problems need exactly one main variable")
    x = xs[0]
    e, op = _rel(task.get("goal"), loc)
    want = str(task.get("want") or ("has_solution" if op == "==" else "all_x")).lower()
    kreq = int(task.get("count") or 0)
    cons = [_rel(g, loc) for g in task.get("given") or []]
    iv = _interval_of(x, [c for c in cons if c[1] != "=="], 0 if x.is_positive or x.is_nonnegative else None) if cons or x.is_positive or x.is_nonnegative else (None, None)
    if iv is None: iv = (None, None)
    xlo, xhi = iv
    strict_lo = any(cop == ">" for _, cop in cons) or bool(x.is_positive)
    strict_hi = any(cop == "<" for _, cop in cons)
    mr = task.get("param_range") or [-30, 30]
    mlo, mhi = sp.Rational(str(mr[0])), sp.Rational(str(mr[1]))
    num_e = sp.fraction(sp.together(e))[0]
    den_e = sp.fraction(sp.together(e))[1]
    # time-limited like the old critical-value step (resultants and factorisations can be slow): on running out of
    # time the decomposition is skipped and the scan below answers, as before
    critical_data = attempt(_parameter_critical_values, min(4.0, budget_s * 0.3), None,
                            [("goal", e)] + [("given %d" % i, c[0]) for i, c in enumerate(cons)], x, m, xlo, xhi)
    try:
        poly_ok = (critical_data is not None
                   and (sp.Poly(num_e, x).is_zero
                        or all(c.free_symbols <= {m} for c in sp.Poly(num_e, x).all_coeffs())))
    except Exception:
        poly_ok = False
    XL, XH = float(xlo) if xlo is not None else -60.0, float(xhi) if xhi is not None else 60.0

    def in_dom(v):
        if xlo is not None and (v < xlo or (strict_lo and v == xlo)): return False
        if xhi is not None and (v > xhi or (strict_hi and v == xhi)): return False
        return True
    def count_solutions(mv):
        """number of distinct real solutions x in the domain, for m = mv (exact rational when possible)."""
        if poly_ok and op == "==":
            P = sp.Poly(num_e.subs(m, mv), x)
            if P.is_zero: return 10 ** 6                  # every x is a solution
            roots = [r for r in sp.Poly(sp.sqf_part(P.as_expr()), x).real_roots()] if P.degree() >= 1 else []
            good = 0
            for r in roots:
                if not in_dom(r): continue
                if den_e != 1 and sp.simplify(den_e.subs({m: mv, x: r})) == 0: continue
                if not _constraints_ok([c for c in cons if c[1] != "=="], {x: r, m: mv}): continue
                good += 1
            return good
        f = e.subs(m, mv)
        rts = _numeric_roots_1d(f, x, XL, XH, time.perf_counter() + 0.8, n=500)
        return sum(1 for r in rts if in_dom(sp.Float(r, 30)) and _constraints_ok(cons, {x: sp.Float(r, 30), m: mv}))
    F = _lam(e, [x, m])
    grid_x = [XL + (XH - XL) * i / 800 for i in range(801)]
    # the conditions on x, as fast float tests (a SymPy evaluation per grid point made one value of m cost
    # ~0.1 s, so the scan ran out of time half-way)
    cons_fast = [(_lam(ce, [x, m]), cop) for ce, cop in cons if cop != "=="]
    def cons_hold(t, mvf):
        for fc, cop in cons_fast:
            v = fc(t, mvf)
            if not math.isfinite(v): return False
            if (cop == ">=" and v < -1e-9) or (cop == ">" and v <= 0) or (cop == "<=" and v > 1e-9) or (cop == "<" and v >= 0) or (cop == "!=" and abs(v) < 1e-9):
                return False
        return True
    # the whole x-grid at once with numpy (one call per value of m); the scalar loop below is the fallback.
    # Built on first use: equation problems never need it, and the first numpy lambdify costs ~0.5 s in the browser
    NPV = {}
    def np_setup():
        if not NPV:
            import numpy as np
            NPV["np"] = np
            NPV["gx"] = np.array([t for t in grid_x if in_dom(t)], dtype=float)
            try:
                NPV["Fv"] = sp.lambdify([x, m], e, "numpy")
                NPV["cons_v"] = [(sp.lambdify([x, m], ce, "numpy"), cop) for ce, cop in cons if cop != "=="]
            except Exception:
                NPV["Fv"] = None
        return NPV["Fv"] is not None and NPV["gx"].size > 0
    def ineq_vals_np(mvf):
        np, gx, Fv, cons_v = NPV["np"], NPV["gx"], NPV["Fv"], NPV["cons_v"]
        with np.errstate(all="ignore"):
            v = np.broadcast_to(np.asarray(Fv(gx, mvf), dtype=float), gx.shape)
            keep = np.isfinite(v)
            for fc, cop in cons_v:
                c = np.broadcast_to(np.asarray(fc(gx, mvf), dtype=float), gx.shape)
                ok = np.isfinite(c) & ((c >= -1e-9) if cop == ">=" else (c > 0) if cop == ">" else (c <= 1e-9) if cop == "<=" else (c < 0) if cop == "<" else (np.abs(c) >= 1e-9))
                keep &= ok
        return v[keep]
    def ineq_holds(mv, mode):
        mvf = float(mv)
        if np_setup():
            try:
                arr = ineq_vals_np(mvf)
                if not arr.size: return False
                if op == ">=": sat = arr >= -1e-10
                elif op == ">": sat = arr > 1e-10
                elif op == "<=": sat = arr <= 1e-10
                else: sat = arr < -1e-10
                return bool(sat.all()) if mode == "all_x" else bool(sat.any())
            except Exception:
                pass
        vals = [F(t, mvf) for t in grid_x if in_dom(t) and cons_hold(t, mvf)]
        vals = [v for v in vals if math.isfinite(v)]
        if not vals: return False
        sat = (lambda v: v >= -1e-10) if op == ">=" else (lambda v: v > 1e-10) if op == ">" else (lambda v: v <= 1e-10) if op == "<=" else (lambda v: v < -1e-10)
        return all(sat(v) for v in vals) if mode == "all_x" else any(sat(v) for v in vals)
    def prop(mv):
        if op == "==":
            c = count_solutions(mv)
            if want == "count": return c == kreq
            if want in ("unique", "one"): return c == 1
            return c >= 1
        return ineq_holds(mv, "exists_x" if want in ("exists_x", "has_solution") else "all_x")
    # Exact critical values: numerator/denominator discriminants, leading coefficients,
    # domain-boundary roots and pairwise resultants (including poles and given constraints).
    crit = set(critical_data or {})
    t0 = time.perf_counter()
    if poly_ok:
        R.method("exact critical values (discriminants, leading coefficients, poles, resultants and domain ends)",
                 "ok", t0, ", ".join(sp.latex(c) for c in sorted(crit, key=lambda z: float(z))[:12]))
    # For univariate rational equations, the critical-value arrangement is a complete
    # decomposition of the real m-line. Evaluate one exact rational sample per open
    # cell and every algebraic boundary itself; do not infer the answer from a finite scan.
    # givens that only bound x ("x > 0", "x <= 4": one lower and one upper bound at most) are exactly the domain
    # [xlo, xhi] with its strictness, so the exact decompositions below may use them
    def _bound_kind(c):
        try:
            P = sp.Poly(c[0], x)
            if P.degree() != 1 or P.LC() != 1 or P.free_symbols - {x} or m in c[0].free_symbols:
                return None
        except Exception:
            return None
        return "lo" if c[1] in (">", ">=") else "hi" if c[1] in ("<", "<=") else None
    kinds = [_bound_kind(c) for c in cons]
    only_domain = all(kinds) and kinds.count("lo") <= 1 and kinds.count("hi") <= 1 and not (kinds.count("lo") and x.is_positive)
    # 2.4.2 review: the same exact decomposition for a polynomial inequality "for all x" / "for some x" when every
    # critical value is rational (the usual school case: x^2 + m x + 1 >= 0 for all x)
    if (op in (">=", ">", "<=", "<") and poly_ok and only_domain and den_e == 1 and want in ("all_x", "exists_x", "has_solution")
            and crit and all(c.is_Rational for c in crit)):
        t0 = time.perf_counter()
        mode = "all_x" if want == "all_x" else "exists_x"
        got = attempt(_exact_parameter_solution_set, min(6.0, budget_s * 0.4), None, crit, None, want, 0,
                      lambda mv: _poly_ineq_exact(sp.Poly(num_e.subs(m, mv), x), x, op, mode, in_dom, xlo, xhi))
        if got is not None:
            exact_set, exact_cuts = got
            R.method("exact parameter-cell decomposition (inequality)", "proved", t0,
                     "%d critical value(s), %d open cell(s)" % (len(exact_cuts), len(exact_cuts) + 1))
            R.set(status="solved_exact", answer_latex=pname + " \\in " + sp.latex(exact_set),
                  set=str(exact_set), boundaries=[sp.latex(c) for c in exact_cuts],
                  critical_sources={sp.sstr(c): critical_data[c] for c in exact_cuts},
                  verification={"method": "complete real-root arrangement", "exact": True},
                  evidence="the whole real parameter line was partitioned at every exact critical value; in each cell and at each critical value the sign of the polynomial was decided exactly between its real roots")
            return
    if op == "==" and poly_ok and only_domain and want in ("has_solution", "count", "unique", "one"):
        t0 = time.perf_counter()
        try:
            got = attempt(_exact_parameter_solution_set, min(6.0, budget_s * 0.4), None,
                          crit, count_solutions, want, 1 if want in ("unique", "one") else kreq)
            if got is None:
                raise ValueError("not finished in time")
            exact_set, exact_cuts = got
            R.method("exact parameter-cell decomposition", "proved", t0,
                     "%d critical value(s), %d open cell(s)" % (len(exact_cuts), len(exact_cuts) + 1))
            R.set(status="solved_exact", answer_latex=pname + " \\in " + sp.latex(exact_set),
                  set=str(exact_set), boundaries=[sp.latex(c) for c in exact_cuts],
                  critical_sources={sp.sstr(c): critical_data[c] for c in exact_cuts},
                  verification={"method": "complete real-root arrangement", "exact": True},
                  evidence="the whole real parameter line was partitioned at every exact discriminant, leading-coefficient, denominator, resultant and domain-boundary critical value; each open cell was tested at an exact rational sample and each boundary was evaluated exactly")
            return
        except Exception as ex:
            R.method("exact parameter-cell decomposition", "not finished", t0, str(ex)[:160])
    # isolation m = g(x), when the parameter appears linearly (the usual school method)
    try:
        if sp.degree(num_e, m) == 1:
            g = sp.solve(num_e, m)
            if len(g) == 1: R.set(isolated="%s = %s" % (pname, sp.latex(sp.simplify(g[0]))))
    except Exception:
        pass
    # the school method first: isolate m = g(x) and read the answer off g's table of variation
    if op == "==" and R.out.get("isolated") and want in ("has_solution", "count", "unique", "one"):
        t0 = time.perf_counter()
        res = attempt(_isolation_answer, min(6.0, budget_s * 0.45), None, sp.solve(num_e, m)[0], x, xlo, xhi, strict_lo, strict_hi, want, (1 if want in ("unique", "one") else kreq), den_e, m)
        R.method("isolate the parameter and use the table of variation of g", "ok" if res else "not finished", t0)
        if res:
            S, table = res
            R.set(status="solved_exact", answer_latex=pname + " \\in " + sp.latex(S), set=str(S), table=table,
                  evidence="from the table of variation of " + R.out["isolated"] + " on the domain (exact critical points and end values)")
            return
    # scan
    t0 = time.perf_counter()
    N = 240
    ms = [mlo + (mhi - mlo) * sp.Rational(i, N) for i in range(N + 1)]
    for c in crit:
        if mlo < c < mhi: ms.append(c)
    ms = sorted(set(ms), key=lambda z: float(z))
    vals = []
    for mv in ms:
        if time.perf_counter() > t_end - budget_s * 0.25: break
        vals.append((mv, prop(mv)))
    R.method("scan of %s on [%s, %s]" % (pname, mlo, mhi), "ok" if len(vals) == len(ms) else "stopped early", t0, "%d of %d values" % (len(vals), len(ms)))
    if len(vals) < 10:
        R.set(status="unknown", message="the scan ran out of time"); return
    # a scan cut short by the time limit says nothing beyond the last value it reached: shrink the window to the
    # part actually scanned, never extend the answer past it, and don't call the result exact
    scan_complete = len(vals) == len(ms)
    if not scan_complete:
        mhi = vals[-1][0]
        R.note("the scan of %s stopped at %s (time limit): the answer covers only [%s, %s]" % (pname, sp.latex(mhi), sp.latex(mlo), sp.latex(mhi)))
    # change points between neighbours (refined), boundaries snapped to exact critical values
    bounds = []
    for (a, pa), (b, pb) in zip(vals, vals[1:]):
        if pa == pb: continue
        lo, hi = a, b
        cand = [c for c in crit if lo <= c <= hi]
        if cand:
            bounds.append(cand[0]); continue
        for _ in range(40):
            if time.perf_counter() > t_end - 0.2: break
            mid = (lo + hi) / 2
            if prop(mid) == pa: lo = mid
            else: hi = mid
        rv = recognise(mpmath.mpf(float((lo + hi) / 2)), tol=1e-8) if True else None
        bounds.append(rv if rv is not None and lo - sp.Rational(1, 10 ** 6) <= rv <= hi + sp.Rational(1, 10 ** 6) else sp.Float((lo + hi) / 2, 12))
    # isolated points (property true only exactly at a critical value)
    pts = [mv for (mv, pv) in vals if pv and mv in crit and all(not pv2 for (mv2, pv2) in vals if abs(float(mv2 - mv)) < float(mhi - mlo) / N * 1.5 and mv2 != mv)]
    # build the set: test the middle of each piece and each boundary
    cuts = sorted(set([b for b in bounds if mlo < b < mhi]), key=lambda z: float(z))
    edges = [mlo] + cuts + [mhi]
    S = sp.EmptySet
    for i in range(len(edges) - 1):
        a, b = edges[i], edges[i + 1]
        if prop((a + b) / 2):
            S = sp.Union(S, sp.Interval(a, b, True, True))
    for c in cuts:
        if prop(c): S = sp.Union(S, sp.FiniteSet(c))
    for c in pts: S = sp.Union(S, sp.FiniteSet(c))
    # ends of the scan window: the set probably continues past them
    lat = sp.latex(S)
    reaches = []
    if vals and vals[0][1]: reaches.append("−∞")
    if vals and vals[-1][1] and scan_complete: reaches.append("+∞")
    if reaches:
        S2 = S
        try:
            if vals[0][1]: S2 = S2.union(sp.Interval(-sp.oo, mlo, True, False))
            if vals[-1][1] and scan_complete: S2 = S2.union(sp.Interval(mhi, sp.oo, False, True))
            lat = sp.latex(S2)
        except Exception:
            pass
    exact_cuts = all(not isinstance(c, sp.Float) for c in cuts)
    R.set(status="partial" if not scan_complete else "solved_recognised" if exact_cuts else "solved_numeric",
          answer_latex=pname + " \\in " + lat, set=str(S), boundaries=[sp.latex(c) for c in cuts],
          evidence=("boundaries are exact critical values; " if exact_cuts and poly_ok else "") + "the property was evaluated on %d values of %s in [%s, %s] and at every boundary%s" % (len(vals), pname, mlo, mhi, "" if not reaches else "; it still holds at the window's edge, so the set continues to " + " and ".join(reaches) + " (assumed)"))
    if task.get("claim"):
        try:
            c = sp.sympify(task["claim"], locals={pname: m})
            R.set(claim_check={"matches": sp.simplify(c.symmetric_difference(S2 if reaches else S)) == sp.EmptySet if isinstance(c, sp.Set) else None})
        except Exception:
            pass

def _isolation_answer(g, x, xlo, xhi, slo, shi, want, k, den_e, m):
    """m = g(x): split the domain at the critical points and poles of g; on each piece g is monotone, so its
    image is the interval between its end values (limits at open ends). has_solution = union of images;
    exactly k solutions = the m covered by exactly k pieces (end values counted where they are attained)."""
    g = sp.simplify(g)
    dg = sp.together(sp.diff(g, x))
    num_d, den_d = sp.fraction(dg)
    lo = xlo if xlo is not None else -sp.oo
    hi = xhi if xhi is not None else sp.oo
    pts = set()
    for expr in (num_d, den_d, sp.fraction(sp.together(g))[1]):
        if not expr.has(x): continue
        sol = sp.solveset(expr, x, domain=sp.Interval(lo, hi))
        if sol == sp.EmptySet: continue
        if not isinstance(sol, sp.FiniteSet): return None
        pts |= set(sol)
    cuts = sorted([p_ for p_ in pts if p_.is_real], key=lambda z: float(z))
    nodes = [lo] + [c for c in cuts if (lo == -sp.oo or c > lo) and (hi == sp.oo or c < hi)] + [hi]
    defined = lambda t: (t.is_finite and sp.simplify(sp.fraction(sp.together(g))[1].subs(x, t)) != 0 and (den_e == 1 or sp.simplify(den_e.subs(x, t)) != 0))
    pieces, table = [], []
    for a, b in zip(nodes, nodes[1:]):
        if a == b: continue
        ga = sp.limit(g, x, a, "+") if a != -sp.oo else sp.limit(g, x, -sp.oo)
        gb = sp.limit(g, x, b, "-") if b != sp.oo else sp.limit(g, x, sp.oo)
        inc_a = a.is_finite and defined(a) and not (a == xlo and slo) and a in nodes and (a != lo or xlo is not None)
        inc_b = b.is_finite and defined(b) and not (b == xhi and shi) and (b != hi or xhi is not None)
        lo_v, hi_v = (ga, gb) if (ga <= gb) == True else (gb, ga)
        lo_closed = inc_a if lo_v == ga else inc_b
        hi_closed = inc_b if hi_v == gb else inc_a
        pieces.append((sp.nsimplify(lo_v), sp.nsimplify(hi_v), lo_closed, hi_closed))
        table.append("x ∈ (%s, %s): g from %s to %s" % (sp.latex(a), sp.latex(b), sp.latex(ga), sp.latex(gb)))
    # an x-node that belongs to the domain contributes its own value once (shared by two pieces)
    node_vals = []
    for c in nodes:
        if c.is_finite and defined(c) and not (c == xlo and slo) and not (c == xhi and shi) and (lo == -sp.oo or c >= lo) and (hi == sp.oo or c <= hi):
            node_vals.append((c, sp.nsimplify(sp.simplify(g.subs(x, c)))))
    def count(mv):
        n_ = 0
        for (lv, hv, lc, hc) in pieces:
            if (lv < mv < hv) == True: n_ += 1
        for c, v in node_vals:
            if sp.simplify(v - mv) == 0: n_ += 1
        return n_
    if want == "has_solution":
        S = sp.EmptySet
        for (lv, hv, lc, hc) in pieces:
            S = sp.Union(S, sp.Interval(lv, hv, not lc, not hc)) if lv != hv else S
        for c, v in node_vals: S = sp.Union(S, sp.FiniteSet(v))
        return S, table
    vals = sorted(set([v for p_ in pieces for v in p_[:2] if v.is_finite] + [v for _, v in node_vals]), key=lambda z: float(z))
    edges = [-sp.oo] + vals + [sp.oo]
    S = sp.EmptySet
    for a, b in zip(edges, edges[1:]):
        mid = (a + b) / 2 if a.is_finite and b.is_finite else (b - 1 if a == -sp.oo and b.is_finite else a + 1 if b == sp.oo and a.is_finite else sp.Integer(0))
        if count(mid) == k: S = sp.Union(S, sp.Interval(a, b, True, True))
    for v in vals:
        if count(v) == k: S = sp.Union(S, sp.FiniteSet(v))
    return S, table

# ================================================================ PATTERN (combinatorics: small cases -> formula)
def pattern(task, R, budget_s):
    """Brute-force f(n) for small n (Claude's program), then check the claimed formula on every value, or guess one:
    polynomial, constant-coefficient linear recurrence, or polynomial times n!, 2^n, 3^n, C(2n, n), Catalan(n).
    Agreement on small cases is strong evidence, not a proof; a mismatch is a definite counterexample."""
    import io, contextlib, itertools, fractions, functools
    code = str(task.get("code") or "")
    if "def f" not in code: raise BadInput("the program must define f(n)")
    env = {"sp": sp, "sympy": sp, "math": math, "itertools": itertools, "fractions": fractions, "Fraction": fractions.Fraction,
           "functools": functools, "random": random.Random(1), "__name__": "__task__"}
    exec("from sympy import *", env)
    import guard as _g
    cc = compile(code, "<claude>", "exec"); _g.watch_code(cc)
    buf = io.StringIO()
    t0 = time.perf_counter()
    with contextlib.redirect_stdout(buf):
        _v, st = timed(lambda: exec(cc, env), min(2.0, budget_s * 0.2))
    f = env.get("f")
    if st != "ok" or not callable(f):
        R.set(status="error", message="the program didn't define f(n): " + st); return
    lo, hi = int(task.get("n_from", 1)), int(task.get("n_to", 10))
    vals = {}
    t_end = time.perf_counter() + budget_s * 0.6
    for n in range(lo, hi + 1):
        left_t = t_end - time.perf_counter()
        if left_t < 0.05: break
        v, st = timed(lambda: f(n), left_t)
        if st != "ok": break
        try: vals[n] = sp.nsimplify(v) if not isinstance(v, int) else sp.Integer(v)
        except Exception: break
    R.method("brute force f(n)", "ok", t0, ", ".join("f(%d)=%s" % (k, vals[k]) for k in list(vals)[:12]))
    if len(vals) < 3:
        R.set(status="unknown", message="too few small cases computed (%d)" % len(vals)); return
    ns = sorted(vals); seq = [vals[k] for k in ns]
    n = sp.Symbol("n", integer=True, positive=True)
    loc = {"n": n, "binomial": sp.binomial, "C": sp.binomial, "factorial": sp.factorial, "catalan": sp.catalan, "fibonacci": sp.fibonacci,
           "floor": sp.floor, "ceiling": sp.ceiling, "sqrt": sp.sqrt, "Mod": sp.Mod}
    R.set(values={str(k): str(vals[k]) for k in ns}, n_range=[ns[0], ns[-1]])
    # claimed formula
    if task.get("claim"):
        try:
            cl = parse_expr(str(task["claim"]).split("=")[-1], local_dict=loc, transformations=TRANS)
            bad = [k for k in ns if sp.simplify(cl.subs(n, k) - vals[k]) != 0]
            R.set(claim_check={"matches": not bad, "first_mismatch": ({"n": bad[0], "claim": str(cl.subs(n, bad[0])), "count": str(vals[bad[0]])} if bad else None)})
            if bad:
                R.set(status="false", answer_latex=_latex(cl), evidence="the formula gives %s at n = %d but brute force counts %s" % (cl.subs(n, bad[0]), bad[0], vals[bad[0]]))
                return
            R.set(status="pattern_verified", answer_latex=_latex(cl), evidence="matches the brute-force count for n = %d…%d" % (ns[0], ns[-1]))
            return
        except Exception as e:
            R.note("couldn't read the claimed formula: " + str(e)[:80])
    # guess a formula
    t1 = time.perf_counter()
    def guess():
        k0 = ns[0]
        # polynomial in n (needs two spare points to confirm)
        for deg in range(0, min(6, len(ns) - 3) + 1):
            pts = list(zip(ns[:deg + 1], seq[:deg + 1]))
            poly = sp.expand(sp.interpolate(pts, n)) if deg > 0 else seq[0]
            if all(sp.simplify(sp.sympify(poly).subs(n, k) - vals[k]) == 0 for k in ns):
                return sp.factor(poly), "polynomial"
        # polynomial times a classical sequence
        for name, base in [("n!", sp.factorial(n)), ("2^n", 2 ** n), ("3^n", 3 ** n), ("C(2n,n)", sp.binomial(2 * n, n)), ("Catalan", sp.catalan(n))]:
            try:
                ratio = [sp.nsimplify(vals[k] / base.subs(n, k)) for k in ns]
            except Exception:
                continue
            for deg in range(0, min(4, len(ns) - 3) + 1):
                pts = list(zip(ns[:deg + 1], ratio[:deg + 1]))
                poly = sp.expand(sp.interpolate(pts, n)) if deg > 0 else ratio[0]
                cand = sp.sympify(poly) * base
                if all(sp.simplify(cand.subs(n, k) - vals[k]) == 0 for k in ns):
                    return sp.factor(poly) * base, "polynomial × " + name
        lr = _guess_linear(seq)
        if lr:
            return lr, "linear recurrence"
        pr = _guess_precursive(ns, seq)
        if pr:
            return pr, "recurrence with polynomial coefficients"
        return None, None
    g, gs = timed(guess, max(0.5, budget_s * 0.35))
    res = g if gs == "ok" else (None, None)
    form, how = res if res else (None, None)
    R.method("guess a formula", "ok" if form is not None else ("not found" if gs == "ok" else gs), t1, how or "")
    if form is None:
        R.set(status="computed", answer_latex=", ".join(str(x) for x in seq[:12]), evidence="small cases computed by brute force; no simple formula found")
    elif how == "recurrence with polynomial coefficients":
        R.set(status="pattern_found", answer_latex="a(n) = " + pr_latex(form), evidence="a recurrence with coefficients polynomial in n fits all %d computed values (evidence, not a proof)" % len(seq))
    elif how == "linear recurrence":
        k = len(form)
        rec = " + ".join("(%s)·a(n-%d)" % (c, i + 1) for i, c in enumerate(form))
        R.set(status="pattern_found", answer_latex="a(n) = " + rec, recurrence=[str(c) for c in form], evidence="a linear recurrence of order %d fits all %d computed values (evidence, not a proof)" % (k, len(seq)))
    else:
        R.set(status="pattern_found", answer_latex=_latex(form), formula=str(form), evidence="%s fits all computed values for n = %d…%d (evidence, not a proof)" % (how, ns[0], ns[-1]))

# ================================================================ dispatcher
KINDS = {"equation": solve_equation, "system": solve_equation, "integer": solve_integer, "diophantine": solve_integer,
         "inequality_solve": solve_inequality_set, "solve_inequality": solve_inequality_set,
         "prove": prove, "inequality": prove, "identity": prove,
         "extremum": extremum, "min": extremum, "max": extremum, "optimize": extremum,
         "evaluate": evaluate, "value": evaluate, "compute": evaluate,
         "sequence": sequence, "recurrence": sequence, "functional": functional, "code": run_code, "count": run_code, "pattern": pattern, "combinatorics": pattern, "parameter": parameter, "param": parameter}

def _claim_after(task, R, kind):
    """Claude's claimed answer (task['claim']) for the kinds whose solver doesn't check one itself (Fast mode):
    a min/max value against the engine's value, a solution set of an inequality against the engine's set."""
    claim = task.get("claim")
    if not claim or "claim_check" in R.out: return
    try:
        loc = _locals(_symbols(task))
        if kind in ("extremum", "min", "max", "optimize"):
            vf = R.out.get("value_float")
            cv = _evalf(_expr(str(claim).split("=")[-1], loc), {}, 30)
            if vf is None or cv is None: return
            R.set(claim_check={"matches": abs(cv - vf) < 1e-6 * (1 + abs(vf))})
        elif kind in ("inequality_solve", "solve_inequality"):
            c = sp.sympify(str(claim).split("\\in")[-1], locals=dict(loc, oo=sp.oo))
            if not isinstance(c, sp.Set): return
            if R.out.get("set"):
                S = sp.sympify(R.out["set"], locals=dict(loc, oo=sp.oo))
                R.set(claim_check={"matches": sp.simplify(c.symmetric_difference(S)) == sp.EmptySet})
            elif R.out.get("intervals"):
                ivs = R.out["intervals"]
                bad = [x for x in (-59.5 + 0.37 * k for k in range(322))
                       if bool(c.contains(sp.Float(x))) != any(a + 1e-4 < x < b - 1e-4 for a, b in ivs) and not any(abs(x - a) < 1e-3 or abs(x - b) < 1e-3 for a, b in ivs)]
                R.set(claim_check={"matches": not bad, "numeric": True})
    except Exception as e:
        R.set(claim_check={"error": str(e)[:120]})

def run_solve(job):
    tasks = job.get("tasks") or []
    total = float(job.get("seconds") or 20)
    t_start = time.perf_counter()
    fc = _fact_cache()
    if fc is not None and isinstance(job.get("cache_seed"), dict):
        try:
            fc.import_entries(job["cache_seed"])
        except Exception:
            pass
    out = []
    with budget(total + 2):
        for i, task in enumerate(tasks):
            remaining = total - (time.perf_counter() - t_start)
            share = max(1.0, remaining / max(1, len(tasks) - i))
            kind = str(task.get("kind") or "").lower()
            if kind in ("min", "max"): task.setdefault("want", kind)
            R = Result(task)
            fn = KINDS.get(kind)
            if fn is None:
                R.set(status="unsupported", notes=["unknown kind " + kind]); out.append(R.out); continue
            t0 = time.perf_counter()
            hit_ex = fc.lookup_exact_task(task) if (fc is not None and kind not in ("prove", "inequality", "identity")) else None
            if hit_ex is not None:
                R.out.update(hit_ex)
                R.out["from_cache"] = True
                R.out["seconds"] = round(time.perf_counter() - t0, 2)
                out.append(R.out)
                continue
            try:
                with budget(share):
                    fn(task, R, share * 0.9)
            except Deadline:
                R.note("stopped at its time limit (%.0f s); the results so far are kept" % share)
                if R.out["status"] == "unknown": R.set(status="timeout")
            except BadInput as e:
                R.set(status="bad_input", message=str(e))
            except Exception as e:
                R.set(status="error", message=(type(e).__name__ + ": " + str(e))[:200])
            if task.get("claim") and R.out["status"] not in ("bad_input", "error", "unsupported"): _claim_after(task, R, kind)
            if fc is not None and not R.out.get("from_cache"):
                if kind in ("prove", "inequality", "identity") and R.out.get("status") in ("proven", "false") and _fc_cacheable(R.out):
                    attempt(lambda: fc.store_task(task, R.out), 0.15, None)
                elif kind not in ("prove", "inequality", "identity"):
                    try: fc.store_exact_task(task, R.out)
                    except Exception: pass
            R.out["seconds"] = round(time.perf_counter() - t0, 2)
            out.append(R.out)
    res = {"status": "done", "results": out, "seconds": round(time.perf_counter() - t_start, 2)}
    if fc is not None:
        try:
            updates = fc.pop_new_entries()
            if updates:
                res["cache_updates"] = updates
        except Exception:
            pass
    return res
