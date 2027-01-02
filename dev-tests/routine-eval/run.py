"""python3 run.py problems.json jobs.json [--show id] [--engine DIR]: engine + grade (see README.md)."""
import json, os, sys, time
H = os.path.dirname(os.path.abspath(__file__)); a = sys.argv[1:]
sys.path.insert(0, a[a.index("--engine") + 1] if "--engine" in a else os.path.join(H, "../../engine-src"))
import sympy as sp, alg_runner
P, J = json.load(open(a[0])), json.load(open(a[1])); show = a[a.index("--show") + 1].split(",") if "--show" in a else []
m = sp.Symbol("m", real=True)
def val(s): return complex(sp.N(sp.sympify(s), 30)).real
def same(kind, got, want):
    if kind == "proof": return got is want
    if kind == "value": return abs(val(got) - val(want)) < 1e-12
    if kind == "sols":
        A, B = [sorted([[round(val(v), 9) for v in r] for r in q]) for q in (got, want)]; return A == B
    g, w = sp.sympify(got), sp.sympify(want); return g == w or sp.simplify(g.symmetric_difference(w)) == sp.S.EmptySet
tally = {}; tot = 0
for p in P:
    want = {q["part"]: q for q in p["parts"]}; j = J.get(p["id"]); t = time.time(); why = "not read"
    r = json.loads(alg_runner.run_json(json.dumps({"mode": "routine", "parts": j["parts"], "lang": "en" if p["text"].startswith("Solve") else "vi", "seconds": 15}))) if j else None
    dt = time.time() - t; tot += dt
    if not r or r["status"] != "solved": v = "refused"; why = why if not r else r.get("why") or r.get("message")
    else:
        got = {q["part"]: q["answer"] for q in r["parts"]}
        ok = bool(want) and p["group"] != "trap" and all(k in got and got[k]["kind"] == w["kind"] and same(w["kind"], got[k]["value"], w["answer"]) for k, w in want.items())
        v = "right" if ok else "WRONG"; why = "" if ok else str(got)
    if not want: v = "refused (as it should)" if v == "refused" else v
    tally[v] = tally.get(v, 0) + 1; print("%-5s %-18s %-24s %.2fs %s" % (p["id"], p["group"], v, dt, why[:120]))
    if p["id"] in show and r and r["status"] == "solved":
        for q in r["parts"]: print("  [%s]" % q["part"]); [print("   ", "*" if l["graded"] else " ", l["text"]) for l in q["lines"]]
n = sum(1 for p in P if p["parts"]); print("TOTAL", tally, "| 0-call rate %d/%d = %.0f%% | %.1f s" % (tally.get("right", 0), n, 100 * tally.get("right", 0) / max(n, 1), tot))
sys.exit(1 if tally.get("WRONG") else 0)
