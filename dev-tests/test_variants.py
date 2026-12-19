"""Tests for engine-src/variants.py (Job 13: engine-made variants with 0 Claude calls).

Run from repo root: python3 dev-tests/test_variants.py
Tests 10 diverse seed items x 10 variants = 100 generated variants:
  - 100% independently re-verified by solver.py
  - 0 duplicates across variants (and distinct from seed)
  - 100% solution structure preserved (classified by variants.classify_structure)
  - Reports time per variant and tests optional geometry numeric variant helper.
"""
import json
import os
import sys
import time

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(ROOT, "engine-src"))

import alg_runner
import variants

SEEDS = [
    {
        "name": "1. Quadratic equation (2 distinct integer roots, Δ > 0)",
        "template": {
            "q_template": "Solve $x^2 - {a+b}x + {a*b} = 0$.",
            "solution_template": "Factor $(x - {a})(x - {b}) = 0$, giving {ans}.",
            "params": {"a": {"range": [1, 10], "type": "int"}, "b": {"range": [2, 12], "type": "int"}},
            "task": {"kind": "equation", "vars": ["x"], "goal": "x**2 - ({a}+{b})*x + ({a}*{b}) = 0"},
            "seed_values": {"a": 2, "b": 3},
        },
    },
    {
        "name": "2. Radical equation with 1 valid root & 1 extraneous root",
        "template": {
            "q_template": "Solve $\\sqrt{x + {a}} = x - {b}$.",
            "solution_template": "Condition $x \\ge {b}$. Squaring gives $(x - {b})^2 = x + {a}$. Valid root: {ans}.",
            "params": {"a": {"range": [1, 20], "type": "int"}, "b": {"range": [1, 12], "type": "int"}},
            "task": {"kind": "equation", "vars": ["x"], "goal": "sqrt(x + {a}) = x - {b}"},
            "seed_values": {"a": 3, "b": 3},
        },
    },
    {
        "name": "3. 2x2 linear system (unique integer solution)",
        "template": {
            "q_template": "Solve the system $x + y = {a + b}$ and $2x - y = {2*a - b}$.",
            "solution_template": "Adding equations gives $3x = {3*a}$, hence {ans}.",
            "params": {"a": {"range": [1, 12], "type": "int"}, "b": {"range": [1, 12], "type": "int"}},
            "task": {"kind": "system", "vars": ["x", "y"], "equations": ["x + y = {a + b}", "2*x - y = {2*a - b}"]},
            "seed_values": {"a": 2, "b": 3},
        },
    },
    {
        "name": "4. Rational inequality (2-piece sign-chart set)",
        "template": {
            "q_template": "Solve $\\frac{x - {a}}{x + {b}} \\ge 0$.",
            "solution_template": "Critical points $x = {a}$ and $x = -{b}$. Solution set: {ans}.",
            "params": {"a": {"range": [1, 10], "type": "int"}, "b": {"range": [1, 10], "type": "int"}},
            "task": {"kind": "inequality_solve", "vars": ["x"], "goal": "(x - {a})/(x + {b}) >= 0"},
            "seed_values": {"a": 1, "b": 2},
        },
    },
    {
        "name": "5. AM-GM extremum (interior equality at x = k)",
        "template": {
            "q_template": "For $x > 0$, find the minimum value of ${a}x + \\frac{{a*k*k}}{x}$.",
            "solution_template": "By AM-GM, ${a}x + {a*k*k}/x \\ge {2*a*k}$, attained at $x = {k}$. Answer: {ans}.",
            "params": {"a": {"range": [1, 5], "type": "int"}, "k": {"range": [1, 8], "type": "int"}},
            "task": {"kind": "extremum", "want": "min", "vars": ["x:positive"], "goal": "{a}*x + ({a}*{k}*{k})/x"},
            "seed_values": {"a": 1, "k": 3},
        },
    },
    {
        "name": "6. Quadratic extremum (completing the square)",
        "template": {
            "q_template": "Find the minimum value of $x^2 - {2*a}x + {a*a + c}$.",
            "solution_template": "Complete the square: $(x - {a})^2 + {c} \\ge {c}$. Answer: {ans}.",
            "params": {"a": {"range": [1, 10], "type": "int"}, "c": {"range": [1, 15], "type": "int"}},
            "task": {"kind": "extremum", "want": "min", "vars": ["x"], "goal": "x**2 - 2*{a}*x + {a*a + c}"},
            "seed_values": {"a": 3, "c": 2},
        },
    },
    {
        "name": "7. Exact radical evaluation (scaled 3-4-5 hypotenuse + offset)",
        "template": {
            "q_template": "Evaluate $\\sqrt{(3\\cdot {k})^2 + (4\\cdot {k})^2} + {c}$.",
            "solution_template": "$\\sqrt{9\\cdot {k*k} + 16\\cdot {k*k}} + {c} = {5*k} + {c} = {ans}$.",
            "params": {"k": {"range": [1, 12], "type": "int"}, "c": {"range": [1, 15], "type": "int"}},
            "task": {"kind": "evaluate", "goal": "sqrt((3*{k})**2 + (4*{k})**2) + {c}"},
            "seed_values": {"k": 1, "c": 2},
        },
    },
    {
        "name": "8. Parameter quadratic (find m for 2 distinct real roots)",
        "template": {
            "q_template": "Find $m$ so that $x^2 - 2mx + {a}m + {b} = 0$ has two distinct real roots.",
            "solution_template": "Require $\\Delta' = m^2 - {a}m - {b} > 0$, giving {ans}.",
            "params": {"a": {"range": [1, 8], "type": "int"}, "b": {"range": [1, 12], "type": "int"}},
            "task": {"kind": "parameter", "param": "m", "vars": ["x"], "goal": "x**2 - 2*m*x + {a}*m + {b} = 0", "want": "count", "count": 2},
            "seed_values": {"a": 1, "b": 2},
        },
    },
    {
        "name": "9. Integer equation (small-box Diophantine)",
        "template": {
            "q_template": "Find all positive integers $x, y$ with $x + y = {a + b}$ and $x \\cdot y = {a * b}$.",
            "solution_template": "Factoring gives {ans}.",
            "params": {"a": {"range": [1, 9], "type": "int"}, "b": {"range": [2, 10], "type": "int"}},
            "task": {"kind": "integer", "vars": ["x:natural", "y:natural"], "equations": ["x + y = {a + b}", "x*y = {a*b}"], "range": {"x": [1, 15], "y": [1, 15]}},
            "seed_values": {"a": 2, "b": 5},
        },
    },
    {
        "name": "10. Proved weighted inequality",
        "template": {
            "q_template": "For $a, b > 0$, prove ${k}\\left(\\frac{a}{b} + \\frac{b}{a}\\right) + {c} \\ge {2*k + c}$.",
            "solution_template": "Since $a/b + b/a \\ge 2$, multiplying by ${k} > 0$ and adding ${c}$ gives the claim.",
            "params": {"k": {"range": [1, 12], "type": "int"}, "c": {"range": [0, 12], "type": "int"}},
            "task": {"kind": "prove", "vars": ["a:positive", "b:positive"], "goal": "{k}*(a/b + b/a) + {c} >= {2*k + c}"},
            "seed_values": {"k": 1, "c": 0},
        },
    },
]

fails = 0
def check(ok, msg):
    global fails
    print(("PASS " if ok else "FAIL ") + msg, flush=True)
    if not ok:
        fails += 1

total_vars = 0
total_reverified = 0
total_dups = 0
total_struct_ok = 0
t_all = time.perf_counter()

for idx, s in enumerate(SEEDS):
    out = json.loads(alg_runner.run_json(json.dumps({
        "mode": "variants",
        "template": s["template"],
        "count": 10,
        "seed": 100 + idx,
        "per_variant_s": 1.0,
        "max_seconds": 25.0,
    })))
    vs = out.get("variants") or []
    base_st = out.get("base_structure")
    sigs = [v["sig"] for v in vs]
    dups = len(sigs) - len(set(sigs))
    struct_ok = sum(1 for v in vs if v["structure"] == base_st)
    reok = sum(1 for v in vs if variants._reverify_variant(v["engine"], v["answer"]))
    total_vars += len(vs)
    total_reverified += reok
    total_dups += dups
    total_struct_ok += struct_ok
    ms_each = (out.get("seconds", 0) * 1000.0) / max(1, len(vs))
    check(len(vs) == 10 and reok == 10 and dups == 0 and struct_ok == 10,
          "%s -> %d/10 variants, %d/10 re-verified, %d dups, %d/10 structure kept (%.0f ms/variant)" % (
              s["name"], len(vs), reok, dups, struct_ok, ms_each))

# Also test broken solution_template fallback -> answer_only=True
out_ao = variants.generate_variants({
    "template": {
        "q_template": "Evaluate ${a} + {b}$.",
        "solution_template": "Uses missing placeholder {unknown_var}.",
        "params": {"a": {"range": [1, 8], "type": "int"}, "b": {"range": [1, 8], "type": "int"}},
        "task": {"kind": "evaluate", "goal": "{a} + {b}"},
        "seed_values": {"a": 1, "b": 1},
    },
    "count": 2,
})
check(len(out_ao.get("variants") or []) == 2 and all(v["answer_only"] for v in out_ao["variants"]),
      "unresolved solution_template cleanly marks variant as answer_only=True")

# Optional geometry numeric variant helper
geo_out = variants.run({
    "geo": True,
    "construction": "a = Pt(0.0, 0.0)\nb = Pt(3.0, 0.0)\nc = Pt(0.0, 4.0)\nm = Mid(b, c)",
    "points": "a b c m",
    "goal": "coll b m c",
    "ask": {"kind": "dist", "pts": ["a", "m"]},
    "count": 3,
})
check(geo_out.get("status") == "done" and len(geo_out.get("variants") or []) == 3 and all(v["goal_holds"] and v["value"] > 0 for v in geo_out["variants"]),
      "geometry numeric variant helper generates 3 valid perturbed constructions with recomputed lengths")

dt_all = time.perf_counter() - t_all
print("\nSUMMARY: %d/100 variants, %d/%d re-verified (%.0f%%), %d duplicates, %d/%d structure kept, %.0f ms/variant (total %.2f s)" % (
    total_vars, total_reverified, total_vars, 100.0 * total_reverified / max(1, total_vars),
    total_dups, total_struct_ok, total_vars, 1000.0 * dt_all / max(1, total_vars), dt_all))
print("ALL PASS" if not fails else "%d FAILED" % fails)
sys.exit(1 if fails else 0)
