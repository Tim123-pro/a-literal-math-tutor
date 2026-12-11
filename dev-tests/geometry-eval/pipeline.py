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

FLOW = "exact"

def run_problem(p, eng, quick=False, flow=None):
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
    # 1b) since 2.1.0 (flow "exact", the app now): the exact random checker right after DDAR, in the first worker; a
    #     goal true at random exact figures is settled (by "exact"), a goal false there is a trap (stays not proven)
    if flow == "exact" and open_goals():
        ex, s = eng.call("ag_runner", dict(base, mode="exact", goals=p["goals"]))
        out["stages"]["exact"] = s
        if ex.get("status") == "done":
            for g, x in zip(goals, ex.get("results") or []):
                g["exact"] = x.get("status")
                if g["status"] != "not_proven": continue
                if x.get("status") == "true" and x.get("exact") and (not g["pred"].startswith("acompute") or x.get("value_deg")):
                    g.update(status="proven", by="exact")
                    if x.get("value_deg"): g["value_deg"] = x["value_deg"]
                elif x.get("status") == "false" and x.get("exact"):
                    g.update(status="false", by="exact")   # false at a random exact figure: no search can prove it
    open_goals = lambda: [g for g in goals if g["status"] == "not_proven"]
    aux = []
    # 2a) coordinate prover, in the second worker
    bash = None
    if open_goals():
        bash = eng.start("alg_runner", {"mode": "bash", "construction": p["construction"], "facts": p["facts"], "coords": coords,
                                        "goals": [g["pred"] for g in open_goals()], "seconds": 20 if quick else 40})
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
    for g in list(open_goals()):
        if g["status"] == "proven": continue
        share = max(15, round(budget / max(1, len(searchable() if flow in ("sliced", "exact") else open_goals()))))
        if flow == "v1":
            r, s = eng.call("ag_runner", dict(base, goal=g["pred"], mode="auto", aux=aux, seconds=share))
            tried += r.get("tried") or 0
            if r.get("status") == "proven": found_aux(g, r)
            continue
        end = time.time() + share; start, slice_ = 0, 1.5
        while True:
            poll()
            if g["status"] == "proven": break
            left = end - time.time()
            if left < 1: break
            r, s = eng.call("ag_runner", dict(base, goal=g["pred"], mode="auto", aux=aux, start=start, seconds=min(slice_, left), limit=left))
            tried += r.get("tried") or 0
            if r.get("status") == "proven":
                poll()
                if g["status"] != "proven": found_aux(g, r)
                break
            if r.get("status") != "not_proven" or r.get("next") is None or r["next"] >= (r.get("candidates") or 0): break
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
    out["status"] = "checked"; out["goals"] = goals; out["flow"] = flow
    return out
