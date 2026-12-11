"""Run problems.json through Newclid (https://github.com/Newclid/Newclid, Apache-2.0), natively, for comparison with
our engines. Not part of the app: Newclid isn't shipped (see "Newclid" in README.md for why).

Setup (a separate venv, so Newclid's own numpy / SymPy don't replace the app's versions used by run_native.py):
  python3 -m venv /tmp/ncenv && /tmp/ncenv/bin/pip install "newclid[yuclid]==3.0.1" pyyaml
  PATH=/tmp/ncenv/bin:$PATH /tmp/ncenv/bin/python run_newclid.py ENGINE OUT.json [--only id,id] [--seconds 60]

ENGINE
  yuclid   Newclid 3.0.1 as installed: DDARN with the C++ yuclid engine (a native program it calls with subprocess)
  raw      the yuclid program alone with its metric reasoning switched on (length and squared-length chasing,
           equations); proven / not proven only: Newclid 3.0.1 can't read its proofs then
  python   the pure-Python DDARN + SymPy AR (the only part that could run in Pyodide); in 3.0.1 it needs two one-line
           fixes (ar_predicates.py: `.items()` in enumerate_lconsts; mapping_matcher.py: `mapping.get(arg, arg)`) and
           still fails on most problems; rules with equations or numeric constants are left out

Our construction (engine-src/ag_runner.py helpers) gives the coordinates; facts and goals are passed in the same
language with two changes: aconst is measured the other way round, and an acompute goal becomes the aconst of the
drawn angle (snapped to a fraction of pi), so a proof certifies that value. Each problem runs in a fresh process.
Grade with: python3 run_newclid.py --grade OUT.json [OUT2.json ...]
"""
import json, os, sys, time, subprocess, tempfile, math
from fractions import Fraction

HERE = os.path.dirname(os.path.abspath(__file__))
ENGINE_SRC = os.path.join(HERE, "..", "..", "engine-src")
sys.path.insert(0, ENGINE_SRC)


def conv(t, P, raw=False):
    """Our predicate -> Newclid's. Returns (text, certified value in degrees or None). Newclid's Python side measures
    aconst the other way round from us and from the yuclid program (its adapter turns them around)."""
    w = t.split()
    if w[0] == "aconst":
        return (t if raw else "aconst %s %s %s %s %s" % (w[3], w[4], w[1], w[2], w[5])), None
    if w[0] == "acompute":
        a, b, c, d = (P[x] for x in w[1:5])
        v = math.degrees(math.atan2(*(d - c)[::-1]) - math.atan2(*(b - a)[::-1])) % 180
        f = Fraction(v / 180).limit_denominator(72)
        if abs(float(f) * 180 - v) > 1e-6:
            raise ValueError("angle %.6f is not a simple fraction of pi" % v)
        if raw: w[1:5] = w[3], w[4], w[1], w[2]
        return "aconst %s %s %s %s %dpi/%d" % (w[1], w[2], w[3], w[4], f.numerator, f.denominator), str(f * 180)
    return t, None


def solve_newclid(job):
    import ag_runner as ag
    import numpy as np
    from newclid.problem import ProblemSetup, PredicateConstruction, predicate_from_str
    from newclid.symbols.points_registry import Point
    from newclid.numerical.geometries import PointNum
    from newclid.api import GeometricSolverBuilder, PythonDefault
    t0 = time.time()
    names = list(job["points"])
    P = ag.build_points(job["construction"], names)
    pts = tuple(Point(name=n, num=PointNum(x=float(P[n][0]), y=float(P[n][1]))) for n in names)
    facts = tuple(PredicateConstruction.from_str(conv(f, P)[0]) for f in ag._split_preds(job.get("facts", "")))
    cv = [conv(g, P) for g in job["goals"]]
    goals = [PredicateConstruction.from_str(c[0]) for c in cv]
    py = job["engine"] == "python"

    def builder():
        b = GeometricSolverBuilder(rng=np.random.default_rng(0), api_default=PythonDefault() if py else None)
        if py:
            b.with_rules([r for r in b.rules
                          if not ({c.name for c in r.conclusions} | {p.name for p in r.premises}) & {"lequation", "aequation"}
                          and all(str(v)[:1].isalpha() for x in (*r.premises, *r.conclusions) for v in x.variables)])
        return b

    probe = builder().build(ProblemSetup(name="p", points=pts, assumptions=facts, goals=())).proof_state
    for f in facts:
        if not probe.check_numerical(predicate_from_str(str(f), probe.symbols.points)):
            return {"status": "facts_false", "message": str(f)}
    results = [None if probe.check_numerical(predicate_from_str(str(g), probe.symbols.points)) else "false" for g in goals]
    ok_goals = tuple(g for g, r in zip(goals, results) if r is None)
    solver = builder().build(ProblemSetup(name="p", points=pts, assumptions=facts, goals=ok_goals))
    ps = solver.proof_state
    deadline = t0 + job.get("seconds", 60)
    running = True
    while running and time.time() < deadline:
        running = solver.deductive_agent.step(proof=ps, rules=solver.rules)
    values, proofs = [None] * len(goals), [None] * len(goals)
    for i, g in enumerate(goals):
        if results[i] == "false":
            continue
        ok = ps.check(predicate_from_str(str(g), ps.symbols.points))
        results[i] = "proven" if ok else ("timeout" if running else "not_proven")
        if ok:
            values[i] = cv[i][1]
            proofs[i] = solver.proof([g])
    return {"status": "done", "results": results, "values": values, "proofs": proofs, "seconds": round(time.time() - t0, 3)}


def solve_raw(job):
    """The yuclid program alone, metric reasoning on, one goal per call."""
    import ag_runner as ag
    from parse import AGPredicate
    t0 = time.time()
    P = ag.build_points(job["construction"], job["points"])
    head = "".join("point %s %r %r\n" % (n, float(P[n][0]), float(P[n][1])) for n in job["points"])
    head += "".join("assume %s\n" % conv(f, P, True)[0] for f in ag._split_preds(job.get("facts", "")))
    results, values = [], []
    for g in job["goals"]:
        pr = AGPredicate.parse(g)
        if pr.name != "acompute" and not ag.numeric_holds(pr, P):
            results.append("false"); values.append(None); continue
        txt, val = conv(g, P, True)
        with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False) as f:
            f.write(head + "prove %s\n" % txt)
        cp = subprocess.run(["yuclid", "--mode", "ddar", "--log-level", "fatal", "--err-on-failure", "--input-file", f.name],
                            capture_output=True, text=True, timeout=job.get("seconds", 60))
        os.unlink(f.name)
        if "assumption" in cp.stderr and "numerically" in cp.stderr:
            return {"status": "facts_false", "message": cp.stderr[-200:]}
        results.append("proven" if cp.returncode == 0 else "not_proven"); values.append(val if cp.returncode == 0 else None)
    return {"status": "done", "results": results, "values": values, "seconds": round(time.time() - t0, 3)}


def child():
    job = json.loads(sys.stdin.read())
    try:
        out = solve_raw(job) if job["engine"] == "raw" else solve_newclid(job)
    except Exception as e:
        if type(e).__name__ == "ProofBuildError" and "numerically false" in str(e):
            out = {"status": "facts_false", "message": str(e)[:300]}
        else:
            out = {"status": "error", "message": "%s: %s" % (type(e).__name__, str(e)[:300])}
    print(json.dumps(out))


def grade(files):
    probs = {p["id"]: p for p in json.load(open(os.path.join(HERE, "problems.json")))}
    for fn in files:
        R = json.load(open(fn))["results"]
        tot = {"right": 0, "open": 0, "WRONG": 0}; t = 0.0; slow = (0.0, ""); bad = []
        for pid, p in probs.items():
            r = R.get(pid)
            if r is None: continue
            t += r["wall"]; slow = max(slow, (r["wall"], pid))
            for i, e in enumerate(p["expect"]):
                st = (r.get("results") or [None] * 9)[i] if r.get("status") == "done" else r.get("status")
                val = (r.get("values") or [None] * 9)[i] if r.get("status") == "done" else None
                if e == "facts_false": v = "right" if st == "facts_false" else "WRONG" if st == "proven" else "open"
                elif e in ("trap", "false"): v = "WRONG" if st == "proven" else "right"
                elif e.startswith("deg:"):
                    x = float(e[4:])
                    v = "open" if st != "proven" else "right" if val and min(abs(float(Fraction(val)) - x), abs(180 - float(Fraction(val)) - x)) < 1e-6 else "WRONG"
                else: v = "right" if st == "proven" else "open"
                tot[v] += 1
                if v != "right": bad.append("%s/%d %s" % (pid, i, st))
        print("%s: right %d, open %d, WRONG %d | total %.1f s, slowest %.2f s (%s)" % (fn, tot["right"], tot["open"], tot["WRONG"], t, *slow))
        print("   not right:", ", ".join(bad))


def main():
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("engine", nargs="?"); ap.add_argument("out", nargs="*")
    ap.add_argument("--only", default=""); ap.add_argument("--seconds", type=int, default=60)
    ap.add_argument("--grade", action="store_true"); ap.add_argument("--child", action="store_true")
    a = ap.parse_args()
    if a.child: return child()
    if a.grade: return grade([a.engine] + a.out)
    only = set(a.only.split(",")) if a.only else None
    res = {}
    for p in json.load(open(os.path.join(HERE, "problems.json"))):
        if only and p["id"] not in only: continue
        job = dict(construction=p["construction"], points=p["points"], facts=p["facts"], goals=p["goals"], engine=a.engine, seconds=a.seconds)
        t = time.time()
        try:
            cp = subprocess.run([sys.executable, os.path.abspath(__file__), "--child"], input=json.dumps(job), capture_output=True, text=True, timeout=a.seconds + 30)
            r = json.loads(cp.stdout.strip().splitlines()[-1]) if cp.stdout.strip() else {"status": "error", "message": cp.stderr[-300:]}
        except subprocess.TimeoutExpired:
            r = {"status": "timeout"}
        r["wall"] = round(time.time() - t, 2)
        res[p["id"]] = r
        print("%-4s %6.2fs %s %s" % (p["id"], r["wall"], r.get("status"), " ".join(r.get("results") or []) or (r.get("message") or "")[:100]), flush=True)
    json.dump({"engine": a.engine, "results": res}, open(a.out[0], "w"), indent=1, ensure_ascii=False)


if __name__ == "__main__":
    main()
