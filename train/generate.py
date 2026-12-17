"""Training data for the auxiliary-point ranker (plan step E4), AlphaGeometry-style, with the app's own engines.

One sample: a random figure (a free triangle + a few standard constructions), a "hard" relation in it (true in
every exact random figure, NOT derivable by DDAR from the givens: lemmas.run_mine finds these), and the standard
auxiliary points the search would try for it (ag_runner.candidates + _rank). Each of the top K candidates is added
to the figure and DDAR runs again: label 1 if it now proves the relation. Rows keep the candidate's features
(aux_model.FEATURES), its label and its place in today's hand-tuned order.

  python3 train/generate.py --n 40 --seed 1 --out train/data/sample.jsonl         (local, a few minutes)
  python3 train/generate.py --n 3000 --seed 7 --out data/big.jsonl --workers 2    (Colab)

Pure Python + numpy + the files in engine-src/ (no network).
"""
import argparse
import json
import os
import random
import sys
import time
from multiprocessing import Pool

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "engine-src"))

import numpy as np  # noqa: E402
import ag_runner as AG  # noqa: E402
import lemmas  # noqa: E402
from parse import AGPoint, AGProblem, AGPredicate  # noqa: E402
from ddar import DDAR  # noqa: E402

KEEP_KINDS = ["mid", "foot", "inter", "circ", "orth", "inc", "bis", "lc", "refl", "para"]
# constructions that create structure (concyclic points, perpendiculars, midpoints) are drawn more often
WEIGHT = {"mid": 4, "foot": 4, "circ": 3, "orth": 3, "inc": 2, "lc": 3, "inter": 2, "bis": 1, "para": 1, "refl": 1}
LEMMA_PREDS = ("perp", "para", "cong", "cyclic", "coll", "eqangle", "eqratio")


def random_figure(rng, steps):
    """A free triangle a, b, c and `steps` standard constructions on top (named p1, p2, …)."""
    while True:
        pts = [(rng.uniform(-1, 1), rng.uniform(-1, 1)) for _ in range(3)]
        (ax, ay), (bx, by), (cx, cy) = pts
        area = abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax))
        sides = [np.hypot(bx - ax, by - ay), np.hypot(cx - bx, cy - by), np.hypot(ax - cx, ay - cy)]
        if area > 0.25 and min(sides) > 0.5:
            break
    cons = ["%s = Pt(%.6f, %.6f)" % (n, x, y) for n, (x, y) in zip("abc", pts)]
    names = ["a", "b", "c"]
    facts = []
    # a classic configuration to start from: relations that need an auxiliary point are far more common there
    t = rng.choice(["plain", "circum", "ortho", "incircle", "cyclic4"])
    if t in ("circum", "cyclic4"):
        cons.append("o = Circumcenter(a, b, c)"); names.append("o"); facts += ["cong o a o b", "cong o a o c"]
    if t == "cyclic4":
        cons.append("d = OnCircle(o, a, %d)" % rng.randint(20, 340)); names.append("d"); facts.append("cong o d o a")
    if t == "ortho":
        cons += ["h = Orthocenter(a, b, c)", "d = Foot(a, b, c)", "e = Foot(b, a, c)"]; names += ["h", "d", "e"]
        facts += ["perp a h b c", "perp b h a c", "coll b c d", "perp a d b c", "coll a c e", "perp b e a c"]
    if t == "incircle":
        cons += ["i = Incenter(a, b, c)", "d = Foot(i, b, c)", "e = Foot(i, a, c)"]; names += ["i", "d", "e"]
        facts += ["eqangle b a b i b i b c", "eqangle c a c i c i c b", "coll b c d", "perp i d b c", "coll a c e", "perp i e a c"]
    for k in range(steps):
        job = {"construction": "\n".join(cons), "points": names, "facts": ", ".join(facts), "goal": "coll a b c"}
        ctx, err = AG._prepare(dict(job, goal=None)) if False else AG._prepare(job)
        if err:
            return None
        cands = [c for c in AG.candidates(job, ctx["P"], ctx["preds"]) if c["kind"] in KEEP_KINDS]
        cands.sort(key=lambda c: -WEIGHT[c["kind"]] * rng.random())
        added = False
        for c in cands[:40]:
            name = "p%d" % (k + 1)
            cc = c["construction"].replace(c["name"] + " =", name + " =", 1)
            ff = " ".join(name if w == c["name"] else w for w in c["facts"].replace(",", " , ").split()).replace(" , ", ", ")
            trial = {"construction": "\n".join(cons + [cc]), "points": names + [name], "facts": ", ".join(facts + [ff]), "goal": "coll a b c"}
            _, e2 = AG._prepare(trial)
            if e2:
                continue
            P = AG.build_points(trial["construction"], trial["points"])
            if np.linalg.norm(P[name]) > 4:
                continue
            cons.append(cc); names.append(name); facts.append(ff); added = True
            break
        if not added:
            return None
    return {"construction": "\n".join(cons), "points": names, "facts": ", ".join(facts)}


def label(job, goal, K, closure_s):
    """Rows (features, label) for the top K candidates of the search for `goal` in `job`."""
    job = dict(job, goal=goal)
    ctx, err = AG._prepare(job)
    if err:
        return []
    P = ctx["P"]
    goal_pts = [str(x) for x in AGPredicate.parse(goal).points]
    cands = AG._rank(AG.candidates(job, P, ctx["preds"])[:2500], P, goal_pts, None, keep_features=True)[:K]
    steps = ["%s@%r_%r = " % (n, float(P[n][0]), float(P[n][1])) for n in ctx["names"]]
    prob = AGProblem.parse("; ".join(steps) + ", ".join(ctx["preds"]))
    base = DDAR(prob.points)
    n2p = {p.name: p for p in prob.points}
    for pr in prob.preds:
        base.force_pred(pr)
    AG.budget_closure(base, closure_s)
    if AG._check(base, n2p, goal)[0]:
        return []                                   # DDAR proves it without help: not a sample
    rows = []
    for i, c in enumerate(cands):
        try:
            v = np.asarray(c["_value"], dtype=float)
            point = AGPoint(c["name"], v)
            PP = dict(P, **{c["name"]: v})
            preds = [AG._parse_checked(t, PP) for t in AG._split_preds(c["facts"])]
            if not all(AG.numeric_holds(p, PP) for p in preds):
                continue
            d = base.clone()
            d.add_points([point])
            m = dict(n2p); m[c["name"]] = point
            for p in preds:
                d.force_pred(p.replace_points(m))
            AG.budget_closure(d, closure_s)
            y = 1 if AG._check(d, m, goal)[0] else 0
        except Exception:
            continue
        rows.append({"x": c["_features"], "y": y, "h_rank": i, "kind": c["kind"]})
    return rows


def _ddar_of(job, closure_s):
    ctx, err = AG._prepare(job)
    if err:
        return None, None, None
    P = ctx["P"]
    steps = ["%s@%r_%r = " % (n, float(P[n][0]), float(P[n][1])) for n in ctx["names"]]
    prob = AGProblem.parse("; ".join(steps) + ", ".join(ctx["preds"]))
    d = DDAR(prob.points)
    for pr in prob.preds:
        d.force_pred(pr)
    AG.budget_closure(d, closure_s)
    return d, {p.name: p for p in prob.points}, P


def hard_goals(fig, closure_s, limit=40):
    """Relations among the other points that DDAR proves once the last constructed point X is in the figure, but not
    without it: X was an auxiliary point for them (the AlphaGeometry recipe)."""
    import itertools
    names = fig["points"]
    X = names[-1]
    lines = fig["construction"].split("\n")
    facts = [f.strip() for f in fig["facts"].split(",") if f.strip()]
    small = {"construction": "\n".join(lines[:-1]), "points": names[:-1],
             "facts": ", ".join(f for f in facts if X not in f.split())}
    full, nfull, P = _ddar_of(dict(fig, goal="coll a b c"), closure_s)
    base, nbase, _ = _ddar_of(dict(small, goal="coll a b c"), closure_s)
    if full is None or base is None:
        return small, []
    pts = names[:-1]
    cand = []
    for a, b, c, d in itertools.combinations(pts, 4):
        cand.append("cyclic %s %s %s %s" % (a, b, c, d))
    for a, b, c in itertools.combinations(pts, 3):
        cand.append("coll %s %s %s" % (a, b, c))
    segs = list(itertools.combinations(pts, 2))
    for (a, b), (c, d) in itertools.combinations(segs, 2):
        cand += ["cong %s %s %s %s" % (a, b, c, d), "para %s %s %s %s" % (a, b, c, d), "perp %s %s %s %s" % (a, b, c, d)]
    out = []
    for g in cand:
        try:
            pr = AG._parse_checked(g, P)
            if not AG.numeric_holds(pr, P):
                continue
            if AG._check(full, nfull, g)[0] and not AG._check(base, nbase, g)[0]:
                out.append(g)
        except Exception:
            continue
        if len(out) >= limit:
            break
    return small, out


def one(args):
    seed, K, closure_s = args
    rng = random.Random(seed)
    t0 = time.time()
    fig = random_figure(rng, rng.choice([2, 3, 3, 4]))
    if not fig:
        return []
    try:
        small, goals = hard_goals(fig, closure_s)
    except Exception:
        return []
    rng.shuffle(goals)
    out = []
    for g in goals[:2]:
        rows = label(small, g, K, closure_s)
        if any(r["y"] for r in rows):
            for r in rows:
                r.update(pid=seed, goal=g)
            out += rows
    if out:
        out[0]["seconds"] = round(time.time() - t0, 2)
    return out


def one_eval(args):
    """Rows from one problem of the geometry eval set: its goals that DDAR can't prove from the givens, and the hard
    relations the miner finds in its figure (the app meets exactly these)."""
    p, K, closure_s = args
    if any(e != "true" for e in p.get("expect", [])):
        return []
    fig = {"construction": p["construction"], "points": p["points"].split() if isinstance(p["points"], str) else p["points"], "facts": p["facts"]}
    goals = list(p["goals"])
    try:
        mined = lemmas.run_mine(dict(fig, goals=goals, seconds=3, closure_seconds=4, max_lemmas=8))
        if mined.get("status") == "done":
            goals += [l["pred"] for l in mined["lemmas"] if (l.get("pred") or "").split(" ")[0] in LEMMA_PREDS][:4]
    except Exception:
        pass
    out = []
    for g in goals:
        try:
            rows = label(fig, g, K, closure_s)
        except Exception:
            rows = []
        if any(r["y"] for r in rows):
            for r in rows:
                r.update(pid=p["id"], goal=g)
            out += rows
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=40, help="random figures to try")
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--k", type=int, default=24, help="candidates labelled per relation")
    ap.add_argument("--closure", type=float, default=3.0, help="seconds per DDAR closure")
    ap.add_argument("--workers", type=int, default=1)
    ap.add_argument("--out", default=os.path.join(HERE, "data", "sample.jsonl"))
    ap.add_argument("--from-eval", action="store_true", help="label the problems of dev-tests/geometry-eval instead of random figures")
    a = ap.parse_args()
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    if a.from_eval:
        probs = json.load(open(os.path.join(HERE, "..", "dev-tests", "geometry-eval", "problems.json")))
        jobs = [(p, a.k, a.closure) for p in probs][: a.n]
        fn = one_eval
    else:
        jobs = [(a.seed * 100003 + i, a.k, a.closure) for i in range(a.n)]
        fn = one
    t0 = time.time()
    n_rows = n_pos = n_goals = 0
    with open(a.out, "w") as f:
        it = Pool(a.workers).imap_unordered(fn, jobs) if a.workers > 1 else map(fn, jobs)
        for i, rows in enumerate(it):
            for r in rows:
                f.write(json.dumps(r) + "\n")
            n_rows += len(rows); n_pos += sum(r["y"] for r in rows)
            n_goals += len({r["goal"] for r in rows})
            if (i + 1) % 10 == 0:
                print("%d/%d figures, %d relations, %d rows (%d useful), %.0f s" % (i + 1, a.n, n_goals, n_rows, n_pos, time.time() - t0), flush=True)
    print("done: %d relations, %d rows (%d useful) in %.0f s -> %s" % (n_goals, n_rows, n_pos, time.time() - t0, a.out))


if __name__ == "__main__":
    main()
