import sys
from playwright.sync_api import sync_playwright
page_name, W = sys.argv[1], int(sys.argv[2])
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox","--allow-file-access-from-files"])
    pg = b.new_context(viewport={"width": W, "height": 900}, has_touch=W < 500).new_page()
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("file:///home/claude/" + page_name); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_timeout(2500)
    pg.click("#settingsToggle"); pg.select_option("#lang", "vi")
    if "exam" in page_name: pg.uncheck("#useAG")
    pg.click("#settingsToggle")
    pg.fill("#problem", "x"); pg.fill("#background", "Lớp 9")
    pg.click("#runBtn"); pg.wait_for_timeout(1500)
    if pg.is_visible("#previewGo"): pg.click("#previewGo")
    for i in range(300):
        pg.wait_for_timeout(500)
        st = pg.evaluate("[...document.querySelectorAll('.qchip')].map(c=>c.className)")
        if st and all("st-done" in s or "st-error" in s for s in st): break
    pg.wait_for_timeout(1200)
    sel = "#solution .solfig" if "exam" in page_name else "#geoPanel .geo-figwrap"
    fig = pg.locator(sel).first
    fig.scroll_into_view_if_needed()
    def pos():
        return pg.evaluate("""(sel) => { const f=document.querySelector(sel); const o={};
          f.querySelectorAll('.geo-lbl').forEach(t=>o[t.textContent]=[+(+t.getAttribute('x')).toFixed(1), +(+t.getAttribute('y')).toFixed(1)]); return o; }""", sel)
    free = pg.evaluate("(sel)=>[...new Set([...document.querySelector(sel).querySelectorAll('.geo-halo')].map(c=>c.getAttribute('data-pt')))]", sel)
    print("movable points:", free, "| caption:", pg.inner_text(sel + " figcaption"))
    before = pos()
    tgt = free[0]
    c = pg.evaluate("""([sel,n]) => { const el=[...document.querySelector(sel).querySelectorAll('.geo-pt')].find(c=>c.getAttribute('data-pt')===n); const r=el.getBoundingClientRect(); return [r.x+r.width/2, r.y+r.height/2]; }""", [sel, tgt])
    pg.mouse.move(c[0], c[1]); pg.mouse.down(); pg.mouse.move(c[0]+40, c[1]+25, steps=8); pg.mouse.up()
    after = pos()
    moved = [k for k in before if before[k] != after.get(k)]
    print("dragged", tgt, "-> labels that moved:", moved)
    # zoom in button changes scale; reset restores
    pg.locator(sel + " .fig-ctl button").nth(0).click(); z = pos()
    print("zoom in changed figure:", z != after)
    pg.locator(sel + " .fig-ctl button").nth(2).click(); r = pos()
    print("reset restores original:", r == before)
    # pan
    box = pg.locator(sel + " svg").bounding_box()
    pg.mouse.move(box["x"]+8, box["y"]+box["height"]-8); pg.mouse.down(); pg.mouse.move(box["x"]+60, box["y"]+box["height"]-30, steps=5); pg.mouse.up()
    print("pan moved everything:", all(pos()[k] != r[k] for k in r))
    # wheel zoom only when active
    pg.locator(sel + " .fig-ctl button").nth(2).click()
    pg.mouse.click(10, 10)
    y0 = pg.evaluate("scrollY"); pg.mouse.move(box["x"]+box["width"]/2, box["y"]+box["height"]/2); pg.mouse.wheel(0, 200); pg.wait_for_timeout(300)
    print("inactive wheel scrolls page:", pg.evaluate("scrollY") != y0, "| figure unchanged:", pos() == before)
    pg.locator(sel).screenshot(path="/home/claude/v10-fig-%s-%d.png" % (page_name.split('.')[0], W))
    print("overflow:", pg.evaluate("document.documentElement.scrollWidth"), "vs", W, "| errors:", errs[:3])
    b.close()
