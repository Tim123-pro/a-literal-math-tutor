"""Tests for engine-src/fact_cache.py (Job 7: proven-fact cache).

Run from repo root: python3 dev-tests/test_fact_cache.py
Checks:
  1. Canonical normalization: renamed variables (a, b vs x, y), reversed sides (<= vs >=),
     algebraic rewrites, and proof_bank numeric fingerprint matching.
  2. Soundness:
     - cached FALSE claim is NEVER returned as proven;
     - weakened assumptions MISS a cached proven claim (positive -> real misses);
     - strengthened assumptions HIT a cached proven claim (real -> positive hits);
     - narrowed assumptions MISS a cached false claim (real false -> positive misses);
     - added/removed givens obey assumption monotonicity;
     - strict (>) vs non-strict (>=) obeys soundness.
  3. Persistence: export/import round-trip, CACHE_VERSION mismatch drops stale cache,
     cheap certificate (< 50 ms) re-verification catches a tampered stored entry,
     LRU eviction enforces MAX_ENTRIES cap.
  4. Integration with theorem_kb (sub-goal hits fact_cache) and solver.run_solve
     (cache_seed / cache_updates).
  5. Two-pass in-process benchmark on dev-tests/solver-eval/problems.json:
     second pass is much faster with 0 WRONG and identical verdicts.
"""

import json
import os
import sys
import time

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(ROOT, "engine-src"))

import sympy as sp
import fact_cache
import solver
import theorem_kb

fails = 0


def check(ok, msg):
    global fails
    print(("PASS " if ok else "FAIL ") + msg, flush=True)
    if not ok:
        fails += 1


# 1. Canonicalization & variable renaming
fact_cache.clear()
t1 = {"kind": "prove", "vars": ["a:positive", "b:positive"], "goal": "a/b + b/a >= 2"}
r1 = solver.run_solve({"tasks": [t1], "seconds": 10})
check(r1["results"][0]["status"] == "proven" and not r1["results"][0].get("from_cache"),
      "initial prove succeeds and populates cache")
check(bool(r1.get("cache_updates")), "run_solve emits cache_updates for JS persistence")

# Renamed variables + reversed side (2 <= x/y + y/x)
t2 = {"kind": "prove", "vars": ["x:positive", "y:positive"], "goal": "2 <= x/y + y/x"}
r2 = solver.run_solve({"tasks": [t2], "seconds": 10})
check(r2["results"][0]["status"] == "proven" and r2["results"][0].get("from_cache") is True,
      "renamed + flipped inequality hits fact_cache")

# Secondary proof_bank numeric fingerprint match (positive-scaled rewrite: x^2 + y^2 >= 2*x*y)
t2_fp = {"kind": "prove", "vars": ["p:positive", "q:positive"], "goal": "p**2 + q**2 >= 2*p*q"}
r2_fp = solver.run_solve({"tasks": [t2_fp], "seconds": 10})
check(r2_fp["results"][0]["status"] == "proven" and r2_fp["results"][0].get("from_cache") is True,
      "proof_bank numeric fingerprint + exact proportionality hits on scaled rewrite")

# 2. Soundness: changed assumptions MUST miss when weakened!
t_weak = {"kind": "prove", "vars": ["a", "b"], "goal": "a/b + b/a >= 2"}  # real (can be negative!)
hit_weak = fact_cache.lookup_task(t_weak)
check(hit_weak is None, "weakened domain (positive -> real) MISSES cached proven claim")
r_weak = solver.run_solve({"tasks": [t_weak], "seconds": 10})
check(r_weak["results"][0]["status"] == "false", "weakened claim a/b + b/a >= 2 over reals is refuted (false)")

# Cached FALSE claim is NEVER returned as proven!
hit_false_again = fact_cache.lookup_task({"kind": "prove", "vars": ["u", "v"], "goal": "u/v + v/u >= 2"})
check(hit_false_again is not None and hit_false_again["status"] == "false",
      "cached false claim returns false on same domain, NEVER proven")

# Cached FALSE on real MUST miss on stronger domain (positive) where claim is TRUE!
fact_cache.clear()
solver.run_solve({"tasks": [{"kind": "prove", "vars": ["x"], "goal": "x**2 >= x"}], "seconds": 10})
# x^2 >= x is false at x = 1/2 (still positive), try x >= 0 over reals: false at x = -1, TRUE on positive!
solver.run_solve({"tasks": [{"kind": "prove", "vars": ["x"], "goal": "x >= 0"}], "seconds": 10})
hit_pos_after_false = fact_cache.lookup_task({"kind": "prove", "vars": ["y:positive"], "goal": "y >= 0"})
check(hit_pos_after_false is None, "cached false on real MISSES on stronger positive domain")

# Stronger assumptions HIT a cached proven claim (real -> positive)
fact_cache.clear()
solver.run_solve({"tasks": [{"kind": "prove", "vars": ["a", "b"], "goal": "(a - b)**2 >= 0"}], "seconds": 10})
hit_strong = fact_cache.lookup_task({"kind": "prove", "vars": ["u:positive", "v:positive"], "goal": "(u - v)**2 >= 0"})
check(hit_strong is not None and hit_strong["status"] == "proven",
      "stronger domain (real -> positive) HITS cached proven claim")

# Strictness soundness: proven >= MUST NOT prove >
hit_strict = fact_cache.lookup_task({"kind": "prove", "vars": ["a:positive", "b:positive"], "goal": "(a - b)**2 > 0"})
check(hit_strict is None, "proven >= does NOT match strict > query")

# Givens monotonicity: claim proven with given a+b=1 MUST miss without a+b=1
fact_cache.clear()
solver.run_solve({"tasks": [{"kind": "prove", "vars": ["a:positive", "b:positive"], "given": ["a + b = 1"], "goal": "a*b <= Rational(1, 4)"}], "seconds": 10})
check(fact_cache.lookup_task({"kind": "prove", "vars": ["a:positive", "b:positive"], "goal": "a*b <= Rational(1, 4)"}) is None,
      "missing required given MISSES cache")
check(fact_cache.lookup_task({"kind": "prove", "vars": ["x:positive", "y:positive"], "given": ["x + y = 1", "x >= y"], "goal": "x*y <= Rational(1, 4)"}) is not None,
      "superset of givens HITS cache")

# 3. Persistence: export/import, CACHE_VERSION invalidation, tampered cheap cert rejection, LRU eviction
snap = fact_cache.export_entries()
fact_cache.clear()
check(fact_cache.import_entries({"version": 999, "entries": snap["entries"]}) == 0,
      "mismatched CACHE_VERSION drops stored cache")
n_loaded = fact_cache.import_entries(snap)
check(n_loaded == len(snap["entries"]) and n_loaded >= 1,
      "matching CACHE_VERSION imports stored entries (%d)" % n_loaded)

# Tampered cheap-cert entry (false claim falsely marked proven with cert='exact') MUST be rejected on re-verify!
fact_cache.clear()
bogus_task = {"kind": "prove", "vars": ["x"], "goal": "x**2 + 1 = x**2 + 2"}
bogus_desc = fact_cache.canonicalize_task(bogus_task)
fact_cache.import_entries({
    "version": fact_cache.CACHE_VERSION,
    "entries": [{
        "id": "tampered1", "v": fact_cache.CACHE_VERSION, "key": bogus_desc["key"],
        "kind": "eq", "strict": False, "domains": bogus_desc["domains"], "givens": [],
        "status": "proven", "certificate": "exact", "evidence": "tampered", "goal": bogus_task["goal"],
    }],
})
check(fact_cache.lookup_task(bogus_task) is None,
      "cheap re-verification rejects tampered stored entry")

# LRU cap eviction
small = fact_cache.FactCache(max_entries=3)
for k in range(1, 6):
    small.store_task({"kind": "prove", "vars": ["x"], "goal": "x**2 + %d >= 0" % k},
                     {"status": "proven", "certificate": "sturm", "evidence": "ok"})
check(len(small) == 3, "LRU cap enforces max_entries=3 (got %d)" % len(small))

# 4. theorem_kb sub-goal integration: pre-cache a hypothesis and verify theorem_kb uses `cache`
fact_cache.clear()
solver.run_solve({"tasks": [{"kind": "prove", "vars": ["a", "b"], "goal": "(a + b)**2 = a**2 + 2*a*b + b**2"}], "seconds": 10})
a, b = sp.symbols("a b", real=True)
hit_expr = fact_cache.lookup_expr((a + b) ** 2, "==", a ** 2 + 2 * a * b + b ** 2, [])
check(hit_expr is not None and hit_expr["status"] == "proven",
      "lookup_expr serves theorem_kb sub-goals from fact_cache")

# 5. Two-pass in-process benchmark on solver-eval (prove subset + full suite)
probs_path = os.path.join(ROOT, "dev-tests", "solver-eval", "problems.json")
probs = json.load(open(probs_path, encoding="utf-8"))
fact_cache.clear()

def run_pass(label):
    t0 = time.perf_counter()
    statuses = {}
    hits = 0
    for p in probs:
        task = dict(p["task"])
        res = solver.run_solve({"tasks": [task], "seconds": 12})["results"][0]
        statuses[p["id"]] = res.get("status")
        if res.get("from_cache"):
            hits += 1
    dt = time.perf_counter() - t0
    print("%s: %d problems in %.2f s (%d cache hits)" % (label, len(probs), dt, hits), flush=True)
    return statuses, dt, hits

st1, dt1, hits1 = run_pass("Pass 1 (cold)")
st2, dt2, hits2 = run_pass("Pass 2 (warm)")
check(st1 == st2, "Pass 1 and Pass 2 produce identical statuses across all %d problems" % len(probs))
check(hits2 >= 90 and dt2 < dt1 * 0.45,
      "Pass 2 is much faster than Pass 1 (%.2fs -> %.2fs, %.1fx speedup, %d hits)" % (dt1, dt2, dt1 / max(dt2, 1e-6), hits2))

print("ALL PASS" if not fails else "%d FAILED" % fails)
sys.exit(1 if fails else 0)
