from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox","--allow-file-access-from-files"])
    pg = b.new_context(viewport={"width": 1100, "height": 1000}).new_page()
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("file:///home/claude/test-practice.html"); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_timeout(2000)
    pg.click("#settingsToggle"); pg.select_option("#lang", "vi"); pg.click("#settingsToggle")
    pg.fill("#problem", "x"); pg.click("#runBtn"); pg.wait_for_timeout(1500)
    if pg.is_visible("#previewGo"): pg.click("#previewGo")
    for i in range(400):
        pg.wait_for_timeout(500)
        st = pg.evaluate("[...document.querySelectorAll('.qchip')].map(c=>c.className)")
        if st and all("st-done" in s or "st-error" in s for s in st): break
    print("guide visible:", pg.is_visible("#studyGuide"), "|", pg.inner_text("#studyGuide summary"))
    pg.click("#studyGuide summary"); pg.wait_for_timeout(300)
    print("guide steps:", pg.evaluate("document.querySelectorAll('#studyGuide li').length"), "|", pg.inner_text("#studyGuide li:nth-child(5)")[:120])
    pg.click("#tab-practice"); pg.wait_for_timeout(400)
    pg.click("#practiceBtn")
    for i in range(120):
        pg.wait_for_timeout(500)
        if pg.query_selector(".pr-level"): break
    print("status:", pg.inner_text("#practiceStatus"))
    print("levels:", pg.evaluate("[...document.querySelectorAll('.pr-level h3')].map(x=>x.textContent + ' (' + x.parentNode.querySelectorAll('.pr-item').length + ')')"))
    print("checked notes:", pg.evaluate("[...document.querySelectorAll('.pr-item .footnote')].map(x=>x.textContent).filter(t=>t.includes('engine')).length"))
    # MCQ
    pg.locator(".pr-choice").first.click(); pg.wait_for_timeout(300)
    print("mcq:", pg.evaluate("document.querySelector('.pr-choice.right') ? 'marked right' : 'none'"), "| progress:", pg.inner_text("#practiceBox > p.footnote"))
    # free response in level 3 (the x = 9 item): grader says correct with x = 2 → engine must refute
    items = pg.locator(".pr-level").nth(2).locator(".pr-item")
    items.first.locator("textarea").fill("Bình phương được x = 2")
    items.first.locator("button.primary").click()
    for i in range(80):
        pg.wait_for_timeout(500)
        if items.first.locator(".pr-result").count(): break
    print("result:", items.first.locator(".pr-result").inner_text().replace("\n", " | ")[:200])
    items.first.locator("button:has-text('Gợi ý')").click(); pg.wait_for_timeout(200)
    print("hint shown:", items.first.locator(".walk-ask").count())
    print("progress:", pg.inner_text("#practiceBox > p.footnote"))
    pg.wait_for_timeout(2500)
    pg.reload(); pg.wait_for_timeout(2500)
    pg.click('[data-page="history"]'); pg.wait_for_timeout(800)
    pg.locator(".hitem [data-act=open]").first.click(); pg.wait_for_timeout(1500)
    pg.click("#tab-practice"); pg.wait_for_timeout(600)
    print("after reload progress:", pg.inner_text("#practiceBox > p.footnote") if pg.query_selector("#practiceBox > p.footnote") else None)
    pg.locator("#sec-practice").screenshot(path="/tmp/practice.png")
    print("errors:", errs)
    b.close()
