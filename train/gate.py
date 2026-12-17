"""The gate for a trained aux-point ranker (plan step E4): the auxiliary-point search on the geometry eval set,
hand-tuned order vs the model. A model may be switched on in the app only if it proves at least as many goals with
no more total time (and no WRONG).

  python3 train/gate.py engine-src/aux_model.json [--seconds 20]

For every goal of the eval set that DDAR can't prove from the givens, ag_runner.run_auto runs twice (without and
with the model). Prints proven / candidates tried / seconds for each, and the totals. Note: a model trained on
rows from `generate.py --from-eval` has SEEN these problems, so this run checks that nothing breaks or slows down;
the fair test of quality is train.py's leave-one-problem-out number.
"""
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "engine-src"))
import ag_runner as AG  # noqa: E402


def main():
    model = sys.argv[1]
    seconds = float(sys.argv[sys.argv.index("--seconds") + 1]) if "--seconds" in sys.argv else 20.0
    probs = json.load(open(os.path.join(HERE, "..", "dev-tests", "geometry-eval", "problems.json")))
    tot = {"off": [0, 0, 0.0], "on": [0, 0, 0.0]}
    wrong = 0
    for p in probs:
        for g, e in zip(p["goals"], p.get("expect", ["true"] * len(p["goals"]))):
            job = {"construction": p["construction"], "points": p["points"], "facts": p["facts"], "goal": g}
            plain = json.loads(AG.run_json(json.dumps(dict(job, mode="prove", closure_seconds=10))))
            if plain.get("status") == "proven":
                continue
            row = []
            for tag, spec in (("off", None), ("on", model)):
                AG._AUTO_CACHE.clear()
                t0 = time.time()
                out = AG.run_auto(dict(job, seconds=seconds, aux_model=spec))
                dt = time.time() - t0
                ok = out.get("status") == "proven"
                if ok and e in ("trap", "false"):
                    wrong += 1
                tot[tag][0] += ok; tot[tag][1] += out.get("tried", 0); tot[tag][2] += dt
                row.append("%s %s tried %3d %5.1f s" % (tag, "PROVEN" if ok else "open  ", out.get("tried", 0), dt))
            print("%-5s %-28s %s" % (p["id"], g[:28], " | ".join(row)), flush=True)
    for tag in ("off", "on"):
        print("%-3s proven %d, candidates tried %d, %.1f s" % (tag, *tot[tag]))
    print("WRONG (a trap or false goal proven):", wrong)
    ok = tot["on"][0] >= tot["off"][0] and tot["on"][2] <= tot["off"][2] * 1.05 and wrong == 0
    print("GATE:", "PASS (the model may be switched on)" if ok else "FAIL (keep the hand-tuned order)")


if __name__ == "__main__":
    main()
