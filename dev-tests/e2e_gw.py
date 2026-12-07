from playwright.sync_api import sync_playwright
T = "/home/claude/tests/"
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox","--allow-file-access-from-files"])
    ctx = b.new_context(viewport={"width": 1100, "height": 1000}, accept_downloads=True)
    pg = ctx.new_page()
    errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("file:///home/claude/test-gw.html"); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_timeout(2000)
    pg.click("#settingsToggle"); pg.select_option("#lang", "vi"); pg.click("#settingsToggle")
    pg.click('[data-page="grading"]'); pg.wait_for_timeout(800)
    def wait_idle(sel_text=None, t=120):
        for i in range(t * 2):
            pg.wait_for_timeout(500)
            busy = pg.evaluate("[...document.querySelectorAll('#gwRoot button')].some(b=>/Đang|…/.test(b.textContent) && b.disabled)")
            if not busy: return True
        return False
    # 1. learning beforehand
    pg.set_input_files("#gwGradedFiles", T + "gw_graded.png"); pg.wait_for_timeout(800)
    pg.fill("#gwNotes", "Trình bày thiếu kết luận: trừ 0,25.")
    pg.click("text=Học từ bài này"); wait_idle()
    print("learned:", pg.inner_text(".gw-sec details summary"))
    # 2. test + key + solve
    pg.set_input_files("#gwTestFiles", T + "gw_test.png"); pg.wait_for_timeout(800)
    pg.click("text=Đọc đề"); wait_idle()
    print("parts:", pg.evaluate("[...document.querySelectorAll('.gw-q tr')].map(r=>r.cells[0].textContent + '=' + r.cells[1].querySelector('input').value)"))
    pg.set_input_files("#gwKeyFiles", T + "gw_key.png"); pg.wait_for_timeout(800)
    pg.click("text=Đọc đáp án"); wait_idle()
    pg.click("text=Giải nhanh đề"); wait_idle()
    print("note:", pg.inner_text(".gw-sec .coach-status") if pg.query_selector(".gw-sec .coach-status") else None)
    print("key/solution summaries:", pg.evaluate("[...document.querySelectorAll('.gw-sec details summary')].map(x=>x.textContent)"))
    # 3. a student
    pg.fill("#gwStName", "Nguyễn An"); pg.set_input_files("#gwStFiles", T + "gw_student.png"); pg.wait_for_timeout(800)
    pg.click("text=Thêm và chấm")
    for i in range(160):
        pg.wait_for_timeout(500)
        if pg.query_selector(".gw-concl"): break
    print("class row:", pg.evaluate("[...document.querySelectorAll('.gw-class tr')].slice(1).map(r=>[...r.cells].map(c=>c.textContent).join(' | '))"))
    print("report:", pg.inner_text(".gw-student h3"), "| badges:", pg.evaluate("[...document.querySelectorAll('.gw-part .badge')].map(x=>x.textContent)"))
    print("engine rows:", pg.evaluate("[...document.querySelectorAll('.gw-student details')].map(d=>d.querySelector('summary').textContent)"))
    gp = pg.evaluate("(window.__calls.find(c=>(c.prompt||'').includes(\"You grade a student's test paper\"))||{}).prompt||''")
    print("grade prompt has: rules", "GRADING RULES" in gp, "| examples", "PAST JUDGEMENTS" in gp, "| engine", "ENGINE CHECK" in gp, "| official items", "OFFICIAL MARKING ITEMS" in gp)
    ocr = [c for c in pg.evaluate("window.__calls.map(c=>[(c.prompt||'').slice(0,40), c.model, c.effort, c.images])") if c[3]]
    print("reading calls with images:", len(ocr), ocr[:2])
    # 4. feedback
    pg.locator(".gw-feedback textarea").fill("Câu 2 chưa chỉ rõ dấu bằng, chỉ cho 0,75.")
    pg.click("text=Chấm lại theo góp ý")
    for i in range(80):
        pg.wait_for_timeout(500)
        if "→" in (pg.inner_text(".gw-feedback") or "") and "Đã chấm" in pg.inner_text(".gw-student .geo-head"): break
    print("after feedback:", pg.inner_text(".gw-student h3"), "|", pg.inner_text(".gw-feedback p.footnote"))
    print("rules now:", pg.inner_text(".gw-sec details summary"))
    # 5. export
    with pg.expect_download() as dl: pg.click("text=Tải bảng điểm (CSV)")
    path = dl.value.path(); print("csv:", open(path, encoding="utf-8-sig").read().strip().replace("\n", " // "))
    # 6. persistence
    pg.wait_for_timeout(2500); pg.reload(); pg.wait_for_timeout(2000); pg.click('[data-page="grading"]'); pg.wait_for_timeout(1500)
    print("after reload:", pg.evaluate("[...document.querySelectorAll('.gw-class tr')].slice(1).map(r=>[...r.cells].map(c=>c.textContent).join(' | '))"), "| rules:", pg.inner_text(".gw-sec details summary"))
    pg.locator("#page-grading").screenshot(path="/tmp/gw.png")
    print("errors:", errs)
    b.close()
