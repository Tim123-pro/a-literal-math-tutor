from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox","--allow-file-access-from-files"])
    pg = b.new_context(viewport={"width": 1100, "height": 900}).new_page()
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("file:///home/claude/test-v17-walk.html"); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_timeout(2500)
    pg.click("#settingsToggle"); pg.select_option("#lang", "vi"); pg.click("#settingsToggle")
    def solve():
        pg.fill("#problem", "x"); pg.fill("#background", "Lớp 9"); pg.click("#runBtn"); pg.wait_for_timeout(1500)
        if pg.is_visible("#previewGo"): pg.click("#previewGo")
        for i in range(400):
            pg.wait_for_timeout(500)
            st = pg.evaluate("[...document.querySelectorAll('.qchip')].map(c=>c.className)")
            if st and all("st-done" in s or "st-error" in s for s in st): break
        return st
    print("run:", solve())
    print("usage:", pg.inner_text("#usageLine") if pg.query_selector("#usageLine") else None)
    print("walk btn:", pg.is_visible("#walkBtn"), pg.inner_text("#walkBtn"))
    pg.click("#walkBtn")
    for i in range(60):
        pg.wait_for_timeout(300)
        if pg.query_selector(".walk-steps"): break
    print("chain:", pg.evaluate("[...document.querySelectorAll('.walk-link')].map(x=>x.innerText.slice(0,40))"))
    print("steps:", pg.evaluate("[...document.querySelectorAll('.walk-label')].map(x=>x.innerText)"))
    print("figure:", bool(pg.query_selector(".walk .geo-figwrap, .walk svg")), "| highlights:", pg.evaluate("document.querySelectorAll('.walk .geo-hl, .walk .geo-mark.hl').length"))
    pg.click("text=Bước tiếp"); pg.wait_for_timeout(300)
    print("step2 highlights:", pg.evaluate("document.querySelectorAll('.walk .geo-hl, .walk .geo-mark.hl').length"), "| on:", pg.inner_text(".walk-step.on .walk-label"))
    pg.click(".walk-fade input"); pg.wait_for_timeout(300)
    pg.click(".walk-label >> nth=2"); pg.wait_for_timeout(300)
    print("faded step shows ask only:", pg.evaluate("!!document.querySelector('.walk-step.on .walk-ask') && !document.querySelector('.walk-step.on .walk-why')"))
    pg.click("text=Em nghĩ xong rồi"); pg.wait_for_timeout(300)
    print("revealed:", pg.evaluate("!!document.querySelector('.walk-step.on .walk-why')"))
    print("walk route model:", pg.evaluate("(()=>{const c=window.__calls.find(c=>c.route&&c.route.startsWith('Turn this VERIFIED'));return c&&[c.model,c.effort]})()"))
    n0 = pg.evaluate("window.__calls.length")
    print("run2:", solve(), "| new calls:", pg.evaluate("window.__calls.length") - n0)
    print("status:", pg.inner_text("#status") if pg.query_selector("#status") else "", "| usage:", pg.inner_text("#usageLine"))
    print("errors:", errs)
    b.close()
