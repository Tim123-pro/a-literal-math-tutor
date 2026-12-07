from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox","--allow-file-access-from-files"])
    pg = b.new_context(viewport={"width": 1100, "height": 1000}).new_page()
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("file:///home/claude/test-defer.html"); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_timeout(2000)
    print("autoPath default:", pg.is_checked("#autoPath"))
    pg.fill("#problem", "x"); pg.click("#runBtn"); pg.wait_for_timeout(1500)
    if pg.is_visible("#previewGo"): pg.click("#previewGo")
    def wait():
        for i in range(400):
            pg.wait_for_timeout(500)
            st = pg.evaluate("[...document.querySelectorAll('.qchip')].map(c=>c.className)")
            if st and all("st-done" in s or "st-error" in s for s in st): return st
    print("run:", wait())
    routes = pg.evaluate("window.__calls.map(c=>c.route||'other')")
    print("calls:", len(routes), "| plan/track calls:", [r for r in routes if r in ('plan','track')])
    print("status:", pg.inner_text("#status") if pg.query_selector("#status") else "")
    print("path button visible:", pg.is_visible("#pathBtn"), "| offer card:", pg.evaluate("!!document.querySelector('.path-offer')"))
    pg.click("#pathBtn"); pg.wait_for_timeout(1500)
    print("after click:", wait())
    routes2 = pg.evaluate("window.__calls.map(c=>c.route||'other')")
    print("new calls:", routes2[len(routes):])
    print("theorems shown:", pg.evaluate("document.querySelectorAll('#overview .track').length"), "| path button hidden:", not pg.is_visible("#pathBtn"))
    pg.reload(); pg.wait_for_timeout(2500)
    print("after reload theorems:", pg.evaluate("document.querySelectorAll('#overview .track').length"))
    print("errors:", errs)
    b.close()
