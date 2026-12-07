from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox","--allow-file-access-from-files"])
    pg = b.new_context(viewport={"width": 1100, "height": 1000}).new_page()
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("file:///home/claude/test-grade.html"); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_timeout(2000)
    pg.click("#settingsToggle"); pg.select_option("#lang", "vi"); pg.click("#settingsToggle")
    pg.fill("#problem", "x"); pg.click("#runBtn"); pg.wait_for_timeout(1500)
    if pg.is_visible("#previewGo"): pg.click("#previewGo")
    for i in range(400):
        pg.wait_for_timeout(500)
        st = pg.evaluate("[...document.querySelectorAll('.qchip')].map(c=>c.className)")
        if st and all("st-done" in s or "st-error" in s for s in st): break
    print("run:", st)
    pg.click("#tab-grade"); pg.wait_for_timeout(500)
    print("intro:", pg.inner_text("#gradeIntro")[:80], "| out of:", pg.input_value("#gradeMax"))
    pg.set_input_files("#gradeFiles", "/home/claude/tests/student.pdf")
    for i in range(60):
        pg.wait_for_timeout(500)
        if pg.input_value("#gradeText"): break
    print("pages:", pg.inner_text("#gradeFilesName"), "| transcript:", pg.input_value("#gradeText")[:80].replace("\n"," / "))
    ocr = pg.evaluate("(window.__calls.find(c=>(c.prompt||'').includes(\"student's handwritten\"))||{})")
    print("ocr call: model", ocr.get("model"), "effort", ocr.get("effort"), "images", ocr.get("images"))
    pg.fill("#gradeMax", "7"); pg.dispatch_event("#gradeMax", "change")
    pg.click("#gradeRunBtn")
    for i in range(120):
        pg.wait_for_timeout(500)
        if pg.query_selector(".grade-total"): break
    print("total:", pg.inner_text(".grade-total") if pg.query_selector(".grade-total") else None)
    print("parts:", pg.evaluate("[...document.querySelectorAll('.grade-parts .badge')].map(x=>x.textContent)"))
    print("items:", pg.evaluate("[...document.querySelectorAll('.gi-mark')].map(x=>x.textContent)"))
    print("sections:", pg.evaluate("[...document.querySelectorAll('.grade-part h3, .grade-part summary')].map(x=>x.textContent)"))
    print("engine rows:", pg.evaluate("[...document.querySelectorAll('.grade-part.fold li')].map(x=>x.innerText.replace(/\\s+/g,' ').slice(0,90))"))
    gp = pg.evaluate("(window.__calls.find(c=>(c.prompt||'').includes('strict, fair examiner grading'))||{}).prompt||''")
    print("grade prompt has engine check:", "ENGINE CHECK OF EVERY CLAIM" in gp, "| has rubric:", "MARK SCHEME (JSON)" in gp)
    pg.wait_for_timeout(3000)
    pg.reload(); pg.wait_for_timeout(2500)
    pg.click('[data-page="history"]'); pg.wait_for_timeout(800)
    pg.locator(".hitem [data-act=open]").first.click(); pg.wait_for_timeout(1500)
    pg.click("#tab-grade"); pg.wait_for_timeout(800)
    print("after reload total:", pg.inner_text(".grade-total") if pg.query_selector(".grade-total") else None)
    pg.locator("#sec-grade").screenshot(path="/tmp/grade.png")
    print("errors:", errs)
    b.close()
