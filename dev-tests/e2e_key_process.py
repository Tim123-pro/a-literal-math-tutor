"""Answer-key presentation (2.13.1, radical-inequality brief fix 4) end to end: Normal mode, answer-key style, mock
Claude, real engine (server2.py on 8766). The solve call returns a solution with process notes (a second
"Hướng suy nghĩ" block, failed attempts, "chưa có lời giải hoàn chỉnh" inside the solution).
Run:  python3 e2e_key_process.py [OLD.html]
- every solving prompt carries the NO PROCESS NOTES rule; reviewer B's presentation check names process notes
- the solution shown and saved has no process notes, keeps the mathematics, and ends with ONE short note
  "## Phần chưa giải được"
- the detailed style ("Giải thích chi tiết") is not touched
- same Claude calls as the old page
"""
import json, sys, time
sys.path.insert(0, "/home/claude/a-literal-math-tutor/dev-tests")
import build
from playwright.sync_api import sync_playwright

V = ["a:positive", "b:positive", "c:positive"]
TASKS = "<tasks>" + json.dumps([{"part": "", "kind": "prove", "vars": V, "goal": "a**3+b**3+c**3 >= 3*a*b*c", "plain": "prove"}]) + "</tasks>"
SOL = "\n".join([
    "## Problem", "Chứng minh $a^3+b^3+c^3 \\ge 3abc$.", "", "## Answer", "Đã chứng minh.", "", "## Solution",
    "> **Hướng suy nghĩ:** phân tích thành nhân tử.",
    "> Ban đầu ta thử dùng Schur nhưng cách này không được.",
    "",
    "Ta có $a^3+b^3+c^3-3abc = (a+b+c)(a^2+b^2+c^2-ab-bc-ca)$ (hằng đẳng thức)",
    "",
    "#### Hướng suy nghĩ khác",
    "Ta cũng thử dồn biến nhưng thất bại.",
    "",
    "Mà $a^2+b^2+c^2-ab-bc-ca = \\dfrac{1}{2}\\left[(a-b)^2+(b-c)^2+(c-a)^2\\right] \\ge 0$",
    "Hiện chưa có lời giải hoàn chỉnh cho trường hợp tổng quát. Các cách thử ở trên đều không đi tới kết quả.",
    "Vậy $a^3+b^3+c^3 \\ge 3abc$ (đpcm).", "", "## Key ideas used", "- Hằng đẳng thức"])
T = {"tasks": TASKS, "sol": SOL, "steps": "<steps>[]</steps>", "resolve": "<answer>proved</answer><cases>none</cases><sketch>factor</sketch>",
     "pass": "<verdict>PASS</verdict><flags>[]</flags><checks>- fine</checks>"}
SCENARIO = """(() => {
  const T = %s;
  return { routes: [
    ["Translate this problem for an in-browser algebra engine", T.tasks],
    ["Break this written solution into the chain of claims", T.steps],
    ["Rewrite the solution below into the exact layout", T.sol],
    ["You are an outstanding, careful mathematics teacher", T.sol],
    ["You are reviewer B of a mathematics tutor", T.resolve],
    ["You are reviewer A of 2", T.pass],
    ["You are reviewer B of 2", T.pass],
    ["Reply with only JSON", "{}"]
  ]};
})()""" % json.dumps(T)
ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label, flush=True)


def run(name, present, page_file=None):
    saved = build.page
    if page_file: build.page = open(page_file).read()
    build.build(name, SCENARIO)
    build.page = saved
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
        pg = b.new_page(viewport={"width": 1100, "height": 900}); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto("file:///home/claude/" + name)
        pg.evaluate("(pr) => { localStorage.clear(); localStorage.setItem('mpt-auto-path', '0'); localStorage.setItem('mpt-lang', 'vi'); localStorage.setItem('mpt-use-web', '0'); localStorage.setItem('mpt-present', pr); }", present)
        pg.reload(); pg.wait_for_timeout(1200)
        pg.click('label.mode:has(input[value="normal"])')
        pg.fill("#problem", "Chứng minh rằng a^3 + b^3 + c^3 >= 3abc với a, b, c > 0.")
        t0 = time.time()
        pg.evaluate("document.querySelector('#form').requestSubmit()")
        for _ in range(1200):
            pg.wait_for_timeout(250)
            st = pg.evaluate("[document.querySelector('#stopBtn').hidden, document.querySelector('#runStatus').textContent]")
            if time.time() - t0 > 2 and st[0] and st[1]: break
        pg.wait_for_timeout(500)
        C = pg.evaluate("window.__calls.map((c) => ({ route: c.route, prompt: c.prompt }))")
        r = pg.evaluate("(() => Object.values(JSON.parse(localStorage.getItem('mockdb') || '{}')).filter((r) => r && r.ctx && r.ctx.solution).sort((a, b) => b.updatedAt - a.updatedAt)[0] || {})()")
        shown = pg.evaluate("document.querySelector('#solution') ? document.querySelector('#solution').innerText : ''")
        b.close()
    return {"C": C, "sol": (r.get("ctx") or {}).get("solution", ""), "shown": shown, "u": r.get("usage") or {}, "errs": errs}


if __name__ == "__main__":
    OLD = sys.argv[1] if len(sys.argv) > 1 else None
    K = run("test-key-process.html", "key")
    s = K["sol"]
    solve = [c for c in K["C"] if c["route"] == "You are an outstanding, careful mathematics teacher"]
    check("the solve prompt has the NO PROCESS NOTES rule", solve and "NO PROCESS NOTES" in solve[0]["prompt"] and "## Phần chưa giải được" in solve[0]["prompt"])
    rb = [c for c in K["C"] if c["route"] == "You are reviewer B of 2"]
    check("reviewer B's presentation check names process notes", rb and "no process notes" in rb[0]["prompt"])
    check("saved solution: no failed attempts, no second 'Hướng suy nghĩ' block", "thử dùng Schur" not in s and "Hướng suy nghĩ khác" not in s and "dồn biến" not in s)
    check("saved solution: the mathematics and the key-idea line stay", "(hằng đẳng thức)" in s and "\\ge 0$" in s and "(đpcm)" in s and "> **Hướng suy nghĩ:** phân tích thành nhân tử." in s)
    note = s.split("## Phần chưa giải được")[1].split("##")[0].strip() if "## Phần chưa giải được" in s else ""
    check("ONE short separate note: %r" % note, s.count("## Phần chưa giải được") == 1 and note.startswith("Hiện chưa có lời giải hoàn chỉnh") and "cách thử" not in note)
    check("the student sees the cleaned solution", "dồn biến" not in K["shown"] and "Phần chưa giải được" in K["shown"])
    check("no page errors " + str(K["errs"][:2]), not K["errs"])
    D = run("test-key-process-detail.html", "detail")
    check("detailed style: untouched (process words stay as Claude wrote them)", "dồn biến" in D["sol"] and "## Phần chưa giải được" not in D["sol"])
    print("  NEW key style: %d calls, ~%d tokens in" % (K["u"].get("calls", 0), K["u"].get("tin", 0)))
    if OLD:
        O = run("test-key-process-old.html", "key", page_file=OLD)
        print("  OLD key style: %d calls, ~%d tokens in; process notes in the saved solution: %s" % (O["u"].get("calls", 0), O["u"].get("tin", 0), "dồn biến" in O["sol"]))
        check("same Claude calls as the old page (%d vs %d)" % (K["u"].get("calls", 0), O["u"].get("calls", 0)), K["u"].get("calls") == O["u"].get("calls"))
    print("ALL PASS" if ok else "SOME FAILED")
    sys.exit(0 if ok else 1)
