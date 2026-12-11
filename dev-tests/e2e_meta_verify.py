"""DeepSeekMath-V2-style scoring and meta-verification (06e-meta-verify.js) in Normal and Deep, with a mock Claude and the
real algebra engine. It reuses the scenarios of e2e_normal_review.py and e2e_deep_mode.py and adds routes in front of them.

Needs: index.html copied to /home/claude/math-path-tutor.html, the harness at /home/claude/tests/harness.js.html,
the CDN libraries in /home/claude/t (see build.py), and the engine server:  cd engine-src && python3 ../dev-tests/server2.py
Run:   python3 e2e_meta_verify.py           (about 3 minutes; checks)
       python3 e2e_meta_verify.py measure   (only prints calls and time per scenario: run it on an older index.html too)

Checks
- Normal: both reviewers are given the 0 / 0.5 / 1 rubric and asked for a score after their flags; the score is shown
- Normal, clean run or an engine-confirmed flag: no meta-verifier call (no extra cost)
- Normal, a reviewer's flag the meta-verifier rules NOT REAL: no repair, "Verified by 2 reviewers", the flag shown as
  dropped with the reason, the record keeps the ruling
- Normal, a flag ruled REAL: one repair, told the flag; the re-review passes → "Corrected, then verified"
- Normal, a critical flag ruled real but only minor: no repair, shown as "real but minor"
- Normal, an unreadable meta-verifier: the flag still counts (repair), the panel says so
- Normal, a reviewer that scores 0 without naming a serious problem: that becomes a flag, which goes to the meta-verifier
- Deep: the verifier is given the rubric; its score of the main solution is under "How this was checked"; a PASS
  scored 0 is not a pass (that approach isn't verified)
- Deep, the confirmation prompt carries the meta-verification rules (exists? justifies its severity?)
- Deep, the second look raises a doubt the meta-verifier rules real → a second fix, a fresh second look confirms →
  "corrected, then confirmed", two fix cycles listed
- Deep, the second look's doubt ruled not real → no second fix, "corrected, then confirmed"
- Deep, the doubt is real twice → stops after DEEP.fixCycles (2) fixes → "not confirmed", the doubt listed
"""
import json, re, sys, time
sys.path.insert(0, "/home/claude/a-literal-math-tutor/dev-tests")
import build
from playwright.sync_api import sync_playwright

MEASURE = len(sys.argv) > 1 and sys.argv[1] == "measure"
def head(name):
    ns = {}
    exec(open("/home/claude/a-literal-math-tutor/dev-tests/" + name, encoding="utf8").read().split("\nok = True")[0], ns)
    return ns
NR, DM = head("e2e_normal_review.py"), head("e2e_deep_mode.py")
FLAG_B = NR["FLAG_B"]
CRIT_A = json.dumps([{"severity": "critical", "where": "step 2", "issue": "the reason for squaring is not stated MARK-ISSUE-CRIT", "test": None}])

NORMAL = """(() => {
  const base = %s;
  const route = (n) => base.routes.find((r) => r[0] === n)[1];
  const call = (r, p) => (typeof r === "function" ? r(p) : r);
  const baseA = route("You are reviewer A of 2"), baseB = route("You are reviewer B of 2");
  const key = (p) => (p.match(/NORM[A-Z0-9]+/) || ["NORMOK"])[0];
  const fixed = (p) => p.includes("MARK-FIXED");
  const flag = (f) => "<verdict>FLAG</verdict><flags>" + f + "</flags><score>0</score><checks>- looked</checks>";
  const pass1 = "<verdict>PASS</verdict><flags>[]</flags><score>1</score><checks>- every step</checks>";
  const A = (p) => {
    const k = key(p);
    if (k === "NORMMETAMINOR") return flag(%s);
    if (k === "NORMSCOREZERO") return "<verdict>PASS</verdict><flags>[]</flags><score>0</score><checks>- looked</checks>";
    if (/^NORMMETA|^NORMSCORE/.test(k)) return pass1;
    return call(baseA, p);
  };
  const B = (p) => {
    const k = key(p);
    if (/^NORMMETA(DROP|REAL|BAD)$/.test(k) && !fixed(p)) return flag(%s);
    if (/^NORMMETA|^NORMSCORE/.test(k)) return pass1.replace("every step", "same answer");
    return call(baseB, p);
  };
  const meta = (p) => {
    const k = key(p), n = (p.match(/^\\d+\\. \\[/gm) || []).length;
    if (k === "NORMMETABAD") return "I think the reviewers are mostly right.";
    const real = k === "NORMMETAREAL", minor = k === "NORMMETAMINOR";
    const rulings = Array.from({ length: n }, (_, i) => ({ issue: i + 1, real: real || minor, severity: minor ? "minor" : "major", quote: "3. Only $x=6 \\\\ge 3$.", why: real ? "the root x = 1 is never rejected with a reason MARK-META-REAL" : minor ? "the reason is one line later MARK-META-MINOR" : "step 3 rejects x = 1 because 1 < 3 MARK-META-WHY" }));
    return "<decision>" + (real ? "FIX" : "PASS") + "</decision><rulings>" + JSON.stringify(rulings) + "</rulings>";
  };
  base.routes.unshift(["You are the META-VERIFIER", meta], ["You are reviewer A of 2", A], ["You are reviewer B of 2", B]);
  return base;
})()""" % (NR["SCENARIO"], json.dumps(CRIT_A), json.dumps(FLAG_B))

FIXED2 = DM["FIXED"].replace("MARK-FIXED", "MARK-FIXED MARK-FIXED2")
DEEP = """(() => {
  const base = %s;
  const route = (n) => base.routes.find((r) => r[0] === n)[1];
  const call = (r, p) => (typeof r === "function" ? r(p) : r);
  const key = (p) => (p.match(/DEEP[A-Z]+/) || ["DEEPOK"])[0];
  const mine = (p) => /^DEEP(AGAIN|NOTREAL|TWICE|SCORE)$/.test(key(p));
  const ver = route("You are a strict verifier of a mathematical solution"), r2 = route("You are reviewer 2 of 5"), look = route("FINAL CONFIRMATION, second look");
  const verify = (p) => {
    if (key(p) !== "DEEPSCORE") return call(ver, p);
    if (p.includes("MARK-SQ")) return "<verdict>PASS</verdict><issues>None</issues><score>0</score>";
    const v = call(ver, p);
    return /PASS/.test(v) ? v + "<score>1</score>" : v + "<score>0</score>";
  };
  const reviewer2 = (p) => mine(p) && key(p) !== "DEEPSCORE" ? '<verdict>FLAG</verdict><flags>- [Missing case] "$t = 3$" — the root $t = -2$ is not rejected explicitly</flags>' : call(r2, p);
  const second = (p) => {
    if (!mine(p) || key(p) === "DEEPSCORE") return call(look, p);
    if (p.includes("MARK-FIXED2") && key(p) !== "DEEPTWICE") return "<verdict>CONFIRMED</verdict><doubts>None</doubts>";
    return "<verdict>NOT</verdict><doubts>- the reason $t \\\\ge 0$ is not quoted where $t = -2$ is rejected MARK-DOUBT</doubts>";
  };
  const meta = (p) => {
    const n = (p.split("THE ISSUES:")[1].split("OUTPUT exactly")[0].match(/^\\d+\\. /gm) || []).length;
    const real = key(p) !== "DEEPNOTREAL";
    return "<decision>" + (real ? "FIX" : "PASS") + "</decision><rulings>" + JSON.stringify(Array.from({ length: n }, (_, i) => ({ issue: i + 1, real, severity: "major", quote: "the root $t = -2$ is rejected because $t \\\\ge 0$", why: real ? "still missing MARK-META-DEEP" : "step 1 says it MARK-META-DEEP-NO" }))) + "</rulings>";
  };
  base.routes.unshift(["You are the META-VERIFIER", meta], ["Your corrected solution was checked again", %s],
    ["You are a strict verifier of a mathematical solution", verify], ["You are reviewer 2 of 5", reviewer2], ["FINAL CONFIRMATION, second look", second]);
  return base;
})()""" % (DM["SCENARIO"], json.dumps(FIXED2))

ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label, flush=True)

def fresh(pg, url, lang="en"):
    pg.goto(url)
    pg.evaluate("(l) => { localStorage.clear(); localStorage.setItem('mpt-auto-path', '0'); localStorage.setItem('mpt-lang', l); localStorage.setItem('mpt-use-web', '0'); localStorage.setItem('mpt-present', 'detail'); }", lang)
    pg.reload(); pg.wait_for_timeout(1200)
def calls(pg):
    return pg.evaluate("window.__calls.map((c) => ({ route: c.route || '', prompt: c.prompt, failed: c.failed || '' }))")
def solve(pg, problem, mode, wait_s=150):
    pg.click('label.mode:has(input[value="%s"])' % mode)
    pg.fill("#problem", problem); pg.fill("#background", "")
    n0 = len(calls(pg)); t0 = time.time()
    pg.evaluate("document.querySelector('#form').requestSubmit()")
    for _ in range(wait_s * 4):
        pg.wait_for_timeout(250)
        st = pg.evaluate("[document.querySelector('#stopBtn').hidden, document.querySelector('#runStatus').textContent]")
        if time.time() - t0 > 2 and st[0] and st[1]: break
    pg.wait_for_timeout(400)
    return calls(pg)[n0:], time.time() - t0
def latest(pg):
    return pg.evaluate("(() => Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).filter((r) => r && r.ctx && r.ctx.solution).sort((a, b) => b.updatedAt - a.updatedAt)[0] || {})()")
def of(C, needle): return [c for c in C if needle in c["prompt"]]
def badge(pg): return pg.text_content("#solBadge")
def box(pg): return pg.text_content("#checksBox") + "\n" + pg.text_content("#issuesBox")
def n_claude(C): return len([c for c in C if c["route"] != "Reply with only JSON"])

build.build("test-meta-normal.html", NORMAL)
build.build("test-meta-deep.html", DEEP)
NURL, DURL = "file:///home/claude/test-meta-normal.html", "file:///home/claude/test-meta-deep.html"
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(viewport={"width": 1100, "height": 900}); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))

    if MEASURE:
        for url, mode, words in ((NURL, "normal", ["NORMOK", "NORMMETADROP", "NORMMETAREAL", "NORMMETAMINOR"]), (DURL, "deep", ["DEEPCLEAN", "DEEPOK", "DEEPAGAIN", "DEEPNOTREAL"])):
            for w in words:
                fresh(pg, url)
                C, secs = solve(pg, w + ": Solve sqrt(x + 3) = x - 3.", mode)
                print("MEASURE %-7s %-13s %2d Claude calls  %5.1f s  %s" % (mode, w, n_claude(C), secs, badge(pg)), flush=True)
        b.close(); sys.exit(0)

    # ---- Normal ----
    fresh(pg, NURL)
    C, _ = solve(pg, "NORMOK: Solve sqrt(x + 3) = x - 3.", "normal")
    A = [c for c in of(C, "You are reviewer A of 2") if not c["failed"]]; B = of(C, "You are reviewer B of 2")
    check("normal: both reviewers get the 0 / 0.5 / 1 rubric and a score tag after the flags", A and B and all("SCORE the whole solution" in c["prompt"] and "0.5: correct overall" in c["prompt"] and c["prompt"].index("<flags>") < c["prompt"].index("<score>") for c in A + B))
    check("normal clean: no meta-verifier call", not of(C, "META-VERIFIER") and badge(pg) == "Verified by 2 reviewers")

    fresh(pg, NURL)
    C, _ = solve(pg, "NORMMETADROP: Solve sqrt(x + 3) = x - 3.", "normal")
    M = of(C, "You are the META-VERIFIER")
    print("  drop calls:", [c["route"][:24] for c in C])
    check("drop: one meta-verifier call, told B's flag and the two questions (exists? severity?)", len(M) == 1 and "MARK-ISSUE-B" in M[0]["prompt"] and "Does it really EXIST" in M[0]["prompt"] and "JUSTIFY ITS SEVERITY" in M[0]["prompt"])
    check("drop: the meta-verifier sees the solution but not the reviewers' checks", "MARK-DRAFT" in M[0]["prompt"] and "CHECKS-TOKEN" not in M[0]["prompt"] and "- looked" not in M[0]["prompt"])
    check("drop: no repair", not of(C, "Your solution below was checked by exact engines"))
    check("drop: badge " + badge(pg), badge(pg) == "Verified by 2 reviewers")
    bx = box(pg)
    check("drop: the flag is shown as dropped, with the meta-verifier's reason", "dropped:" in bx and "meta-check: not real" in bx and "MARK-META-WHY" in bx)
    check("drop: the panel has the meta-check line and the scores", "Meta-check of the flags (DeepSeekMath-V2 style): 1 ruled; 0 real, 1 not real" in bx and "score 1/1" in bx and "score 0/1" in bx)
    N = latest(pg).get("normal", {})
    r1 = (N.get("rounds") or [{}])[0]
    check("drop: the record keeps the ruling, the scores and the meta-check", N.get("outcome") == "verified" and r1.get("meta", {}).get("dropped") == 1 and [x.get("score") for x in r1.get("reviewers", [])] == [1, 0] and r1["reviewers"][1]["flags"][0]["meta"] == "not_real")

    fresh(pg, NURL)
    C, _ = solve(pg, "NORMMETAREAL: Solve sqrt(x + 3) = x - 3.", "normal")
    rep = of(C, "Your solution below was checked by exact engines")
    check("real: the meta-verifier rules it real → one repair told the flag", len(of(C, "You are the META-VERIFIER")) == 1 and len(rep) == 1 and "MARK-ISSUE-B" in rep[0]["prompt"])
    check("real: badge " + badge(pg), badge(pg) == "Corrected, then verified by 2 reviewers")

    fresh(pg, NURL)
    C, _ = solve(pg, "NORMMETAMINOR: Solve sqrt(x + 3) = x - 3.", "normal")
    bx = box(pg)
    check("minor: a critical flag ruled real but minor doesn't block (no repair) → " + badge(pg), not of(C, "Your solution below was checked by exact engines") and badge(pg) == "Verified by 2 reviewers")
    check("minor: shown as a note, real but minor", "note, not blocking:" in bx and "meta-check: real but minor" in bx and "1 only minor" in bx)

    fresh(pg, NURL)
    C, _ = solve(pg, "NORMMETABAD: Solve sqrt(x + 3) = x - 3.", "normal")
    check("unreadable meta-verifier: the flag still counts (repair) → " + badge(pg), len(of(C, "Your solution below was checked by exact engines")) == 1 and badge(pg) == "Corrected, then verified by 2 reviewers")
    check("unreadable meta-verifier: the panel says every flag still counts", "couldn't be read, so every flag still counts" in box(pg))

    fresh(pg, NURL)
    C, _ = solve(pg, "NORMCONF: Solve sqrt(x + 3) = x - 3.", "normal")
    check("engine-confirmed flag: no meta-verifier call, repaired", not of(C, "META-VERIFIER") and len(of(C, "Your solution below was checked by exact engines")) == 1)

    fresh(pg, NURL)
    C, _ = solve(pg, "NORMSCOREZERO: Solve sqrt(x + 3) = x - 3.", "normal")
    M = of(C, "You are the META-VERIFIER")
    check("score 0 without a serious flag: it becomes a flag for the meta-verifier", len(M) == 1 and "scored the solution 0 without naming a serious problem" in M[0]["prompt"])
    check("score 0, ruled not real: " + badge(pg), badge(pg) == "Verified by 2 reviewers")

    # ---- Deep ----
    fresh(pg, DURL)
    C, _ = solve(pg, "DEEPSCORE: Solve sqrt(x + 3) = x - 3.", "deep")
    V = of(C, "You are a strict verifier of a mathematical solution")
    check("deep: the verifier gets the rubric, then a score tag", V and all("SCORE the whole solution" in c["prompt"] and "<score>" in c["prompt"] for c in V))
    rec = latest(pg).get("deep", {})
    sq = [c for c in rec.get("cands", []) if c["ap"]["family"] == "Squaring both sides"]
    check("deep: a PASS scored 0 is not a pass (squaring approach: %s)" % (sq[0]["status"] if sq else "?"), sq and sq[0]["status"] == "unverified" and sq[0]["score"] == 0)
    check("deep: the verifier's score is under How this was checked", "Verifier's score (DeepSeekMath-V2's 0 / 0.5 / 1 rubric): 1/1" in box(pg))
    conf = of(C, "You give the FINAL CONFIRMATION")
    check("deep: the confirmation carries the meta-verification rules", conf and "Does it really EXIST" in conf[0]["prompt"] and "JUSTIFY ITS SEVERITY" in conf[0]["prompt"])

    fresh(pg, DURL)
    C, _ = solve(pg, "DEEPAGAIN: Solve sqrt(x + 3) = x - 3.", "deep")
    looks, metas, fix2 = of(C, "FINAL CONFIRMATION, second look"), of(C, "You are the META-VERIFIER"), of(C, "Your corrected solution was checked again")
    print("  again: %d calls, %d second looks, %d meta, %d second fixes" % (n_claude(C), len(looks), len(metas), len(fix2)))
    check("again: the second look's doubt is meta-verified, ruled real, and fixed again", len(metas) == 1 and "MARK-DOUBT" in metas[0]["prompt"] and len(fix2) == 1 and "MARK-DOUBT" in fix2[0]["prompt"])
    check("again: a fresh second look on the new text confirms → " + badge(pg), len(looks) == 2 and "MARK-FIXED2" in looks[1]["prompt"] and badge(pg) == "Deep thinking · corrected, then confirmed")
    check("again: the two fix cycles are listed", "Fix 1: second look raised 1 doubt; meta-check (DeepSeekMath-V2 style): 1 real" in box(pg) and "Fix 2: second look passed" in box(pg))
    check("again: within the call limit (%d of 40)" % n_claude(C), n_claude(C) <= 40)

    fresh(pg, DURL)
    C, _ = solve(pg, "DEEPNOTREAL: Solve sqrt(x + 3) = x - 3.", "deep")
    check("not real: the doubt is ruled not real → no second fix → " + badge(pg), len(of(C, "You are the META-VERIFIER")) == 1 and not of(C, "Your corrected solution was checked again") and badge(pg) == "Deep thinking · corrected, then confirmed")

    fresh(pg, DURL)
    C, _ = solve(pg, "DEEPTWICE: Solve sqrt(x + 3) = x - 3.", "deep")
    check("twice: stops after 2 fixes → " + badge(pg), len(of(C, "Your corrected solution was checked again")) == 1 and len(of(C, "FINAL CONFIRMATION, second look")) == 2 and badge(pg) == "Deep thinking · not confirmed")
    check("twice: the doubt is listed as still doubtful", "MARK-DOUBT" in pg.text_content("#issuesBox") and "Still doubtful" in pg.text_content("#issuesBox"))

    check("no page errors " + str(errs[:3]), not errs)
    b.close()
print("ALL PASS" if ok else "SOME FAILED")
