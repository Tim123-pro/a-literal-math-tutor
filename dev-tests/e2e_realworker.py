from playwright.sync_api import sync_playwright
import time
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = b.new_context(viewport={"width": 1100, "height": 900}).new_page()
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
    logs=[]; pg.on("console", lambda m: logs.append(m.text) if m.type in ("error","warning") else None)
    pg.goto("http://127.0.0.1:8770/test-realworker.html"); pg.wait_for_timeout(2500)
    pg.click("#settingsToggle"); pg.wait_for_timeout(300)
    t0=time.time(); pg.click("#selfTestBtn")
    for i in range(600):
        pg.wait_for_timeout(1000)
        if not pg.is_disabled("#selfTestBtn"): break
    print("seconds:", round(time.time()-t0))
    print(pg.inner_text("#selfTestSum"))
    for l in pg.evaluate("[...document.querySelectorAll('#selfTestList li')].map(l=>l.innerText.replace(/\\n/g,' | '))"): print("  ", l)
    print("sources:", pg.evaluate("[AG.source||null, ALG.source||null]") if False else "")
    print("errors:", errs[:3], logs[:5])
    b.close()
