"""Exact subdivision for polynomial inequalities (engine-src/diffsub.py), power weights (termwise.py) and strict goals.
Run from the repo root:  python3 dev-tests/test_diffsub.py [number of random cases, default 400]
True statements must be proven by the new methods, false ones never; a damaged certificate must be rejected; on random
polynomials a "proven" is compared with a numeric search and with slightly lowered copies that are certainly false."""
import copy, itertools, json, os, random, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "engine-src"))
import sympy as sp
import alg_runner, diffsub as D, fact_cache, solver

fails = 0
def check(ok, name, info=""):
    global fails
    fails += not ok
    print("%-5s %s %s" % ("ok" if ok else "FAIL", name, info))

V3 = ["a:positive", "b:positive", "c:positive"]; N3 = ["a:nonnegative", "b:nonnegative", "c:nonnegative"]
def box(vs, lo, hi): return [r for v in vs for r in ("%s >= %s" % (v, lo), "%s <= %s" % (v, hi))]
def run(v, given, goal, **kw):
    t = dict({"kind": "prove", "vars": v, "given": given, "goal": goal}, **kw)
    return json.loads(alg_runner.run_json(json.dumps({"mode": "solve", "tasks": [t], "seconds": 20})))["results"][0]

# ---- 1. true statements through the solver
DS, BE, PW = "difference_substitution", "bernstein", "power_weights"
TRUE = [
    ("equality at (1,1,1) and (2,1,0) (pr09)", N3, ["a + b + c = 3"], "a**2*b + b**2*c + c**2*a + a*b*c <= 4", DS),
    ("equality at (2/3,1/3,0)", N3, ["a + b + c = 1"], "a**2*b + b**2*c + c**2*a <= Rational(4,27)", DS),
    ("ordered variables", V3, ["a >= b", "b >= c"], "a/b + b/c + c/a <= b/a + c/b + a/c", DS),
    ("abc = 1 (ag10)", V3, ["a*b*c = 1"], "1/(a**2+a+1) + 1/(b**2+b+1) + 1/(c**2+c+1) >= 1", DS),
    ("abc = 8", V3, ["a*b*c = 8"], "1/(a**2+2*a+4) + 1/(b**2+2*b+4) + 1/(c**2+2*c+4) >= Rational(1,4)", DS),
    ("box [0,1]^3", ["a", "b", "c"], box("abc", 0, 1), "a/(b*c+1) + b/(c*a+1) + c/(a*b+1) <= 2", BE),
    ("box [1,2]^3", V3, box("abc", 1, 2), "(a+b+c)*(1/a+1/b+1/c) <= 10", BE),
    ("negative denominators in a box", ["x", "y"], box("xy", 0, 1), "x*y/(x*y - 2) >= -1", BE),
    ("mixed: x in [-1,1], y > 0", ["x", "y:positive"], ["x >= -1", "x <= 1"], "y**2 + x*y + 1 >= y", (DS, BE)),
    ("IMO 2001/2 (ag03)", V3, [], "a/sqrt(a**2+8*b*c) + b/sqrt(b**2+8*c*a) + c/sqrt(c**2+8*a*b) >= 1", PW),
    ("sqrt(a^3/(a^3+(b+c)^3))", V3, [], "sqrt(a**3/(a**3+(b+c)**3)) + sqrt(b**3/(b**3+(c+a)**3)) + sqrt(c**3/(c**3+(a+b)**3)) >= 1", PW),
    ("abc = 1 with roots", V3, ["a*b*c = 1"], "1/sqrt(1+8*a) + 1/sqrt(1+8*b) + 1/sqrt(1+8*c) >= 1", PW),
]
for name, v, g, goal, cert in TRUE:
    t0 = time.time(); r = run(v, g, goal)
    check(r["status"] == "proven" and r.get("certificate") in (cert if isinstance(cert, tuple) else (cert,)) and ((r.get("engine_proof") or {}).get("en") or r.get("certificate_text")), name, "%s %s %.2fs" % (r["status"], r.get("certificate"), time.time() - t0))
    check(not solver._fc_cacheable(r), "   its proof is not put in the fact cache")
r1, r2 = run(*TRUE[2][1:4]), run(*TRUE[2][1:4])
check(r1.get("engine_proof") and r2.get("engine_proof") == r1["engine_proof"] and not r2.get("from_cache"), "asked twice: the proof text is still there")

# ---- 2. false statements
FALSE = [
    ("pr09 pushed", N3, ["a + b + c = 3"], "a**2*b + b**2*c + c**2*a + Rational(1000001,1000000)*a*b*c <= 4"),
    ("4/27 lowered", N3, ["a + b + c = 1"], "a**2*b + b**2*c + c**2*a <= Rational(4,27) - Rational(1,10**9)"),
    ("abc = 1 pushed", V3, ["a*b*c = 1"], "1/(a**2+a+1) + 1/(b**2+b+1) + 1/(c**2+c+1) >= 1 + Rational(1,10**9)"),
    ("box, one corner", V3, box("abc", 1, 2), "(a+b+c)*(1/a+1/b+1/c) <= 10 - Rational(1,10**9)"),
    ("box, one inner point", ["x", "y"], box("xy", 0, 1), "(x-Rational(1,3))**2 + (y-Rational(2,7))**2 >= Rational(1,10**12)"),
    ("IMO 2001/2 with 8.0001", V3, [], "a/sqrt(a**2+8.0001*b*c) + b/sqrt(b**2+8.0001*c*a) + c/sqrt(c**2+8.0001*a*b) >= 1"),
    ("cyclic, wrong order", V3, ["a >= b", "b >= c"], "a/b + b/c + c/a >= b/a + c/b + a/c"),
    ("strict, equal at a=b=c", V3, [], "a**3 + b**3 + c**3 > 3*a*b*c"),
    ("strict, Nesbitt", V3, [], "a/(b+c) + b/(c+a) + c/(a+b) > Rational(3,2)"),
    ("strict, equal at (2,1,0)", N3, ["a + b + c = 3"], "a**2*b + b**2*c + c**2*a + a*b*c < 4"),
    ("strict, equality at irrational points", V3, [], "(a**2+b**2+c**2)**2 > 3*(a**3*b + b**3*c + c**3*a)"),
    ("strict, real, equal at 0", ["a", "b"], [], "a**2 + b**2 > a*b"),
    ("strict, equality on a closed side", ["x", "y"], ["x >= 0", "x <= 1", "y >= 0", "y <= 1"], "x + y > x*y"),
    ("strict, ordered with equality", V3, ["a >= b", "b >= c"], "(a-b)*(b-c) + (a-c)**2 > 0"),
    ("strict, equality only on a cut", V3[:2], [], "a**2 + b**2 > 2*a*b"),
    ("strict, one variable", ["x"], [], "x**4 + 1 > 2*x**2"),
    ("strict, one variable, irrational", ["x"], [], "x**4 + 4 > 4*x**2"),
    ("strict, abc = 1", V3, ["a*b*c = 1"], "a + b + c > 3"),
    ("strict, two variables, irrational", V3[:2], [], "a**4 + 4*b**4 > 4*a**2*b**2"),
    ("strict AM-GM, irrational", V3[:2], [], "a**2 + 2*b**2 > 2*sqrt(2)*a*b"),
    ("strict x + 2/x", ["x:positive"], [], "x + 2/x > 2*sqrt(2)"),
    ("strict Cauchy", ["a", "b", "x", "y"], [], "(a**2+b**2)*(x**2+y**2) > (a*x+b*y)**2"),
    ("strict QM-AM", V3, [], "a**2 + b**2 + c**2 > (a+b+c)**2/3"),
    ("strict triangle inequality", ["a", "b"], [], "Abs(a) + Abs(b) > Abs(a+b)"),
    ("strict Bernoulli", ["x:positive"], [], "exp(x - 1) > x"),
    ("strict, root", V3, [], "(a+b+c)/3 > (a*b*c)**Rational(1,3)"),
]
for name, v, g, goal in FALSE:
    t0 = time.time(); r = run(v, g, goal)
    check(r["status"] != "proven", "not proven: " + name, "%s %s %.2fs" % (r["status"], r.get("counterexample") or "", time.time() - t0))

# ---- 3. strict statements that are true stay provable
STRICT = [
    ("positive coefficients", V3, [], "(a+b+c)**2 > a**2 + b**2 + c**2"),
    ("a >= b >= c", V3, ["a >= b", "b >= c"], "a + 2*b > c"),
    ("triangle sides", V3, ["a + b > c", "b + c > a", "c + a > b"], "2*(a*b+b*c+c*a) > a**2 + b**2 + c**2"),
    ("box, open side", ["x", "y"], ["x > 0", "x <= 1", "y >= 0", "y <= 1"], "x + y > x*y"),
    ("AM-GM off the diagonal", V3, ["a > b"], "a**2 + b**2 + c > 2*a*b"),
    ("no equality", V3, [], "a**2 + b**2 + c**2 + 1 > a*b + b*c + c*a"),
    ("sturm", ["x"], [], "x**4 + 1 > x"),
    ("box", ["x", "y"], box("xy", 0, 1), "x**2 + y**2 + 1 > x*y"),
]
for name, v, g, goal in STRICT:
    r = run(v, g, goal); print("      strict and true: %-24s %s %s %s" % (name, r["status"], r.get("certificate"), (r.get("notes") or [""])[-1][:110]))
    check(r["status"] == "proven" and r.get("certificate") != "lemma_chain", "strict, true: " + name)

# ---- 4. damaged certificates are rejected
a, b, c = sp.symbols("a b c", positive=True)
P = sp.expand(4 * (a + b + c) ** 3 - 27 * (a ** 2 * b + b ** 2 * c + c ** 2 * a + a * b * c))
res = D.prove(P, [a, b, c]); terms, reg, tree = res["terms"], res["region"], res["tree"]
check(res["status"] == "proven" and D.check(terms, reg, tree) is not None, "certificate accepted", "%d cases" % res["leaves"])
def leaves(t): return [t] if t[0] == "leaf" else leaves(t[2]) + leaves(t[3])
bad = 0; tot = 0
for k in range(len(leaves(tree))):
    for how in range(3):
        T = copy.deepcopy(tree); L = leaves(T)[k][1]; m = sorted(L)[how % len(L)]
        if how == 0: L[m] += 1
        elif how == 1: del L[m]
        else: L[m] = -abs(L[m])
        tot += 1; bad += D.check(terms, reg, T) is not None
check(bad == 0, "changed leaf coefficients are rejected", "%d of %d" % (tot - bad, tot))
check(D.check([(m, c_ + (1 if k == 0 else 0)) for k, (m, c_) in enumerate(terms)], reg, tree) is None, "another polynomial is rejected")
check(D.check(terms, reg, (tree[0], tree[1], tree[2], tree[2])) is None, "a missing half is rejected")
check(D.check(terms, reg, (tree[0], tree[0], tree[2], tree[3])) is None, "a cut that is no cut is rejected")

# ---- 5. random polynomials: proven <=> numerically plausible; lowered copies (false for certain) never proven
import numpy as np
rnd = random.Random(5); rng = np.random.default_rng(5); n_rand = int(sys.argv[1]) if len(sys.argv) > 1 else 400
x = sp.symbols("x1:4", positive=True); y = sp.symbols("y1:4", real=True)
cnt = {"proven": 0, "false": 0, "open": 0, "lowered": 0}; wrong = 0; t0 = time.time(); slow = 0
for it in range(n_rand):
    n = rnd.choice([2, 2, 3]); isbox = it % 2
    v = (y if isbox else x)[:n]; d = rnd.choice([2, 3, 4])
    mons = [m for m in itertools.product(range(d + 1), repeat=n) if (sum(m) <= d if isbox else sum(m) == d)]
    e = sum(rnd.randint(-3, 5) * sp.prod([s ** k for s, k in zip(v, m)]) for m in mons)
    if rnd.random() < 0.5:                                      # a square plus a little: near-tight cases
        q = sum(rnd.randint(-3, 3) * s for s in v) + (rnd.randint(-2, 2) if isbox else 0)
        e = q ** 2 * (sum(v) if not isbox else 1) + sp.Rational(rnd.randint(0, 2), 10) * e
    e = sp.expand(e)
    if e.is_number: continue
    cons = [k for s in v for k in ((s, ">="), (s - 1, "<="))] if isbox else []
    pts = rng.random((4000, n)) if isbox else rng.dirichlet([0.6] * n, 4000)
    f = sp.lambdify(v, e, "numpy"); val = np.broadcast_to(np.asarray(f(*pts.T), dtype=float), (4000,)); mn = float(val.min())
    t1 = time.time(); r = D.prove(e, list(v), cons, time.perf_counter() + 1.0); slow = max(slow, time.time() - t1)
    st = r["status"] if r else "open"; cnt[st] += 1
    if st == "proven" and mn < -1e-9: wrong += 1; print("FAIL proven but", mn, e)
    if st == "false":
        p = r["point"]; ok = e.subs(p) < 0 and all(0 < q_ if not isbox else 0 <= q_ <= 1 for q_ in p.values())
        if not ok: wrong += 1; print("FAIL bad counterexample", p, e)
    # lowered by a hair more than the smallest value seen: certainly false at an exact rational point
    k = int(val.argmin()); q0 = [sp.Rational(int(t * 10 ** 6), 10 ** 6) for t in pts[k]]
    base = sp.Integer(1) if isbox else sum(v) ** d if sp.Poly(e, *v).total_degree() == d else sum(v) ** sp.Poly(e, *v).total_degree()
    sub = dict(zip(v, q0)); low = sp.expand(e - (e.subs(sub) / base.subs(sub) + sp.Rational(1, 10 ** 7)) * base)
    r = D.prove(low, list(v), cons, time.perf_counter() + 1.0); cnt["lowered"] += 1
    if r and r["status"] == "proven": wrong += 1; print("FAIL false polynomial proven", low)
check(wrong == 0, "random polynomials: 0 wrong", "%s, %.1f s, slowest %.2f s" % (cnt, time.time() - t0, slow))
print("ALL PASS" if not fails else "%d FAILED" % fails)
sys.exit(1 if fails else 0)
