import json
from playwright.sync_api import sync_playwright
URL = "file:///home/claude/test-gw.html"
OLD_WS = {"profile": {"rules": [{"text": "Thiếu điều kiện: trừ 0,25.", "source": "teacher"}, {"text": "Sai số học sau khi đúng phương pháp: trừ 0,25.", "source": "past grading"}], "exemplars": [{"q": "1", "awarded": 0.75, "max": 1}], "calib": {"n": 2, "mean": -0.25}},
          "tests": [{"id": "tk", "title": "KT cũ", "at": 1, "n": 1}]}
TEST = {"id": "tk", "title": "KT cũ", "text": "Câu 1 (2 điểm) a) … b) …", "questions": [{"q": "1", "label": "Câu 1", "parts": [{"part": "a", "marks": 1}, {"part": "b", "marks": 1}]}],
        "key": [{"q": "1", "part": "a", "idea": "Điều kiện $x\\ge3$", "marks": 0.25}, {"q": "1", "part": "a", "idea": "Bình phương", "marks": 0.5}, {"q": "1", "part": "a", "idea": "Kết luận", "marks": 0.25},
                {"q": "1", "part": "b", "idea": "Δ' > 0", "marks": 0.5}, {"q": "9", "part": "", "idea": "misread item", "marks": 0.25}],
        "keySource": "official", "solutions": [], "students": [{"id": "s1", "name": "An", "transcript": "x", "at": 1000, "result": {"questions": [], "total": 1, "max": 2}}]}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(viewport={"width": 1100, "height": 1000}); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(URL); pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-lang','vi')")
    # a workspace saved before profiles existed (old format, in the account)
    pg.evaluate("""([ws, t]) => { const db = {}; db['data/users/u1/lib/kv/gw-ws'] = { v: ws }; db['data/users/u1/lib/kv/gw-test-tk'] = { v: t }; localStorage.setItem('mockdb', JSON.stringify(db)); }""", [OLD_WS, TEST])
    pg.reload(); pg.wait_for_timeout(2500); pg.click('[data-page="grading"]'); pg.wait_for_timeout(1500)
    pg.evaluate("window.confirm = () => true")
    print("1 old workspace -> profile:", pg.eval_on_selector("#gwProfSel", "s => [...s.options].map(o => o.textContent)"), "| rules kept:", len(pg.query_selector_all(".gw-rules li")))
    # rename it, make a second profile
    pg.fill("#gwProfName", "Lớp 10 – kiểm tra 15 phút"); pg.wait_for_timeout(300)
    pg.click("text=+ Cách chấm mới"); pg.wait_for_timeout(400)
    pg.fill("#gwProfName", "Lớp 9 – kiểm tra 1 tiết"); pg.wait_for_timeout(300)
    print("2 profiles:", pg.eval_on_selector("#gwProfSel", "s => [...s.options].map(o => o.textContent)"), "| new one has rules:", len(pg.query_selector_all(".gw-rules li")))
    # the test picks a profile; its grading prompt then uses that profile's rules
    print("  test uses:", pg.eval_on_selector("#gwTestProf", "s => s.options[s.selectedIndex].textContent"))
    # back to the first profile: edit a rule in place
    pg.select_option("#gwProfSel", index=0); pg.wait_for_timeout(400)
    pg.evaluate("document.querySelector('.gw-sec details.fold').open = true")
    pg.locator(".gw-rules li").first.locator("button[aria-label='Sửa quy tắc']").click(); pg.wait_for_timeout(300)
    pg.fill("#gwRuleEdit", "Thiếu điều kiện xác định: trừ 0,25 (cả khi đáp số đúng)."); pg.press("#gwRuleEdit", "Enter"); pg.wait_for_timeout(400)
    print("3 edited rule:", pg.inner_text(".gw-rules li").replace("\n", " ")[:120])
    # marking items: open the editor
    pg.evaluate("document.querySelector('#gwKeyEd').open = true"); pg.wait_for_timeout(200)
    heads = lambda: pg.evaluate("[...document.querySelectorAll('.gw-khead')].map(h => h.textContent)")
    print("4 key groups:", heads(), "| badge:", pg.inner_text("#gwKeyEd summary"))
    # fix part b: add an item worth 0,5; move the misread item to part a? delete it instead
    pg.locator(".gw-kgroup", has_text="Câu 1 b)").locator("text=+ Thêm ý").click(); pg.wait_for_timeout(300)
    n = pg.evaluate("document.querySelectorAll('.gw-krow').length")
    new_idx = 5
    pg.fill("#gwK%di" % new_idx, "Tổng $S>0$, tích $P>0$"); pg.fill("#gwK%dm" % new_idx, "0,5"); pg.wait_for_timeout(300)
    pg.fill("#gwK0m", "abc"); pg.wait_for_timeout(200)
    print("5 invalid mark flagged:", pg.evaluate("document.querySelector('#gwK0m').classList.contains('invalid')"))
    pg.fill("#gwK0m", "0,25"); pg.wait_for_timeout(200)
    pg.locator(".gw-kgroup", has_text="Ý chưa gắn").locator("button[aria-label='Xóa ý này']").click(); pg.wait_for_timeout(400)
    print("6 after add + delete:", heads(), "| summary:", pg.inner_text("#gwKeyEd summary"))
    print("  stale warning:", pg.inner_text("#gwKeyEd .coach-err")[:110] if pg.query_selector("#gwKeyEd .coach-err") else None)
    # the ids shift after deleting: the boxes must still show the right items
    print("  boxes match data:", pg.evaluate("[0,1,2,3,4].map(i => (document.querySelector('#gwK'+i+'i')||{}).value)"))
    # make part a not add up, check the warning
    pg.fill("#gwK1m", "0,75"); pg.wait_for_timeout(300)
    print("7 mismatch:", [h for h in heads() if "chưa khớp" in h])
    pg.fill("#gwK1m", "0,5"); pg.wait_for_timeout(300)
    # backup has both profiles; reload keeps everything
    pg.wait_for_timeout(1500); pg.reload(); pg.wait_for_timeout(2500); pg.click('[data-page="grading"]'); pg.wait_for_timeout(1500)
    print("8 after reload: profiles", pg.eval_on_selector("#gwProfSel", "s => [...s.options].map(o => o.textContent)"), "| test uses", pg.eval_on_selector("#gwTestProf", "s => s.options[s.selectedIndex].textContent"))
    pg.evaluate("document.querySelector('#gwKeyEd').open = true")
    print("  items:", pg.evaluate("[...document.querySelectorAll('.gw-krow')].map(r => r.querySelector('.gw-kmark').value + ' ' + r.querySelector('.gw-kidea').value)"))
    pg.evaluate("document.querySelector('.gw-sec details.fold').open = true")
    print("  first rule:", pg.inner_text(".gw-rules li")[:60])
    # grading prompt uses the test's profile rules: switch the test to the empty profile and grade
    pg.select_option("#gwTestProf", index=1); pg.wait_for_timeout(400)
    pg.fill("#gwStName", "Bình"); pg.fill("#gwStText", "Câu 1a. x = 6"); pg.click("text=Thêm và chấm")
    for i in range(80):
        pg.wait_for_timeout(500)
        gp = pg.evaluate("(n) => window.__calls.filter(c => (c.prompt||'').includes(n)).map(c => c.prompt)", "You grade a student's test paper")
        if gp: break
    print("9 grading with the empty profile: old rule in prompt?", "Thiếu điều kiện xác định" in gp[-1], "| edited items in prompt:", "Tổng $S>0$" in gp[-1] and "misread item" not in gp[-1])
    with pg.expect_download() as dl: pg.click("text=Sao lưu (JSON)")
    bk = json.load(open(dl.value.path(), encoding="utf-8"))
    print("10 backup: version", bk["version"], "| profiles", [x["name"] for x in bk["profiles"]], "| test profileId set:", bool(bk["tests"][0].get("profileId")))
    pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(400)
    print("11 phone width:", pg.evaluate("document.documentElement.scrollWidth"))
    pg.set_viewport_size({"width": 1100, "height": 1000}); pg.evaluate("document.querySelector('#gwKeyEd').open = true; document.querySelector('#gwKeyEd').scrollIntoView()"); pg.wait_for_timeout(300)
    pg.locator("#gwKeyEd").screenshot(path="/tmp/key_editor.png")
    pg.locator(".gw-sec").first.screenshot(path="/tmp/profiles.png")
    print("errors:", errs); b.close()
