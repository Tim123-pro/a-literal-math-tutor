"""Grade my work reads every page twice (2.20.0): mocked Claude, real latencies divided by 20, two calls at a time as on
claude.ai.   python3 e2e_read_twice.py NEW.html [OLD.html]

Checked: a misread digit is put right before grading; a line the ink leaves open becomes a choice and never costs marks
silently; a FALSE claim is copied from the photo again and the work graded again only when the photo differs; the
student's own edits are never overwritten; a failed check leaves the first reading; calls and waiting time against OLD.
"""
import os, sys, tempfile, time
sys.path.insert(0, "/home/claude/tests"); sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import build
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

GRADE = '<grade>{"parts":[{"part":"a","max":1,"score":1,"items":[{"id":"a1","max":0.5,"awarded":%s,"where":"L2","comment":"c"},{"id":"a2","max":0.5,"awarded":0.5,"where":"L3"}],"direction":"right","method":"ok"},{"part":"b","max":1,"score":1,"items":[{"id":"b1","max":0.5,"awarded":0.5},{"id":"b2","max":0.5,"awarded":0.5}],"direction":"right","method":"ok"}],"errors":[],"wordy":[],"summary":"ok"}</grade>'
RUB = '<rubric>{"total":2,"parts":[{"part":"a","marks":1,"items":[{"id":"a1","idea":"Δ","marks":0.5},{"id":"a2","idea":"nghiệm","marks":0.5}]},{"part":"b","marks":1,"items":[{"id":"b1","idea":"Vi-ét","marks":0.5},{"id":"b2","idea":"kết luận","marks":0.5}]}]}</rubric>'


def scenario(first, second, settle="", reread="", steps="[]", old=None, second_fails=False, pages=1, k=1, drop=0):
    wait0 = lambda ms, js: "(p) => new Promise((r, no) => setTimeout(() => %s, %d))" % (js, ms)
    wait = lambda ms, j: wait0(ms * k, j)
    js = lambda t: "r(" + __import__("json").dumps(t) + ")"
    page = lambda t: js("<page>%s</page>" % t if pages == 1 else "".join('<page n="%d">%s</page>' % (i + 1, t) for i in range(pages) if i + 1 != drop))
    return """{"slots": 2, "routes": [
 ["Two people copied it", %s], ["Copy the lines below again", %s],
 ["The images are pages of", %s], ["TOP and the BOTTOM of one page", %s], ["images are pages 1 to", %s], ["This is page", %s], ["handwritten (or typed) solution of the problem below", %s],
 ["official-style MARK SCHEME", %s], ["STUDENT'S OWN WORK", %s], ["strict, fair examiner grading", %s] ]}""" % (
        wait(150, js(settle)), wait(150, js(reread)),
        wait(150 + 250 * pages, page(second)), wait(400, 'no({ code: "server_error" })') if second_fails else wait(400, js("<page>%s</page>" % second)),
        wait(150 + 250 * pages, page(first)), wait(400, js("<page>%s</page>" % first)), wait(150 + 250 * pages, js("<transcript>%s</transcript><unclear>none</unclear>" % (old or first))),   # one reply for all pages: longer
        wait(700, js(RUB)), "(p) => new Promise((r) => setTimeout(() => r(/L2: .*x = 8/.test(p) || !/L2: /.test(p) ? %s : '<steps>[]</steps>'), %d))" % (__import__("json").dumps("<steps>%s</steps>" % steps), 500 * k),
        "(p) => new Promise((r) => setTimeout(() => r(/L2: .*x = 8/.test(p) ? %s : %s), %d))" % (__import__("json").dumps(GRADE % "0"), __import__("json").dumps(GRADE % "0.5"), 1000 * k))


FALSE8 = '[{"part":"a","say":"8^2 - 5*8 + 6 = 0","check":"alg","task":{"kind":"evaluate","goal":"8**2 - 5*8 + 6","claim":"0"},"line":2}]'
D = tempfile.mkdtemp(prefix="read2-")
PAGES = []
for n in range(3):
    im = Image.new("RGB", (900, 1200), (225, 220, 210)); ImageDraw.Draw(im).text((60, 60), "page %d  x = 3" % n, fill=(30, 40, 120)); PAGES.append(os.path.join(D, "p%d.png" % n)); im.save(PAGES[-1])
fails = []


def ok(label, cond, detail=""):
    print(("ok   " if cond else "FAIL ") + label + ("" if cond else " — " + str(detail)))
    if not cond: fails.append(label)


def page_for(html, name, scen):
    keep = build.page
    try:
        build.page = open(html, encoding="utf8").read(); build.build(name, scen)
    finally:
        build.page = keep
    return "file:///home/claude/" + name


def solve(pg, url):
    pg.goto(url); pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-lang', 'en')"); pg.reload(); pg.wait_for_timeout(1500)
    pg.fill("#problem", "Giải phương trình $x^2 - 5x + 6 = 0$ (1 điểm) và tính tổng hai nghiệm (1 điểm)."); pg.click("#runBtn"); pg.wait_for_timeout(1200)
    if pg.is_visible("#previewGo"): pg.click("#previewGo")
    pg.wait_for_function("() => { const c = [...document.querySelectorAll('.qchip')]; return c.length && c.every(x => /st-done|st-error/.test(x.className)); }", timeout=200000)
    pg.click("#tab-grade"); pg.wait_for_timeout(300); pg.evaluate("window.__calls.length = 0")


def read(pg, files, settled=True):
    t0 = time.time(); pg.set_input_files("#gradeFiles", files)
    pg.wait_for_function("() => document.querySelector('#gradeText').value", timeout=30000); shown = time.time() - t0
    if settled: pg.wait_for_function("() => !/Checking|Reading/.test(document.querySelector('#gradeReadBtn').textContent)", timeout=30000)
    return shown, time.time() - t0


def grade(pg):
    t0 = time.time(); pg.click("#gradeRunBtn"); pg.wait_for_function("() => document.querySelector('.grade-total') && !document.querySelector('#gradeRunBtn').disabled", timeout=60000)
    return time.time() - t0, pg.inner_text(".grade-total").replace("\n", "")


text = lambda pg: pg.input_value("#gradeText")
kinds = lambda pg: pg.evaluate("window.__calls.map(c => c.prompt.includes('Two people copied') ? 'settle' : c.prompt.includes('Copy the lines below again') ? 'reread' : /TOP and the BOTTOM of one page|The images are pages of|This image is one page/.test(c.prompt) ? 'second' : /^This is page|images are pages 1 to/.test(c.prompt) || c.prompt.includes('of the problem below. Transcribe') ? 'first' : c.prompt.includes('MARK SCHEME (hướng') || c.prompt.includes('official-style') ? 'rubric' : c.prompt.includes('strict, fair') ? 'grade' : c.prompt.includes('OWN WORK') ? 'steps' : '?')")
A = "a) $x^2-5x+6=0$\n$x = %s$\nTổng hai nghiệm bằng 5"

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    new = os.path.abspath(sys.argv[1]); errs = []

    def tab(scen, name="test-read2.html", html=new):
        pg = b.new_page(); pg.on("pageerror", lambda e: errs.append(str(e))); solve(pg, page_for(html, name, scen)); return pg

    pg = tab(scenario(A % "8", A % "3", '<r n="1" sure="yes">$x = 3$</r>'))
    shown, done = read(pg, PAGES[:1]); T = text(pg)
    ok("a misread digit is put right from the photo", "L2: $x = 3$" in T and "8" not in T, T)
    ok("the page says so", "1 line put right" in pg.inner_text("#gradeStatus"), pg.inner_text("#gradeStatus"))
    secs, total = grade(pg)
    ok("full marks (the misread digit would have cost 0.5)", total.startswith("2"), total)
    ok("calls: two readings, one look at the disputed line, and the mark scheme written only once", sorted(kinds(pg)) == sorted(["first", "second", "settle", "rubric", "steps", "grade"]), kinds(pg)); pg.close()

    pg = tab(scenario(A % "3", (A % "3").replace("$x^2-5x+6=0$", "$x^{2} - 5x + 6 = 0.$")))
    s1 = read(pg, PAGES[:1]); ok("same text written in other LaTeX: no dispute, no extra call", kinds(pg).count("settle") == 0 and "it matches" in pg.inner_text("#gradeStatus"), (kinds(pg), pg.inner_text("#gradeStatus")))
    g1 = grade(pg); c1 = len(kinds(pg)); pg.close()

    pg = tab(scenario(A % "8", A % "3", '<r n="1" sure="no">$x = 8$</r>'))
    read(pg, PAGES[:1]); ok("the status says a line is left to choose", "1 line for you to choose" in pg.inner_text("#gradeStatus"), pg.inner_text("#gradeStatus"))
    ok("an open line becomes a choice", pg.is_visible("#gradeUnsure") and pg.locator("#gradeUnsure button").count() == 2, pg.inner_text("#sec-grade")[:300])
    pg.set_viewport_size({"width": 412, "height": 900}); pg.locator("#sec-grade").screenshot(path="/tmp/unsure.png")
    ok("no sideways scrolling on a phone", pg.evaluate("document.documentElement.scrollWidth") <= 412, pg.evaluate("document.documentElement.scrollWidth"))
    pg.locator("#gradeUnsure button").nth(1).click()
    ok("one tap settles it", "L2: $x = 3$" in text(pg) and not pg.is_visible("#gradeUnsure"), text(pg)); pg.close()

    pg = tab(scenario(A % "8", A % "3", '<r n="1" sure="no">$x = 8$</r>', reread='<r n="2" sure="no">$x = 8$</r>', steps=FALSE8))
    read(pg, PAGES[:1]); _, total = grade(pg)
    gp = pg.evaluate("window.__calls.find(c => c.prompt.includes('strict, fair')).prompt")
    ok("graded without choosing: the examiner is told both readings", "HANDWRITING LEAVES OPEN" in gp and "L2: $x = 8$   or   $x = 3$" in gp)
    ok("... and a teacher check is suggested", "L2" in (pg.inner_text(".grade-review") if pg.query_selector(".grade-review") else ""), pg.inner_text("#gradeBox")[:200]); pg.close()

    pg = tab(scenario(A % "8", A % "8", reread='<r n="2" sure="yes">$x = 3$</r>', steps=FALSE8))
    read(pg, PAGES[:1]); _, total = grade(pg)
    ok("both readings wrong the same way: the FALSE line is copied again and the work graded again", total.startswith("2") and "x = 3" in text(pg) and kinds(pg).count("grade") == 2 and "L2 now shows what you wrote" in pg.inner_text("#gradeStatus"), (total, kinds(pg), pg.inner_text("#gradeStatus"))); pg.close()

    pg = tab(scenario(A % "8", A % "8", reread='<r n="2" sure="yes">$x = 8$</r>', steps=FALSE8))
    read(pg, PAGES[:1]); _, total = grade(pg)
    ok("a real mistake stays a mistake, graded once", total.startswith("1.5") and kinds(pg).count("grade") == 1 and kinds(pg).count("reread") == 1, (total, kinds(pg))); pg.close()

    pg = tab(scenario(A % "8", A % "3", '<r n="1" sure="yes">$x = 3$</r>'))
    read(pg, PAGES[:1], settled=False); pg.fill("#gradeText", text(pg).replace("bằng 5", "bằng 5 (Vi-ét)")); pg.wait_for_function("() => !/Checking/.test(document.querySelector('#gradeReadBtn').textContent)", timeout=30000)
    ok("typing during the check is kept, and the misread line is still put right", "bằng 5 (Vi-ét)" in text(pg) and "$x = 3$" in text(pg), text(pg)); pg.close()

    pg = tab(scenario(A % "3", "", second_fails=True))
    read(pg, PAGES[:1]); _, total = grade(pg); ok("the second reading fails: the first stands and grading works", total.startswith("2") and "$x = 3$" in text(pg), (total, text(pg))); pg.close()

    pg = tab(scenario(A % "8", A % "3", '<r n="1" sure="yes">$x = 3$</r>'))
    read(pg, PAGES[:1], settled=False); secs, total = grade(pg); ok("Grade pressed during the check: it waits for it", total.startswith("2") and "$x = 3$" in text(pg), (total, text(pg))); pg.close()

    pg = tab(scenario(A % "8", A % "3", '<r n="1" sure="no">$x = 8$</r>'))
    pdf = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "student.pdf")
    read(pg, pdf); ok("a PDF is read the same way", "for you to choose" in pg.inner_text("#gradeStatus") and kinds(pg).count("second") == 1, (pg.inner_text("#gradeStatus"), kinds(pg)))
    grade(pg); pg.wait_for_timeout(3000); pg.reload(); pg.wait_for_timeout(1500); pg.click('[data-page="history"]'); pg.wait_for_timeout(600)
    pg.locator(".hitem [data-act=open]").first.click(); pg.wait_for_timeout(1200); pg.click("#tab-grade"); pg.wait_for_timeout(500)
    ok("opened again from History: transcript, open line and score are there", "x = 8" in text(pg) and pg.is_visible("#gradeUnsure") and bool(pg.query_selector(".grade-total")), text(pg)); pg.close()

    P5 = [PAGES[i % 3] for i in range(5)]
    pg = tab(scenario(A % "8", A % "8", pages=5, drop=2))
    read(pg, P5); ks = kinds(pg); L = text(pg).split("\n")
    ok("five pages: one first reading, the page it left out read alone, one second reading", ks.count("first") == 2 and ks.count("second") == 1 and len(L) == 15, (ks, L)); pg.close()

    wide = os.path.join(D, "wide.png"); Image.new("RGB", (1400, 700), (230, 230, 230)).save(wide)
    pg = tab(scenario(A % "8", A % "3", '<r n="1" sure="yes">$x = 3$</r>', pages=2))
    read(pg, [PAGES[0], wide]); pr = pg.evaluate("window.__calls.map(c => c.prompt).join('\\n@@\\n')")
    ok("a wide page goes in whole and every prompt names its images rightly", "images 1 and 2 = page 1, its TOP then its BOTTOM; image 3 = page 2." in pr and pr.count("This image is one handwritten page. Two people") == 1 and text(pg).count("x = 3") == 2, pr[:300]); pg.close()

    rows = []
    for label, html in [("new", new)] + ([("old", os.path.abspath(sys.argv[2]))] if len(sys.argv) > 2 else []):
        for n in (1, 3, 6):
            for at_once in (False, True):       # Grade pressed after the check, or the moment the transcript shows
                pg = tab(scenario(A % "3", A % "3", pages=n, k=4), "test-read2-%s.html" % label, html); t0 = time.time()
                shown, done = read(pg, (PAGES * 2)[:n], settled=not at_once); secs, total = grade(pg)
                rows.append((label, n, "at once" if at_once else "after check", round(shown, 1), "" if at_once else round(done, 1), round(secs, 1), round(time.time() - t0, 1), len(kinds(pg)))); pg.close()
    print("latencies ÷5 (seconds)\nbuild pages  Grade pressed  transcript  check done  Grade → score  total  calls"); [print("%-5s %5d %14s %11s %11s %14s %6s %6s" % r) for r in rows]
    ok("no script errors", not errs, errs[:3]); b.close()
print("%d FAILED" % len(fails) if fails else "ALL PASS"); sys.exit(1 if fails else 0)
