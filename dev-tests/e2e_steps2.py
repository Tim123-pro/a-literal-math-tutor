from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox","--allow-file-access-from-files"])
    pg = b.new_context(viewport={"width": 1100, "height": 1000}).new_page()
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("file:///home/claude/test-steps2.html"); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_timeout(2000)
    pg.click("#settingsToggle"); pg.select_option("#lang", "vi"); pg.click("#settingsToggle")
    pg.fill("#problem", "x"); pg.click("#runBtn"); pg.wait_for_timeout(1500)
    if pg.is_visible("#previewGo"): pg.click("#previewGo")
    for i in range(400):
        pg.wait_for_timeout(500)
        st = pg.evaluate("[...document.querySelectorAll('.qchip')].map(c=>c.className)")
        if st and all("st-done" in s or "st-error" in s for s in st): break
    print("run:", st)
    print("panel:", pg.is_visible("#stepsPanel"), "|", pg.inner_text("#stepsPanel h3") if pg.query_selector("#stepsPanel") else None, "|", pg.inner_text("#stepsPanel .alg-status") if pg.query_selector("#stepsPanel") else None)
    print("rows:"); [print("  ", r) for r in pg.evaluate("[...document.querySelectorAll('#stepsPanel .geo-claims li')].map(l=>l.innerText.replace(/\\s+/g,' ').slice(0,150))")]
    calls = pg.evaluate("window.__calls.map(c=>[c.route||c.kind.slice(0,40), c.model, c.effort])")
    print("calls:", calls)
    vp = pg.evaluate("(window.__calls.filter(c=>c.route==='verify').pop()||{}).prompt||''")
    k = vp.find("STEP-BY-STEP"); print("verify has steps:", k >= 0); print(vp[k:k+600])
    print("errors:", errs)
    b.close()
