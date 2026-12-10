"""Normal mode is unchanged: the same problem, solved in Normal mode by two builds of the page, sends the same
Claude calls with the same prompts, models and effort (the algebra solver, step check and verifier included).

    python3 e2e_normal_ab.py OLD.html NEW.html      (full pages, e.g. index.html of main and of the branch)

Needs the engine server (cd engine-src && python3 ../dev-tests/server2.py), the harness and the libraries (build.py)."""
import json, sys
sys.path.insert(0, "/home/claude/a-literal-math-tutor/dev-tests")
import build
from playwright.sync_api import sync_playwright

TASKS = '<tasks>[{"part": "", "kind": "equation", "vars": ["x"], "goal": "sqrt(x + 3) = x - 3", "plain": "solve"}]</tasks>'
STEPS = '<steps>[{"part": "", "say": "square both sides", "check": "alg", "task": {"kind": "prove", "vars": ["x"], "goal": "(x - 3)**2 - (x + 3) = x**2 - 7*x + 6"}}, {"part": "", "say": "the answer", "check": "alg", "task": {"kind": "equation", "vars": ["x"], "goal": "sqrt(x + 3) = x - 3", "claim": "x = 6"}}]</steps>'
SOL = "## Problem\nSolve $\\sqrt{x+3}=x-3$.\n\n## Answer\n$x=6$\n\n## Solution\n1. Square: $x^2-7x+6=0$.\n2. $x=6$.\n\n## Key ideas used\n- squaring"
SCENARIO = """{"routes": [
  ["Translate this problem for an in-browser algebra engine", %s],
  ["Break this written solution into the chain of claims", %s],
  ["You are an outstanding, careful mathematics teacher", %s],
  ["Reply with only JSON", "{}"]]}""" % (json.dumps(TASKS), json.dumps(STEPS), json.dumps(SOL))

def run(page_file):
    build.page = open(page_file, encoding="utf8").read()
    build.build("test-normal-ab.html", SCENARIO)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
        pg = b.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto("file:///home/claude/test-normal-ab.html"); pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-auto-path', '0')"); pg.reload(); pg.wait_for_timeout(1500)
        pg.fill("#problem", "Solve sqrt(x + 3) = x - 3."); pg.fill("#background", "Lớp 10 Việt Nam")
        pg.evaluate("document.querySelector('#form').requestSubmit()")
        for _ in range(240):
            pg.wait_for_timeout(500)
            st = pg.evaluate("[...document.querySelectorAll('.qchip')].map((c) => c.className)")
            if st and all("st-done" in s or "st-error" in s for s in st): break
        out = pg.evaluate("window.__calls.map((c) => [c.route || c.kind.slice(0, 40), c.model || null, c.effort || null, c.prompt])")
        badge = pg.text_content("#solBadge"); solver = pg.text_content("#solverPanel .alg-status") if pg.query_selector("#solverPanel") else None
        b.close()
        return out, badge, solver, errs

old, new = sys.argv[1], sys.argv[2]
A, B = run(old), run(new)
ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("PASS " if cond else "FAIL ") + label)
print("old calls:", [c[:3] for c in A[0]]); print("new calls:", [c[:3] for c in B[0]])
check("same calls, models and effort", [c[:3] for c in A[0]] == [c[:3] for c in B[0]])
for i, (a, b) in enumerate(zip(A[0], B[0])):
    if a[3] != b[3]:
        j = next(k for k in range(min(len(a[3]), len(b[3]))) if a[3][k] != b[3][k]) if a[3][:min(len(a[3]), len(b[3]))] != b[3][:min(len(a[3]), len(b[3]))] else min(len(a[3]), len(b[3]))
        print("  prompt %d (%s) differs at %d: %r vs %r" % (i, a[0], j, a[3][j - 40:j + 60], b[3][j - 40:j + 60]))
check("same prompts, word for word", all(a[3] == b[3] for a, b in zip(A[0], B[0])))
check("same badge (%s / %s) and solver result (%s / %s)" % (A[1], B[1], A[2], B[2]), A[1] == B[1] and A[2] == B[2])
check("no page errors " + str((A[3] + B[3])[:2]), not A[3] and not B[3])
print("ALL PASS" if ok else "SOME FAILED")
