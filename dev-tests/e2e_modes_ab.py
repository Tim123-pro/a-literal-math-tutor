"""Fast and Deep thinking are unchanged by a change to Normal mode: the same problem, solved in Fast and in Deep by two
builds of the page, sends the same Claude calls (route, model, effort and prompt, word for word) and ends with the same
badge. Deep runs calls in parallel, so its calls are compared as a set.

    python3 e2e_modes_ab.py OLD.html NEW.html      (full pages, e.g. index.html of main and of the branch)

Needs the engine server (cd engine-src && python3 ../dev-tests/server2.py), the harness and the libraries (build.py).
Scenarios: Fast from e2e_answer_key.py, Deep from e2e_deep_mode.py."""
import sys, time
sys.path.insert(0, "/home/claude/a-literal-math-tutor/dev-tests")
import build
from playwright.sync_api import sync_playwright

def scenario(path, name):
    ns = {}
    exec(open(path, encoding="utf8").read().split("\nok = True")[0], ns)
    return ns[name]
FAST = scenario("/home/claude/a-literal-math-tutor/dev-tests/e2e_answer_key.py", "SCENARIO")
DEEP = scenario("/home/claude/a-literal-math-tutor/dev-tests/e2e_deep_mode.py", "SCENARIO")
RUNS = [("fast", FAST, "Giải phương trình sqrt(x + 3) = x - 3.", "", "vi"),
        ("deep", DEEP, "DEEPOK: Solve sqrt(x + 3) = x - 3.", "", "en"),
        ("deep", DEEP, "DEEPOK: Solve sqrt(x + 3) = x - 3.", "Grade 9 in Vietnam", "en")]

def run(page_file, mode, scen, problem, bg, lang):
    build.page = open(page_file, encoding="utf8").read()
    build.build("test-modes-ab.html", scen)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
        pg = b.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto("file:///home/claude/test-modes-ab.html")
        pg.evaluate("(l) => { localStorage.clear(); localStorage.setItem('mpt-auto-path', '0'); localStorage.setItem('mpt-lang', l); localStorage.setItem('mpt-use-web', '0'); }", lang)
        pg.reload(); pg.wait_for_timeout(1500)
        pg.click('label.mode:has(input[value="%s"])' % mode)
        pg.fill("#problem", problem); pg.fill("#background", bg)
        t0 = time.time()
        pg.evaluate("document.querySelector('#form').requestSubmit()")
        for _ in range(1200):
            pg.wait_for_timeout(250)
            st = pg.evaluate("[document.querySelector('#stopBtn').hidden, document.querySelector('#runStatus').textContent]")
            if time.time() - t0 > 2 and st[0] and st[1]: break
        pg.wait_for_timeout(500)
        out = pg.evaluate("window.__calls.map((c) => [c.route || c.kind.slice(0, 40), c.model || null, c.effort || null, c.prompt])")
        badge = pg.text_content("#solBadge")
        b.close()
        return out, badge, errs

old, new = sys.argv[1], sys.argv[2]
ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label, flush=True)
for mode, scen, problem, bg, lang in RUNS:
    A, B = run(old, mode, scen, problem, bg, lang), run(new, mode, scen, problem, bg, lang)
    tag = "%s%s" % (mode, " + background" if bg else "")
    ka = sorted((tuple(c) for c in A[0]), key=str) if mode == "deep" else [tuple(c) for c in A[0]]
    kb = sorted((tuple(c) for c in B[0]), key=str) if mode == "deep" else [tuple(c) for c in B[0]]
    check("%s: %d calls, same routes, models and effort" % (tag, len(A[0])), [c[:3] for c in ka] == [c[:3] for c in kb])
    diff = [(a[0], a[3], b[3]) for a, b in zip(ka, kb) if a[3] != b[3]]
    for r, pa, pb in diff[:3]:
        j = next((k for k in range(min(len(pa), len(pb))) if pa[k] != pb[k]), min(len(pa), len(pb)))
        print("  %s differs at %d: %r vs %r" % (r, j, pa[j - 40:j + 60], pb[j - 40:j + 60]))
    check("%s: same prompts, word for word" % tag, not diff and len(ka) == len(kb))
    check("%s: same badge (%s / %s)" % (tag, A[1], B[1]), A[1] == B[1])
    check("%s: no page errors %s" % (tag, (A[2] + B[2])[:2]), not A[2] and not B[2])
print("ALL PASS" if ok else "SOME FAILED")
