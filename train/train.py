"""Train the auxiliary-point ranker on rows from generate.py and export engine-src/aux_model.json (plan step E4).

  python3 train/train.py train/data/eval.jsonl [more.jsonl ...] [--trees] [--out engine-src/aux_model.json]

Rows are grouped by relation (pid + goal). The score that matters is where the first USEFUL candidate lands in the
order: the search tries candidates one by one, so rank 1 means one DDAR run, rank 10 means ten. The model is judged
by leave-one-problem-out cross-validation (each problem's relations are ranked by a model trained on the OTHER
problems) against today's hand-tuned order, and is exported only if it is better on that test: mean rank of the
first useful candidate lower AND top-1 hits not fewer.

Models: logistic regression (numpy only, always) and, with --trees, gradient-boosted trees (scikit-learn; Colab
has it). Both export to the JSON that engine-src/aux_model.py evaluates in the browser.
"""
import argparse
import json
import math
import os
import sys
from collections import defaultdict

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "engine-src"))
import aux_model  # noqa: E402


def load(paths):
    groups = defaultdict(list)
    for p in paths:
        for line in open(p):
            r = json.loads(line)
            groups[(r["pid"], r["goal"])].append(r)
    return {k: sorted(v, key=lambda r: r["h_rank"]) for k, v in groups.items() if any(r["y"] for r in v)}


def first_useful(rows, scores):
    order = sorted(range(len(rows)), key=lambda i: (-scores[i], rows[i]["h_rank"]))
    return next(k for k, i in enumerate(order, 1) if rows[i]["y"])


def fit_linear(X, y, steps=3000, lr=0.1, l2=1e-2):
    mean, std = X.mean(0), X.std(0)
    std[std < 1e-9] = 1.0
    Z = (X - mean) / std
    w, b = np.zeros(Z.shape[1]), 0.0
    pos = max(1.0, y.sum()); neg = max(1.0, len(y) - y.sum())
    sw = np.where(y > 0, len(y) / (2 * pos), len(y) / (2 * neg))   # balanced classes
    for _ in range(steps):
        p = 1 / (1 + np.exp(-(Z @ w + b)))
        g = (p - y) * sw
        w -= lr * (Z.T @ g / len(y) + l2 * w)
        b -= lr * g.mean()
    return {"type": "linear", "features": aux_model.FEATURES, "mean": mean.tolist(), "std": std.tolist(), "w": w.tolist(), "b": float(b)}


def fit_trees(X, y):
    from sklearn.ensemble import GradientBoostingClassifier
    clf = GradientBoostingClassifier(n_estimators=120, max_depth=3, learning_rate=0.1, subsample=0.8, random_state=0)
    clf.fit(X, y)
    trees = []
    for est in clf.estimators_[:, 0]:
        t = est.tree_
        trees.append({"f": [int(f) if f >= 0 else -1 for f in t.feature], "t": [float(v) for v in t.threshold],
                      "l": [int(v) for v in t.children_left], "r": [int(v) for v in t.children_right],
                      "v": [float(v[0][0]) for v in t.value]})
    base = float(clf.init_.class_prior_[1]) if hasattr(clf.init_, "class_prior_") else 0.5
    return {"type": "trees", "features": aux_model.FEATURES, "base": math.log(base / (1 - base)), "lr": 0.1, "trees": trees}


def evaluate(groups, fit):
    """Leave-one-problem-out: ranks of the first useful candidate, heuristic vs model."""
    pids = sorted({k[0] for k in groups}, key=str)
    h, m = [], []
    for pid in pids:
        train = [r for k, v in groups.items() if k[0] != pid for r in v]
        test = [v for k, v in groups.items() if k[0] == pid]
        if not train or not any(r["y"] for r in train):
            continue
        model = fit(np.array([r["x"] for r in train], float), np.array([r["y"] for r in train], float))
        for rows in test:
            h.append(first_useful(rows, [-r["h_rank"] for r in rows]))
            m.append(first_useful(rows, [aux_model.score(model, r["x"]) for r in rows]))
    return h, m


def summary(name, ranks):
    a = np.array(ranks)
    return "%-10s mean rank %.2f  median %g  top-1 %d/%d  top-3 %d/%d" % (name, a.mean(), np.median(a), (a == 1).sum(), len(a), (a <= 3).sum(), len(a))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("data", nargs="+")
    ap.add_argument("--trees", action="store_true")
    ap.add_argument("--out", default=os.path.join(HERE, "..", "engine-src", "aux_model.json"))
    ap.add_argument("--force", action="store_true", help="export even if not better (for experiments)")
    a = ap.parse_args()
    groups = load(a.data)
    print("%d relations with a useful candidate, %d rows, %d problems" % (len(groups), sum(len(v) for v in groups.values()), len({k[0] for k in groups})))
    fit = fit_trees if a.trees else fit_linear
    h, m = evaluate(groups, fit)
    print(summary("heuristic", h)); print(summary("model", m))
    better = np.mean(m) < np.mean(h) and sum(x == 1 for x in m) >= sum(x == 1 for x in h)
    if better or a.force:
        rows = [r for v in groups.values() for r in v]
        model = fit(np.array([r["x"] for r in rows], float), np.array([r["y"] for r in rows], float))
        model["trained_on"] = {"relations": len(groups), "rows": len(rows), "cv_heuristic_mean_rank": float(np.mean(h)), "cv_model_mean_rank": float(np.mean(m))}
        with open(a.out, "w") as f:
            json.dump(model, f)
        print("exported", a.out, "(better on the held-out problems)" if better else "(forced)")
    else:
        print("NOT exported: the model is not better than the hand-tuned order on the held-out problems")


if __name__ == "__main__":
    main()
