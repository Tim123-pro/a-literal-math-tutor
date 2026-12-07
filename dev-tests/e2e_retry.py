import sys
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox","--allow-file-access-from-files"])
    pg = b.new_context(viewport={"width": 1280, "height": 900}).new_page()
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("file:///home/claude/test-v9-exam.html"); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_timeout(2500)
    pg.click("#settingsToggle"); pg.select_option("#lang", "vi"); pg.uncheck("#useAG"); pg.click("#settingsToggle")
    pg.fill("#problem", "Bài 7"); pg.fill("#background", "Lớp 9")
    pg.click("#runBtn"); pg.wait_for_timeout(1500)
    if pg.is_visible("#previewGo"): pg.click("#previewGo")
    for i in range(300):
        pg.wait_for_timeout(500)
        st = pg.evaluate("[...document.querySelectorAll('.qchip')].map(c=>c.className)")
        if st and all("st-done" in s or "st-error" in s for s in st): break
    print("status:", st, "|", pg.inner_text("#runStatus")[:200])
    print("solve attempts:", pg.evaluate("window.__calls.filter(c=>c.route==='WRITE-UP STYLE FOR ## Solution').map(c=>[c.effort, c.failed||'ok'])"), "retries:", pg.evaluate("window.__retries"))
    print("errors:", errs[:3])
    b.close()
