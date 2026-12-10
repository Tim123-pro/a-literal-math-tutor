"""Top-bar settings: theme (device / light / dark) and interface language, remembered; no hint lines under the
Solve page's choices. Page: build.build('test-prefs.html', '{"routes":[]}')."""
from playwright.sync_api import sync_playwright
URL = "file:///home/claude/test-prefs.html"
ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label)
def bg(pg): return pg.evaluate("getComputedStyle(document.body).backgroundColor")
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(color_scheme="light"); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(URL); pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-lang', 'en')"); pg.reload(); pg.wait_for_timeout(1200)
    check("no hint lines under the choices", not pg.query_selector("#presentHint") and not pg.query_selector("#modeSel small"))
    light = bg(pg)
    pg.select_option("#themeSel", "dark"); pg.wait_for_timeout(200)
    check("dark theme: html[data-theme=dark] and a dark page (%s → %s)" % (light, bg(pg)), pg.evaluate("document.documentElement.dataset.theme") == "dark" and bg(pg) != light)
    pg.reload(); pg.wait_for_timeout(1000)
    check("dark theme remembered after reload", pg.evaluate("document.documentElement.dataset.theme") == "dark" and pg.input_value("#themeSel") == "dark")
    pg.select_option("#themeSel", "system"); pg.wait_for_timeout(200)
    check("'Same as device' follows the device (light here)", pg.evaluate("document.documentElement.dataset.theme") is None and bg(pg) == light)
    pg.select_option("#uiLang", "vi"); pg.wait_for_timeout(300)
    nav = pg.inner_text('[data-page="solve"]'); th = pg.inner_text(".prefs label span")
    check("interface in Vietnamese: '%s', '%s'; explanations follow (%s)" % (nav, th, pg.input_value("#lang")), th == "Giao diện" and nav != "Solve" and pg.input_value("#lang") == "vi")
    pg.reload(); pg.wait_for_timeout(1000)
    check("Vietnamese interface remembered after reload", pg.input_value("#uiLang") == "vi" and pg.inner_text(".prefs label span") == "Giao diện")
    pg.evaluate("const s = document.querySelector('#lang'); s.value = 'en'; s.dispatchEvent(new Event('change'))"); pg.wait_for_timeout(300)
    check("explanations switched to English keep the Vietnamese interface", pg.input_value("#uiLang") == "vi" and pg.inner_text(".prefs label span") == "Giao diện")
    pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-lang', 'vi')"); pg.reload(); pg.wait_for_timeout(1000)
    check("someone who only chose Vietnamese before gets a Vietnamese interface", pg.input_value("#uiLang") == "vi" and pg.inner_text(".prefs label span") == "Giao diện")
    pg.select_option("#uiLang", "vi"); pg.wait_for_timeout(300)
    tip = pg.get_attribute('label.mode:has(input[value="deep"])', 'title') or ''
    check("Deep's note is a Vietnamese tooltip, not a line: " + tip[:60], tip and "Claude" in tip and tip != "The shortest, cleverest solution, checked by 5 reviewers. Slower, and uses much more of your Claude plan.")
    check("no page errors " + str(errs[:2]), not errs)
    b.close()
print("ALL PASS" if ok else "SOME FAILED")
