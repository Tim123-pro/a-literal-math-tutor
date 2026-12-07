from playwright.sync_api import sync_playwright
import time
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = b.new_context()
    pg = ctx.new_page()
    cdp = ctx.new_cdp_session(pg)
    cdp.send("Network.enable")
    cdp.send("Network.emulateNetworkConditions", {"offline": False, "latency": 150, "downloadThroughput": 500000, "uploadThroughput": 100000})
    pg.goto("http://127.0.0.1:8770/test-v10-real.html"); pg.wait_for_timeout(2000)
    pg.evaluate("caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k))))")
    pg.click("#settingsToggle"); pg.wait_for_timeout(300)
    pg.click("#selfTestBtn")
    t0 = time.time(); seen = []
    while time.time() - t0 < 400:
        pg.wait_for_timeout(5000)
        pill = pg.evaluate("(document.querySelector('#engineLoad')||{}).hidden === false ? document.querySelector('#engineLoad').textContent : ''")
        summ = pg.inner_text("#selfTestSum") if pg.query_selector("#selfTestSum") else ""
        if pill and (not seen or seen[-1] != pill): seen.append(pill)
        if "passed" in summ or "failed" in summ.lower() and "Engines loaded" not in summ: break
    print("first visit: %.0f s" % (time.time() - t0)); print("pill samples:", seen[:3], "...", seen[-2:])
    print("summary:", pg.inner_text("#selfTestSum")[:200])
    print("cache keys:", pg.evaluate("caches.keys()"))
    # second visit, still throttled: should come from Cache Storage
    pg.reload(); pg.wait_for_timeout(2000)
    pg.click("#settingsToggle"); pg.wait_for_timeout(300)
    t1 = time.time(); pg.click("#selfTestBtn")
    while time.time() - t1 < 200:
        pg.wait_for_timeout(2000)
        summ = pg.inner_text("#selfTestSum")
        if "Engines loaded" in summ or "passed" in summ: break
    print("second visit engines: %.0f s |" % (time.time() - t1), summ[:120])
    b.close()
