"""Research while solving (2.9.0, claude/research-loop-brief.md), end to end with a mock Claude, a mock web search
(harness: scenario.web) and the REAL algebra engine (server2.py on 8766). Same setup as e2e_ineq_steps.py.
Run:  python3 e2e_research_loop.py [OLD.html]      (OLD: the web-off run on an older page, for the A/B table; ~4 min)

Problem: a^3 + b^3 + c^3 >= 3abc (a, b, c > 0). The draft has a FALSE step; the ordinary repair keeps it (stuck).
A  Normal, web on: research starts only after the ordinary repair (the gap survived it); the reading call gets the
   search results; the engine PROVES the found identity and REFUTES the found false lemma (dropped, reported); the next
   repair gets the identity, never the false lemma; Claude then says a fact is missing (<missing>Schur…</missing>), the
   loop researches that too (a second research round: no fixed number), the next repair gets Schur's inequality
   (proved by the engine), the solution passes; sources panel "Found while solving.", checking panel lines.
B  budget: the same with a tiny token cap: no research round starts (stop "budget"), same Claude calls as web off.
C  web off: exactly today's path (1 repair, "not fully verified"); same calls/prompts as the old page.
D  no-progress guard: the web finds nothing: 3 searches with 3 different queries, then the gap is reported open;
   no reading call, no extra repair.
E  Deep, web on: the research tool is offered to the solve call and answers it; after attempt 1 and the (empty)
   escalation the loop repairs the solution with what research found; Deep's cap is never hit.
"""
import json, sys, time, os
sys.path.insert(0, "/home/claude/a-literal-math-tutor/dev-tests")
import build
import e2e_deep_mode as DM   # its valid planner reply (Deep with attempts: 1 plans once, then solves nothing more)
from playwright.sync_api import sync_playwright

V = '["a:positive", "b:positive", "c:positive"]'
TASKS = '<tasks>[{"part": "", "kind": "prove", "vars": %s, "goal": "a**3+b**3+c**3 >= 3*a*b*c", "plain": "prove"}]</tasks>' % V
def step(say, goal):
    return '{"part": "", "say": "%s", "check": "alg", "task": {"kind": "prove", "vars": %s, "goal": "%s"}}' % (say, V, goal)
STEPS_BAD = "<steps>[" + ",".join([step("key estimate", "a**3+b**3+c**3 >= 3*a*b*c + (a-b)**2*(a+b+c)"), step("the statement", "a**3+b**3+c**3 >= 3*a*b*c")]) + "]</steps>"
STEPS_OK = "<steps>[" + ",".join([step("factorisation", "a**3+b**3+c**3-3*a*b*c >= 0"), step("the statement", "a**3+b**3+c**3 >= 3*a*b*c")]) + "]</steps>"
def sol(mark): return "## Problem\nProve it.\n\n## Answer\nProved.\n\n## Solution\n1. Estimate. " + mark + "\n\n## Key ideas used\n- AM-GM"
IDENT = "a^3+b^3+c^3-3abc = (a+b+c)(a^2+b^2+c^2-ab-bc-ca)"
FALSE_LEMMA = "a^3+b^3+c^3 >= 3abc + (a-b)^2(a+b+c) for all positive a, b, c"
SCHUR = "Schur's inequality for t = 1: a(a-b)(a-c) + b(b-a)(b-c) + c(c-a)(c-b) >= 0"
def finding(gap, st, claim, use):
    return "<finding><gap>%d</gap><statement>%s</statement><use>%s</use><source>1</source><check>%s</check></finding>" % (gap, st, use, json.dumps({"claim": claim, "vars": ["a:positive", "b:positive", "c:positive"]}))
T = {"tasks": TASKS, "bad": STEPS_BAD, "ok": STEPS_OK, "wrong": sol("MARK-WRONG"), "still": sol("MARK-STILL"), "fixed": sol("MARK-FIXED"),
     "still2": sol("MARK-STILL2") + "\n<missing>Schur's inequality for t = 1</missing>",
     "resolve": "<answer>proved</answer><cases>none</cases><sketch>AM-GM</sketch>", "pass": "<verdict>PASS</verdict><flags>[]</flags><checks>- fine</checks>",
     "read1": finding(1, IDENT, "a**3+b**3+c**3-3*a*b*c = (a+b+c)*(a**2+b**2+c**2-a*b-b*c-c*a)", "factor the difference") + finding(1, FALSE_LEMMA, "a**3+b**3+c**3 >= 3*a*b*c + (a-b)**2*(a+b+c)", "replaces the key estimate"),
     "read2": finding(1, SCHUR, "a*(a-b)*(a-c)+b*(b-a)*(b-c)+c*(c-a)*(c-b) >= 0", "Schur gives the missing estimate"),
     "plan": DM.PLAN}
LEMMA_PAGE = {"results": [{"url": "https://example.org/sum-of-cubes", "title": "Sum of cubes identity", "excerpts": [
    "The identity " + IDENT + " holds for all real numbers.", "A stronger form people quote: " + FALSE_LEMMA + ".", "Unrelated: the weather is nice today and nothing else matters here at all."]}]}
SCHUR_PAGE = {"results": [{"url": "https://example.org/schur", "title": "Schur's inequality", "excerpts": [SCHUR + ", with equality when a = b = c.", "Proof: assume a >= b >= c and group the terms."]}]}

def scenario(web=None, research=None, deep=None, tool=False):
    S = """(() => {
  const T = %s;
  %s%s
  const S = { routes: [
    ["You read web search results for a mathematics tutor", (p) => p.includes("Schur") ? T.read2 : T.read1],
    ["Translate this problem for an in-browser algebra engine", T.tasks],
    ["Break this written solution into the chain of claims", (p) => p.includes("MARK-FIXED") ? T.ok : T.bad],
    ["You are an outstanding, careful mathematics teacher", (p) => %s],
    ["You are reviewer B of a mathematics tutor", T.resolve],
    ["Your solution below was checked by exact engines and two independent reviewers", (p) => !p.includes("WHAT RESEARCH FOUND") ? T.still : p.includes("Schur") ? T.fixed : T.still2],
    ["You are reviewer A of 2", T.pass],
    ["You are reviewer B of 2", T.pass],
    ["You plan solutions for a mathematics tutor in DEEP THINKING mode", T.plan],
    ["You are the computing assistant of a mathematics tutor", "<programs>[]</programs>"],
    ["Reply with only JSON", "{}"]
  ]};
  %s
  return S;
})()""" % (json.dumps(T),
            ("window.__RESEARCH_TEST = %s;" % json.dumps(research)) if research else "",
            ("window.__DEEP_TEST = %s;" % json.dumps(deep)) if deep else "",
            ("p.includes('ENGINE TOOLS') && p.includes('research') ? { rounds: [[{ name: 'research', input: { question: 'identity for a^3+b^3+c^3-3abc', why: 'the key estimate' } }]], text: T.wrong } : T.wrong") if tool else "T.wrong",
            ("S.web = %s;" % json.dumps(web)) if web is not None else "")
    return S

ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label, flush=True)

PROBLEM = "Prove that a^3 + b^3 + c^3 >= 3abc for a, b, c > 0."
def run(name, scen, web_on, mode="normal", page_file=None, problem=PROBLEM, wait_s=300):
    saved = build.page
    if page_file: build.page = open(page_file).read()
    build.build(name, scen)
    build.page = saved
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
        pg = b.new_page(viewport={"width": 1100, "height": 900}); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto("file:///home/claude/" + name)
        pg.evaluate("() => { localStorage.clear(); localStorage.setItem('mpt-auto-path', '0'); localStorage.setItem('mpt-lang', 'en'); localStorage.setItem('mpt-use-web', '%s'); localStorage.setItem('mpt-present', 'detail'); }" % ("1" if web_on else "0"))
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
        C = pg.evaluate("window.__calls.map((c) => ({ route: c.route, prompt: c.prompt, tools: c.tools, toolResults: c.toolResults || null, at: c.at }))")
        Sx = pg.evaluate("window.__searches || []")
        r = pg.evaluate("(() => Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).filter((r) => r && r.ctx && r.ctx.solution).sort((a, b) => b.updatedAt - a.updatedAt)[0] || {})()")
        checks = pg.evaluate("(() => { const n = document.querySelector('#checksBox'); return n ? n.textContent : ''; })()")
        sources = pg.evaluate("(() => { const n = document.querySelector('#sourcesBox'); return n ? n.textContent : ''; })()")
        badge = pg.text_content("#solBadge")
        b.close()
    u = r.get("usage") or {}
    print("RESULT %-28s %2d calls  ~%6d tokens in  ~%5d out  %2d searches  %4.0f s  %s" % (name, u.get("calls", 0), u.get("tin", 0), u.get("tout", 0), len(Sx), secs, badge), flush=True)
    return {"C": C, "S": Sx, "r": r, "u": u, "secs": secs, "badge": badge, "checks": checks, "sources": sources, "errs": errs}

REPAIR = "Your solution below was checked by exact engines and two independent reviewers"
READER = "You read web search results for a mathematics tutor"
def of(R, needle): return [c for c in R["C"] if needle in c["prompt"]]
def research_searches(R): return [s for s in R["S"] if (s.get("objective") or "").startswith("Find the mathematical fact")]
def last(R, key): return ((R["r"].get("normal") or {}).get(key)) if (R["r"].get("normal") or {}) else None

if __name__ == "__main__":
    OLD = sys.argv[1] if len(sys.argv) > 1 else None
    WEB = {"routes": [["Schur", SCHUR_PAGE], ["Find the mathematical fact", LEMMA_PAGE]], "fallback": {"results": []}}

    A = run("test-research-a.html", scenario(web=WEB), True)
    rep = of(A, REPAIR)
    check("A: 3 repairs: 1 ordinary + 2 with research (%d)" % len(rep), len(rep) == 3)
    check("A: the ordinary repair is today's prompt (no findings, no <missing> line)", rep and "WHAT RESEARCH FOUND" not in rep[0]["prompt"] and "<missing>" not in rep[0]["prompt"])
    rs = research_searches(A)
    check("A: research starts only after the ordinary repair (%d research searches)" % len(rs), rs and rs[0]["at"] > rep[0]["at"])
    rd = of(A, READER)
    check("A: the reading call gets the search results and the gap's claim", rd and "holds for all real numbers" in rd[0]["prompt"] and "(a-b)**2*(a+b+c)" in rd[0]["prompt"])
    check("A: the next repair gets the identity, PROVED by the engine, and never the false lemma", len(rep) > 1 and IDENT in rep[1]["prompt"] and "PROVED by the exact algebra engine" in rep[1]["prompt"] and FALSE_LEMMA not in rep[1]["prompt"])
    res = A["r"].get("research") or {}
    check("A: the false lemma is dropped and reported " + str(res.get("dropped"))[:160], any("(a-b)^2" in d.get("statement", "") for d in res.get("dropped") or []))
    tl = [x[1] for x in A["r"].get("toolLog") or [] if x[0] == "research check"]
    check("A: the checks are in the log " + str(tl)[:200], any("FALSE, dropped" in x for x in tl) and any("proved exactly" in x for x in tl))
    check("A: Claude's <missing> becomes a gap: the Schur page is searched and Schur reaches the last repair", any(s.get("route") == "Schur" for s in rs) and len(rep) == 3 and "Schur's inequality for t = 1" in rep[2]["prompt"] and "PROVED by the exact algebra engine] " + SCHUR in rep[2]["prompt"])
    md = (A["r"].get("ctx") or {}).get("solution", "")
    check("A: the solution passes in the end and has no <missing> tag", "MARK-FIXED" in md and "<missing>" not in md and last(A, "outcome") == "fixed")
    check("A: %d review rounds, research stop = %s, findings %s, verified %s" % (len(last(A, "rounds") or []), res.get("stop"), res.get("found"), res.get("verified")), len(last(A, "rounds") or []) == 4 and res.get("stop") == "solved" and res.get("verified") == 2)
    check("A: every round was estimated and fitted " + str(res.get("est"))[:200], res.get("est") and all(e["tokens"] <= e["left"] for e in res["est"]))
    check("A: sources panel lists what was found while solving", "Found while solving." in A["sources"] and "Schur" in A["sources"])
    check("A: checking panel reports the research", "Research while solving" in A["checks"] and "dropped (the engine found it false)" in A["checks"])

    B = run("test-research-b.html", scenario(web=WEB, research={"tokenCap": 3000}), True)
    rb = B["r"].get("research") or {}
    check("B: tiny budget: no research round starts (stop %s, %d research searches, %d reading calls)" % (rb.get("stop"), len(research_searches(B)), len(of(B, READER))), rb.get("stop") == "budget" and not research_searches(B) and not of(B, READER))

    Cn = run("test-research-c.html", scenario(), False)
    check("C: web off: today's path (1 repair, %s)" % last(Cn, "outcome"), len(of(Cn, REPAIR)) == 1 and last(Cn, "outcome") == "unverified" and not Cn["r"].get("research"))
    check("B: same Claude calls as web off (%d vs %d)" % (B["u"].get("calls", 0), Cn["u"].get("calls", 0)), B["u"].get("calls") == Cn["u"].get("calls"))

    D = run("test-research-d.html", scenario(web={"routes": [], "fallback": {"results": []}}), True)
    rdd = D["r"].get("research") or {}
    qs = [json.dumps(s["queries"]) for s in research_searches(D)]
    check("D: nothing found: %d searches with different queries, then the gap is open (stop %s)" % (len(qs), rdd.get("stop")), len(qs) == 3 and len(set(qs)) == 3 and rdd.get("stop") == "open" and rdd.get("open"))
    check("D: no reading call and no extra repair (%d calls vs %d web off)" % (D["u"].get("calls", 0), Cn["u"].get("calls", 0)), not of(D, READER) and len(of(D, REPAIR)) == 1 and D["u"].get("calls") == Cn["u"].get("calls"))

    E = run("test-research-e.html", scenario(web=WEB, deep={"attempts": 1}, tool=True), True, mode="deep", problem=PROBLEM + " DEEP")
    sv = [c for c in E["C"] if "You are an outstanding, careful mathematics teacher" in c["prompt"]]
    check("E: the research tool is offered to Deep's solve call " + str(sv and sv[0]["tools"]), sv and "research" in (sv[0]["tools"] or []) and "look up a fact, lemma, formula or known result you are really missing" in sv[0]["prompt"])
    tr = [x for c in E["C"] for rnd in (c["toolResults"] or []) for x in rnd if x["name"] == "research"]
    check("E: the tool answers with the useful lines " + str(tr)[:200], tr and tr[0].get("result", {}).get("status") == "found" and "holds for all real numbers" in tr[0]["result"].get("found", ""))
    dp = E["r"].get("deep") or {}
    kinds = [a.get("kind") for a in dp.get("attempts") or []]
    check("E: Deep: the research attempt repairs it (%s, outcome %s, cap hit %s)" % (kinds, dp.get("outcome"), dp.get("capHit")), "research" in kinds and dp.get("outcome") in ("fixed", "verified") and not dp.get("capHit") and "MARK-FIXED" in ((E["r"].get("ctx") or {}).get("solution", "")))
    check("no page errors " + str((A["errs"] + B["errs"] + Cn["errs"] + D["errs"] + E["errs"])[:3]), not (A["errs"] or B["errs"] or Cn["errs"] or D["errs"] or E["errs"]))

    rows = [("A web on, stuck → research", A), ("B web on, budget tiny", B), ("C web off", Cn), ("D web on, nothing found", D), ("E Deep web on", E)]
    if OLD:
        O = run("test-research-old.html", scenario(), False, page_file=OLD)
        same = [c["route"] for c in O["C"]] == [c["route"] for c in Cn["C"]]
        def strip(t): return t.replace("2.9.0", "").replace("2.8.0", "")
        check("C vs old page: the same calls in the same order (%s), same prompts" % same, same and all(strip(a["prompt"]) == strip(b["prompt"]) for a, b in zip(O["C"], Cn["C"])))
        rows.append(("C web off, OLD page", O))
    print("\nA/B (mock Claude, mock web, real engine):")
    for label, x in rows:
        res = x["r"].get("research") or {}
        print("  %-30s calls %2d  tokens in ~%6d out ~%5d  research searches %d  outcome %-10s wall %4.0f s" % (label, x["u"].get("calls", 0), x["u"].get("tin", 0), x["u"].get("tout", 0), len(research_searches(x)), (x["r"].get("normal") or {}).get("outcome") or (x["r"].get("deep") or {}).get("outcome"), x["secs"]))
    print("ALL PASS" if ok else "SOME FAILED")
