import json
from playwright.sync_api import sync_playwright
URL = "file:///home/claude/test-gw.html"
TEST = {"id": "tc", "title": "KT 15 phút", "text": "Câu 1 (2 điểm). a) Giải $\\sqrt{x+3}=x-3$ (1đ) b) … (1đ)\nCâu 2 (1 điểm). CM $a^2+b^2\\ge 2ab$.",
        "questions": [{"q": "1", "label": "Câu 1", "parts": [{"part": "a", "marks": 1}, {"part": "b", "marks": 1}]}, {"q": "2", "label": "Câu 2", "parts": [{"part": "", "marks": 1}]}],
        "key": [{"q": "1", "part": "a", "idea": "ĐK", "marks": 0.25}, {"q": "1", "part": "a", "idea": "Bình phương", "marks": 0.5}, {"q": "1", "part": "a", "idea": "x=6", "marks": 0.25},
                {"q": "1", "part": "b", "idea": "Δ'>0", "marks": 1}, {"q": "2", "part": "", "idea": "(a-b)^2>=0", "marks": 1}],
        "keySource": "official", "solutions": [{"q": "1", "part": "a", "answer": "x=6", "solution": "…", "check": "checked"}], "students": []}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(viewport={"width": 1100, "height": 1000}); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(URL); pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-lang','en')"); pg.reload(); pg.wait_for_timeout(2000)
    pg.click('[data-page="grading"]'); pg.wait_for_timeout(1200)
    pg.evaluate("""(T) => { window.confirm = () => true; const f = new File([JSON.stringify({kind:'grading-backup',version:1,profile:{rules:[],exemplars:[],calib:{n:0,mean:0}},tests:[T]})],'b.json');
      const inp = document.querySelector('#gwRestoreFile'); const dt = new DataTransfer(); dt.items.add(f); inp.files = dt.files; inp.dispatchEvent(new Event('change')); }""", TEST)
    pg.wait_for_timeout(1500)
    # the grading answer alternates: second grading gives 1a = 0.25 (differs by 0.5) and 2 = 0.75 (differs by 0.25: not flagged)
    pg.evaluate("""() => { const routes = window.__SCENARIO.routes; const i = routes.findIndex(r => r[0].startsWith("You grade a student's test paper")); const r = routes[i];
      const g1 = r[1]; const g = JSON.parse(g1.slice(7, -8)); const g2 = JSON.parse(JSON.stringify(g));
      g2.questions[0].parts[0].items.forEach(it => { it.awarded = it.idea === 'Kết luận' ? 0.25 : 0; }); g2.questions[0].parts[0].route = 'route of the second grading';
      g2.questions[1].parts[0].awarded = 0.75; const s2 = '<grade>' + JSON.stringify(g2) + '</grade>';
      let n = 0; const alt = [r[0]]; Object.defineProperty(alt, 1, { get: () => (n++ % 2 ? s2 : g1) }); routes[i] = alt; }""")
    pg.check("#gwDouble"); pg.wait_for_timeout(300)
    pg.fill("#gwStName", "An"); pg.fill("#gwStText", "Câu 1a. $x+3=(x-3)^2 \\Rightarrow x=1, x=6$.\nCâu 2. AM-GM: $a^2+b^2\\ge 2|ab|\\ge 2ab$.")
    pg.click("text=Add and grade")
    for i in range(120):
        pg.wait_for_timeout(500)
        if pg.query_selector(".gw-student .badge.ok"): break
    steps_calls = lambda: pg.evaluate("(n) => window.__calls.filter(c => (c.prompt||'').includes(n)).length", "This is a STUDENT'S OWN WORK")
    grade_calls = lambda: pg.evaluate("(n) => window.__calls.filter(c => (c.prompt||'').includes(n)).length", "You grade a student's test paper")
    print("1 grading calls:", grade_calls(), "| step-check calls:", steps_calls())
    print("  card:", pg.inner_text(".gw-student h3"), "|", [x.inner_text()[:110] for x in pg.query_selector_all(".gw-student > p.footnote")])
    print("  flags:", [x.inner_text().replace("\n", " ")[:120] for x in pg.query_selector_all(".gw-flag")])
    print("  class row:", pg.evaluate("[...document.querySelectorAll('.gw-class tr')].slice(1).map(r=>[...r.cells].map(c=>c.textContent).join(' | '))"))
    pg.click(".gw-flag >> text=Use 0.25"); pg.wait_for_timeout(500)
    print("2 after 'Use 0.25':", pg.inner_text(".gw-student h3"), "| flags left:", len(pg.query_selector_all(".gw-flag")), "| class:", pg.evaluate("[...document.querySelectorAll('.gw-class tr')].slice(1).map(r=>[...r.cells].map(c=>c.textContent).join(' | '))"))
    print("  test usage line:", [x.inner_text()[:130] for x in pg.query_selector_all(".gw-sec > p.footnote") if "usage" in x.inner_text()])
    pg.evaluate("document.querySelector('.gw-student details').open = true"); pg.click("text=Grade again"); pg.wait_for_timeout(300)
    for i in range(60):
        pg.wait_for_timeout(500)
        if pg.query_selector(".gw-student .badge.ok"): break
    print("3 grade again: step-check calls now", steps_calls(), "(same = cached) | grading calls", grade_calls())
    pg.evaluate("document.querySelector('.gw-student details').open = true"); pg.locator(".gw-student textarea").first.fill("Câu 1a. x = 6 only.\nCâu 2. (a-b)^2 >= 0.")
    pg.wait_for_timeout(900); pg.evaluate("document.querySelector('.gw-student details').open = true"); pg.click("text=Grade again")
    for i in range(60):
        pg.wait_for_timeout(500)
        if pg.query_selector(".gw-student .badge.ok") and not pg.query_selector(".gw-student .badge:not(.ok):not(.bad):not(.fixed)"): break
    pg.wait_for_timeout(500)
    print("  after editing the paper: step-check calls", steps_calls(), "(one more = rerun)")
    pg.uncheck("#gwDouble"); pg.evaluate("document.querySelector('.gw-student details').open = true"); pg.click("text=Grade again")
    for i in range(60):
        pg.wait_for_timeout(500)
        if pg.query_selector(".gw-student .badge.ok"): break
    pg.wait_for_timeout(500)
    print("4 double off: grading calls", grade_calls(), "| double note shown:", any("Double grading" in x.inner_text() for x in pg.query_selector_all(".gw-student > p.footnote")))
    pg.wait_for_timeout(1500); pg.reload(); pg.wait_for_timeout(2500); pg.click('[data-page="grading"]'); pg.wait_for_timeout(1500)
    print("5 after reload: usage", [x.inner_text()[:90] for x in pg.query_selector_all(".gw-student > p.footnote")], "| double switch:", pg.is_checked("#gwDouble"))
    pg.locator("#page-grading").screenshot(path="/tmp/gwc.png")
    print("errors:", errs); b.close()
