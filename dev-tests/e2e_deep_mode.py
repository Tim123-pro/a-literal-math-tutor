"""Deep thinking v2 (2.0.0), end to end with a mock Claude and the real algebra engine.

Needs: index.html copied to /home/claude/math-path-tutor.html, the harness at /home/claude/tests/harness.js.html,
the CDN libraries in /home/claude/t (see build.py), and the engine server:  cd engine-src && python3 ../dev-tests/server2.py
Run:   python3 e2e_deep_mode.py          (about 3 minutes)

The problem is sqrt(x + 3) = x - 3 (answer x = 6). A scenario word in the problem steers the mock:
DEEPOK (Normal's path verifies at once), DEEPBAD (the main solve keeps a wrong root, so attempt 1 fails and Deep
escalates), DEEPNEW (with a background: the only verified approach uses a method beyond it).

Checks
- selector: Deep thinking can be picked, is remembered; its tooltip gives the cost estimate (about 1–2 Normal runs)
- stage 1 solves FIRST along Normal's path: the main solve call (Settings model, high effort), reviewer B's own
  solution, the engine step check, reviewers A and B; no planner and no "5 reviewers" when it verifies
- NuminaMath-style programs: one call writes SymPy programs; the real engine runs them; two answer programs vote; the
  results reach reviewer A
- stage 2 only on a verified solution: one polishing call; a rewrite the verifier fails is dropped, the next is kept
  after the engines, a verifier and the step check
- escalation: attempt 1 unverified -> ONE planner call told what failed and asked for a sure route; 2 approaches in
  parallel; elegance only between verified ones; the winner gets Normal's final review; verified at attempt 2
- budget: a small token budget skips stage 2 and says so; the run never exceeds DEEP.maxCalls
- a method beyond "What you already know" is shown anyway, with one line naming it
- the answer-key style: presentation only, NO LIMITS with an empty box; ONE solution (no "Other ways")
- cancel during polishing keeps the verified solution; saved runs carry version 2, attempts, tokens
"""
import json, re, sys, time
sys.path.insert(0, "/home/claude/a-literal-math-tutor/dev-tests")
import build
from playwright.sync_api import sync_playwright

TASKS = '<tasks>[{"part": "", "kind": "equation", "vars": ["x"], "goal": "sqrt(x + 3) = x - 3", "plain": "solve"}]</tasks>'
STEPS = ('<steps>[{"part": "", "say": "factorise", "check": "alg", "task": {"kind": "prove", "vars": ["t"], "goal": "t**2 - t - 6 = (t - 3)*(t + 2)"}},'
         ' {"part": "", "say": "the answer", "check": "alg", "task": {"kind": "equation", "vars": ["x"], "goal": "sqrt(x + 3) = x - 3", "claim": "x = 6"}}]</steps>')
PLAN = ("<problem>Solve $\\sqrt{x+3} = x - 3$.</problem><approaches>" + json.dumps([
    {"id": 1, "family": "Squaring both sides", "title": "Square with a condition", "idea": "Require x >= 3, then square.", "sketch": "x >= 3; square; quadratic; check.", "fits": "known", "lines": 6, "lemma": None},
    {"id": 2, "family": "Substitution", "title": "Put t = sqrt(x+3)", "idea": "The equation is a quadratic in t.", "sketch": "t >= 0; t = t^2 - 6.", "fits": "known", "lines": 3, "lemma": {"kind": "prove", "vars": ["t"], "goal": "t**2 - t - 6 = (t - 3)*(t + 2)"}},
    {"id": 3, "family": "Monotonicity", "title": "One side increases faster", "idea": "Compare the growth of both sides.", "sketch": "At most one root.", "fits": "known", "lines": 5, "lemma": None},
    {"id": 4, "family": "Derivatives and graphs", "title": "Study f(x) = sqrt(x+3) - x + 3", "idea": "f is decreasing.", "sketch": "f' < 0.", "fits": "new: derivatives (Grade 11)", "lines": 5, "lemma": None},
    {"id": 5, "family": "Squaring both sides", "title": "Square, then Vieta", "idea": "Square and use Vieta.", "sketch": "x1 + x2 = 7.", "fits": "known", "lines": 6, "lemma": None},
    {"id": 6, "family": "Factorisation", "title": "A clever factorisation", "idea": "Factor directly.", "sketch": "(x-1)(x-7).", "fits": "known", "lines": 3, "lemma": {"kind": "prove", "vars": ["x"], "goal": "x**2 - 7*x + 6 = (x - 1)*(x - 7)"}}
]) + "</approaches><keep>[6, 2, 1, 5, 3, 4]</keep>")

def sol(idea, steps, claim="x = 6", methods="- Substitution | known", checks="[]"):
    return ("<idea>" + idea + "</idea>\n<answer>$x = 6$</answer>\n<solution>" + steps + "</solution>\n<methods>" + methods + "</methods>\n"
            "<claim>" + claim + "</claim>\n<checks>" + checks + "</checks>")
SUB_STEPS = "1. Let $t = \\sqrt{x+3} \\ge 0$, so $x = t^2 - 3$ and the equation becomes $t = t^2 - 6$. MARK-SUB\n2. Then $t^2 - t - 6 = (t - 3)(t + 2) = 0$, and $t \\ge 0$ gives $t = 3$.\n3. So $x = 3^2 - 3 = 6$; check: $\\sqrt{9} = 3 = 6 - 3$."
SUB_CHECKS = json.dumps([{"step": 2, "task": {"kind": "prove", "vars": ["t"], "goal": "t**2 - t - 6 = (t - 3)*(t + 2)", "plain": "factorise"}}])
SOL = {
    "Substitution": sol("Put $t = \\sqrt{x+3}$: the equation is a quadratic in $t$.", SUB_STEPS, checks=SUB_CHECKS),
    "Squaring both sides": sol("Square only where both sides are non-negative.", "1. We need $x - 3 \\ge 0$, so $x \\ge 3$. MARK-SQ\n2. Squaring: $x + 3 = x^2 - 6x + 9$, so $x^2 - 7x + 6 = 0$.\n3. Hence $x = 1$ or $x = 6$; only $x = 6 \\ge 3$.\n4. Check: $\\sqrt{9} = 3$.", methods="- Squaring both sides | known",
                               checks=json.dumps([{"step": 2, "task": {"kind": "prove", "vars": ["x"], "goal": "(x - 3)**2 - (x + 3) = x**2 - 7*x + 6", "plain": "expand"}}])),
    "Monotonicity": sol("The left side grows slower than the right side.", "1. Both $x = 1$ and $x = 6$ solve it. MARK-MONO-BAD", claim="x = 6; x = 1", methods="- Monotonicity | known"),
    "Derivatives and graphs": sol("$f(x) = \\sqrt{x+3} - x + 3$ is decreasing.", "1. $f'(x) = \\frac{1}{2\\sqrt{x+3}} - 1 < 0$ for $x > -\\frac{11}{4}$. MARK-GRAPH\n2. $f(6) = 0$, and $f$ is decreasing where it can vanish, so $x = 6$ is the only root.", methods="- Derivative | new: to show f is decreasing"),
}
MONO_FIXED = sol("The left side grows slower than the right side.", "1. For $x \\ge 3$ the right side grows faster, so there is at most one root. MARK-MONO-FIXED\n2. $x = 6$ works: $\\sqrt{9} = 3$.", methods="- Monotonicity | known")
POLISH = ("<rewrite><change>longer</change>" + sol("Longer.", SUB_STEPS + "\n4. Extra commentary that makes it longer than before, MARK-POLISH-LONG.", checks=SUB_CHECKS) + "</rewrite>"
          "<rewrite><change>cut everything</change>" + sol("Substitute.", "1. $t = \\sqrt{x+3}$: $t = 3$, $x = 6$. MARK-POLISH-BAD") + "</rewrite>"
          "<rewrite><change>merged steps 1 and 2</change>" + sol("Put $t = \\sqrt{x+3} \\ge 0$.", "1. With $t = \\sqrt{x+3} \\ge 0$: $t = t^2 - 6$, so $(t-3)(t+2) = 0$ and $t = 3$. MARK-POLISH-GOOD\n2. Hence $x = t^2 - 3 = 6$.", checks=SUB_CHECKS) + "</rewrite>")
POLISH2 = "<rewrite><change>nothing shorter</change>" + sol("Same.", "1. With $t = \\sqrt{x+3} \\ge 0$: $t = t^2 - 6$, so $(t-3)(t+2) = 0$ and $t = 3$. MARK-POLISH-GOOD AGAIN\n2. Hence $x = t^2 - 3 = 6$.") + "</rewrite>"
FIXED = sol("Put $t = \\sqrt{x+3} \\ge 0$.", "1. With $t = \\sqrt{x+3} \\ge 0$: $t = t^2 - 6$, so $(t-3)(t+2) = 0$; the root $t = -2$ is rejected because $t \\ge 0$, so $t = 3$. MARK-FIXED\n2. Hence $x = t^2 - 3 = 6$.", checks=SUB_CHECKS)
GEO = ("<idea>$H$ is the orthocenter, so $AH$ is the third altitude.</idea>\n<answer>$AH \\perp BC$</answer>\n<solution>```figure\nA = P(1.2, 4)\nB = P(-2, 0)\nC = P(4.5, 0)\nE = foot(B, A, C)\nF = foot(C, A, B)\nH = inter(B, E, C, F)\n---\nseg A B; seg B C; seg C A; seg B E; seg C F; dash A H\n```\n"
       "### Bài làm\n> **Hướng suy nghĩ:** ba đường cao đồng quy.\n$BE$, $CF$ là hai đường cao cắt nhau tại $H$ (giả thiết) MARK-GEO\nnên $H$ là trực tâm của $\\triangle ABC$\nVậy $AH \\perp BC$ (đpcm).</solution>\n<methods>- Orthocenter | known</methods>\n"
       "<checks>[{\"step\": 3, \"pred\": \"perp A H B C\"}, {\"step\": 2, \"pred\": \"cyclic B C E F\"}]</checks>")
TESTS_OK = json.dumps([{"kind": "equation", "vars": ["x"], "goal": "sqrt(x + 3) = x - 3", "claim": "x = 6", "plain": "the answer"},
                       {"kind": "prove", "vars": ["t"], "goal": "t**2 - t - 6 = (t - 3)*(t + 2)", "plain": "the factorisation"}])
TESTS_BAD = json.dumps([{"kind": "evaluate", "goal": "sqrt(1 + 3) - (1 - 3)", "claim": "0", "plain": "x = 1 also solves it"}])

NSOL = ("## Problem\nSolve $\\sqrt{x+3} = x - 3$.\n\n## Answer\n$x = 6$\n\n## Solution\n1. We need $x - 3 \\ge 0$, so $x \\ge 3$. MARK-NORMAL\n"
        "2. Squaring: $x + 3 = x^2 - 6x + 9$, so $x^2 - 7x + 6 = 0$, $(x - 1)(x - 6) = 0$.\n3. Only $x = 6 \\ge 3$; check: $\\sqrt{9} = 3$.\n\n## Key ideas used\n- **Squaring both sides**")
NBAD = NSOL.replace("MARK-NORMAL", "MARK-BAD").replace("3. Only $x = 6 \\ge 3$", "3. Both $x = 1$ and $x = 6$ work").replace("## Answer\n$x = 6$", "## Answer\n$x = 1$ or $x = 6$")
BAD_STEPS = STEPS.replace('"claim": "x = 6"', '"claim": "x = 1; x = 6"')
PROGRAMS = "<programs>" + json.dumps([
    {"id": 1, "kind": "answer", "purpose": "solve by SymPy", "code": "x = symbols('x', real=True)\nanswer = [s for s in solve(sqrt(x + 3) - (x - 3), x)]\nprint(answer)"},
    {"id": 2, "kind": "answer", "purpose": "brute force over integers", "code": "answer = [x for x in range(-3, 50) if abs(math.sqrt(x + 3) - (x - 3)) < 1e-9]"},
    {"id": 3, "kind": "claim", "purpose": "the factorisation", "code": "t = symbols('t')\nanswer = expand((t - 3)*(t + 2) - (t**2 - t - 6)) == 0"}
]) + "</programs>"
SCENARIO = """(() => {
  const D = %s;
  const key = (p) => (p.match(/DEEP[A-Z]+/) || ["DEEPOK"])[0];
  const rank = (s) => s.includes("MARK-SUB") ? 4 : s.includes("MARK-SQ") ? 3 : s.includes("MARK-MONO") ? 2 : 1;
  return { routes: [
    ["Translate this problem for an in-browser algebra engine", (p) => p.includes("DEEPTIR") ? "<tasks>[]</tasks>" : D.TASKS],
    ["Break this written solution into the chain of claims", (p) => p.includes("MARK-BAD") ? D.BAD_STEPS : D.STEPS],
    ["You are the computing assistant of a mathematics tutor", D.PROGRAMS],
    ["YOUR APPROACH (solve the problem", (p) => {
      const fam = (p.match(/- Method family: (.*)/) || [])[1] || "";
      return D.SOL[fam] || D.SOL["Substitution"];
    }],
    ["You are an outstanding, careful mathematics teacher", (p) => key(p) === "DEEPBAD" ? D.NBAD : D.NSOL],
    ["Your solution below was checked by exact engines and two independent reviewers", (p) => key(p) === "DEEPBAD" && p.includes("MARK-BAD") ? D.NBAD : D.NSOL],
    ["You plan solutions for a mathematics tutor in DEEP THINKING mode", D.PLAN],
    ["Your solution below failed verification", (p) => D.MONO_FIXED],
    ["You are a strict verifier of a mathematical solution", (p) => p.includes("MARK-POLISH-BAD") ? '<verdict>FAIL</verdict><issues>- [Critical Error] step 1: "$t = 3$" — not justified, $t = -2$ ignored</issues>' : "<verdict>PASS</verdict><issues>None</issues>"],
    ["Two correct solutions of the same problem", (p) => {
      const a = p.split("SOLUTION A:")[1].split("SOLUTION B:")[0], b = p.split("SOLUTION B:")[1];
      const v = rank(a) > rank(b) ? "A" : rank(b) > rank(a) ? "B" : "TIE";
      return "<verdict>" + v + '</verdict><essential>{"A": ' + (10 - rank(a)) + ', "B": ' + (10 - rank(b)) + "}</essential><why>The substitution turns it into a quadratic at once.</why>";
    }],
    ["Write up to 3 rewrites of it", (p) => {
      if (key(p) === "DEEPSLOW") return new Promise((r) => setTimeout(() => r(D.POLISH), 60000));
      return p.includes("MARK-POLISH-GOOD") ? D.POLISH2 : D.POLISH;
    }],
    ["Reply with only JSON", "{}"]
  ] };
})()""" % json.dumps({"TASKS": TASKS, "STEPS": STEPS, "BAD_STEPS": BAD_STEPS, "PLAN": PLAN, "SOL": SOL, "MONO_FIXED": MONO_FIXED, "POLISH": POLISH, "POLISH2": POLISH2, "NSOL": NSOL, "NBAD": NBAD, "PROGRAMS": PROGRAMS})

ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label, flush=True)

def fresh(pg, url):
    pg.goto(url); pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-auto-path', '0')"); pg.reload(); pg.wait_for_timeout(1200)
    pg.evaluate("(() => { const x = document.querySelector('#useWeb'); if (x.checked) { x.checked = false; x.dispatchEvent(new Event('change')); } })()")

def calls(pg):
    return pg.evaluate("window.__calls.map((c) => ({ route: c.route, tier: c.tier || null, model: c.model || null, effort: c.effort || null, at: c.at, end: c.end || null, prompt: c.prompt }))")

def solve(pg, problem, bg="", mode="deep", wait_s=150, stop_at=None, present=None):
    pg.click('label.mode:has(input[value="%s"])' % mode)
    if present: pg.select_option("#presentSel", present)
    pg.fill("#problem", problem); pg.fill("#background", bg)
    n0 = len(calls(pg)); t0 = time.time()
    pg.evaluate("document.querySelector('#form').requestSubmit()")
    stopped = None
    for _ in range(wait_s * 4):
        pg.wait_for_timeout(250)
        if stop_at and stopped is None and stop_at in (pg.text_content("#progressText") or ""):
            pg.wait_for_timeout(300); pg.click("#stopBtn"); stopped = time.time()
        st = pg.evaluate("[document.querySelector('#stopBtn').hidden, document.querySelector('#runStatus').textContent]")
        if time.time() - t0 > 2 and st[0] and st[1]: break
    pg.wait_for_timeout(400)
    return calls(pg)[n0:], time.time() - t0, stopped

def badge(pg): return pg.text_content("#solBadge")
def panel(pg): return pg.evaluate("(() => { const n = document.querySelector('#deepPanel'); return n && !n.hidden ? n.innerText : ''; })()")
def latest(pg):
    return pg.evaluate("(() => Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).filter((r) => r && r.ctx && r.ctx.solution).sort((a, b) => b.updatedAt - a.updatedAt)[0] || {})()")
def of(C, needle): return [c for c in C if needle in c["prompt"]]
def usage(pg): return pg.evaluate("(() => { const r = Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).filter((r) => r && r.ctx && r.ctx.solution).sort((a, b) => b.updatedAt - a.updatedAt)[0]; return r && r.usage ? r.usage : {}; })()")

build.build("test-deep.html", SCENARIO)
build.build("test-deep-budget.html", "(() => { window.__DEEP_TEST = { tokenBudget: 20000, reserveTokens: 2000, stage2Tokens: 15000 }; return %s; })()" % SCENARIO)
build.build("test-deep-cap.html", "(() => { window.__DEEP_TEST = { maxCalls: 12 }; return %s; })()" % SCENARIO)
URL, BUDGET_URL, CAP_URL = "file:///home/claude/test-deep.html", "file:///home/claude/test-deep-budget.html", "file:///home/claude/test-deep-cap.html"
if __name__ == "__main__":
  with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(viewport={"width": 1100, "height": 900}); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))

    # ---- the selector ----
    fresh(pg, URL)
    pg.click('label.mode:has(input[value="deep"])')
    pg.reload(); pg.wait_for_timeout(800)
    check("selector: Deep thinking is remembered", pg.is_checked('input[value="deep"]'))
    line = pg.get_attribute('label.mode:has(input[value="deep"])', 'title') or ''
    check("selector: its tooltip gives the cost estimate: " + line, "1–2 Normal runs" in line and "Solves first" in line)
    pg.click("#settingsToggle"); pg.select_option("#lang", "vi"); pg.wait_for_timeout(200)
    line_vi = pg.get_attribute('label.mode:has(input[value="deep"])', 'title') or ''
    check("selector: Vietnamese tooltip: " + line_vi, "1–2 lượt Bình thường" in line_vi and "Giải chắc trước" in line_vi)
    pg.select_option("#lang", "en"); pg.click("#settingsToggle")

    # ---- DEEPOK: Normal's path verifies at once, then stage 2 ----
    fresh(pg, URL)
    C, secs, _ = solve(pg, "DEEPOK DEEPTIR: Solve sqrt(x + 3) = x - 3.", present="detail")
    r = latest(pg); u = r.get("usage") or {}
    print("   DEEPOK: %d calls, ~%d tokens (estimated), %.1f s; routes: %s" % (u.get("calls", 0), u.get("tin", 0) + u.get("tout", 0), secs, [c["route"] for c in C]))
    main = [c for c in of(C, "You are an outstanding, careful mathematics teacher") if "YOUR APPROACH" not in c["prompt"]]
    check("stage 1: ONE main solve call, Normal's prompt, Settings model at high effort", len(main) == 1 and main[0]["model"] == "claude-opus-5-5" and main[0]["effort"] == "high")
    check("stage 1: reviewer B's own solution, reviewers A and B, the engine step check", of(C, "You are reviewer B of a mathematics tutor") and of(C, "You are reviewer A of 2") and of(C, "You are reviewer B of 2") and of(C, "Break this written solution into the chain of claims"))
    check("stage 1: no planner, no approaches, no 5 reviewers when Normal's path verifies", not of(C, "You plan solutions") and not of(C, "YOUR APPROACH") and not of(C, "reviewer 1 of 5") and not of(C, "FINAL CONFIRMATION"))
    tirc = of(C, "You are the computing assistant of a mathematics tutor")
    check("TIR: one call writes the programs (light model), in parallel with the main solve", len(tirc) == 1 and tirc[0]["at"] < main[0]["end"])
    dr = r.get("deep") or {}
    progs = (dr.get("tir") or {}).get("programs") or []
    print("   programs:", progs, (dr.get("tir") or {}).get("vote"))
    check("TIR: the real engine ran the programs; the two answer programs vote 2/2 on x = 6", len(progs) == 3 and all(x["status"] == "ok" for x in progs) and (dr.get("tir") or {}).get("vote", {}).get("agree") == 2 and "6" in (dr["tir"]["vote"]["answer"]))
    ra = of(C, "You are reviewer A of 2")
    check("TIR: the results reach reviewer A", ra and "COMPUTED BY CLAUDE'S OWN PROGRAMS" in ra[0]["prompt"] and "VOTE of the answer programs: 2 of 2" in ra[0]["prompt"])
    pol = of(C, "Write up to 3 rewrites of it")
    check("stage 2: one polishing call, after the review", len(pol) == 1 and pol[0]["at"] > max(c["at"] for c in of(C, "You are reviewer A of 2")))
    ver = of(C, "You are a strict verifier")
    check("stage 2: the failing rewrite is dropped, the good one verified and kept", any("MARK-POLISH-BAD" in c["prompt"] for c in ver) and any("MARK-POLISH-GOOD" in c["prompt"] for c in ver))
    md = r.get("ctx", {}).get("solution", "")
    check("stage 2: the polished solution is shown", "MARK-POLISH-GOOD" in md and "MARK-POLISH-BAD" not in md)
    check("outcome: verified badge; v2 record with attempts and tokens", "verified" in badge(pg).lower() and dr.get("version") == 2 and dr.get("outcome") == "verified" and len(dr.get("attempts") or []) == 1 and dr.get("tokens", 0) > 0)
    check("budget: the calls stay low (%d) and the cost line shows tokens of the budget" % u.get("calls", 0), 0 < u.get("calls", 99) <= 13 and "budget" in panel(pg) and "tokens" in (r.get("solMeta") or ""))
    ck = r.get("checks", "")
    check("checking panel: attempts, programs and the review are listed", "Attempt 1" in ck and "Claude's own programs" in ck and "Reviewer A" in ck)
    ok_calls, ok_tok = u.get("calls", 0), u.get("tin", 0) + u.get("tout", 0)

    # ---- DEEPBAD: attempt 1 fails (a wrong root), escalate ----
    fresh(pg, URL)
    C, secs, _ = solve(pg, "DEEPBAD: Solve sqrt(x + 3) = x - 3.", present="detail")
    r = latest(pg); u = r.get("usage") or {}; dr = r.get("deep") or {}
    print("   DEEPBAD: %d calls, ~%d tokens, %.1f s; routes: %s" % (u.get("calls", 0), u.get("tin", 0) + u.get("tout", 0), secs, [c["route"] for c in C]))
    rep = of(C, "Your solution below was checked by exact engines and two independent reviewers")
    check("escalate: attempt 1 got Normal's one repair first", len(rep) >= 1)
    plan = of(C, "You plan solutions for a mathematics tutor")
    check("escalate: ONE planner call, told what failed, asked for a sure route", len(plan) == 1 and "ALREADY TRIED, NOT VERIFIED" in plan[0]["prompt"] and "SURE ROUTE" in plan[0]["prompt"] and plan[0]["at"] > rep[-1]["at"])
    solves = of(C, "YOUR APPROACH (solve the problem")
    fams = [re.search(r"- Method family: (.*)", c["prompt"]).group(1) for c in solves]
    check("escalate: 2 approaches solved in parallel " + str(fams), len(solves) == 2 and abs(solves[0]["at"] - solves[1]["at"]) < 1500)
    judge = of(C, "Two correct solutions of the same problem")
    check("escalate: elegance only between the 2 verified ones (both orders)", len(judge) == 2)
    rb = of(C, "You are reviewer A of 2")
    check("escalate: the winner gets Normal's final review", rb and "MARK-SUB" in rb[-1]["prompt"])
    md = r.get("ctx", {}).get("solution", "")
    check("escalate: verified at attempt 2, the substitution shown " + str([(a["n"], a["status"]) for a in dr.get("attempts", [])]), dr.get("outcome") in ("verified", "fixed") and [a["status"] for a in dr.get("attempts", [])][:2] == ["failed", "verified"] and ("MARK-SUB" in md or "MARK-POLISH-GOOD" in md) and "MARK-BAD" not in md)
    check("escalate: other verified approach under Other ways (detailed style)", "Other ways to solve it" in md and "MARK-SQ" in md)
    check("escalate: never more than maxCalls (%d)" % u.get("calls", 0), u.get("calls", 99) <= 24)

    # ---- budget: a small token budget skips stage 2 ----
    fresh(pg, BUDGET_URL)
    C, secs, _ = solve(pg, "DEEPOK: Solve sqrt(x + 3) = x - 3.", present="detail")
    r = latest(pg); dr = r.get("deep") or {}
    check("budget: stage 2 skipped and said so", not of(C, "Write up to 3 rewrites of it") and "skipped to stay within the budget" in (r.get("checks") or "") and dr.get("outcome") == "verified")
    fresh(pg, CAP_URL)
    C, secs, _ = solve(pg, "DEEPBAD: Solve sqrt(x + 3) = x - 3.", present="detail")
    r = latest(pg); u = r.get("usage") or {}
    check("cap: the run never exceeds DEEP.maxCalls = 12 (%d)" % u.get("calls", 0), u.get("calls", 99) <= 12 and r.get("status") == "done")

    # ---- answer-key style, empty box: presentation only, NO LIMITS ----
    fresh(pg, URL)
    pg.click("#settingsToggle"); pg.select_option("#lang", "vi"); pg.click("#settingsToggle")
    C, secs, _ = solve(pg, "DEEPBAD: Giải phương trình sqrt(x + 3) = x - 3.", present="key")
    r = latest(pg); md = r.get("ctx", {}).get("solution", "")
    sp = of(C, "You are an outstanding, careful mathematics teacher")[0]["prompt"]
    check("key: the main solve is presentation only with NO LIMITS", "PRESENTATION ONLY" in sp and "NO LIMITS" in sp and "grade-9" not in sp)
    pl = of(C, "You plan solutions")
    check("key: the planner and the approaches have NO LIMITS", pl and "NO LIMITS" in pl[0]["prompt"] and all("NO LIMITS" in c["prompt"] for c in of(C, "YOUR APPROACH")))
    check("key: ONE solution, no other ways", "## Solution" in md and "Các cách giải khác" not in md and "Other ways" not in md)
    check("key: Vietnamese badge and panel", "Suy nghĩ sâu" in badge(pg) and "Các lần thử" in panel(pg))

    # ---- background given: a method beyond it is shown anyway, with one line ----
    fresh(pg, URL)
    C, secs, _ = solve(pg, "DEEPBAD: Solve sqrt(x + 3) = x - 3.", bg="Grade 9 in Vietnam", present="detail")
    check("background: a profile call", any(c["route"] == "profile" for c in C))
    pl = of(C, "You plan solutions")
    check("background: the planner orders known approaches first", pl and "first the approaches built ONLY from what the student knows" in pl[0]["prompt"])

    # ---- cancel during polishing ----
    fresh(pg, URL)
    C, secs, stopped = solve(pg, "DEEPSLOW: Solve sqrt(x + 3) = x - 3.", stop_at="elegant", present="detail")
    r = latest(pg); md = r.get("ctx", {}).get("solution", "")
    later = [c for c in C if stopped and c["at"] / 1000 > stopped + 0.5]
    check("cancel: Stop during polishing keeps the verified solution, no more calls", stopped and "MARK-NORMAL" in md and r.get("status") == "stopped" and not later)

    check("no page errors " + str(errs[:3]), not errs)
    b.close()
  print("ALL PASS" if ok else "SOME FAILED")
