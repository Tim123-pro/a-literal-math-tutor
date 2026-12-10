from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox","--allow-file-access-from-files"])
    pg = b.new_context(viewport={"width": 390, "height": 900}).new_page()
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("file:///home/claude/test-v8-geo.html"); pg.wait_for_timeout(2500)
    pg.click("#settingsToggle"); pg.wait_for_timeout(300)
    print("toggles:", pg.evaluate("document.querySelector('input[name=solveMode]:checked').value"), pg.is_checked("#saveUsage"))
    pg.click("#selfTestBtn")
    for i in range(240):
        pg.wait_for_timeout(500)
        if not pg.is_disabled("#selfTestBtn"): break
    print(pg.inner_text("#selfTestSum"))
    print(pg.evaluate("[...document.querySelectorAll('#selfTestList li')].map(l=>l.innerText.replace(/\\n/g,' | '))"))
    print("overflow:", pg.evaluate("document.documentElement.scrollWidth"), "calls to Claude:", pg.evaluate("window.__calls.length"))
    pg.locator("#settings").screenshot(path="/home/claude/v8-selftest.png")
    print("errors:", errs[:5])
    b.close()
