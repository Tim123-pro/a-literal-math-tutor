from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox","--allow-file-access-from-files"])
    pg = b.new_context(viewport={"width": 1100, "height": 1000}).new_page()
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("file:///home/claude/test-alt.html"); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_timeout(2000)
    print("second-way setting default:", pg.is_checked("#altSolution"))
    pg.fill("#problem", "x"); pg.click("#runBtn"); pg.wait_for_timeout(1500)
    if pg.is_visible("#previewGo"): pg.click("#previewGo")
    for i in range(400):
        pg.wait_for_timeout(500)
        st = pg.evaluate("[...document.querySelectorAll('.qchip')].map(c=>c.className)")
        if st and all("st-done" in s or "st-error" in s for s in st): break
    sp = pg.evaluate("(window.__calls.find(c=>(c.prompt||'').includes('TASK: Solve the problem completely'))||{}).prompt||''")
    print("solve prompt asks for a second method:", "## Another solution" in sp)
    print("headings:", pg.evaluate("[...document.querySelectorAll('#solution h2, .solution h2')].map(h=>h.textContent)"))
    print("Cách 2 shown:", pg.evaluate("document.querySelector('.solution') && document.querySelector('.solution').innerText.includes('Cách 2')"))
    print("errors:", errs)
    b.close()
