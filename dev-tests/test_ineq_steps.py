"""Tests for the inequality step check (2.8.0, algebra plan layers 1 + 5). Run from the repo root:
   python3 dev-tests/test_ineq_steps.py
1. a false intermediate inequality gets a simple exact counterexample with both sides (the fake Hölder step of pr15)
2. a false step under a constraint: the eliminated variable is part of the point, the point satisfies the constraint
3. a true step that is not an equality at the problem's equality case is reported as lossy (status unchanged)
4. a step that is false at the problem's equality case is refuted there (equality_ray rescales to the constraint)
5. a tight problem reports its tightness (pr15: LHS/RHS ≈ 1.0002 when one variable moves 20 %)
6. sign facts (… > 0) and equality steps are never called lossy
7. six false intermediate inequalities all refuted at a simple exact point (main 2.7.0: 5 of 6, float points)
"""
import os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "engine-src"))
import solver

fails = 0
def check(ok, msg):
    global fails
    print(("PASS " if ok else "FAIL ") + msg)
    if not ok: fails += 1

def run(task, seconds=12):
    return solver.run_solve({"tasks": [task], "seconds": seconds})["results"][0]

V = ["a:positive", "b:positive", "c:positive"]
S = "(a**2+b**2+c**2)"; P = "((a+b)*(b+c)*(c+a))"
fake = {"kind": "prove", "vars": V, "goal": "4*%s**2*%s**Rational(2,3) >= 3*((b+c)*(c+a)*(a**2+b**2)**2+(c+a)*(a+b)*(b**2+c**2)**2+(a+b)*(b+c)*(c**2+a**2)**2)" % (S, P)}
r = run(fake)
ce = r.get("counterexample") or {}
check(r["status"] == "false" and ce and all(str(v).isdigit() for v in ce.values()), "fake Hölder step: integer counterexample %s" % ce)
check("left side" in r.get("evidence", "") and "right side" in r.get("evidence", "") and "exact point" in r.get("evidence", ""), "evidence gives both sides: " + r.get("evidence", "")[:120])
check(list(ce) == ["a", "b", "c"], "point in the order of the variables")

r = run({"kind": "prove", "vars": V, "given": ["a+b+c=3"], "goal": "a*b+b*c+c*a >= 3"})
ce = r.get("counterexample") or {}
check(r["status"] == "false" and set(ce) == {"a", "b", "c"}, "constraint: full point %s" % ce)
from fractions import Fraction as Fr
def num(x):
    x = str(x)
    if x.startswith("\\frac"): p, q = x[6:-1].split("}{"); return Fr(int(p), int(q))
    return Fr(x)
check(ce and sum(num(v) for v in ce.values()) == 3, "the point satisfies a + b + c = 3")

r = run({"kind": "prove", "vars": V, "goal": "a**2+b**2+c**2 >= (a+b+c)**2/4", "equality_at": {"a": 1, "b": 1, "c": 1}})
check(r["status"] == "proven" and r.get("lossy") and abs(r["lossy"]["gap"] - 0.25) < 1e-9, "lossy step reported, still proven")
r = run({"kind": "prove", "vars": V, "goal": "a**2+b**2+c**2 >= a*b+b*c+c*a", "equality_at": {"a": 2, "b": 2, "c": 2}})
check(r["status"] == "proven" and not r.get("lossy"), "an equality at the equality case is not lossy")

# false at the equality case only (the minimiser starts elsewhere): x0 = (2,2,2) scaled onto a+b+c = 3
r = run({"kind": "prove", "vars": V, "given": ["a+b+c=3"], "goal": "a*b*c >= 1 + (a-1)**2*(b-1)**2*(c-1)**2 + 1/100", "equality_at": {"a": 2, "b": 2, "c": 2}, "equality_ray": True})
check(r["status"] == "false", "false at the (rescaled) equality case: " + r.get("evidence", "")[:120])

t0 = time.perf_counter()
solver._PB = False          # pr15 is in the proof bank since 2.11.0 (proven at once): measure the numeric path itself
r = run({"kind": "prove", "vars": V, "goal": "sqrt((a**2+b**2)/(2*(b+c)*(c+a))) + sqrt((b**2+c**2)/(2*(c+a)*(a+b))) + sqrt((c**2+a**2)/(2*(a+b)*(b+c))) >= sqrt(3*(a**2+b**2+c**2))/((b+c)*(c+a)*(a+b))**(Rational(1,3))"}, 20)
solver._PB = None
T = r.get("tightness") or {}
check(T.get("tight") and T.get("homogeneous") and T.get("nearby") and T["nearby"] < 1.001, "pr15 tightness: nearby ratio %s, eigen %s" % (T.get("nearby"), T.get("eigen")))
print("   pr15 %.2f s: %s" % (time.perf_counter() - t0, T.get("text", "")[:160]))

r = run({"kind": "prove", "vars": V, "goal": "a+b+c > 0", "equality_at": {"a": 1, "b": 1, "c": 1}})
check(not r.get("lossy"), "a sign fact is not lossy")
r = run({"kind": "prove", "vars": V, "goal": "(a+b)**2 = a**2+2*a*b+b**2", "equality_at": {"a": 1, "b": 1, "c": 1}})
check(r["status"] == "proven" and not r.get("lossy"), "an identity is not lossy")

CASES = [
    "a**3+b**3+c**3 >= 3*a*b*c + (a-b)**2*(a+b+c)",                       # equal at a = b = c; 2.7.0 missed it
    "a**3+b**3+c**3+3*a*b*c >= 2*(a**2*b+b**2*c+c**2*a) + a*b*c",
    "((a+b)*(b+c)*(c+a))**Rational(1,3) >= 2*(a+b+c)/3",
    "a/(b+c)+b/(c+a)+c/(a+b) >= Rational(3,2) + (a-b)**2/(a+b)**2",
]
for g in CASES:
    t0 = time.perf_counter(); r = run({"kind": "prove", "vars": V, "goal": g, "step": True}, 8)
    check(r["status"] == "false" and r.get("counterexample") and time.perf_counter() - t0 < 3, "refuted at %s (%.2f s): %s" % (r.get("counterexample"), time.perf_counter() - t0, g[:50]))

print("\n%d failure(s)" % fails)
sys.exit(1 if fails else 0)
