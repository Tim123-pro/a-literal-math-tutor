"""Tests for engine-src/ineq_lib.py (2.7.0). Run from the repo root:  python3 dev-tests/test_ineq_lib.py
1. every imported NeqLIPS lemma holds at 300 random admissible points (direction and premises as stored)
2. the matcher applies lemmas to real expressions (no degenerate u = 0 / k = 0 bindings)
3. cert_amgm: exact Buffalo Way + weighted AM-GM certificate for a degree-7 polynomial with negative terms
4. prove: radical inequalities closed by a lemma chain; a false one still refuted
"""
import math, os, random, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "engine-src"))
import sympy as sp
import ineq_lib as il
import solver

fails = 0
def check(ok, msg):
    global fails
    print(("PASS " if ok else "FAIL ") + msg)
    if not ok: fails += 1

# 1. lemmas hold numerically
rnd = random.Random(5)
bad, tested = [], 0
for lem in il.lib(True):
    params = lem.params; k = sp.Symbol("_k")
    fin = sp.lambdify(params + [k], lem.core_in * k, "math"); fout = sp.lambdify(params + [k], lem.core_out * k, "math")
    hy = [(op, sp.lambdify(params + [k], e, "math")) for op, e in lem.hyps]
    n = 0
    for _ in range(3000):
        vals = [rnd.choice([rnd.uniform(0.05, 3), rnd.uniform(-2, 4), rnd.uniform(0, 1), float(rnd.randint(-1, 4))]) for _p in params] + [rnd.uniform(0.05, 3)]
        try:
            if not all((op == ">=" and f(*vals) >= 0) or (op == ">" and f(*vals) > 0) or (op == "eq" and abs(f(*vals)) < 1e-12) for op, f in hy): continue
            a, b = fin(*vals), fout(*vals)
        except (ValueError, ZeroDivisionError, OverflowError, TypeError):
            continue
        if isinstance(a, complex) or isinstance(b, complex) or not (math.isfinite(a) and math.isfinite(b)): continue
        n += 1
        tol = 1e-9 * (1 + abs(a) + abs(b))
        if (lem.dir == "left" and a > b + tol) or (lem.dir == "right" and a < b - tol):
            bad.append(lem.name); break
        if n >= 300: break
    tested += n >= 30
check(len(il.lib(True)) == 156 and len(il.lib()) == 134 and not bad, "156 lemmas compiled (134 default + 22 extended), none fails numerically (%d tested on >= 30 points; bad: %s)" % (tested, bad[:5]))

# 2. matcher
a, b, c = sp.symbols("a b c", positive=True)
res = il.apply_side(sp.cbrt(a * b * c), "left")
check(any(r[1].name.startswith("AM_GM") and sp.simplify(r[0] - (a + b + c) / 3) == 0 for r in res), "AM-GM matched on cbrt(abc) -> (a+b+c)/3")
res = il.apply_side(sp.sqrt(a) + sp.sqrt(b) + sp.sqrt(c), "left")
check(len(res) > 0 and all(r[0] != 0 for r in res), "lemmas apply to sqrt(a)+sqrt(b)+sqrt(c) (%d results)" % len(res))

# 3. exact AM-GM covering
S = a**2 + b**2 + c**2; q = a*b + b*c + c*a
Nb = S * (q + b**2) - 2 * (q - b**2)**2; Nc = S * (q + c**2) - 2 * (q - c**2)**2
P3 = Nb * (q + c**2) * (a + b + 2*c) + 2 * Nc * (q + b**2) * (a + 2*b + c)
t = time.time(); cert = il.cert_amgm(P3, [a, b, c], perms=[(a, b, c)])
check(bool(cert) and "AM-GM" in cert, "cert_amgm: degree-7 polynomial with 6 negative terms (a >= b >= c), %.2f s" % (time.time() - t))
check(il.cert_amgm(sp.expand((a**2 + b**2 + c**2)**2 - 3 * (a**3*b + b**3*c + c**3*a) - 1 * a*b*c*(a+b+c) * 0) - a**4, [a, b, c]) is None, "cert_amgm refuses a polynomial it can't certify")

# 4. prove
def prove(goal, vars_=("a", "b", "c")):
    r = solver.run_solve({"seconds": 20, "tasks": [{"kind": "prove", "vars": list(vars_), "domain": "positive", "goal": goal}]})["results"][0]
    return r
for g in ["sqrt(a)+sqrt(b)+sqrt(c) <= sqrt(3*(a+b+c))", "(a+b+c)/3 >= (a*b*c)**(Rational(1,3))",
          "sqrt(a**2+b**2)+sqrt(b**2+c**2)+sqrt(c**2+a**2) >= sqrt(2)*(a+b+c)"]:
    r = prove(g)
    check(r["status"] == "proven" and r.get("certificate") == "lemma_chain", "proved by a lemma chain: %s (%s, %.2f s)" % (g, r["status"], r["seconds"]))
r = prove("sqrt(a)+sqrt(b) >= sqrt(a+b) + Rational(1,2)", ("a", "b"))
check(r["status"] == "false", "false inequality still refuted (%s)" % r["status"])
print("ALL PASS" if not fails else "%d FAILED" % fails)
sys.exit(1 if fails else 0)
