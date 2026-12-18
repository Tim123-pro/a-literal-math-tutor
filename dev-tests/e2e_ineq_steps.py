"""Inequality step check (2.8.0, algebra plan layers 1 + 5), end to end in Normal mode with a mock Claude and the real
algebra engine. Needs the same setup as e2e_normal_review.py (page copy, harness, CDN libraries, engine server).
Run:  python3 e2e_ineq_steps.py      (about 1 minute)

Problem: a^3 + b^3 + c^3 >= 3abc (a, b, c > 0), equality at a = b = c.
- the draft has a FALSE intermediate inequality (equal at a = b = c, false at (1, 3, 2)) and a TRUE but lossy one:
  the engine gives a simple exact counterexample with both sides, and the repair prompt receives it
- the lossy step is reported (true, not an equality at the problem's equality case) and stays "proved", not false
- the solver stage's equality case is passed to the step tasks (that is how the lossy note appears at all)
"""
import json, sys, time
sys.path.insert(0, "/home/claude/a-literal-math-tutor/dev-tests")
import build
from playwright.sync_api import sync_playwright

V = '["a:positive", "b:positive", "c:positive"]'
TASKS = '<tasks>[{"part": "", "kind": "prove", "vars": %s, "goal": "a**3+b**3+c**3 >= 3*a*b*c", "plain": "prove"}]</tasks>' % V
def step(say, goal):
    return '{"part": "", "say": "%s", "check": "alg", "task": {"kind": "prove", "vars": %s, "goal": "%s"}}' % (say, V, goal)
STEPS_BAD = "<steps>[" + ",".join([
    step("power mean, weakened", "a**3+b**3+c**3 >= (a+b+c)**3/12"),
    step("key estimate", "a**3+b**3+c**3 >= 3*a*b*c + (a-b)**2*(a+b+c)"),
    step("the statement", "a**3+b**3+c**3 >= 3*a*b*c")]) + "]</steps>"
STEPS_OK = "<steps>[" + ",".join([
    step("factorisation", "a**3+b**3+c**3-3*a*b*c >= 0"),
    step("the statement", "a**3+b**3+c**3 >= 3*a*b*c")]) + "]</steps>"
def sol(mark): return "## Problem\nProve it.\n\n## Answer\nProved.\n\n## Solution\n1. Estimate. " + mark + "\n\n## Key ideas used\n- AM-GM"
T = {"tasks": TASKS, "bad": STEPS_BAD, "ok": STEPS_OK, "solBad": sol("MARK-WRONG"), "solFixed": sol("MARK-FIXED"),
     "resolve": "<answer>proved</answer><cases>none</cases><sketch>AM-GM</sketch>", "pass": "<verdict>PASS</verdict><flags>[]</flags><checks>- fine</checks>"}
SCENARIO = """(() => {
  const T = %s;
  return { routes: [
    ["Translate this problem for an in-browser algebra engine", T.tasks],
    ["Break this written solution into the chain of claims", (p) => p.includes("MARK-WRONG") ? T.bad : T.ok],
    ["You are an outstanding, careful mathematics teacher", T.solBad],
    ["You are reviewer B of a mathematics tutor", T.resolve],
    ["Your solution below was checked by exact engines and two independent reviewers", T.solFixed],
    ["You are reviewer A of 2", T.pass],
    ["You are reviewer B of 2", T.pass],
    ["Reply with only JSON", "{}"]
  ]};
})()""" % json.dumps(T)

ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label, flush=True)

build.build("test-ineq-steps.html", SCENARIO)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(viewport={"width": 1100, "height": 900}); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("file:///home/claude/test-ineq-steps.html")
    pg.evaluate("() => { localStorage.clear(); localStorage.setItem('mpt-auto-path', '0'); localStorage.setItem('mpt-lang', 'en'); localStorage.setItem('mpt-use-web', '0'); localStorage.setItem('mpt-present', 'detail'); }")
    pg.reload(); pg.wait_for_timeout(1200)
    pg.click('label.mode:has(input[value="normal"])')
    pg.fill("#problem", "Prove that a^3 + b^3 + c^3 >= 3abc for a, b, c > 0.")
    t0 = time.time()
    pg.evaluate("document.querySelector('#form').requestSubmit()")
    for _ in range(600):
        pg.wait_for_timeout(250)
        st = pg.evaluate("[document.querySelector('#stopBtn').hidden, document.querySelector('#runStatus').textContent]")
        if time.time() - t0 > 2 and st[0] and st[1]: break
    pg.wait_for_timeout(400)
    C = pg.evaluate("window.__calls.map((c) => ({ route: c.route, prompt: c.prompt }))")
    rep = [c for c in C if c["route"].startswith("Your solution below was checked")]
    print("  %.1f s, %d calls" % (time.time() - t0, len(C)))
    check("one repair", len(rep) == 1)
    rp = rep[0]["prompt"] if rep else ""
    i = rp.find("key estimate"); print("  repair sees:", rp[i:i + 260].replace("\n", " "))
    check("the repair gets the false step with a simple exact counterexample and both sides",
          "FALSE" in rp and "fails at a = " in rp and "left side" in rp and "exact point" in rp)
    check("the repair gets the lossy note for the true step", "not an equality at the problem's equality case" in rp)
    check("the lossy step stays PROVED (a warning, not a false step)", "power mean, weakened: PROVED" in rp and rp.count("FALSE in the engine check") == 1)
    check("final badge after the repair: " + pg.text_content("#solBadge"), pg.text_content("#solBadge") == "Corrected, then verified by 2 reviewers")
    check("no page errors " + str(errs[:2]), not errs)
    b.close()
print("ALL PASS" if ok else "SOME FAILED")
sys.exit(0 if ok else 1)
