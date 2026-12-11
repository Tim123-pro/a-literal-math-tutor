"""The general geometry engine and the "pure geometry" option (2.1.0), with a mock Claude and the real engines
(server2.py on 8766): Mai Phú Khang's incircle problem (the eval set's h11), Vietnamese, answer-key style, empty box.

Checks:
- the geometry stage certifies both parts exactly, reduces a) to the lemma IJ ⊥ AG with the auxiliary point D'
  (route), and the solve prompt receives the route and the verified facts (private notes, IJ ⊥ AG among them);
- pure geometry ON (Normal): every solving/repair/format prompt carries the pure-geometry rule, the reviewers treat
  coordinates as a breach; a coordinate solution is flagged and repaired into a synthetic one (no fallback line);
- pure geometry ON, the repair still uses coordinates: one fallback line above the solution;
- pure geometry OFF: no pure rule anywhere, the coordinate solution passes, no fallback line;
- Deep and Fast prompts carry the rule too; the choice is remembered and saved with the run.
Run: (cd engine-src && python3 ../dev-tests/server2.py &) ; python3 e2e_pure_geo.py
"""
import json, sys, time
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
COORD = ("Chọn hệ trục tọa độ gốc $I$, bán kính đường tròn nội tiếp bằng $1$. MARK-COORD\n"
         "Tính theo tọa độ được $IJ \\perp AG$, rồi $HE \\cdot HF = JH^2 - JD^2$ nên $J, K, E, F$ cùng thuộc một đường tròn (đpcm).\n### b)\nTính theo tọa độ, ba đường tròn cùng đi qua một điểm (đpcm).")
SYNTH = ("Gọi $D'$ là giao điểm thứ hai của $DH$ với $(I)$. MARK-SYNTH\nPhép vị tự tâm $J$ biến $A \\mapsto D$, $G \\mapsto H$; $IJ \\perp DD'$ nên $JD = JD'$.\n"
         "$JH \\cdot JK = JD^2$ nên $J, K, D, D'$ cùng thuộc một đường tròn; $HE \\cdot HF = HD \\cdot HD' = HJ \\cdot HK$ (đpcm).\n### b)\nPhép nghịch đảo tâm $I$ (đpcm).")
def md(lines): return "## Problem\n" + PROBLEM + "\n\n## Answer\nĐã chứng minh a) và b).\n\n## Solution\n### a)\n" + lines + "\n\n## Key ideas used\n- **Phương tích**"

SCENARIO = """(() => {
  const D = %s;
  const pureAsk = (p) => p.includes("PURE GEOMETRY (the student asked for it)");
  const fixToSynth = () => window.__FIX === "synth";
  return { routes: [
    ["You translate a plane-geometry problem into the AlphaGeometry 2 langua", D.TRANSL],
    ["could not prove this geometry problem from its givens", "<aux>none</aux>"],
    ["Break this written solution into the chain of claims", "<steps>[]</steps>"],
    ["You are the computing assistant of a mathematics tutor", "<programs>[]</programs>"],
    ["You are an outstanding, careful mathematics teacher", D.MCOORD],
    ["You are reviewer B of a mathematics tutor", "<answer>a) và b) đúng</answer><cases>None</cases><sketch>vị tự, phương tích</sketch>"],
    ["Your solution below was checked by exact engines and two independent reviewers", (p) => pureAsk(p) && fixToSynth() ? D.MSYNTH : D.MCOORD],
    ["Rewrite the solution below into the exact layout", (p) => p.includes("MARK-SYNTH") ? D.SYNTH : D.COORD],
    ["You are reviewer A of 2", (p) => p.includes("PURE GEOMETRY WAS REQUIRED") && p.includes("MARK-COORD") ? '<verdict>FLAG</verdict><flags>[{"severity": "major", "where": "a)", "issue": "uses coordinates although pure geometry was required", "test": null}]</flags><score>0.5</score><checks>- method</checks>' : '<verdict>PASS</verdict><flags>[]</flags><score>1</score><checks>- every step</checks>'],
    ["You are reviewer B of 2", '<verdict>PASS</verdict><flags>[]</flags><score>1</score><checks>- same</checks>'],
    ["You are the META-VERIFIER", (p) => { const n = (p.split("THE ISSUES:")[1].split("OUTPUT exactly")[0].match(/^\\\\d+\\\\. /gm) || []).length; return "<decision>FIX</decision><rulings>" + JSON.stringify(Array.from({ length: Math.max(n, 1) }, (_, i) => ({ issue: i + 1, real: true, severity: "major", quote: "", why: "coordinates" }))) + "</rulings>"; }],
    ["You are a strict verifier of a mathematical solution", "<verdict>PASS</verdict><issues>None</issues><score>1</score>"],
    ["FAST MODE", "<problem>x</problem><task>none</task><methods>- x | known</methods><answer>done</answer><claim>none</claim><steps>1. MARK-COORD</steps><checks>[]</checks>"],
    ["Reply with only JSON", "{}"]
  ] };
})()""" % json.dumps({"TRANSL": TRANSL, "MCOORD": md(COORD), "MSYNTH": md(SYNTH), "COORD": COORD, "SYNTH": SYNTH})

ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label, flush=True)

def run(pg, pure, fix, mode="normal", wait=900):
    pg.goto("file:///home/claude/test-pure.html")
    pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-auto-path', '0'); localStorage.setItem('mpt-lang', 'vi'); localStorage.setItem('mpt-use-web', '0')")
    pg.reload(); pg.wait_for_timeout(1500)
    pg.evaluate("(v) => { window.__FIX = v; }", fix)
    pg.click('label.mode:has(input[value="%s"])' % mode)
    if pg.is_checked("#pureGeo") != pure: pg.click("#pureGeo")
    pg.fill("#problem", PROBLEM); pg.fill("#background", "")
    t0 = time.time()
    pg.evaluate("document.querySelector('#form').requestSubmit()")
    for _ in range(4 * wait):
        pg.wait_for_timeout(250)
        st = pg.evaluate("[document.querySelector('#stopBtn').hidden, document.querySelector('#runStatus').textContent]")
        if time.time() - t0 > 3 and st[0] and st[1]: break
    pg.wait_for_timeout(500)
    C = pg.evaluate("window.__calls.map((c) => c.prompt)")
    r = pg.evaluate("(() => Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).filter((r) => r && r.ctx && r.ctx.solution).sort((a, b) => b.updatedAt - a.updatedAt)[0] || {})()")
    sol = pg.text_content("#solution") or ""
    panel = pg.text_content("#geoBody") or ""
    return C, r, sol, panel, round(time.time() - t0)

if __name__ == "__main__":
    build.build("test-pure.html", SCENARIO)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
        pg = b.new_page(viewport={"width": 1100, "height": 900}); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        # 1) pure ON, the repair gives the synthetic solution
        C, r, sol, panel, s = run(pg, True, "synth")
        print("run 1: %d s, %d calls" % (s, len(C)))
        solve = [c for c in C if "You are an outstanding, careful mathematics teacher" in c]
        ag = (r.get("ag") or {})
        goals = ag.get("goals") or []
        check("both parts certified exactly: " + str([(g.get("status"), g.get("method")) for g in goals]), len(goals) == 2 and all(g.get("status") == "proven" and "identity" in (g.get("method") or "") for g in goals))
        ga = goals[0] if goals else {}
        check("part a) reduced to IJ ⊥ AG with D' (route): " + json.dumps(ga.get("chain"))[:200], ga.get("chain") and any(x in ("perp a g i j", "perp i j d h", "perp i j a g") for x in ga["chain"].get("assume", [])) and any("LCOther(d, h, i" in a["construction"] for a in ga["chain"].get("aux", [])))
        check("the solve prompt gets the route and the verified facts (IJ ⊥ AG)", solve and "ROUTE FOUND for part a" in solve[0] and "FACTS ABOUT THIS FIGURE" in solve[0] and ("IJ ⊥ AG" in solve[0] or "AG ⊥ IJ" in solve[0] or "IJ ⊥ DH" in solve[0]))
        check("the solve prompt has the pure-geometry rule", solve and "PURE GEOMETRY (the student asked for it)" in solve[0])
        check("no engine talk about the facts' origin is asked for (private notes)", solve and "never say where they come from" in solve[0])
        revA = [c for c in C if c.startswith("You are reviewer A of 2")]
        revB = [c for c in C if c.startswith("You are reviewer B of 2")]
        check("reviewers A and B treat coordinates as a breach", revA and revB and all("PURE GEOMETRY WAS REQUIRED" in c for c in revA + revB))
        rep = [c for c in C if "Your solution below was checked by exact engines and two independent reviewers" in c]
        check("the repair prompt has the pure-geometry rule", rep and all("PURE GEOMETRY (the student asked for it)" in c for c in rep))
        check("the repair prompt gets the route and the verified facts", rep and all("ROUTE for part a" in c and "FACTS ABOUT THIS FIGURE" in c for c in rep))
        fmt = [c for c in C if "Rewrite the solution below into the exact layout" in c]
        check("the exam-format rewrite keeps it synthetic", not fmt or all("Keep the solution's synthetic method" in c for c in fmt))
        check("final solution is the synthetic one, no fallback line", "MARK-SYNTH" in sol and "Chưa tìm được lời giải hình học thuần" not in sol)
        check("the run is saved with pure = true", r.get("pure") is True)
        check("the geometry panel shows the exact-algebra verdict and the route", "Proved (exact algebra)" in panel or "exact algebra" in panel)
        # 2) pure ON, the repair still uses coordinates: the fallback line
        C, r, sol, panel, s = run(pg, True, "coord")
        print("run 2: %d s, %d calls" % (s, len(C)))
        check("coordinates kept: one fallback line above the solution", "MARK-COORD" in sol and sol.count("Chưa tìm được lời giải hình học thuần") == 1 and "toạ độ" in sol.split("MARK-COORD")[0])
        # 3) pure OFF
        C, r, sol, panel, s = run(pg, False, "synth")
        print("run 3: %d s, %d calls" % (s, len(C)))
        check("pure OFF: no pure-geometry rule in any prompt", not any("PURE GEOMETRY" in c for c in C))
        check("pure OFF: the coordinate solution passes, no fallback line", "MARK-COORD" in sol and "Chưa tìm được" not in sol and r.get("pure") is False)
        check("pure OFF: the solve prompt still gets the route and facts", any("ROUTE FOUND for part a" in c for c in C if "You are an outstanding" in c))
        # 4) remembered: the checkbox comes back checked after a reload
        pg.goto("file:///home/claude/test-pure.html"); pg.wait_for_timeout(800)
        pg.evaluate("localStorage.setItem('mpt-pure-geo', '1')"); pg.reload(); pg.wait_for_timeout(1200)
        check("the choice is remembered on this device", pg.is_checked("#pureGeo"))
        lbl = pg.text_content("label[for=pureGeo]") or ""
        check("Vietnamese label: " + lbl.strip(), "hình học thuần (không toạ độ, vectơ, số phức)" in lbl)
        # 5) Deep and Fast carry the rule
        C, r, sol, panel, s = run(pg, True, "synth", mode="deep")
        print("run 4 (Deep): %d s, %d calls" % (s, len(C)))
        check("Deep: the solve prompt has the pure rule", any("PURE GEOMETRY (the student asked for it)" in c for c in C if "You are an outstanding" in c))
        C, r, sol, panel, s = run(pg, True, "synth", mode="fast", wait=300)
        print("run 5 (Fast): %d s, %d calls" % (s, len(C)))
        check("Fast: the prompt has the pure rule", any("PURE GEOMETRY (the student asked for it)" in c for c in C if "FAST MODE" in c))
        check("no page errors " + str(errs[:3]), not errs)
        b.close()
    print("ALL PASS" if ok else "SOME FAILED")
