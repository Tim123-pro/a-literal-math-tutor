"""Browser test of the mistake loop (T3): a mistake in practice and in homework -> the student's own error -> 3 in a row -> asked again later.

Setup as for the other e2e tests (see e2e_placement.py), plus the engine server:  cd engine-src && PYTHONPATH=. python3 ../dev-tests/server2.py
    python3 dev-tests/e2e_fix_loop.py [--shots DIR] [--old OLD_index.html]
--old also runs the practice part on an older page and compares the Claude calls.
"""
import json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import build
arg = lambda k: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else None
SHOTS, OLD = arg("--shots"), arg("--old")
BANK = {b["id"]: b for b in json.load(open(os.path.join(HERE, "..", "src/data/placement-bank.json"), encoding="utf-8"))}
fails = 0
def check(label, ok, more=""):
    global fails
    fails += not ok
    print(("ok   " if ok else "FAIL ") + label + ("" if ok else " | " + str(more)[:500]), flush=True)

FAST = ("<problem>Solve $x^2 - 7x + 3 = 0$.</problem>\n<task>" + json.dumps({"part": "", "kind": "equation", "vars": ["x"], "goal": "x - 2 = 0", "plain": "solve"}) + "</task>\n<methods>- Vieta | known</methods>\n"
        "<answer>$x = 2$</answer>\n<claim>x = 2</claim>\n<steps>1. So $x = 2$.</steps>\n<checks>[]</checks>")
PRACTICE = {"levels": [
    {"level": "know", "items": [{"type": "mcq", "q": "Which theorem gives the sum of the roots?", "choices": ["Pythagoras", "Hệ thức Vi-ét"], "answer": 1, "why": "Hệ thức Vi-ét"}]},
    {"level": "apply", "items": [{"type": "free", "q": "Solve $5 - 2x < 1$.", "marks": 2, "hints": ["h"], "answer": "x > 2", "solution": "$-2x < -4$, so $x > 2$.", "guide": []},
                                 {"type": "free", "q": "Solve $4 - x < 1$.", "marks": 2, "hints": [], "answer": "x > 3", "solution": "$x > 3$.", "guide": []}]}]}
WRONG = {"score": 0.5, "verdict": "partial", "final_answer": "x < 2", "feedback": "You isolated $x$ well.", "missing": ["Forgot to flip the inequality sign when dividing by $-2$."]}
RIGHT = {"score": 2, "verdict": "correct", "final_answer": "x > 3", "feedback": "Good.", "missing": []}
SCENARIO = """(() => ({ routes: [
  ["FAST MODE", %s], ["Make a PRACTICE SET", %s],
  ["Grade a student's answer to a practice question", (p) => p.includes("GOODONE") ? %s : %s],
  ["A student answered a short mathematics question wrongly", (p) => { const a = p.match(/exact engine\\): (.*)/)[1]; return "<fix>" + JSON.stringify({ slip: "SLIPTEXT $x$", steps: ["first", "then"], answer: window.__badFix ? "98765" : a, tip: "TIPTEXT" }) + "</fix>"; }],
  ["Reply with only JSON", "{}"]
] }))()""" % tuple(json.dumps(x) for x in (FAST, "<practice>" + json.dumps(PRACTICE) + "</practice>", "<result>" + json.dumps(RIGHT) + "</result>", "<result>" + json.dumps(WRONG) + "</result>"))
HW = {"version": 1, "sets": [{"id": "hw1", "title": "HW", "minutes": 10, "lang": "English", "createdAt": 1, "dueDate": "2027-01-02", "answers": {},
      "items": [{"q": "Solve the system.", "answer": "3", "solution": "S", "marks": 1, "topic": "Hệ hai phương trình bậc nhất hai ẩn", "bucket": "review", "level": "apply", "keyCheck": "checked"}]}]}
DB = "JSON.parse(localStorage.getItem('mockdb') || '{}')"
saved = lambda pg, key: pg.evaluate("(k) => { const m = " + DB + "; const p = Object.keys(m).find((x) => x.endsWith('/kv/' + k)); return p ? m[p].v : null; }", key)
ncalls = lambda pg: pg.evaluate("window.__calls.length")

def page(p, url, lang):
    br = p.chromium.launch(args=["--no-sandbox", "--allow-file-access-from-files"])
    cx = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2 if SHOTS else 1)
    pg = cx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    cx.add_init_script("""if (!localStorage.getItem("mpt-ui-lang")) { localStorage.setItem("mpt-ui-lang", "%s"); localStorage.setItem("mpt-auto-path", "0"); localStorage.setItem("mockdb", JSON.stringify({ "data/users/u1/lib/kv/homework-v1": { v: %s } })); }""" % (lang, json.dumps(HW)))
    pg.goto("file:///home/claude/" + url, wait_until="load"); pg.wait_for_timeout(900)
    return br, pg, errs

def practice(pg):
    pg.click('label.mode:has(input[value="fast"])'); pg.fill("#problem", "Solve x^2 - 7x + 3 = 0"); pg.fill("#background", "")
    pg.evaluate("document.querySelector('#form').requestSubmit()")
    pg.wait_for_function("document.querySelector('#stopBtn').hidden && document.querySelector('#runStatus').textContent && window.__calls.some((c) => c.route === 'FAST MODE' && c.end)", timeout=60000)
    pg.wait_for_timeout(800); pg.click("#tab-practice"); pg.click("#practiceBtn"); pg.wait_for_selector(".pr-level", timeout=60000)
    it = lambda i: pg.locator(".pr-item").nth(i)
    it(0).locator(".pr-choice").nth(0).click(); pg.wait_for_timeout(300)
    for i, t in ((1, "x < 2, my own work"), (2, "GOODONE x > 3")):
        it(i).locator("textarea").fill(t); it(i).locator("button.primary", has_text=re.compile("Submit|Nộp")).click()
        it(i).locator(".pr-result").wait_for(timeout=60000); pg.wait_for_timeout(200)
    return it

def run(p, lang):
    vi = lang == "vi"; print("---- " + lang, flush=True)
    br, pg, errs = page(p, "test_fix_loop.html", lang)
    shot = lambda name: SHOTS and (pg.wait_for_timeout(500), pg.locator("#hubFixSec").screenshot(path=os.path.join(SHOTS, name + "-" + lang + ".png")))
    pg.click('[data-page="hub"]'); pg.wait_for_timeout(200)
    check("no mistakes: the section is hidden", not pg.is_visible("#hubFixSec"))
    pg.click('[data-page="solve"]')
    it = practice(pg); n0 = ncalls(pg)
    link = '[data-act="fx-link"]'
    check("a 'fix this' button under the two wrong answers only", [it(i).locator(link).count() for i in range(3)] == [1, 1, 0], [it(i).locator(link).count() for i in range(3)])
    it(1).locator(link).click(); pg.wait_for_selector("#fixMine")
    sec = lambda: pg.inner_text("#hubFixSec")
    check("first the question and the student's own work, not yet the mistake", "my own work" in sec() and "flip" not in sec() and pg.locator("#fixRight").count() == 0, sec())
    shot("1-walk")
    pg.click('[data-act="fx-see"]'); pg.wait_for_timeout(800)
    check("then what went wrong and the right way", "flip the inequality" in sec() and pg.locator("#hubFixSec mjx-container").count() > 0, sec())
    shot("2-mistake")
    pg.click('[data-act="fx-next"]'); pg.wait_for_selector("#fixInput")
    pg.wait_for_timeout(600)
    cur = lambda: [e for e in saved(pg, "fix-v1")["items"] if e["cur"]][0]
    def reply(how):
        pg.wait_for_timeout(600); c = cur()["cur"]; b = BANK[c["q"]]; a = (b["v"] + b["x"])[c["v"]][-1]
        pg.fill("#fixInput", a if how == "right" else "98765"); pg.press("#fixInput", "Enter"); pg.wait_for_timeout(600); return b["t"], a
    pg.fill("#fixInput", "???"); pg.press("#fixInput", "Enter")
    check("unreadable answer: not counted, text kept", pg.input_value("#fixInput") == "???" and cur()["tries"] == 0, sec())
    pg.fill("#fixInput", "12"); pg.evaluate("document.querySelector('#hubSearch').value = 'z'; document.querySelector('#hubSearch').dispatchEvent(new Event('input', {bubbles: true}))"); pg.wait_for_timeout(200)
    check("a redraw of the Hub keeps the typed answer", pg.input_value("#fixInput") == "12")
    shot("3-question")
    t, _ = reply("right"); check("question on the same skill, right: 1 in a row", t == "t_lin_ineq" and "●○○" in sec(), (t, sec()))
    pg.click('[data-act="fx-next"]'); _, a = reply("wrong")
    check("wrong: the right answer is shown and the count starts again", "○○○" in sec() and a in pg.inner_text("#fixLast"), sec())
    check("no Claude call so far", ncalls(pg) == n0, ncalls(pg) - n0)
    pg.evaluate("window.__badFix = true"); pg.click('[data-act="fx-why"]'); pg.wait_for_selector("#fixStatus"); pg.wait_for_timeout(300)
    check("an explanation with another answer is not shown", "SLIPTEXT" not in sec() and len(pg.inner_text("#fixStatus")) > 10, sec())
    pg.evaluate("window.__badFix = false"); pg.click('[data-act="fx-why"]'); pg.wait_for_selector("#fixWhy"); pg.wait_for_timeout(300)
    check("explanation on request: one light call each", "SLIPTEXT" in sec() and "TIPTEXT" in sec() and ncalls(pg) == n0 + 2, (ncalls(pg) - n0, sec()))
    shot("4-explained")
    pg.reload(); pg.wait_for_timeout(900); pg.click('[data-page="hub"]'); pg.wait_for_selector("#hubFixSec"); pg.wait_for_timeout(200)
    check("after a reload both mistakes are still there", pg.locator(".fx-row").count() == 2, sec())
    shot("5-list")
    check("the page does not scroll sideways", pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"))
    pg.locator('.fx-row[data-topic="t_lin_ineq"] [data-act="fx-open"]').click(); pg.click('[data-act="fx-next"]')
    for i in range(3):
        reply("right")
        if i < 2: pg.click('[data-act="fx-next"]')
    check("three in a row: done for today", pg.locator("#fixNote").count() == 1 and pg.locator("#fixInput").count() == 0, sec())
    shot("6-done")
    e = [x for x in saved(pg, "fix-v1")["items"] if x["topic"] == "t_lin_ineq"][0]
    check("it comes back in 2 days", e["stage"] == "later" and 1.9 < (e["dueAt"] - pg.evaluate("Date.now()")) / 86400000 <= 2, e)
    pg.click('[data-act="fx-close"]'); check("the list says when", pg.locator(".fx-row").count() == 1 and ("Sẽ hỏi lại" if vi else "Coming back") in sec(), sec())
    # two days later
    pg.evaluate("() => { const m = " + DB + "; const k = Object.keys(m).find((x) => x.endsWith('/kv/fix-v1')); m[k].v.items.forEach((e) => { e.dueAt -= 2.1 * 86400000; }); localStorage.setItem('mockdb', JSON.stringify(m)); }")
    pg.reload(); pg.wait_for_timeout(900); pg.click('[data-page="hub"]'); pg.locator('.fx-row[data-topic="t_lin_ineq"] [data-act="fx-open"]').click()
    check("two days later: one new question", pg.locator("#fixInput").count() == 1 and pg.locator("#fixLast").count() == 0, sec())
    reply("right"); e = [x for x in saved(pg, "fix-v1")["items"] if x["topic"] == "t_lin_ineq"][0]
    check("right: again in 7 days", e["step"] == 1 and e["stage"] == "later", e)
    pg.click('[data-act="fx-close"]')
    # not learnt yet: the basics
    pg.locator('.fx-row[data-topic="t_vieta"] [data-act="fx-open"]').click(); pg.click('[data-act="fx-see"]'); pg.click('[data-act="fx-next"]'); pg.click('[data-act="fx-new"]')
    check("'I haven't learnt this' offers the basics", pg.locator("#fixBasics .ghost").count() >= 1, sec())
    shot("7-basics")
    pg.click('[data-act="fx-rest"]'); pg.wait_for_timeout(200)
    check("'tomorrow' takes it off today's list", pg.locator(".fx-row").count() == 0, sec())
    # homework
    pg.locator("#hwList button", has_text=re.compile("Open|Mở phiếu")).click()
    pg.locator(".hw-item textarea").first.fill("x = 1, mine"); pg.click('[data-act="hw-grade"]'); pg.wait_for_selector(".hw-review " + link, timeout=30000)
    pg.click(".hw-review " + link); pg.wait_for_selector("#fixMine")
    check("a homework mistake opens its own topic", "x = 1, mine" in sec() and saved(pg, "fix-v1") is not None, sec())
    check("no page errors", not errs, errs)
    br.close()

def main():
    from playwright.sync_api import sync_playwright
    build.build("test_fix_loop.html", SCENARIO)
    with sync_playwright() as p:
        for lang in ("vi", "en"): run(p, lang)
        if OLD:
            new_page = build.page; res = {}
            for name, src in (("new", new_page), ("old", open(OLD, encoding="utf8").read())):
                build.page = src; build.build("test_fix_ab.html", SCENARIO)
                br, pg, _ = page(p, "test_fix_ab.html", "en"); practice(pg); pg.wait_for_timeout(1500)
                res[name] = pg.evaluate("window.__calls.map((c) => [c.route || '', c.prompt.length])"); br.close()
            size = lambda r: (len(r), sum(x[1] for x in r))
            print("practice part, (calls, prompt characters): old %s, new %s" % (size(res["old"]), size(res["new"])))
            check("same Claude calls and prompts as the older page", sorted(res["old"]) == sorted(res["new"]), res)
    print("%d FAILED" % fails if fails else "ALL PASS"); sys.exit(1 if fails else 0)
if __name__ == "__main__": main()
