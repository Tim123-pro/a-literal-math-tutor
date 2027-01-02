"""Routine exam problems with 0 Claude calls (step E4), end to end in Chrome with the REAL engine worker (Pyodide) and a
mock Claude that counts its calls. Setup as for e2e_realworker.py (http.server 8770 on /home/claude, pyodide/ linked,
index.html copied to /home/claude/math-path-tutor.html).   python3 dev-tests/e2e_routine.py [SHOT_DIR]"""
import json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import build
from playwright.sync_api import sync_playwright
GEN = "## Problem\\nP\\n\\n## Answer\\n$x=1$\\n\\n## Solution\\nCLAUDE-WROTE-THIS\\n"
SC = """{"routine": %s, "routes": [["You prepare math problems for a tutoring tool", (p) => "<problem><title>t</title><kind>algebra</kind><text>" + ((p.match(/§(.*?)§/) || [])[1] || "Bài khác") + "</text></problem>"], ["You are an outstanding, careful mathematics teacher", "%s"], ["Translate this problem for an in-browser algebra engine", "<tasks>[]</tasks>"]]}; window.__REAL_WORKER = true"""
ok = True
def check(c, label, info=""):
    global ok; ok = ok and bool(c); print(("PASS " if c else "FAIL ") + label, info, flush=True)
CASES = [   # name, language, presentation, mode, background, text, expected calls (0 = engine), text that must be shown
    ("typed without $", "vi", "key", "normal", "", "Giải phương trình x^2 - 5x + 6 = 0", 0, "Vậy tập nghiệm"),
    ("Fast", "vi", "detail", "fast", "", "Giải hệ phương trình $\\begin{cases} x + y = 5 \\\\ 2x - y = 1 \\end{cases}$", 0, "nghiệm duy nhất"),
    ("parts, parameter", "vi", "key", "normal", "", "Câu 2 (1,5 điểm). Cho phương trình $x^2 - 2mx + 2m - 3 = 0$ (1), với $m$ là tham số.\na) Giải phương trình (1) khi $m = 1$.\nb) Chứng minh phương trình (1) luôn có hai nghiệm phân biệt với mọi $m$.\nc) Tìm $m$ để hai nghiệm $x_1, x_2$ của phương trình (1) thỏa mãn $x_1^2 + x_2^2 = 6$.", 0, "đpcm"),
    ("English", "en", "key", "normal", "", "Solve the equation $x^2 - 4x + 1 = 0$.", 0, "Therefore the solution set"),
    ("extra condition", "vi", "key", "normal", "", "Giải phương trình $x^2 - 5x + 6 = 0$ với $x > 2$.", 1, "CLAUDE-WROTE-THIS"),
    ("read, but no template", "vi", "key", "normal", "", "Giải phương trình $x^5 - x + 1 = 0$.", 1, "CLAUDE-WROTE-THIS"),
    ("Normal, detailed", "vi", "detail", "normal", "", "Giải phương trình $x^2 - 7x + 6 = 0$.", 1, "CLAUDE-WROTE-THIS"),
    ("grade 9 named as background", "vi", "key", "normal", "Lớp 9 (Việt Nam)", "Tìm m để pt x^2 - 8x + m = 0 có hai nghiệm phân biệt cùng dấu", 0, "cùng dấu khi và chỉ khi"),
    ("English, find m", "en", "key", "fast", "", "For which values of $m$ does the equation $x^2 - 4x + m = 0$ have no real roots?", 0, "Therefore"),
    ("system, new unknowns", "vi", "key", "normal", "", "Giải hệ phương trình $\\begin{cases} \\frac{1}{x-1} + \\frac{2}{y+1} = 2 \\\\ \\frac{3}{x-1} - \\frac{2}{y+1} = 2 \\end{cases}$.", 0, "nghiệm duy nhất"),
    ("parabola and line", "vi", "key", "normal", "", "Trong mặt phẳng tọa độ $Oxy$ cho parabol $(P): y = x^2$ và đường thẳng $(d): y = mx + 2$.\na) Chứng minh $(d)$ luôn cắt $(P)$ tại hai điểm phân biệt với mọi $m$.\nb) Gọi $x_1, x_2$ là hoành độ các giao điểm của $(d)$ và $(P)$. Tìm $m$ để $x_1^2 + x_2^2 = 8$.", 0, "đpcm"),
    ("system with a parameter", "vi", "key", "fast", "", "Cho hệ phương trình $\\begin{cases} x + y = 3m \\\\ 2x - y = 3 \\end{cases}$. Tìm $m$ để hệ phương trình có nghiệm $(x; y)$ thỏa mãn $x > y$.", 0, "rút gọn"),
    ("roots and a number, English", "en", "key", "normal", "", "Find $m$ such that the equation $x^2 - 4x + m = 0$ has two distinct real roots $x_1, x_2$ satisfying $x_1^2 + x_2^2 > 10$.", 0, "Therefore"),
    ("which root is x1 matters", "vi", "key", "normal", "", "Tìm $m$ để phương trình $x^2 - 4x + m = 0$ có hai nghiệm phân biệt $x_1, x_2$ thỏa mãn $x_1 > 2x_2$.", 1, "CLAUDE-WROTE-THIS"),
    ("background given", "vi", "key", "normal", "Lớp 8", "Giải phương trình $x^2 - 7x + 10 = 0$.", 1, "CLAUDE-WROTE-THIS"),
]
shots = sys.argv[1] if len(sys.argv) > 1 else None
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"]); pg = b.new_page(viewport={"width": 1100, "height": 1000}); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    def open_page(on, lang, present):
        build.build("test-routine.html", SC % (json.dumps(on), GEN)); pg.goto("http://127.0.0.1:8770/test-routine.html")
        pg.evaluate("([l, k]) => { localStorage.clear(); localStorage.setItem('mpt-auto-path', '0'); localStorage.setItem('mpt-use-web', '0'); localStorage.setItem('mpt-lang', l); }", [lang, present]); pg.reload(); pg.wait_for_timeout(1200)
        pg.evaluate("(k) => { const s = document.querySelector('#presentSel'); s.value = k; s.dispatchEvent(new Event('change', { bubbles: true })); }", present)
    def solve(mode, bg, text, wait=True):
        pg.click('label.mode:has(input[value="%s"])' % mode); pg.fill("#problem", text); pg.fill("#background", bg); t = time.time(); n0 = pg.evaluate("window.__calls.length")
        pg.evaluate("document.querySelector('#form').requestSubmit()")
        for _ in range(400):
            pg.wait_for_timeout(150); st = pg.evaluate("[document.querySelector('#stopBtn').hidden, document.querySelector('#runStatus').textContent, document.querySelector('#solution').textContent.length]")
            if time.time() - t > 0.6 and st[0] and st[1] and st[2] > 20: break
        return time.time() - t, pg.evaluate("window.__calls.length") - n0
    for name, lang, present, mode, bg, text, want, shown in CASES:
        open_page(True, lang, present)
        text = text if want == 0 else "§" + text + "§"                       # (the mock's formatting call returns the text)
        first = name == "typed without $"; secs, calls = solve(mode, bg, text); body = pg.inner_text("#solution"); note = pg.is_visible("#routineNote") if pg.query_selector("#routineNote") else False
        check((calls == 0) == (want == 0) and shown in body, name, "calls %d, %.1f s, badge: %s" % (calls, secs, pg.text_content("#solBadge")))
        check(note == (want == 0), "  the note with the button is%s shown" % ("" if want == 0 else " not"))
        if want == 0:
            check("mjx-merror" not in pg.inner_html("#solution") and "\\dfrac" not in body and "$" not in body, "  formulas are rendered")
            if shots: pg.wait_for_timeout(900); pg.locator("#solution").screenshot(path=os.path.join(shots, "routine-%d.png" % CASES.index((name, lang, present, mode, bg, text, want, shown))))
    # marks in quarter points: they add up to the printed total
    open_page(True, "vi", "key"); pg.evaluate("(() => { const c = document.querySelector('#examPoints'); if (!c.checked) { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); } })()")
    solve("normal", "", CASES[2][5]); import re
    mk = [float(v.replace(",", ".")) for v in re.findall(r"(\d,\d+)đ", pg.inner_text("#solution"))]; check(abs(sum(mk) - 1.5) < 1e-9 and len(mk) >= 3, "marks add up to 1,5", mk or pg.inner_text("#solution")[-300:])
    # the setting: off -> Claude, remembered after a reload; its text follows the interface language
    open_page(True, "vi", "key"); label = pg.text_content('label[for="useRoutine"]')
    check("Máy tự giải" in label and pg.is_checked("#useRoutine"), "setting: on by default, Vietnamese text")
    pg.evaluate("(() => { const c = document.querySelector('#useRoutine'); c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); })()"); pg.reload(); pg.wait_for_timeout(1200)
    secs, calls = solve("normal", "", "§Giải phương trình $x^2 - 5x + 6 = 0$.§"); check(not pg.is_checked("#useRoutine") and calls > 0 and "CLAUDE-WROTE-THIS" in pg.inner_text("#solution"), "setting off: Claude solves it", "calls %d" % calls)
    # the engine starts loading while a routine problem is typed, and only then
    open_page(True, "vi", "key"); pg.click('label.mode:has(input[value="normal"])'); state = lambda: pg.evaluate("performance.getEntriesByType('resource').filter((e) => /pyodide/.test(e.name)).length")
    pg.fill("#problem", "Một bài toán khác, không phải dạng quen thuộc"); pg.wait_for_timeout(1500); a = state(); pg.fill("#problem", "Giải phương trình x^2 - 13x + 12 = 0"); pg.wait_for_timeout(9000); secs, calls = solve("normal", "", "Giải phương trình x^2 - 13x + 12 = 0")
    check(calls == 0 and secs < 3, "engine loaded while typing", "%.1f s (files before: %d)" % (secs, a))
    # a second problem with the engine warm; then the button; then History after a reload
    open_page(True, "vi", "key"); solve("normal", "", "Giải phương trình $x^2 - 9x + 20 = 0$."); secs, calls = solve("normal", "", "Giải phương trình $x^2 - 9x + 18 = 0$.")
    check(calls == 0 and secs < 3, "warm engine", "%.1f s" % secs)
    n0 = pg.evaluate("window.__calls.length"); pg.click("#routineNote button"); pg.wait_for_timeout(6000)
    check(pg.evaluate("window.__calls.length") > n0 and "CLAUDE-WROTE-THIS" in pg.inner_text("#solution"), "the button lets Claude solve it")
    rec = pg.evaluate("(() => Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).filter((r) => r && r.ctx && r.routine))()")
    check(len(rec) == 2 and all(r["status"] == "done" and r["solutionFinal"] for r in rec), "saved as finished runs", len(rec))
    check(not errs, "no page errors", errs[:3]); b.close()
print("ALL PASS" if ok else "SOME FAILED"); sys.exit(0 if ok else 1)
