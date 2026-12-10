"""Deep thinking mode (#42), end to end with a mock Claude and the real algebra engine.

Needs: index.html copied to /home/claude/math-path-tutor.html, the harness at /home/claude/tests/harness.js.html,
the CDN libraries in /home/claude/t (see build.py), and the engine server:  cd engine-src && python3 ../dev-tests/server2.py
Run:   python3 e2e_deep_mode.py        (about 2 minutes)

The mock answers by stage (planner, one solver per approach, verifier, repair, elegance judge, polish, the five
reviewers, the final confirmation) and by markers in the text (SQ1, SUB1 … in the solutions). Checks
- selector: Deep thinking can be picked, is remembered, and its line warns it is slower and uses more of the plan
- the whole flow: 6 approaches planned, a duplicate dropped, one dropped because the engine refuted its key lemma,
  4 solved in parallel (one call each); a candidate failing the verifier is repaired; a candidate the verifier
  approved but the engine refuted is repaired; the elegance judge compares pairs in both orders (a split verdict is
  a tie); polishing keeps the shortest rewrite that verifies (a shorter one that fails is rejected); 5 reviewers run
  in parallel; the final confirmation rejects a reviewer's flag → "Confirmed by 5 reviewers"
- the answer: key idea first, the main solution, then "Other ways to solve it" with which engine checked what
- a real flag: the confirmation says real → fixed → checked again → confirmed
- not confirmed: an adversarial test refuted by the engine, the fix fails → "not fully confirmed" + what is doubtful
- the call cap: everything fails → the run stays within 40 calls and says so honestly
- cancel: Stop during solving stops the run; no more calls
- "What you already know": empty → NO LIMITS everywhere; filled → profile as in Normal, reviewer 3 checks it, and an
  approach beyond it appears only as a disclosed alternative
- saved runs: the mode is in the cache key (Deep reused from History in Deep; not served to Normal)
"""
import json, re, sys, time
sys.path.insert(0, "/home/claude/a-literal-math-tutor/dev-tests")
import build
from playwright.sync_api import sync_playwright

URL = "file:///home/claude/test-deep.html"

def cand(marker, steps, methods="- Substitution | known", checks=None, keyidea="Put $t = \\sqrt{x+3}$."):
    checks = checks if checks is not None else [{"step": 1, "task": {"kind": "prove", "vars": ["x"], "goal": "(x - 3)**2 - (x + 3) = x**2 - 7*x + 6", "plain": "expand"}}]
    return ("<keyidea>" + keyidea + "</keyidea>\n<answer>$x = 6$</answer>\n<claim>x = 6</claim>\n<methods>" + methods + "</methods>\n"
            "<solution>" + steps + "</solution>\n<checks>" + json.dumps(checks) + "</checks>")

FILLER = " Writing it out once more: the left side is a square root, so it is non-negative, and the right side must be non-negative too, which is the condition we use below; this sentence can be cut."
C = {
    "SQ1": cand("SQ1", "1. [SQ1] Condition $x \\ge 3$; squaring gives $x^2 - 7x + 6 = 0$." + FILLER + "\n2. So $x = 1$ or $x = 6$; only $x = 6 \\ge 3$.", "- Squaring both sides | known", keyidea="Square under the condition $x \\ge 3$."),
    "SUB1": cand("SUB1", "1. [SUB1] Let $t = \\sqrt{x+3}$; then $t^2 - t - 6 = 0$, so $t = 3$ or $t = -2$.\n2. So $x = 6$ or $x = 1$.", checks=[]),
    "SUB2": cand("SUB2", "1. [SUB2] Let $t = \\sqrt{x+3} \\ge 0$; then $x = t^2 - 3$ and $t = t^2 - 6$, i.e. $(t-3)(t+2) = 0$." + FILLER + FILLER + "\n2. As $t \\ge 0$, $t = 3$, so $x = 6$.",
                 checks=[{"step": 1, "task": {"kind": "prove", "vars": ["t"], "goal": "t**2 - t - 6 = (t - 3)*(t + 2)", "plain": "factor"}}]),
    "SUB3": cand("SUB3", "1. [SUB3] Let $t = \\sqrt{x+3} \\ge 0$; then $t = t^2 - 6$, i.e. $(t-3)(t+2) = 0$." + FILLER + "\n2. As $t \\ge 0$, $t = 3$, so $x = 6$.",
                 checks=[{"step": 1, "task": {"kind": "prove", "vars": ["t"], "goal": "t**2 - t - 6 = (t - 3)*(t + 2)", "plain": "factor"}}]),
    "SUB3X": cand("SUB3X", "1. [SUB3X] $t = 3$, so $x = 6$.", checks=[]),
    "SUB4": cand("SUB4", "1. [SUB4] Let $t = \\sqrt{x+3}$, which is $\\ge 0$ by definition of the square root; then $(t-3)(t+2) = 0$.\n2. As $t \\ge 0$, $t = 3$, so $x = 6$.", checks=[]),
    "BADFIX": cand("BADFIX", "1. [BADFIX] $t = 3$.", checks=[]),
    "MON1": cand("MON1", "1. [MON1] $f(x) = \\sqrt{x+3} - x + 3$ is decreasing on $[3, \\infty)$.\n2. $(x-3)^2 - (x+3) = (x-1)(x-5)$.\n3. $f(6) = 0$, so $x = 6$ is the only root.", "- Monotonic functions | known",
                 checks=[{"step": 2, "task": {"kind": "prove", "vars": ["x"], "goal": "(x - 3)**2 - (x + 3) = (x - 1)*(x - 5)", "plain": "factor"}}], keyidea="One side increases, the other decreases."),
    "MON2": cand("MON2", "1. [MON2] On $x \\ge 3$, $g(x) = \\sqrt{x+3} - (x - 3)$ is decreasing and $g(6) = 0$." + FILLER + "\n2. So $x = 6$ is the only root.", "- Monotonic functions | known", keyidea="One side increases, the other decreases."),
    "DER1": cand("DER1", "1. [DER1] $h(x) = \\sqrt{x+3} - x + 3$ has $h'(x) = \\frac{1}{2\\sqrt{x+3}} - 1 < 0$ for $x \\ge 3$.\n2. $h(6) = 0$, so $x = 6$.", "- Derivative | new: to show the function is decreasing", checks=[], keyidea="Differentiate."),
}
PLAN = "<approaches>" + json.dumps([
    {"family": "Squaring with a sign condition", "idea": "Square when both sides are non-negative.", "lemma": "x >= 3", "methods": [{"name": "Squaring both sides", "known": True}], "lines": 5,
     "check": {"kind": "prove", "vars": ["x"], "goal": "(x - 3)**2 - (x + 3) = x**2 - 7*x + 6"}},
    {"family": "Substitution t = sqrt(x + 3)", "idea": "A quadratic in t.", "lemma": "t^2 - t - 6 = 0", "methods": [{"name": "Substitution", "known": True}], "lines": 3, "check": None},
    {"family": "Monotonicity", "idea": "One side increases, the other decreases.", "lemma": "g is decreasing", "methods": [{"name": "Monotonic functions", "known": True}], "lines": 4},
    {"family": "monotonicity!", "idea": "The same idea again.", "lemma": "", "methods": [{"name": "Monotonic functions", "known": True}], "lines": 4},
    {"family": "Conjugate", "idea": "Multiply by the conjugate.", "lemma": "(x-3)^2-(x+3) = (x-1)(x-5)", "methods": [{"name": "Conjugate", "known": True}], "lines": 5,
     "check": {"kind": "prove", "vars": ["x"], "goal": "(x - 3)**2 - (x + 3) = (x - 1)*(x - 5)"}},
    {"family": "Derivatives", "idea": "h is decreasing.", "lemma": "h' < 0", "methods": [{"name": "Derivative", "known": False, "why": "to show it is decreasing"}], "lines": 4},
]) + "</approaches>"
TASKS = '<tasks>[{"part": "", "kind": "equation", "vars": ["x"], "goal": "sqrt(x + 3) = x - 3", "plain": "solve"}]</tasks>'
STEPS = '<steps>' + json.dumps([{"part": "", "say": "factor the quadratic in t", "check": "alg", "task": {"kind": "prove", "vars": ["t"], "goal": "t**2 - t - 6 = (t - 3)*(t + 2)"}},
                                 {"part": "", "say": "the answer", "check": "alg", "task": {"kind": "equation", "vars": ["x"], "goal": "sqrt(x + 3) = x - 3", "claim": "x = 6"}}]) + '</steps>'

def review(ok, flags=None, tests=None):
    d = {"pass": ok, "flags": flags or []}
    if tests is not None: d["tests"] = tests
    return "<review>" + json.dumps(d) + "</review>"
GAP = {"severity": "major", "where": "step 1", "quote": "t = 3", "issue": "Why is t >= 0? GAPFLAG"}
R = {
    "ok1": review(True), "gap": review(False, [GAP]), "ok3": review(True),
    "minor4": review(True, [{"severity": "minor", "where": "step 1", "quote": "Let", "issue": "could say 'put' instead"}]),
    "ok5": review(True, [], [{"claim": "x = 6 solves it", "task": {"kind": "equation", "vars": ["x"], "goal": "sqrt(x + 3) = x - 3", "claim": "x = 6"}}]),
    "bad5": review(False, [], [{"claim": "t^2 - t - 6 = (t - 2)(t + 3)", "task": {"kind": "prove", "vars": ["t"], "goal": "t**2 - t - 6 = (t - 2)*(t + 3)"}}]),
    "crit": review(False, [{"severity": "critical", "where": "step 2", "quote": "x = 6", "issue": "WORSTFLAG wrong"}]),
}
SCENARIO = """(() => {
  const C = %s, PLAN = %s, R = %s, TASKS = %s, STEPS = %s;
  const mode = (p) => ["DEEPWORST", "DEEPDOUBT", "DEEPFIX", "DEEPSLOW", "DEEPOK"].find((k) => p.includes(k)) || "DEEPOK";
  const has = (p, m) => new RegExp("\\\\[" + m + "\\\\]").test(p);
  const solveBy = { "Squaring with a sign condition": "SQ1", "Substitution t = sqrt(x + 3)": "SUB1", "Monotonicity": "MON1", "Derivatives": "DER1" };
  const rank = ["SUB", "SQ", "DER", "MON"];
  const markerIn = (s) => (s.match(/\\[(SUB\\d?X?|SQ\\d|MON\\d|DER\\d)\\]/) || [])[1] || "";
  const fam = (m) => rank.find((r) => m.startsWith(r));
  window.__deepLog = [];
  return { routes: [
    ["Translate this problem for an in-browser algebra engine", TASKS],
    ["Break this written solution into the chain of claims", STEPS],
    ["DEEP THINKING · PLANNER", PLAN],
    ["DEEP THINKING · SOLVE ONE APPROACH", (p) => {
      const f = (p.match(/APPROACH \\d+: (.*)/) || [])[1];
      const m = mode(p) === "DEEPWORST" ? (solveBy[f] || "SQ1") : solveBy[f];
      const t = C[m] || C.SQ1;
      return mode(p) === "DEEPSLOW" ? new Promise((r) => setTimeout(() => r(t), 5000)) : t;
    }],
    ["DEEP THINKING · VERIFIER", (p) => {
      const bad = mode(p) === "DEEPWORST" || has(p, "SUB1") || has(p, "SUB3X") || has(p, "BADFIX");
      return "<report>" + JSON.stringify(bad ? { verdict: "fail", issues: [{ type: "Critical Error", where: "step 1", quote: "t = -2", issue: "t = -2 is impossible since t >= 0; x = 1 is extraneous" }] } : { verdict: "pass", issues: [] }) + "</report>";
    }],
    ["DEEP THINKING · REPAIR", (p) => {
      if (p.includes("The final confirmation found")) return mode(p) === "DEEPFIX" ? C.SUB4 : C.BADFIX;
      if (mode(p) === "DEEPWORST") return C[markerIn(p.split("THE SOLUTION:")[1] || "")] || C.SQ1;
      if (has(p, "SUB1")) return C.SUB2;
      if (has(p, "MON1")) return C.MON2;
      return C.SQ1;
    }],
    ["DEEP THINKING · ELEGANCE JUDGE", (p) => {
      const a = markerIn(p.split("SOLUTION A:")[1].split("SOLUTION B:")[0]), b = markerIn(p.split("SOLUTION B:")[1]);
      const fa = fam(a), fb = fam(b);
      window.__deepLog.push(["judge", a, b]);
      // position bias on one pair: the judge always says A, so the two orders disagree (a tie)
      if ([fa, fb].sort().join() === "MON,SQ") return '<judgement>{"winner": "A", "essential_lines_A": 4, "essential_lines_B": 4, "reason": "first one reads well"}</judgement>';
      const w = rank.indexOf(fa) < rank.indexOf(fb) ? "A" : "B";
      return '<judgement>{"winner": "' + w + '", "essential_lines_A": ' + (fa === "SUB" ? 3 : 5) + ', "essential_lines_B": ' + (fb === "SUB" ? 3 : 5) + ', "reason": "the substitution makes it a quadratic at once"}</judgement>';
    }],
    ["DEEP THINKING · POLISH", (p) => has(p, "SUB2")
      ? "<rewrite><change>dropped a repeated remark</change>" + C.SUB3 + "</rewrite><rewrite><change>cut everything</change>" + C.SUB3X + "</rewrite>"
      : "Nothing more can be cut."],
    ["DEEP THINKING · REVIEWER", (p) => {
      const n = +(p.match(/REVIEWER (\\d)/) || [])[1], m = mode(p);
      window.__deepLog.push(["review", n, markerIn(p.split("THE SOLUTION:")[1] || "")]);
      if (m === "DEEPWORST") return R.crit;
      if (n === 2) return (m === "DEEPFIX" && has(p, "SUB4")) ? R.ok3 : R.gap;
      if (n === 4) return R.minor4;
      if (n === 5) return m === "DEEPDOUBT" ? R.bad5 : R.ok5;
      return n === 1 ? R.ok1 : R.ok3;
    }],
    ["DEEP THINKING · FINAL CONFIRMATION", (p) => {
      const ids = [...p.matchAll(/^- (F\\d+) /gm)].map((x) => x[1]);
      const real = mode(p) === "DEEPFIX" || mode(p) === "DEEPWORST";
      return "<decisions>" + JSON.stringify(ids.map((id) => ({ id, real, why: real ? "the step needs it" : "t >= 0 is stated in step 1" }))) + "</decisions>";
    }],
    ["Reply with only JSON", "{}"]
  ] };
})()""" % (json.dumps(C), json.dumps(PLAN), json.dumps(R), json.dumps(TASKS), json.dumps(STEPS))

ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label, flush=True)

def fresh(pg):
    pg.goto(URL); pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-auto-path', '0')"); pg.reload(); pg.wait_for_timeout(1200)

def pick_mode(pg, mode): pg.click('label.mode:has(input[value="%s"])' % mode)

def calls(pg):
    return pg.evaluate("window.__calls.map((c) => ({ route: c.route, tier: c.tier || null, model: c.model || null, effort: c.effort || null, at: c.at, end: c.end || null, prompt: c.prompt }))")

def solve(pg, problem, bg="", mode="deep", wait_s=90, stop_after=None):
    pick_mode(pg, mode)
    pg.fill("#problem", problem); pg.fill("#background", bg)
    n0 = len(calls(pg)); t0 = time.time()
    pg.evaluate("document.querySelector('#form').requestSubmit()")
    labels = set()
    for _ in range(wait_s * 4):
        pg.wait_for_timeout(250)
        st = pg.evaluate("[document.querySelector('#stopBtn').hidden, document.querySelector('#runStatus').textContent, document.querySelector('#progressText').textContent]")
        if st[2]: labels.add(st[2].split(" (")[0])
        if stop_after and time.time() - t0 > stop_after: pg.click("#stopBtn"); stop_after = None
        if time.time() - t0 > 1.5 and st[0] and st[1]: break
    pg.wait_for_timeout(400)
    return calls(pg)[n0:], time.time() - t0, labels

def badge(pg): return pg.text_content("#solBadge")
def note(pg): return pg.evaluate("(() => { const n = document.querySelector('#fastNote'); return n && !n.hidden ? n.innerText : ''; })()")
def saved(pg, needle):
    return pg.evaluate("(n) => Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).filter((r) => r && r.ctx && (r.ctx.problem || '').includes(n)).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null", needle)
def of(C, needle): return [c for c in C if needle in c["prompt"]]

build.build("test-deep.html", SCENARIO)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))

    # ---- the selector ----
    fresh(pg)
    check("selector: Deep thinking can be picked", not pg.is_disabled('input[value="deep"]'))
    pick_mode(pg, "deep")
    check("selector: clicking Deep thinking selects it", pg.is_checked('input[value="deep"]'))
    pg.reload(); pg.wait_for_timeout(800)
    check("selector: Deep thinking is remembered after a reload", pg.is_checked('input[value="deep"]'))
    line = pg.text_content('label.mode:has(input[value="deep"]) small')
    check("selector: its line warns about time and usage: " + line, "Slower" in line and "much more of your Claude plan" in line)
    pg.click("#settingsToggle"); pg.select_option("#lang", "vi"); pg.wait_for_timeout(200)
    line = pg.text_content('label.mode:has(input[value="deep"]) small')
    check("selector: Vietnamese line: " + line, "Chậm hơn" in line and "nhiều lượt Claude hơn nhiều" in line)
    pg.select_option("#lang", "en"); pg.click("#settingsToggle")

    # ---- the whole flow, confirmed (a reviewer flag rejected by the confirmation) ----
    fresh(pg)
    C, secs, labels = solve(pg, "DEEPOK: Solve sqrt(x + 3) = x - 3.", bg="Lớp 10 Việt Nam: phương trình bậc hai, chưa học đạo hàm.")
    routes = [c["route"] for c in C]
    print("   calls:", len(C), "in %.1f s;" % secs, [r.replace("DEEP THINKING · ", "")[:14] for r in routes])
    print("   stages:", sorted(labels))
    plan = of(C, "DEEP THINKING · PLANNER"); solves = of(C, "DEEP THINKING · SOLVE ONE APPROACH")
    check("plan: one planner call asks for 6 approaches", len(plan) == 1 and "propose 6 GENUINELY DIFFERENT approaches" in plan[0]["prompt"])
    fams = sorted(re.search(r"APPROACH \d+: (.*)", c["prompt"]).group(1) for c in solves)
    check("plan: the duplicate and the refuted lemma are dropped, 4 solved " + str(fams), fams == sorted(["Squaring with a sign condition", "Substitution t = sqrt(x + 3)", "Monotonicity", "Derivatives"]))
    check("solve: one call per approach, never several in one", all(len(re.findall(r"APPROACH \d+:", c["prompt"])) == 1 for c in solves))
    check("solve: the 4 calls run in parallel", solves and max(c["at"] for c in solves) < min(c["end"] for c in solves))
    check("solve: on the run's model at high effort", all(c["model"] == "claude-opus-5-5" and c["effort"] == "high" for c in solves))
    rep = of(C, "DEEP THINKING · REPAIR")
    check("check: the verifier's critical error is repaired, told where (%d repairs)" % len(rep), any("[SUB1]" in c["prompt"] and "t = -2 is impossible" in c["prompt"] for c in rep))
    check("check: the engine overrides the verifier's approval (MON1 repaired, told the engine's FALSE)", any("[MON1]" in c["prompt"] and "ENGINE: FALSE" in c["prompt"] for c in rep))
    check("check: verifier lists issues only", all("Never fix anything" in c["prompt"] for c in of(C, "DEEP THINKING · VERIFIER")))
    judges = pg.evaluate("window.__deepLog.filter((x) => x[0] === 'judge').map((x) => x.slice(1))")
    pairs = sorted(tuple(x) for x in judges)
    check("elegance: 3 candidates within what the student knows, each pair in both orders (%d calls)" % len(judges), len(judges) == 6 and all((y, x) in pairs for x, y in pairs))
    check("elegance: the approach beyond the background isn't in the comparison", not any("DER" in x for j in judges for x in j))
    pol = of(C, "DEEP THINKING · POLISH")
    check("polish: 2 rounds", len(pol) == 2)
    vlog = [c for c in of(C, "DEEP THINKING · VERIFIER") if "[SUB3X]" in c["prompt"] or "[SUB3]" in c["prompt"]]
    check("polish: the shortest rewrite is tried first, fails, the next one verifies", [("SUB3X" if "[SUB3X]" in c["prompt"] else "SUB3") for c in vlog] == ["SUB3X", "SUB3"])
    revs = pg.evaluate("window.__deepLog.filter((x) => x[0] === 'review').map((x) => x.slice(1))")
    check("review: 5 reviewers on the polished winner " + str(revs), sorted(r[0] for r in revs) == [1, 2, 3, 4, 5] and all(r[1] == "SUB3" for r in revs))
    rv = of(C, "DEEP THINKING · REVIEWER")
    check("review: in parallel", rv and max(c["at"] for c in rv) < min(c["end"] for c in rv))
    check("review: none sees another's verdict", not any("GAPFLAG" in c["prompt"] for c in rv))
    check("review: reviewer 1 gets the engine step check", "STEP-BY-STEP ENGINE CHECK" in [c for c in rv if "REVIEWER 1" in c["prompt"]][0]["prompt"])
    check("review: reviewer 3 checks what the student knows", "WITHIN WHAT THE STUDENT ALREADY KNOWS" in [c for c in rv if "REVIEWER 3" in c["prompt"]][0]["prompt"])
    conf = of(C, "DEEP THINKING · FINAL CONFIRMATION")
    check("confirm: one call with the gap flag, not the minor one", len(conf) == 1 and "GAPFLAG" in conf[0]["prompt"] and "could say 'put'" not in conf[0]["prompt"])
    check("confirm: badge '%s'" % badge(pg), badge(pg) == "Deep · confirmed by 5 reviewers")
    sol = saved(pg, "DEEPOK")["ctx"]["solution"]
    print("   solution:", sol.replace("\n", " | ")[:700])
    check("answer: key idea first, then the main (polished) solution", sol.index("## Key idea") < sol.index("## Solution") and "[SUB3]" in sol.split("## Other ways")[0])
    check("answer: other ways to solve it, with a disclosed alternative beyond what was learnt", "## Other ways to solve it" in sol and "Beyond what you've learnt:** Derivative" in sol.split("## Other ways")[1] and "[DER1]" in sol.split("## Other ways")[1])
    check("answer: the main solution isn't the one beyond the background", "[DER1]" not in sol.split("## Other ways")[0])
    check("answer: says which engine checked which step", "Checked by the engines:" in sol and "SymPy" in sol)
    checks_txt = pg.text_content("#checksBox"); print("   checks:", checks_txt.replace("\n", " | ")[:900])
    check("checks box: approaches, elegance (with the tie), polishing, reviewers, confirmation", all(w in checks_txt for w in ["refuted its key step", "same idea as another", "beat", "disagreed: a tie", "Polishing", "5 reviewers", "not real"]))
    check("progress shows the stages " + str(sorted(labels)), all(any(w in l for l in labels) for w in ["Planning approaches", "Solving the approaches", "Checking the candidates", "Choosing the most elegant", "Polishing", "5 reviewers", "Final confirmation"]))
    check("calls within the cap: %d" % len(C), 20 <= len(C) <= 41)
    check("background: the profile is worked out as in Normal", any("experienced mathematics teacher who knows school curricula" in c["prompt"] for c in C))
    check("background: the planner gets it", "Lớp 10 Việt Nam" in plan[0]["prompt"] and "NO LIMITS" not in plan[0]["prompt"])
    rec = saved(pg, "DEEPOK")
    check("saved: mode deep, outcome confirmed, %s calls" % (rec and rec.get("deep", {}).get("calls")), rec and rec.get("mode") == "deep" and rec["deep"]["outcome"] == "confirmed")
    check("run card: " + pg.inner_text("#solMeta"), "Deep thinking" in pg.inner_text("#solMeta") and "Claude calls" in pg.inner_text("#solMeta"))
    check("learning path not built automatically", pg.is_visible("#pathBtn"))
    C2, _, _ = solve(pg, "DEEPOK: Solve sqrt(x + 3) = x - 3.", bg="Lớp 10 Việt Nam: phương trình bậc hai, chưa học đạo hàm.")
    check("history: the same problem in Deep is reused (%d calls)" % len(C2), len(C2) == 1)
    pg.evaluate("['#useAG','#useWeb'].forEach((s) => { const x = document.querySelector(s); if (x.checked) { x.checked = false; x.dispatchEvent(new Event('change')); } })")
    C3, _, _ = solve(pg, "DEEPOK: Solve sqrt(x + 3) = x - 3.", bg="Lớp 10 Việt Nam: phương trình bậc hai, chưa học đạo hàm.", mode="normal", wait_s=30)
    check("history: Normal isn't served from the Deep run", any(c["route"] == "solve" for c in C3) and not any("DEEP THINKING" in c["prompt"] for c in C3))

    # ---- "What you already know" is empty: NO LIMITS ----
    fresh(pg)
    C, _, _ = solve(pg, "DEEPOK: Solve sqrt(x + 3) = x - 3.", bg="")
    dp = [c for c in C if "DEEP THINKING" in c["prompt"]]
    check("no background: NO LIMITS in the planner and solvers, no profile call", all("NO LIMITS" in c["prompt"] for c in of(C, "PLANNER") + of(C, "SOLVE ONE APPROACH")) and not any("experienced mathematics teacher" in c["prompt"] for c in C))
    check("no background: reviewer 3 checks the NO LIMITS rule", "the NO LIMITS rule" in [c for c in of(C, "REVIEWER 3")][0]["prompt"])
    judges = pg.evaluate("window.__deepLog.filter((x) => x[0] === 'judge').length")
    check("no background: derivatives count as known, so 4 candidates meet in a knockout (%d judge calls)" % judges, judges == 6)
    check("no background: badge " + badge(pg), badge(pg) == "Deep · confirmed by 5 reviewers")

    # ---- a real flag gets fixed ----
    fresh(pg)
    C, _, _ = solve(pg, "DEEPFIX: Solve sqrt(x + 3) = x - 3.")
    fix = [c for c in of(C, "DEEP THINKING · REPAIR") if "The final confirmation found" in c["prompt"]]
    check("fix: the real flag goes to one fix call", len(fix) == 1 and "GAPFLAG" in fix[0]["prompt"])
    again = pg.evaluate("window.__deepLog.filter((x) => x[0] === 'review' && x[2] === 'SUB4').map((x) => x[1])")
    check("fix: the fixed text is verified and the flagging reviewer reads it again " + str(again), again == [2] and any("[SUB4]" in c["prompt"] for c in of(C, "VERIFIER")))
    check("fix: badge '%s'" % badge(pg), badge(pg) == "Deep · corrected, confirmed by 5 reviewers")
    check("fix: the shown solution is the fixed one", "[SUB4]" in saved(pg, "DEEPFIX")["ctx"]["solution"])

    # ---- not confirmed ----
    fresh(pg)
    C, _, _ = solve(pg, "DEEPDOUBT: Solve sqrt(x + 3) = x - 3.")
    conf = of(C, "FINAL CONFIRMATION")
    check("doubt: the engine refutes the adversary's test claim; that flag isn't put to a vote", conf and "(t - 2)(t + 3)" not in conf[0]["prompt"] and "GAPFLAG" in conf[0]["prompt"])
    check("doubt: badge '%s'" % badge(pg), badge(pg) == "Deep · not fully confirmed")
    print("   note:", note(pg).replace("\n", " | "))
    check("doubt: says what is still doubtful", "Still doubtful" in note(pg) and "engine refuted" in note(pg) and "fix didn't pass" in note(pg))
    check("doubt: the issues box lists it", "Still doubtful" in pg.text_content("#issuesBox"))

    # ---- the call cap: everything fails ----
    fresh(pg)
    C, secs, _ = solve(pg, "DEEPWORST: Solve sqrt(x + 3) = x - 3.", bg="")
    print("   worst case: %d calls in %.1f s" % (len(C), secs))
    rep = [c for c in of(C, "REPAIR") if "The final confirmation found" not in c["prompt"]]
    check("cap: at most 40 Claude calls (%d)" % len(C), len(C) <= 40)
    check("cap: repairs were limited by the reserve for later stages (%d of 8 possible)" % len(rep), 0 < len(rep) < 8)
    check("cap: the 5 reviewers and the confirmation still ran", len(of(C, "REVIEWER")) >= 5 and len(of(C, "FINAL CONFIRMATION")) >= 1)
    check("cap: badge '%s'" % badge(pg), badge(pg) == "Deep · not fully confirmed")
    check("cap: honest note: " + note(pg)[:90], "WORSTFLAG" in note(pg))
    rec = saved(pg, "DEEPWORST")
    check("cap: the record counts the calls (%s)" % (rec and rec["deep"]["calls"]), rec and rec["deep"]["calls"] <= 40)

    # ---- cancel ----
    fresh(pg)
    C, secs, _ = solve(pg, "DEEPSLOW: Solve sqrt(x + 3) = x - 3.", stop_after=3.5, wait_s=30)
    n1 = len(calls(pg)); pg.wait_for_timeout(6000); n2 = len(calls(pg))
    check("cancel: stopped in %.1f s, status '%s'" % (secs, pg.inner_text("#runStatus")), secs < 8 and "Stopped" in pg.inner_text("#runStatus"))
    check("cancel: no calls after Stop (%d → %d)" % (n1, n2), n1 == n2 and not of(C, "VERIFIER"))
    check("cancel: the run is marked stopped", pg.evaluate("[...document.querySelectorAll('.qchip')].some((c) => c.className.includes('st-stopped'))"))

    check("no page errors " + str(errs[:3]), not errs)
    b.close()
print("ALL PASS" if ok else "SOME FAILED")
