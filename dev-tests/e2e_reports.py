import json, base64
from playwright.sync_api import sync_playwright
URL = "file:///home/claude/test-gw.html"
def student(i, flag=False):
    pa = {"part": "a", "max": 1, "awarded": 0.75, "basis": "official",
          "items": [{"idea": "Điều kiện $x\\ge 3$", "max": 0.25, "awarded": 0, "where": "L1", "comment": "Thiếu điều kiện nên nhận cả $x=1$."},
                    {"idea": "Bình phương: $x^2-7x+6=0$", "max": 0.5, "awarded": 0.5, "where": "L1", "comment": "Đúng."},
                    {"idea": "Kết luận $x=6$", "max": 0.25, "awarded": 0.25, "where": "L2", "comment": "Có $x=6$."}],
          "route": "", "reaches_goal": False, "mistakes": [{"where": "L2", "kind": "missing case", "what": "Không loại $x=1$: thay vào thấy $\\sqrt{4}=2\\ne -2$."}],
          "corrected": "Điều kiện $x\\ge 3$. Bình phương: $x+3=(x-3)^2 \\Leftrightarrow x^2-7x+6=0 \\Leftrightarrow x\\in\\{1;6\\}$. Đối chiếu điều kiện: **$x=6$**."}
    if flag: pa["flag"] = True; pa["second"] = {"awarded": 0.25, "basis": "official", "items": [], "route": "second route", "reaches_goal": False, "mistakes": [], "corrected": ""}
    q2 = {"part": "", "max": 1, "awarded": 1, "basis": "judgement", "items": [], "route": "Dùng AM-GM cho $a^2, b^2$ thay vì $(a-b)^2\\ge 0$.", "reaches_goal": True, "mistakes": [], "corrected": ""}
    res = {"questions": [{"q": "1", "parts": [pa, {"part": "b", "max": 1, "awarded": 0, "basis": "official", "items": [], "route": "", "reaches_goal": False, "mistakes": [], "corrected": ""}], "score": 0.75, "max": 2,
                          "conclusion": {"correct_throughout": False, "missed": "điều kiện xác định trước khi bình phương", "points_note": "Mất 0,25 điều kiện; câu b chưa làm."}},
                         {"q": "2", "parts": [q2], "score": 1, "max": 1, "conclusion": {"correct_throughout": True, "missed": "", "points_note": "Cách khác hợp lệ, đủ điểm."}}],
           "overall": "Nắm phương pháp, cần nhớ **điều kiện xác định**.", "total": 1.75, "max": 3, "double": {"flagged": 1 if flag else 0}}
    return {"id": "s%d" % i, "name": ["Nguyễn Minh An", "Trần Bảo Châu", "Lê Đức Huy"][i], "transcript": "Câu 1a. $x+3=(x-3)^2 \\Rightarrow x=1, x=6$\nVậy $x\\in\\{1;6\\}$.\nCâu 2. Theo AM-GM $a^2+b^2\\ge 2|ab|\\ge 2ab$.",
            "at": 1765100000000, "result": res, "history": [{"at": 1, "feedback": "Câu 2 đủ điểm", "before": 1.5, "after": 1.75}] if i == 0 else [],
            "steps": [{"line": "1", "say": "$x=1$ là nghiệm", "status": "false", "note": "counterexample found"}, {"line": "3", "say": "$a^2+b^2\\ge 2|ab|$", "status": "proven", "note": "checked exactly"}],
            "usage": {"calls": 3, "tin": 3000, "tout": 900}}
TEST = {"id": "tr", "title": "Kiểm tra 15 phút — Đại số 10", "text": "Câu 1 (2 điểm) … Câu 2 (1 điểm) …",
        "questions": [{"q": "1", "label": "Câu 1", "parts": [{"part": "a", "marks": 1}, {"part": "b", "marks": 1}]}, {"q": "2", "label": "Câu 2", "parts": [{"part": "", "marks": 1}]}],
        "key": [{"q": "1", "part": "a", "idea": "x", "marks": 1}, {"q": "1", "part": "b", "idea": "y", "marks": 1}, {"q": "2", "part": "", "idea": "z", "marks": 1}], "keySource": "official", "solutions": [],
        "students": [student(0, flag=True), student(1), student(2)]}
SPY = """Object.defineProperty(window, 'html2canvas', { configurable: true, set(v) { this.__h2c = v; }, get() { const f = this.__h2c; return f && (async (node, opts) => {
  const c = await f(node, opts); (window.__pages = window.__pages || []).push({ text: node.innerText, png: c.toDataURL('image/png') }); return c; }); } });"""
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    ctx = b.new_context(viewport={"width": 1100, "height": 1000}, accept_downloads=True); ctx.add_init_script(SPY)
    pg = ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(URL); pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-lang','vi')"); pg.reload(); pg.wait_for_timeout(2500)
    pg.click('[data-page="grading"]'); pg.wait_for_timeout(1200)
    pg.evaluate("""(T) => { window.__confirms = []; window.confirm = (m) => { window.__confirms.push(m); return true; }; const f = new File([JSON.stringify({kind:'grading-backup',version:1,profile:{rules:[],exemplars:[],calib:{n:0,mean:0}},tests:[T]})],'b.json');
      const inp = document.querySelector('#gwRestoreFile'); const dt = new DataTransfer(); dt.items.add(f); inp.files = dt.files; inp.dispatchEvent(new Event('change')); }""", TEST)
    pg.wait_for_timeout(2000)
    # open An's card, write the teacher's comment, make one report (default contents)
    pg.click(".gw-class >> text=Nguyễn Minh An"); pg.wait_for_timeout(400)
    pg.fill("#gwNote-s0", "Em nắm phương pháp tốt, cần cẩn thận điều kiện xác định."); pg.wait_for_timeout(900)
    pg.evaluate("window.__confirms = []; window.__pages = []")
    with pg.expect_download(timeout=90000) as dl: pg.click(".gw-student >> text=Phiếu nhận xét (PDF)")
    d = dl.value; rep = pg.evaluate("window.__lastReport"); pages = pg.evaluate("window.__pages")
    print("1 one report:", d.suggested_filename, "| pages", rep["pages"], "| flag warning asked:", len(pg.evaluate("window.__confirms")))
    txt = "\n".join(x["text"] for x in pages)
    for want in ["PHIẾU NHẬN XÉT BÀI LÀM", "Nguyễn Minh An", "Lời phê", "cẩn thận điều kiện", "Câu 1", "Kết luận", "Bản sửa theo đúng hướng làm của em", "Giáo viên chấm"]:
        print("   has", repr(want), want in txt)
    print("   hidden by default -> line refs:", "(L1)" in txt, "| engine:", "KIỂM TRA TỪNG" in txt, "| teacher notes:", "GHI CHÚ CHO GIÁO VIÊN" in txt, "| transcript:", "BÀI LÀM CỦA EM" in txt)
    for i, x in enumerate(pages[:2]): open("/tmp/rp_page%d.png" % (i + 1), "wb").write(base64.b64decode(x["png"].split(",")[1]))
    # turn everything on, make the class PDF
    pg.click(".gw-report-opts summary")
    for cb in pg.query_selector_all(".gw-report-grid input"):
        if not cb.is_checked(): cb.check(); pg.wait_for_timeout(100)
    pg.evaluate("window.__confirms = []; window.__pages = []")
    with pg.expect_download(timeout=180000) as dl: pg.click("text=Phiếu nhận xét cả lớp (PDF)")
    d2 = dl.value; rep2 = pg.evaluate("window.__lastReport"); pages2 = pg.evaluate("window.__pages")
    print("2 class:", d2.suggested_filename, "| pages", rep2["pages"], "| parts", [(x["label"], x["from"], x["count"]) for x in rep2["parts"]], "| flag warning asked:", len(pg.evaluate("window.__confirms")))
    t2 = "\n".join(x["text"] for x in pages2)
    print("   all on -> line refs:", "(L1)" in t2, "| engine:", "KIỂM TRA TỪNG KHẲNG ĐỊNH" in t2, "| teacher notes:", "GHI CHÚ CHO GIÁO VIÊN" in t2, "| transcript:", "BÀI LÀM CỦA EM" in t2, "| second grading:", "lần chấm 2" in t2)
    print("   each student starts a page:", [p_["text"].split("\n")[0:3] for p_ in pages2 if "PHIẾU NHẬN XÉT" in p_["text"][:40]].__len__())
    import subprocess; subprocess.run(["python3", "-c", "import sys,fitz" ], capture_output=True)
    open("/tmp/class.pdf", "wb").write(open(d2.path(), "rb").read())
    for i, x in enumerate(pages2[:3]): open("/tmp/rc_page%d.png" % (i + 1), "wb").write(base64.b64decode(x["png"].split(",")[1]))
    # reload keeps the comment and the options
    pg.wait_for_timeout(1500); pg.reload(); pg.wait_for_timeout(2500); pg.click('[data-page="grading"]'); pg.wait_for_timeout(1500)
    pg.click(".gw-class >> text=Nguyễn Minh An"); pg.wait_for_timeout(400)
    print("3 after reload: comment", repr(pg.input_value("#gwNote-s0")[:30]), "| options all on:", all(c.is_checked() for c in pg.query_selector_all(".gw-report-grid input")))
    print("errors:", errs, "| pdf error:", pg.evaluate("window.__lastPdfError||''"))
    b.close()
