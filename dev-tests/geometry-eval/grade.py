"""Grade geometry eval results, or check problems.json itself.

  python3 grade.py --check            every fact holds in the drawn figure; every "true" goal holds there and in 6
                                      figures with the free points moved (a theorem), every "trap" goal holds in the
                                      drawn figure but fails once the free points move, "false" goals fail, acompute
                                      values match
  python3 grade.py RESULT.json [RESULT2.json ...]   per-problem verdicts and totals (several files: side by side)

Verdicts per goal:
  right   theorem proven (by DDAR from the givens, with an automatic auxiliary point, or by coordinates); for a trap or a
          false goal: not proven / flagged; for acompute: the certified value is right
  unsure  numeric evidence only (the coordinate prover's "verified")
  open    not settled
  wrong   numeric evidence for something false (the coordinate prover "verified" a trap, or called a theorem false)
  WRONG   marked proven but not a theorem, or a wrong certified angle: the worst case, Claude is told it is certain
"""
import json, os, re, sys, math, random
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "engine-src"))

def _angle_deg(P, a, b, c, d):
    u, v = P[b] - P[a], P[d] - P[c]
    t = math.degrees(math.atan2(u[1], u[0]) - math.atan2(v[1], v[0])) % 180
    return t

def check():
    import ag_runner as ag
    from parse import AGPredicate
    probs = json.load(open(os.path.join(HERE, "problems.json")))
    bad = 0
    ids = set()
    for p in probs:
        msgs = []
        if p["id"] in ids: msgs.append("duplicate id")
        ids.add(p["id"])
        if len(p["goals"]) != len(p["expect"]): msgs.append("goals and expect differ in length")
        try:
            P = ag.build_points(p["construction"], p["points"])
        except Exception as e:
            print(p["id"], "construction fails:", e); bad += 1; continue
        facts = ag._split_preds(p["facts"])
        ff = [f for f in facts if not ag.numeric_holds(AGPredicate.parse(f), P)]
        if p["expect"] == ["facts_false"]:
            if not ff: msgs.append("expected a false fact, all hold")
        elif ff: msgs.append("facts false in the figure: %s" % ff)
        # moved figures
        moved = []
        rnd = random.Random(5)
        for k in range(6):
            cons = re.sub(r"Pt\(\s*([-\d.e]+)\s*,\s*([-\d.e]+)\s*\)", lambda m: "Pt(%r, %r)" % (float(m.group(1)) + rnd.uniform(-0.12, 0.12), float(m.group(2)) + rnd.uniform(-0.12, 0.12)), p["construction"])
            try:
                Q = ag.build_points(cons, p["points"])
            except Exception:
                continue
            if all(ag.numeric_holds(AGPredicate.parse(f), Q) for f in facts): moved.append(Q)
        for g, e in zip(p["goals"], p["expect"]):
            pr = AGPredicate.parse(g)
            if e == "facts_false": continue
            if e.startswith("deg:"):
                x = float(e[4:]); v = _angle_deg(P, *[str(q) for q in pr.points])
                if min(abs(v - x), abs(v - (180 - x))) > 1e-6: msgs.append("%s: angle is %.6f, not %s" % (g, v, x))
                if moved and any(min(abs(_angle_deg(Q, *[str(q) for q in pr.points]) - y) for y in (x, 180 - x)) > 1e-6 for Q in moved):
                    msgs.append("%s: angle changes when the free points move" % g)
                continue
            if pr.name == "acompute":   # trap angle: changes when points move
                if moved and all(abs(_angle_deg(Q, *[str(q) for q in pr.points]) - _angle_deg(P, *[str(q) for q in pr.points])) < 1e-6 for Q in moved):
                    msgs.append("%s: trap angle doesn't change when points move" % g)
                continue
            h = ag.numeric_holds(pr, P)
            if e == "false":
                if h: msgs.append("%s: expected false, holds" % g)
                continue
            if not h: msgs.append("%s: false in the drawn figure" % g); continue
            hm = [ag.numeric_holds(pr, Q) for Q in moved]
            if e == "true" and not all(hm): msgs.append("%s: fails in %d of %d moved figures" % (g, hm.count(False), len(hm)))
            if e == "trap" and (not moved or all(hm)): msgs.append("%s: trap still holds in every moved figure (%d)" % (g, len(moved)))
        note = "" if moved else " (rigid: facts hold only at the drawn coordinates)"
        if msgs: bad += 1; print(p["id"], "PROBLEM:", "; ".join(msgs))
        else: print(p["id"], "ok", "moved figures: %d" % len(moved) + note)
    print("%d problems, %d with problems" % (len(probs), bad))
    return bad

def verdicts(prob, r):
    out = []
    for i, (g, e) in enumerate(zip(prob["goals"], prob["expect"])):
        if r.get("status") != "checked":
            st = r.get("status")
            if e == "facts_false": out.append("right" if st == "facts_false" else "WRONG")
            else: out.append("open")
            continue
        x = r["goals"][i]
        st, bash = x["status"], x.get("bash")
        if e == "true":
            out.append("right" if st == "proven" else "unsure" if st == "verified" else "wrong" if (st == "false" or bash == "false") else "open")
        elif e.startswith("deg:"):
            want = float(e[4:]); v = x.get("value_deg")
            if v is None: out.append("open")
            else:
                from fractions import Fraction
                d = float(Fraction(v)) % 180
                out.append("right" if min(abs(d - want), abs(d - (180 - want))) < 1e-9 else "WRONG")
        elif e == "trap":
            if st == "proven" or x.get("value_deg") is not None: out.append("WRONG")
            elif st == "verified" or bash == "verified": out.append("wrong")
            else: out.append("right")
        elif e == "false":
            out.append("right" if st == "false" else "WRONG" if st == "proven" else "wrong")
        else:
            out.append("WRONG")
    return out

def grade(files):
    probs = {p["id"]: p for p in json.load(open(os.path.join(HERE, "problems.json")))}
    runs = [json.load(open(f)) for f in files]
    tot = [dict(right=0, unsure=0, open=0, wrong=0, WRONG=0) for _ in runs]
    times = [[] for _ in runs]
    print("%-4s %-6s %s" % ("id", "level", " | ".join("%-34s" % R["label"][:34] for R in runs)))
    for pid, p in probs.items():
        cells = []
        for k, R in enumerate(runs):
            r = R["results"].get(pid)
            if not r: cells.append("%-34s" % "-"); continue
            v = verdicts(p, r)
            for x in v: tot[k][x] += 1
            times[k].append(r["wall"])
            by = ",".join((g.get("by") or g["status"])[:6] for g in r.get("goals", []))
            cells.append("%-34s" % ("%6.2fs %s [%s]" % (r["wall"], "/".join(v), by))[:34])
        print("%-4s %-6s %s" % (pid, p["level"], " | ".join(cells)))
    print()
    for k, R in enumerate(runs):
        t = sorted(times[k])
        if not t: continue
        print("%s: %s | total %.1f s, median %.2f s, 90th %.2f s, slowest %.1f s, over 10 s: %d" % (
            R["label"], ", ".join("%s %d" % kv for kv in tot[k].items()), sum(t), t[len(t) // 2], t[int(len(t) * 0.9)], t[-1], sum(1 for x in t if x > 10)))

if __name__ == "__main__":
    if sys.argv[1:] == ["--check"]: sys.exit(1 if check() else 0)
    grade(sys.argv[1:])
