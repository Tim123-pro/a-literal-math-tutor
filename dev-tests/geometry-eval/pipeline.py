"""The app's geometry engine path (geometryStage in src/js/14-geometry.js) without Claude, for one problem.

1. claims: DDAR checks every goal from the givens (closure_seconds 60 Normal / 30 Quick)
2. at the same time, in the second worker: the coordinate prover (mode "bash", seconds 40 / 20) on the open goals
   and, in the first worker, the automatic auxiliary-point search goal by goal (budget 45 / 25 split over the open goals,
   at least 15 s each); after a point is found the other open goals are re-checked with it
3. the coordinate prover's results are applied (proven -> proven by coordinates, verified -> numeric evidence)

flow "sliced" (the app since the sliced search): the coordinate prover's results are used as soon as they arrive; the
auxiliary-point search runs in slices (1.5 s while the coordinate prover is pending, then 3 s, then 6 s) and stops for a goal the coordinate prover has proved; the app waits
for the coordinate prover only while open goals remain. flow "v1" is the app before that change.

`eng.call(module, job)` runs one engine job in the first worker and returns (result, seconds);
`eng.start(module, job)` starts one in the second worker and returns a handle whose .join() gives (result, seconds) and
whose .poll() gives the same, or None while it runs. The native runner and the browser runner provide `eng`.
Returns the per-goal outcome plus stage timings; `wall` is what the student waits for.
"""
import time

FLOW = "general"      # since 2.1.0; "sliced" and "v1" for engines before it

def run_problem(p, eng, quick=False, flow=None, pure=False):
    """pure: the run asks for a pure-geometry solution (certified goals still get the synthetic search)."""
    flow = flow or FLOW
    base = {"construction": p["construction"], "points": p["points"], "facts": p["facts"]}
    out = {"stages": {}}
    t0 = time.time()
    check, s = eng.call("ag_runner", dict(base, goal=p["goals"][0], mode="claims", claims=p["goals"], aux=[], closure_seconds=30 if quick else 60))
    out["stages"]["claims"] = s
    out["complete"] = check.get("complete")
    if check.get("status") != "checked":
        out["status"] = check.get("status"); out["message"] = (check.get("message") or "")[:300]
        out["goals"] = [{"pred": g, "status": check.get("status")} for g in p["goals"]]
        out["wall"] = round(time.time() - t0, 3)
        return out
    goals = []
    for i, g in enumerate(p["goals"]):
        r = check["results"][i]
        st = "proven" if r == "follows" else ("false" if r == "false" or str(r).startswith("bad") else "not_proven")
        goals.append({"pred": g, "status": st, "by": "ddar" if st == "proven" else None, "value_deg": (check.get("values") or [None] * 99)[i]})
    coords = check["coords"]
    open_goals = lambda: [g for g in goals if g["status"] == "not_proven"]
    aux = []
    gen = {}
    certified = lambda g: bool(g.get("exact") and g["exact"].get("exact") and g["exact"].get("status") == "true")
    # 2) the general engine (2.1.0): exact check, lemmas, ranked auxiliary points, in the algebra worker
    if flow == "general" and open_goals():
        r, s = eng.call("alg_runner", dict(base, mode="general", goals=list(p["goals"]), open=[g["pred"] for g in open_goals()], seconds=6 if quick else 12))
        out["stages"]["general"] = s
        if r.get("status") == "done":
            gen = r
            for x in r["check"]["results"]:
                g = next((q for q in goals if q["pred"] == x["pred"]), None)
                if not g: continue
                g["exact"] = {"status": x["status"], "exact": bool(x.get("exact")), "err": x.get("error_log10")}
                if g["status"] != "not_proven": continue
                if x["status"] == "false": g["status"] = "trap"
                elif x["status"] == "true" and not x.get("exact"): g["numeric"] = True
        else:
            out["general_error"] = (r.get("message") or r.get("status") or "")[:200]
    lemmas = [l["pred"] for l in (gen.get("mine") or {}).get("lemmas", []) if not l.get("is_goal")][:30]
    centers = (gen.get("mine") or {}).get("centers") or {}
    prefer = lambda g: [{k: a[k] for k in ("construction", "points", "facts", "why")} for a in (gen.get("aux") or {}).get(g["pred"], [])]
    # 2a) coordinate prover, in the second worker (not for goals certified exactly)
    bash = None
    bash_goals = [g for g in open_goals() if not certified(g)]
    if bash_goals:
        bash = eng.start("alg_runner", {"mode": "bash", "construction": p["construction"], "facts": p["facts"], "coords": coords,
                                        "goals": [g["pred"] for g in bash_goals], "seconds": 20 if quick else 40})
    applied = [False]
    def apply_bash(b, s):
        applied[0] = True
        out["stages"]["bash"] = s
        out["bash"] = {"status": b.get("status"), "message": (b.get("message") or "")[:200], "results": b.get("results")}
        if b.get("status") != "done": return
        for x in b.get("results") or []:
            g = next((q for q in goals if q["pred"] == x["pred"]), None)
            if not g: continue
            g["bash"] = x.get("status")
            if g["status"] == "proven": continue
            if x.get("status") == "proven": g.update(status="proven", by="coords")
            elif x.get("status") == "verified": g["status"] = "verified"
    def poll():
        if bash and not applied[0]:
            r = bash.poll()
            if r: apply_bash(*r)
    def found_aux(g, r):
        for a in r["aux"]:
            if not any(x["construction"] == a["construction"] for x in aux): aux.append(a)
        g.update(status="proven", by="aux", aux=[a["construction"] for a in r["aux"]])
        if r.get("value_deg"): g["value_deg"] = r["value_deg"]
        rest = open_goals()
        if rest:
            rr, _ = eng.call("ag_runner", dict(base, goal=rest[0]["pred"], mode="claims", claims=[x["pred"] for x in rest], aux=aux))
            if rr.get("status") == "checked":
                for x, res in zip(rest, rr["results"]):
                    if res == "follows": x.update(status="proven", by="aux")
    # 2b) automatic auxiliary points
    ta = time.time(); tried = 0
    budget = 25 if quick else 45
    searchable = lambda: [g for g in goals if g["status"] in ("not_proven", "verified")]
    out["stages"]["chain"] = 0.0
    def chain(g):
        """2.1.0: lemma by lemma (ag_runner mode chain); a certified goal only gets this, with a shorter budget"""
        tc = time.time()
        short = certified(g) and not pure
        r, s = eng.call("ag_runner", dict(base, mode="chain", goals=[g["pred"]], lemmas=lemmas, aux=aux, prefer=prefer(g), centers=centers,
                                          max_aux=6 if quick else 10, seconds=(6 if short else 10) if quick else (12 if short else 20), lemma_seconds=3 if (quick or short) else 6))
        out["stages"]["chain"] += round(time.time() - tc, 3)
        x = (r.get("goals") or [None])[0] if r.get("status") == "done" else None
        if not x: return
        if x["status"] == "proven": g.update(status="proven", by="chain" if x.get("by") == "chain" else "ddar", chain=x.get("assume"))
        elif x["status"] == "reduced": g["chain"] = x.get("assume"); g["chain_aux"] = [a["construction"] for a in x.get("aux") or []]
    for g in list(open_goals()):
        if g["status"] == "proven": continue
        chain_done = flow != "general" or not lemmas
        if certified(g) and not pure:
            if not chain_done: chain(g)
            continue
        share = max(15, round(budget / max(1, len(searchable() if flow != "v1" else open_goals()))))
        if flow == "v1":
            r, s = eng.call("ag_runner", dict(base, goal=g["pred"], mode="auto", aux=aux, seconds=share))
            tried += r.get("tried") or 0
            if r.get("status") == "proven": found_aux(g, r)
            continue
        t0g = time.time(); end = t0g + share; start, slice_ = 0, 1.5
        while True:
            poll()
            if g["status"] == "proven": break
            if not chain_done and time.time() - t0g > 3:
                chain_done = True; c0 = time.time(); chain(g); end += time.time() - c0
                if g["status"] == "proven" or (certified(g) and g.get("chain") and not pure): break
            left = end - time.time()
            if left < 1: break
            extra = dict(centers=centers, prefer=[dict(a, name=a["points"][0]) for a in prefer(g)][:10]) if flow == "general" else {}
            r, s = eng.call("ag_runner", dict(base, goal=g["pred"], mode="auto", aux=aux, start=start, seconds=min(slice_, left), limit=left, **extra))
            tried += r.get("tried") or 0
            if r.get("status") == "proven":
                poll()
                if g["status"] != "proven": found_aux(g, r)
                break
            if r.get("status") != "not_proven" or r.get("next") is None or r["next"] >= (r.get("candidates") or 0):
                if not chain_done: chain_done = True; chain(g)
                break
            poll()
            start, slice_ = r["next"], (min(6, slice_ * 2) if (applied[0] or not bash) else 1.5)
    out["stages"]["auto"] = round(time.time() - ta, 3); out["auto_tried"] = tried
    if bash:
        poll()
        if flow == "v1" or (not applied[0] and open_goals()):
            if not applied[0]: apply_bash(*bash.join())
            out["wall"] = round(time.time() - t0, 3)
        else:
            out["wall"] = round(time.time() - t0, 3)
            if not applied[0]:                      # the student doesn't wait for it; the bench lets it finish first
                b, s = bash.join(); out["stages"]["bash_after"] = s
    else:
        out["wall"] = round(time.time() - t0, 3)
    for g in goals:                      # certified exactly, no synthetic or coordinate proof: proven by the identity check
        if g["status"] in ("not_proven", "verified") and certified(g):
            g.update(status="proven", by="chain_identity" if g.get("chain") else "identity")
        if g["status"] == "trap": g["status"] = "not_proven"; g["by"] = "trap"
    out["status"] = "checked"; out["goals"] = goals; out["flow"] = flow
    return out
