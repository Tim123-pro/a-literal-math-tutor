import sys
from playwright.sync_api import sync_playwright
W = int(sys.argv[1]) if len(sys.argv) > 1 else 1280
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox","--allow-file-access-from-files"])
    ctx = b.new_context(viewport={"width": W, "height": 900}, accept_downloads=True)
    pg = ctx.new_page()
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("file:///home/claude/test-v9-exam.html"); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_timeout(2500)
    pg.click("#settingsToggle"); pg.select_option("#lang", "vi"); pg.uncheck("#useAG"); pg.click("#settingsToggle")
    pg.fill("#problem", "Bài 7 ..."); pg.fill("#background", "Lớp 9 Việt Nam")
    pg.click("#runBtn"); pg.wait_for_timeout(1500)
    if pg.is_visible("#previewGo"): pg.click("#previewGo")
    for i in range(300):
        pg.wait_for_timeout(500)
        st = pg.evaluate("[...document.querySelectorAll('.qchip')].map(c=>c.className)")
        if st and all("st-done" in s or "st-error" in s for s in st): break
    print("status:", st)
    sp = pg.evaluate("window.__calls.find(c=>c.route==='WRITE-UP STYLE FOR ## Solution')")
    print("solve prompt has exam block:", bool(sp))
    vp = pg.evaluate("(window.__calls.find(c=>c.route==='verify')||{}).prompt||''")
    print("verify keeps exam style:", "exam-style write-up" in vp)
    pg.wait_for_timeout(1500)
    print("exam class:", pg.evaluate("document.querySelector('#solution').className"), "| figures:", pg.evaluate("document.querySelectorAll('#solution .solfig svg').length"), "| tools visible:", pg.is_visible("#pdfBtn"), pg.inner_text("#pdfBtn"))
    print("math errors:", pg.evaluate("document.querySelectorAll('#solution mjx-merror, #solution [data-mjx-error]').length"), "| tags:", pg.evaluate("[...document.querySelectorAll('#solution mjx-container')].filter(c=>c.textContent.includes('(2)')||c.querySelector('[data-mml-node=mlabeledtr]')).length"))
    print("overflow:", pg.evaluate("document.documentElement.scrollWidth"), "vs", W)
    pg.locator("#solution").screenshot(path="/home/claude/v9-sol-%d.png" % W)
    downloads=[]; pg.on("download", lambda d: downloads.append(d))
    import time; t0=time.time()
    pg.click("#pdfBtn")
    for i in range(120):
        pg.wait_for_timeout(500)
        if downloads or pg.evaluate("window.__lastPdfError||''"): break
    print("pdf seconds:", round(time.time()-t0,1)); print("pdf err:", pg.evaluate("window.__lastPdfError||''"), "| btn:", pg.inner_text("#pdfBtn"))
    d = downloads[0]; d.save_as("/home/claude/v9.pdf")
    print("pdf:", d.suggested_filename, pg.evaluate("window.__lastPdf"), "| err:", pg.evaluate("window.__lastPdfError||''"))
    print("button after:", pg.inner_text("#pdfBtn"), "| sheet removed:", pg.evaluate("!document.querySelector('.pdfsheet')"))
    print("errors:", errs[:5])
    b.close()
