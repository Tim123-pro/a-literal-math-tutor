"""Independent numerical verification of the 30 new solver-eval problems (ag01-ag30).

- Prove (truth=True): samples >= 100,000 valid points (plus boundary/symmetric points)
  and verifies min(big - small) >= -1e-10 (exact non-negativity).
- Prove (truth=False): verifies an explicit counterexample satisfies all constraints
  and violates the inequality by a strict negative margin.
- Irrational equations: plugs every expected root at 40-digit precision AND scans
  a dense grid to confirm no missing or extraneous roots.
- Parameter problems: checks the expected m-set against independent numerical root/
  inequality counts across interior, exterior, and near-boundary m values.
"""
import json
import math
import os
import random
import sys
import numpy as np
import sympy as sp

HERE = os.path.dirname(os.path.abspath(__file__))
LOC = {
    "cbrt": lambda v: sp.real_root(v, 3),
    "sqrt": sp.sqrt,
    "Abs": sp.Abs,
    "Rational": sp.Rational,
    "pi": sp.pi,
    "oo": sp.oo,
    "Interval": sp.Interval,
    "Union": sp.Union,
    "FiniteSet": sp.FiniteSet,
}

# Explicit exact counterexamples for the 6 false inequalities (ag13-ag18)
COUNTEREXAMPLES = {
    "ag13": {"a": 1, "b": 3, "c": 2},
    "ag14": {"a": 100, "b": sp.Rational(1, 10), "c": sp.Rational(1, 10)},
    "ag15": {"a": 2, "b": sp.Rational(99, 100), "c": sp.Rational(1, 100)},
    "ag16": {"a": 1, "b": 1, "c": sp.Rational(1, 100)},
    "ag17": {"a": 1, "b": 1, "c": sp.Rational(1, 100)},
    "ag18": {"a": 2, "b": 1, "c": sp.Rational(1, 100)},
}


def split_ineq(goal):
    for op in (">=", "<=", ">", "<"):
        if op in goal:
            l, r = goal.split(op, 1)
            return (l, r) if op.startswith(">") else (r, l)
    raise ValueError("Not an inequality: " + goal)


def check_prove_true(p, n_samples=120_000):
    t = p["task"]
    names = [v.split(":")[0] for v in t["vars"]]
    syms = [sp.Symbol(n, positive=True) for n in names]
    loc = dict(LOC, **{n: s for n, s in zip(names, syms)})
    big_s, small_s = split_ineq(t["goal"])
    diff_expr = sp.sympify(big_s, locals=loc) - sp.sympify(small_s, locals=loc)
    f = sp.lambdify(syms, diff_expr, modules=[{"cbrt": np.cbrt, "real_root": lambda x, k: np.cbrt(x)}, "numpy"])

    rng = np.random.default_rng(20261219 + int(p["id"][2:]))
    givens = t.get("given") or []
    # Mix log-uniform (spans 1e-4 .. 1e4) and uniform samples
    n1 = n_samples // 2
    n2 = n_samples - n1
    u = np.concatenate([
        np.exp(rng.uniform(-6.0, 6.0, size=(n1, len(names)))),
        rng.uniform(1e-3, 10.0, size=(n2, len(names))),
    ], axis=0)
    # Add symmetric & near-degenerate corner rays
    extra = np.array([
        [1.0] * len(names),
        [1.0, 1.0, 1e-4][:len(names)],
        [1.0, 1e-4, 1e-4][:len(names)],
        [2.0, 1.0, 0.5][:len(names)],
    ])
    u = np.vstack([u, extra])

    for g in givens:
        gs = g.replace(" ", "")
        if gs == "a+b+c=3":
            u = 3.0 * u / u.sum(axis=1, keepdims=True)
        elif gs == "a*b*c=1" or gs == "x*y*z=1":
            u = u / np.cbrt(np.prod(u, axis=1, keepdims=True))
        elif gs == "a+b+c=1":
            u = u / u.sum(axis=1, keepdims=True)
        else:
            raise ValueError("Unsupported given in check_ag.py: " + g)

    vals = f(*[u[:, i] for i in range(len(names))])
    vals = np.asarray(vals, dtype=np.float64)
    if not np.all(np.isfinite(vals)):
        return False, "non-finite values encountered"
    mn = float(np.min(vals))
    return mn >= -1e-9, f"min(big-small) = {mn:.3e} over {len(vals)} points"


def check_prove_false(p):
    t = p["task"]
    names = [v.split(":")[0] for v in t["vars"]]
    syms = {n: sp.Symbol(n, positive=True) for n in names}
    loc = dict(LOC, **syms)
    ce = COUNTEREXAMPLES[p["id"]]
    subs = {syms[n]: ce[n] for n in names}
    for g in t.get("given") or []:
        l, r = g.split("=", 1)
        gv = abs(complex(sp.N((sp.sympify(l, locals=loc) - sp.sympify(r, locals=loc)).subs(subs), 40)))
        if gv > 1e-30:
            return False, f"counterexample fails given {g}: err={gv}"
    big_s, small_s = split_ineq(t["goal"])
    diff = (sp.sympify(big_s, locals=loc) - sp.sympify(small_s, locals=loc)).subs(subs)
    val = complex(sp.N(diff, 40)).real
    return val < -1e-6, f"at {ce}: big-small = {val:.6g}"


def check_equation(p):
    t = p["task"]
    x = sp.Symbol("x")
    loc = dict(LOC, x=x)
    l_s, r_s = t["goal"].split("=", 1)
    expr = sp.sympify(l_s, locals=loc) - sp.sympify(r_s, locals=loc)
    expected = [sp.sympify(row[0], locals=LOC) for row in p["expect"]["sols"]]
    for r in expected:
        val = complex(sp.N(expr.subs(x, r), 40))
        if abs(val) > 1e-25:
            return False, f"expected root {r} fails: {val}"
    # Dense scan on [-50, 50] for sign changes / near-zeros
    f = sp.lambdify(x, expr, modules=[{"cbrt": np.cbrt, "real_root": lambda v, k: np.cbrt(v)}, "numpy"])
    xs = np.linspace(-50.0, 50.0, 200_001)
    with np.errstate(all="ignore"):
        ys = f(xs)
    ys = np.asarray(ys)
    if np.iscomplexobj(ys):
        valid = np.isfinite(ys.real) & (np.abs(ys.imag) < 1e-9)
        y = np.where(valid, ys.real, np.nan)
    else:
        y = np.where(np.isfinite(ys), ys.astype(float), np.nan)
    exp_f = [float(sp.N(r, 20)) for r in expected]
    # Find sign changes & local |y| minima close to 0
    found = []
    for i in range(len(xs) - 1):
        if math.isfinite(y[i]) and math.isfinite(y[i + 1]):
            if y[i] == 0.0:
                found.append(float(xs[i]))
            elif y[i] * y[i + 1] < 0:
                found.append(0.5 * (float(xs[i]) + float(xs[i + 1])))
            elif i > 0 and math.isfinite(y[i - 1]) and abs(y[i]) < 1e-4 and abs(y[i]) <= abs(y[i - 1]) and abs(y[i]) <= abs(y[i + 1]):
                found.append(float(xs[i]))
    for fx in found:
        if not any(abs(fx - ex) < 1e-2 for ex in exp_f):
            return False, f"unexpected root near x={fx:.5f}"
    return True, f"verified {len(expected)} exact root(s), 200k-point scan clean"


def _eval_param_at(t, m_val):
    x, m = sp.Symbol("x", real=True), sp.Symbol("m", real=True)
    loc = dict(LOC, x=x, m=m)
    goal = t["goal"]
    want = t["want"]
    givens = t.get("given") or []
    lo, hi = -200.0, 200.0
    strict_lo = strict_hi = False
    for g in givens:
        gs = g.replace(" ", "")
        if gs == "x>0": lo, strict_lo = 0.0, True
        elif gs == "x>1": lo, strict_lo = 1.0, True
        elif gs == "x>=0": lo, strict_lo = 0.0, False
        elif gs == "x<=3": hi, strict_hi = 3.0, False
        elif gs == "x<=4": hi, strict_hi = 4.0, False
        else: raise ValueError("Unsupported given: " + g)

    if ">=" in goal:
        l, r = goal.split(">=", 1)
        expr = (sp.sympify(l, locals=loc) - sp.sympify(r, locals=loc)).subs(m, m_val)
        # Check >= 0 on [lo, hi] via polynomial/calculus
        p_poly = sp.Poly(sp.together(expr), x)
        if p_poly.degree() == 0:
            return float(p_poly.eval(0)) >= -1e-12
        # Check sign at roots + endpoints + midpoints
        roots = [float(r_.evalf(30)) for r_ in sp.real_roots(p_poly)]
        pts = [lo + (1e-4 if strict_lo else 0.0), hi - (1e-4 if strict_hi else 0.0)]
        pts += [r_ for r_ in roots if lo <= r_ <= hi]
        pts.sort()
        mids = [0.5 * (a + b) for a, b in zip(pts, pts[1:])]
        if not strict_lo and lo == -200.0:
            mids.extend([-1e5, 1e5])
        return all(float(expr.subs(x, pt).evalf(30)) >= -1e-12 for pt in pts + mids)

    # Equation case
    l, r = goal.split("=", 1)
    expr = (sp.sympify(l, locals=loc) - sp.sympify(r, locals=loc)).subs(m, m_val)
    # Use sympy exact real roots for rational/poly, or dense grid for radicals
    if any(a.exp != int(a.exp) if a.exp.is_number else True for a in expr.atoms(sp.Pow)):
        xs = np.linspace(lo, hi, 20001)
        f = sp.lambdify(x, expr, "numpy")
        with np.errstate(all="ignore"):
            ys = np.asarray(f(xs), dtype=float)
        mn, mx = float(np.nanmin(ys)), float(np.nanmax(ys))
        has = (mn <= 1e-9) and (mx >= -1e-9)
        if want == "has_solution":
            return has
        raise ValueError("Unhandled want for radical param")
    num_e, den_e = sp.fraction(sp.together(expr))
    poly = sp.Poly(num_e, x)
    if poly.is_zero:
        cnt = math.inf
    else:
        roots = []
        for r_ in sp.real_roots(poly):
            rv = float(r_.evalf(30))
            if (rv > lo if strict_lo else rv >= lo) and (rv < hi if strict_hi else rv <= hi):
                if abs(float(den_e.subs(x, r_).evalf(30))) > 1e-12:
                    if not any(abs(rv - prev) < 1e-9 for prev in roots):
                        roots.append(rv)
        cnt = len(roots)
    if want == "has_solution":
        return cnt >= 1
    if want == "count":
        return cnt == t["count"]
    raise ValueError("Unhandled want: " + want)


def check_parameter(p):
    want_set = sp.sympify(p["expect"]["set"], locals=LOC)
    test_ms = set()
    for b in want_set.boundary if not isinstance(want_set, sp.FiniteSet) else want_set:
        if b.is_finite:
            bf = float(b.evalf(20))
            test_ms.add(b)
            test_ms.add(sp.Rational(round((bf - 0.05) * 1000), 1000))
            test_ms.add(sp.Rational(round((bf + 0.05) * 1000), 1000))
    for k in range(-10, 11):
        test_ms.add(sp.Rational(k, 2))
    for mv in sorted(test_ms, key=lambda v: float(v.evalf(20))):
        got = _eval_param_at(p["task"], mv)
        exp = bool(want_set.contains(mv))
        if got != exp:
            return False, f"mismatch at m={mv}: expected {exp}, got {got}"
    return True, f"verified {len(test_ms)} m-values including boundaries"


def main():
    probs = json.loads(open(os.path.join(HERE, "problems.json"), encoding="utf-8").read())
    ag = [p for p in probs if p["id"].startswith("ag")]
    if len(ag) != 30:
        print(f"FAIL: expected 30 ag problems, found {len(ag)}")
        sys.exit(1)
    fails = 0
    for p in ag:
        t, e = p["task"], p["expect"]
        if t["kind"] == "prove" and e.get("truth") is True:
            ok, msg = check_prove_true(p)
        elif t["kind"] == "prove" and e.get("truth") is False:
            ok, msg = check_prove_false(p)
        elif t["kind"] == "equation":
            ok, msg = check_equation(p)
        elif t["kind"] == "parameter":
            ok, msg = check_parameter(p)
        else:
            ok, msg = False, "unhandled task kind"
        print(f"{'PASS' if ok else 'FAIL'} {p['id']:4s} ({t['kind']:9s}): {msg}")
        if not ok:
            fails += 1
    print(f"Checked {len(ag)} problems: {len(ag) - fails} passed, {fails} failed")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
