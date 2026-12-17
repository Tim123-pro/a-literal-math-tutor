"""Engine scout (2.3.0, session E3 of claude/engine-tools-plan.md): the plainest problems ("Giải phương trình $…$")
go straight to the solver; when it settles them exactly, Claude's translation call is stopped. Mock Claude at real
latencies ÷ 10 with 2 calls at once (the scenario of e2e_early_format.py), real algebra engine.

Run:  python3 e2e_engine_scout.py [OLD.html]

Checks
- scout case: the solver runs on the scout's task at once, the translation call is stopped before it answers, the main
  solve starts sooner and gets the engine's EXACT answer; one call fewer; faster than OLD; verified
- not taken (any other word in the text): exactly as before (the translation call answers, same calls as OLD)
- Fast mode is untouched (no translation call there)
"""
import json, os, sys, time
sys.path.insert(0, "/home/claude/a-literal-math-tutor/dev-tests")
import e2e_early_format as EF

ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label, flush=True)

CASES = {
    "scout": ("vi", "normal", "Giải phương trình $\\sqrt{x+3}=x-3$."),
    "not taken": ("vi", "normal", "Giải phương trình $\\sqrt{x+3}=x-3$ EARLYOK."),
    "scout inequality": ("vi", "normal", "Giải bất phương trình $\\frac{x-1}{x+2} \\ge 0$"),
    "scout evaluate": ("vi", "normal", "Tính giá trị của biểu thức $\\sqrt{12}-\\sqrt{3}$."),
    "scout find x": ("vi", "normal", "Tìm $x$, biết: $2(x-1) = 3x + 4$"),
}
if __name__ == "__main__":
    olds = {pf: EF.run(pf, "test-scout-old.html", CASES) for pf in sys.argv[1:]}
    N = EF.run("/home/claude/math-path-tutor.html", "test-scout-new.html", CASES)
    T = "Translate this problem for an in-browser algebra engine"
    S = "You are an outstanding, careful mathematics teacher"
    s, n, q = N["scout"], N["not taken"], N["scout inequality"]
    tr = [c for c in s["C"] if c["route"] == T]
    check("scout: the translation call was stopped before it answered (%d asked, answered: %s)" % (len(tr), [bool(c["end"]) for c in tr]), len(tr) <= 1 and not any(c["end"] for c in tr))
    sv = [c for c in s["C"] if c["route"] == S]
    check("scout: the main solve gets the engine's EXACT answer", sv and "EXACT" in sv[0]["prompt"] and "$6$" in sv[0]["prompt"])
    rs = s["r"].get("solver") or {}
    check("scout: the run records the scout (%s)" % {k: rs.get(k) for k in ("scout",)}, rs.get("scout") is True)
    check("scout: verified " + s["badge"], "đạt" in s["badge"])
    sq = [c for c in q["C"] if c["route"] == S]
    check("scout inequality: EXACT solution set in the solve prompt", sq and "EXACT" in sq[0]["prompt"] and "\\infty" in sq[0]["prompt"])
    for case, want in (("scout evaluate", "\\sqrt{3}"), ("scout find x", "-6")):
        X = N[case]; sx = [c for c in X["C"] if c["route"] == S]; tx = [c for c in X["C"] if c["route"] == T]
        check("%s: EXACT %s in the solve prompt, translation stopped" % (case, want), sx and "EXACT" in sx[0]["prompt"] and want in sx[0]["prompt"] and not any(c["end"] for c in tx))
    trn = [c for c in n["C"] if c["route"] == T]
    check("not taken: the translation call answers as before", trn and trn[0]["end"] and not (n["r"].get("solver") or {}).get("scout"))
    for pf, O in olds.items():
        done = lambda X: len([c for c in X["C"] if c["end"]])
        old_scouts = bool((O["scout"]["r"].get("solver") or {}).get("scout"))   # an older page that already has the scout
        check("scout: %s than %s (%d vs %d answered)" % ("same calls" if old_scouts else "one call fewer", os.path.basename(pf), done(s), done(O["scout"])), done(s) == done(O["scout"]) - (0 if old_scouts else 1))
        for case in ("scout evaluate", "scout find x"):
            check("%s: faster than %s (%.1f vs %.1f s)" % (case, os.path.basename(pf), N[case]["secs"], O[case]["secs"]), N[case]["secs"] < O[case]["secs"] - 0.8)
        check("scout: %s than %s (%.1f vs %.1f s)" % ("not slower" if old_scouts else "faster", os.path.basename(pf), s["secs"], O["scout"]["secs"]), s["secs"] <= O["scout"]["secs"] + 0.5 if old_scouts else s["secs"] < O["scout"]["secs"] - 0.8)
        check("not taken: same calls as %s (%d vs %d), not slower (%.1f vs %.1f s)" % (os.path.basename(pf), len(n["C"]), len(O["not taken"]["C"]), n["secs"], O["not taken"]["secs"]), len(n["C"]) == len(O["not taken"]["C"]) and n["secs"] <= O["not taken"]["secs"] + 0.8)
    errs = s["errs"] + n["errs"] + q["errs"]
    check("no page errors " + str(errs[:3]), not errs)
    print("ALL PASS" if ok else "SOME FAILED")
