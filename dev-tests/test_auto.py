"""Auxiliary-point search (ag_runner.run_auto) regression checks.

Originally imported an external `repo/test.py` (`problems_with_aux`) that is not
part of this repository. Uses the pstring problems in src/data/selftest-suite.json
(via `as_job` dropping the final auxiliary point) and the auxiliary-point problems
from dev-tests/geometry-eval/problems.json instead.
"""
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "engine-src"))

from parse import AGProblem
import ag_runner


def as_job(pr, drop):
    keep = [p for p in pr.points if p is not drop]
    cons = "\n".join("%s = Pt(%r, %r)" % (p.name, float(p.value[0]), float(p.value[1])) for p in keep)
    facts = ", ".join(str(x) for x in pr.preds if drop not in x.points)
    return {"points": [p.name for p in keep], "construction": cons, "facts": facts, "goal": str(pr.goal)}


def load_pstrings():
    suite = json.loads((ROOT / "src" / "data" / "selftest-suite.json").read_text(encoding="utf-8"))
    out = {}
    for item in suite:
        job = item.get("job") or {}
        if item.get("engine") == "ag" and job.get("mode") == "pstring" and job.get("pstring"):
            out[item["name"]] = job["pstring"]
    return out


def load_eval_aux_jobs(ids=("m12", "l18", "c11", "h01")):
    probs = json.loads((ROOT / "dev-tests" / "geometry-eval" / "problems.json").read_text(encoding="utf-8"))
    by_id = {p["id"]: p for p in probs}
    out = []
    for pid in ids:
        p = by_id.get(pid)
        if not p:
            continue
        out.append((pid, {
            "points": p["points"],
            "construction": p["construction"],
            "facts": p["facts"],
            "goal": p["goals"][0],
        }))
    return out


def run_check(name, job, seconds=45):
    if any(not (n[:1].isalpha() and n.replace("_", "").isalnum()) for n in job["points"]):
        print(name, "skipped (point names like k')")
        return True
    base = ag_runner.run(job)
    if base["status"] != "not_proven":
        print(name, "base:", base["status"])
        return base["status"] == "proven"
    ag_runner._AUTO_CACHE.clear()
    auto_job = dict(job, mode="auto", seconds=seconds)
    r = ag_runner.run_auto(auto_job)
    why = r["aux"][0]["why"] if r.get("aux") else ""
    print("%-32s auto: %-10s tried %3s of %4s in %5ss %s" % (
        name, r["status"], r.get("tried"), r.get("candidates"), r.get("seconds"), why
    ))
    return r["status"] == "proven"


def main():
    fails = 0
    for name, ps in load_pstrings().items():
        pr = AGProblem.parse(ps)
        last = pr.points[-1]
        if last in pr.goal.points:
            continue
        if not run_check(name, as_job(pr, last)):
            fails += 1

    for pid, job in load_eval_aux_jobs():
        if not run_check(pid, job):
            fails += 1

    print("ALL PASS" if not fails else "%d FAILED" % fails)
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
