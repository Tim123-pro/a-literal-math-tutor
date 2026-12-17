"""Grading speed and robustness with mocked Claude replies that take realistic (scaled) time.

  python3 e2e_grading_speed.py NEW.html [OLD.html]

Each page is built from an index.html with this scenario (build.build). Latencies are real ones divided by 20:
reading a page 8 s, proofreading it 6 s, the mark scheme 14 s, the step breakdown 10 s, grading 20 s (+0.4 s of
streaming in the harness). Measures, per build:
  1. Grading works: reading a 6-page test with proofreading (the "Read the test" button), wall-clock.
  2. Grade my work: mark scheme + step check + grading, wall-clock from "Grade" to the score.
  3. Marks written with a decimal comma ("0,75") are counted, in both screens.
"""
import os, sys, tempfile, time, json
sys.path.insert(0, "/home/claude/tests"); import build
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

SCENARIO = r"""{"routes":[
 ["Read page", () => new Promise((r) => setTimeout(() => r("<page>Câu 1. Giải phương trình $x^2 - 5x + 6 = 0$.</page><unclear>none</unclear>"), 400))],
 ["Proofread this transcription", () => new Promise((r) => setTimeout(() => r("<page>Câu 1. Giải phương trình $x^2 - 5x + 6 = 0$.</page><changes>none</changes>"), 300))],
 ["Structure this test", "<test>{\"title\":\"T\",\"geometry\":false,\"questions\":[{\"q\":\"1\",\"label\":\"Câu 1\",\"text\":\"\",\"parts\":[{\"part\":\"a\",\"text\":\"\",\"marks\":1},{\"part\":\"b\",\"text\":\"\",\"marks\":1}]}]}</test>"],
 ["official-style MARK SCHEME", () => new Promise((r) => setTimeout(() => r('<rubric>{"total":2,"parts":[{"part":"a","marks":1,"items":[{"id":"a1","idea":"Δ","marks":0.5},{"id":"a2","idea":"nghiệm","marks":0.5}]},{"part":"b","marks":1,"items":[{"id":"b1","idea":"Vi-ét","marks":0.5},{"id":"b2","idea":"kết luận","marks":0.5}]}]}</rubric>'), 700))],
 ["STUDENT'S OWN WORK", () => new Promise((r) => setTimeout(() => r('<steps>[{"part":"a","say":"x = 2","check":"none","line":1}]</steps>'), 500))],
 ["strict, fair examiner grading", () => new Promise((r) => setTimeout(() => r('<grade>{"parts":[{"part":"a","max":1,"score":"0,75","items":[{"id":"a1","max":0.5,"awarded":"0,5"},{"id":"a2","max":0.5,"awarded":"0,25"}],"direction":"right","method":"ok"},{"part":"b","max":1,"score":"0,5","items":[{"id":"b1","max":0.5,"awarded":"0,5"},{"id":"b2","max":0.5,"awarded":0}],"direction":"partly","method":"ok"}],"errors":[],"wordy":[],"summary":"ok"}</grade>'), 1000))],
 ["You grade a student's test paper", () => new Promise((r) => setTimeout(() => r('<grade>{"questions":[{"q":"1","parts":[{"part":"a","max":1,"awarded":"0,75","basis":"official","items":[{"idea":"Δ","max":"0,5","awarded":"0,5"},{"idea":"nghiệm","max":"0,5","awarded":"0,25"}],"route":"","reaches_goal":true,"mistakes":[],"corrected":""},{"part":"b","max":1,"awarded":"0,5","basis":"judgement","items":[],"route":"","reaches_goal":false,"mistakes":[],"corrected":""}],"conclusion":{"correct_throughout":false,"missed":"","points_note":""}}],"overall":"ok","addressed_to_grader":[]}</grade>'), 1000))]
]}"""

D = tempfile.mkdtemp(prefix="gradespeed-")
IMGS = []
for n in range(1, 7):
    im = Image.new("RGB", (600, 800), "white"); ImageDraw.Draw(im).text((40, 40), "Trang %d" % n, fill="black")
    p = os.path.join(D, "p%d.png" % n); im.save(p); IMGS.append(p)
A = "data/users/u1/lib/kv/"


def page_for(html, name):
    keep = build.page                       # build.py reads the page once, at import
    try:
        build.page = open(html, encoding="utf8").read()
        build.build(name, SCENARIO)
    finally:
        build.page = keep
    return "file:///home/claude/" + name


def gw_read(pg, url):
    pg.goto(url); pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-lang', 'en')"); pg.reload(); pg.wait_for_timeout(1500)
    pg.click('[data-page="grading"]'); pg.wait_for_timeout(1200)
    pg.set_input_files("#gwTestFiles", IMGS)
    for _ in range(60):
        pg.wait_for_timeout(300)
        if "6 page" in pg.evaluate("document.querySelector('#gwTestFiles').parentNode.textContent"): break
    t0 = time.time(); pg.click("text=Read the test")
    for _ in range(400):
        pg.wait_for_timeout(100)
        if not pg.evaluate("[...document.querySelectorAll('#gwRoot button')].some(b => /Reading the test/.test(b.textContent))"): break
    secs = time.time() - t0
    calls = pg.evaluate("window.__calls.filter(c => /Read page|Proofread this/.test(c.prompt)).length")
    return secs, calls, pg.evaluate("window.__conc()")


def gw_grade(pg, url):
    test = {"id": "tS", "title": "T", "text": "Câu 1 a) b)", "questions": [{"q": "1", "label": "Câu 1", "parts": [{"part": "a", "marks": 1}, {"part": "b", "marks": 1}]}],
            "key": [{"q": "1", "part": "a", "idea": "Δ", "marks": 0.5}, {"q": "1", "part": "a", "idea": "nghiệm", "marks": 0.5},
                    {"q": "1", "part": "b", "idea": "Vi-ét", "marks": 0.5}, {"q": "1", "part": "b", "idea": "kết luận", "marks": 0.5}],
            "keySource": "official", "solutions": [{"q": "1", "part": "a", "solution": "x = 2, x = 3", "answer": "2; 3"}], "studentIds": ["s0"], "format": 2}
    st = {"id": "s0", "name": "An", "transcript": "Câu 1 a) x = 2 hoặc x = 3\nb) x1 + x2 = 5", "history": []}
    ws = {"profiles": [{"id": "p1", "name": "", "rules": [], "exemplars": [], "calib": {"n": 0, "mean": 0}}], "profileId": "p1", "tests": [{"id": "tS", "title": "T", "at": 1, "n": 1}]}
    pg.goto(url); pg.evaluate("localStorage.clear()")
    pg.evaluate("(m) => { localStorage.setItem('mockdb', JSON.stringify(m)); localStorage.setItem('mpt-lang', 'en'); localStorage.setItem('mpt-moved-to-account-u1', '1'); }",
                {A + "gw-ws": {"v": ws}, A + "gw-test-tS": {"v": test}, A + "gw-st-tS-s0": {"v": st}})
    pg.reload(); pg.wait_for_timeout(1500); pg.click('[data-page="grading"]'); pg.wait_for_timeout(1500)
    pg.click(".gw-class >> text=An"); pg.wait_for_timeout(600)
    pg.click("text=Grade again")
    total = None
    for _ in range(200):
        pg.wait_for_timeout(200)
        db = pg.evaluate("JSON.parse(localStorage.getItem('mockdb'))")
        r = (db.get(A + "gw-st-tS-s0", {}).get("v") or {}).get("result")
        if r and r.get("total") is not None and not pg.evaluate("[...document.querySelectorAll('.gw-student button')].some(b => /Grading/.test(b.textContent))"):
            total = r["total"]; break
    return total


def my_work(pg, url):
    pg.goto(url); pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-lang', 'en')"); pg.reload(); pg.wait_for_timeout(2000)
    pg.fill("#problem", "Giải phương trình $x^2 - 5x + 6 = 0$ (1 điểm) và tính tổng hai nghiệm (1 điểm)."); pg.click("#runBtn"); pg.wait_for_timeout(1500)
    if pg.is_visible("#previewGo"): pg.click("#previewGo")
    for _ in range(400):
        pg.wait_for_timeout(500)
        st = pg.evaluate("[...document.querySelectorAll('.qchip')].map(c=>c.className)")
        if st and all("st-done" in s or "st-error" in s for s in st): break
    pg.click("#tab-grade"); pg.wait_for_timeout(500)
    pg.fill("#gradeText", "x = 2 hoặc x = 3\nTổng hai nghiệm bằng 5")
    pg.fill("#gradeMax", "2"); pg.dispatch_event("#gradeMax", "change")
    t0 = time.time(); pg.click("#gradeRunBtn")
    for _ in range(400):
        pg.wait_for_timeout(100)
        if pg.query_selector(".grade-total"): break
    secs = time.time() - t0
    total = pg.inner_text(".grade-total") if pg.query_selector(".grade-total") else None
    return secs, total


if __name__ == "__main__":
    builds = [("new", sys.argv[1])] + ([("old", sys.argv[2])] if len(sys.argv) > 2 else [])
    out = {}
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
        for label, html in builds:
            url = page_for(html, "test-gradespeed-%s.html" % label)
            pg = b.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
            s1, c1, conc = gw_read(pg, url)
            gt = gw_grade(pg, url)
            s2, t2 = my_work(pg, url)
            out[label] = {"read 6 pages (s)": round(s1, 2), "page calls": c1, "max parallel calls": conc,
                          "Grading works total (expect 1.25)": gt, "Grade my work (s)": round(s2, 2), "Grade my work score (expect 1,25 / 2)": t2, "page errors": len(errs)}
            pg.close()
        b.close()
    labels = list(out)
    for k in out[labels[0]]:
        print(k.ljust(40) + "  ".join("%-12s" % str(out[l][k]) for l in labels))
    n = out["new"]
    ok = n["page errors"] == 0 and n["Grading works total (expect 1.25)"] == 1.25 and ("1.25" in str(n["Grade my work score (expect 1,25 / 2)"]) or "1,25" in str(n["Grade my work score (expect 1,25 / 2)"])) and n["page calls"] == 12
    if "old" in out:
        o = out["old"]
        ok = ok and n["read 6 pages (s)"] < o["read 6 pages (s)"] and n["Grade my work (s)"] < o["Grade my work (s)"]
    print("ALL PASS" if ok else "SOME FAILED")
