"""Run problems.json through the algebra solver natively (CPython + the app's SymPy version), one job per problem,
the way the app sends it: {"mode": "solve", "tasks": [task], "seconds": S} with S = 30 (Normal) or 14 (Quick).

Usage: python3 run_native.py ENGINE_DIR OUT.json [--seconds 30] [--label text] [--only id,id]
Each problem runs in a fresh process so one slow case can't affect the next (and SymPy caches don't carry over).
"""
import json, os, sys, time, subprocess, argparse

HERE = os.path.dirname(os.path.abspath(__file__))
CHILD = r'''
import sys, json, time
sys.path.insert(0, sys.argv[1])
t0 = time.perf_counter()
import alg_runner
imp = time.perf_counter() - t0
job = json.loads(sys.stdin.read())
t1 = time.perf_counter()
out = json.loads(alg_runner.run_json(json.dumps(job)))
print(json.dumps({"out": out, "wall": round(time.perf_counter() - t1, 3), "import": round(imp, 3)}))
'''

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("engine"); ap.add_argument("out")
    ap.add_argument("--seconds", type=float, default=30); ap.add_argument("--label", default="")
    ap.add_argument("--only", default="")
    a = ap.parse_args()
    P = json.load(open(os.path.join(HERE, "problems.json")))
    only = set(a.only.split(",")) if a.only else None
    res = {}
    for p in P:
        if only and p["id"] not in only: continue
        job = {"mode": "solve", "tasks": [dict(p["task"], id="t1", part="")], "seconds": a.seconds}
        t = time.time()
        try:
            cp = subprocess.run([sys.executable, "-c", CHILD, os.path.abspath(a.engine)], input=json.dumps(job), capture_output=True, text=True, timeout=a.seconds + 60)
            d = json.loads(cp.stdout.strip().splitlines()[-1])
            r = d["out"]["results"][0] if d["out"].get("results") else {"status": d["out"].get("status"), "message": d["out"].get("message")}
            r["wall"] = d["wall"]
        except Exception as e:
            r = {"status": "error", "message": "runner: " + str(e)[:200], "wall": round(time.time() - t, 2)}
        res[p["id"]] = r
        print("%-5s %-18s %6.2fs" % (p["id"], r.get("status"), r["wall"]), flush=True)
    json.dump({"label": a.label or a.engine, "seconds": a.seconds, "results": res}, open(a.out, "w"), indent=1, ensure_ascii=False)
