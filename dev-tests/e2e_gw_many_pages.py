"""#23: uploads keep up to 40 pages and say so when pages are left out (it was 12 per PDF, 16 in all, silently).
Page: test-gw.html (rebuild_tests.py test-gw.html). Makes its own page images and a 20-page PDF with Pillow."""
import os, tempfile
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
URL = "file:///home/claude/test-gw.html"
D = tempfile.mkdtemp(prefix="gwpages-")
def page(n):
    im = Image.new("RGB", (600, 800), "white"); ImageDraw.Draw(im).text((40, 40), "Page %d" % n, fill="black"); return im
imgs = []
for n in range(1, 46):
    p = os.path.join(D, "p%02d.png" % n); page(n).save(p); imgs.append(p)
pdf = os.path.join(D, "test20.pdf"); page(1).save(pdf, save_all=True, append_images=[page(n) for n in range(2, 21)])
ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label)
def picker_text(pg): return pg.evaluate("document.querySelector('#gwTestFiles').parentNode.textContent")
def upload(pg, files):
    pg.set_input_files("#gwTestFiles", files)
    for _ in range(60):
        pg.wait_for_timeout(500)
        if "preparing" not in picker_text(pg): break
    pg.wait_for_timeout(300)
    return picker_text(pg)
def fresh(pg):
    pg.goto(URL); pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-lang', 'en')"); pg.reload(); pg.wait_for_timeout(1500)
    pg.click('[data-page="grading"]'); pg.wait_for_timeout(1500)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    fresh(pg); t = upload(pg, imgs[:20])
    check("20 photos: all 20 kept, no warning: " + t.strip()[:60], "20 page" in t and "left out" not in t)
    fresh(pg); t = upload(pg, [pdf])
    check("a 20-page PDF: all 20 kept (was 12): " + t.strip()[:60], "20 page" in t and "left out" not in t)
    fresh(pg); t = upload(pg, imgs)
    check("45 photos: 40 kept and a warning says 5 left out: " + t.strip()[:120], "40 page" in t and "45 pages chosen" in t and "5 left out" in t)
    fresh(pg); upload(pg, imgs[:30]); t = upload(pg, imgs[30:45])
    check("30 then 15 more: 40 kept and the warning counts both uploads: " + t.strip()[:120], "40 page" in t and "45 pages chosen" in t and "5 left out" in t)
    check("no page errors " + str(errs[:2]), not errs)
    b.close()
print("ALL PASS" if ok else "SOME FAILED")
