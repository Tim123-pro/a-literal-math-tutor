"""The pure-geometry option ("Lời giải: hình học thuần (không toạ độ, vectơ, số phức)", 2.1.0), end to end with a mock
Claude and the REAL geometry engines, on Mai Phú Khang's problem (eval h11), in Vietnamese.

Needs the same setup as e2e_deep_mpk.py (page at /home/claude/math-path-tutor.html, harness, libraries, engine server
on 8766). Run:  python3 e2e_pure_geo.py     (about 3 minutes)

Checks
- the checkbox: Vietnamese label, off by default, remembered after a reload
- Normal, pure on: every solve prompt carries the PURE GEOMETRY rules and the mined lemmas (IJ ⊥ AG) as private facts;
  reviewer B checks "5. PURE GEOMETRY"; the engines still certify both parts (exact check) and look for a synthetic
  route through the lemmas; the synthetic solution is shown with NO fallback line; the run is saved with pure: true
- Normal, pure on, Claude keeps writing coordinates (the mock ignores the rule): reviewer B flags it, one repair, and
  the final solution starts with ONE line "Chưa tìm được lời giải hình học thuần; dưới đây là lời giải đã kiểm chứng
  bằng toạ độ." (never silently)
- Normal, pure off: no PURE GEOMETRY rule anywhere, no fallback line, no lemma chain (cheaper); lemmas still in the prompts
- Fast and Deep, pure on: the FAST MODE prompt / Deep's solve prompts carry the rule
"""
import json, re, sys, time
sys.path.insert(0, "/home/claude/a-literal-math-tutor/dev-tests")
import build
from playwright.sync_api import sync_playwright

_head = open("/home/claude/a-literal-math-tutor/dev-tests/e2e_deep_mpk.py", encoding="utf8").read().split("\nSCENARIO = ")[0]
_ns = {"__name__": "pure"}
exec(_head, _ns)
PROBLEM, TRANSL, COORD_LINES, md, tagged = _ns["PROBLEM"], _ns["TRANSL"], _ns["COORD_LINES"], _ns["md"], _ns["tagged"]
PURE_LINES = ("Phép vị tự tâm $J$ tỉ số $\\frac{JD}{JA}$ biến $A \\mapsto D$, $G \\mapsto H$; mà $IJ$ là đường nối tâm nên $IJ \\perp AG$. MARK-PURE\n"
              "Ta có $HE \\cdot HF = \\mathcal{P}_{H/(I)} = JH^2 - JD^2$ (vì $IJ \\perp DH$) và $JG \\cdot JK = JA \\cdot JD$ nên $J, K, E, F$ cùng thuộc một đường tròn.\n"
              "Vậy $(FJE)$ và $(DAG)$ cắt nhau tại $K \\in GH$ (đpcm).\n### b)\nPhép nghịch đảo tâm $I$ bán kính $r$ biến $(IDL)$ thành đường thẳng $AD$.\n"
              "Vậy ba đường tròn cùng đi qua một điểm (đpcm).")

SCENARIO = """(() => {
  const D = %s;
  const fail = () => localStorage.getItem("purefail") === "1";
  const sol = (p) => (p.includes("PURE GEOMETRY (the student asked for it)") && !fail() ? "PURE" : "COORD");
  const coordy = (p) => /MARK-COORD/.test(p.split("SOLUTION UNDER REVIEW:")[1] || "");
  return { routes: [
    ["You translate a plane-geometry problem into the AlphaGeometry 2 langua", D.TRANSL],
    ["could not prove this geometry problem from its givens", "<aux>none</aux>"],
    ["Break this written solution into the chain of claims", "<steps>[]</steps>"],
    ["You are the computing assistant of a mathematics tutor", "<programs>[]</programs>"],
    ["You plan solutions for a mathematics tutor in DEEP THINKING mode", "<problem>x</problem><approaches>[]</approaches><keep>[]</keep>"],
    ["YOUR APPROACH (solve the problem", (p) => D["T" + sol(p)]],
    ["Your solution below failed verification", (p) => D["T" + sol(p)]],
    ["You are an outstanding, careful mathematics teacher", (p) => D["M" + sol(p)]],
    ["Your solution below was checked by exact engines and two independent reviewers", (p) => D["M" + sol(p)]],
    ["Rewrite the solution below into the exact layout", (p) => (p.includes("MARK-PURE") ? D.MPURE : D.MCOORD)],
    ["Write up to 3 rewrites of it", "<rewrite><change>none</change></rewrite>"],
    ["You are a strict verifier of a mathematical solution", (p) => (p.includes("[Method]") && p.includes("MARK-COORD") ? '<verdict>FAIL</verdict><issues>- [Method] step 1: "hệ trục tọa độ" — not synthetic</issues><score>0.5</score>' : "<verdict>PASS</verdict><issues>None</issues><score>1</score>")],
    ["You are reviewer A of 2", '<verdict>PASS</verdict><flags>[]</flags><score>1</score><checks>- every step</checks>'],
    ["You are reviewer B of 2", (p) => (p.includes("5. PURE GEOMETRY") && coordy(p) ? '<verdict>FLAG</verdict><flags>[{"severity": "major", "where": "step 1", "issue": "dùng hệ trục tọa độ: không phải hình học thuần", "test": null}]</flags><score>0.5</score><checks>- method</checks>' : '<verdict>PASS</verdict><flags>[]</flags><score>1</score><checks>- same</checks>')],
    ["You are reviewer B of a mathematics tutor", "<answer>đã chứng minh</answer><cases>None</cases><sketch>vị tự, phương tích, nghịch đảo</sketch>"],
    ["You are the META-VERIFIER", (p) => { const n = (p.split("THE ISSUES:")[1].split("OUTPUT exactly")[0].match(/^\\d+\\. /gm) || []).length; return "<decision>FIX</decision><rulings>" + JSON.stringify(Array.from({ length: Math.max(n, 1) }, (_, i) => ({ issue: i + 1, real: true, severity: "major", quote: "", why: "method" }))) + "</rulings>"; }],
    ["FAST MODE", "<problem>x</problem><task>[]</task><methods>- vị tự | known</methods><answer>đã chứng minh</answer><claim></claim><steps>1. MARK-FASTPURE</steps><checks>[]</checks>"],
    ["Reply with only JSON", "{}"]
  ] };
})()""" % json.dumps({"TRANSL": TRANSL, "TPURE": tagged(PURE_LINES), "TCOORD": tagged(COORD_LINES), "MPURE": md(PURE_LINES), "MCOORD": md(COORD_LINES)})

ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label, flush=True)

def run(pg, mode, pure, fail=False, wait_s=400, tag=""):
    pg.evaluate("([p, f]) => { localStorage.setItem('mpt-pure-geo', p ? '1' : '0'); localStorage.setItem('purefail', f ? '1' : '0'); }", [pure, fail])
    pg.reload(); pg.wait_for_timeout(1300)
    pg.click('label.mode:has(input[value="%s"])' % mode)
    pg.fill("#problem", PROBLEM + tag); pg.fill("#background", "")     # a different text: not served from the History cache
    n0 = pg.evaluate("window.__calls.length")
    t0 = time.time()
    pg.evaluate("document.querySelector('#form').requestSubmit()")
    for _ in range(wait_s * 4):
        pg.wait_for_timeout(250)
        st = pg.evaluate("[document.querySelector('#stopBtn').hidden, document.querySelector('#runStatus').textContent]")
        if time.time() - t0 > 3 and st[0] and st[1]: break
    pg.wait_for_timeout(600)
    C = pg.evaluate("(n) => window.__calls.slice(n).map((c) => ({ route: c.route, prompt: c.prompt }))", n0)
    r = pg.evaluate("(() => Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).filter((r) => r && r.ctx && r.ctx.solution).sort((a, b) => b.updatedAt - a.updatedAt)[0] || {})()")
    shown = pg.text_content("#solution") or ""
    return C, r, shown, round(time.time() - t0, 1)

build.build("test-pure.html", SCENARIO)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(viewport={"width": 1100, "height": 900}); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("file:///home/claude/test-pure.html")
    pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-auto-path', '0'); localStorage.setItem('mpt-lang', 'vi'); localStorage.setItem('mpt-use-web', '0')")
    pg.reload(); pg.wait_for_timeout(1300)
    lbl = pg.text_content('label[for="pureGeo"]') or ""
    check("the checkbox is on the Solve page, in Vietnamese: " + lbl.strip(), "hình học thuần (không toạ độ, vectơ, số phức)" in lbl)
    check("off by default", pg.evaluate("!document.querySelector('#pureGeo').checked"))
    pg.check("#pureGeo"); pg.reload(); pg.wait_for_timeout(1000)
    check("remembered after a reload", pg.evaluate("document.querySelector('#pureGeo').checked"))

    # --- Normal, pure on
    C, r, shown, secs = run(pg, "normal", True)
    solves = [c for c in C if "You are an outstanding, careful mathematics teacher" in c["prompt"]]
    check("Normal: the solve prompt has the PURE GEOMETRY rule", solves and "PURE GEOMETRY (the student asked for it)" in solves[0]["prompt"])
    proofs = lambda c: "PROVEN synthetically, every step checked" in c["prompt"] and "New points: " in c["prompt"]      # porism (E2)
    check("Normal: a checked proof, or the mined lemmas (IJ ⊥ AG), are private facts in the solve prompt", solves and proofs(solves[0]) or solves and "LEMMAS THAT HOLD IN THIS FIGURE" in solves[0]["prompt"] and re.search(r"perp (a g i j|i j a g|a g j i|g a i j)", solves[0]["prompt"]))
    revB = [c for c in C if "You are reviewer B of 2" in c["prompt"]]
    check("Normal: reviewer B checks 5. PURE GEOMETRY", revB and "5. PURE GEOMETRY" in revB[0]["prompt"])
    goals = (r.get("ag") or {}).get("goals") or []
    check("the engines certify both parts exactly: " + str([g.get("method") for g in goals]), len(goals) == 2 and all(g.get("status") == "proven" for g in goals))
    check("the engine looked for a synthetic route through the lemmas: " + str([(g.get("chain") or {}).get("status") for g in goals]), any(g.get("chain") or g.get("method") == "porism" for g in goals))
    check("the synthetic solution is shown, with no fallback line", "MARK-PURE" in shown and "Chưa tìm được lời giải hình học thuần" not in shown)
    check("saved with pure: true", r.get("pure") is True)
    print("   Normal pure: %d calls, %.1f s" % (len(C), secs))

    # --- Normal, pure on, Claude keeps using coordinates
    C, r, shown, secs = run(pg, "normal", True, fail=True, tag=" (2)")
    revB = [c for c in C if "You are reviewer B of 2" in c["prompt"]]
    reps = [c for c in C if "Your solution below was checked by exact engines and two independent reviewers" in c["prompt"]]
    check("pure but coordinates: reviewer B flags it and one repair is asked with the rule", revB and reps and "PURE GEOMETRY (the student asked for it)" in reps[0]["prompt"])
    first = shown.strip().split("\n")[0]
    check("the final solution starts with ONE fallback line: " + first[:120], "Chưa tìm được lời giải hình học thuần; dưới đây là lời giải đã kiểm chứng bằng toạ độ" in shown and shown.count("Chưa tìm được lời giải hình học thuần") == 1 and "MARK-COORD" in shown)
    print("   Normal pure (fallback): %d calls, %.1f s" % (len(C), secs))

    # --- Normal, pure off
    C, r, shown, secs = run(pg, "normal", False)
    check("pure off: no PURE GEOMETRY rule in any prompt", not any("PURE GEOMETRY (the student asked for it)" in c["prompt"] for c in C))
    check("pure off: no fallback line, coordinates allowed", "MARK-COORD" in shown and "Chưa tìm được lời giải hình học thuần" not in shown)
    check("pure off: a proof or the lemmas reach the solve prompt", any("LEMMAS THAT HOLD IN THIS FIGURE" in c["prompt"] or proofs(c) for c in C if "You are an outstanding" in c["prompt"]))
    check("pure off: no lemma chain in Normal (cheaper)", not any(g.get("chain") for g in ((r.get("ag") or {}).get("goals") or [])))
    print("   Normal, pure off: %d calls, %.1f s" % (len(C), secs))

    # --- Fast and Deep, pure on
    C, r, shown, secs = run(pg, "fast", True)
    fp = [c for c in C if "FAST MODE" in c["prompt"]]
    check("Fast: the one call carries the PURE GEOMETRY rule", fp and "PURE GEOMETRY (the student asked for it)" in fp[0]["prompt"])
    C, r, shown, secs = run(pg, "deep", True)
    ds = [c for c in C if "You are an outstanding, careful mathematics teacher" in c["prompt"]]
    check("Deep: the solve prompt carries the PURE GEOMETRY rule and the lemmas", ds and "PURE GEOMETRY (the student asked for it)" in ds[0]["prompt"] and ("LEMMAS THAT HOLD IN THIS FIGURE" in ds[0]["prompt"] or proofs(ds[0])))
    check("Deep: the synthetic solution, no fallback line", "MARK-PURE" in shown and "Chưa tìm được" not in shown)
    print("   Deep pure: %d calls, %.1f s" % (len(C), secs))
    check("no page errors " + str(errs[:3]), not errs)
    b.close()
print("ALL PASS" if ok else "SOME FAILED")
