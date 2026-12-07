from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox","--allow-file-access-from-files"])
    ctx = b.new_context(viewport={"width": 1280, "height": 900})
    pg = ctx.new_page()
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("file:///home/claude/test-e2e2-v8.html"); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_timeout(3000)
    print("1 demo selected, queue hidden:", pg.is_hidden("#queue"), "| banner visible:", pg.is_visible("#exampleBanner"))
    pg.fill("#problem", "1) 1/(x-1)+1/(x+1) >= 2/x\n2) 1/x <= 1/(x+2)")
    pg.click("#runBtn"); pg.wait_for_timeout(1200)
    print("2 preview:", pg.inner_text("#previewHead"), "| items:", pg.evaluate("document.querySelectorAll('#previewList .pv').length"), "| go:", pg.inner_text("#previewGo"))
    pg.screenshot(path="e1.png")
    pg.click("#previewGo"); pg.wait_for_timeout(500)
    print("3 queue chips:", pg.evaluate("[...document.querySelectorAll('.qchip')].map(c=>c.textContent)"))
    for i in range(60):
        pg.wait_for_timeout(500)
        st = pg.evaluate("[...document.querySelectorAll('.qchip')].map(c=>c.className)")
        if all("st-done" in s for s in st): break
    print("4 after run:", pg.evaluate("[...document.querySelectorAll('.qchip')].map(c=>c.textContent)"), "| max parallel calls:", pg.evaluate("window.__conc()"))
    print("   run status:", pg.inner_text("#runStatus"))
    # switch to 2nd problem
    pg.click(".qchip >> nth=1"); pg.wait_for_timeout(500)
    print("5 selected 2nd; badge:", pg.inner_text("#solBadge"), "| steps tab:", pg.inner_text("#tab-path"))
    # hover practice on a solution step
    li = pg.query_selector("#solution li.sect")
    print("6 solution sections with button:", pg.evaluate("document.querySelectorAll('#solution .sect-btn').length"))
    li.hover(); pg.wait_for_timeout(300)
    print("   button opacity on hover:", pg.evaluate("getComputedStyle(document.querySelector('#solution li.sect .sect-btn')).opacity"))
    pg.screenshot(path="e2.png")
    pg.click("#solution li.sect .sect-btn"); pg.wait_for_timeout(1200)
    print("   practice panel:", pg.inner_text("#solution .sect-practice .label"), "| items:", pg.evaluate("document.querySelectorAll('#solution .sect-practice .pitem').length"))
    # step-card section practice
    pg.click("#tab-path"); pg.wait_for_timeout(400)
    print("7 step sections with button:", pg.evaluate("document.querySelectorAll('#stepView .sect-btn').length"))
    # quiz answer
    pg.click("#tab-quiz"); pg.wait_for_timeout(300); pg.click(".mcq:not([hidden]) .opt >> nth=0"); pg.wait_for_timeout(1800)
    # history page
    pg.click('[data-page="history"]'); pg.wait_for_timeout(600)
    print("8 history items:", pg.evaluate("[...document.querySelectorAll('.hitem .htitle')].map(x=>x.textContent)"), "| note:", pg.inner_text("#page-history .store-note"))
    print("   mech chips on first:", pg.evaluate("[...document.querySelectorAll('.hitem')][0].querySelectorAll('.hmechs .chip').length"))
    # hub page
    pg.click('[data-page="hub"]'); pg.wait_for_timeout(600)
    print("9 hub:", pg.inner_text("#hubCount"), pg.evaluate("[...document.querySelectorAll('.mech .mstats')].map(x=>x.textContent)"))
    pg.click(".mech >> nth=0 >> .mhead"); pg.wait_for_timeout(400)
    print("   expanded uses:", pg.evaluate("document.querySelectorAll('.mech')[0].querySelectorAll('.muses li').length"), "| chain:", pg.evaluate("document.querySelectorAll('.mech')[0].querySelectorAll('.mchain li').length"))
    pg.click(".mech >> nth=0 >> [data-act=gen]"); pg.wait_for_timeout(1200)
    print("   hub practice items:", pg.evaluate("document.querySelectorAll('.mech')[0].querySelectorAll('.plist .pitem').length"), "|", pg.evaluate("document.querySelectorAll('.mech .mstats')[0].textContent"))
    pg.screenshot(path="e3.png")
    pg.wait_for_timeout(2500)
    # reload: history & hub should persist
    import json
    mem = json.loads(pg.evaluate("localStorage.getItem('mockdb')") or "{}")
    for k,v in mem.items():
        if "/runs/" in k:
            print("   saved:", v["title"], "createdAt", v["createdAt"], "answered", v.get("answered"), "chosen", [m.get("chosen") for m in v.get("mcqs",[])], "sect", list((v.get("sectionPractice") or {}).keys()))
    pg.reload(); pg.wait_for_timeout(3000)
    pg.click('[data-page="history"]'); pg.wait_for_timeout(800)
    print("10 after reload history:", pg.evaluate("document.querySelectorAll('.hitem').length"))
    print("   order:", pg.evaluate("[...document.querySelectorAll('.hitem .htitle')].map(x=>x.textContent)"))
    pg.click(".hitem:has-text('Reciprocal') [data-act=open]"); pg.wait_for_timeout(1200)
    print("   reopened:", pg.is_visible("#page-solve"), "| badge:", pg.inner_text("#solBadge"), "| quiz score:", pg.inner_text("#score"), "| section practice kept:", pg.evaluate("document.querySelectorAll('#solution .sect-practice .pitem').length"))
    pg.click('[data-page="hub"]'); pg.wait_for_timeout(600)
    print("   hub after reload:", pg.evaluate("[...document.querySelectorAll('.mech .mstats')].map(x=>x.textContent)"))
    print("errors:", errs[:6])
    b.close()
