"""Run problems.json through the geometry engines natively (CPython 3.13 + the app's numpy / SymPy), the way the app
calls them (see pipeline.py). Every engine job runs in a fresh process, like a worker call with cold caches.

Usage: python3 run_native.py ENGINE_DIR OUT.json [--quick] [--label text] [--only id,id] [--bash-all]
  --bash-all   instead of the app's path: the coordinate prover alone on every goal (coverage of that engine)
"""
import json, os, sys, time, subprocess, argparse, threading
from pipeline import run_problem

HERE = os.path.dirname(os.path.abspath(__file__))
CHILD = r'''
import sys, json, time
sys.path.insert(0, sys.argv[1])
mod = __import__(sys.argv[2])
job = sys.stdin.read()
t = time.perf_counter()
out = mod.run_json(job)
print(json.dumps({"out": json.loads(out), "wall": round(time.perf_counter() - t, 3)}))
'''

class Native:
    def __init__(self, engine): self.engine = engine
    def call(self, module, job):
        t = time.time(); err = ""
        try:
            cp = subprocess.run([sys.executable, "-c", CHILD, self.engine, module], input=json.dumps(job), capture_output=True, text=True, timeout=400)
            err = cp.stderr[-300:]
            d = json.loads(cp.stdout.strip().splitlines()[-1])
            return d["out"], d["wall"]
        except Exception as e:
            return {"status": "error", "message": "runner: %s %s" % (e, err)}, round(time.time() - t, 3)
    def start(self, module, job):
        box = {}
        th = threading.Thread(target=lambda: box.update(r=self.call(module, job))); th.start()
        class H:
            def join(_): th.join(); return box["r"]
            def poll(_): return box.get("r")
        return H()

    def beside(self, mine_job, porism_job, late):
        """One after the other here: the waiting time is what it would be side by side (see pipeline.py)."""
        _, m = self.call("ag_runner", mine_job)
        if not porism_job: return None, m, {"mine": m}
        cp = subprocess.run(["node", os.path.join(HERE, "..", "porism-trial", "one.mjs")], input=json.dumps(porism_job), capture_output=True, text=True, timeout=120)
        r = json.loads(cp.stdout); s = round(r["seconds"], 3)
        return r, s if all(x["status"] == "proved" for x in r["results"]) else max(m, min(s, m + late)), {"mine": m, "porism": s}

def bash_all(p, eng, quick=False):
    """The coordinate prover alone on every goal of the problem, independent of DDAR."""
    check, _ = eng.call("ag_runner", {"construction": p["construction"], "points": p["points"], "facts": p["facts"],
                                      "goal": p["goals"][0], "mode": "claims", "claims": [], "aux": []})
    if check.get("status") != "checked":
        return {"status": check.get("status"), "wall": 0.0}
    r, s = eng.call("alg_runner", {"mode": "bash", "construction": p["construction"], "facts": p["facts"], "coords": check["coords"],
                                   "goals": p["goals"], "seconds": 20 if quick else 40})
    return {"status": r.get("status"), "message": (r.get("message") or "")[:200], "results": r.get("results"), "wall": s}

def run_all(eng, a, P):
    only = set(a.only.split(",")) if a.only else None
    res = {}
    for p in P:
        if only and p["id"] not in only: continue
        if a.bash_all:
            r = bash_all(p, eng, a.quick); res[p["id"]] = r
            print("%-4s %6.2fs %s %s %s" % (p["id"], r["wall"], r["status"], " ".join(x["status"] for x in r.get("results") or []), r.get("message", "")[:80]), flush=True)
            continue
        r = run_problem(p, eng, a.quick, a.flow); res[p["id"]] = r
        print("%-4s %-7s %6.2fs  %s" % (p["id"], r.get("status"), r["wall"], " ".join("%s%s" % (g["status"], "/" + g["by"] if g.get("by") else "") for g in r["goals"])), flush=True)
    return res

def args():
    ap = argparse.ArgumentParser()
    ap.add_argument("engine"); ap.add_argument("out")
    ap.add_argument("--quick", action="store_true"); ap.add_argument("--label", default="")
    ap.add_argument("--only", default=""); ap.add_argument("--bash-all", action="store_true")
    ap.add_argument("--flow", default="exact", help="the app's engine sequence: porism (the app since E2), mining (the app before it, lemma mining counted), exact (2.1.0: the exact checker after DDAR), sliced (2.0.0) or v1 (before the sliced search)")
    return ap

if __name__ == "__main__":
    a = args().parse_args()
    P = json.load(open(os.path.join(HERE, "problems.json")))
    res = run_all(Native(os.path.abspath(a.engine)), a, P)
    json.dump({"label": a.label or a.engine, "where": "native", "quick": a.quick, "flow": a.flow, "bash_all": a.bash_all, "results": res}, open(a.out, "w"), indent=1, ensure_ascii=False)
