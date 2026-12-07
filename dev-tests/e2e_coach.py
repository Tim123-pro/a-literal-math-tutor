from playwright.sync_api import sync_playwright
import sys
W=int(sys.argv[1]) if len(sys.argv)>1 else 1100
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox","--allow-file-access-from-files"])
    pg = b.new_context(viewport={"width": W, "height": 900}).new_page()
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("file:///home/claude/test-v14-coach.html"); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_timeout(2500)
    pg.click("#settingsToggle"); pg.select_option("#lang", "vi"); pg.click("#settingsToggle")
    pg.fill("#problem", "x"); pg.fill("#background", "Lớp 9"); pg.click("#runBtn"); pg.wait_for_timeout(1500)
    if pg.is_visible("#previewGo"): pg.click("#previewGo")
    for i in range(400):
        pg.wait_for_timeout(500)
        st = pg.evaluate("[...document.querySelectorAll('.qchip')].map(c=>c.className)")
        if st and all("st-done" in s or "st-error" in s for s in st): break
    print("run:", st)
    pg.click("#tab-attempt"); pg.wait_for_timeout(600)
    print("solution hidden:", pg.evaluate("getComputedStyle(document.querySelector('#solution')).display==='none'"), "| veil:", pg.is_visible("#solVeil") if False else pg.evaluate("!document.querySelector('#solVeil').hidden"), "| coach figure:", pg.evaluate("!!document.querySelector('#coachBox .geo-figwrap')"))
    pg.fill("#attemptText", "1) Tứ giác BFEC nội tiếp vì góc BFC = góc BEC = 90°\n2) nên AF.AB = AE.AC vì tam giác AFE cân")
    pg.click("#attemptBtn")
    for i in range(120):
        pg.wait_for_timeout(500)
        if pg.evaluate("!!document.querySelector('#coachBox .coach-sum')"): break
    pg.wait_for_timeout(500)
    print("route:", pg.inner_text("#coachBox .coach-sum .badge"), "| step badges:", pg.evaluate("[...document.querySelectorAll('.coach-steps .badge')].map(b=>b.textContent)"))
    print("engine lines:", pg.evaluate("[...document.querySelectorAll('.coach-eng li')].map(l=>l.innerText.slice(0,60))"))
    cp = pg.evaluate("window.__calls.find(c=>c.route==='coaching ONE student').prompt")
    print("check prompt has engine evidence:", "ENGINE CHECK OF THE STUDENT'S STEPS" in cp, "| has study rule:", "STUDY MODE, THE MOST IMPORTANT RULE" in cp)
    print("fix hidden first:", pg.evaluate("!document.querySelector('.coach-fix')"))
    bub = lambda: pg.evaluate("[...document.querySelectorAll('.coach-log .bubble')].map(b=>(b.classList.contains('me')?'ME: ':'T: ')+b.innerText.slice(0,50))")
    print("dialog 0:", bub())
    pg.click("text=Gợi ý thêm"); pg.wait_for_timeout(300)
    print("after hint:", bub()[-1], "| reveal link now:", pg.is_visible("text=Em thật sự không biết, cho em xem bước này"))
    def send(t):
        pg.fill(".coach-input", t); pg.click(".coach-now >> text=Gửi")
        for i in range(60):
            pg.wait_for_timeout(300)
            if not pg.evaluate("!!document.querySelector('.bubble.typing')"): break
        pg.wait_for_timeout(300)
    send("tam giác AEF và ABC")
    print("after partly:", bub()[-2:])
    send("AEF đồng dạng ABC (g.g) vì chung góc A và góc AEF = góc ABC")
    print("after right: label", pg.inner_text(".coach-now .label"), "| done:", pg.evaluate("[...document.querySelectorAll('.coach-done')].map(x=>x.textContent)"), "| text has new step:", "g.g" in pg.input_value("#attemptText"))
    pg.click("text=Gợi ý thêm"); pg.click("text=Em thật sự không biết, cho em xem bước này"); pg.wait_for_timeout(300)
    print("shown:", bub()[-1])
    pg.click("text=Hiểu rồi, sang bước tiếp →"); pg.wait_for_timeout(300)
    print("now:", pg.inner_text(".coach-now .label"))
    pg.locator("#sec-attempt").screenshot(path="/home/claude/v14-coach-%d.png" % W)
    # persistence
    pg.wait_for_timeout(1500)
    pg.reload(); pg.wait_for_timeout(2500)
    pg.click("#navHistory") if pg.is_visible("#navHistory") else None
    print("errors:", errs[:3])
    b.close()
