"""#26: Remove on a student's card asks first; Cancel keeps the student and their graded paper.
Page: build_from.py test-gwswitch.html dev-tests/e2e_gw_switch_tests.py (reuses its seed)."""
from playwright.sync_api import sync_playwright
src = open(__file__.replace("e2e_gw_confirm_remove.py", "e2e_gw_switch_tests.py")).read()
exec(src.split("with sync_playwright() as p:")[0])
def names(pg): return pg.evaluate("(document.querySelector('.gw-class') || {}).textContent || ''")
def remove(pg):
    pg.click(".gw-class >> text=An"); pg.wait_for_timeout(400)
    pg.evaluate("[...document.querySelectorAll('#gwRoot button')].find((x) => x.textContent.trim() === 'Remove').click()"); pg.wait_for_timeout(800)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e))); asked = []
    pg.goto(URL); pg.evaluate("localStorage.clear()")
    pg.evaluate("(m) => { localStorage.setItem('mockdb', JSON.stringify(m)); localStorage.setItem('mpt-lang', 'en'); localStorage.setItem('mpt-moved-to-account-u1', '1'); }", seed)
    pg.reload(); pg.wait_for_timeout(1500); pg.click('[data-page="grading"]'); pg.wait_for_timeout(1500)
    pg.once("dialog", lambda d: (asked.append(d.message), d.dismiss())); remove(pg)
    check("asks first, naming the student: " + (asked[0][:70] if asked else "no dialog"), asked and "An" in asked[0])
    check("Cancel keeps An", "An" in names(pg))
    pg.once("dialog", lambda d: d.accept()); remove(pg); pg.wait_for_timeout(1200)
    check("OK removes An", "An" not in names(pg))
    check("no page errors " + str(errs[:2]), not errs)
    b.close()
print("ALL PASS" if ok else "SOME FAILED")
