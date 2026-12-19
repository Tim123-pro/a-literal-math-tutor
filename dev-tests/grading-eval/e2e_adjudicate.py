"""Double grading with an adjudicator, and the "a teacher should check" flag (grading audit finding 2), mocked Claude.

  python3 e2e_adjudicate.py NEW.html [OLD.html]

Grading works, a 2-part test, double grading on. The two gradings agree on b) and differ on a) (1 vs 0.25); the paper's
L3 has a doubtful reading [2|3] on which the second grading takes marks off. Cases:
  agree      both gradings identical            → no adjudicator call (calls as before)
  second     the adjudicator picks the second   → a) 0.25, ⚖ box, total 0.75, "check" flag for the doubtful line
  unsure     the adjudicator is unsure          → a) stays ⚑ for the teacher, with its reason
  single     double grading off                 → one grading call, no adjudicator
Grade my work: a lost item on a line with [?] shows "Worth asking a teacher to check".
Latencies: grading 1 s, adjudicator 1 s (real ones / 20). OLD (optional) runs the same cases for before/after.
"""
import os, sys, time, json
sys.path.insert(0, "/home/claude/tests"); import build
from playwright.sync_api import sync_playwright

G_FULL = '{"questions":[{"q":"1","parts":[{"part":"a","max":1,"awarded":1,"basis":"official","items":[{"idea":"Δ","max":0.5,"awarded":0.5,"where":"L2"},{"idea":"nghiệm","max":0.5,"awarded":0.5,"where":"L3"}],"route":"Δ rồi nghiệm","reaches_goal":true,"mistakes":[],"corrected":""},{"part":"b","max":1,"awarded":0.5,"basis":"official","items":[{"idea":"Vi-ét","max":0.5,"awarded":0.5,"where":"L4"},{"idea":"kết luận","max":0.5,"awarded":0,"where":"L4"}],"route":"","reaches_goal":true,"mistakes":[],"corrected":""}],"conclusion":{"correct_throughout":false,"missed":"","points_note":""}}],"overall":"ok","addressed_to_grader":[]}'
G_LOW = G_FULL.replace('"awarded":1,"basis"', '"awarded":0.25,"basis"').replace('"idea":"Δ","max":0.5,"awarded":0.5', '"idea":"Δ","max":0.5,"awarded":0.25').replace('"idea":"nghiệm","max":0.5,"awarded":0.5', '"idea":"nghiệm","max":0.5,"awarded":0').replace('"route":"Δ rồi nghiệm"', '"route":"thiếu một nghiệm"')
ADJ = {"second": '<adjudicate>{"parts":[{"q":"1","part":"a","pick":"second","why":"L3 chỉ ghi một nghiệm."}]}</adjudicate>',
       "unsure": '<adjudicate>{"parts":[{"q":"1","part":"a","pick":"unsure","why":"L3 đọc chưa chắc: [2|3]."}]}</adjudicate>'}


def scenario(case):
    second = G_FULL if case == "agree" else G_LOW
    return """{"routes":[
 ["STUDENT'S OWN WORK", '<steps>[{"part":"a","say":"x = 2","check":"none","line":3}]</steps>'],
 ["strict, fair examiner grading", () => new Promise((r) => setTimeout(() => r('<grade>{"parts":[{"part":"a","max":1,"score":0.5,"items":[{"id":"a1","max":0.5,"awarded":0.5,"where":"L2"},{"id":"a2","max":0.5,"awarded":0,"where":"L1"}],"direction":"right","method":"ok"},{"part":"b","max":1,"score":1,"items":[{"id":"b1","max":1,"awarded":1,"where":"L2"}],"direction":"right","method":"ok"}],"errors":[],"wordy":[],"summary":"ok"}</grade>'), 1000))],
 ["official-style MARK SCHEME", '<rubric>{"total":2,"parts":[{"part":"a","marks":1,"items":[{"id":"a1","idea":"Δ","marks":0.5},{"id":"a2","idea":"nghiệm","marks":0.5}]},{"part":"b","marks":1,"items":[{"id":"b1","idea":"tổng","marks":1}]}]}</rubric>'],
 ["You adjudicate between two independent gradings", () => new Promise((r) => setTimeout(() => r(%s), 1000))],
 ["You grade a student's test paper", () => { window.__g = (window.__g || 0) + 1; const t = window.__g %% 2 ? %s : %s; return new Promise((r) => setTimeout(() => r("<grade>" + t + "</grade>"), 1000)); }]
]}""" % (json.dumps(ADJ.get(case, ADJ["second"])), json.dumps(G_FULL), json.dumps(second))


A = "data/users/u1/lib/kv/"


def page_for(html, name, case):
    keep = build.page
    try:
        build.page = open(html, encoding="utf8").read()
        build.build(name, scenario(case))
    finally:
        build.page = keep
    return "file:///home/claude/" + name


def gw(pg, url, double, switch=True):
    test = {"id": "tS", "title": "T", "text": "Câu 1. a) Giải $x^2 - 5x + 6 = 0$. b) Tính tổng hai nghiệm.", "questions": [{"q": "1", "label": "Câu 1", "parts": [{"part": "a", "marks": 1}, {"part": "b", "marks": 1}]}],
            "key": [{"q": "1", "part": "a", "idea": "Δ", "marks": 0.5}, {"q": "1", "part": "a", "idea": "nghiệm", "marks": 0.5},
                    {"q": "1", "part": "b", "idea": "Vi-ét", "marks": 0.5}, {"q": "1", "part": "b", "idea": "kết luận", "marks": 0.5}],
            "keySource": "official", "solutions": [{"q": "1", "part": "a", "solution": "x = 2, x = 3", "answer": "2; 3"}], "studentIds": ["s0"], "format": 2}
    st = {"id": "s0", "name": "An", "transcript": "Câu 1 a) $x^2 - 5x + 6 = 0$\nΔ = 1\nx = [2|3]\nb) x1 + x2 = 5", "history": []}
    ws = {"profiles": [{"id": "p1", "name": "", "rules": [], "exemplars": [], "calib": {"n": 0, "mean": 0}}], "profileId": "p1", "tests": [{"id": "tS", "title": "T", "at": 1, "n": 1}], "settings": {"double": double}}
    pg.goto(url); pg.evaluate("localStorage.clear()")
    pg.evaluate("(m) => { localStorage.setItem('mockdb', JSON.stringify(m)); localStorage.setItem('mpt-lang', 'en'); localStorage.setItem('mpt-moved-to-account-u1', '1'); }",
                {A + "gw-ws": {"v": ws}, A + "gw-test-tS": {"v": test}, A + "gw-st-tS-s0": {"v": st}})
    pg.reload(); pg.wait_for_timeout(1500); pg.click('[data-page="grading"]'); pg.wait_for_timeout(1500)
    pg.click(".gw-class >> text=An"); pg.wait_for_timeout(600)
    n0 = pg.evaluate("window.__calls.length")
    t0 = time.time(); pg.click("text=Grade again")
    first = None
    for _ in range(300):
        pg.wait_for_timeout(100)
        if first is None and pg.query_selector(".gw-student .gw-qres"): first = time.time() - t0
        if not pg.evaluate("[...document.querySelectorAll('.gw-student button')].some(b => /Grading|Adjudicating|checking/.test(b.textContent) && b.disabled) || [...document.querySelectorAll('.gw-student .badge')].some(b => /Grading|Adjudicating|checking/.test(b.textContent))"):
            break
    done = time.time() - t0
    pg.wait_for_timeout(800)
    calls = pg.evaluate("(n) => window.__calls.slice(n).map(c => c.route || c.kind)", n0)
    out = {
        "seconds to marks": round(first or done, 2), "seconds to done": round(done, 2),
        "grading calls": sum(1 for c in calls if c == "You grade a student's test paper"),
        "adjudicator calls": sum(1 for c in calls if c == "You adjudicate between two independent gradings"),
        "title": pg.inner_text(".gw-student h3"),
        "⚑ boxes": pg.evaluate("document.querySelectorAll('.gw-student .gw-flag:not(.gw-review):not(.gw-addressed)').length"),
        "⚖ boxes": pg.evaluate("document.querySelectorAll('.gw-student .gw-adj').length"),
        "review": pg.evaluate("[...document.querySelectorAll('.gw-student .gw-review li')].map(x => x.textContent)"),
        "class badges": pg.evaluate("[...document.querySelectorAll('.gw-class .badge')].filter(b => !b.hidden).map(b => b.textContent)"),
        "double line": pg.evaluate("([...document.querySelectorAll('.gw-student p.footnote')].find(p => /Double grading/.test(p.textContent)) || {}).textContent || ''"),
    }
    if out["⚖ boxes"] and switch:   # the teacher can still switch to the other grading
        pg.click(".gw-adj >> text=Use 1"); pg.wait_for_timeout(600)
        out["after Use 1"] = pg.inner_text(".gw-student h3")
    return out


def my_work(pg, url):
    pg.goto(url); pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-lang', 'en')"); pg.reload(); pg.wait_for_timeout(2000)
    pg.fill("#problem", "Giải phương trình $x^2 - 7x + 12 = 0$ (1 điểm) và tính tổng hai nghiệm (1 điểm)."); pg.click("#runBtn"); pg.wait_for_timeout(1500)
    if pg.is_visible("#previewGo"): pg.click("#previewGo")
    for _ in range(400):
        pg.wait_for_timeout(500)
        st = pg.evaluate("[...document.querySelectorAll('.qchip')].map(c=>c.className)")
        if st and all("st-done" in s or "st-error" in s for s in st): break
    pg.click("#tab-grade"); pg.wait_for_timeout(500)
    pg.fill("#gradeText", "x = 3 hoặc x = [?]\nTổng hai nghiệm bằng 7")
    pg.fill("#gradeMax", "2"); pg.dispatch_event("#gradeMax", "change")
    pg.click("#gradeRunBtn")
    for _ in range(400):
        pg.wait_for_timeout(100)
        if pg.query_selector(".grade-total"): break
    return pg.evaluate("[...document.querySelectorAll('.grade-review li')].map(x => x.textContent)")


if __name__ == "__main__":
    builds = [("new", sys.argv[1])] + ([("old", sys.argv[2])] if len(sys.argv) > 2 else [])
    res = {}
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
        for label, html in builds:
            for case in ("agree", "second", "unsure", "single"):
                url = page_for(html, "test-adj-%s-%s.html" % (label, case), case)
                pg = b.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
                r = gw(pg, url, case != "single")
                if case == "second": r["Grade my work review"] = my_work(pg, url)
                r["page errors"] = errs
                res[(label, case)] = r
                pg.close()
        b.close()
    for k, r in res.items():
        print("==", *k)
        for kk, v in r.items(): print("  %-22s %s" % (kk, v))
    n = lambda c: res[("new", c)]
    ok = all(not r["page errors"] for (l, c), r in res.items() if l == "new")
    ok &= n("agree")["adjudicator calls"] == 0 and n("agree")["grading calls"] == 2 and "1.5/2" in n("agree")["title"] and not n("agree")["review"]
    ok &= n("single")["adjudicator calls"] == 0 and n("single")["grading calls"] == 1 and not n("single")["review"]
    s = n("second")
    ok &= s["adjudicator calls"] == 1 and "0.75/2" in s["title"] and s["⚖ boxes"] == 1 and s["⚑ boxes"] == 0 and any("L3" in x for x in s["review"]) and "1.5/2" in s.get("after Use 1", "")
    ok &= any("⚠" in x for x in s["class badges"]) and "adjudicator chose" in s["double line"]
    ok &= any("[?]" in x or "L1" in x for x in s["Grade my work review"])
    u = n("unsure")
    ok &= u["adjudicator calls"] == 1 and u["⚑ boxes"] == 1 and "1.5/2" in u["title"] and any("unsure" in x for x in u["review"]) and any("⚑" in x for x in u["class badges"])
    if ("old", "agree") in res:
        for c in ("agree", "single"):
            ok &= n(c)["seconds to done"] <= res[("old", c)]["seconds to done"] + 0.5
            ok &= n(c)["grading calls"] == res[("old", c)]["grading calls"]
    print("ALL PASS" if ok else "SOME FAILED")
