"""#21: a slow or failing account must never open the grading page empty and save that over the saved work.
Page: test-gw.html (dev-tests/rebuild_tests.py test-gw.html). Uses the mock database's test hooks
(localStorage mockdb-delay-ms / mockdb-fail, see harness.js.html)."""
import json
from playwright.sync_api import sync_playwright
URL = "file:///home/claude/test-gw.html"
A = "data/users/u1/lib/kv/"
WS = {"profiles": [{"id": "p1", "name": "", "rules": [{"text": "Rule kept: thiếu đơn vị trừ 0,25.", "source": "teacher"}], "exemplars": [], "calib": {"n": 0, "mean": 0}}],
      "profileId": "p1", "tests": [{"id": "tA", "title": "Kiểm tra giữ lại", "at": 1, "n": 0}]}
TEST = {"id": "tA", "title": "Kiểm tra giữ lại", "text": "Câu 1 (2 điểm)", "questions": [{"q": "1", "label": "Câu 1", "parts": [{"part": "", "marks": 2}]}],
        "key": [], "keySource": "official", "solutions": [], "studentIds": [], "format": 2}
ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label)
def saved_ws(pg):
    db = pg.evaluate("JSON.parse(localStorage.getItem('mockdb') || '{}')")
    return (db.get(A + "gw-ws") or {}).get("v") or {}
def seed(pg, extra):
    pg.goto(URL); pg.evaluate("localStorage.clear()")
    pg.evaluate("(m) => { localStorage.setItem('mockdb', JSON.stringify(m)); localStorage.setItem('mpt-lang', 'en'); localStorage.setItem('mpt-moved-to-account-u1', '1'); }",
                {A + "gw-ws": {"v": WS}, A + "gw-test-tA": {"v": TEST}})
    for k, v in extra.items(): pg.evaluate("([k, v]) => localStorage.setItem(k, v)", [k, v])
    pg.reload()
def text(pg): return pg.evaluate("(document.querySelector('#gwRoot') || {}).textContent || ''")

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    # 1. every read takes 9 s: storage is ready only after the old 8-second limit
    seed(pg, {"mockdb-delay-ms": "9000"})
    pg.wait_for_timeout(300); pg.click('[data-page="grading"]')
    pg.wait_for_timeout(8800)
    t = text(pg)
    check("slow: still opening after 8 s, not an empty page: " + t[:60], "Still opening" in t and "Kiểm tra giữ lại" not in t)
    pg.evaluate("document.querySelectorAll('#gwRoot select, #gwRoot input').forEach((x) => x.dispatchEvent(new Event('change')))")
    for _ in range(60):
        if "Kiểm tra giữ lại" in text(pg): break
        pg.wait_for_timeout(500)
    check("slow: the saved test appears once storage is ready", "Kiểm tra giữ lại" in text(pg))
    ws = saved_ws(pg)
    check("slow: saved workspace untouched (test and rule still there)", ws.get("tests") and ws["profiles"][0]["rules"])
    # 2. the workspace read fails: Retry, nothing changed; then the read works again
    seed(pg, {"mockdb-fail": "gw-ws"})
    pg.wait_for_timeout(1500); pg.click('[data-page="grading"]'); pg.wait_for_timeout(2000)
    t = text(pg)
    check("fail: 'Couldn't open' with Retry, not an empty page: " + t[:70], "Couldn't open" in t and pg.query_selector("#gwRoot >> text=Retry") is not None)
    ws = saved_ws(pg)
    check("fail: saved workspace untouched", ws.get("tests") and ws["profiles"][0]["rules"])
    pg.evaluate("localStorage.removeItem('mockdb-fail')"); pg.click("#gwRoot >> text=Retry"); pg.wait_for_timeout(2000)
    check("fail: Retry opens the saved test", "Kiểm tra giữ lại" in text(pg))
    check("no page errors " + str(errs[:2]), not errs)
    b.close()
print("ALL PASS" if ok else "SOME FAILED")
