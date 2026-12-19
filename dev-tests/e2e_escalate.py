"""Escalate before giving up (2.13.0, radical-inequality brief fix 3), end to end with a mock Claude and the REAL
algebra engine (server2.py on 8766, started from engine-src/). Same setup as e2e_research_loop.py.
Run:  python3 e2e_escalate.py [OLD.html]       (OLD: the same runs on an older page, for the before/after table)

A  Normal, web OFF. Problem: a^2+b^2+c^2 + 2 sqrt(abc)(sqrt a + sqrt b + sqrt c) >= 2(ab+bc+ca) (Schur with square
   roots: the solver stage only gets "holds numerically"). Reviewer A flags the unproved key inequality (with an engine
   test, which also stays numeric) and the first repair does not fix it. Before reporting it open, the engines try
   their own strategies: the substitution a = x^2, b = y^2, c = z^2 proves it; the next repair gets the PROVED finding
   with the proof; the solution passes. Old page: stops "not fully verified".
B  Normal, web off, nothing provable: sqrt(a/(b+c)) + sqrt(b/(c+a)) + sqrt(c/(a+b)) >= 19/10 (needs the interval proof,
   Deep only): the strategies are tried (no Claude call), nothing is proved, the gap is reported open; same calls as
   the old page.
C  Deep, web off, the same problem as B: the interval-arithmetic proof ("proved by computer") closes it; the repair is
   told to say so in one line (máy chứng minh), not to invent a hand proof.
"""
import json, sys, time, os
sys.path.insert(0, "/home/claude/a-literal-math-tutor/dev-tests")
import build
import e2e_deep_mode as DM
from playwright.sync_api import sync_playwright

V = ["a:positive", "b:positive", "c:positive"]
GA = "a**2 + b**2 + c**2 + 2*sqrt(a*b*c)*(sqrt(a)+sqrt(b)+sqrt(c)) >= 2*(a*b+b*c+c*a)"
GB = "sqrt(a/(b+c)) + sqrt(b/(c+a)) + sqrt(c/(a+b)) >= 19/10"
def tasks(g): return "<tasks>" + json.dumps([{"part": "", "kind": "prove", "vars": V, "goal": g, "plain": "prove"}]) + "</tasks>"
def steps(g): return "<steps>" + json.dumps([{"part": "", "say": "the key inequality", "check": "alg", "task": {"kind": "prove", "vars": V, "goal": g}}]) + "</steps>"
def sol(mark): return "## Problem\nProve it.\n\n## Answer\nProved.\n\n## Solution\n1. The key inequality. " + mark + "\n\n## Key ideas used\n- Schur"
def flag(g): return "<verdict>FLAG</verdict><flags>" + json.dumps([{"severity": "major", "where": "step 1", "issue": "the key inequality is asserted without a proof MARK-ISSUE", "test": None}]) + "</flags><checks>- looked</checks>"
PASS = "<verdict>PASS</verdict><flags>[]</flags><checks>- fine</checks>"


def scenario(g, deep=None):
    T = {"tasks": tasks(g), "steps": steps(g), "wrong": sol("MARK-WRONG"), "still": sol("MARK-STILL"), "fixed": sol("MARK-FIXED"),
         "resolve": "<answer>proved</answer><cases>none</cases><sketch>Schur</sketch>", "pass": PASS, "flag": flag(g), "plan": DM.PLAN}
    return """(() => {
  const T = %s;
  %s
  return { routes: [
    ["Translate this problem for an in-browser algebra engine", T.tasks],
    ["Break this written solution into the chain of claims", T.steps],
    ["You are an outstanding, careful mathematics teacher", T.wrong],
    ["You are reviewer B of a mathematics tutor", T.resolve],
    ["Your solution below was checked by exact engines and two independent reviewers", (p) => /PROVED (by the engine's own strategy|BY COMPUTER)/.test(p) ? T.fixed : T.still],
    ["You are reviewer A of 2", (p) => p.includes("MARK-FIXED") ? T.pass : T.flag],
    ["You are reviewer B of 2", T.pass],
    ["You plan solutions for a mathematics tutor in DEEP THINKING mode", T.plan],
    ["You are the computing assistant of a mathematics tutor", "<programs>[]</programs>"],
    ["Reply with only JSON", "{}"]
  ]};
})()""" % (json.dumps(T), ("window.__DEEP_TEST = %s;" % json.dumps(deep)) if deep else "")

ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label, flush=True)


def run(name, scen, problem, mode="normal", page_file=None, wait_s=400):
    saved = build.page
    if page_file: build.page = open(page_file).read()
    build.build(name, scen)
    build.page = saved
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
        pg = b.new_page(viewport={"width": 1100, "height": 900}); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto("file:///home/claude/" + name)
        pg.evaluate("() => { localStorage.clear(); localStorage.setItem('mpt-auto-path', '0'); localStorage.setItem('mpt-lang', 'en'); localStorage.setItem('mpt-use-web', '0'); localStorage.setItem('mpt-present', 'detail'); }")
        pg.reload(); pg.wait_for_timeout(1500)
        pg.click('label.mode:has(input[value="%s"])' % mode)
        pg.fill("#problem", problem)
        t0 = time.time()
        pg.evaluate("document.querySelector('#form').requestSubmit()")
        for _ in range(4 * wait_s):
            pg.wait_for_timeout(250)
            st = pg.evaluate("[document.querySelector('#stopBtn').hidden, document.querySelector('#runStatus').textContent]")
            if time.time() - t0 > 3 and st[0] and st[1]: break
        secs = time.time() - t0
        pg.wait_for_timeout(600)
        C = pg.evaluate("window.__calls.map((c) => ({ route: c.route, prompt: c.prompt }))")
        r = pg.evaluate("(() => Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).filter((r) => r && r.ctx && r.ctx.solution).sort((a, b) => b.updatedAt - a.updatedAt)[0] || {})()")
        checks = pg.evaluate("(() => { const n = document.querySelector('#checksBox'); return n ? n.textContent : ''; })()")
        badge = pg.text_content("#solBadge")
        b.close()
    u = r.get("usage") or {}
    print("RESULT %-24s %2d calls  ~%6d tokens in  ~%5d out  %4.0f s  %s" % (name, u.get("calls", 0), u.get("tin", 0), u.get("tout", 0), secs, badge), flush=True)
    return {"C": C, "r": r, "u": u, "secs": secs, "badge": badge, "checks": checks, "errs": errs}

REPAIR = "Your solution below was checked by exact engines and two independent reviewers"
def of(R, needle): return [c for c in R["C"] if needle in c["prompt"]]
def outcome(R): return (R["r"].get("normal") or {}).get("outcome") or (R["r"].get("deep") or {}).get("outcome")
def esc(R): return ((R["r"].get("research") or {}).get("esc")) or {}

if __name__ == "__main__":
    OLD = sys.argv[1] if len(sys.argv) > 1 else None
    PA = "Prove that a^2 + b^2 + c^2 + 2 sqrt(abc)(sqrt a + sqrt b + sqrt c) >= 2(ab + bc + ca) for a, b, c > 0."
    PB = "Prove that sqrt(a/(b+c)) + sqrt(b/(c+a)) + sqrt(c/(a+b)) >= 19/10 for a, b, c > 0."
    A = run("test-esc-a.html", scenario(GA), PA)
    rep = of(A, REPAIR)
    check("A: the solver stage only had numeric evidence (%s)" % [x.get("status") for x in ((A["r"].get("solver") or {}).get("results") or [])], ((A["r"].get("solver") or {}).get("results") or [{}])[0].get("status") == "holds_numerically")
    check("A: two repairs (the ordinary one, then one with the engines' proof)", len(rep) == 2)
    rp = rep[-1]["prompt"] if rep else ""
    i = rp.find("PROVED by the engine"); print("  A repair sees:", rp[i:i + 300].replace("\n", " "))
    check("A: the second repair gets the PROVED finding with the substitution proof", "PROVED by the engine's own strategy (substitution)" in rp and "Substitute a = a^2" in rp)
    check("A: the first repair had no finding", rep and "PROVED by the engine" not in rep[0]["prompt"])
    e = esc(A)
    check("A: escalation recorded (%s)" % e, e.get("tried", 0) >= 1 and e.get("proved", 0) >= 1)
    check("A: outcome fixed, badge " + str(A["badge"]), outcome(A) == "fixed" and "MARK-FIXED" in ((A["r"].get("ctx") or {}).get("solution", "")))
    check("A: the checking panel shows the engines' strategies", "own strategies" in A["checks"])
    check("A: no page errors " + str(A["errs"][:2]), not A["errs"])
    B = run("test-esc-b.html", scenario(GB), PB)
    e = esc(B)
    check("B: Normal tries the strategies and proves nothing (%s)" % e, e.get("tried", 0) >= 1 and e.get("proved", 0) == 0)
    check("B: one repair only, outcome unverified (reported open)", len(of(B, REPAIR)) == 1 and outcome(B) == "unverified")
    Cd = run("test-esc-c.html", scenario(GB, deep={"attempts": 1}), PB + " DEEP", mode="deep", wait_s=600)
    e = esc(Cd)
    rp = of(Cd, REPAIR)
    rpc = rp[-1]["prompt"] if rp else ""
    check("C: Deep: proved by computer (interval arithmetic) (%s)" % e, e.get("proved", 0) >= 1 and any(c.get("how") == "interval" for c in e.get("claims", [])))
    check("C: the repair is told to say 'proved by computer' in one line", "PROVED BY COMPUTER (interval arithmetic)" in rpc and "máy chứng minh" in rpc)
    dp = Cd["r"].get("deep") or {}
    check("C: Deep outcome %s, cap hit %s" % (dp.get("outcome"), dp.get("capHit")), dp.get("outcome") in ("fixed", "verified") and not dp.get("capHit"))
    check("C: no page errors " + str(Cd["errs"][:2]), not Cd["errs"])
    rows = [("A Normal, web off, subst", A), ("B Normal, web off, nothing", B), ("C Deep, web off, interval", Cd)]
    if OLD:
        rows += [("A on OLD page", run("test-esc-a-old.html", scenario(GA), PA, page_file=OLD)), ("B on OLD page", run("test-esc-b-old.html", scenario(GB), PB, page_file=OLD)),
                 ("C on OLD page", run("test-esc-c-old.html", scenario(GB, deep={"attempts": 1}), PB + " DEEP", mode="deep", page_file=OLD, wait_s=600))]
    print("\nA/B (mock Claude, real engine, web off):")
    for label, x in rows:
        print("  %-30s calls %2d  tokens in ~%6d out ~%5d  outcome %-10s engine strategies %-14s wall %4.0f s" % (label, x["u"].get("calls", 0), x["u"].get("tin", 0), x["u"].get("tout", 0), outcome(x), "%d tried / %d proved" % (esc(x).get("tried", 0), esc(x).get("proved", 0)), x["secs"]))
    print("ALL PASS" if ok else "SOME FAILED")
    sys.exit(0 if ok else 1)
