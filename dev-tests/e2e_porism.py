"""porism in the app (E2), end to end in Chrome: mock Claude, the real geometry engines, the real porism worker and wasm.
Setup as for e2e_deep_mpk.py (page at /home/claude/math-path-tutor.html, harness, libraries, server2.py on 8766).

- Normal, nothing under "What you already know": both parts of Mai Phú Khang's problem proved, the proofs in the prompts,
  the panel's proof in Vietnamese, no word about engines in the solution
- the same with a file that doesn't load: everything as before E2 (exact check + lemmas)
- a grade-9 student: no law of sines and no Stewart in any prompt
- a goal true only in the drawn figure: porism is never asked and nothing is called proved
"""
import json, sys, time
sys.path.insert(0, "/home/claude/a-literal-math-tutor/dev-tests")
import build
from playwright.sync_api import sync_playwright
src = open("/home/claude/a-literal-math-tutor/dev-tests/e2e_deep_mpk.py", encoding="utf8").read().split("\ndef run_page(")[0]
ns = {"__name__": "x"}; exec(src, ns)
EVAL = {p["id"]: p for p in json.load(open("/home/claude/a-literal-math-tutor/dev-tests/geometry-eval/problems.json"))}
def transl(i):
    p = EVAL[i]
    return ("<fit>yes</fit><plain>hình " + i + "</plain><construction>\n" + p["construction"] + "\n</construction><points>" + " ".join(p["points"]) + "</points><facts>" + p["facts"] + "</facts>" +
            "".join("<goal><part>%s</part><say>ý %s</say><pred>%s</pred></goal>" % ("abcdef"[k], "abcdef"[k], g) for k, g in enumerate(p["goals"])) + "<draw>seg a b; seg b c; seg c a</draw>")
def scenario(i, **extra):
    s = ns["SCENARIO"].replace(json.dumps(ns["TRANSL"])[1:-1], json.dumps(transl(i))[1:-1])
    assert json.dumps(transl(i))[1:-1] in s
    return s.replace("return { routes: [", "return { %s routes: [" % "".join("%s: %s, " % (k, json.dumps(v)) for k, v in extra.items()))

ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label, flush=True)

def run(name, scen, bg="", mode="normal"):
    build.build(name, scen)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
        pg = b.new_page(viewport={"width": 1100, "height": 900}); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto("file:///home/claude/" + name)
        pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-auto-path', '0'); localStorage.setItem('mpt-lang', 'vi'); localStorage.setItem('mpt-use-web', '0')")
        pg.reload(); pg.wait_for_timeout(1300)
        pg.click('label.mode:has(input[value="%s"])' % mode)
        pg.fill("#problem", ns["PROBLEM"]); pg.fill("#background", bg)
        t0 = time.time(); pg.evaluate("document.querySelector('#form').requestSubmit()")
        for _ in range(4 * 300):
            pg.wait_for_timeout(250)
            st = pg.evaluate("[document.querySelector('#stopBtn').hidden, document.querySelector('#runStatus').textContent]")
            if time.time() - t0 > 3 and st[0] and st[1]: break
        secs = time.time() - t0; pg.wait_for_timeout(500)
        r = pg.evaluate("(() => Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).filter((r) => r && r.ctx && r.ctx.solution).sort((a, b) => b.updatedAt - a.updatedAt)[0] || {})()")
        out = dict(C=pg.evaluate("window.__calls.map((c) => c.prompt)"), r=r, goals=(r.get("ag") or {}).get("goals") or [], panel=pg.evaluate("(document.querySelector('#geoBody') || {}).textContent || ''"),
                   shown=pg.text_content("#solution") or "", asked=pg.evaluate("(window.__porism || []).length"), errs=errs, secs=secs, u=r.get("usage") or {})
        pg.evaluate("document.querySelectorAll('#geoBody details').forEach((d) => { d.open = true; })")
        try: pg.locator("#geoPanel").screenshot(path="/tmp/porism-panel-%s.png" % name[:-5])
        except Exception: pass
        b.close()
    print("   %s: %s, %d calls, ~%d tokens in, %.1f s" % (name, [(g["status"], g.get("method")) for g in out["goals"]], out["u"].get("calls", 0), out["u"].get("tin", 0), secs))
    return out

A = run("test-porism.html", scenario("h11"))
solve = [c for c in A["C"] if "You are an outstanding, careful mathematics teacher" in c][0]
check("both parts proved by porism", [g.get("method") for g in A["goals"]] == ["porism", "porism"])
check("the proofs are in the solve prompt, once each, marked private", solve.count("PROVEN synthetically, every step checked") == 2 and solve.count("Checked proofs are private") == 1)
check("theorem names in the language of the run", "[đồng dạng" in solve)
check("the panel shows the proof in Vietnamese", A["panel"].count("Chứng minh do porism tìm ra") == 2)
check("the solution says nothing about engines", "porism" not in A["shown"].lower() and "engine" not in A["shown"].lower())
B = run("test-porism-off.html", scenario("h11", porism=False))
check("without the file: as before (exact check and lemmas)", [g.get("method") for g in B["goals"]] == ["exact", "exact"] and any("LEMMAS THAT HOLD IN THIS FIGURE" in c for c in B["C"]) and B["asked"] == 0)
check("the same calls with and without: %d, %d; tokens in %d, %d" % (A["u"].get("calls"), B["u"].get("calls"), A["u"].get("tin"), B["u"].get("tin")), A["u"].get("calls") == B["u"].get("calls") and A["u"].get("tin") <= B["u"].get("tin"))
for i in ("c01", "c11"):       # DDAR leaves these open; the quickest proof of c01 uses the law of sines
    G = run("test-porism-g9.html", scenario(i), bg="Lớp 9 (Việt Nam)")
    U = run("test-porism-all.html", scenario(i))
    names = ("định lí sin", "Ceva dạng sin", "có sin bằng nhau", "Stewart")
    said = lambda o: [n for n in names if any(n in c for c in o["C"])]
    check("%s, grade 9: none of these in any prompt %s (no limit: %s)" % (i, said(G), said(U)), not said(G) and all(g["status"] == "proven" for g in G["goals"]))
T = run("test-porism-trap.html", scenario("c14"))
check("a goal the exact check refutes: porism not asked, nothing called proved", T["asked"] == 0 and all(g["status"] != "proven" for g in T["goals"]))
errs = [e for o in (A, B, G, U, T) for e in o["errs"]]
check("no page errors " + str(errs[:2]), not errs)
print("ALL PASS" if ok else "SOME FAILED"); sys.exit(0 if ok else 1)
