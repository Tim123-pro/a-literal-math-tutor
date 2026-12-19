"""Synthetic radical inequalities (2.18.0): a stress test for the solver's radical strategies and training rows for a
later strategy ranker (plan step C.3).

  python3 train/gen_ineq.py OUT.jsonl [--seed 1] [--n 120]          # generate (truth decided numerically)
  python3 train/gen_ineq.py --run OUT.jsonl RESULTS.jsonl [--engine engine-src] [--seconds 12]

Families (positive a, b, c): sums of one-variable terms under a + b + c = 3 (sqrt(x^2 + p), sqrt(p*x + q),
((x^2 + p)/(1 + p))^(1/3), x/sqrt(x^2 + p), sqrt(x) + q*x^2, ...) against the value at a = b = c = 1; cyclic pair sums
sqrt(a^2 + t*a*b + b^2) >= alpha*(a + b + c) and power means ((a^m + b^m)/2)^(1/m) >= ...; secant-type sums
sum (a/(b + c))^(1/q) >= r. Every family is also produced with the right-hand side pushed up a little, so about half
of the set is FALSE. Truth: a dense numeric search over the simplex (plus the boundary), with a safety margin; tasks
too close to call are dropped.

--run sends every task to the solver (one process per task, like the app) and writes one row per task:
{id, family, truth, status, certificate, seconds, features...}. The summary line counts proven-true, proven-FALSE
(must be 0: a "proof" of a false statement), refuted-false, and open.
"""
import json, math, os, random, subprocess, sys, time

FAM1 = [  # one-variable terms phi(x), under a + b + c = 3; compared with 3*phi(1)
    ("sqrt(x**2 + {p})", lambda x, p, q: math.sqrt(x * x + p)),
    ("sqrt({p}*x + {q})", lambda x, p, q: math.sqrt(p * x + q)),
    ("((x**2 + {p})/(1 + {p}))**(Rational(1, 3))", lambda x, p, q: ((x * x + p) / (1 + p)) ** (1 / 3)),
    ("x/sqrt(x**2 + {p})", lambda x, p, q: x / math.sqrt(x * x + p)),
    ("sqrt(x) + {q}*x**2", lambda x, p, q: math.sqrt(x) + q * x * x),
    ("1/sqrt(x + {p})", lambda x, p, q: 1 / math.sqrt(x + p)),
    ("sqrt(x**3 + {p})", lambda x, p, q: math.sqrt(x ** 3 + p)),
]


def simplex_min(F, n=90):
    best = math.inf
    for i in range(1, n):
        for j in range(1, n - i):
            a, b = 3 * i / n, 3 * j / n; c = 3 - a - b
            if c <= 0: continue
            try: v = F(a, b, c)
            except (ValueError, ZeroDivisionError): continue
            best = min(best, v)
    for e in (1e-3, 1e-5):                                    # the boundary
        for a in [3 * t / 60 for t in range(1, 60)]:
            b = 3 - a - e
            if b > 0:
                try: best = min(best, F(a, b, e), F(e, a, b), F(b, e, a))
                except (ValueError, ZeroDivisionError): pass
    return best


def gen(seed, n):
    rnd = random.Random(seed); out = []
    def add(fam, goal, given, F, push):
        if any(o["task"]["goal"] == goal for o in out): return     # no duplicates
        m = simplex_min(F)
        if abs(m) < 2e-4 and push: return                  # a pushed task must be clearly false
        truth = m >= -1e-9
        if not truth and m > -2e-4: return                  # too close to call
        out.append({"id": "%s%03d" % (fam, len(out)), "family": fam, "truth": truth,
                    "task": {"kind": "prove", "vars": ["a:positive", "b:positive", "c:positive"], "given": given, "goal": goal}})
    while len(out) < n:
        r = rnd.random()
        push = rnd.random() < 0.5
        eps = rnd.choice([0.02, 0.05, 0.1])
        if r < 0.55:
            tpl, fn = rnd.choice(FAM1)
            p = rnd.choice([1, 2, 3, 5, 8]); q = rnd.choice([1, 2, 3])
            if "x/sqrt" in tpl or "1/sqrt" in tpl or "sqrt(x) +" in tpl: q = rnd.choice([1, 2])
            phi = tpl.format(p=p, q=q)
            v1 = fn(1.0, p, q)
            terms = " + ".join("(" + phi.replace("x", v) + ")" for v in "abc")
            rhs = 3 * v1 + (eps if push else 0)
            # the right-hand side as an exact expression: 3*phi(1) (+ eps)
            rhs_s = "3*(" + phi.replace("x", "1") + ")" + (" + %s" % eps if push else "")
            add("t1", terms + " >= " + rhs_s, ["a + b + c = 3"], lambda a, b, c: sum(fn(x, p, q) for x in (a, b, c)) - rhs, push)
        elif r < 0.75:
            t = rnd.choice([-1, 0, 1, 2, 3]); al = math.sqrt(2 + t) / 2
            terms = " + ".join("sqrt(%s**2 + %s*%s*%s + %s**2)" % (x, t, x, y, y) for x, y in (("a", "b"), ("b", "c"), ("c", "a")))
            rhs = 2 * al + (eps if push else 0)
            rhs_s = "(2*sqrt(%d)/2%s)*(a + b + c)" % (2 + t, (" + %s" % eps) if push else "")
            add("pair", terms + " >= " + rhs_s, [], lambda a, b, c: sum(math.sqrt(x * x + t * x * y + y * y) for x, y in ((a, b), (b, c), (c, a))) - rhs * (a + b + c), push)
        elif r < 0.85:
            m_ = rnd.choice([2, 3, 4]); terms = " + ".join("((%s**%d + %s**%d)/2)**(Rational(1, %d))" % (x, m_, y, m_, m_) for x, y in (("a", "b"), ("b", "c"), ("c", "a")))
            k = 1 + (eps if push else 0)
            add("pmean", terms + " >= %s*(a + b + c)" % k, [], lambda a, b, c: sum(((x ** m_ + y ** m_) / 2) ** (1 / m_) for x, y in ((a, b), (b, c), (c, a))) - k * (a + b + c), push)
        else:
            qq = rnd.choice([2, 3]); base = 2 if qq == 2 else 3 * 2 ** (-1 / 3)
            rr = (2 if qq == 2 else 2) + (eps if push else 0)
            terms = " + ".join("(%s/(%s + %s))**(Rational(1, %d))" % (x, y, z, qq) for x, y, z in (("a", "b", "c"), ("b", "c", "a"), ("c", "a", "b")))
            add("secant", terms + " >= %s" % rr, [], lambda a, b, c: sum((x / (y + z)) ** (1 / qq) for x, y, z in ((a, b, c), (b, c, a), (c, a, b))) - rr, push)
    return out


CHILD = r'''
import sys, json, time
sys.path.insert(0, sys.argv[1])
import alg_runner
job = json.loads(sys.stdin.read()); t = time.perf_counter()
out = json.loads(alg_runner.run_json(json.dumps(job)))
print(json.dumps({"out": out, "wall": round(time.perf_counter() - t, 3)}))
'''


def run(src, dst, engine, seconds):
    rows, tally = [], {"proven true": 0, "proven FALSE": 0, "refuted false": 0, "refuted TRUE": 0, "open true": 0, "open false": 0}
    for line in open(src, encoding="utf8"):
        P = json.loads(line)
        job = {"mode": "solve", "tasks": [P["task"]], "seconds": seconds}
        try:
            pr = subprocess.run([sys.executable, "-c", CHILD, engine], input=json.dumps(job), capture_output=True, text=True, timeout=seconds + 30)
            res = json.loads(pr.stdout.strip().splitlines()[-1]); r = res["out"]["results"][0]; wall = res["wall"]
        except Exception as e:
            r, wall = {"status": "error", "message": str(e)[:100]}, None
        st = r.get("status")
        key = ("proven " + ("true" if P["truth"] else "FALSE")) if st == "proven" else \
              ("refuted " + ("TRUE" if P["truth"] else "false")) if st == "false" else ("open " + ("true" if P["truth"] else "false"))
        tally[key] += 1
        goal = P["task"]["goal"]
        rows.append({"id": P["id"], "family": P["family"], "truth": P["truth"], "status": st, "certificate": r.get("certificate"),
                     "seconds": wall, "features": {"cube_root": "Rational(1, 3)" in goal, "constraint": bool(P["task"].get("given")),
                                                   "pairs": P["family"] in ("pair", "pmean"), "chars": len(goal)}})
        print("%-10s %-6s %-18s %-20s %s" % (P["id"], P["truth"], st, r.get("certificate"), wall), flush=True)
    with open(dst, "w", encoding="utf8") as f:
        for r in rows: f.write(json.dumps(r) + "\n")
    secs = [r["seconds"] for r in rows if r["seconds"] is not None]
    print("SUMMARY", json.dumps(tally), "| time %.1f s" % sum(secs))
    return tally


if __name__ == "__main__":
    a = sys.argv[1:]
    opt = lambda k, d: (a[a.index(k) + 1] if k in a else d)
    if a and a[0] == "--run":
        t = run(a[1], a[2], opt("--engine", "engine-src"), float(opt("--seconds", 12)))
        sys.exit(1 if t["proven FALSE"] or t["refuted TRUE"] else 0)
    P = gen(int(opt("--seed", 1)), int(opt("--n", 120)))
    with open(a[0], "w", encoding="utf8") as f:
        for p in P: f.write(json.dumps(p, ensure_ascii=False) + "\n")
    print(len(P), "tasks,", sum(p["truth"] for p in P), "true")
