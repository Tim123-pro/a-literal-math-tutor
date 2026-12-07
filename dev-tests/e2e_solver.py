from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox","--allow-file-access-from-files"])
    pg = b.new_context(viewport={"width": 1100, "height": 900}).new_page()
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("file:///home/claude/test-v18-solver.html"); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_timeout(2500)
    pg.fill("#problem", "x"); pg.fill("#background", "Lớp 10"); pg.click("#runBtn"); pg.wait_for_timeout(1500)
    if pg.is_visible("#previewGo"): pg.click("#previewGo")
    for i in range(400):
        pg.wait_for_timeout(500)
        st = pg.evaluate("[...document.querySelectorAll('.qchip')].map(c=>c.className)")
        if st and all("st-done" in s or "st-error" in s for s in st): break
    print("run:", st)
    print("panel visible:", pg.is_visible("#solverPanel"), "| badge:", pg.inner_text("#solverPanel .alg-status") if pg.query_selector("#solverPanel") else None)
    print("rows:", pg.evaluate("[...document.querySelectorAll('#solverPanel .geo-claims li')].map(l=>l.innerText.split('\\n').slice(0,3).join(' | ').slice(0,120))"))
    calls = pg.evaluate("window.__calls.map(c=>[c.route||c.kind.slice(0,30), c.model, c.effort])")
    print("calls:", calls)
    sp = pg.evaluate("(window.__calls.find(c=>c.route==='solve')||{}).prompt||''")
    i = sp.find("ALGEBRA SOLVER RESULTS"); print("solve prompt has solver results:", i >= 0); print(sp[i:i+700])
    vp = pg.evaluate("(window.__calls.find(c=>c.route==='verify')||{}).prompt||''")
    print("verify prompt has solver results:", "ALGEBRA SOLVER RESULTS" in vp, "| verify model:", [c for c in calls if c[0]=='verify'])
    print("errors:", errs)
    b.close()
