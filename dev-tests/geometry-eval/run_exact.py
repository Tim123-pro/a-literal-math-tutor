"""The exact checker (engine-src/exact_check.py) alone on every goal: is each goal decided right?
true goals -> true, traps and false goals -> false, acompute -> the right angle, a false fact -> facts_false.
Usage: python3 run_exact.py [id,id,...]"""
import json, os, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "engine-src"))
import exact_check as ec
P = json.load(open(os.path.join(HERE, "problems.json")))
only = set(sys.argv[1].split(",")) if len(sys.argv) > 1 else None
tot = {"right": 0, "WRONG": 0, "other": 0}; slow = []
for p in P:
    if only and p["id"] not in only: continue
    t = time.time()
    r = ec.check({"construction": p["construction"], "points": p["points"], "facts": p["facts"], "goals": p["goals"]})
    dt = time.time() - t; slow.append((dt, p["id"]))
    vs = []
    for i, e in enumerate(p["expect"]):
        if r["status"] != "checked":
            v = "right" if (e == "facts_false" and r["status"] == "facts_false") else "WRONG"; vs.append((v, r["status"], r.get("message", "")[:80])); continue
        x = r["results"][i]; st = x["status"]
        if e == "true": v = "right" if st in ("true", "true_rigid") else "WRONG"
        elif e.startswith("deg:"):
            want = float(e[4:]); d = x.get("value")
            v = "right" if st == "true" and d is not None and min(abs(d - want), abs(d - (180 - want))) < 1e-9 else "WRONG"
        elif e in ("trap", "false"): v = "right" if st in ("false", "varies") else "WRONG"
        else: v = "WRONG"
        vs.append((v, st + ("/x" if x.get("exact") else ""), x.get("error_log10") or x.get("why") or ""))
    for v, *_ in vs: tot[v if v in tot else "other"] += 1
    flag = "" if all(v == "right" for v, *_ in vs) else "  <<<"
    print("%-4s %-6s %5.2fs %-5s %s%s" % (p["id"], p["level"], dt, r.get("mode", r["status"])[:5], " ".join("%s:%s" % (v[0], v[1]) for v in vs), flag), flush=True)
print(tot, "total %.1f s, slowest %s" % (sum(x for x, _ in slow), sorted(slow)[-3:]))
