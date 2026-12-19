"""Engine strategies before giving up (2.13.0): task["escalate"] in solver.prove, the interval proof (ivproof.py).
Run from the repo root: python3 dev-tests/test_escalate.py"""
import sys, os, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "engine-src"))
import solver

V = ["a:positive", "b:positive", "c:positive"]
G15 = "sqrt((a**2+b**2)/(2*(b+c)*(c+a))) + sqrt((b**2+c**2)/(2*(c+a)*(a+b))) + sqrt((c**2+a**2)/(2*(a+b)*(b+c))) >= sqrt(3*(a**2+b**2+c**2))/((b+c)*(c+a)*(a+b))**(Rational(1,3))"
ALL = ["bank", "sos", "subst", "interval"]
fails = 0


def check(name, cond, info=""):
    global fails
    print(("PASS " if cond else "FAIL ") + name + ("  " + str(info) if info and not cond else ""))
    fails += not cond


def esc(goal, strategies, seconds=60, vars_=V):
    t0 = time.perf_counter()
    r = solver.run_solve({"tasks": [{"kind": "prove", "vars": vars_, "goal": goal, "id": "t1", "escalate": strategies}], "seconds": seconds})["results"][0]
    return r, time.perf_counter() - t0


r, dt = esc(G15, ["bank"]); check("pr15 by the proof bank (%.1f s)" % dt, r.get("certificate") == "proof_bank")
r, dt = esc(G15, ["sos"]); check("pr15 by the SOS module (%.1f s)" % dt, r.get("certificate") == "sos_radical")
r, dt = esc(G15, ["interval"]); check("pr15 by the interval proof (%.1f s; prototype ivproof_pr15.py ~70 s)" % dt, r.get("certificate") == "interval" and (r.get("engine_proof") or {}).get("computer"))
check("interval proof text: corner Hessian + branch and bound", "Hessian" in (r.get("engine_proof") or {}).get("en", "") and "branch and bound" in (r.get("engine_proof") or {}).get("en", ""))
r, dt = esc("a**2 + b**2 + c**2 + 2*sqrt(a*b*c)*(sqrt(a)+sqrt(b)+sqrt(c)) >= 2*(a*b+b*c+c*a)", ALL)
check("Schur with roots by the substitution a = a^2 (%.1f s)" % dt, r.get("certificate") == "substitution" and "Substitute a = a^2" in (r.get("engine_proof") or {}).get("en", ""))
r, dt = esc("a*sqrt(a)*(a-b)*(a-c) + b*sqrt(b)*(b-a)*(b-c) + c*sqrt(c)*(c-a)*(c-b) >= 0", ALL)
check("Schur, t = 3/2, by the substitution (%.1f s)" % dt, r.get("certificate") == "substitution")
r, dt = esc("sqrt(a/(b+c)) + sqrt(b/(c+a)) + sqrt(c/(a+b)) >= 19/10", ALL)
check("sum sqrt(a/(b+c)) >= 1.9 by the interval proof, no equality case (%.1f s)" % dt, r.get("certificate") == "interval")
r, dt = esc("sqrt(a/(b+c)) + sqrt(b/(c+a)) + sqrt(c/(a+b)) >= 19/10", ["bank", "sos", "subst"])
check("... without the interval proof (Normal): not proved, the strategies are listed", r["status"] == "unknown" and [x["strategy"] for x in r.get("escalation", [])] == ["bank", "sos", "subst"])
# never a false proof
r, dt = esc("sqrt(a/(b+c)) + sqrt(b/(c+a)) + sqrt(c/(a+b)) >= 21/10", ALL, 40)
check("false (>= 2.1): not proved (%.1f s)" % dt, r["status"] != "proven")
r, dt = esc(G15.replace("sqrt(3*", "sqrt(31/10*"), ALL, 40)
check("pr15 with 3.1 (false at a = b = c): not proved (%.1f s)" % dt, r["status"] != "proven")
r, dt = esc("sqrt(a)+sqrt(b)+sqrt(c) >= sqrt(a+b+c)", ALL, 30)
check("tight on the boundary (a = b = 0): the interval proof does not claim it (%.1f s)" % dt, r.get("certificate") != "interval")
r, dt = esc(G15.replace(">=", ">"), ["interval"], 30)
check("strict, equal at a = b = c: not claimed (%.1f s)" % dt, r["status"] != "proven")
r, dt = esc("sqrt(a**2+b**2)*(a+2*c) + sqrt(b**2+c**2)*(b+2*a) + sqrt(c**2+a**2)*(c+2*b) >= (a+b+c)**2/10", ["interval"], 20)
check("cyclic, not symmetric: the interval proof refuses (%s)" % r.get("notes"), r.get("certificate") != "interval" and any("not symmetric" in n for n in r.get("notes", [])))
print("FAILURES: %d" % fails)
sys.exit(1 if fails else 0)
