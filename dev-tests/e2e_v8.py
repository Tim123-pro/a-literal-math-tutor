import json, sys
from playwright.sync_api import sync_playwright
which = sys.argv[1]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox","--allow-file-access-from-files"])
    ctx = b.new_context(viewport={"width": 1280, "height": 900})
    pg = ctx.new_page()
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("file:///home/claude/test-v8-%s.html" % which); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_timeout(2500)
    def calls(): return pg.evaluate("window.__calls.map(c=>({r:c.route,m:c.model,e:c.effort}))")
    def run(problem, bg="Lớp 9 Việt Nam", quick=False, wait=240):
        pg.fill("#problem", problem); pg.fill("#background", bg)
        if quick:
            pg.click('label.mode:has(input[value="fast"])')   # Quick mode became Fast mode (#42)
        pg.click("#runBtn"); pg.wait_for_timeout(1500)
        if pg.is_visible("#previewGo"): pg.click("#previewGo")
        for i in range(wait*2):
            pg.wait_for_timeout(500)
            st = pg.evaluate("[...document.querySelectorAll('.qchip')].map(c=>c.className)")
            if st and all(("st-done" in s or "st-error" in s or "st-stopped" in s) for s in st): break
        return pg.evaluate("[...document.querySelectorAll('.qchip')].map(c=>c.className)")
    if which == "geo":
        st = run("IMO 2005 P1 equilateral hexagon")
        print("status:", st, "|", pg.inner_text("#runStatus"))
        print("jobs:", [j[:2] for j in pg.evaluate("window.__jobs")])
        cs = calls(); print("routes:", [c["r"] for c in cs])
        print("aux asked of Claude:", sum(1 for c in cs if c["r"] and "could not prove" in c["r"]))
        print("claims call model:", [c["m"] for c in cs if c["r"] and "key intermediate" in c["r"]], "| profile model:", [c["m"] for c in cs if c["r"]=="profile"])
        vp = pg.evaluate("window.__calls.find(c=>c.route==='verify').prompt")
        print("verify sees engine check:", "ENGINE CHECK OF THE SOLUTION'S KEY STEPS" in vp)
        print([l for l in vp.splitlines() if l.startswith("- [")])
        print("geo badge:", pg.inner_text("#geoPanel .geo-status"))
        print("aux label:", pg.evaluate("[...document.querySelectorAll('#geoPanel .geo-aux .label')].map(x=>x.textContent)"))
        print("claims panel (replaced by the step check):", pg.query_selector("#geoPanel .geo-claims .label") is None)
        print("claim badges:", pg.evaluate("[...document.querySelectorAll('#geoPanel .geo-claims .badge')].map(x=>x.textContent)"))
        pg.locator("#geoPanel").screenshot(path="/home/claude/v8-geo.png")
    if which == "ineq":
        st = run("1) Nesbitt\n2) AM-GM")
        print("status:", st)
        cs = calls(); print("routes:", [c["r"][:30] if c["r"] else None for c in cs])
        print("profile calls:", sum(1 for c in cs if c["r"]=="profile"), "(2 problems, same background)")
        print("jobs:", [(j[0], j[1], j[2].get("cert_status")) for j in pg.evaluate("window.__jobs")])
        for i in range(2):
            pg.click(".qchip >> nth=%d" % i); pg.wait_for_timeout(600)
            print("problem", i+1, "alg badge:", pg.inner_text("#algPanel .alg-status"))
        sp = [c for c in pg.evaluate("window.__calls") if c["route"]=="solve"]
        print("solve prompts mention certificate proof:", ["PROVEN by a certificate" in c["prompt"] for c in sp])
        pg.locator("#algPanel").screenshot(path="/home/claude/v8-ineq.png")
        # second batch: profile cache across runs (same background)
        n0 = len(cs)
        st = run("1) Nesbitt", quick=True)
        cs2 = calls()[n0:]
        print("quick run status:", st[-1:], "| routes:", [c["r"][:25] if c["r"] else None for c in cs2])
        print("quick: profile calls:", sum(1 for c in cs2 if c["r"]=="profile"), "| verify calls:", sum(1 for c in cs2 if c["r"]=="verify"))
        print("quick models:", {c["r"][:12]: (c["m"], c["e"]) for c in cs2 if c["r"]})
        print("profile gaps note:", pg.inner_text("#profileGaps")[:90] if pg.is_visible("#profileGaps") else "(hidden)")
    print("errors:", errs[:6])
    b.close()
