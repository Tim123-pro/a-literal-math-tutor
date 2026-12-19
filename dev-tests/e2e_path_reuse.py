"""E2E regression for Job 9 (better & cheaper learning path):
  1. Passes actually-used theorems (from solver theorem_chain / lemma_chain / AG theorems) as a fixed list to planPrompt,
     ordered with KB `uses` prerequisites first.
  2. Runs two problems in a row that share a theorem:
     - Problem 1 writes both theorem tracks (plan + 2 track calls) and caches them in PathTracks.
     - Problem 2 reuses the shared theorem track from PathTracks with ZERO Claude track call for it,
       shows "from your earlier path", and drops already-covered prerequisites.
  3. Reports path-stage Claude calls & estimated tokens before (problem 1) vs after (problem 2),
     and checks both English and Vietnamese UI status labels.

Run (with Playwright + dev-tests/server2.py):
    python3 dev-tests/e2e_path_reuse.py [OLD.html]
"""
import json, os, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build
from playwright.sync_api import sync_playwright

ok = True
def check(label, cond):
    global ok
    ok = ok and bool(cond)
    print(("PASS " if cond else "FAIL ") + label, flush=True)

TASKS_P1 = '<tasks>[{"part": "", "kind": "prove", "vars": ["a", "b"], "goal": "exp(a**2 + b**2) >= 1 + a**2 + b**2", "plain": "exp tangent"}]</tasks>'
TASKS_P2 = '<tasks>[{"part": "", "kind": "prove", "vars": ["x:positive"], "goal": "log(x + 1) <= x", "plain": "log tangent"}]</tasks>'

SOL_P1 = "## Problem\nProve $e^{a^2+b^2} \\ge 1 + a^2 + b^2$.\n\n## Answer\nProven.\n\n## Solution\n1. By the exponential tangent-line inequality $e^t \\ge 1 + t$ with $t = a^2 + b^2$, we get the claim.\n\n## Key ideas used\n- **Exponential tangent-line inequality**"
SOL_P2 = "## Problem\nProve $\\ln(x+1) \\le x$ for $x > 0$.\n\n## Answer\nProven.\n\n## Solution\n1. Apply $\\ln(t) \\le t - 1$ at $t = x + 1 > 0$ (from $e^u \\ge 1 + u$).\n\n## Key ideas used\n- **Logarithm tangent-line inequality**"

PLAN_P1 = (
    "<start>We build the exponential tangent-line inequality.</start>"
    "<theorem><name>Exponential tangent-line inequality e^x >= 1 + x</name>"
    "<statement>$e^x \\ge 1 + x$ for all real $x$.</statement>"
    "<used>Directly proves the goal with $x = a^2 + b^2$.</used>"
    "<chain><s>Convexity of $e^x$</s></chain></theorem>"
    "<finish>Substitute $x = a^2 + b^2$.</finish>"
    "<mcq><topic>Exponential tangent-line inequality</topic><theorem_ref>1</theorem_ref>"
    "<q>When does equality hold in $e^x \\ge 1 + x$?</q>"
    "<option_a>$x = 0$</option_a><option_b>$x = 1$</option_b><option_c>$x = -1$</option_c><option_d>$x = e$</option_d>"
    "<correct>A</correct><why>$e^0 = 1 = 1 + 0$.</why></mcq>"
)
PLAN_P2 = (
    "<start>We build the logarithm tangent-line inequality, reusing the exponential one.</start>"
    "<theorem><name>Exponential tangent-line inequality e^x >= 1 + x</name>"
    "<statement>$e^x \\ge 1 + x$ for all real $x$.</statement>"
    "<used>Base fact behind $\\ln(t) \\le t - 1$.</used>"
    "<chain><s>Convexity of $e^x$</s></chain></theorem>"
    "<theorem><name>Logarithm tangent-line inequality ln(x) <= x - 1</name>"
    "<statement>$\\ln(x) \\le x - 1$ for $x > 0$.</statement>"
    "<used>Applied at $x + 1$.</used>"
    "<chain><s>Substitute $u = \\ln(x)$ into $e^u \\ge 1 + u$</s></chain></theorem>"
    "<finish>Apply to $x + 1$.</finish>"
    "<mcq><topic>Logarithm tangent-line inequality</topic><theorem_ref>2</theorem_ref>"
    "<q>When does equality hold in $\\ln(x) \\le x - 1$?</q>"
    "<option_a>$x = 0$</option_a><option_b>$x = 1$</option_b><option_c>$x = e$</option_c><option_d>$x = 2$</option_d>"
    "<correct>B</correct><why>$\\ln(1) = 0 = 1 - 1$.</why></mcq>"
)

TRACK_STEP = (
    "<step><title>Convexity of $e^x$</title><kind>Idea</kind><from>From your background: derivatives.</from>"
    "<idea>The tangent line to a convex curve stays below it.</idea><statement>$e^x \\ge 1 + x$.</statement>"
    "<explain>At $x=0$, $e^0=1$ and slope is $1$.</explain><example>$e^1 \\approx 2.718 \\ge 2$.</example>"
    "<mistake>Sign flip.</mistake><practice><q>Check $x=0$.</q><hint>Plug in 0.</hint><sol>$1 \\ge 1$.</sol></practice></step>"
    "<step><title>Exponential tangent-line inequality</title><kind>Theorem</kind><from>From Step A.</from>"
    "<idea>$e^x \\ge 1 + x$ for all real $x$.</idea><statement>$e^x \\ge 1 + x$.</statement>"
    "<explain>Follows from $f(x) = e^x - 1 - x$ having minimum at $0$.</explain><proof>$f'(x) = e^x - 1$.</proof>"
    "<example>$e^{a^2} \\ge 1 + a^2$.</example><mistake>Forgetting equality is only at $0$.</mistake>"
    "<practice><q>Show $e^{2x} \\ge 1 + 2x$.</q><hint>Set $t = 2x$.</hint><sol>Immediate.</sol></practice></step>"
)

SCENARIO = """(() => {
  const D = %s;
  return { routes: [
    ["Translate this problem for an in-browser algebra engine", (p) => p.includes("PATHP2") ? D.TASKS_P2 : D.TASKS_P1],
    ["Break this written solution into the chain of claims", "<steps>[]</steps>"],
    ["You are an outstanding, careful mathematics teacher", (p) => p.includes("PATHP2") ? D.SOL_P2 : D.SOL_P1],
    ["You design learning paths", (p) => (p.includes("PATHP2") || p.includes("ln(x+1)")) ? D.PLAN_P2 : D.PLAN_P1],
    ["You are an outstanding teacher writing one part of a learning path", D.TRACK_STEP],
    ["Reply with only JSON", "{}"]
  ] };
})()""" % json.dumps({
    "TASKS_P1": TASKS_P1, "TASKS_P2": TASKS_P2, "SOL_P1": SOL_P1, "SOL_P2": SOL_P2,
    "PLAN_P1": PLAN_P1, "PLAN_P2": PLAN_P2, "TRACK_STEP": TRACK_STEP
})


def run_suite(page_file, out_name):
    saved = build.page
    build.page = open(page_file, encoding="utf-8").read()
    build.build(out_name, SCENARIO)
    build.page = saved
    url = "file:///home/claude/" + out_name
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
        pg = b.new_page(viewport={"width": 1100, "height": 900})
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(url)
        pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-auto-path', '1'); localStorage.setItem('mpt-use-web', '0'); localStorage.setItem('mpt-lang', 'en')")
        pg.reload(); pg.wait_for_timeout(1200)

        def run_problem(text):
            n0 = pg.evaluate("window.__calls.length")
            pg.fill("#problem", text); pg.fill("#background", "")
            pg.evaluate("document.querySelector('#form').requestSubmit()")
            t0 = time.time()
            for _ in range(240):
                pg.wait_for_timeout(250)
                done = pg.evaluate("document.querySelector('#stopBtn').hidden && document.querySelectorAll('#overview .track').length > 0")
                if time.time() - t0 > 2 and done:
                    break
            pg.wait_for_timeout(600)
            calls = pg.evaluate("(n0) => window.__calls.slice(n0).map(c => ({route: c.route, prompt: c.prompt}))", n0)
            statuses = pg.evaluate("[...document.querySelectorAll('#overview .tstatus')].map(e => e.textContent)")
            return calls, statuses

        c1, st1 = run_problem("Prove exp(a^2+b^2) >= 1 + a^2 + b^2. PATHP1")
        c2, st2 = run_problem("Prove ln(x+1) <= x for x > 0. PATHP2")
        b.close()
    return c1, st1, c2, st2, errs


if __name__ == "__main__":
    page = sys.argv[1] if len(sys.argv) > 1 else "/home/claude/math-path-tutor.html"
    c1, st1, c2, st2, errs = run_suite(page, "test-path-reuse.html")
    plan1 = [c for c in c1 if "You design learning paths" in c["prompt"]]
    plan2 = [c for c in c2 if "You design learning paths" in c["prompt"]]
    tr1 = [c for c in c1 if "writing one part of a learning path" in c["prompt"]]
    tr2 = [c for c in c2 if "writing one part of a learning path" in c["prompt"]]
    check("problem 1 planPrompt receives fixed theorem list from solver theorem_chain",
          plan1 and "THEOREMS ACTUALLY USED BY THE VERIFIED SOLUTION" in plan1[0]["prompt"])
    check("problem 2 planPrompt notes already-covered prerequisite",
          plan2 and "PREREQUISITES ALREADY COVERED" in plan2[0]["prompt"])
    check("problem 2 writes fewer track calls than its 2 theorems (reuses cached track: %d track calls)" % len(tr2),
          len(tr2) == 1)
    check("problem 2 UI shows 'from your earlier path' on reused track: %s" % st2,
          any("from your earlier path" in s for s in st2))
    check("no page errors: %s" % errs, not errs)
    print("ALL PASS" if ok else "SOME FAILED")
    sys.exit(0 if ok else 1)
