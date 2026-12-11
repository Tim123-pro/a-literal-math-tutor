"""The exact random checker (engine-src/exact_check.py) and lemma mining (engine-src/lemmas.py) on the eval set.

  python3 run_exact.py [--only h11,h12] [--mine]

Every goal must be decided right: "true" goals true, traps and false goals false, reject problems flagged, angles
right. Prints exact (mod-p, with the error bound) vs numeric, the time per problem and the totals; exit 1 on any
WRONG. --mine also checks that lemma mining finds the Mai Phu Khang lemmas (IJ perp AG, J K E F concyclic).
"""
import json, os, sys, time
from fractions import Fraction
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "engine-src"))
import exact_check as X

def verdict(e, r, i):
    if e == "facts_false": return "right" if r["status"] == "facts_false" else "WRONG"
    if r["status"] != "done": return "open"
    x = r["results"][i]; st = x["status"]
    if e == "true": return "right" if st == "true" else "WRONG" if st == "false" else "open"
    if e in ("trap", "false"): return "right" if st == "false" else "WRONG" if st == "true" else "open"
    if e.startswith("deg:"):
        want, v = float(e[4:]), x.get("value_deg")
        if v is None: return "open"
        d = float(Fraction(v)) % 180
        return "right" if min(abs(d - want), abs(d - (180 - want))) < 1e-9 else "WRONG"
    return "WRONG"

def main():
    args = sys.argv[1:]
    only = set(args[args.index("--only") + 1].split(",")) if "--only" in args else None
    probs = json.load(open(os.path.join(HERE, "problems.json")))
    tot = {"right": 0, "open": 0, "WRONG": 0}; times = []; exact = numeric = 0
    for p in probs:
        if only and p["id"] not in only: continue
        t = time.time()
        r = X.run_exact(dict(construction=p["construction"], facts=p["facts"], goals=p["goals"]))
        dt = time.time() - t; times.append((dt, p["id"]))
        vs = [verdict(e, r, i) for i, e in enumerate(p["expect"])]
        for v in vs: tot[v] += 1
        for x in r.get("results") or []:
            if x.get("exact"): exact += 1
            else: numeric += 1
        how = ",".join(("exact" if x.get("exact") else "num") for x in r.get("results") or []) or r["status"]
        flag = "" if all(v == "right" for v in vs) else "   <-- " + "/".join(vs)
        print("%-4s %6.3fs %-14s %s%s" % (p["id"], dt, how[:14], "/".join(vs), flag))
    times.sort()
    print("\n%s | exact %d, numeric %d | total %.2f s, slowest %s" % (", ".join("%s %d" % kv for kv in tot.items()), exact, numeric,
          sum(t for t, _ in times), ", ".join("%s %.3fs" % (i, t) for t, i in times[-3:])))
    bad = tot["WRONG"]
    if "--mine" in args:
        import lemmas
        P = {p["id"]: p for p in probs}["h11"]
        m = lemmas.run_mine(dict(construction=P["construction"], points=P["points"], facts=P["facts"], goals=[P["goals"][1]]))
        preds = [l["pred"] for l in m["lemmas"]]
        def has(kind, pts):
            return any(l["kind"] == kind and set(l["points"]) == set(pts) for l in m["lemmas"])
        ok1 = has("perp", "agij")
        ok2 = any(l["kind"] == "cyclic" and set("efjk") <= set(l["points"]) for l in m["lemmas"])
        print("mining h11 (goal b): %d lemmas in %.2f s; IJ perp AG: %s; J, K, E, F concyclic: %s" % (len(preds), m["seconds"], ok1, ok2))
        if not (ok1 and ok2): bad += 1
    sys.exit(1 if bad else 0)

if __name__ == "__main__":
    main()
