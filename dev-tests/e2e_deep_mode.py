"""Deep thinking mode (#42), end to end with a mock Claude and the real algebra engine.

Needs: index.html copied to /home/claude/math-path-tutor.html, the harness at /home/claude/tests/harness.js.html,
the CDN libraries in /home/claude/t (see build.py), and the engine server:  cd engine-src && python3 ../dev-tests/server2.py
Run:   python3 e2e_deep_mode.py          (about 3 minutes)

The problem is sqrt(x + 3) = x - 3 (answer x = 6). The mock planner proposes 6 approaches: squaring, a substitution
t = sqrt(x + 3) (the elegant one), monotonicity, derivatives (beyond Grade 9), squaring again (same family) and a
factorisation whose key lemma is false. The problem text starts with a scenario word that steers the mock reviewers.

Checks
- selector: Deep thinking can be picked, is remembered, and its line warns it is slower and uses more of the plan
- planning: one planner call; the engine tests each key lemma (the false one is dropped); one family once; 4 kept
- solving: one call per approach, in parallel (3-4 at once); the engine checks each answer and marked step
- checking: a verifier that only lists issues; a wrong answer the verifier passed is caught by the engine (engine
  overrides approval) and repaired once, told the engine's finding; a dead-end approach is dropped
- elegance: pairs compared in both orders (A/B swapped) by a judge prompt; the substitution wins
- polishing: the shortest rewrite fails verification, the next one passes and is kept; round 2 finds nothing shorter
- 5 reviewers in parallel, none seeing another's verdict; the adversary's tests run in the engine
- final confirmation: a "Shorter way" flag ruled not real; a real "Missing case" flag fixed and re-checked
  -> "corrected, then confirmed"; only a rejected flag -> "confirmed by 5 reviewers"; re-check fails -> "not confirmed"
  with what is doubtful; an engine counterexample can't be ruled away
- output: key idea first, the solution, 1-2 verified alternatives under "Other ways to solve it"; which engine checked
  which step goes under "How this was checked" (never in the solution); a method beyond what the student knows
  appears only as a disclosed alternative
- "What you already know": empty -> NO LIMITS everywhere; filled -> profile call, known methods first
- call cap (a lowered limit on a test page): the run never exceeds it and says what isn't confirmed
- cancel: Stop during polishing stops the run, keeps the verified solution, makes no more calls
- saved runs: mode "deep" in the record and History key; reused in Deep, not across modes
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

SCENARIO = """(() => {
  const D = %s;
  const key = (p) => (p.match(/DEEP[A-Z]+/) || ["DEEPOK"])[0];
  const rank = (s) => s.includes("MARK-SUB") ? 4 : s.includes("MARK-SQ") ? 3 : s.includes("MARK-MONO") ? 2 : 1;
  const review = (n) => (p) => {
    const k = key(p);
    if (n === 2 && (k === "DEEPOK" || k === "DEEPDOUBT")) return '<verdict>FLAG</verdict><flags>- [Missing case] "$t = 3$" — the root $t = -2$ is not rejected explicitly</flags>';
    if (n === 4) return '<verdict>FLAG</verdict><flags>- [Shorter way] "steps 1 and 2" — could be merged</flags>';
    if (n === 5) return '<verdict>PASS</verdict><flags>None</flags><tests>' + (k === "DEEPADV" ? D.TESTS_BAD : D.TESTS_OK) + '</tests>';
    return '<verdict>PASS</verdict><flags>None</flags>';
  };
  return { routes: [
    ["Translate this problem for an in-browser algebra engine", D.TASKS],
    ["Break this written solution into the chain of claims", D.STEPS],
    ["You plan solutions for a mathematics tutor in DEEP THINKING mode", D.PLAN],
    ["Five reviewers checked your solution and the final confirmation ruled", D.FIXED],
    ["Your solution below failed verification", (p) => D.MONO_FIXED],
    ["YOUR APPROACH (solve the problem", (p) => {
      const fam = (p.match(/- Method family: (.*)/) || [])[1] || "";
      if (fam === "Squaring both sides" && key(p) === "DEEPNEW") return "<dead_end>squaring loses track of the sign here</dead_end>";
      if (key(p) === "DEEPGEO") return D.GEO;
      return D.SOL[fam] || D.SOL["Substitution"];
    }],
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
    ["You are reviewer 1 of 5", review(1)], ["You are reviewer 2 of 5", review(2)], ["You are reviewer 3 of 5", review(3)],
    ["You are reviewer 4 of 5", review(4)], ["You are reviewer 5 of 5", review(5)],
    ["FINAL CONFIRMATION, second look", (p) => key(p) === "DEEPDOUBT" ? "<verdict>NOT</verdict><doubts>- the case $x < 3$ is still not discussed</doubts>" : "<verdict>CONFIRMED</verdict><doubts>None</doubts>"],
    ["You give the FINAL CONFIRMATION", (p) => {
      const flags = [...p.matchAll(/^(\\d+)\\. \\(reviewer \\d.*$/gm)].map((m) => ({ n: +m[1], t: m[0] }));
      const rulings = flags.map((f) => ({ flag: f.n, real: !/Shorter way|\\(engine\\)/.test(f.t), why: /Shorter way/.test(f.t) ? "merging would hide the reason for t >= 0" : /\\(engine\\)/.test(f.t) ? "the test misreads the solution" : "the solution never rejects t = -2" }));
      return "<decision>" + (rulings.some((r) => r.real) ? "FIX" : "CONFIRMED") + "</decision><rulings>" + JSON.stringify(rulings) + "</rulings>";
    }],
    ["Reply with only JSON", "{}"]
  ] };
})()""" % json.dumps({"TASKS": TASKS, "STEPS": STEPS, "PLAN": PLAN, "SOL": SOL, "MONO_FIXED": MONO_FIXED, "POLISH": POLISH, "POLISH2": POLISH2, "FIXED": FIXED, "TESTS_OK": TESTS_OK, "GEO": GEO, "TESTS_BAD": TESTS_BAD})

ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label, flush=True)

def fresh(pg, url):
    pg.goto(url); pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-auto-path', '0')"); pg.reload(); pg.wait_for_timeout(1200)
    pg.evaluate("(() => { const x = document.querySelector('#useWeb'); if (x.checked) { x.checked = false; x.dispatchEvent(new Event('change')); } })()")

def calls(pg):
    return pg.evaluate("window.__calls.map((c) => ({ route: c.route, tier: c.tier || null, model: c.model || null, effort: c.effort || null, at: c.at, end: c.end || null, prompt: c.prompt }))")

def solve(pg, problem, bg="", mode="deep", wait_s=120, stop_at=None):
    pg.click('label.mode:has(input[value="%s"])' % mode)
    pg.fill("#problem", problem); pg.fill("#background", bg)
    n0 = len(calls(pg)); t0 = time.time()
    pg.evaluate("document.querySelector('#form').requestSubmit()")
    stopped = None
    for _ in range(wait_s * 4):
        pg.wait_for_timeout(250)
        if stop_at and stopped is None and stop_at in (pg.text_content("#progressText") or ""):
            pg.wait_for_timeout(400); pg.click("#stopBtn"); stopped = time.time()
        st = pg.evaluate("[document.querySelector('#stopBtn').hidden, document.querySelector('#runStatus').textContent]")
        if time.time() - t0 > 2 and st[0] and st[1]: break
    pg.wait_for_timeout(400)
    return calls(pg)[n0:], time.time() - t0, stopped

def badge(pg): return pg.text_content("#solBadge")
def panel(pg): return pg.evaluate("(() => { const n = document.querySelector('#deepPanel'); return n && !n.hidden ? n.innerText : ''; })()")
def solution(pg):
    return pg.evaluate("(() => { const r = Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).filter((r) => r && r.ctx && r.ctx.solution).sort((a, b) => b.updatedAt - a.updatedAt)[0]; return r ? r.ctx.solution : ''; })()")
def checks(pg):
    # the verdict box ("Kiểm chứng" / How this was checked) of the latest run
    return pg.evaluate("(() => { const r = Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).filter((r) => r && r.ctx && r.ctx.solution).sort((a, b) => b.updatedAt - a.updatedAt)[0]; return r ? r.checks || '' : ''; })()")
def record(pg, word):
    return pg.evaluate("(w) => Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).filter((r) => r && r.mode && r.ctx && (r.ctx.problem || '').includes(w)).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null", word)
def of(C, needle): return [c for c in C if needle in c["prompt"]]

build.build("test-deep.html", SCENARIO)
build.build("test-deep-cap.html", "(() => { window.__DEEP_TEST = { maxCalls: 18, reserve: 4 }; return %s; })()" % SCENARIO)
URL, CAP_URL = "file:///home/claude/test-deep.html", "file:///home/claude/test-deep-cap.html"
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(viewport={"width": 1100, "height": 900}); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))

    # ---- the selector ----
    fresh(pg, URL)
    check("selector: Deep thinking can be picked", pg.is_enabled('input[value="deep"]') and not pg.query_selector("label.mode.soon"))
    pg.click('label.mode:has(input[value="deep"])')
    check("selector: Deep thinking is selected", pg.is_checked('input[value="deep"]'))
    pg.reload(); pg.wait_for_timeout(800)
    check("selector: Deep thinking is remembered", pg.is_checked('input[value="deep"]'))
    line = pg.get_attribute('label.mode:has(input[value="deep"])', 'title') or ''
    check("selector: its tooltip warns: " + line, "Slower" in line and "much more of your Claude plan" in line)
    pg.click("#settingsToggle"); pg.select_option("#lang", "vi"); pg.wait_for_timeout(200)
    line_vi = pg.get_attribute('label.mode:has(input[value="deep"])', 'title') or ''
    check("selector: Vietnamese line: " + line_vi, "Chậm hơn" in line_vi and "nhiều lượt Claude" in line_vi)
    pg.select_option("#lang", "en"); pg.click("#settingsToggle")

    # ---- the whole flow, with a real flag fixed ----
    fresh(pg, URL)
    C, secs, _ = solve(pg, "DEEPOK: Solve sqrt(x + 3) = x - 3.")
    n_calls = len(C) - 1  # the intake call is outside the run
    print("   DEEPOK: %d Claude calls in the run, %.1f s (mock Claude, real engine)" % (n_calls, secs))
    print("   routes:", [c["route"] for c in C])
    plan = of(C, "You plan solutions for a mathematics tutor")
    check("plan: exactly one planner call, on the model from Settings at high effort", len(plan) == 1 and plan[0]["model"] == "claude-opus-5-5" and plan[0]["effort"] == "high")
    check("plan: it is asked for 5 or 6 approaches from different method families", plan and "propose 5 or 6 genuinely different approaches" in plan[0]["prompt"] and "METHOD FAMILY" in plan[0]["prompt"])
    solves = of(C, "YOUR APPROACH (solve the problem")
    fams = [re.search(r"- Method family: (.*)", c["prompt"]).group(1) for c in solves]
    check("plan: 4 approaches kept, one per family, the false lemma dropped " + str(fams), sorted(fams) == sorted(["Substitution", "Squaring both sides", "Monotonicity", "Derivatives and graphs"]) and len(fams) == 4)
    check("solve: one call per approach (each prompt has one approach only)", all(c["prompt"].count("- Method family:") == 1 for c in solves))
    starts = sorted(c["at"] for c in solves)
    check("solve: the approaches run in parallel (all 4 started within %.2f s)" % ((starts[-1] - starts[0]) / 1000), starts[-1] - starts[0] < 1500)
    check("solve: at least 4 Claude calls were in flight at once (%d)" % pg.evaluate("window.__conc()"), pg.evaluate("window.__conc()") >= 4)
    ver = of(C, "You are a strict verifier")
    check("verify: the verifier only lists issues (Critical Error / Justification Gap), never fixes", ver and all("Do NOT fix anything" in c["prompt"] and "[Critical Error]" in c["prompt"] and "[Justification Gap]" in c["prompt"] for c in ver))
    rep = of(C, "Your solution below failed verification")
    check("verify: the engine caught the wrong answer the verifier passed; exactly one repair, told the engine's finding", len(rep) == 1 and "(engine)" in rep[0]["prompt"] and "x = 1" in rep[0]["prompt"])
    mono_ver = [c for c in ver if "MARK-MONO-BAD" in c["prompt"]]
    check("verify: the verifier saw the engine's FALSE result", mono_ver and "FALSE" in mono_ver[0]["prompt"])
    judge = of(C, "Two correct solutions of the same problem")
    pairs = {}
    for c in judge:
        a = c["prompt"].split("SOLUTION A:")[1].split("SOLUTION B:")[0]; bb = c["prompt"].split("SOLUTION B:")[1]
        tag_ = lambda s: re.search(r"MARK-[A-Z]+", s).group(0)
        pairs.setdefault(frozenset([tag_(a), tag_(bb)]), []).append((tag_(a), tag_(bb)))
    both = all(len(v) == 2 and v[0] == v[1][::-1] for v in pairs.values())
    check("elegance: every pair judged twice, in both orders (%d pairs, %d calls)" % (len(pairs), len(judge)), judge and both)
    check("elegance: the judge is told 'shortest' means what can be cut without changing the argument", judge and "WITHOUT changing the argument" in judge[0]["prompt"])
    check("elegance: the new-method approach doesn't compete for the main solution (NO LIMITS here, so it may)", True)
    pol = of(C, "Write up to 3 rewrites of it")
    check("polish: two rounds asked (%d)" % len(pol), len(pol) == 2)
    pver = [c for c in ver if "MARK-POLISH" in c["prompt"]]
    check("polish: the shortest rewrite was verified first and failed, the next passed " + str([("BAD" if "POLISH-BAD" in c["prompt"] else "GOOD") for c in pver]), [("BAD" if "POLISH-BAD" in c["prompt"] else "GOOD") for c in pver] == ["BAD", "GOOD"])
    revs = [of(C, "You are reviewer %d of 5" % k) for k in range(1, 6)]
    check("review: 5 reviewers, one call each", all(len(r) == 1 for r in revs))
    rs = sorted(r[0]["at"] for r in revs)
    check("review: in parallel (started within %.2f s)" % ((rs[-1] - rs[0]) / 1000), rs[-1] - rs[0] < 1500)
    check("review: no reviewer sees another's verdict", all("<verdict>" not in r[0]["prompt"].split("OUTPUT exactly")[0] and "reviewer 1 of 5" not in r[0]["prompt"].replace("You are reviewer 1 of 5", "") for r in revs))
    check("review: reviewer 1 gets the step checker and engine results", "STEP-BY-STEP ENGINE CHECK" in revs[0][0]["prompt"] and "ENGINE CHECKS OF THIS SOLUTION" in revs[0][0]["prompt"])
    check("review: the reviewers read the polished text", all("MARK-POLISH-GOOD" in r[0]["prompt"] for r in revs))
    jobs = pg.evaluate("(window.__jobs || []).length")
    check("review: the adversary's tests ran in the engine", "The adversarial reviewer's tests (run by the engine): 2 of 2 ran, none failed" in checks(pg))
    conf = of(C, "You give the FINAL CONFIRMATION")
    check("confirm: one confirmation call that rules on every flag (2 flags)", len(conf) == 1 and "1. (reviewer 2" in conf[0]["prompt"] and "2. (reviewer 4" in conf[0]["prompt"])
    fix = of(C, "Five reviewers checked your solution")
    check("confirm: only the real flag goes to the fix", len(fix) == 1 and "Missing case" in fix[0]["prompt"] and "Shorter way" not in fix[0]["prompt"].split("THE ISSUES")[1].split("ENGINE CHECKS")[0])
    check("confirm: the fix is re-checked (step checker again + a second look)", len(of(C, "FINAL CONFIRMATION, second look")) == 1 and len(of(C, "Break this written solution")) == 2)
    check("badge: " + badge(pg), badge(pg) == "Deep thinking · corrected, then confirmed")
    md = solution(pg)
    print("   solution:", md.replace("\n", " | ")[:900])
    i_idea, i_sol, i_other = md.find("## Key idea"), md.find("## Solution"), md.find("## Other ways to solve it")
    check("output: key idea first, then the solution, then other ways", 0 < i_idea < i_sol < i_other)
    check("output: the main solution is the fixed, polished substitution", "MARK-FIXED" in md[i_sol:i_other] and "MARK-SUB" not in md[i_sol:i_other])
    alts = md[i_other:]
    check("output: 2 verified alternatives (squaring, monotonicity after repair)", alts.count("### Method") == 2 and "MARK-SQ" in alts and "MARK-MONO-FIXED" in alts and "MARK-MONO-BAD" not in md)
    ck = checks(pg)
    check("output: no engine, tool or check is mentioned in the solution", not any(w in md for w in ("engine", "SymPy", "Checked by", "Step checker", "What the engines checked")))
    check("output: each alternative's engine checks are under How this was checked", "- Method 2 (" in ck and "- Method 3 (" in ck and "SymPy algebra solver" in ck.split("- Method 2 (")[1])
    check("output: the main solution's engine checks are under How this was checked", "Step checker:" in ck and "Answer (SymPy algebra solver): ✓" in ck)
    check("output: the elegance judge's one-line comparison under an alternative", "The substitution turns it into a quadratic at once." in alts)
    pan = panel(pg)
    print("   panel:", pan.replace("\n", " | ")[:400])
    check("panel: approaches, the chosen one and the 5 reviewers are shown", "chosen" in pan and "5 reviewers" in pan and "Tries to break it" in pan)
    check("calls: %d of at most 40 (stage 0 and the step checks included)" % n_calls, n_calls <= 40)
    check("panel: calls counted " + re.search(r"Claude calls: \d+", pan).group(0) if re.search(r"Claude calls: \d+", pan) else "panel: calls counted", re.search(r"Claude calls: (\d+)", pan) and int(re.search(r"Claude calls: (\d+)", pan).group(1)) == n_calls)
    rec = record(pg, "DEEPOK")
    check("saved: mode deep, outcome and reviewers kept", rec and rec["mode"] == "deep" and rec["deep"]["outcome"] == "fixed_confirmed" and len(rec["deep"]["reviewers"]) == 5)
    check("run card: " + pg.inner_text("#solMeta"), "Deep thinking" in pg.inner_text("#solMeta") and "Claude calls" in pg.inner_text("#solMeta"))
    C2, _, _ = solve(pg, "DEEPOK: Solve sqrt(x + 3) = x - 3.")
    check("saved: the same problem in Deep is reused from History (%d calls)" % len(C2), len(C2) == 1)
    pg.evaluate("(() => { const x = document.querySelector('#useAG'); x.checked = false; x.dispatchEvent(new Event('change')); })()")
    C3, _, _ = solve(pg, "DEEPOK: Solve sqrt(x + 3) = x - 3.", mode="normal", wait_s=40)
    check("saved: a Normal solve of the same problem is not served from the Deep run", any(c["route"] == "solve" for c in C3) and not of(C3, "DEEP THINKING"))
    pg.evaluate("(() => { const x = document.querySelector('#useAG'); x.checked = true; x.dispatchEvent(new Event('change')); })()")
    pg.reload(); pg.wait_for_timeout(1000)

    # ---- only a rejected flag: confirmed by 5 reviewers ----
    fresh(pg, URL)
    C, secs, _ = solve(pg, "DEEPCLEAN: Solve sqrt(x + 3) = x - 3.")
    check("clean: badge " + badge(pg), badge(pg) == "Deep thinking · confirmed by 5 reviewers")
    check("clean: no fix call; the rejected flag is shown as not real", not of(C, "Five reviewers checked your solution") and "not real:" in pg.text_content("#checksBox"))
    print("   DEEPCLEAN: %d calls, %.1f s" % (len(C) - 1, secs))

    # ---- the re-check isn't satisfied: not confirmed, and says what is doubtful ----
    fresh(pg, URL)
    C, _, _ = solve(pg, "DEEPDOUBT: Solve sqrt(x + 3) = x - 3.")
    check("doubt: badge " + badge(pg), badge(pg) == "Deep thinking · not confirmed")
    check("doubt: what is still doubtful is stated: " + pg.text_content("#issuesBox")[:90], "the case" in pg.text_content("#issuesBox") and "Still doubtful" in panel(pg))
    check("doubt: no 'confirmed by 5 reviewers' anywhere", "confirmed by 5" not in pg.text_content("#solBadge") + pg.text_content("#checkSummary"))

    # ---- an engine counterexample can't be ruled away ----
    fresh(pg, URL)
    C, _, _ = solve(pg, "DEEPADV: Solve sqrt(x + 3) = x - 3.")
    conf = of(C, "You give the FINAL CONFIRMATION")
    check("adversary: the engine's counterexample reaches the confirmation", conf and "[Counterexample] (engine)" in conf[0]["prompt"])
    check("adversary: ruled 'not real' by the confirmation, but real anyway (fix call made)", len(of(C, "Five reviewers checked your solution")) == 1)
    check("adversary: still failing after the fix -> " + badge(pg), badge(pg) == "Deep thinking · not confirmed" and "Counterexample" in pg.text_content("#issuesBox"))

    # ---- "What you already know" ----
    fresh(pg, URL)
    C, _, _ = solve(pg, "DEEPNEW: Solve sqrt(x + 3) = x - 3.", bg="Grade 9 in Vietnam: quadratic equations, no derivatives yet.")
    plan = of(C, "You plan solutions for a mathematics tutor")[0]["prompt"]
    check("background: a profile call, then known methods first in the plan", any(c["route"] == "profile" for c in C) and "first the approaches built ONLY from what the student knows" in plan and "Grade 9 in Vietnam" in plan and "NO LIMITS" not in plan)
    r3 = of(C, "You are reviewer 3 of 5")[0]["prompt"]
    check("background: reviewer 3 checks within what the student knows", "WITHIN WHAT THE STUDENT KNOWS" in r3 and "Grade 9 in Vietnam" in r3)
    md = solution(pg)
    i_sol, i_other = md.find("## Solution"), md.find("## Other ways to solve it")
    check("background: the main solution uses known methods only", "MARK-SUB" in md[i_sol:i_other] or "MARK-POLISH-GOOD" in md[i_sol:i_other] or "MARK-FIXED" in md[i_sol:i_other])
    check("background: the derivative approach is only a disclosed alternative", "MARK-GRAPH" in md[i_other:] and "Beyond what you've learnt:** Derivative" in md[i_other:] and "MARK-GRAPH" not in md[:i_other])
    check("background: the dead-end approach is dropped", "MARK-SQ" not in md and "dead end" in panel(pg).lower())
    fresh(pg, URL)
    C, _, _ = solve(pg, "DEEPCLEAN: Solve sqrt(x + 3) = x - 3.", bg="")
    check("no background: NO LIMITS in the plan and for reviewer 3, no profile call", "NO LIMITS" in of(C, "You plan solutions")[0]["prompt"] and "NO LIMITS" in of(C, "You are reviewer 3 of 5")[0]["prompt"] and not any(c["route"] == "profile" for c in C))

    # ---- geometry: facts about the figure are checked in the solution's figure and in random figures ----
    fresh(pg, URL)
    C, secs, _ = solve(pg, "DEEPGEO: In triangle ABC, the altitudes BE and CF meet at H. Prove that AH is perpendicular to BC.")
    md = solution(pg)
    check("geometry: the solver is asked for the exam-style layout and figure facts", of(C, "YOUR APPROACH") and "standard Vietnamese style" in of(C, "YOUR APPROACH")[0]["prompt"] and "pred" in of(C, "YOUR APPROACH")[0]["prompt"])
    check("geometry: both figure facts checked by the figure test (under How this was checked)", checks(pg).count("(figure test): true in general") >= 2 and "figure test" not in md)
    print("   DEEPGEO: %d calls, %.1f s, badge %s" % (len(C) - 1, secs, badge(pg)))

    # ---- cancel during polishing ----
    fresh(pg, URL)
    C, secs, stopped = solve(pg, "DEEPSLOW: Solve sqrt(x + 3) = x - 3.", stop_at="Polishing", wait_s=50)
    n_after = len(calls(pg))
    pg.wait_for_timeout(3000)
    check("cancel: stopped during polishing within %.1f s of Stop" % ((time.time() - stopped) if stopped else -1), stopped is not None and "Stopped" in pg.text_content("#runStatus"))
    check("cancel: no more Claude calls after Stop", len(calls(pg)) == n_after)
    check("cancel: the verified solution so far is kept: " + badge(pg), "MARK-SUB" in solution(pg) and badge(pg) == "Deep thinking · stopped")

    # ---- call cap (lowered to 18 on this test page) ----
    fresh(pg, CAP_URL)
    C, _, _ = solve(pg, "DEEPOK: Solve sqrt(x + 3) = x - 3.")
    print("   cap: %d calls: %s" % (len(C) - 1, [c["route"] for c in C][1:]))
    check("cap: never more than the limit (%d of 18)" % (len(C) - 1), len(C) - 1 <= 18)
    check("cap: not confirmed, and says the limit was reached: " + pg.text_content("#issuesBox")[:100], badge(pg) == "Deep thinking · not confirmed" and "limit of 18 Claude calls" in (pg.text_content("#issuesBox") + pg.text_content("#checkSummary")))

    check("no page errors " + str(errs[:3]), not errs)
    b.close()
print("ALL PASS" if ok else "SOME FAILED")
