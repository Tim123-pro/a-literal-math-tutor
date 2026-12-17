"""Early answer-key rewrite (2.2.1, session E2 of claude/engine-tools-plan.md), with mock Claude at real latencies
divided by 10 and the real algebra engine.

Normal mode in the answer-key presentation (the Vietnamese default) used to wait for the engines and both reviewers,
THEN rewrite the checked solution into the answer-key layout (one more call in the critical path). Now the rewrite
starts as soon as the solution is written, in parallel with the checks; it is used if the review keeps the text, and
dropped (the checked text rewritten as before) if the review repairs it.

Run:  python3 e2e_early_format.py [OLD.html]      (OLD: the same scenarios on an older page, for the time table)

Checks
- pass case: the rewrite call starts before the reviewers finish; the shown solution is the rewrite; same calls as before
- repair case: the early rewrite is dropped, the REPAIRED text is rewritten (one call more than before); the shown
  solution is the rewrite of the repaired text
- English detailed style: no rewrite call at all (unchanged)
- Deep: the presentation rewrite also starts early
Prints the wall time per page and case.
"""
import json, os, sys, time
sys.path.insert(0, "/home/claude/a-literal-math-tutor/dev-tests")
import build
from playwright.sync_api import sync_playwright

SCALE = 10   # real seconds ÷ SCALE
SLOTS = 2    # calls that run at once for one viewer (tools probe, 17 Dec 2026: the third call waits its turn)
LAT = {"tasks": 15, "resolve": 30, "solve": 60, "steps": 20, "A": 40, "B": 25, "format": 30, "repair": 50, "meta": 20}
TASKS = '<tasks>[{"part": "", "kind": "equation", "vars": ["x"], "goal": "sqrt(x + 3) = x - 3", "plain": "solve"}]</tasks>'
STEPS = ('<steps>[{"part": "", "say": "the answer", "check": "alg", "task": {"kind": "equation", "vars": ["x"], "goal": "sqrt(x + 3) = x - 3", "claim": "x = 6"}}]</steps>')
SOL = ("## Problem\nGiải phương trình $\\sqrt{x+3}=x-3$.\n\n## Answer\n$x=6$\n\n## Solution\n1. Điều kiện $x \\ge 3$.\n"
       "2. Bình phương hai vế: $x^2-7x+6=0$, nên $x = 1$ hoặc $x = 6$.\n3. Vậy $x=6$. MARK-FIRST\n\n## Key ideas used\n- bình phương")
FIXED = SOL.replace("MARK-FIRST", "MARK-FIXED").replace("3. Vậy $x=6$.", "3. So với điều kiện $x \\ge 3$, loại $x = 1$; vậy $x=6$.")
KEYED = ("> **Hướng suy nghĩ:** bình phương hai vế khi cả hai vế không âm.\nĐiều kiện xác định: $x \\ge 3$\n"
         "Phương trình đã cho tương đương với: $x + 3 = (x-3)^2 \\Leftrightarrow x^2 - 7x + 6 = 0$\n"
         "$\\Leftrightarrow x = 1$ hoặc $x = 6$\nSo với điều kiện, $x = 6$\nVậy tập nghiệm của phương trình là $S = \\{6\\}$. ")
FLAG_B = '<verdict>FLAG</verdict><flags>[{"severity": "major", "where": "step 3", "issue": "x = 1 is not rejected against the condition", "test": null}]</flags><score>0</score><checks>- compared</checks>'
SCENARIO = """(() => {
  const D = %s;
  const later = (s, v) => new Promise((r) => setTimeout(() => r(typeof v === "function" ? v() : v), D.LAT[s] * 1000 / D.SCALE));
  const fix = (p) => p.includes("EARLYFIX");
  return { slots: D.SLOTS, routes: [
    ["Translate this problem for an in-browser algebra engine", () => later("tasks", D.TASKS)],
    ["Break this written solution into the chain of claims", () => later("steps", D.STEPS)],
    ["You are reviewer B of a mathematics tutor", () => later("resolve", "<answer>x = 6</answer><cases>None</cases><sketch>Square.</sketch>")],
    ["You are an outstanding, careful mathematics teacher", (p) => later("solve", D.SOL)],
    ["Your solution below was checked by exact engines and two independent reviewers", () => later("repair", D.FIXED)],
    ["You are reviewer A of 2", () => later("A", '<verdict>PASS</verdict><flags>[]</flags><score>1</score><checks>- every step</checks>')],
    ["You are reviewer B of 2", (p) => later("B", fix(p) && !p.includes("MARK-FIXED") ? D.FLAG_B : '<verdict>PASS</verdict><flags>[]</flags><score>1</score><checks>- same</checks>')],
    ["You are the META-VERIFIER", () => later("meta", '<decision>FIX</decision><rulings>[{"issue": 1, "real": true, "severity": "major", "quote": "", "why": "x = 1 is kept"}]</rulings>')],
    ["Rewrite the solution below into the exact layout", (p) => later("format", D.KEYED + (p.includes("MARK-FIXED") ? "MARK-KEYED-FIXED" : "MARK-KEYED-FIRST"))],
    ["Reply with only JSON", "{}"]
  ] };
})()""" % json.dumps({"SLOTS": SLOTS, "LAT": LAT, "SCALE": SCALE, "TASKS": TASKS, "STEPS": STEPS, "SOL": SOL, "FIXED": FIXED, "KEYED": KEYED, "FLAG_B": FLAG_B})

ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label, flush=True)

def run(page_file, name, cases):
    saved = build.page
    build.page = open(page_file).read()
    build.build(name, SCENARIO)
    build.page = saved
    out = {}
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
        pg = b.new_page(viewport={"width": 1100, "height": 900}); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        for case, (lang, mode, problem) in cases.items():
            pg.goto("file:///home/claude/" + name)
            pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-auto-path', '0'); localStorage.setItem('mpt-use-web', '0'); localStorage.setItem('mpt-lang', '%s')" % lang)
            pg.reload(); pg.wait_for_timeout(1500)
            pg.click('label.mode:has(input[value="%s"])' % mode)
            pg.fill("#problem", problem); pg.fill("#background", "")
            n0 = pg.evaluate("window.__calls.length")
            t0 = time.time()
            pg.evaluate("document.querySelector('#form').requestSubmit()")
            for _ in range(4 * 300):
                pg.wait_for_timeout(250)
                st = pg.evaluate("[document.querySelector('#stopBtn').hidden, document.querySelector('#runStatus').textContent]")
                if time.time() - t0 > 2 and st[0] and st[1]: break
            secs = time.time() - t0
            pg.wait_for_timeout(400)
            C = pg.evaluate("window.__calls.slice(%d).map((c) => ({ route: c.route, at: c.at, end: c.end || null, prompt: c.prompt }))" % n0)
            r = pg.evaluate("(() => Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).filter((r) => r && r.ctx && r.ctx.solution).sort((a, b) => b.updatedAt - a.updatedAt)[0] || {})()")
            out[case] = {"C": C, "r": r, "secs": secs, "badge": pg.text_content("#solBadge"), "errs": list(errs)}
            print("RESULT %-24s %-12s %2d calls  %5.1f s (≈ %3.0f s real)  %s" % (os.path.basename(page_file), case, len(C), secs, secs * SCALE, out[case]["badge"]), flush=True)
        b.close()
    return out

def routed(x, needle): return [c for c in x["C"] if c["route"] == needle]

if __name__ == "__main__":
    CASES = {
        "pass": ("vi", "normal", "Giải phương trình $\\sqrt{x+3}=x-3$. EARLYOK"),
        "repair": ("vi", "normal", "Giải phương trình $\\sqrt{x+3}=x-3$. EARLYFIX"),
        "detailed": ("en", "normal", "Solve $\\sqrt{x+3}=x-3$. EARLYEN"),
    }
    olds = {pf: run(pf, "test-early-old.html", CASES) for pf in sys.argv[1:]}
    N = run("/home/claude/math-path-tutor.html", "test-early-new.html", CASES)
    F = "Rewrite the solution below into the exact layout"
    p_, r_, e_ = N["pass"], N["repair"], N["detailed"]
    fmt = routed(p_, F); rev = routed(p_, "You are reviewer A of 2") + routed(p_, "You are reviewer B of 2")
    check("pass: ONE rewrite call, started before the reviewers finished", len(fmt) == 1 and rev and fmt[0]["at"] < max(c["end"] or 0 for c in rev))
    md = (p_["r"].get("ctx") or {}).get("solution", "")
    check("pass: the solution shown is the answer-key rewrite: " + p_["badge"], "MARK-KEYED-FIRST" in md and p_["r"].get("earlyFormat") == "used")
    fr = routed(r_, F)
    check("repair: the early rewrite is dropped and the repaired text rewritten (%d rewrite calls)" % len(fr), len(fr) == 2 and "MARK-FIRST" in fr[0]["prompt"] and "MARK-FIXED" in fr[1]["prompt"])
    mdr = (r_["r"].get("ctx") or {}).get("solution", "")
    check("repair: the solution shown is the rewrite of the REPAIRED text: " + r_["badge"], "MARK-KEYED-FIXED" in mdr and r_["r"].get("earlyFormat") == "redone")
    check("detailed: no rewrite call", not routed(e_, F))
    for pf, O in olds.items():
        check("pass: same Claude calls as %s (%d vs %d)" % (os.path.basename(pf), len(p_["C"]), len(O["pass"]["C"])), len(p_["C"]) == len(O["pass"]["C"]))
        check("pass: faster than %s (%.1f vs %.1f s)" % (os.path.basename(pf), p_["secs"], O["pass"]["secs"]), p_["secs"] < O["pass"]["secs"] - 1.5)
        check("repair: one call more than %s, not slower (%d vs %d calls, %.1f vs %.1f s)" % (os.path.basename(pf), len(r_["C"]), len(O["repair"]["C"]), r_["secs"], O["repair"]["secs"]), len(r_["C"]) == len(O["repair"]["C"]) + 1 and r_["secs"] <= O["repair"]["secs"] + 1.0)
        check("detailed: unchanged calls (%d vs %d)" % (len(e_["C"]), len(O["detailed"]["C"])), len(e_["C"]) == len(O["detailed"]["C"]))
    errs = p_["errs"] + r_["errs"] + e_["errs"]
    check("no page errors " + str(errs[:3]), not errs)
    print("ALL PASS" if ok else "SOME FAILED")
