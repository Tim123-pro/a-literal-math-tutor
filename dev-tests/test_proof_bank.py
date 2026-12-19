"""Proof bank (2.11.0): recognition, hypotheses, re-verification, and no false matches.
Run from the repo root: python3 dev-tests/test_proof_bank.py"""
import sys, os, time, json, copy
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "engine-src"))
import solver, proof_bank, proof_bank_data
import sympy as sp

PR15 = "sqrt((a**2+b**2)/(2*(b+c)*(c+a))) + sqrt((b**2+c**2)/(2*(c+a)*(a+b))) + sqrt((c**2+a**2)/(2*(a+b)*(b+c))) >= sqrt(3*(a**2+b**2+c**2))/((b+c)*(c+a)*(a+b))**(Rational(1,3))"
fails = 0


def run(goal, vars_=("a:positive", "b:positive", "c:positive"), given=None, seconds=20, **kw):
    t = dict({"kind": "prove", "vars": list(vars_), "goal": goal, "id": "t1", "part": ""}, **kw)
    if given: t["given"] = given
    return solver.run_solve({"tasks": [t], "seconds": seconds})["results"][0]


def check(name, cond, info=""):
    global fails
    print(("PASS " if cond else "FAIL ") + name + ("  " + str(info) if info and not cond else ""))
    fails += not cond


# 1. every entry re-verifies
for e in proof_bank.entries():
    ok, rep = proof_bank.verify(e)
    check("entry %s verifies (%s)" % (e["id"], rep), ok)

# 2. recognition in other forms
t0 = time.perf_counter(); r = run(PR15); dt = time.perf_counter() - t0
check("pr15 as written: proven by the bank", r["status"] == "proven" and r.get("certificate") == "proof_bank", r.get("status"))
check("pr15: solution in both languages", "Bước 1" in r["proof_bank"]["vi"] and "Step 1" in r["proof_bank"]["en"])
x = {"a": "x", "b": "y", "c": "z"}
import re
ren = re.sub(r"\b([abc])\b", lambda m: x[m.group(1)], PR15)
r = run(ren, ("x:positive", "y:positive", "z:positive"))
check("renamed variables x, y, z", r["status"] == "proven" and r.get("certificate") == "proof_bank", r.get("status"))
lhs, rhs = PR15.split(" >= ")
r = run(rhs + " <= " + lhs)
check("written as R <= L", r.get("certificate") == "proof_bank")
r = run("sqrt(3*(a**2+b**2+c**2)) <= cbrt((a+b)*(b+c)*(c+a))*(" + lhs + ")")
check("multiplied out by the cube root (cbrt)", r.get("certificate") == "proof_bank", r.get("status"))
r = run("(" + lhs + ")**2 >= 3*(a**2+b**2+c**2)/((a+b)*(b+c)*(c+a))**Rational(2,3)")
check("both sides squared", r.get("certificate") == "proof_bank", r.get("status"))
r = run("(sqrt((b**2+c**2)*(b+c)) + sqrt((a**2+b**2)*(a+b)) + sqrt((c**2+a**2)*(c+a)))**2 >= 2*(a**2+b**2+c**2)*(sqrt((a+b)*(b+c)) + sqrt((b+c)*(c+a)) + sqrt((c+a)*(a+b)))", step=True)
check("lemma (2) as a step: proven, solution from step 3", r.get("certificate") == "proof_bank" and r["proof_bank"]["statement"] == "(2)" and r["proof_bank"]["vi"].count("Bước 1") == 0, r.get("proof_bank", {}).get("statement"))
r = run("sqrt((a**2+b**2)*(a+b)) + sqrt((b**2+c**2)*(b+c)) + sqrt((c**2+a**2)*(c+a)) >= sqrt(2*(a**2+b**2+c**2)*(sqrt((a+b)*(b+c)) + sqrt((b+c)*(c+a)) + sqrt((c+a)*(a+b))))")
check("lemma (2) with the square root taken", r.get("certificate") == "proof_bank", r.get("status"))
r = run(PR15, ("a", "b", "c"), given=["a > 0", "b > 0", "c > 0"])
check("positivity given as conditions", r.get("certificate") == "proof_bank", r.get("status"))

# 3. no false matches
r = run(PR15.replace("sqrt(3*", "sqrt(2*"))
check("weaker constant (3 -> 2): not the bank", r.get("certificate") != "proof_bank", r.get("certificate"))
r = run(PR15.replace(">=", ">"))
check("strict version: not the bank (equality at a = b = c)", r.get("certificate") != "proof_bank")
r = run(PR15, ("a:real", "b:real", "c:real"))
check("real variables (hypothesis missing): not the bank", r.get("certificate") != "proof_bank")
r = run(PR15, ("a:nonnegative", "b:nonnegative", "c:nonnegative"))
check("non-negative variables (wider domain): not the bank", r.get("certificate") != "proof_bank")
r = run(PR15.replace("(a**2+b**2)/(2", "(a**2+2*b**2)/(2"))
check("changed term: not the bank", r.get("certificate") != "proof_bank")

# 4. a broken certificate turns the entry off
saved = copy.deepcopy(proof_bank_data.ENTRIES)
proof_bank._VERIFIED.clear()
proof_bank_data.ENTRIES[0]["certs"][3]["rhs"] = "(a-c)*(a*b+b*c+c*a-b**2)/(a*b+b*c+c*a+2*b**2)"
r = run(PR15)
check("tampered identity: entry not used", r.get("certificate") != "proof_bank" and any("check failed" in n for n in r.get("notes", [])), r.get("notes"))
proof_bank_data.ENTRIES[:] = copy.deepcopy(saved); proof_bank._VERIFIED.clear()
proof_bank_data.ENTRIES[0]["certs"][-2]["amgm"] = proof_bank_data.ENTRIES[0]["certs"][-2]["amgm"][:-1]
r = run(PR15)
check("missing AM-GM pair: entry not used", r.get("certificate") != "proof_bank")
proof_bank_data.ENTRIES[:] = saved; proof_bank._VERIFIED.clear()
check("radical_zero refutes a false identity", proof_bank.radical_zero(sp.sqrt(sp.Symbol("a", positive=True) + 1) - 1, [sp.Symbol("a", positive=True)]) is False)

# 5. cost when nothing matches (the eval set's prove problems)
P = json.load(open(os.path.join(HERE, "solver-eval", "problems.json")))
loc_t = []
for p in P:
    if p["task"]["kind"] != "prove": continue
    t = dict(p["task"], id="t1")
    sd = solver._symbols(t); loc = solver._locals(sd)
    t0 = time.perf_counter(); h = proof_bank.lookup(t, list(sd.values()), loc); loc_t.append(time.perf_counter() - t0)
    if p["id"] != "pr15":
        check("no bank match for %s" % p["id"], not h, h)
print("lookup time on %d prove problems: mean %.1f ms, max %.1f ms" % (len(loc_t), 1000 * sum(loc_t) / len(loc_t), 1000 * max(loc_t)))
print("pr15 run after the entry was verified (cached check): %.2f s" % dt)
print("FAILURES: %d" % fails)
sys.exit(1 if fails else 0)
