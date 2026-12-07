import sys, time
sys.path.insert(0, "repo")
import test
from parse import AGProblem
from ddar import DDAR
import ag_runner

def as_job(pr, drop):
    keep = [p for p in pr.points if p is not drop]
    cons = "\n".join("%s = Pt(%r, %r)" % (p.name, float(p.value[0]), float(p.value[1])) for p in keep)
    facts = ", ".join(str(x) for x in pr.preds if drop not in x.points)
    return {"points": [p.name for p in keep], "construction": cons, "facts": facts, "goal": str(pr.goal)}

for name, ps in test.problems_with_aux.items():
    pr = AGProblem.parse(ps)
    last = pr.points[-1]
    if last in pr.goal.points: continue
    job = as_job(pr, last)
    if any(not (n[:1].isalpha() and n.replace("_","").isalnum()) for n in job["points"]):
        print(name, "skipped (point names like k')"); continue
    base = ag_runner.run(job)
    if base["status"] != "not_proven":
        print(name, "base:", base["status"]); continue
    job.update(mode="auto", seconds=45)
    r = ag_runner.run_auto(job)
    print("%-9s auto: %-10s tried %3s of %4s in %5ss %s" % (name, r["status"], r.get("tried"), r.get("candidates"), r.get("seconds"), (r["aux"][0]["why"] if r.get("aux") else "")))
