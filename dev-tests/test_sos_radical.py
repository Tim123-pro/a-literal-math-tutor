"""SOS module for symmetric 3-variable inequalities with radicals (2.12.0).
Run from the repo root: python3 dev-tests/test_sos_radical.py"""
import sys, os, time, json, random
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "engine-src"))
import sympy as sp
import sos_radical as M, solver

a, b, c = M.ABC
S = a**2 + b**2 + c**2
P = (a + b) * (b + c) * (c + a)
LHS15 = sp.sqrt((a**2+b**2)/(2*(b+c)*(c+a))) + sp.sqrt((b**2+c**2)/(2*(c+a)*(a+b))) + sp.sqrt((c**2+a**2)/(2*(a+b)*(b+c)))
SUMR = sp.sqrt((a**2+b**2)*(a+b)) + sp.sqrt((b**2+c**2)*(b+c)) + sp.sqrt((c**2+a**2)*(c+a))
SUMB = sp.sqrt((a+b)*(b+c)) + sp.sqrt((b+c)*(c+a)) + sp.sqrt((c+a)*(a+b))
fails = 0


def check(name, cond, info=""):
    global fails
    print(("PASS " if cond else "FAIL ") + name + ("  " + str(info) if info and not cond else ""))
    fails += not cond


def numeric_min(L, R, n=4000):
    fn = sp.lambdify((a, b, c), L - R); rnd = random.Random(1)
    return min(fn(*[10 ** rnd.uniform(-2, 1.5) for _ in range(3)]) for _ in range(n))


def run(name, L, R, expect):
    t0 = time.perf_counter()
    try:
        r = M.prove(L, R, time.perf_counter() + 60)
    except M.Stop as e:
        r = None
    dt = time.perf_counter() - t0
    check("%s: %s (%.1f s)" % (name, "proved" if expect else "not proved", dt), bool(r) == expect, r and r["text"][:200])
    return r


r = run("pr15", LHS15, sp.sqrt(3 * S) / P ** sp.Rational(1, 3), True)
t = r["text"] if r else ""
check("pr15 proof outline: multiplier, AM-GM, SOS form, criterion, claims, equality",
      all(k in t for k in ("Multiply both sides by M", "by AM-GM", "S_a(b-c)^2 + S_b(c-a)^2 + S_c(a-b)^2", "Criterion:", "S_a >= 0", "S_b >= 0", "S_b + S_c >= 0", "Equality: a = b = c")))
check("pr15: every polynomial claim carries a certificate", t.count("every coefficient is non-negative") + t.count("weighted AM-GM") >= 3)
run("lemma (2) of pr15, square-root form (exact Lagrange form)", SUMR, sp.sqrt(2 * S * SUMB), True)
run("pr15 with a weaker constant (2.9)", LHS15, sp.sqrt(sp.Rational(29, 10) * S) / P ** sp.Rational(1, 3), True)
run("a^2+ab+b^2 instead of a^2+b^2", sp.sqrt((a**2+a*b+b**2)/((b+c)*(c+a))) + sp.sqrt((b**2+b*c+c**2)/((c+a)*(a+b))) + sp.sqrt((c**2+c*a+a**2)/((a+b)*(b+c))),
    sp.sqrt(3 * (2 * S + a*b + b*c + c*a) / 2) / P ** sp.Rational(1, 3), True)
# not proved: false, too strong, not symmetric, not this form
Lf, Rf = SUMR, sp.sqrt(sp.Rational(11, 5) * S * SUMB)
check("a false variant (constant 2.2 in lemma (2)) is false numerically", numeric_min(Lf, Rf) < 0)
run("the false variant", Lf, Rf, False)
run("pr15 with a stronger constant (3.1, false at a = b = c)", LHS15, sp.sqrt(sp.Rational(31, 10) * S) / P ** sp.Rational(1, 3), False)
run("cyclic, not symmetric", sp.sqrt((a**2+b**2)*(a+c)) + sp.sqrt((b**2+c**2)*(b+a)) + sp.sqrt((c**2+a**2)*(c+b)), sp.sqrt(2 * S * SUMB) * sp.Rational(9, 10), False)
run("no radicals (not this form)", a**2 + b**2 + c**2, a*b + b*c + c*a, False)

# inside the solver, with the proof bank switched off (pr15 is in the bank since 2.11.0)
solver._PB = False
G15 = "sqrt((a**2+b**2)/(2*(b+c)*(c+a))) + sqrt((b**2+c**2)/(2*(c+a)*(a+b))) + sqrt((c**2+a**2)/(2*(a+b)*(b+c))) >= sqrt(3*(a**2+b**2+c**2))/((b+c)*(c+a)*(a+b))**(Rational(1,3))"
for secs in (30, 14):
    t0 = time.perf_counter()
    res = solver.run_solve({"tasks": [{"kind": "prove", "vars": ["a:positive", "b:positive", "c:positive"], "goal": G15, "id": "t1"}], "seconds": secs})["results"][0]
    check("solver, %d s budget: pr15 proven by the SOS module (%.1f s)" % (secs, time.perf_counter() - t0), res["status"] == "proven" and res.get("certificate") == "sos_radical", res["status"])
check("solver: the proof is in engine_proof", "Multiply both sides" in (res.get("engine_proof") or {}).get("en", ""))
res = solver.run_solve({"tasks": [{"kind": "prove", "vars": ["x:positive", "y:positive", "z:positive"], "goal": G15.replace("a", "x").replace("b", "y").replace("c", "z").replace("Rxtionxl", "Rational"), "id": "t1"}], "seconds": 30})["results"][0]
check("solver: other variable names (x, y, z) noted in the proof", res.get("certificate") == "sos_radical" and "a, b, c stand for x, y, z" in (res.get("engine_proof") or {}).get("en", ""), res.get("status"))
res = solver.run_solve({"tasks": [{"kind": "prove", "vars": ["a:positive", "b:positive", "c:positive"], "goal": G15.replace(">=", ">"), "id": "t1"}], "seconds": 30})["results"][0]
check("solver: a strict goal is not claimed by SOS (equality at a = b = c)", res.get("certificate") != "sos_radical")
solver._PB = None

# cost on the eval set's other prove problems (form detection only)
Pz = json.load(open(os.path.join(HERE, "solver-eval", "problems.json")))
ts = []
for p in Pz:
    if p["task"]["kind"] != "prove" or p["id"] == "pr15": continue
    sd = solver._symbols(p["task"]); loc = solver._locals(sd)
    if len(sd) != 3: continue
    A_, op, B_ = solver._split_rel(p["task"]["goal"])
    try:
        big, small = sp.sympify(solver._expr(A_, loc)), sp.sympify(solver._expr(B_, loc))
    except Exception:
        continue
    ren = dict(zip(sd.values(), M.ABC))
    t0 = time.perf_counter()
    try: out = M.prove(big.xreplace(ren), small.xreplace(ren), time.perf_counter() + 20)
    except M.Stop: out = None
    ts.append(time.perf_counter() - t0)
print("form detection on %d other 3-variable prove problems: mean %.0f ms, max %.0f ms" % (len(ts), 1000 * sum(ts) / max(1, len(ts)), 1000 * max(ts or [0])))
print("FAILURES: %d" % fails)
sys.exit(1 if fails else 0)
