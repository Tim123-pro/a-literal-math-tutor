"""Engine tools for Deep (2.2.0, session E1 of claude/engine-tools-plan.md): Claude hands small jobs to the engines
while it solves. Mock Claude (the harness runs the page's tools when a route answers {rounds: [[{name, input}]], text})
and the REAL engines (server2.py on 8766).

Run:  python3 e2e_engine_tools.py [OLD.html]     (OLD: also measures an older page on the same scenarios)

Checks
- algebra (sqrt(x + 3) = x - 3, Deep): the main solve call is offered solve, check, sympy, numeric (no geometry tools);
  the engine answers each job for real (solve → x = 6 exact, check → proven and false with a counterexample,
  sympy → computed), two calls of one round run together; the jobs are logged in the checking panel, the tool rounds
  are metered into the token estimate, the solution text is the text after the last tool call; same Claude calls
  as with the tools off (A/B)
- the 7th call in one answer is refused ("write the answer now"); a repeated job comes from the cache
- geometry (MPK, h11, Vietnamese, Deep): geo_check (IJ ⊥ AG true, a false claim false), geo_ideas (the mined lemmas),
  geo_prove (the goal from the givens, then with IJ ⊥ AG assumed and D' added); the formal statement is in the prompt
- tools off (window.__TOOLS_TEST = {deep: false}): no tools, no ENGINE TOOLS block (the A/B baseline)
Prints calls, estimated tokens and time per page for the A/B table.
"""
import json, os, sys, time
sys.path.insert(0, "/home/claude/a-literal-math-tutor/dev-tests")
import build
import e2e_deep_mode as DM
import e2e_deep_mpk as MPK
from playwright.sync_api import sync_playwright

ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label, flush=True)

ALG_ROUNDS = [
    [{"name": "solve", "input": {"kind": "equation", "vars": ["x"], "goal": "sqrt(x + 3) = x - 3"}},
     {"name": "check", "input": {"claims": [{"claim": "(x - 1)*(x - 6) = x**2 - 7*x + 6", "vars": ["x"]}, {"claim": "sqrt(1 + 3) = 1 - 3"}]}}],
    [{"name": "sympy", "input": {"code": "x = symbols('x')\nanswer = solve(x**2 - 7*x + 6, x)", "purpose": "roots of the quadratic"}},
     {"name": "numeric", "input": {"op": "evaluate", "items": [{"expr": "sqrt(x + 3) - (x - 3)", "vars": {"x": 6}}]}},
     {"name": "solve", "input": {"kind": "equation", "vars": ["x"], "goal": "sqrt(x + 3) = x - 3"}}],
    [{"name": "numeric", "input": {"op": "evaluate", "items": [{"expr": str(k), "vars": {}}]}} for k in range(3)]
]
GEO_ROUNDS = [
    [{"name": "geo_check", "input": {"claims": ["perp i j a g", "perp i j d h", "cyclic a b c d"]}},
     {"name": "geo_ideas", "input": {}}],
    [{"name": "geo_prove", "input": {"goal": "cyclic e f j k"}},
     {"name": "geo_prove", "input": {"goal": "cyclic e f j k", "assume": ["perp i j a g"], "newpoints": {"construction": "m = LCOther(d, h, i, d, d)", "points": ["m"], "facts": "coll d h m, cong i m i d"}}}]
]

def with_tools(scenario, needle, rounds, text_js, off=False):
    """prepend a route that answers the main solve call with tool rounds, then the usual text"""
    return ("(() => { const S = %s; %s const R = %s; S.routes.unshift([%s, (p) => { const t = (%s)(p); "
            "return p.includes('ENGINE TOOLS') ? { rounds: R, text: t } : t; }]); return S; })()") % (
        scenario, "window.__TOOLS_TEST = { deep: false };" if off else "", json.dumps(rounds), json.dumps(needle), text_js)

def run(page_file, name, scenario, problem, bg="", lang=None, wait_s=300):
    saved = build.page
    build.page = open(page_file).read()
    build.build(name, scenario)
    build.page = saved
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
        pg = b.new_page(viewport={"width": 1100, "height": 900}); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto("file:///home/claude/" + name)
        pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-auto-path', '0'); localStorage.setItem('mpt-use-web', '0')" + ("; localStorage.setItem('mpt-lang', '%s')" % lang if lang else ""))
        pg.reload(); pg.wait_for_timeout(1500)
        pg.click('label.mode:has(input[value="deep"])')
        pg.fill("#problem", problem); pg.fill("#background", bg)
        t0 = time.time()
        pg.evaluate("document.querySelector('#form').requestSubmit()")
        for _ in range(4 * wait_s):
            pg.wait_for_timeout(250)
            st = pg.evaluate("[document.querySelector('#stopBtn').hidden, document.querySelector('#runStatus').textContent]")
            if time.time() - t0 > 3 and st[0] and st[1]: break
        secs = time.time() - t0
        pg.wait_for_timeout(500)
        C = pg.evaluate("window.__calls.map((c) => ({ route: c.route, prompt: c.prompt, tools: c.tools, toolResults: c.toolResults || null, at: c.at }))")
        r = pg.evaluate("(() => Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).filter((r) => r && r.ctx && r.ctx.solution).sort((a, b) => b.updatedAt - a.updatedAt)[0] || {})()")
        panel = pg.evaluate("(() => { const n = document.querySelector('#toolBlock'); return n && !n.hidden ? n.innerText : ''; })()")
        badge = pg.text_content("#solBadge")
        b.close()
    u = r.get("usage") or {}
    print("RESULT %-34s %2d calls  ~%6d tokens in  ~%5d out  %3d tool rounds  %4.0f s  %s" % (name, u.get("calls", 0), u.get("tin", 0), u.get("tout", 0), u.get("rounds", 0) or 0, secs, badge), flush=True)
    return {"C": C, "r": r, "u": u, "secs": secs, "badge": badge, "panel": panel, "errs": errs}

def results(R, tool):
    out = []
    for c in R["C"]:
        for rnd in c["toolResults"] or []:
            out += [x for x in rnd if x["name"] == tool]
    return out

if __name__ == "__main__":
    NEW = "/home/claude/math-path-tutor.html"
    pages = sys.argv[1:] + [NEW]
    ALG_PROBLEM = "Solve $\\sqrt{x+3} = x - 3$. DEEPOK TOOLS"
    alg_text = "(p) => D.NSOL".replace("D.NSOL", json.dumps(DM.NSOL))
    rows = []
    for pf in pages:
        tag = "new" if pf == NEW else "old"
        on = run(pf, "test-tools-alg-%s.html" % tag, with_tools(DM.SCENARIO, "You are an outstanding, careful mathematics teacher", ALG_ROUNDS, alg_text), ALG_PROBLEM)
        rows.append(("algebra, tools on", pf, on))
        if pf == NEW:
            off = run(pf, "test-tools-alg-off.html", with_tools(DM.SCENARIO, "You are an outstanding, careful mathematics teacher", ALG_ROUNDS, alg_text, off=True), ALG_PROBLEM.replace("TOOLS", "TOOLSOFF"))
            rows.append(("algebra, tools off", pf, off))
    geo_text = "(p) => %s" % json.dumps(MPK.md(MPK.COORD_LINES))
    for pf in pages:
        tag = "new" if pf == NEW else "old"
        g = run(pf, "test-tools-geo-%s.html" % tag, with_tools(MPK.SCENARIO, "You are an outstanding, careful mathematics teacher", GEO_ROUNDS, geo_text), MPK.PROBLEM, lang="vi", wait_s=400)
        rows.append(("geometry MPK, tools on", pf, g))
        if pf == NEW:
            goff = run(pf, "test-tools-geo-off.html", with_tools(MPK.SCENARIO, "You are an outstanding, careful mathematics teacher", GEO_ROUNDS, geo_text, off=True), MPK.PROBLEM + " ", lang="vi", wait_s=400)
            rows.append(("geometry MPK, tools off", pf, goff))

    # ---- checks on the new page ----
    solve = [c for c in on["C"] if "You are an outstanding, careful mathematics teacher" in c["prompt"]]
    check("algebra: the main solve call is offered the engine tools %s" % (solve and solve[0]["tools"]), solve and solve[0]["tools"] and {"solve", "check", "sympy", "numeric"} <= set(solve[0]["tools"]) and not any(t.startswith("geo") for t in solve[0]["tools"]))
    check("algebra: the prompt has the ENGINE TOOLS block, never asks to mention tools", solve and "ENGINE TOOLS" in solve[0]["prompt"] and "Never mention the tools in the solution" in solve[0]["prompt"])
    s = results(on, "solve")
    check("solve: the real engine solves it exactly (x = 6) " + str(s[:1])[:200], s and s[0].get("result", {}).get("status") in ("solved_exact", "solved_recognised") and "'6'" in str(s[0]["result"].get("solutions")))
    ch = results(on, "check")
    chr_ = ch and ch[0].get("result", {}).get("results") or []
    check("check: the identity is proven, the false claim is false " + str(chr_)[:200], len(chr_) == 2 and chr_[0]["result"] == "proven" and chr_[1]["result"] == "false")
    py = results(on, "sympy")
    check("sympy: the program runs in the engine " + str(py[:1])[:160], py and py[0].get("result", {}).get("status") == "computed")
    nu = results(on, "numeric")
    check("numeric: math.js evaluates (sqrt(9) - 3 = 0)", nu and isinstance(nu[0].get("result"), list) and nu[0]["result"][0].get("value") == 0)
    st = on["r"].get("engineTools") or {}
    check("cache: the repeated solve job comes from the cache (%s)" % st, st.get("cached", 0) >= 1)
    capped = [x for x in results(on, "numeric") if "tool budget" in str(x.get("error", ""))]
    check("cap: calls after the 6th in one answer are refused with 'write the answer now' (%d refused)" % len(capped), len(capped) == 2)
    tl = [x[0] for x in on["r"].get("toolLog") or []]
    check("the jobs are listed in the checking panel's log " + str(tl), "engine solve" in tl and "engine check" in tl and "engine sympy" in tl)
    check("tool rounds are metered into the token estimate (%s rounds, %s vs %s tokens in)" % (on["u"].get("rounds"), on["u"].get("tin"), off["u"].get("tin")), (on["u"].get("rounds") or 0) == 3 and on["u"]["tin"] > off["u"]["tin"])
    md = (on["r"].get("ctx") or {}).get("solution", ""); md_off = (off["r"].get("ctx") or {}).get("solution", "")
    check("the solution is the same as with the tools off (the text after the tools), verified: " + on["badge"], md and md == md_off.replace("TOOLSOFF", "TOOLS") and ((on["r"].get("deep") or {}).get("outcome") in ("verified", "fixed")))
    check("A/B: the same number of Claude calls with the tools on and off (%d vs %d)" % (on["u"].get("calls", 0), off["u"].get("calls", 0)), on["u"].get("calls") == off["u"].get("calls"))
    soff = [c for c in off["C"] if "You are an outstanding, careful mathematics teacher" in c["prompt"]]
    check("tools off: no tools and no ENGINE TOOLS block", soff and not soff[0]["tools"] and "ENGINE TOOLS" not in soff[0]["prompt"])

    gs = [c for c in g["C"] if "You are an outstanding, careful mathematics teacher" in c["prompt"]]
    check("geometry: geo_check, geo_prove, geo_ideas offered, formal statement in the prompt " + str(gs and gs[0]["tools"]), gs and {"geo_check", "geo_prove", "geo_ideas"} <= set(gs[0]["tools"] or []) and "FORMAL STATEMENT for the geometry tools" in gs[0]["prompt"] and "LCOther(g, h, o, a, g)" in gs[0]["prompt"])
    gc = results(g, "geo_check")
    gcr = gc and (gc[0].get("result") or {}).get("results") or []
    check("geo_check: IJ ⊥ AG and IJ ⊥ DH true, ABCD cyclic false " + str(gcr), [x["result"] for x in gcr] == ["true", "true", "false"])
    gi = results(g, "geo_ideas")
    gil = gi and (gi[0].get("result") or {}).get("lemmas") or []
    check("geo_ideas: the mined lemmas come back at once (%d, IJ ⊥ AG among them)" % len(gil), gil and any(set(x["pred"].split()) >= {"perp", "i", "j", "a", "g"} for x in gil))
    gp = results(g, "geo_prove")
    gps = [(x.get("result") or {}).get("status") for x in gp]
    check("geo_prove: from the givens not proven, with IJ ⊥ AG assumed and D' added PROVEN " + str(gps), gps == ["not_proven", "proven"])
    gmd = (g["r"].get("ctx") or {}).get("solution", "")
    check("geometry: verified, the coordinate solution kept: " + g["badge"], "MARK-COORD" in gmd and ((g["r"].get("deep") or {}).get("outcome") in ("verified", "fixed")))
    check("geometry A/B: the same Claude calls (%d vs %d)" % (g["u"].get("calls", 0), goff["u"].get("calls", 0)), g["u"].get("calls") == goff["u"].get("calls"))
    check("no page errors " + str(on["errs"][:2] + g["errs"][:2] + off["errs"][:2] + goff["errs"][:2]), not (on["errs"] or g["errs"] or off["errs"] or goff["errs"]))
    print("\nA/B (mock Claude, real engines):")
    for label, pf, x in rows:
        et = x["r"].get("engineTools") or {}
        print("  %-26s %-28s calls %2d  tokens in ~%6d  tool calls %2d  tool rounds %d  engine time in tools %5.1f s  wall %4.0f s" % (label, os.path.basename(pf), x["u"].get("calls", 0), x["u"].get("tin", 0), et.get("calls", 0), x["u"].get("rounds", 0) or 0, et.get("seconds", 0), x["secs"]))
    print("ALL PASS" if ok else "SOME FAILED")
