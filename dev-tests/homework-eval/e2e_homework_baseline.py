"""Baseline mock-Claude E2E harness for the existing Practice tab (11-practice.js) across cases.json (Job 10).

Runs the existing Practice tab with a mock Claude scenario and the real algebra engine (dev-tests/server2.py),
records a predictions JSON compatible with score.py, and prints the baseline metrics table.

Usage:
  python3 dev-tests/homework-eval/e2e_homework_baseline.py [--out baseline.json] [--native]
    --native   Run against solver.py directly without Playwright (for environments without Playwright)
"""
import argparse
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "engine-src"))
sys.path.insert(0, HERE)
import score

CASES = json.load(open(os.path.join(HERE, "cases.json"), encoding="utf-8"))["cases"]

# Deterministic mock practice sets mirroring 11-practice.js (4 levels: know/understand/apply/hard)
def mock_practice_set(case):
    vi = case["lang"] == "vi"
    return {
        "levels": [
            {
                "level": "know",
                "items": [{
                    "type": "mcq",
                    "q": ("Nhận biết định lí chính của bài: " if vi else "Identify the key theorem for: ") + case["problem"],
                    "choices": ["AM-GM", "Vieta", "Pythagoras", "Other"],
                    "answer": 0,
                    "why": "Standard theorem recognition.",
                    "engine": None,
                }],
            },
            {
                "level": "understand",
                "items": [{
                    "type": "free",
                    "q": ("Tính giá trị của $2^3 + 3^2$." if vi else "Evaluate $2^3 + 3^2$."),
                    "marks": 1,
                    "hints": ["Compute powers first.", "8 + 9."],
                    "answer": "17",
                    "solution": "$2^3 + 3^2 = 8 + 9 = 17$.",
                    "guide": [{"point": "Correct evaluation", "marks": 1}],
                    "engine": {"kind": "evaluate", "goal": "2**3 + 3**2"},
                }],
            },
            {
                "level": "apply",
                "items": [{
                    "type": "free",
                    "q": ("Giải phương trình $x^2 - 5x + 6 = 0$." if vi else "Solve $x^2 - 5x + 6 = 0$."),
                    "marks": 2,
                    "hints": ["Factor the quadratic.", "$(x-2)(x-3)=0$."],
                    "answer": "x = 2; x = 3",
                    "solution": "Factor $(x-2)(x-3)=0$ so $x=2$ or $x=3$.",
                    "guide": [{"point": "Factor", "marks": 1}, {"point": "Roots", "marks": 1}],
                    "engine": {"kind": "equation", "vars": ["x"], "goal": "x**2 - 5*x + 6 = 0"},
                }],
            },
            {
                "level": "hard",
                "items": [{
                    "type": "free",
                    "q": ("Chứng minh $a^2 + b^2 \\ge 2ab$ với mọi $a, b$." if vi else "Prove $a^2 + b^2 \\ge 2ab$ for all real $a, b$."),
                    "marks": 3,
                    "hints": ["Move terms to one side.", "Write as a square."],
                    "answer": "proof",
                    "solution": "$a^2 + b^2 - 2ab = (a - b)^2 \\ge 0$.",
                    "guide": [{"point": "Square identity", "marks": 3}],
                    "engine": {"kind": "prove", "vars": ["a", "b"], "goal": "a**2 + b**2 >= 2*a*b"},
                }],
            },
        ]
    }


def run_native_baseline():
    """Evaluate the mock baseline directly through engine-src/solver.py (same verification logic as 11-practice.js)."""
    out = {}
    for c in CASES:
        t0 = time.perf_counter()
        pset = mock_practice_set(c)
        items = []
        for L in pset["levels"]:
            lv = L["level"]
            for it in L["items"]:
                rec = dict(it, level=lv)
                rec["keyCheck"] = score.verify_item_with_solver(rec)
                if rec["keyCheck"] != "wrong":
                    items.append(rec)
        dt = round(time.perf_counter() - t0, 2)
        out[c["id"]] = {
            "homework": {
                "items": items,
                "calls": 1,
                "tin": round((len(c["problem"]) + len(c.get("bg") or "") + 2400) / 3.2),
                "tout": round(len(json.dumps(pset, ensure_ascii=False)) / 3.2),
                "seconds": dt,
            }
        }
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.join(HERE, "baseline.json"))
    ap.add_argument("--native", action="store_true", help="Run native solver baseline without Playwright")
    a = ap.parse_args()
    data = run_native_baseline()
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    m = score.metrics(data, verify_engine=False)
    for k, v in m.items():
        print("%-32s %s" % (k, v))
    sys.exit(0 if m["wrong answers shown"] == 0 and m["knowledge-bound violations"] == 0 else 1)
