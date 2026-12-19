"""Radical isolation and termwise bounds (engine-src/termwise.py, 2.18.0). Run from the repo root:
  python3 dev-tests/test_termwise.py
True statements must be PROVEN by the new strategies; false ones (some only slightly false, some false only far
from the equality case) must never be proven."""
import json, os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "engine-src"))
import alg_runner

V1, V2, V3 = ["a:positive"], ["a:positive", "b:positive"], ["a:positive", "b:positive", "c:positive"]
S3 = ["a + b + c = 3"]
TRUE = [
    ("one radical", V1, [], "sqrt(a**2 + 3) >= 2 + (a - 1)/2", "radical_isolation"),
    ("one radical, pair", V2, [], "sqrt(a**2 - a*b + b**2) >= (a + b)/2", "radical_isolation"),
    ("cube root, pair", V2, [], "((a**3 + b**3)/2)**(Rational(1, 3)) >= (a + b)/2", "radical_isolation"),
    ("one radical, Q >= 0 region", V1, [], "sqrt(a) + a**2/2 >= 3*a/2", "radical_isolation"),
    ("two radicals merged", V1, ["a < 1"], "sqrt(a/(1 - a)) >= 2*a", "radical_isolation"),
    ("ag01 power sums", V3, S3, "sqrt(a) + sqrt(b) + sqrt(c) >= a*b + b*c + c*a", "termwise"),
    ("ag12 tangent", V3, S3, "sqrt(a**2 + 3) + sqrt(b**2 + 3) + sqrt(c**2 + 3) >= 6", "termwise"),
    ("irrational slope", V3, S3, "sqrt(a**2 + 2) + sqrt(b**2 + 2) + sqrt(c**2 + 2) >= 3*sqrt(3)", "termwise"),
    ("ag05 secant, homogeneous", V3, [], "sqrt(a/(b + c)) + sqrt(b/(c + a)) + sqrt(c/(a + b)) >= 2", "termwise"),
    ("ag06 cyclic pairs", V3, [], "sqrt(a**2 - a*b + b**2) + sqrt(b**2 - b*c + c**2) + sqrt(c**2 - c*a + a**2) >= a + b + c", "termwise"),
]
FALSE = [
    ("slightly false at the tangent point", V1, [], "sqrt(a**2 + 3) >= 2 + (a - 1)/2 + 1/100"),
    ("false far from equality (a > 37)", V1, [], "((a**2 + 3)/4)**(Rational(1, 3)) >= 1 + (a - 1)/6"),
    ("sum pushed up", V3, S3, "sqrt(a**2 + 3) + sqrt(b**2 + 3) + sqrt(c**2 + 3) >= 6 + 1/50"),
    ("pairs, t = 3", V3, [], "sqrt(a**2 + 3*a*b + b**2) + sqrt(b**2 + 3*b*c + c**2) + sqrt(c**2 + 3*c*a + a**2) >= sqrt(5)*(a + b + c)"),
    ("secant pushed up", V3, [], "sqrt(a/(b + c)) + sqrt(b/(c + a)) + sqrt(c/(a + b)) >= 2 + 1/100"),
    ("wrong direction", V3, S3, "sqrt(a**2 + 3) + sqrt(b**2 + 3) + sqrt(c**2 + 3) <= 6"),
]


def solve(vars_, given, goal):
    t = {"kind": "prove", "vars": vars_, "given": given, "goal": goal}
    return json.loads(alg_runner.run_json(json.dumps({"mode": "solve", "tasks": [t], "seconds": 20})))["results"][0]


fails = 0
for name, v, g, goal, kind in TRUE:
    t0 = time.time(); r = solve(v, g, goal)
    ok = r["status"] == "proven" and r.get("certificate") == kind and (r.get("engine_proof") or {}).get("en")
    print("%-5s %-34s %-12s %-18s %.2fs" % ("ok" if ok else "FAIL", name, r["status"], r.get("certificate"), time.time() - t0))
    fails += not ok
for name, v, g, goal in FALSE:
    t0 = time.time(); r = solve(v, g, goal)
    ok = r["status"] != "proven"
    print("%-5s %-34s %-12s %-18s %.2fs" % ("ok" if ok else "FAIL", "not proven: " + name, r["status"], r.get("certificate"), time.time() - t0))
    fails += not ok
print("ALL PASS" if not fails else "%d FAILED" % fails)
sys.exit(1 if fails else 0)
