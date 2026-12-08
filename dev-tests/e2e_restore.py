"""After restoring #37/#38 on top of #39: the account merge, page images, profiles and the CSV picker work together."""
import json, base64
from playwright.sync_api import sync_playwright
URL = "file:///home/claude/test-gw.html"
PNG = "data:image/png;base64," + base64.b64encode(open("/home/claude/tests/e1.png", "rb").read()).decode()
A = "data/users/u1/lib/kv/"
acc_ws = {"profiles": [{"id": "p1", "name": "Lớp 10", "rules": [{"text": "Rule A: thiếu đơn vị trừ 0,25.", "source": "teacher"}], "exemplars": [], "calib": {"n": 0, "mean": 0}}],
          "profileId": "p1", "settings": {"csv": "en"}, "tests": []}
sts = [{"id": "s0", "name": "Nguyễn An", "transcript": "Câu 1: x = 6", "history": [], "pages": 1,
        "result": {"questions": [{"q": "1", "score": 1.5, "max": 2, "parts": []}], "total": 1.5, "max": 2}}]
test = {"id": "told", "title": "Kiểm tra có ảnh", "text": "Câu 1 (2 điểm)", "questions": [{"q": "1", "label": "Câu 1", "parts": [{"part": "", "marks": 2}]}],
        "key": [{"q": "1", "part": "", "idea": "x=6", "marks": 2}], "keySource": "official", "solutions": [], "students": sts}
loc_ws = {"profile": {"rules": [{"text": "Rule B: thiếu điều kiện trừ 0,25.", "source": "teacher"}], "exemplars": [], "calib": {"n": 0, "mean": 0}},
          "tests": [{"id": "told", "title": "Kiểm tra có ảnh", "at": 1, "n": 1}]}
ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    ctx = b.new_context(viewport={"width": 1200, "height": 1000}, accept_downloads=True); pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(URL); pg.evaluate("localStorage.clear()")
    seed = {"mockdb": {A + "gw-ws": {"v": acc_ws}, A + "gw-img-told-s0-0": {"v": PNG}}, "mpt:kv:gw-ws": loc_ws, "mpt:kv:gw-test-told": test}
    for k, v in seed.items(): pg.evaluate("([k,v]) => localStorage.setItem(k, JSON.stringify(v))", [k, v])
    pg.evaluate("localStorage.setItem('mpt-lang','en')"); pg.reload(); pg.wait_for_timeout(3000)
    # 1. moving browser data into an account that already has a grading workspace (this crashed on main)
    db = pg.evaluate("JSON.parse(localStorage.getItem('mockdb')||'{}')")
    ws = db.get(A + "gw-ws", {}).get("v", {})
    rules = [r["text"][:6] for P in ws.get("profiles", []) for r in P.get("rules", [])]
    check("account workspace merged without errors (rules: %s)" % rules, "Rule A" in rules and "Rule B" in rules and not errs)
    check("browser test moved into the account", (A + "gw-test-told") in db and any(t.get("id") == "told" for t in ws.get("tests", [])))
    check("CSV setting from the account kept through the merge", ws.get("settings", {}).get("csv") == "en")
    # 2. the grading page: profiles bar, page image, CSV picker
    pg.click('[data-page="grading"]'); pg.wait_for_timeout(2000)
    if not pg.query_selector(".gw-class"):
        pg.evaluate("() => { const o=[...document.querySelectorAll('select option')].find(o=>o.value==='told'); if(o){o.parentNode.value='told'; o.parentNode.dispatchEvent(new Event('change'));} }"); pg.wait_for_timeout(1500)
    check("profiles selector shown (#38)", pg.query_selector("#gwProfSel") is not None)
    pg.evaluate("() => { const d=document.querySelector('#gwTx-s0'); if (d && !d.open) d.querySelector('summary').click(); }"); pg.wait_for_timeout(1500)
    src = pg.evaluate("(() => { const i=document.querySelector('.gw-pages img'); return i ? i.src.slice(0,22) : ''; })()")
    check("original page shown beside the transcript (#37): " + src, src.startswith("data:image/png"))
    sel = pg.query_selector("#gwCsvStyle")
    check("CSV picker shown (#39), set to English", sel is not None and sel.input_value() == "en")
    with pg.expect_download() as dl: pg.click("text=Download marks (CSV)")
    csv = open(dl.value.path(), encoding="utf-8-sig", newline="").read()
    check("English CSV uses commas and 1.5: " + csv.strip().replace("\r\n", " // "), csv.splitlines()[1] == '"Nguyễn An",1.5,1.5,2')
    pg.select_option("#gwCsvStyle", "vi"); pg.wait_for_timeout(1200)
    with pg.expect_download() as dl: pg.click("text=Download marks (CSV)")
    csv = open(dl.value.path(), encoding="utf-8-sig", newline="").read()
    check("Vietnamese CSV uses ; and 1,5: " + csv.splitlines()[1], csv.splitlines()[1] == '"Nguyễn An";1,5;1,5;2' and csv.endswith("\r\n"))
    pg.reload(); pg.wait_for_timeout(2500); pg.click('[data-page="grading"]'); pg.wait_for_timeout(2000)
    sel = pg.query_selector("#gwCsvStyle")
    check("CSV choice remembered after reload", sel is not None and sel.input_value() == "vi")
    check("profiles still there after reload", pg.query_selector("#gwProfSel") is not None)
    check("no page errors " + str(errs), not errs)
    b.close()
print("ALL PASS" if ok else "SOME FAILED")
