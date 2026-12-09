"""The geometry stage in the real app with the real engines (mock Claude): Pappus's theorem, which DDAR can't prove
and the coordinate prover proves. Before the sliced auxiliary-point search the app waited the search's whole budget
(45 s) after the coordinate prover had already proved it.

Build the page:  (cat geo-coords.json; echo '; window.__REAL_WORKER = true') > /tmp/geo-coords.js
                 python3 build.py test-geo-coords.html /tmp/geo-coords.js
Serve /home/claude on 8770 with the repo's pyodide/ at /home/claude/pyodide, then: python3 e2e_geo_coords.py [PAGE]
"""
import sys, time
from playwright.sync_api import sync_playwright
page = sys.argv[1] if len(sys.argv) > 1 else "test-geo-coords.html"
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = b.new_context(viewport={"width": 1100, "height": 900}).new_page()
    errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("http://127.0.0.1:8770/" + page); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_timeout(2500)
    # the timing below includes loading the engines (about 10 s, the same for any version of the page)
    pg.fill("#problem", "Pappus"); pg.fill("#background", "Lớp 10"); t0 = time.time(); pg.click("#runBtn"); pg.wait_for_timeout(1000)
    if pg.is_visible("#previewGo"): pg.click("#previewGo")
    t_solve = None
    for i in range(600):
        pg.wait_for_timeout(250)
        if t_solve is None and "solve" in pg.evaluate("window.__calls.map(c => c.route || '')"):
            t_solve = time.time() - t0          # the solution is written after the geometry stage, with its results
        st = pg.evaluate("[...document.querySelectorAll('.qchip')].map(c=>c.className)")
        if st and all("st-done" in s or "st-error" in s for s in st): break
    sp = pg.evaluate("(window.__calls.find(c => c.route === 'solve') || {}).prompt || ''")
    print("seconds until Claude is asked for the solution (after the geometry stage): %.1f" % (t_solve or -1))
    print("whole run: %.1f s" % (time.time() - t0))
    print("solution prompt says proven by coordinates:", "PROVEN TRUE by an exact coordinate computation" in sp)
    print("badges:", pg.evaluate("[...document.querySelectorAll('.badge')].map(x => x.textContent)"))
    print("Claude asked for auxiliary points:", any("could not prove" in c for c in pg.evaluate("window.__calls.map(c => c.route || '')")))
    print("errors:", errs[:3])
    b.close()
