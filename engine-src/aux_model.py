"""Learned order for the auxiliary-point search (2.5.0, plan step E4). Stdlib only: runs in the Pyodide worker.

ag_runner._rank scores every candidate point by the coincidences it creates (the hand-tuned score). This module
turns the same measurements into a feature vector and, when a trained model is given, scores candidates with it
instead. Training lives in train/ (train/colab/aux_ranker.ipynb for Google Colab); the model is a small JSON:

  {"type": "linear", "features": [...], "mean": [...], "std": [...], "w": [...], "b": 0.0}
  {"type": "trees",  "features": [...], "base": 0.0, "lr": 0.1,
   "trees": [{"f": [...], "t": [...], "l": [...], "r": [...], "v": [...]}, ...]}   (f = -1 marks a leaf)

The model is used only when the job asks for it (job["aux_model"]); otherwise nothing changes.
"""
import json
import math
import os

KINDS = ["mid", "foot", "inter", "circ", "orth", "inc", "bis", "para", "lc", "tangent", "cc", "refl"]
FEATURES = (["heuristic", "coll_hits", "goal_para", "goal_perp", "circle_hits", "goal_pts_used", "def_pts",
             "dist_goal", "dist_centre", "order", "n_points"] + ["kind_" + k for k in KINDS])


def features(c, stats):
    """The feature vector of one candidate. stats: the measurements _rank made for it."""
    kind = c.get("kind", "")
    out = [stats["heuristic"], stats["coll_hits"], stats["goal_para"], stats["goal_perp"], stats["circle_hits"],
           stats["goal_pts_used"], stats["def_pts"], stats["dist_goal"], stats["dist_centre"], stats["order"],
           stats["n_points"]]
    out += [1.0 if kind == k else 0.0 for k in KINDS]
    return out


def score(model, x):
    """Higher = try first."""
    if model.get("type") == "linear":
        s = model.get("b", 0.0)
        for xi, m, sd, w in zip(x, model["mean"], model["std"], model["w"]):
            s += w * (xi - m) / (sd or 1.0)
        return s
    if model.get("type") == "trees":
        s = model.get("base", 0.0)
        lr = model.get("lr", 1.0)
        for t in model["trees"]:
            n = 0
            while t["f"][n] >= 0:
                n = t["l"][n] if x[t["f"][n]] <= t["t"][n] else t["r"][n]
            s += lr * t["v"][n]
        return s
    raise ValueError("unknown model type")


_LOADED = {}


def load(spec):
    """spec: a model dict, a path, or True (the bundled aux_model.json next to this file). None if unusable."""
    if not spec:
        return None
    if isinstance(spec, dict):
        return spec if spec.get("features") == FEATURES else None
    if spec is True:                      # 2.10.0: the bundled model ships as a Python module (the page embeds .py files)
        try:
            from aux_model_data import MODEL
            return MODEL if MODEL.get("features") == FEATURES else None
        except Exception:
            pass
    path = spec if isinstance(spec, str) else os.path.join(os.path.dirname(os.path.abspath(__file__)), "aux_model.json")
    if path not in _LOADED:
        try:
            with open(path) as f:
                m = json.load(f)
            _LOADED[path] = m if m.get("features") == FEATURES else None
        except Exception:
            _LOADED[path] = None
    return _LOADED[path]
