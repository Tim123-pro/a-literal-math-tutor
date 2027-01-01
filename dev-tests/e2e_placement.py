"""Browser test of the placement test (T2): the whole flow in Vietnamese and English, on a phone-sized page.

Setup as for the other e2e tests: index.html copied to /home/claude/math-path-tutor.html, dev-tests/harness.js.html to
/home/claude/tests/, and the npm libraries in /home/claude/t. No engine server is needed.
    python3 dev-tests/e2e_placement.py [--shots DIR]
"""
import json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import build
BANK = {b["id"]: b for b in json.load(open(os.path.join(HERE, "..", "src/data/placement-bank.json"), encoding="utf-8"))}
TOPICS = {t["id"]: t for t in json.load(open(os.path.join(HERE, "..", "src/data/topic-map.json"), encoding="utf-8"))}
SHOTS = sys.argv[sys.argv.index("--shots") + 1] if "--shots" in sys.argv else None
fails = 0
def check(label, ok, more=""):
    global fails
    fails += not ok
    print(("ok   " if ok else "FAIL ") + label + ("" if ok else " | " + str(more)), flush=True)

SCENARIO = """(() => ({ routes: [["Reply with only JSON", "{}"]] }))()"""
OLD = {"version": 1, "mechs": [{"id": "m-sq", "name": "Square of a difference", "kbId": "alg_square_diff", "mastery": 0.85, "attempts": 4, "right": 3, "wrong": 1,
       "intervalDays": 8, "ease": 2.4, "reps": 3, "dueAt": 1735259200000, "lastAt": 1734913600000, "completedLesson": False}], "mistakes": [], "confirmedKnown": ["geom_pythagoras"]}
saved = lambda pg, key: pg.evaluate("""(k) => { const m = JSON.parse(localStorage.getItem("mockdb") || "{}"); const p = Object.keys(m).find((x) => x.endsWith("/kv/" + k) || x.endsWith("/" + k)); return p ? m[p].v : null; }""", key)

def run(p, lang):
    vi = lang == "vi"
    print("---- " + lang, flush=True)
    br = p.chromium.launch(args=["--no-sandbox", "--allow-file-access-from-files"])
    cx = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2 if SHOTS else 1)
    pg = cx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    # Data saved by an earlier version, before the page first runs
    cx.add_init_script("""if (!localStorage.getItem("mpt-ui-lang")) { localStorage.setItem("mpt-ui-lang", "%s"); localStorage.setItem("mockdb", JSON.stringify({ "data/users/u1/lib/kv/learner-v1": { v: %s } })); }""" % (lang, json.dumps(OLD)))
    open_hub = lambda: (pg.goto("file:///home/claude/test_placement.html", wait_until="load"), pg.wait_for_timeout(700), pg.click('[data-page="hub"]'), pg.wait_for_selector("#placementBox select, #plInput"))
    shot = lambda name: SHOTS and (pg.locator("#hubPlacementSec").scroll_into_view_if_needed(), pg.wait_for_timeout(400), pg.locator("#hubPlacementSec").screenshot(path=os.path.join(SHOTS, name + "-" + lang + ".png")))
    open_hub()
    sec = lambda: pg.inner_text("#hubPlacementSec")
    check("title and intro in the page's language", (("Kiểm tra đầu vào" in sec()) and "Không bắt buộc" in sec()) if vi else ("Placement test" in sec() and "Optional" in sec()), sec())
    shot("1-start")
    bg0 = pg.input_value("#background")
    check("the example's text on the form is not taken for the student's", bg0.startswith("Grade 10") and pg.input_value("#plGrade") == "9", (bg0, pg.input_value("#plGrade")))
    pg.select_option("#plGrade", "9"); pg.select_option("#plGoal", "so"); pg.select_option("#plMax", "10")
    calls0 = pg.evaluate("window.__calls.length")
    pg.click('[data-act="pl-start"]'); pg.wait_for_selector("#plInput")
    check("question 1 of 10", "1/10" in pg.inner_text("#plPos"))
    pg.wait_for_timeout(300)
    check("mathematics is typeset", pg.locator("#plQ mjx-container").count() > 0 and "$" not in pg.inner_text("#plQ"), pg.inner_html("#plQ")[:200])
    shot("2-question")
    cur = lambda: pg.evaluate("""() => { const m = JSON.parse(localStorage.getItem("mockdb")); const k = Object.keys(m).find((x) => x.endsWith("placement-v1")); return k ? m[k].v.cur : null; }""")
    pg.wait_for_timeout(200)
    # unreadable and empty answers are not counted, and the text stays
    pg.click('[data-act="pl-answer"]'); check("empty answer: asked again", "1/10" in pg.inner_text("#plPos") and len(pg.inner_text("#plStatus")) > 10)
    pg.fill("#plInput", "???"); pg.press("#plInput", "Enter")
    check("unreadable answer: not counted, text kept", "1/10" in pg.inner_text("#plPos") and pg.input_value("#plInput") == "???", pg.inner_text("#plStatus"))
    pg.fill("#plInput", ""); pg.locator('[data-act="pl-key"]').first.click()
    check("the √ key types into the box", pg.input_value("#plInput") == "√")
    # the Hub redraws often: what is being typed must stay
    pg.fill("#plInput", "12"); pg.fill("#hubSearch", "zz"); pg.fill("#hubSearch", ""); pg.wait_for_timeout(100)
    check("a redraw of the Hub keeps the typed answer", pg.input_value("#plInput") == "12")
    def step(how):
        c = cur(); b = BANK[c["next"]["q"]]; a = b["v"][c["next"]["v"]][-1]
        if how == "skip": pg.click('[data-act="pl-skip"]')
        else:
            pg.fill("#plInput", a if how == "right" else "; ".join(["98765"] * (len(a.split(";")) if b["k"] == "l" else 1)))
            pg.press("#plInput", "Enter")
        pg.wait_for_timeout(250)
        return b["t"]
    log = []
    know = lambda t: TOPICS[t]["grade"] in (6, 7, 8)
    for i in range(6):
        t = BANK[cur()["next"]["q"]]["t"]; how = "right" if know(t) else ("skip" if i % 2 else "wrong")
        log.append((step(how), how))
    check("6 answers counted", "7/10" in pg.inner_text("#plPos"), pg.inner_text("#plPos"))
    before = cur()
    q7 = pg.inner_text("#plQ")
    open_hub()
    check("closing the page and coming back: same question", "7/10" in pg.inner_text("#plPos") and pg.inner_text("#plQ") == q7 and cur() == before)
    # the other language in the middle of the test
    pg.select_option("#uiLang", "en" if vi else "vi"); pg.wait_for_timeout(300)
    check("changing the language keeps the question", ("Question 7/10" if vi else "Câu 7/10") in pg.inner_text("#plPos"), pg.inner_text("#plPos"))
    pg.select_option("#uiLang", lang); pg.wait_for_timeout(300)
    check("nothing in the learner yet", "placement" not in (saved(pg, "learner-v1") or {}))
    while cur():
        t = BANK[cur()["next"]["q"]]["t"]; log.append((step("right" if know(t) else "wrong"), "right" if know(t) else "wrong"))
    pg.wait_for_selector("#plHead"); pg.wait_for_timeout(700)
    text = sec()
    right = sum(h == "right" for _, h in log)
    check("result shown after question 10", len(log) == 10 and ("Đúng %d/10" % right if vi else "%d of 10 right" % right) in text, text[:300])
    check("solid, review and next lists", all(w in text.lower() for w in (["có vẻ đã vững", "nên ôn lại", "nên học tiếp"] if vi else ["looks solid", "worth reviewing", "learn next"])), text)
    check("says it is an estimate", ("ước lượng" if vi else "estimate") in text)
    names = [x.strip() for x in pg.locator("#plSolid > ul li").all_inner_texts()]
    check("solid topics named in the page's language", names and all(any(n == t[lang] for t in TOPICS.values()) for n in names), names)
    wrong = {TOPICS[t][lang] for t, h in log if h != "right"}
    check("nothing answered wrong is listed as solid", not wrong & set(names), wrong & set(names))
    shot("3-result")
    L = saved(pg, "learner-v1")
    check("the learner has the result; the old data is unchanged", L and L.get("placement") and L["mechs"] == OLD["mechs"] and L["confirmedKnown"] == OLD["confirmedKnown"], json.dumps(L)[:300])
    check("'What I've learnt' is untouched", pg.input_value("#background") == bg0, pg.input_value("#background"))
    pg.locator("#plAnswers summary").click(); pg.wait_for_timeout(500)
    check("all questions with their answers", pg.locator("#plAnswers li").count() == 10 and ("Đáp án:" if vi else "Answer:") in pg.inner_text("#plAnswers"))
    # the lesson picker starts from the result
    pg.click("#hubNewLessonBtn"); pg.wait_for_timeout(300)
    nxt = [x.strip() for x in pg.locator("#plNext > ul li").all_inner_texts()]
    check("'Teach me a new method' offers the same next topics", nxt and any(n in pg.inner_text("#lessonBox") for n in nxt), (nxt, pg.inner_text("#lessonBox")[:300]))
    check("the page does not scroll sideways", pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"))
    # adding to "What I've learnt" only after a yes
    pg.locator("#plAddBox summary").click()
    pg.locator("#plAddBox input").first.uncheck()
    ticked = [x.strip() for x in pg.locator("#plAddBox label").all_inner_texts()][1:]
    pg.click('[data-act="pl-add"]'); pg.wait_for_timeout(300)
    bg = pg.input_value("#background")
    check("after the yes, the ticked topics (and only they) are added", all(t in bg for t in ticked) and names[0] not in bg and bg0 not in bg, bg)
    # reload: the result is still there; a second test can be stopped at once
    open_hub()
    check("the result is there after a reload", pg.locator("#plHead").count() == 1 and pg.locator("#plAddBox").count() == 0)
    pg.click('[data-act="pl-start"]'); pg.wait_for_selector("#plInput"); pg.click('[data-act="pl-stop"]'); pg.wait_for_timeout(300)
    check("a retake stopped at once keeps the last result", pg.locator("#plHead").count() == 1 and saved(pg, "learner-v1")["placement"] == L["placement"])
    check("0 Claude calls", pg.evaluate("window.__calls.length") == 0 and calls0 == 0, pg.evaluate("window.__calls.length"))
    check("no page errors", not errs, errs)
    br.close()

def main():
    from playwright.sync_api import sync_playwright
    build.build("test_placement.html", SCENARIO)
    with sync_playwright() as p:
        for lang in ("vi", "en"): run(p, lang)
    print("%d FAILED" % fails if fails else "ALL PASS")
    sys.exit(1 if fails else 0)

if __name__ == "__main__":
    main()
