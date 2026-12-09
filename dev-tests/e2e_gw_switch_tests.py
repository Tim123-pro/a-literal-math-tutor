"""#20: switching tests while a paper is being graded must not lose its grade.
Page: build_from.py test-gwswitch.html dev-tests/e2e_gw_switch_tests.py (the grader answers after 2.5 s)."""
from playwright.sync_api import sync_playwright
URL = "file:///home/claude/test-gwswitch.html"
SCENARIO = """{"routes":[
 ["You grade a student's test paper", () => new Promise((r) => setTimeout(() => r('<grade>{"questions":[{"q":"1","parts":[{"part":"","max":2,"awarded":2,"basis":"judgement","items":[],"route":"đúng"}],"conclusion":{"correct_throughout":true,"missed":"","points_note":""}}]}</grade>'), 2500))],
 ["", "**Correct**"]]}"""
A = "data/users/u1/lib/kv/"
def test(tid, title, sids): return {"id": tid, "title": title, "text": "Câu 1 (2 điểm): giải x + 1 = 3.", "questions": [{"q": "1", "label": "Câu 1", "parts": [{"part": "", "marks": 2}]}],
                                    "key": [{"q": "1", "part": "", "idea": "x = 2", "marks": 2, "alternatives": ""}], "keySource": "official", "solutions": [], "studentIds": sids, "format": 2}
old = {"questions": [{"q": "1", "parts": [{"part": "", "max": 2, "awarded": 1, "basis": "judgement", "items": []}], "score": 1, "max": 2}], "total": 1, "max": 2}
seed = {A + "gw-ws": {"v": {"profiles": [{"id": "p1", "name": "", "rules": [], "exemplars": [], "calib": {"n": 0, "mean": 0}}], "profileId": "p1",
                             "tests": [{"id": "tA", "title": "Đề A", "at": 2, "n": 1}, {"id": "tB", "title": "Đề B", "at": 1, "n": 0}]}},
        A + "gw-test-tA": {"v": test("tA", "Đề A", ["s0"])}, A + "gw-test-tB": {"v": test("tB", "Đề B", [])},
        A + "gw-st-tA-s0": {"v": {"id": "s0", "name": "An", "transcript": "Câu 1: x = 3 - 1 = 2.", "result": old, "history": []}}}
ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label)
def pick(pg, tid): pg.select_option("#gwTestSel", tid); pg.wait_for_timeout(700)
def shown_total(pg): return pg.evaluate("(document.querySelector('.gw-class') || {}).textContent || ''")

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(URL); pg.evaluate("localStorage.clear()")
    pg.evaluate("(m) => { localStorage.setItem('mockdb', JSON.stringify(m)); localStorage.setItem('mpt-lang', 'en'); localStorage.setItem('mpt-moved-to-account-u1', '1'); }", seed)
    pg.reload(); pg.wait_for_timeout(1500); pg.click('[data-page="grading"]'); pg.wait_for_timeout(1500)
    pg.click(".gw-class >> text=An"); pg.wait_for_timeout(500)
    n = pg.evaluate("(() => { const b = [...document.querySelectorAll('#gwRoot button')].find((x) => x.textContent.trim() === 'Grade again'); if (b) b.click(); return !!b; })()")
    check("pressed Grade again", n); pg.wait_for_timeout(600)
    pick(pg, "tB")                                   # the teacher moves on while An's paper is being graded
    check("test B is on screen", "Đề B" in pg.evaluate("document.querySelector('#gwTestSel').selectedOptions[0].textContent"))
    pg.wait_for_timeout(3500)                        # the grade arrives while B is open
    pick(pg, "tA")
    t = shown_total(pg)
    check("back on A, An shows the new grade 2/2: " + t[:80].replace("\n", " "), "2 / 2" in t or "2/2" in t)
    pg.wait_for_timeout(1500)
    db = pg.evaluate("JSON.parse(localStorage.getItem('mockdb'))")
    check("the new grade is saved for A (total %s)" % db[A + "gw-st-tA-s0"]["v"]["result"]["total"], db[A + "gw-st-tA-s0"]["v"]["result"]["total"] == 2)
    check("nothing of A's was saved into B", not any(k.startswith(A + "gw-st-tB-") for k in db))
    pg.reload(); pg.wait_for_timeout(1500); pg.click('[data-page="grading"]'); pg.wait_for_timeout(1500); pick(pg, "tA")
    t = shown_total(pg)
    check("after a reload A still shows 2/2: " + t[:80].replace("\n", " "), "2 / 2" in t or "2/2" in t)
    # 2. the issue's steps: a NEW paper added to A with "Add and grade", then switch to B while it is graded
    pg.goto(URL); pg.evaluate("localStorage.clear()")
    pg.evaluate("(m) => { localStorage.setItem('mockdb', JSON.stringify(m)); localStorage.setItem('mpt-lang', 'en'); localStorage.setItem('mpt-moved-to-account-u1', '1'); }", seed)
    pg.reload(); pg.wait_for_timeout(1500); pg.click('[data-page="grading"]'); pg.wait_for_timeout(1500)
    pg.fill("#gwStName", "Bình"); pg.fill("#gwStText", "Câu 1: x = 2.")
    pg.evaluate("[...document.querySelectorAll('#gwRoot button')].find((x) => /^Add and grade/.test(x.textContent.trim())).click()")
    pg.wait_for_timeout(600); pick(pg, "tB"); pg.wait_for_timeout(3500); pick(pg, "tA")
    t = shown_total(pg)
    check("new paper: back on A, Bình shows 2/2: " + t[:90].replace("\n", " "), "Bình" in t and ("Bình22/2" in t.replace(" ", "")))
    pg.wait_for_timeout(1500); pg.reload(); pg.wait_for_timeout(1500); pg.click('[data-page="grading"]'); pg.wait_for_timeout(1500); pick(pg, "tA")
    t = shown_total(pg)
    check("new paper: after a reload Bình is still graded 2/2: " + t[:90].replace("\n", " "), "Bình22/2" in t.replace(" ", ""))
    check("no page errors " + str(errs[:2]), not errs)
    b.close()
print("ALL PASS" if ok else "SOME FAILED")
