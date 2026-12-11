"""Fast mode (#42) and the solve-mode selector, end to end with a mock Claude and the real algebra engine.

Needs: index.html copied to /home/claude/math-path-tutor.html, the harness at /home/claude/tests/harness.js.html,
the CDN libraries in /home/claude/t (see build.py), and the engine server:  cd engine-src && python3 ../dev-tests/server2.py
Run:   python3 e2e_fast_mode.py          (about 2 minutes; the 60 s deadline test waits for real)
       python3 e2e_fast_mode.py quick    (skips the 60 s test)

Checks
- selector: Normal is the default; the choice is remembered; the old Quick mode setting becomes Fast; Deep thinking
  can be picked (its own tests: e2e_deep_mode.py); labels follow the interface language
- Normal: the usual solve call, then 2 reviewers (A, and B with its own re-solve), no Fast prompt, the same History key as before
- Fast: one Claude call; the engine checks the answer while the steps stream; intake on the quick tier
- a failed check → exactly one repair call, told the engine's answer; a second failure → "check failed" + Normal button
- the 60 s cap with a slow mocked reply: stops at 60 s, says so, offers Normal mode (the button starts a Normal run)
- geometry: the note that geometry is better in Normal mode (and the hint under the selector)
- "What you already know": empty → NO LIMITS; filled → built on it with no profile call; a cached profile is reused;
  a method beyond it is flagged in the solution
"""
import json, re, sys, time
sys.path.insert(0, "/home/claude/a-literal-math-tutor/dev-tests")
import build
from playwright.sync_api import sync_playwright

QUICK = "quick" in sys.argv[1:]
URL = "file:///home/claude/test-fast.html"

def reply(answer, claim, steps, methods="- Squaring both sides when both are non-negative | known", checks=None, task=None):
    task = task if task is not None else {"part": "", "kind": "equation", "vars": ["x"], "goal": "sqrt(x + 3) = x - 3", "plain": "solve the equation"}
    checks = checks if checks is not None else [{"step": 2, "task": {"kind": "prove", "vars": ["x"], "goal": "(x - 3)**2 - (x + 3) = x**2 - 7*x + 6", "plain": "expand the square"}}]
    return ("<problem>Solve $\\sqrt{x+3} = x-3$.</problem>\n<task>" + json.dumps(task) + "</task>\n<methods>" + methods + "</methods>\n"
            "<answer>" + answer + "</answer>\n<claim>" + claim + "</claim>\n<steps>" + steps + "</steps>\n<checks>" + json.dumps(checks) + "</checks>")
GOOD = reply("$x = 6$", "x = 6", "1. Condition: $x \\ge 3$.\n2. Square both sides: $x + 3 = (x-3)^2$, so $x^2 - 7x + 6 = 0$.\n3. So $x = 1$ or $x = 6$; only $x = 6 \\ge 3$. Answer: $x = 6$.")
BAD = reply("$x = 1$ or $x = 6$", "x = 6; x = 1", "1. Square both sides: $x + 3 = (x-3)^2$, so $x^2 - 7x + 6 = 0$.\n2. So $x = 1$ or $x = 6$.")
NEWM = reply("$x = 6$", "x = 6", "1. Use **L'Hôpital's rule** (not needed, test only).\n2. Answer: $x = 6$.", methods="- Squaring both sides | known\n- L'Hôpital's rule | new: needed for the limit", checks=[])
GEOM = ("<problem>Prove that $AH \\perp BC$.</problem>\n<task>[]</task>\n<methods>- Angle chasing | known</methods>\n<answer>$AH \\perp BC$</answer>\n<claim></claim>\n"
        "<steps>1. $BE$ and $CF$ are altitudes, so $H$ is the orthocenter.\n2. Hence $AH \\perp BC$.</steps>\n<checks>[]</checks>")
REPLIES = {"FASTOK": GOOD, "FASTBAD": BAD, "FASTWORSE": BAD, "NEWMETHOD": NEWM, "GEOMQ": GEOM, "SLOWQ": GOOD}
SCENARIO = """(() => {
  const R = %s;
  const pick = (p) => Object.keys(R).find((k) => p.includes(k)) || "FASTOK";
  return { routes: [
    ["FAST MODE", (p) => { const k = pick(p); return k === "SLOWQ" ? new Promise((r) => setTimeout(() => r(R[k]), 75000)) : R[k]; }],
    ["failed an exact engine check", (p) => (pick(p) === "FASTWORSE" ? R.FASTWORSE : R.FASTOK)],
    ["Reply with only JSON", "{}"]
  ] };
})()""" % json.dumps(REPLIES)

ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label, flush=True)

def fresh(pg):
    pg.goto(URL); pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-auto-path', '0')"); pg.reload(); pg.wait_for_timeout(1200)

def pick_mode(pg, mode):
    pg.click('label.mode:has(input[value="%s"])' % mode, force=mode == "deep")

def calls(pg):
    return pg.evaluate("window.__calls.map((c) => ({ route: c.route, tier: c.tier || null, model: c.model || null, effort: c.effort || null, at: c.at, end: c.end || null, prompt: c.prompt }))")

def solve(pg, problem, bg="", mode="fast", wait_s=40):
    pick_mode(pg, mode)
    pg.fill("#problem", problem); pg.fill("#background", bg)
    n0 = len(calls(pg))
    t0 = time.time()
    pg.evaluate("document.querySelector('#form').requestSubmit()")
    for _ in range(wait_s * 4):
        pg.wait_for_timeout(250)
        st = pg.evaluate("[document.querySelector('#stopBtn').hidden, document.querySelector('#solBadge').textContent, document.querySelector('#runStatus').textContent]")
        if time.time() - t0 > 1.5 and st[0] and st[2]: break
    pg.wait_for_timeout(300)
    return calls(pg)[n0:], time.time() - t0

def badge(pg): return pg.text_content("#solBadge")
def note(pg): return pg.evaluate("(() => { const n = document.querySelector('#fastNote'); return n && !n.hidden ? n.innerText : ''; })()")
def solution(pg):  # the Markdown of the selected run, as saved
    return pg.evaluate("(() => { const r = Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).filter((r) => r && r.ctx && r.ctx.solution).sort((a, b) => b.updatedAt - a.updatedAt)[0]; return r ? r.ctx.solution : ''; })()")

build.build("test-fast.html", SCENARIO)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))

    # ---- the selector ----
    fresh(pg)
    check("selector: Normal is the default", pg.is_checked('input[name="solveMode"][value="normal"]'))
    check("selector: Deep thinking can be picked (no longer 'coming soon')", pg.is_enabled('input[value="deep"]') and not pg.query_selector('label.mode.soon'))
    pick_mode(pg, "deep")
    check("selector: clicking Deep thinking selects it", pg.is_checked('input[value="deep"]'))
    pick_mode(pg, "fast"); pg.reload(); pg.wait_for_timeout(800)
    check("selector: Fast is remembered after a reload", pg.is_checked('input[value="fast"]'))
    pick_mode(pg, "normal"); pg.reload(); pg.wait_for_timeout(800)
    check("selector: Normal is remembered after a reload", pg.is_checked('input[value="normal"]'))
    pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-quick', '1')"); pg.reload(); pg.wait_for_timeout(800)
    check("selector: the old Quick mode setting becomes Fast", pg.is_checked('input[value="fast"]'))
    check("selector: the Quick mode checkbox is gone", pg.query_selector("#quickMode") is None)
    pg.click("#settingsToggle"); pg.select_option("#lang", "vi"); pg.wait_for_timeout(200)
    labels = pg.evaluate("[...document.querySelectorAll('.mode')].flatMap((l) => [l.querySelector('strong').textContent, l.title])")
    check("selector: Vietnamese labels " + str(labels[:3]), labels[0] == "⚡ Nhanh" and "1–2 lượt Bình thường" in labels[5] and "20 giây" in labels[1])
    pg.select_option("#lang", "en"); pg.click("#settingsToggle"); pg.wait_for_timeout(200)
    labels = pg.evaluate("[...document.querySelectorAll('.mode')].flatMap((l) => [l.querySelector('strong').textContent, l.title])")
    check("selector: English labels " + str(labels[:3]), labels[0] == "⚡ Fast" and "1–2 Normal runs" in labels[5] and "20 s" in labels[1])
    pg.fill("#problem", "In triangle ABC with circumcircle (O), prove AH is perpendicular to BC."); pg.dispatch_event("#problem", "input")
    check("selector: the geometry hint shows in Fast mode", pg.is_visible("#modeGeoHint"))
    pick_mode(pg, "normal")
    check("selector: no geometry hint in Normal mode", not pg.is_visible("#modeGeoHint"))

    # ---- Normal mode: the solve call and its 2 reviewers ----
    fresh(pg)
    pg.evaluate("['#useAG','#useWeb'].forEach((s) => { const x = document.querySelector(s); if (x.checked) { x.checked = false; x.dispatchEvent(new Event('change')); } })")
    C, _ = solve(pg, "Solve x + 1 = 3.", mode="normal", wait_s=30)
    routes = [c["route"] for c in C]
    check("normal: solve call, then reviewers A and B (B re-solved on its own) " + str(routes), "solve" in routes and all(routes.count(r) == 1 for r in ("resolve", "reviewA", "reviewB")))
    check("normal: no Fast prompt", not any("FAST MODE" in c["prompt"] for c in C))
    check("normal: intake on the default tier", C and C[0]["tier"] == "default")
    check("normal: badge " + badge(pg), badge(pg) == "Verified by 2 reviewers")
    rec = pg.evaluate("Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).find((r) => r && r.key && r.ctx && /x \\+ 1 = 3/.test(r.ctx.problem || ''))")
    def hashstr(t):
        h = 2166136261
        for ch in t.encode("utf-16-le").decode("utf-16-le"):
            for unit in [ord(ch)] if ord(ch) < 0x10000 else [0xD800 + ((ord(ch) - 0x10000) >> 10), 0xDC00 + ((ord(ch) - 0x10000) & 0x3FF)]:
                h ^= unit; h = (h * 16777619) & 0xFFFFFFFF
        digits = "0123456789abcdefghijklmnopqrstuvwxyz"; s = ""
        while True:
            s = digits[h % 36] + s; h //= 36
            if not h: return s
    if rec:
        c = rec["ctx"]
        norm = re.sub(r"\s*([=+\-*/(),.;:$\\{}^_])\s*", r"\1", re.sub(r"\s+", " ", (c["problem"] or "").lower())).strip()
        old = hashstr("|".join([norm, c["lang"], rec["model"], "0", "0" if rec.get("examStyle") is False else "1", "0", "1" if rec.get("alt") else "0", (c.get("bg") or "").lower().strip(), (c.get("stuck") or "").strip(), "", "nolimit"]))
        check("normal: saved run has mode normal and the History key of before (%s = %s)" % (rec["key"], old), rec.get("mode") == "normal" and rec["key"] == old)
    else: check("normal: saved run found", False)

    # ---- Fast: one call, engine-verified ----
    fresh(pg)
    C, secs = solve(pg, "FASTOK: Solve sqrt(x + 3) = x - 3.")
    fastc = [c for c in C if "FAST MODE" in c["prompt"]]
    check("fast: intake on the quick tier", C and C[0]["tier"] == "quick")
    check("fast: exactly one Claude call in the run (%d)" % (len(C) - 1), len(fastc) == 1 and len(C) == 2)
    check("fast: Sonnet 5.5, low effort", fastc and fastc[0]["model"] == "claude-sonnet-5-5" and fastc[0]["effort"] == "low")
    posted = pg.evaluate("(window.__posted || []).filter((x) => x[0] === 'solve').map((x) => x[1])")
    check("fast: the engine starts on the answer before the call has finished (%s ms early)" % (fastc and posted and fastc[0]["end"] - posted[0]), fastc and posted and fastc[0]["end"] and posted[0] < fastc[0]["end"])
    check("fast: no reviewer, no web, no learning path", not any(c["route"] in ("verify", "resolve", "reviewA", "reviewB", "plan", "track") for c in C))
    check("fast: badge '%s' in %.1f s" % (badge(pg), secs), badge(pg) == "Fast · verified by the engine")
    checks_txt = pg.text_content("#checksBox")
    print("   checks:", checks_txt.replace("\n", " | ")[:400]); print("   solution:", solution(pg).replace("\n", " | ")[:400])
    check("fast: answer and step checked by the engine", "agrees with the engine" in checks_txt or "none is missing" in checks_txt)
    check("fast: solution shows the answer and steps", "$x = 6$" in solution(pg) and "Key ideas used" in solution(pg))
    check("fast: run card shows the mode", "Fast mode" in pg.inner_text("#solMeta"))
    check("fast: the learning path is not built automatically", pg.is_visible("#pathBtn"))
    rec = pg.evaluate("Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).find((r) => r && r.mode === 'fast')")
    check("fast: saved run remembers the mode", rec and rec.get("fast", {}).get("outcome") == "verified")
    C2, _ = solve(pg, "FASTOK: Solve sqrt(x + 3) = x - 3.")
    check("fast: the same problem in Fast mode is reused from History (%d calls)" % len(C2), len(C2) == 1)
    pg.evaluate("['#useAG','#useWeb'].forEach((s) => { const x = document.querySelector(s); if (x.checked) { x.checked = false; x.dispatchEvent(new Event('change')); } })")
    C3, _ = solve(pg, "FASTOK: Solve sqrt(x + 3) = x - 3.", mode="normal", wait_s=30)
    check("fast: a Normal solve of the same problem is not served from the Fast run", any(c["route"] == "solve" for c in C3))
    pg.evaluate("['#useAG'].forEach((s) => { const x = document.querySelector(s); if (!x.checked) { x.checked = true; x.dispatchEvent(new Event('change')); } })")

    # ---- engines off (or not loaded yet): the answer is still substituted back with math.js ----
    fresh(pg)
    pg.evaluate("(() => { const x = document.querySelector('#useAG'); x.checked = false; x.dispatchEvent(new Event('change')); })()")
    C, _ = solve(pg, "FASTOK: Solve sqrt(x + 3) = x - 3.")
    check("no engines: badge '%s' (math.js substitution)" % badge(pg), badge(pg) == "Fast · checked numerically")
    fresh(pg)
    pg.evaluate("(() => { const x = document.querySelector('#useAG'); x.checked = false; x.dispatchEvent(new Event('change')); })()")
    C, _ = solve(pg, "FASTWORSE: Solve sqrt(x + 3) = x - 3.")
    check("no engines: a wrong root fails the substitution, one repair (%d calls), badge '%s'" % (len(C) - 1, badge(pg)), len(C) == 3 and badge(pg) == "Fast · check failed")

    # ---- a failed check → one repair ----
    fresh(pg)
    C, secs = solve(pg, "FASTBAD: Solve sqrt(x + 3) = x - 3.")
    rep = [c for c in C if "failed an exact engine check" in c["prompt"]]
    check("repair: exactly one repair call (%d calls)" % (len(C) - 1), len(rep) == 1 and len(C) == 3)
    check("repair: told the engine's answer and the failing value", rep and "engine's answer is $6$" in rep[0]["prompt"] and "x = 1" in rep[0]["prompt"])
    check("repair: badge '%s' in %.1f s" % (badge(pg), secs), badge(pg) == "Fast · corrected, then verified")
    print("   issues:", pg.text_content("#issuesBox").replace("\n", " | ")[:300])
    check("repair: the first draft's error is listed", "first draft" in pg.text_content("#issuesBox").lower())

    fresh(pg)
    C, _ = solve(pg, "FASTWORSE: Solve sqrt(x + 3) = x - 3.")
    check("repair fails: still one repair only (%d calls)" % (len(C) - 1), len([c for c in C if "failed an exact engine check" in c["prompt"]]) == 1 and len(C) == 3)
    check("repair fails: badge '%s'" % badge(pg), badge(pg) == "Fast · check failed")
    check("repair fails: note offers Normal mode: " + note(pg)[:80], "Normal mode" in note(pg) and pg.is_visible("#fastNote button"))
    n0 = len(calls(pg))
    pg.evaluate("['#useAG','#useWeb'].forEach((s) => { const x = document.querySelector(s); if (x.checked) { x.checked = false; x.dispatchEvent(new Event('change')); } })")
    pg.click("#fastNote button"); pg.wait_for_timeout(6000)
    after = calls(pg)[n0:]
    check("repair fails: the button starts a Normal run " + str([c["route"] for c in after]), any(c["route"] == "solve" for c in after) and not any("FAST MODE" in c["prompt"] for c in after))

    # ---- geometry ----
    fresh(pg)
    C, _ = solve(pg, "GEOMQ: In triangle ABC with circumcircle (O), altitudes BE and CF meet at H. Prove that AH is perpendicular to BC.")
    check("geometry: badge '%s'" % badge(pg), badge(pg) == "Fast · not checked")
    check("geometry: note says geometry is better in Normal mode: " + note(pg)[:70], "Geometry is usually better in Normal mode" in note(pg))

    # ---- "What you already know" ----
    fresh(pg)
    C, _ = solve(pg, "FASTOK: Solve sqrt(x + 3) = x - 3.", bg="")
    f = [c for c in C if "FAST MODE" in c["prompt"]][0]["prompt"]
    check("background empty: NO LIMITS, no profile call", "NO LIMITS" in f and not any("Work out exactly what this student already knows" in c["prompt"] for c in C))
    fresh(pg)
    C, _ = solve(pg, "FASTOK: Solve sqrt(x + 3) = x - 3.", bg="Grade 9 in Vietnam: quadratic equations, no derivatives yet.")
    f = [c for c in C if "FAST MODE" in c["prompt"]][0]["prompt"]
    check("background given: built on it, no profile call", "Grade 9 in Vietnam: quadratic equations" in f and "Build the solution only from what the student knows" in f and "NO LIMITS" not in f and not any("Work out exactly" in c["prompt"] for c in C))
    check("background given: one call only (%d)" % (len(C) - 1), len(C) == 2)
    fresh(pg)
    pg.evaluate("""localStorage.setItem('mpt-profiles-v1', JSON.stringify({ 'w|English|grade 9 in vietnam.': { t: Date.now(), profile: { summary: 'Grade 9, Vietnam', knows: '- Quadratic formula\\n- Vieta CACHEDKNOWS', gaps: '', conventions: '' } } }))""")
    C, _ = solve(pg, "FASTOK: Solve sqrt(x + 3) = x - 3.", bg="Grade 9 in Vietnam.")
    f = [c for c in C if "FAST MODE" in c["prompt"]][0]["prompt"]
    check("background: a profile worked out before is reused", "CACHEDKNOWS" in f)
    fresh(pg)
    C, _ = solve(pg, "NEWMETHOD: Solve sqrt(x + 3) = x - 3.", bg="Grade 9 in Vietnam.")
    check("background: a method beyond it is flagged", "Beyond what you've learnt:** L'Hôpital's rule (needed for the limit)" in solution(pg))

    # ---- the 60 s cap ----
    if not QUICK:
        fresh(pg)
        C, secs = solve(pg, "SLOWQ: Solve sqrt(x + 3) = x - 3.", wait_s=90)
        check("deadline: stopped after %.1f s (60 s cap + intake)" % secs, 59 <= secs <= 66)
        check("deadline: badge '%s'" % badge(pg), badge(pg) == "Fast · out of time")
        check("deadline: says so and offers Normal mode: " + note(pg)[:70], "ran out of time" in note(pg) and pg.is_visible("#fastNote button"))
        check("deadline: status line " + pg.inner_text("#runStatus")[:60], "ran out of time" in pg.inner_text("#runStatus"))

    check("no page errors " + str(errs[:3]), not errs)
    b.close()
print("ALL PASS" if ok else "SOME FAILED")
