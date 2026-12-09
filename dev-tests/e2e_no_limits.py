"""Empty "What you already know" (and no documents): no profile call, and the solve prompt says NO LIMITS.
With a background: the profile call runs and the solve prompt builds on what the student knows.
Page: build.build('test-nolimits.html', SCENARIO) with the scenario below (records every prompt)."""
from playwright.sync_api import sync_playwright
URL = "file:///home/claude/test-nolimits.html"
SCENARIO = """{"routes":[["", (p) => { (window.__P = window.__P || []).push(p); return p.includes("Reply with only JSON") ? "{}" : "## Problem\\nSolve x+1=3.\\n\\n## Answer\\n$x=2$\\n\\n## Solution\\n$x=3-1=2$."; }]]}"""
PROFILE = "Work out exactly what this student already knows"
ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label)

def solve(pg, bg):
    pg.goto(URL); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_timeout(1500)
    pg.evaluate("['#useAG','#useWeb'].forEach((s) => { const b = document.querySelector(s); if (b && b.checked) { b.checked = false; b.dispatchEvent(new Event('change')); } })")
    pg.fill("#problem", "Solve x + 1 = 3."); pg.fill("#background", bg)
    pg.evaluate("window.__P = []; document.querySelector('#form').requestSubmit()")
    for _ in range(40):
        pg.wait_for_timeout(500)
        P = pg.evaluate("window.__P || []")
        if any("TASK: Solve the problem completely" in p for p in P): break
    pg.wait_for_timeout(800)
    return pg.evaluate("window.__P || []")

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    P = solve(pg, "")
    sv = [x for x in P if "TASK: Solve the problem completely" in x]
    check("empty: no profile call (%d prompts)" % len(P), not any(PROFILE in x for x in P))
    check("empty: solve prompt says NO LIMITS / most effective method", sv and "NO LIMITS" in sv[0] and "most effective and suitable method" in sv[0])
    check("empty: no 'assume a strong high-school student'", sv and "strong high-school student" not in sv[0])
    summary = pg.evaluate("(document.body.textContent.match(/What you already know.{0,5}is empty[^\\n]*/) || [''])[0]")
    check("empty: profile summary shown: " + summary[:90], "no limit on methods" in summary)
    P = solve(pg, "Grade 9 in Vietnam: quadratic equations and Vieta.")
    sv = [x for x in P if "TASK: Solve the problem completely" in x]
    check("background: profile call runs", any(PROFILE in x for x in P))
    check("background: solve prompt builds on what the student knows, no NO LIMITS", sv and "Build the solution from what the student knows" in sv[0] and "NO LIMITS" not in sv[0])
    check("no page errors " + str(errs[:2]), not errs)
    b.close()
print("ALL PASS" if ok else "SOME FAILED")
