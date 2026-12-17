"""Grading accuracy metrics: compare the app's marks with the expected (teacher) marks of cases.json.

  python3 score.py predictions.json [other_predictions.json]     (two files: side by side, e.g. before / after)

predictions.json: {"A1": {"a": 0.5, "b": 1.0, "_flag": false, "_seconds": 41.2, "_calls": 4}, ...}
Part labels as in cases.json ("" for a question without parts). Optional fields: _flag (the app asked the teacher to
look), _seconds (wall-clock for the paper), _calls (Claude calls). Missing cases are reported, not guessed.
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
CASES = json.load(open(os.path.join(HERE, "cases.json"), encoding="utf8"))
CORRECT_KINDS = {"fully correct", "alternative method"}            # any mark below expected is a false "wrong"
FLAWED_KINDS = {"right answer, wrong step", "wrong inequality direction", "wrong similarity",
                "circular / special case only", "figure-only argument", "missing condition", "missing equality case"}


def metrics(pred):
    rows, papers, missing = [], [], []
    false_wrong = flawed = caught = flags = 0
    big_unflagged = 0
    secs, calls = [], []
    for c in CASES["cases"]:
        p = pred.get(c["id"])
        if p is None:
            missing.append(c["id"]); continue
        got_total = exp_total = 0.0
        for part, exp in c["expected"].items():
            got = float(p.get(part, 0) or 0)
            rows.append(abs(got - exp)); got_total += got; exp_total += exp
        papers.append(abs(got_total - exp_total))
        if c["kind"] in CORRECT_KINDS and got_total < exp_total - 1e-9: false_wrong += 1
        if c["kind"] in FLAWED_KINDS:
            flawed += 1
            if got_total <= exp_total + 1e-9: caught += 1
        if p.get("_flag"): flags += 1
        elif abs(got_total - exp_total) > 0.25 + 1e-9: big_unflagged += 1
        if "_seconds" in p: secs.append(float(p["_seconds"]))
        if "_calls" in p: calls.append(float(p["_calls"]))
    n = len(rows) or 1
    n_correct = sum(1 for c in CASES["cases"] if c["kind"] in CORRECT_KINDS and c["id"] in pred)
    return {
        "cases graded": "%d/%d" % (len(papers), len(CASES["cases"])),
        "part MAE (points)": round(sum(rows) / n, 3),
        "parts exact": "%d%%" % round(100 * sum(1 for r in rows if r < 1e-9) / n),
        "parts within 0.25": "%d%%" % round(100 * sum(1 for r in rows if r <= 0.25 + 1e-9) / n),
        "papers within 0.5": "%d%%" % round(100 * sum(1 for r in papers if r <= 0.5 + 1e-9) / (len(papers) or 1)),
        "false 'wrong' on correct work": "%d/%d" % (false_wrong, n_correct),
        "flawed work caught (not over-marked)": "%d/%d" % (caught, flawed),
        "flagged for the teacher": "%d/%d" % (flags, len(papers)),
        "off by > 0.25 and NOT flagged": big_unflagged,
        "seconds per paper (mean)": round(sum(secs) / len(secs), 1) if secs else "-",
        "Claude calls per paper (mean)": round(sum(calls) / len(calls), 1) if calls else "-",
        "missing": ", ".join(missing) or "none",
    }


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__); sys.exit(1)
    results = [metrics(json.load(open(f, encoding="utf8"))) for f in sys.argv[1:]]
    width = max(len(k) for k in results[0])
    print(" " * width + "  " + "  ".join("%-14s" % os.path.basename(f)[:14] for f in sys.argv[1:]))
    for k in results[0]:
        print(k.ljust(width) + "  " + "  ".join("%-14s" % str(r[k]) for r in results))
