"""Browser test of T4: lessons whose help fades, and the "how to find the idea" cards. Phone width, both languages.

Setup as for the other e2e tests (see e2e_placement.py); no engine server needed.
    python3 dev-tests/e2e_lesson_fade.py [--shots DIR] [--old OLD_index.html]
--old also compares the lesson prompt (size) and the page load time with an older page.
"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import build
arg = lambda k: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else None
SHOTS, OLD = arg("--shots"), arg("--old")
fails = 0
def check(label, ok, more=""):
    global fails
    fails += not ok
    print(("ok   " if ok else "FAIL ") + label + ("" if ok else " | " + str(more)[:400]), flush=True)

SOL = "Theo AM-GM: $x + \\frac{9}{x} \\ge 2\\sqrt{x \\cdot \\frac{9}{x}}$.\n$$2\\sqrt{9} = 2 \\cdot 3$$\nRút gọn vế phải.\nVậy giá trị nhỏ nhất là $6$.\nDấu bằng khi $x = 3$."
# A lesson as an older version saved it: no "fade" field
LESSON = {"id": "ls-old", "cacheKey": "amgm|vi|general", "method": "Bất đẳng thức AM-GM", "kbId": None, "lang": "Vietnamese", "level": "general", "createdAt": 1, "answers": {}, "seconds": 1,
  "why": "WHYTEXT", "statement": "Với $a, b \\ge 0$: $a + b \\ge 2\\sqrt{ab}$.", "proof": "$(\\sqrt a - \\sqrt b)^2 \\ge 0$.", "recognise": "RECOGTEXT", "mistakes": "MISTAKETEXT",
  "examples": [{"level": "understand", "q": "Tìm GTNN của $x + \\frac1x$ với $x > 0$.", "answer": "2", "solution": "FIRSTSTEP.\nVậy GTNN là $2$.", "keyCheck": "checked"},
               {"level": "apply", "q": "Tìm GTNN của $x + \\frac9x$ với $x > 0$.", "answer": "6", "solution": SOL, "keyCheck": "checked", "engine": {"kind": "extremum", "vars": ["x"], "goal": "x + 9/x", "want": "min", "given": ["x > 0"]}},
               {"level": "hard", "q": "Cho $x, y > 0$, $x + y = 1$. Tìm giá trị nhỏ nhất của $\\frac1x + \\frac4y$.", "answer": "9", "solution": "SECRETONE.\nSECRETTWO.\nVậy GTNN là $9$."}],
  "mini_check": [{"type": "free", "q": "Tìm GTNN của $x + \\frac4x$ với $x > 0$.", "marks": 1, "answer": "4", "solution": "s", "guide": [], "engine": {"kind": "extremum", "vars": ["x"], "goal": "x + 4/x", "want": "min"}}],
  "verify": {"statementOk": True, "stepCheckRan": True, "stepsFalse": 0, "examplesDropped": 0, "kbViolations": []}}
HW = {"version": 1, "sets": [{"id": "hw1", "title": "HW", "minutes": 10, "lang": "English", "createdAt": 1, "dueDate": "2027-01-02", "answers": {}, "items": [
  {"q": "Solve $x + 1 = 2$.", "answer": "1", "solution": "S", "marks": 1, "topic": "Linear", "bucket": "review", "level": "apply"},
  {"q": "Find all integer solutions of $xy - 3x - 2y = 1$.", "answer": "a", "solution": "S", "marks": 3, "topic": "Diophantine", "bucket": "challenge", "level": "hard"}]}]}
FAST = ("<problem>Solve $x^2 - 7x + 3 = 0$.</problem>\n<task>" + json.dumps({"part": "", "kind": "equation", "vars": ["x"], "goal": "x - 2 = 0", "plain": "solve"}) + "</task>\n<methods>- Vieta | known</methods>\n"
        "<answer>$x = 2$</answer>\n<claim>x = 2</claim>\n<steps>1. So $x = 2$.</steps>\n<checks>[]</checks>")
SCENARIO = """(() => ({ routes: [["FAST MODE", %s], ["Grade a student's answer to a practice question", '<result>{"score": 0, "verdict": "wrong", "feedback": "GRADED"}</result>'],
  ["LESSON FILE", "<lesson>not json</lesson>"], ["Reply with only JSON", "{}"]] }))()""" % json.dumps(FAST)
saved = lambda pg, key: pg.evaluate("(k) => { const m = JSON.parse(localStorage.getItem('mockdb') || '{}'); const p = Object.keys(m).find((x) => x.endsWith('/kv/' + k)); return p ? m[p].v : null; }", key)
ncalls = lambda pg: pg.evaluate("window.__calls.length")

def page(p, url, lang):
    br = p.chromium.launch(args=["--no-sandbox", "--allow-file-access-from-files"])
    cx = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2 if SHOTS else 1)
    pg = cx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    cx.add_init_script("""if (!localStorage.getItem("mpt-ui-lang")) { localStorage.setItem("mpt-ui-lang", "%s"); localStorage.setItem("mpt-auto-path", "0"); localStorage.setItem("mockdb", JSON.stringify(
      { "data/users/u1/lib/kv/homework-v1": { v: %s }, "data/users/u1/lib/kv/lessons-v1": { v: %s } })); }""" % (lang, json.dumps(HW), json.dumps({"version": 1, "lessons": [LESSON]})))
    pg.goto("file:///home/claude/" + url, wait_until="load"); pg.wait_for_timeout(900)
    return br, pg, errs

def run(p, lang):
    vi = lang == "vi"
    print("---- " + lang)
    br, pg, errs = page(p, "test_lesson_fade.html", lang)
    pg.click('[data-page="hub"]'); pg.wait_for_timeout(300)
    card = pg.locator("#lessonList .lesson-card").first
    card.locator("button", has_text="Mở bài học" if vi else "Open").click(); pg.wait_for_timeout(500)
    ex = lambda i: pg.locator('.lesson-ex[data-ex="%d"]' % i)
    html = lambda l: l.evaluate("(e) => e.textContent")
    act = lambda l, a: l.locator('[data-act="%s"]' % a)
    check("an old saved lesson opens with the three stages", [ex(i).get_attribute("data-stage") for i in range(3)] == ["full", "fade", "alone"])
    check("sections 1-4, 5, 6 in order", pg.evaluate("() => { const t = document.querySelector('.lesson-body').textContent; const k = ['WHYTEXT', 'RECOGTEXT', 'FIRSTSTEP', 'MISTAKETEXT'].map((x) => t.indexOf(x)); return k.every((x, i) => x > (i ? k[i - 1] : -1)) && document.querySelectorAll('.lesson-body h2').length === 6; }"))
    check("example 1 in full, with one why question", "FIRSTSTEP" in html(ex(0)) and pg.locator(".lesson-why").count() == 1)
    check("example 2: the last steps and the answer are not on the page", "AM-GM" in html(ex(1)) and "Vậy giá trị" not in html(ex(1)) and "Dấu bằng khi" not in html(ex(1)), html(ex(1)))
    check("example 3: nothing of the solution is on the page", "SECRET" not in html(ex(2)))
    def try_(i, text):
        ex(i).locator("textarea").fill(text); act(ex(i), "lesson-compare").click(); pg.wait_for_timeout(200)
        return ex(i).locator(".lesson-said").get_attribute("data-r")
    check("wrong, unreadable and right answers", [try_(1, t) for t in ("16", "x = 6", "em chưa biết", "min = 6")] == ["differs", "unread", "unread", "right"])
    check("an unchecked answer key is said to be unchecked", try_(2, "9") == "right" and "ngine" in html(ex(2).locator(".lesson-said")) and "ngine" not in html(ex(1).locator(".lesson-said")))
    act(ex(2), "lesson-step").click(); pg.wait_for_timeout(200)
    check("one more step shows exactly one", "SECRETONE" in html(ex(2)) and "SECRETTWO" not in html(ex(2)))
    why = pg.locator(".lesson-why"); why.locator("textarea").fill("vì x > 0"); act(why, "lesson-why").click(); pg.wait_for_timeout(200)
    check("why: the comparison opens and the text stays", "RECOGTEXT" in html(pg.locator(".lesson-why")) and pg.locator(".lesson-why textarea").input_value() == "vì x > 0")
    idea = ex(2).locator(".idea-card")
    check("idea card on the example to do alone, closed, right kind", idea.count() == 1 and not idea.evaluate("(e) => e.open") and idea.locator("select").input_value() == "extremum", idea.locator("select").input_value())
    check("nothing so far asked Claude", ncalls(pg) == 0)
    idea.locator("summary").click(); pg.wait_for_timeout(500)
    check("the card speaks the page's language", ("Đổi hướng khi" if vi else "Switch when") in html(idea) and ("Switch when" if vi else "Đổi hướng khi") not in html(idea))
    if SHOTS:
        pg.wait_for_timeout(1200); ex(1).screenshot(path=SHOTS + "/fade-" + lang + ".png"); ex(2).screenshot(path=SHOTS + "/alone-" + lang + ".png")
    idea.locator("select").select_option("count"); act(ex(2), "lesson-step").click(); pg.wait_for_timeout(300)
    check("the card stays open on the chosen kind after a redraw", ex(2).locator(".idea-card").evaluate("(e) => e.open && e.querySelector('select').value") == "count")
    wide = pg.evaluate("() => document.documentElement.scrollWidth - innerWidth")
    check("no sideways scrolling on a phone", wide <= 0, wide)
    # mini check: a number inside another number used to pass
    mc = pg.locator(".lesson-check .pr-item").first
    mc.locator("textarea").fill("14"); mc.locator("button.primary").click(); pg.wait_for_timeout(600)
    check("mini check: 14 is not 4 (graded)", ncalls(pg) == 1 and "GRADED" in html(pg.locator(".lesson-check")))
    mc.locator("textarea").fill("min = 4"); mc.locator("button.primary").click(); pg.wait_for_timeout(400)
    check("mini check: 4 is right without a call", ncalls(pg) == 1 and ("Chính xác" if vi else "Correct") in html(pg.locator(".lesson-check")))
    # homework: card only on the hard item
    hw = pg.evaluate("() => [...document.querySelectorAll('#homeworkList .pr-item, [data-bucket]')].filter((e) => e.dataset.bucket).map((e) => [e.dataset.bucket, (e.querySelector('.idea-card select') || {}).value || ''])")
    if not hw:
        pg.evaluate("() => { const b = [...document.querySelectorAll('button')].find((x) => /^(Mở|Open|Làm bài|Start)/.test(x.textContent) && x.closest('#hubHomeworkSec, #homeworkList')); if (b) b.click(); }"); pg.wait_for_timeout(300)
        hw = pg.evaluate("() => [...document.querySelectorAll('[data-bucket]')].map((e) => [e.dataset.bucket, (e.querySelector('.idea-card select') || {}).value || ''])")
    check("homework: a card on the challenge only", hw == [["review", ""], ["challenge", "dioph"]], hw)
    pg.wait_for_timeout(700)
    sv = (saved(pg, "lessons-v1") or {}).get("lessons", [{}])[0]
    check("saved: shown steps, answers, why", sv.get("fade", {}).get("2", {}).get("shown") == 2 and sv["fade"]["1"]["r"] == "right" and sv["fade"]["why"]["text"] == "vì x > 0", sv.get("fade"))
    pg.reload(); pg.wait_for_timeout(900); pg.click('[data-page="hub"]'); pg.wait_for_timeout(300)
    pg.locator("#lessonList .lesson-card").first.locator("button", has_text="Mở bài học" if vi else "Open").click(); pg.wait_for_timeout(300)
    check("after a reload the student is where they stopped", "SECRETTWO" in html(ex(2)) and "Vậy GTNN là" not in html(ex(2)))
    act(ex(2), "lesson-all").click(); pg.wait_for_timeout(200)
    check("the whole solution opens", "Vậy GTNN là" in html(ex(2)))
    # your steps: the card for the problem being solved
    pg.evaluate("() => document.querySelector('[data-page=\"solve\"], [data-page=\"tutor\"], [data-page]').click()")
    pg.click('label.mode:has(input[value="fast"])'); pg.fill("#problem", "Solve x^2 - 7x + 3 = 0"); pg.fill("#background", "")
    pg.evaluate("document.querySelector('#form').requestSubmit()")
    pg.wait_for_function("document.querySelector('#stopBtn').hidden && window.__calls.some((c) => c.route === 'FAST MODE' && c.end)", timeout=60000); pg.wait_for_timeout(500)
    pg.click("#tab-attempt"); pg.wait_for_timeout(300)
    check("your steps: one card above the box", pg.locator("#attemptIdea .idea-card").count() == 1 and pg.locator("#attemptIdea select").input_value() == "poly")
    check("no page errors", not errs, errs)
    br.close()

def prompt_of(p, url):
    br, pg, _ = page(p, url, "vi")
    load = []
    for _ in range(5):
        pg.reload(wait_until="load"); load.append(pg.evaluate("() => { const n = performance.getEntriesByType('navigation')[0]; return n.domContentLoadedEventEnd - n.startTime; }"))
    pg.wait_for_timeout(600); pg.click('[data-page="hub"]'); pg.click("#hubNewLessonBtn"); pg.fill("#lessonCustomInput", "Vieta jumping"); pg.click("#lessonCustomGo")
    pg.wait_for_function("window.__calls.some((c) => c.route === 'LESSON FILE')", timeout=20000)
    c = pg.evaluate("() => window.__calls.map((c) => (c.prompt || '').length)")
    br.close(); return c, sorted(load)[2]

from playwright.sync_api import sync_playwright
build.page = open(os.path.join(HERE, "..", "index.html"), encoding="utf-8").read()
build.build("test_lesson_fade.html", SCENARIO)
with sync_playwright() as p:
    run(p, "vi"); run(p, "en")
    if OLD:
        build.page = open(OLD, encoding="utf-8").read(); build.build("test_lesson_fade_old.html", SCENARIO)
        for _ in range(2):
            (a, la), (b, lb) = prompt_of(p, "test_lesson_fade_old.html"), prompt_of(p, "test_lesson_fade.html")
            print("lesson prompt characters old %s new %s; page load ms old %.0f new %.0f" % (a, b, la, lb))
        check("the lesson prompt is not longer, same calls", len(a) == len(b) and sum(b) <= sum(a))
print("FAILED %d" % fails if fails else "all passed")
sys.exit(1 if fails else 0)
