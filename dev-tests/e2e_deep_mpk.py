"""Regression for the owner's complaint of 11 Dec 2026 (Mai Phú Khang's incircle problem), with a mock Claude and the
real engines: Vietnamese, "Đáp án thi vào lớp 10" (the default), "What you already know" EMPTY, Deep thinking.

The mock reproduces what went wrong: a solving prompt that limits the methods to grade 9 (the misread style rule of
#65) gets a synthetic attempt with a gap (MARK-GAP: "J, K, E, F concyclic" asserted without a reason), which every
verifier and reviewer flags; a prompt with NO LIMITS gets yesterday's working solution (MARK-COORD: coordinates with
origin I, the homothety at J, power of a point, inversion at I). The geometry translation is the eval set's h11, so the
real AlphaGeometry/coordinate engines run on it (both goals stay open, as in the eval set). The computing assistant's
program (mpk_program.py) runs in the real engine and checks both parts on 3 random figures.

Run:  python3 e2e_deep_mpk.py                 the new page (/home/claude/math-path-tutor.html)
      python3 e2e_deep_mpk.py OLD.html        also measures an older page (e.g. git show 53e7245:index.html > OLD.html)
Prints calls, estimated tokens, time and the outcome per page; checks that the new page verifies it.
"""
import json, os, re, sys, time
sys.path.insert(0, "/home/claude/a-literal-math-tutor/dev-tests")
import build
from playwright.sync_api import sync_playwright

HERE = "/home/claude/a-literal-math-tutor/dev-tests/"
P = {p["id"]: p for p in json.load(open(HERE + "geometry-eval/problems.json"))}["h11"]
PROBLEM = ("Cho tam giác $ABC$ ($AB < AC$) có đường tròn nội tiếp tâm $I$ tiếp xúc với $BC$, $CA$, $AB$ lần lượt tại $D$, $E$, $F$. "
           "Lấy $G$ là điểm bất kì trên $BC$, $H$ trên $EF$ sao cho $DH \\parallel AG$. $GH$ cắt $AD$ tại $J$. $EF$ cắt $BC$ tại $L$. "
           "Chứng minh: a) $(FJE)$ và $(DAG)$ cắt nhau tại một điểm trên $GH$. b) $(FJE)$, $(ADG)$ và $(IDL)$ cùng đi qua một điểm.")
TRANSL = ("<fit>yes</fit><plain>Đường tròn nội tiếp, DH song song AG.</plain><construction>\n" + P["construction"] + "\n</construction><points>" + " ".join(P["points"]) +
          "</points><facts>" + P["facts"] + "</facts><goal><part>a</part><say>K thuộc (FJE)</say><pred>cyclic e f j k</pred></goal>"
          "<goal><part>b</part><say>P thuộc (IDL)</say><pred>cyclic i d l p</pred></goal><draw>seg a b; seg b c; seg c a; circle i d</draw>")
COORD_LINES = ("Chọn hệ trục tọa độ gốc $I$, bán kính đường tròn nội tiếp bằng $1$, trục $Ox \\parallel AD$. MARK-COORD\n"
               "Phép vị tự tâm $J$ biến $A \\mapsto D$, $G \\mapsto H$ nên $IJ \\perp AG$ (tính trực tiếp theo tọa độ).\n"
               "Ta có $HE \\cdot HF = IH^2 - 1 = JH^2 - JD^2$ và $JG \\cdot JK = JA \\cdot JD$ nên $J, K, E, F$ cùng thuộc một đường tròn.\n"
               "Vậy $(FJE)$ và $(DAG)$ cắt nhau tại $K \\in GH$ (đpcm).\n### b)\nPhép nghịch đảo tâm $I$ bán kính $1$ biến $(IDL)$ thành đường thẳng $AD$.\n"
               "Vậy ba đường tròn cùng đi qua một điểm (đpcm).")
GAP_LINES = ("Ta có $\\widehat{JEF} = \\widehat{JKF}$ nên $J, K, E, F$ cùng thuộc một đường tròn. MARK-GAP\nVậy $(FJE)$ và $(DAG)$ cắt nhau trên $GH$ (đpcm).\n"
             "### b)\nTương tự, ba đường tròn cùng đi qua một điểm (đpcm).")
def md(lines): return "## Problem\n" + PROBLEM + "\n\n## Answer\nĐã chứng minh a) và b).\n\n## Solution\n### a)\n" + lines + "\n\n## Key ideas used\n- **Phương tích**\n- **Phép vị tự**\n- **Phép nghịch đảo**"
def tagged(lines): return ("<idea>Phép vị tự tâm J và phương tích.</idea><answer>Đã chứng minh a) và b).</answer><solution>### a)\n" + lines + "</solution>"
                           "<methods>- Phương tích | known\n- Phép nghịch đảo | known</methods><checks>[]</checks>")
PLAN = ("<problem>" + PROBLEM + "</problem><approaches>" + json.dumps([
    {"id": i + 1, "family": f, "title": f, "idea": "…", "sketch": "…", "fits": "known", "lines": 12, "lemma": None}
    for i, f in enumerate(["Angle chasing", "Power of a point", "Homothety", "Radical axis", "Coordinates (sure route)"])]) + "</approaches><keep>[2, 5, 3, 1]</keep>")
PROGRAMS = "<programs>" + json.dumps([{"id": 1, "kind": "claim", "purpose": "a), b) trên 3 hình ngẫu nhiên (tọa độ)", "code": open(HERE + "mpk_program.py").read()}]) + "</programs>"
POLISH = "<rewrite><change>gộp các dòng</change>" + tagged(COORD_LINES.replace("MARK-COORD", "MARK-COORD MARK-POLISH").replace(" (tính trực tiếp theo tọa độ)", "")) + "</rewrite>"

SCENARIO = """(() => {
  const D = %s;
  const limited = (p) => p.includes("KNOWLEDGE LIMIT: Vietnamese grade-9");
  const sol = (p) => (limited(p) || !p.includes("NO LIMITS") ? "GAP" : "COORD");
  const bad = (p) => p.includes("MARK-GAP");
  return { routes: [
    ["You translate a plane-geometry problem into the AlphaGeometry 2 langua", D.TRANSL],
    ["could not prove this geometry problem from its givens", "<aux>none</aux>"],
    ["Break this written solution into the chain of claims", "<steps>[]</steps>"],
    ["You are the computing assistant of a mathematics tutor", D.PROGRAMS],
    ["You plan solutions for a mathematics tutor in DEEP THINKING mode", D.PLAN],
    ["YOUR APPROACH (solve the problem", (p) => D["T" + sol(p)]],
    ["Your solution below failed verification", (p) => D["T" + sol(p)]],
    ["Five reviewers checked your solution", (p) => D["T" + sol(p)]],
    ["Your corrected solution was checked again", (p) => D["T" + sol(p)]],
    ["You are an outstanding, careful mathematics teacher", (p) => D["M" + sol(p)]],
    ["Your solution below was checked by exact engines and two independent reviewers", (p) => D["M" + sol(p)]],
    ["Rewrite the solution below into the exact layout", (p) => bad(p) ? D.MGAP : D.MCOORD],
    ["Write up to 3 rewrites of it", D.POLISH],
    ["You are a strict verifier of a mathematical solution", (p) => bad(p) ? '<verdict>FAIL</verdict><issues>- [Justification Gap] "$J, K, E, F$ cùng thuộc một đường tròn" — không có lý do</issues><score>0</score>' : "<verdict>PASS</verdict><issues>None</issues><score>1</score>"],
    ["You are reviewer A of 2", (p) => bad(p) ? '<verdict>FLAG</verdict><flags>[{"severity": "major", "where": "a)", "issue": "J, K, E, F concyclic is asserted without a reason", "test": null}]</flags><score>0</score><checks>- looked</checks>' : '<verdict>PASS</verdict><flags>[]</flags><score>1</score><checks>- every step</checks>'],
    ["You are reviewer B of 2", (p) => bad(p) ? '<verdict>FLAG</verdict><flags>[{"severity": "major", "where": "b)", "issue": "part b is only claimed", "test": null}]</flags><score>0</score><checks>- compared</checks>' : '<verdict>PASS</verdict><flags>[]</flags><score>1</score><checks>- same</checks>'],
    ["You are the META-VERIFIER", (p) => { const n = (p.split("THE ISSUES:")[1].split("OUTPUT exactly")[0].match(/^\\d+\\. /gm) || []).length; return "<decision>FIX</decision><rulings>" + JSON.stringify(Array.from({ length: n }, (_, i) => ({ issue: i + 1, real: true, severity: "major", quote: "", why: "no reason is given" }))) + "</rulings>"; }],
    ["You are reviewer", (p) => bad(p) ? '<verdict>FLAG</verdict><flags>- [Justification Gap] "J, K, E, F" — asserted without a reason</flags>' : '<verdict>PASS</verdict><flags>None</flags>'],
    ["You give the FINAL CONFIRMATION", (p) => { const n = (p.match(/^\\d+\\. \\(reviewer/gm) || []).length; return "<decision>" + (n ? "FIX" : "CONFIRMED") + "</decision><rulings>" + JSON.stringify(Array.from({ length: n }, (_, i) => ({ flag: i + 1, real: true, why: "no reason" }))) + "</rulings>"; }],
    ["FINAL CONFIRMATION, second look", (p) => bad(p) ? "<verdict>NOT</verdict><doubts>- J, K, E, F still asserted</doubts>" : "<verdict>CONFIRMED</verdict><doubts>None</doubts>"],
    ["Reply with only JSON", "{}"]
  ] };
})()""" % json.dumps({"TRANSL": TRANSL, "PROGRAMS": PROGRAMS, "PLAN": PLAN, "POLISH": POLISH, "TGAP": tagged(GAP_LINES), "TCOORD": tagged(COORD_LINES), "MGAP": md(GAP_LINES), "MCOORD": md(COORD_LINES)})

def run_page(page_file, name, mode="deep"):
    saved = build.page
    build.page = open(page_file).read()
    build.build(name, SCENARIO)
    build.page = saved
    url = "file:///home/claude/" + name
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
        pg = b.new_page(viewport={"width": 1100, "height": 900}); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(url)
        pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-auto-path', '0'); localStorage.setItem('mpt-lang', 'vi'); localStorage.setItem('mpt-use-web', '0')")
        pg.reload(); pg.wait_for_timeout(1500)
        pg.click('label.mode:has(input[value="%s"])' % mode)
        pg.fill("#problem", PROBLEM); pg.fill("#background", "")
        t0 = time.time()
        pg.evaluate("document.querySelector('#form').requestSubmit()")
        for _ in range(4 * 600):
            pg.wait_for_timeout(250)
            st = pg.evaluate("[document.querySelector('#stopBtn').hidden, document.querySelector('#runStatus').textContent]")
            if time.time() - t0 > 3 and st[0] and st[1]: break
        secs = time.time() - t0
        pg.wait_for_timeout(500)
        C = pg.evaluate("window.__calls.map((c) => ({ route: c.route, prompt: c.prompt }))")
        r = pg.evaluate("(() => Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).filter((r) => r && r.ctx && r.ctx.solution).sort((a, b) => b.updatedAt - a.updatedAt)[0] || {})()")
        badge = pg.text_content("#solBadge")
        b.close()
    u = r.get("usage") or {}
    md_ = (r.get("ctx") or {}).get("solution", "")
    res = {"page": page_file, "calls": u.get("calls", 0), "tin": u.get("tin", 0), "tout": u.get("tout", 0), "seconds": round(secs), "badge": badge,
           "coord": "MARK-COORD" in md_, "gap": "MARK-GAP" in md_, "errors": errs[:3], "C": C, "record": r}
    print("RESULT %-6s %-38s %2d calls  ~%6d tokens in  ~%5d out  %4d s  %-45s solution: %s" % (mode, os.path.basename(page_file), res["calls"], res["tin"], res["tout"], res["seconds"], badge, "coordinates/homothety/inversion (correct)" if res["coord"] else "grade-9 attempt with a gap" if res["gap"] else "?"), flush=True)
    return res

if __name__ == "__main__":
    ok = True
    def check(label, cond):
        global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label, flush=True)
    for old in sys.argv[1:]:
        run_page(old, "test-mpk-old.html")
    R = run_page("/home/claude/math-path-tutor.html", "test-mpk.html")
    C = R["C"]; dr = R["record"].get("deep") or {}
    solves = [c for c in C if "You are an outstanding, careful mathematics teacher" in c["prompt"]]
    check("the main solve has NO LIMITS and the answer-key presentation, no grade-9 limit", solves and "NO LIMITS" in solves[0]["prompt"] and "PRESENTATION ONLY" in solves[0]["prompt"] and "grade-9" not in solves[0]["prompt"])
    check("solved: the correct (coordinates / homothety / inversion) solution, verified → " + R["badge"], R["coord"] and not R["gap"] and dr.get("outcome") in ("verified", "fixed"))
    check("solved at attempt 1 (Normal's path): no planner, no approaches", len(dr.get("attempts") or []) == 1 and not any("You plan solutions" in c["prompt"] for c in C))
    progs = (dr.get("tir") or {}).get("programs") or []
    ag = R["record"].get("ag") or {}
    ex = [g.get("method") for g in (ag.get("goals") or [])]
    # since E2 (Jan 2027) porism proves both parts, with new points; each proof is checked line by line.
    # since 2.1.0 the exact random checker certifies both parts in the geometry stage, so the SymPy programs are not
    # needed (Deep skips them when the engines have certified the problem); before, a program checked both parts
    check("both parts certified: by the exact checker in the geometry stage " + str(ex) + ", or by the computing program " + str(progs),
          (ex and all(m in ("exact", "chain", "porism") or m is None for m in ex) and ag.get("status") == "proven" and ("exact" in ex or "porism" in ex)) or (progs and progs[0]["status"] == "ok" and progs[0]["answer"] == "True"))
    ctxag = ((R["record"].get("ctx") or {}).get("agText") or "")
    if ex and all(x == "porism" for x in ex):
        check("both proofs reach the prompts, instead of the list of lemmas", ctxag.count("PROVEN synthetically, every step checked") == 2 and ctxag.count("New points: ") == 2 and "LEMMAS THAT HOLD" not in ctxag)
        check("the panel's proof is saved with the run", all((g.get("porism") or {}).get("parts") for g in ag["goals"]))
    else: check("the mined lemmas reach the prompts (IJ ⊥ AG among them)", "LEMMAS THAT HOLD IN THIS FIGURE" in ctxag and ("perp a g i j" in ctxag or "perp i j a g" in ctxag or "perp a g j i" in ctxag))
    check("far fewer calls than the 40-call cap of v1 (%d)" % R["calls"], R["calls"] <= 14)
    check("no page errors " + str(R["errors"]), not R["errors"])
    print("ALL PASS" if ok else "SOME FAILED")
