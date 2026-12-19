# train/: a learned order for the auxiliary-point search (plan step E4)

When DDAR can't prove a geometry goal from the givens, `ag_runner.run_auto` tries standard auxiliary points one at a
time (midpoints, feet, intersections, centres, …), in the order of a hand-tuned score (`_rank`: how many coincidences
the new point creates). Every candidate costs one DDAR run, so the order decides how long the search takes. This
folder learns a better order from data, and the app uses it **only if it passes the gate**.

| File | What it does |
|---|---|
| `generate.py` | Training rows: for a relation DDAR can't prove, the top K candidates of the search, each labelled useful (DDAR then proves it) or not, with its features. `--from-eval` uses the geometry eval set (the goals DDAR can't prove + the hard relations the miner finds); without it, random figures (a classic configuration + standard constructions; the relations that need the last point, AlphaGeometry-style). |
| `train.py` | Logistic regression (numpy) or `--trees` (scikit-learn gradient boosting). Leave-one-problem-out cross-validation against the hand-tuned order; exports `engine-src/aux_model.json` only if the model is better. |
| `gate.py` | The auxiliary-point search on the eval set, hand-tuned vs model: proven goals, candidates tried, time, WRONG. |
| `colab/aux_ranker.ipynb` | All of the above on Google Colab (the owner runs it). |
| `../engine-src/aux_model.py` | The features (`FEATURES`) and the evaluator of the exported JSON, stdlib only (runs in the browser). |

Switching it on: the job field `aux_model` (a model dict, a path, or `true` for the bundled `engine-src/aux_model.json`).
Off by default: with the field absent the search is byte-for-byte the old one.

## Numbers (17 Dec 2026, local, small data)

- Data: `--from-eval` 17 relations / 495 rows (56 useful) in 248 s; random figures: 1 relation per ~300 figures.
- Leave-one-problem-out, rank of the first useful candidate (lower = fewer DDAR runs):

| Order | mean rank | median | top-1 |
|---|---|---|---|
| hand-tuned (`_rank`) | 10.0 | 3.5 | 7/18 |
| logistic regression | 5.2 | 4 | 3/17 (fails the gate: fewer top-1) |
| gradient-boosted trees | **4.8** | 3.5 | **7/18** |

- Gate (eval set, run_auto 15 s per goal, the trees model, which has seen these problems): see the PR.
- Too little data to switch it on: the next step is the owner's Colab run with many more random figures (and, later,
  a converter for the GenesisGeo dataset, 3M+ problems with auxiliary constructions, once its licence is checked).

## Radical inequalities (2.18.0): `gen_ineq.py`

`python3 train/gen_ineq.py OUT.jsonl --n 120` writes synthetic inequalities with radicals (tangent-line sums under
a + b + c = 3, cyclic pair sums, power means, secant sums), about three quarters of them made FALSE on purpose (the
right-hand side pushed up); truth by a dense numeric search. `--run OUT.jsonl RESULTS.jsonl --engine engine-src` sends
each to the solver (one process per task) and counts proven true / proven FALSE (must stay 0) / refuted / open; the
results rows (features + strategy + seconds) are the training data for the strategy ranker (plan step C.3).
Set `train/data/radical_ineq.jsonl`: main proves 2 of the 29 true ones, 2.18.0 proves 27, 0 false ones proved.
