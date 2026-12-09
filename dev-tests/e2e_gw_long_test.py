"""#22: long tests are never cut in the prompts, and a feedback regrade that leaves parts out keeps them.
Page: build.build('test-gwlong.html', SCENARIO) (scenario below). 8 questions x 3 parts x 4 items = 96 items,
about 17,000 characters of JSON (the old prompts cut at 10,000-14,000)."""
import json
from playwright.sync_api import sync_playwright
URL = "file:///home/claude/test-gwlong.html"
SCENARIO = """{"routes":[
 ["The TEACHER reviewed your grading", (p) => { (window.__P = window.__P || []).push(p); return '<grade>{"questions":[{"q":"1","parts":[{"part":"a","max":1,"awarded":0.5,"basis":"official","items":[{"idea":"x","max":0.5,"awarded":0.5}]}]}]}</grade>'; }],
 ["GENERAL grading rules", "<rules>[]</rules>"],
 ["", (p) => { (window.__P = window.__P || []).push(p); return "**Correct**"; }]]}"""
A = "data/users/u1/lib/kv/"
QS, PARTS = [str(i) for i in range(1, 9)], ["a", "b", "c"]
key = [{"q": q, "part": pt, "idea": "Câu %s%s ý %d: lập luận đầy đủ về điều kiện xác định, biến đổi tương đương và kết luận đúng nghiệm của phương trình %s" % (q, pt, i, "MARKER-LAST-ITEM" if (q, pt, i) == ("8", "c", 4) else ""),
        "marks": 0.25, "alternatives": "chấp nhận cách giải bằng đồ thị hoặc đặt ẩn phụ nếu lập luận chặt"} for q in QS for pt in PARTS for i in range(1, 5)]
test = {"id": "tL", "title": "Đề dài 8 câu", "text": "Đề kiểm tra 8 câu, mỗi câu 3 ý.", "questions": [{"q": q, "label": "Câu " + q, "parts": [{"part": pt, "marks": 1} for pt in PARTS]} for q in QS],
        "key": key, "keySource": "official", "solutions": [{"q": q, "part": pt, "solution": "Lời giải câu %s%s. %s" % (q, pt, "MARKER-LAST-SOLUTION" if (q, pt) == ("8", "c") else "x" * 400), "answer": "x = 1"} for q in QS for pt in PARTS],
        "studentIds": ["s0"], "format": 2}
result = {"questions": [{"q": q, "parts": [{"part": pt, "max": 1, "awarded": 1, "basis": "official", "route": "MARKER-LAST-PART" if (q, pt) == ("8", "c") else "",
          "items": [{"idea": "ý %d" % i, "max": 0.25, "awarded": 0.25} for i in range(1, 5)]} for pt in PARTS], "score": 3, "max": 3,
          "conclusion": {"correct_throughout": True, "missed": "", "points_note": ""}} for q in QS], "total": 24, "max": 24}
student = {"id": "s0", "name": "An", "transcript": "Câu 1a ... (bài làm đầy đủ)", "result": result, "history": []}
ws = {"profiles": [{"id": "p1", "name": "", "rules": [], "exemplars": [], "calib": {"n": 0, "mean": 0}}], "profileId": "p1", "tests": [{"id": "tL", "title": "Đề dài 8 câu", "at": 1, "n": 1}]}
ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(URL); pg.evaluate("localStorage.clear()")
    pg.evaluate("(m) => { localStorage.setItem('mockdb', JSON.stringify(m)); localStorage.setItem('mpt-lang', 'vi'); localStorage.setItem('mpt-moved-to-account-u1', '1'); }",
                {A + "gw-ws": {"v": ws}, A + "gw-test-tL": {"v": test}, A + "gw-st-tL-s0": {"v": student}})
    pg.reload(); pg.wait_for_timeout(1500); pg.click('[data-page="grading"]'); pg.wait_for_timeout(1500)
    pg.click(".gw-class >> text=An"); pg.wait_for_timeout(600)
    print("marking items as JSON: %d characters" % len(json.dumps(key, ensure_ascii=False)))
    pg.locator(".gw-feedback textarea").fill("Câu 1a chỉ cho 0,5 vì thiếu điều kiện.")
    pg.evaluate("window.__P = []"); pg.click("text=Chấm lại theo góp ý")
    for _ in range(40):
        pg.wait_for_timeout(300)
        if "→" in (pg.inner_text(".gw-feedback") or ""): break
    fb = [x for x in pg.evaluate("window.__P || []") if "The TEACHER reviewed your grading" in x]
    check("feedback prompt sent", fb)
    P = fb[0] if fb else ""
    check("every marking item is in the prompt (last one too)", "MARKER-LAST-ITEM" in P and P.count("\n- [0.25] ") == len(key))
    check("the whole previous grading is in the prompt (last part too)", "MARKER-LAST-PART" in P)
    pg.wait_for_timeout(2500)
    print("page:", (pg.inner_text(".gw-feedback") or "")[:160].replace("\n", " | "))
    db = pg.evaluate("JSON.parse(localStorage.getItem('mockdb'))")
    r = db[A + "gw-st-tL-s0"]["v"]["result"]
    parts = {(Q["q"], P2["part"]): P2["awarded"] for Q in r["questions"] for P2 in Q["parts"]}
    check("Q1a corrected to 0.5", parts.get(("1", "a")) == 0.5)
    check("the parts the regrade left out keep their marks (total %s, expected 23.5)" % r["total"], r["total"] == 23.5 and all(v == 1 for k, v in parts.items() if k != ("1", "a")))
    check("no page errors " + str(errs[:2]), not errs)
    b.close()
print("ALL PASS" if ok else "SOME FAILED")
