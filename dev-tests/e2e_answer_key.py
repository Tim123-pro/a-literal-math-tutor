""""Cách trình bày lời giải" (the answer-key style of the grade-10 entrance exams), end to end with a mock Claude
and the real algebra engine, in Fast, Normal and Deep thinking.

Needs: index.html copied to /home/claude/math-path-tutor.html, the harness at /home/claude/tests/harness.js.html,
the CDN libraries in /home/claude/t (see build.py), and the engine server:  cd engine-src && python3 ../dev-tests/server2.py
Run:   python3 e2e_answer_key.py          (about 1 minute)

Checks
- selector: "Đáp án thi vào lớp 10" is the default in Vietnamese, "Detailed explanation" in English; an explicit
  choice is remembered and no longer follows the language; the checking panel is called "Kiểm chứng" in Vietnamese
- The style limits the PRESENTATION only, never the knowledge (owner's correction, 11 Dec 2026): no grade-9 limit anywhere
- Normal, answer key, empty background: the solve call asks for ONE answer-key solution with NO LIMITS on methods (no
  second method, no note on sources, no engine talk); reviewer B checks the presentation, never a method; the
  answer-key rewrite uses the algebra example; the solution shows no engine, tool or numeric check (they are removed
  if they slip through); the default profile is "no limits" with no profile call; the History key differs from Detailed
- Normal, answer key, background given: a profile call, and the knowledge limit is the profile's
- Normal, detailed explanation: numbered steps, NO LIMITS, the second method when asked; still no engine talk
- Fast, answer key: the one call asks for answer-key lines with NO LIMITS
- Deep thinking v2, answer key: the main solve and every approach get the presentation rules with NO LIMITS; the
  verifier and reviewer B check the presentation only; ONE solution (no "Other ways"); engine checks only under Kiểm chứng
"""
import json, re, sys, time
sys.path.insert(0, "/home/claude/a-literal-math-tutor/dev-tests")
import build
from playwright.sync_api import sync_playwright

# ---- Normal and Fast: one page ----
TASKS = '<tasks>[{"part": "", "kind": "equation", "vars": ["x"], "goal": "sqrt(x + 3) = x - 3", "plain": "solve"}]</tasks>'
STEPS = '<steps>[{"part": "", "say": "square both sides", "check": "alg", "task": {"kind": "prove", "vars": ["x"], "goal": "(x - 3)**2 - (x + 3) = x**2 - 7*x + 6"}}, {"part": "", "say": "the answer", "check": "alg", "task": {"kind": "equation", "vars": ["x"], "goal": "sqrt(x + 3) = x - 3", "claim": "x = 6"}}]</steps>'
SOL = ("## Problem\nGiải phương trình $\\sqrt{x+3}=x-3$.\n\n## Answer\n$x=6$\n\n## Solution\n1. Điều kiện $x \\ge 3$.\n"
       "2. Bình phương hai vế: $x^2-7x+6=0$ (máy đã kiểm).\n3. Vậy $x=6$. The engine confirms this. MARK-NORMAL\n\n## Key ideas used\n- bình phương")
KEYED = ("> **Hướng suy nghĩ:** bình phương hai vế khi cả hai vế không âm.\nĐiều kiện xác định: $x \\ge 3$\n"
         "Phương trình đã cho tương đương với: $x + 3 = (x-3)^2 \\Leftrightarrow x^2 - 7x + 6 = 0$ (đã kiểm tra bằng số)\n"
         "$\\Leftrightarrow x = 1$ hoặc $x = 6$\nSo với điều kiện, $x = 6$\nKiểm tra bằng số: tại $x = 7$ vế trái nhỏ hơn vế phải.\n"
         "Vậy tập nghiệm của phương trình là $S = \\{6\\}$. MARK-KEYED")
def fast_reply(steps, methods="- Bình phương hai vế | known"):
    return ("<problem>Giải phương trình $\\sqrt{x+3} = x-3$.</problem>\n<task>" + json.dumps({"part": "", "kind": "equation", "vars": ["x"], "goal": "sqrt(x + 3) = x - 3", "plain": "giải"}) +
            "</task>\n<methods>" + methods + "</methods>\n<answer>$x = 6$</answer>\n<claim>x = 6</claim>\n<steps>" + steps + "</steps>\n<checks>[]</checks>")
FAST_KEY = fast_reply("> **Hướng suy nghĩ:** bình phương khi hai vế không âm.\nĐiều kiện xác định: $x \\ge 3$\n$x + 3 = (x-3)^2 \\Leftrightarrow x^2 - 7x + 6 = 0$\nSo với điều kiện, $x = 6$\nVậy $S = \\{6\\}$. MARK-FAST",
                      methods="- Bình phương hai vế | known\n- Đạo hàm | new: test only")
SCENARIO = """{"routes": [
  ["Translate this problem for an in-browser algebra engine", %s],
  ["Break this written solution into the chain of claims", %s],
  ["You are an outstanding, careful mathematics teacher", %s],
  ["Rewrite the solution below into the exact layout", %s],
  ["FAST MODE", %s],
  ["Reply with only JSON", "{}"]]}""" % (json.dumps(TASKS), json.dumps(STEPS), json.dumps(SOL), json.dumps(KEYED), json.dumps(FAST_KEY))

# ---- Deep thinking: the scenario of e2e_deep_mode.py ----
_deep = open("/home/claude/a-literal-math-tutor/dev-tests/e2e_deep_mode.py", encoding="utf8").read().split("\nok = True")[0]
_ns = {}
exec(_deep, _ns)
DEEP_SCENARIO = _ns["SCENARIO"]

ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label, flush=True)

def fresh(pg, url, lang="vi", present=None):
    pg.goto(url)
    pg.evaluate("([l, pr]) => { localStorage.clear(); localStorage.setItem('mpt-auto-path', '0'); localStorage.setItem('mpt-lang', l); localStorage.setItem('mpt-use-web', '0'); if (pr) localStorage.setItem('mpt-present', pr); }", [lang, present])
    pg.reload(); pg.wait_for_timeout(1200)

def calls(pg):
    return pg.evaluate("window.__calls.map((c) => ({ route: c.route, prompt: c.prompt }))")

def solve(pg, problem, bg="", mode="normal", wait_s=120):
    pg.click('label.mode:has(input[value="%s"])' % mode)
    pg.fill("#problem", problem); pg.fill("#background", bg)
    n0 = len(calls(pg)); t0 = time.time()
    pg.evaluate("document.querySelector('#form').requestSubmit()")
    for _ in range(wait_s * 4):
        pg.wait_for_timeout(250)
        st = pg.evaluate("[document.querySelector('#stopBtn').hidden, document.querySelector('#runStatus').textContent]")
        if time.time() - t0 > 2 and st[0] and st[1]: break
    pg.wait_for_timeout(400)
    return calls(pg)[n0:]

def latest(pg):
    return pg.evaluate("(() => Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).filter((r) => r && r.ctx && r.ctx.solution).sort((a, b) => b.updatedAt - a.updatedAt)[0] || {})()")
def of(C, needle): return [c for c in C if needle in c["prompt"]]
def solution_part(md):
    m = re.search(r"^## Solution\n([\s\S]*?)(?=^## |\Z)", md, re.M)
    return m.group(1) if m else ""
TOOLS = ("engine", "máy đã kiểm", "kiểm tra bằng số", "Kiểm tra bằng số", "SymPy", "numeric check")

build.build("test-key.html", SCENARIO)
build.build("test-key-deep.html", DEEP_SCENARIO)
URL, DEEP_URL = "file:///home/claude/test-key.html", "file:///home/claude/test-key-deep.html"
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(viewport={"width": 1100, "height": 900}); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))

    # ---- the selector ----
    fresh(pg, URL, lang="en")
    check("selector: English default is Detailed explanation", pg.input_value("#presentSel") == "detail" and pg.text_content('label[for="presentSel"]') == "How to write the solution")
    pg.click("#settingsToggle"); pg.select_option("#lang", "vi"); pg.wait_for_timeout(200)
    check("selector: Vietnamese default is Đáp án thi vào lớp 10", pg.input_value("#presentSel") == "key" and pg.text_content('label[for="presentSel"]') == "Cách trình bày lời giải"
          and pg.text_content('#presentSel option[value="key"]') == "Đáp án thi vào lớp 10" and pg.text_content('#presentSel option[value="detail"]') == "Giải thích chi tiết")
    check("selector: no hint line under it (removed at the owner's request)", not pg.query_selector("#presentHint"))
    check("Kiểm chứng: the checking panel's title in Vietnamese", pg.text_content("#checkPanel summary span[data-i18n]") == "Kiểm chứng")
    pg.select_option("#presentSel", "detail"); pg.wait_for_timeout(100)
    pg.select_option("#lang", "en"); pg.select_option("#lang", "vi"); pg.wait_for_timeout(100)
    check("selector: an explicit choice no longer follows the language", pg.input_value("#presentSel") == "detail")
    pg.reload(); pg.wait_for_timeout(800)
    check("selector: the choice is remembered", pg.input_value("#presentSel") == "detail")

    # ---- Normal, answer key, empty background ----
    fresh(pg, URL)
    pg.evaluate("(() => { const x = document.querySelector('#altSolution'); if (!x.checked) { x.checked = true; x.dispatchEvent(new Event('change')); } })()")
    C = solve(pg, "Giải phương trình sqrt(x + 3) = x - 3.")
    sp = of(C, "You are an outstanding, careful mathematics teacher")[0]["prompt"]
    check("normal/key: the solve call asks for the answer key", "official answer key (đáp án, hướng dẫn chấm)" in sp and "Exactly ONE solution" in sp and "ANSWER-KEY STYLE (Cách trình bày" in sp)
    check("normal/key: presentation only, NO LIMITS on methods (no grade-9 limit)", "NO LIMITS" in sp and "PRESENTATION ONLY" in sp and "inversion" in sp and "grade-9" not in sp and "KNOWLEDGE LIMIT" not in sp)
    check("normal/key: no second method, no note on sources", "## Another solution" not in sp and "## Note on sources" not in sp)
    check("normal/key: never mention engines or numeric checks", "NEVER mention in the solution any engine" in sp and "numeric check from rule 8 is not written here" in sp)
    check("normal/key: no profile call (no-limits default profile)", not any(c["route"] == "profile" for c in C))
    vp = [c for c in C if c["route"] == "reviewB"][0]["prompt"]
    ap = [c for c in C if c["route"] == "reviewA"][0]["prompt"]
    check("normal/key: reviewer B checks the presentation, never a method", "4. THE PRESENTATION" in vp and "exactly ONE solution" in vp and "never the methods" in vp and "NO LIMITS" in vp and "grade-9" not in vp and "grade 9" not in vp)
    check("normal/key: reviewer A checks every reason in brackets", "every reason in brackets is correct" in ap and "ANSWER-KEY RULES" not in ap)
    fp = of(C, "Rewrite the solution below into the exact layout")
    check("normal/key: the answer-key rewrite uses the algebra example", len(fp) == 1 and "Giải phương trình $x^2 - 5x + 6 = 0$" in fp[0]["prompt"] and "Keep exactly ONE solution" in fp[0]["prompt"] and "hai đỉnh kề" not in fp[0]["prompt"])
    r = latest(pg); md = r.get("ctx", {}).get("solution", ""); sol = solution_part(md)
    print("   solution:", md.replace("\n", " | ")[:700])
    check("normal/key: the rewritten answer key is shown", "MARK-KEYED" in sol and "Vậy tập nghiệm" in sol and "Điều kiện xác định" in sol)
    check("normal/key: no engine, tool or numeric check in the solution", not any(w in md for w in TOOLS))
    check("normal/key: the run is saved as answer key, no-limits profile", r.get("present") == "key" and r.get("ctx", {}).get("keyStyle") is True and "không giới hạn" in (r.get("ctx", {}).get("profile") or {}).get("summary", ""))
    check("normal/key: one statement per line on screen", pg.evaluate("document.querySelector('#solution').classList.contains('exam')"))
    key_key = r.get("key")

    # ---- Normal, answer key, background given ----
    fresh(pg, URL)
    C = solve(pg, "Giải phương trình sqrt(x + 3) = x - 3.", bg="Lớp 11 (Việt Nam)")
    sp = of(C, "You are an outstanding, careful mathematics teacher")[0]["prompt"]
    check("normal/key + background: a profile call, the profile's limit (and only it)", any(c["route"] == "profile" for c in C) and "STUDENT PROFILE" in sp and "limited only by what the student knows" in sp and "NO LIMITS" not in sp and "grade-9" not in sp)

    # ---- Normal, detailed explanation ----
    fresh(pg, URL, present="detail")
    pg.evaluate("(() => { const x = document.querySelector('#altSolution'); if (!x.checked) { x.checked = true; x.dispatchEvent(new Event('change')); } })()")
    C = solve(pg, "Giải phương trình sqrt(x + 3) = x - 3.")
    sp = of(C, "You are an outstanding, careful mathematics teacher")[0]["prompt"]
    vp = [c for c in C if c["route"] == "reviewB"][0]["prompt"]
    check("normal/detail: numbered steps, NO LIMITS, a second method", "Numbered steps" in sp and "NO LIMITS" in sp and "## Another solution" in sp and "ANSWER-KEY" not in sp and "ANSWER-KEY" not in vp and "NO LIMITS" in vp)
    check("normal/detail: no answer-key rewrite", not of(C, "Rewrite the solution below into the exact layout"))
    r = latest(pg); md = r.get("ctx", {}).get("solution", "")
    check("normal/detail: the solution is kept, its engine remarks removed", "MARK-NORMAL" in md and "Vậy $x=6$." in md and not any(w in md for w in TOOLS))
    check("normal/detail: a different History key from the answer key", r.get("key") and r.get("key") != key_key and r.get("present") == "detail")

    # ---- Fast, answer key ----
    fresh(pg, URL)
    C = solve(pg, "Giải phương trình sqrt(x + 3) = x - 3.", mode="fast", wait_s=40)
    fp = of(C, "FAST MODE")[0]["prompt"]
    check("fast/key: one call, answer-key lines with NO LIMITS", len(of(C, "FAST MODE")) == 1 and "<steps>the solution in the answer-key style" in fp and "NO LIMITS" in fp and "grade-9" not in fp and "NEVER mention in the solution any engine" in fp)
    md = latest(pg).get("ctx", {}).get("solution", ""); sol = solution_part(md)
    print("   fast:", md.replace("\n", " | ")[:500])
    check("fast/key: the solution is the answer key; with NO LIMITS no method is labelled beyond what you know", "MARK-FAST" in sol and "Đạo hàm" in md and "ngoài những gì bạn đã học" not in md.lower())

    # ---- Deep thinking v2, answer key (attempt 1 fails, so the approaches are solved too) ----
    fresh(pg, DEEP_URL)
    C = solve(pg, "DEEPBAD: Giải phương trình sqrt(x + 3) = x - 3.", mode="deep")
    solves = of(C, "You are an outstanding, careful mathematics teacher")
    check("deep/key: the main solve and every approach get the answer-key presentation with NO LIMITS (%d calls)" % len(solves), len(solves) >= 3 and all("official answer key (đáp án, hướng dẫn chấm)" in c["prompt"] and "NO LIMITS" in c["prompt"] and "grade-9" not in c["prompt"] for c in solves))
    check("deep/key: the planner has NO LIMITS", of(C, "You plan solutions") and "NO LIMITS" in of(C, "You plan solutions")[0]["prompt"] and "grade-9" not in of(C, "You plan solutions")[0]["prompt"])
    check("deep/key: the verifier checks the presentation only", all("[Presentation]" in c["prompt"] and "never the methods" in c["prompt"] for c in of(C, "You are a strict verifier")))
    rb = [c for c in C if c["route"] == "reviewB"]
    check("deep/key: reviewer B checks the presentation", rb and all("4. THE PRESENTATION" in c["prompt"] for c in rb))
    r = latest(pg); md = r.get("ctx", {}).get("solution", ""); ck = r.get("checks", "")
    print("   deep:", md.replace("\n", " | ")[:500])
    check("deep/key: ONE solution, no other ways", "## Solution" in md and "## Other ways" not in md and "Các cách giải khác" not in md and "### Cách" not in md)
    check("deep/key: what the engines checked is only under Kiểm chứng", not any(w in md for w in TOOLS + ("Máy đã kiểm",)) and "Máy kiểm từng bước" in ck)

    check("no page errors " + str(errs[:3]), not errs)
    b.close()
print("ALL PASS" if ok else "SOME FAILED")
