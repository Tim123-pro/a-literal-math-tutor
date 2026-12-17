"""The learned aux-point order (engine-src/aux_model.py, 2.5.0): off by default, same order as before; a model is
read and changes the order only when the job asks for it."""
import json, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "engine-src"))
import ag_runner as AG
import aux_model

P = {p["id"]: p for p in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "geometry-eval", "problems.json")))}
p = P["c11"]
job = {"construction": p["construction"], "points": p["points"], "facts": p["facts"], "goal": p["goals"][0], "seconds": 15}
bad = 0
def check(label, cond):
    global bad
    bad += not cond
    print(("PASS " if cond else "FAIL ") + label)

ctx, _ = AG._prepare(job)
goal_pts = [str(x) for x in AG.AGPredicate.parse(job["goal"]).points]
c0 = AG.candidates(job, ctx["P"], ctx["preds"])
a = [c["construction"] for c in AG._rank([dict(c) for c in c0], ctx["P"], goal_pts)]
b = [c["construction"] for c in AG._rank([dict(c) for c in c0], ctx["P"], goal_pts, None, keep_features=True)]
check("features on, no model: the same order as before", a == b)
lin = {"type": "linear", "features": aux_model.FEATURES, "mean": [0.0] * len(aux_model.FEATURES), "std": [1.0] * len(aux_model.FEATURES),
       "w": [0.0] * len(aux_model.FEATURES), "b": 0.0}
lin["w"][aux_model.FEATURES.index("kind_refl")] = 5.0
m = [c for c in AG._rank([dict(c) for c in c0], ctx["P"], goal_pts, lin)]
check("a model changes the order (reflections first here)", m[0]["kind"] == "refl")
check("a model with other features is refused", aux_model.load(dict(lin, features=["x"])) is None)
check("no model asked: run_auto as before", AG.run_auto(dict(job))["status"] == "proven")
tree = {"type": "trees", "features": aux_model.FEATURES, "base": 0.0, "lr": 1.0,
        "trees": [{"f": [0, -1, -1], "t": [1.5, 0, 0], "l": [1, -1, -1], "r": [2, -1, -1], "v": [0, -1.0, 1.0]}]}
check("trees evaluate", aux_model.score(tree, [2.0] + [0.0] * 22) == 1.0 and aux_model.score(tree, [1.0] + [0.0] * 22) == -1.0)
AG._AUTO_CACHE.clear()
out = AG.run_auto(dict(job, aux_model=tree))
check("run_auto with a model: still proves it (%s, tried %s)" % (out["status"], out.get("tried")), out["status"] == "proven")
print("ALL PASS" if not bad else "%d FAILED" % bad)
sys.exit(1 if bad else 0)
