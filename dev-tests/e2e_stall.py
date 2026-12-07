from playwright.sync_api import sync_playwright
import time
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = b.new_context(); pg = ctx.new_page()
    held = []
    ctx.route("**/sympy-1.12*", lambda route: held.append(route))   # never answered: a dead connection
    pg.goto("http://127.0.0.1:8770/test-v10-real.html"); pg.wait_for_timeout(1500)
    pg.evaluate("caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k))))")
    pg.click("#settingsToggle"); pg.wait_for_timeout(300); pg.click("#selfTestBtn")
    t0 = time.time()
    while time.time() - t0 < 300:
        pg.wait_for_timeout(3000)
        s = pg.inner_text("#selfTestSum")
        if "Engines loaded" in s: break
    print("after %.0f s:" % (time.time() - t0), s[:400]); print("sympy requests held:", len(held))
    pg.wait_for_timeout(20000)
    rows = pg.evaluate("[...document.querySelectorAll('#selfTestList li')].map(l=>l.innerText.replace(/\\s+/g,' ').slice(0,70))")
    print("geometry rows:", [r for r in rows if 'Geometry' in r][:3]); print("algebra rows:", [r for r in rows if 'Algebra' in r][:2])
    b.close()
