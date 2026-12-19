"""A long student paper (8 questions, ~21,000 characters) in Grade my work: does every question get an engine check?

  python3 e2e_long_paper.py NEW.html [OLD.html]

Before 2.15.0 the step breakdown was one call with the first 16,000 characters and at most 18 steps, so the last
questions of a long paper were never checked. The mocked breakdown answers one step per question heading it sees.
Reports, per build: breakdown calls, max calls at once, which questions reached a breakdown, steps that reached the
grading prompt, wall-clock (latencies divided by 20, 2 calls at once like the real platform).
"""
import re, sys, time, json
sys.path.insert(0, "/home/claude/tests"); import build
from playwright.sync_api import sync_playwright

SCENARIO = r"""{"slots": 2, "routes":[
 ["official-style MARK SCHEME", () => new Promise((r) => setTimeout(() => r('<rubric>{"total":8,"parts":[' + [1,2,3,4,5,6,7,8].map(q => '{"part":"' + q + '","marks":1,"items":[{"id":"q' + q + '","idea":"đúng","marks":1}]}').join(",") + ']}</rubric>'), 700))],
 ["STUDENT'S OWN WORK", (p) => new Promise((r) => setTimeout(() => {
     const work = p.split("<student_work>").pop();
     const qs = [...work.matchAll(/L(\d+): Câu (\d+)\./g)].map(m => ({ line: +m[1], q: m[2] }));
     r("<steps>" + JSON.stringify(qs.map(x => ({ part: x.q, say: "câu " + x.q + ": x = " + x.q, check: "geo", pred: "coll A B C", line: x.line }))) + "</steps>");
   }, 500))],
 ["strict, fair examiner grading", (p) => new Promise((r) => setTimeout(() => r('<grade>{"parts":[' + [1,2,3,4,5,6,7,8].map(q => '{"part":"' + q + '","max":1,"score":1,"items":[{"id":"q' + q + '","max":1,"awarded":1}]}').join(",") + '],"total":8,"feedback":"ok"}</grade>'), 1000))]
]}"""

def long_text():
    out, n = [], 0
    for q in range(1, 9):
        n += 1; out.append("L%d: Câu %d. Giải phương trình bậc hai số %d." % (n, q, q))
        for i in range(24):
            n += 1; out.append("L%d: Ta có biến đổi tương đương số %d của câu %d: %s" % (n, i, q, "x" * 70))
    return "\n".join(out)

def run(pg, url):
    pg.goto(url); pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-lang', 'en')"); pg.reload(); pg.wait_for_timeout(2000)
    pg.fill("#problem", "Bài kiểm tra 8 câu, mỗi câu 1 điểm."); pg.click("#runBtn"); pg.wait_for_timeout(1500)
    if pg.is_visible("#previewGo"): pg.click("#previewGo")
    for _ in range(400):
        pg.wait_for_timeout(500)
        st = pg.evaluate("[...document.querySelectorAll('.qchip')].map(c=>c.className)")
        if st and all("st-done" in s or "st-error" in s for s in st): break
    pg.click("#tab-grade"); pg.wait_for_timeout(500)
    text = long_text()
    pg.fill("#gradeText", text); pg.fill("#gradeMax", "8"); pg.dispatch_event("#gradeMax", "change")
    n0 = pg.evaluate("window.__calls.length")
    t0 = time.time(); pg.click("#gradeRunBtn")
    for _ in range(600):
        pg.wait_for_timeout(100)
        if pg.query_selector(".grade-total"): break
    secs = time.time() - t0
    calls = pg.evaluate("window.__calls.slice(%d).map(c => ({route: c.route, prompt: c.prompt}))" % n0)
    bd = [c for c in calls if c["route"] == "STUDENT'S OWN WORK"]
    seen = sorted({int(q) for c in bd for q in re.findall(r"L\d+: Câu (\d+)\.", c["prompt"].split("<student_work>")[-1])})
    grade = [c for c in calls if c["route"] == "strict, fair examiner grading"]
    in_grade = sorted({int(q) for c in grade for q in re.findall(r"câu (\d+): x = \d", c["prompt"])})
    return {"chars": len(text), "breakdown calls": len(bd), "questions sent to the breakdown": seen,
            "questions whose steps reached the grader": in_grade, "max calls at once": pg.evaluate("window.__conc()"),
            "grade shown": bool(pg.query_selector(".grade-total")), "wall s": round(secs, 2)}

if __name__ == "__main__":
    builds = [("new", sys.argv[1])] + ([("old", sys.argv[2])] if len(sys.argv) > 2 else [])
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
        res = {}
        for label, html in builds:
            keep = build.page
            try:
                build.page = open(html, encoding="utf8").read(); build.build("test-longpaper-%s.html" % label, SCENARIO)
            finally: build.page = keep
            pg = b.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
            res[label] = run(pg, "file:///home/claude/test-longpaper-%s.html" % label); res[label]["page errors"] = errs[:3]
            pg.close()
        b.close()
    print(json.dumps(res, ensure_ascii=False, indent=1))
    new = res["new"]
    ok = new["questions sent to the breakdown"] == list(range(1, 9)) and new["questions whose steps reached the grader"] == list(range(1, 9)) and new["grade shown"] and not new["page errors"]
    print("PASS" if ok else "FAIL")
    sys.exit(0 if ok else 1)
