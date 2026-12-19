"""Proof bank (2.11.0), end to end in Normal mode with a mock Claude and the REAL algebra engine (server2.py on 8766,
started from engine-src/). Same setup as e2e_ineq_steps.py.
Run:  python3 e2e_proof_bank.py                 (new page, engine server started from this branch's engine-src/)
      python3 e2e_proof_bank.py --engine-proof  (2.12.0: engine server started from a copy of engine-src/ WITHOUT
                                                 proof_bank_data.py: the SOS module proves pr15 by itself)
      python3 e2e_proof_bank.py --old OLD.html  (only the old page; start the engine server from the OLD engine-src/
                                                 first, e.g. `git archive origin/main engine-src`; prints its numbers)

Problem: solver-eval pr15 (the cube-root inequality the app could not prove in 2.10.1).
- the solver stage recognises the problem in the bank: status proven, certificate proof_bank, panel shows it
- the solve prompt (the writer) gets the KNOWN PROOF in the run's language; the reviewers do NOT (tokens)
- a step that states lemma (2) of the stored proof is proven by the step check (the bank recognises sub-claims)
- English run gets the English proof
"""
import json, sys, time
sys.path.insert(0, "/home/claude/a-literal-math-tutor/dev-tests")
import build
from playwright.sync_api import sync_playwright

V = '["a:positive", "b:positive", "c:positive"]'
GOAL = "sqrt((a**2+b**2)/(2*(b+c)*(c+a))) + sqrt((b**2+c**2)/(2*(c+a)*(a+b))) + sqrt((c**2+a**2)/(2*(a+b)*(b+c))) >= sqrt(3*(a**2+b**2+c**2))/((a+b)*(b+c)*(c+a))**(Rational(1,3))"
LEMMA2 = "(sqrt((a**2+b**2)*(a+b)) + sqrt((b**2+c**2)*(b+c)) + sqrt((c**2+a**2)*(c+a)))**2 >= 2*(a**2+b**2+c**2)*(sqrt((a+b)*(b+c)) + sqrt((b+c)*(c+a)) + sqrt((c+a)*(a+b)))"
TASKS = "<tasks>" + json.dumps([{"part": "", "kind": "prove", "vars": json.loads(V), "goal": GOAL, "plain": "prove"}]) + "</tasks>"
STEPS = "<steps>" + json.dumps([{"part": "", "say": "key lemma (2)", "check": "alg", "task": {"kind": "prove", "vars": json.loads(V), "goal": LEMMA2}},
                                 {"part": "", "say": "the statement", "check": "alg", "task": {"kind": "prove", "vars": json.loads(V), "goal": GOAL}}]) + "</steps>"
SOL = "## Problem\nProve it.\n\n## Answer\nProved.\n\n## Solution\n1. By (2) and AM-GM. MARK-SOL\n\n## Key ideas used\n- SOS"
T = {"tasks": TASKS, "steps": STEPS, "sol": SOL, "resolve": "<answer>proved</answer><cases>none</cases><sketch>SOS</sketch>",
     "pass": "<verdict>PASS</verdict><flags>[]</flags><checks>- fine</checks>"}
SCENARIO = """(() => {
  const T = %s;
  return { routes: [
    ["Translate this problem for an in-browser algebra engine", T.tasks],
    ["Break this written solution into the chain of claims", T.steps],
    ["You are an outstanding, careful mathematics teacher", T.sol],
    ["You are reviewer B of a mathematics tutor", T.resolve],
    ["Your solution below was checked by exact engines and two independent reviewers", T.sol],
    ["You are reviewer A of 2", T.pass],
    ["You are reviewer B of 2", T.pass],
    ["Reply with only JSON", "{}"]
  ]};
})()""" % json.dumps(T)
PROBLEM = "Cho a, b, c > 0. Chứng minh rằng $\\sum \\sqrt{\\frac{a^2+b^2}{2(b+c)(c+a)}} \\ge \\frac{\\sqrt{3(a^2+b^2+c^2)}}{\\sqrt[3]{(a+b)(b+c)(c+a)}}$."

ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label, flush=True)


def run(name, lang, page_file=None):
    saved = build.page
    if page_file: build.page = open(page_file).read()
    build.build(name, SCENARIO)
    build.page = saved
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
        pg = b.new_page(viewport={"width": 1100, "height": 900}); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto("file:///home/claude/" + name)
        pg.evaluate("(l) => { localStorage.clear(); localStorage.setItem('mpt-auto-path', '0'); localStorage.setItem('mpt-lang', l); localStorage.setItem('mpt-use-web', '0'); localStorage.setItem('mpt-present', 'detail'); }", lang)
        pg.reload(); pg.wait_for_timeout(1200)
        pg.click('label.mode:has(input[value="normal"])')
        pg.fill("#problem", PROBLEM)
        t0 = time.time()
        pg.evaluate("document.querySelector('#form').requestSubmit()")
        for _ in range(1200):
            pg.wait_for_timeout(250)
            st = pg.evaluate("[document.querySelector('#stopBtn').hidden, document.querySelector('#runStatus').textContent]")
            if time.time() - t0 > 2 and st[0] and st[1]: break
        pg.wait_for_timeout(400)
        C = pg.evaluate("window.__calls.map((c) => ({ route: c.route, prompt: c.prompt, out: c.output || '' }))")
        rec = pg.evaluate("(() => { const r = Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).filter((r) => r && r.ctx && r.ctx.solution).sort((a, b) => b.updatedAt - a.updatedAt)[0]; return r ? { usage: r.usage || null, solver: r.solver && r.solver.results ? r.solver.results.map((x) => [x.status, x.certificate || '']) : null } : {}; })()")
        u, solver = rec.get("usage"), rec.get("solver")
        panel = pg.evaluate("(document.querySelector('.alg-status') || {}).textContent || ''")
        badge = pg.text_content("#solBadge")
        b.close()
    tin = sum(len(c["prompt"]) for c in C) / 3.2
    return {"calls": len(C), "tin": tin, "usage_tin": (u or {}).get("tin"), "C": C, "usage": u, "solver": solver, "badge": badge, "errs": errs, "secs": time.time() - t0, "panel": panel}


if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[1] == "--old":
        O = run("test-proof-bank-old.html", "vi", page_file=sys.argv[2])
        print("  OLD page: %.1f s, %d calls, ~%.0f prompt tokens (R.usage tin %s), solver %s, badge %s" % (O["secs"], O["calls"], O["tin"], O["usage_tin"], O["solver"], O["badge"]))
        print("  routes OLD:", [c["route"][:30] for c in O["C"]])
        sys.exit(0)
    if len(sys.argv) > 1 and sys.argv[1] == "--engine-proof":
        N = run("test-proof-bank-sos.html", "vi")
        print("  engine proof: %d calls, ~%.0f prompt tokens (R.usage tin %s), solver %s, badge %s" % (N["calls"], N["tin"], N["usage_tin"], N["solver"], N["badge"]))
        solve = [c for c in N["C"] if c["route"] == "You are an outstanding, careful mathematics teacher"]
        sp_ = solve[0]["prompt"] if solve else ""
        check("solver stage: proven by the SOS module", N["solver"] and N["solver"][0] == ["proven", "sos_radical"])
        check("the solve prompt has the PROOF FOUND BY THE ENGINE", "PROOF FOUND BY THE ENGINE" in sp_ and "S_b + S_c >= 0" in sp_)
        revs = [c for c in N["C"] if c["route"] in ("You are reviewer A of 2", "You are reviewer B of 2", "You are reviewer B of a mathematics tutor")]
        check("reviewers do not get the proof text", revs and all("S_b + S_c >= 0" not in c["prompt"] for c in revs))
        check("no page errors " + str(N["errs"][:2]), not N["errs"])
        print("ALL PASS" if ok else "SOME FAILED")
        sys.exit(0 if ok else 1)
    OLD = None
    N = run("test-proof-bank.html", "vi")
    print("  NEW page numbers: %d calls, ~%.0f prompt tokens (R.usage tin %s)" % (N["calls"], N["tin"], N["usage_tin"]))
    print("  new page: %.1f s, %d calls, ~%.0f prompt tokens, solver %s, badge %s" % (N["secs"], N["calls"], N["tin"], N["solver"], N["badge"]))
    solve = [c for c in N["C"] if c["route"] == "You are an outstanding, careful mathematics teacher"]
    sp_ = solve[0]["prompt"] if solve else ""
    check("solver stage: proven by the proof bank", N["solver"] and N["solver"][0] == ["proven", "proof_bank"])
    check("the solve prompt has the KNOWN PROOF in Vietnamese", "KNOWN PROOF" in sp_ and "Bước 4" in sp_ and "Bước 5" in sp_)
    revs = [c for c in N["C"] if c["route"] in ("You are reviewer A of 2", "You are reviewer B of 2", "You are reviewer B of a mathematics tutor")]
    check("reviewers do not get the stored proof text (%d review prompts)" % len(revs), revs and all("Bước 4" not in c["prompt"] for c in revs))
    check("reviewers still see that the statement is PROVEN", revs and all("A complete proof of it, checked by computer, is known" in c["prompt"] for c in revs if "ALGEBRA SOLVER RESULTS" in c["prompt"]))
    steps = [c for c in N["C"] if c["route"] == "Break this written solution into the chain of claims"]
    revA = [c for c in N["C"] if c["route"] == "You are reviewer A of 2"]
    ra = revA[0]["prompt"] if revA else ""
    i = ra.find("key lemma (2)"); print("  reviewer A sees:", ra[i:i + 160].replace("\n", " "))
    check("step check: lemma (2) of the stored proof is PROVED", "key lemma (2): PROVED" in ra)
    check("final badge: " + str(N["badge"]), N["badge"] and ("verified" in N["badge"].lower() or "Đã kiểm" in N["badge"]))
    check("no page errors " + str(N["errs"][:2]), not N["errs"])
    E = run("test-proof-bank-en.html", "en")
    se = [c for c in E["C"] if c["route"] == "You are an outstanding, careful mathematics teacher"]
    check("English run: the solve prompt has the English proof", se and "Step 4" in se[0]["prompt"] and "Bước" not in se[0]["prompt"])
    if OLD:
        O = run("test-proof-bank-old.html", "vi", page_file=OLD)
        print("  OLD page: %.1f s, %d calls, ~%.0f prompt tokens, solver %s, badge %s" % (O["secs"], O["calls"], O["tin"], O["solver"], O["badge"]))
        print("  | | OLD | NEW |\n  |---|---|---|\n  | solver stage | %s | %s |\n  | Claude calls | %d | %d |\n  | prompt tokens (chars/3.2) | %.0f | %.0f |\n  | R.usage tin | %s | %s |\n  | wall time (mock Claude) | %.1f s | %.1f s |"
              % (O["solver"], N["solver"], O["calls"], N["calls"], O["tin"], N["tin"], O["usage_tin"], N["usage_tin"], O["secs"], N["secs"]))
        print("  routes OLD:", [c["route"][:30] for c in O["C"]])
        print("  routes NEW:", [c["route"][:30] for c in N["C"]])
    print("ALL PASS" if ok else "SOME FAILED")
    sys.exit(0 if ok else 1)
