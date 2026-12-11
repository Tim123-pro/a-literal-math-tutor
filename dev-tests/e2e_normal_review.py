"""Normal mode (#42): engines first, then 2 independent reviewers, one repair, then "not fully verified".
End to end with a mock Claude and the real algebra engine.

Needs: index.html copied to /home/claude/math-path-tutor.html, the harness at /home/claude/tests/harness.js.html,
the CDN libraries in /home/claude/t (see build.py), and the engine server:  cd engine-src && python3 ../dev-tests/server2.py
Run:   python3 e2e_normal_review.py          (about 3 minutes)

The problem is sqrt(x + 3) = x - 3 (answer x = 6). A word in the problem (NORMOK, NORMFLAG, …) steers the mock reviewers.

Checks
- clean run: the engine step check runs first; reviewer B's own solution is asked for while the main solution is being
  written and never sees it; A and B run in parallel, each never sees the other's report; A gets the engine report,
  B its own solution; a passing error is retried once; badge "Verified by 2 reviewers"; the record keeps both reviewers
- a real major flag from B → exactly one repair call, told the flag → engines and BOTH reviewers again on the
  repaired text (B keeps its first solution: no second re-solve) → "Corrected, then verified by 2 reviewers"
- the engines find a false final answer → the reviewers are skipped, the repair starts at once, told the engine's
  finding; a repair that is still false → "Not fully verified" without asking the reviewers (a failed check overrides)
- a critical flag whose engine test PROVES the solution's claim is dropped (verified); one whose test REFUTES it is
  confirmed by the engine and repaired
- only minor flags (with a FLAG verdict) never block; LaTeX with single backslashes inside the flags' JSON is read
- still blocked after the one repair → "Not fully verified", the open problem listed under "Still open"; flags written
  as lines instead of JSON are read too
- a reviewer that can't be read → "Not fully verified" (amber), never "Verified"
- Vietnamese answer key: Vietnamese badge; B checks the answer-key presentation (never a method: the style is not a knowledge limit); empty background in detail
  style → B is told NO LIMITS; a filled background → B checks what the student knows from the profile
- Stop during the reviewers stops the run and makes no more calls
"""
import json, re, sys, time
sys.path.insert(0, "/home/claude/a-literal-math-tutor/dev-tests")
import build
from playwright.sync_api import sync_playwright

TASKS = '<tasks>[{"part": "", "kind": "equation", "vars": ["x"], "goal": "sqrt(x + 3) = x - 3", "plain": "solve"}]</tasks>'
def steps(claim):
    return ('<steps>[{"part": "", "say": "square both sides", "check": "alg", "task": {"kind": "prove", "vars": ["x"], "goal": "(x - 3)**2 - (x + 3) = x**2 - 7*x + 6"}},'
            ' {"part": "", "say": "the answer", "check": "alg", "task": {"kind": "equation", "vars": ["x"], "goal": "sqrt(x + 3) = x - 3", "claim": "' + claim + '"}}]</steps>')
def sol(answer, last, mark):
    return ("## Problem\nSolve $\\sqrt{x+3}=x-3$.\n\n## Answer\n" + answer + "\n\n## Solution\n1. Condition: $x \\ge 3$.\n2. Squaring: $x^2-7x+6=0$, so $x=1$ or $x=6$.\n"
            "3. " + last + " " + mark + "\n\n## Key ideas used\n- squaring")
T = {
    "tasks": TASKS, "stepsOk": steps("x = 6"), "stepsBad": steps("x = 1; x = 6"),
    "solOk": sol("$x=6$", "Only $x=6 \\ge 3$.", "MARK-DRAFT"),
    "solWrong": sol("$x=1$ or $x=6$", "Both roots.", "MARK-WRONG"),
    "solWrong2": sol("$x=1$ or $x=6$", "Both roots again.", "MARK-WRONG MARK-FIXED"),
    "solFixed": sol("$x=6$", "$x=1$ is rejected because $1 < 3$; only $x=6$.", "MARK-FIXED"),
    "resolve": "<answer>$x = 6$ RESOLVE-TOKEN</answer><cases>x >= 3; reject x = 1</cases><sketch>Square under x >= 3.</sketch>",
    "pass": "<verdict>PASS</verdict><flags>[]</flags><checks>- CHECKS-TOKEN-%s every step</checks>",
}
FLAG_B = json.dumps([{"severity": "major", "where": "step 3", "issue": "the root $x = 1$ is not rejected with a reason MARK-ISSUE-B", "test": None}])
DROP_A = json.dumps([{"severity": "critical", "where": "step 2", "issue": "the expansion is wrong MARK-ISSUE-DROP", "test": {"kind": "prove", "vars": ["x"], "goal": "(x - 3)**2 - (x + 3) = x**2 - 7*x + 6"}}])
CONF_A = json.dumps([{"severity": "critical", "where": "answer", "issue": "x = 1 does not solve it MARK-ISSUE-CONF", "test": {"kind": "evaluate", "goal": "sqrt(1 + 3) - (1 - 3)", "claim": "0"}}])
# LaTeX with single backslashes inside the JSON strings, as models often write it
MINOR_A = '[{"severity": "minor", "where": "step 1", "issue": "say why $\\sqrt{x+3} \\ge 0$ and $\\frac{1}{2}$ are needed MARK-ISSUE-MINOR", "test": null}]'

SCENARIO = """(() => {
  const T = %s;
  const key = (p) => (p.match(/NORM[A-Z0-9]+/) || ["NORMOK"])[0];
  const fixed = (p) => p.includes("MARK-FIXED");
  const flag = (f) => "<verdict>FLAG</verdict><flags>" + f + "</flags><checks>- looked</checks>";
  const A = (p) => {
    const k = key(p), pass = T.pass.replace("%%s", "A");
    if (k === "NORMDROP") return flag(%s);
    if (k === "NORMCONF" && !fixed(p)) return flag(%s);
    if (k === "NORMMINOR") return flag(%s);
    if (k === "NORMSTOP") return new Promise((r) => setTimeout(() => r(pass), 4000));
    return pass;
  };
  const B = (p) => {
    const k = key(p), pass = T.pass.replace("%%s", "B");
    if (k === "NORMFLAG" && !fixed(p)) return flag(%s);
    if (k === "NORMFAIL") return flag('- [Major] "step 3" — the root x = 1 is not rejected MARK-ISSUE-LINES');
    if (k === "NORMUNREAD") return "**Correct**";
    return pass;
  };
  return { failFirst: { "You are reviewer A of 2": 1 }, routes: [
    ["Translate this problem for an in-browser algebra engine", T.tasks],
    ["Break this written solution into the chain of claims", (p) => p.includes("MARK-WRONG") ? T.stepsBad : T.stepsOk],
    ["You are an outstanding, careful mathematics teacher", (p) => key(p) === "NORMENGINE" || key(p) === "NORMENGINE2" ? T.solWrong : T.solOk],
    ["You are reviewer B of a mathematics tutor", (p) => new Promise((r) => setTimeout(() => r(T.resolve), 150))],
    ["Your solution below was checked by exact engines and two independent reviewers", (p) => key(p) === "NORMENGINE2" ? T.solWrong2 : T.solFixed],
    ["You are reviewer A of 2", A],
    ["You are reviewer B of 2", B],
    ["Reply with only JSON", "{}"]
  ]};
})()""" % (json.dumps(T), json.dumps(DROP_A), json.dumps(CONF_A), json.dumps(MINOR_A), json.dumps(FLAG_B))

ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label, flush=True)

def fresh(pg, url, lang="en", present="detail"):
    pg.goto(url)
    pg.evaluate("([l, pr]) => { localStorage.clear(); localStorage.setItem('mpt-auto-path', '0'); localStorage.setItem('mpt-lang', l); localStorage.setItem('mpt-use-web', '0'); localStorage.setItem('mpt-present', pr); }", [lang, present])
    pg.reload(); pg.wait_for_timeout(1200)

def calls(pg):
    return pg.evaluate("window.__calls.map((c) => ({ route: c.route, prompt: c.prompt, at: c.at, end: c.end || 0, failed: c.failed || '', model: c.model || '', effort: c.effort || '', tools: 0 }))")

def solve(pg, problem, bg="", wait_s=120, stop_when=None):
    pg.click('label.mode:has(input[value="normal"])')
    pg.fill("#problem", problem); pg.fill("#background", bg)
    n0 = len(calls(pg)); t0 = time.time()
    pg.evaluate("document.querySelector('#form').requestSubmit()")
    for _ in range(wait_s * 4):
        pg.wait_for_timeout(250)
        if stop_when and stop_when(calls(pg)[n0:]):
            pg.click("#stopBtn"); pg.wait_for_timeout(2500); break
        st = pg.evaluate("[document.querySelector('#stopBtn').hidden, document.querySelector('#runStatus').textContent]")
        if time.time() - t0 > 2 and st[0] and st[1]: break
    pg.wait_for_timeout(400)
    return calls(pg)[n0:]

def latest(pg):
    return pg.evaluate("(() => Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).filter((r) => r && r.ctx && r.ctx.solution).sort((a, b) => b.updatedAt - a.updatedAt)[0] || {})()")
def routes(C): return [c["route"] for c in C]
def badge(pg): return pg.text_content("#solBadge")
def short(r): return {"Break this written solution into the chain of claims": "steps", "Your solution below was checked by exact engines and two independent reviewers": "repair",
                      "You are reviewer A of 2": "A", "You are reviewer B of 2": "B", "You are reviewer B of a mathematics tutor": "resolve",
                      "You are an outstanding, careful mathematics teacher": "solve", "Translate this problem for an in-browser algebra engine": "tasks"}.get(r, r)
def seq(C): return [short(c["route"]) + ("!" if c["failed"] else "") for c in C if short(c["route"]) not in ("Reply with only JSON", "profile", "other")]

build.build("test-normal-review.html", SCENARIO)
URL = "file:///home/claude/test-normal-review.html"
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(viewport={"width": 1100, "height": 900}); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))

    # ---- a clean run ----
    fresh(pg, URL)
    C = solve(pg, "NORMOK: Solve sqrt(x + 3) = x - 3.")
    S = seq(C); print("  calls:", S)
    solve_c = [c for c in C if short(c["route"]) == "solve"][0]
    res_c = [c for c in C if short(c["route"]) == "resolve"]
    A_c = [c for c in C if short(c["route"]) == "A" and not c["failed"]]; B_c = [c for c in C if short(c["route"]) == "B"]
    st_c = [c for c in C if short(c["route"]) == "steps"]
    check("ok: one re-solve by B, asked while the main solution is written", len(res_c) == 1 and solve_c["at"] - 50 <= res_c[0]["at"] < solve_c["end"])
    check("ok: B's re-solve never sees the main solution", "MARK-DRAFT" not in res_c[0]["prompt"] and "## Solution\n1. Condition" not in res_c[0]["prompt"])
    check("ok: the engine step check runs before both reviewers", st_c and A_c and B_c and st_c[0]["end"] <= min(A_c[0]["at"], B_c[0]["at"]))
    check("ok: A and B run in parallel", A_c and B_c and A_c[0]["at"] < B_c[0]["end"] and B_c[0]["at"] < A_c[0]["end"])
    check("ok: neither reviewer sees the other's report", "CHECKS-TOKEN-B" not in A_c[0]["prompt"] and "CHECKS-TOKEN-A" not in B_c[0]["prompt"])
    check("ok: A gets the engine step check, B its own solution", "STEP-BY-STEP ENGINE CHECK" in A_c[0]["prompt"] and "RESOLVE-TOKEN" in B_c[0]["prompt"] and "RESOLVE-TOKEN" not in A_c[0]["prompt"])
    A_first = [c for c in C if short(c["route"]) == "A"][0]
    check("ok: A on the strong setting, B on the light one (%s, %s)" % (A_first["effort"], B_c[0]["effort"]), A_first["effort"] in ("high", "medium") and B_c[0]["effort"] == "medium")
    check("ok: an empty reply from A is retried once (the app's retry) " + str(S), S.count("A!") == 1 and S.count("A") == 1)
    check("ok: no repair call, no old verifier", "repair" not in S and "verify" not in S)
    check("ok: badge " + badge(pg), badge(pg) == "Verified by 2 reviewers")
    chk = pg.text_content("#checksBox")
    check("ok: the checking panel lists the engines and both reviewers", "Engine step check" in chk and "Reviewer A" in chk and "Reviewer B" in chk and "pass" in chk)
    r = latest(pg); N = r.get("normal") or {}
    check("ok: the record keeps both reviewers", N.get("outcome") == "verified" and len(N.get("rounds", [])) == 1 and [x["status"] for x in N["rounds"][0]["reviewers"]] == ["pass", "pass"])

    # ---- a real major flag from B: one repair, then both reviewers again ----
    fresh(pg, URL)
    C = solve(pg, "NORMFLAG: Solve sqrt(x + 3) = x - 3.")
    S = seq(C); print("  calls:", S)
    rep = [c for c in C if short(c["route"]) == "repair"]
    check("flag: exactly one repair, told B's flag", len(rep) == 1 and "MARK-ISSUE-B" in rep[0]["prompt"] and "[major]" in rep[0]["prompt"])
    check("flag: after the repair, the engines and BOTH reviewers check the new text", S.count("steps") == 2 and S.count("A") == 2 and S.count("B") == 2 and S.index("repair") < len(S) - 3)
    A2 = [c for c in C if short(c["route"]) == "A"][-1]; B2 = [c for c in C if short(c["route"]) == "B"][-1]
    check("flag: the re-review reads the repaired text", "MARK-FIXED" in A2["prompt"] and "MARK-FIXED" in B2["prompt"])
    check("flag: B keeps its first solution (one re-solve only)", S.count("resolve") == 1 and "RESOLVE-TOKEN" in B2["prompt"])
    check("flag: badge " + badge(pg), badge(pg) == "Corrected, then verified by 2 reviewers")
    check("flag: the fixed problem is listed as fixed", "now fixed" in pg.text_content("#issuesBox") and "MARK-ISSUE-B" in pg.text_content("#issuesBox"))
    check("flag: the solution shown is the repaired one", "rejected" in pg.text_content("#solution"))

    # ---- the engines find a false final answer: reviewers skipped, repair at once ----
    fresh(pg, URL)
    C = solve(pg, "NORMENGINE: Solve sqrt(x + 3) = x - 3.")
    S = seq(C); print("  calls:", S)
    rep = [c for c in C if short(c["route"]) == "repair"]
    check("engine: the reviewers are skipped before the repair " + str(S), "repair" in S and "A" not in S[:S.index("repair")] and "B" not in S[:S.index("repair")])
    check("engine: the repair is told the engine's finding", rep and "(engine)" in rep[0]["prompt"] and "FALSE" in rep[0]["prompt"])
    check("engine: badge " + badge(pg), badge(pg) == "Corrected, then verified by 2 reviewers")
    fresh(pg, URL)
    C = solve(pg, "NORMENGINE2: Solve sqrt(x + 3) = x - 3.")
    S = seq(C); print("  calls:", S)
    check("engine2: still false after the one repair → no reviewer asked, no second repair", S.count("repair") == 1 and "A" not in S and "B" not in S)
    check("engine2: badge " + badge(pg), badge(pg) == "Not fully verified" and "Still open" in pg.text_content("#issuesBox"))
    check("engine2: the engine's finding is the open problem", "FALSE" in pg.text_content("#issuesBox"))

    # ---- flags tested by the engine ----
    fresh(pg, URL)
    C = solve(pg, "NORMDROP: Solve sqrt(x + 3) = x - 3.")
    S = seq(C); print("  calls:", S)
    chk = pg.text_content("#checksBox")
    check("drop: a critical flag whose engine test proves the solution's claim is dropped", "repair" not in S and badge(pg) == "Verified by 2 reviewers" and "dropped" in chk and "MARK-ISSUE-DROP" in chk)
    fresh(pg, URL)
    C = solve(pg, "NORMCONF: Solve sqrt(x + 3) = x - 3.")
    S = seq(C); print("  calls:", S)
    rep = [c for c in C if short(c["route"]) == "repair"]
    check("conf: a critical flag the engine confirms is repaired", len(rep) == 1 and "MARK-ISSUE-CONF" in rep[0]["prompt"])
    r = latest(pg); fl = [f for rd in r["normal"]["rounds"] for f in rd["blocking"]]
    check("conf: the flag is marked as confirmed by the engine", any(f["engine"] and "MARK-ISSUE-CONF" in f["issue"] for f in fl) or any("MARK-ISSUE-CONF" in f["issue"] and f["tested"] == "false" for rd in r["normal"]["rounds"] for rv in rd["reviewers"] for f in rv["flags"]))
    check("conf: badge " + badge(pg), badge(pg) == "Corrected, then verified by 2 reviewers")

    # ---- minor flags never block ----
    fresh(pg, URL)
    C = solve(pg, "NORMMINOR: Solve sqrt(x + 3) = x - 3.")
    S = seq(C)
    check("minor: a FLAG verdict with only a minor flag passes, no repair (raw LaTeX in its JSON read)", "repair" not in S and badge(pg) == "Verified by 2 reviewers" and "not blocking" in pg.text_content("#checksBox") and "MARK-ISSUE-MINOR" in pg.text_content("#checksBox"))

    # ---- still blocked after the one repair ----
    fresh(pg, URL)
    C = solve(pg, "NORMFAIL: Solve sqrt(x + 3) = x - 3.")
    S = seq(C); print("  calls:", S)
    iss = pg.text_content("#issuesBox")
    check("fail: one repair only, then both reviewers again", S.count("repair") == 1 and S.count("A") == 2 and S.count("B") == 2)
    check("fail: badge " + badge(pg), badge(pg) == "Not fully verified")
    check("fail: the open problem is listed (flags written as lines are read)", "Still open" in iss and "MARK-ISSUE-LINES" in iss)
    check("fail: the run says so", "not fully" in pg.text_content("#checkSummary").lower() or "still open" in pg.text_content("#checkSummary").lower())

    # ---- a reviewer that can't be read ----
    fresh(pg, URL)
    C = solve(pg, "NORMUNREAD: Solve sqrt(x + 3) = x - 3.")
    check("unread: never 'Verified' when a reviewer can't be read", badge(pg) == "Not fully verified" and "fixed" in pg.get_attribute("#solBadge", "class"))

    # ---- Vietnamese answer key; what the student knows ----
    fresh(pg, URL, lang="vi", present="key")
    C = solve(pg, "NORMOK: Giải phương trình sqrt(x + 3) = x - 3.")
    Bp = [c for c in C if short(c["route"]) == "B"][0]["prompt"]
    check("key: Vietnamese badge " + badge(pg), badge(pg) == "Đã kiểm · 2 người kiểm duyệt đều đạt")
    check("key: B checks the answer-key presentation, with NO LIMITS on methods", "4. THE PRESENTATION" in Bp and "never the methods" in Bp and "NO LIMITS" in Bp and "grade-9" not in Bp)
    check("key: the checking panel is in Vietnamese", "Người kiểm duyệt A" in pg.text_content("#checksBox") and "Máy kiểm từng bước" in pg.text_content("#checksBox"))
    fresh(pg, URL)
    C = solve(pg, "NORMOK: Solve sqrt(x + 3) = x - 3 (no limits).")
    Bp = [c for c in C if short(c["route"]) == "B"][0]["prompt"]
    check("nolimits: empty background → B is told NO LIMITS", "NO LIMITS" in Bp and "WITHIN WHAT THE STUDENT KNOWS" not in Bp)
    fresh(pg, URL)
    C = solve(pg, "NORMOK: Solve sqrt(x + 3) = x - 3 (grade 10).", bg="Grade 10 in Vietnam")
    Bp = [c for c in C if short(c["route"]) == "B"][0]["prompt"]; Rp = [c for c in C if short(c["route"]) == "resolve"][0]["prompt"]
    check("known: a background → B checks what the student knows (profile)", "WITHIN WHAT THE STUDENT KNOWS" in Bp and "STUDENT PROFILE" in Bp and "STUDENT PROFILE" in Rp)

    # ---- Stop during the reviewers ----
    fresh(pg, URL)
    C = solve(pg, "NORMSTOP: Solve sqrt(x + 3) = x - 3.", stop_when=lambda C: any(short(c["route"]) == "A" and not c["failed"] for c in C))
    n_after = len(calls(pg)); pg.wait_for_timeout(5000)
    check("stop: the run stops during the reviewers and makes no more calls", len(calls(pg)) == n_after and "Stopped" in pg.text_content("#runStatus"))

    check("no page errors " + str(errs[:3]), not errs)
    b.close()
print("ALL PASS" if ok else "SOME FAILED")
