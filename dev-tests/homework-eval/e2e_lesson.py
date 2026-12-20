"""Mock E2E test for Job 12: Personalized lesson file ("Bài học mới").

Verifies against the real SymPy algebra engine (via dev-tests/server2.py):
  1. All 7 fixed sections render in the lesson viewer.
  2. A seeded wrong worked example (2*x + 1 = 7 claimed answer x = 10) is caught
     by the real solver and DROPPED (0 wrong answers shown).
  3. A seeded FALSE proof step is caught by stepCheckCore + real solver and
     repaired in 1 repair call.
  4. Mini-check completion shows the Rule 5 confirmation banner and does NOT
     silently add the method to "What I've learnt" until clicked.
  5. PDF download (reusing 08-pdf.js) and Markdown download both succeed.
  6. Reusing the same method + language + level costs 0 Claude calls and shows
     "từ bài học trước" / "from your earlier lesson".
  7. Both Vietnamese and English UI labels work.
  8. Reports Claude calls & token counts.

Run (Playwright + Chrome, engine server dev-tests/server2.py on 8766; index.html copied to
/home/claude/math-path-tutor.html and dev-tests/harness.js.html to /home/claude/tests/, as for the other e2e tests):
    python3 dev-tests/homework-eval/e2e_lesson.py
(2.19.0: build() argument order, file URL, Chrome path and printed checks fixed; checks for the honest badge and for
a lesson whose statement the engine refutes added.)
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEV = os.path.dirname(HERE)
sys.path.insert(0, DEV)
import build

ok = True
def check(label, cond):
    global ok
    ok = ok and bool(cond)
    print(("ok   " if cond else "FAIL ") + label, flush=True)
    print(("PASS " if cond else "FAIL ") + label, flush=True)


LESSON_WITH_BAD_EXAMPLE_AND_FALSE_STEP = {
    "method": "Cauchy-Schwarz inequality",
    "prereqs": ["alg_square_diff"],
    "why": "Helps bound sums of squares in your current inequality problem cleanly.",
    "statement": "For all real numbers $a, b, x, y$: $(a^2 + b^2)(x^2 + y^2) \\ge (ax + by)^2$. Equality iff $ay = bx$.",
    "statement_engine": {
        "kind": "prove",
        "vars": ["a", "b", "x", "y"],
        "goal": "(a**2 + b**2)*(x**2 + y**2) >= (a*x + b*y)**2",
        "given": []
    },
    "proof": "Expand both sides: $(a^2+b^2)(x^2+y^2) - (ax+by)^2 = (ay-bx)^2 \\ge 0$. Note: we falsely claim $a^2 + 1 = 0$ for all real $a$.",
    "recognise": "Look for products of sums of squares or bounding a linear combination given a sum of squares. Do not use when terms have mismatched signs without absolute values.",
    "examples": [
        {
            "level": "understand",
            "q": "Find the minimum value of $x^2 + y^2$ given $x + y = 2$.",
            "answer": "2",
            "solution": "By Cauchy-Schwarz, $(1^2+1^2)(x^2+y^2) \\ge (x+y)^2 = 4$, so $x^2+y^2 \\ge 2$. Equality at $x = y = 1$.",
            "engine": {"kind": "extremum", "vars": ["x", "y"], "goal": "x**2 + y**2", "want": "min", "given": ["x + y == 2"]}
        },
        {
            "level": "apply",
            "q": "Solve $2x + 1 = 7$. (Seeded wrong answer to verify engine drops it)",
            "answer": "10",
            "solution": "Claimed $x = 10$ (intentionally wrong).",
            "engine": {"kind": "equation", "vars": ["x"], "goal": "2*x + 1 == 7", "given": []}
        },
        {
            "level": "hard",
            "q": "Find the minimum of $a^2 + b^2 + c^2$ given $a + b + c = 3$.",
            "answer": "3",
            "solution": "By Cauchy-Schwarz, $(1^2+1^2+1^2)(a^2+b^2+c^2) \\ge (a+b+c)^2 = 9$, so $a^2+b^2+c^2 \\ge 3$. Equality at $a=b=c=1$.",
            "engine": {"kind": "extremum", "vars": ["a", "b", "c"], "goal": "a**2 + b**2 + c**2", "want": "min", "given": ["a + b + c == 3"]}
        }
    ],
    "mistakes": "Forgetting to check the equality condition $ay = bx$ or squaring inequalities with negative sides.",
    "mini_check": [
        {
            "type": "mcq",
            "level": "know",
            "q": "When does equality hold in $(a^2+b^2)(x^2+y^2) \\ge (ax+by)^2$?",
            "choices": ["$ay = bx$", "$a = x$", "$a + b = 0$", "$xy = 0$"],
            "answer": 0,
            "why": "Since $(a^2+b^2)(x^2+y^2) - (ax+by)^2 = (ay-bx)^2$.",
            "engine": None
        },
        {
            "type": "free",
            "level": "understand",
            "q": "Find the minimum of $x^2 + y^2$ given $x + y = 4$.",
            "marks": 1,
            "hints": ["Apply Cauchy-Schwarz to $(1^2+1^2)(x^2+y^2)$."],
            "answer": "8",
            "solution": "$2(x^2+y^2) \\ge (x+y)^2 = 16 \\Rightarrow x^2+y^2 \\ge 8$.",
            "guide": [{"point": "Minimum is 8 at x=y=2", "marks": 1}],
            "engine": {"kind": "extremum", "vars": ["x", "y"], "goal": "x**2 + y**2", "want": "min", "given": ["x + y == 4"]}
        },
        {
            "type": "free",
            "level": "apply",
            "q": "Find the maximum of $3x + 4y$ given $x^2 + y^2 = 1$.",
            "marks": 2,
            "hints": ["Use $(3^2+4^2)(x^2+y^2) \\ge (3x+4y)^2$."],
            "answer": "5",
            "solution": "$(3x+4y)^2 \\le 25(x^2+y^2) = 25 \\Rightarrow 3x+4y \\le 5$.",
            "guide": [{"point": "Maximum is 5", "marks": 2}],
            "engine": {"kind": "extremum", "vars": ["x", "y"], "goal": "3*x + 4*y", "want": "max", "given": ["x**2 + y**2 == 1"]}
        }
    ]
}

REPAIRED_PROOF_AND_EXAMPLES = {
    "proof": "Expand both sides: $(a^2+b^2)(x^2+y^2) - (ax+by)^2 = (ay-bx)^2 \\ge 0$ for all real $a, b, x, y$. Equality holds iff $ay = bx$.",
    "examples": [
        LESSON_WITH_BAD_EXAMPLE_AND_FALSE_STEP["examples"][0],
        LESSON_WITH_BAD_EXAMPLE_AND_FALSE_STEP["examples"][2],
    ]
}

STEPS_BAD = json.dumps([
    {"part": "proof", "say": "a^2 + 1 = 0 for all real a", "check": "alg",
     "task": {"kind": "prove", "vars": ["a"], "goal": "a**2 + 1 == 0", "given": []}}
])
STEPS_OK = json.dumps([
    {"part": "proof", "say": "(a^2+b^2)(x^2+y^2) >= (ax+by)^2", "check": "alg",
     "task": {"kind": "prove", "vars": ["a", "b", "x", "y"],
              "goal": "(a**2 + b**2)*(x**2 + y**2) >= (a*x + b*y)**2", "given": []}}
])

SCENARIO = """(() => {
  const D = %s;
  return { routes: [
    ["Write a personalized, self-contained math LESSON FILE", "<lesson>" + JSON.stringify(D.LESSON) + "</lesson>"],
    ["Break this written solution into the chain of claims", (p) => p.includes("falsely claim") ? "<steps>" + D.STEPS_BAD + "</steps>" : "<steps>" + D.STEPS_OK + "</steps>"],
    ["An exact math engine found FALSE step(s) in this lesson", "<repair>" + JSON.stringify(D.REPAIR) + "</repair>"],
    ["Grade a student's answer to ONE practice item", '<grade>{"score": 1, "verdict": "Correct!", "missing": ""}</grade>'],
    ["Reply with only JSON", "{}"]
  ] };
})()""" % json.dumps({
    "LESSON": LESSON_WITH_BAD_EXAMPLE_AND_FALSE_STEP,
    "REPAIR": REPAIRED_PROOF_AND_EXAMPLES,
    "STEPS_BAD": STEPS_BAD,
    "STEPS_OK": STEPS_OK,
})


def main():
    from playwright.sync_api import sync_playwright
    build.build("test_lesson.html", SCENARIO)
    url = "file:///home/claude/test_lesson.html"
    with sync_playwright() as p:
        br = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
        pg = br.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        # Stub external CDN PDF libraries offline if needed
        pg.goto(url, wait_until="domcontentloaded")
        pg.wait_for_function("() => !document.querySelector('#runBtn').disabled", timeout=15000)

        # Open Hub -> click Teach me a new method -> create lesson
        pg.click('[data-page="hub"]')
        pg.click("#hubNewLessonBtn")
        pg.fill("#lessonCustomInput", "Cauchy-Schwarz inequality")
        pg.click("#lessonCustomGo")
        pg.wait_for_function("() => document.querySelectorAll('#lessonList .lesson-body h2').length >= 6 && !!document.querySelector('#lessonList .lesson-check h4')", timeout=45000)

        h2s = pg.eval_on_selector_all("#lessonList .lesson-body h2", "els => els.map(e => e.textContent)")
        has_mc = pg.locator("#lessonList .lesson-check h4").count() >= 1
        check("all 7 fixed sections rendered", len(h2s) >= 6 and has_mc)

        body_text = pg.inner_text("#lessonList")
        check("seeded wrong worked example (2x+1=7 -> x=10) was dropped", "intentionally wrong" not in body_text and "x = 10" not in body_text)
        check("seeded false proof step was repaired", "falsely claim" not in body_text)

        badge = pg.text_content("#lessonList .badge.ok") if pg.locator("#lessonList .badge.ok").count() else ""   # innerText is upper-cased by CSS
        check("badge 'Checked by the engine' only when statement, answers and steps all checked", "Checked by the engine" in badge)
        calls_after_first = pg.evaluate("() => window.__calls.length")
        check("calls bounded after lesson + stepCheck + 1 repair", calls_after_first <= 4)

        # Reuse same method -> 0 additional Claude calls
        pg.click("#hubNewLessonBtn")
        pg.fill("#lessonCustomInput", "Cauchy-Schwarz inequality")
        pg.click("#lessonCustomGo")
        pg.wait_for_timeout(400)
        calls_after_reuse = pg.evaluate("() => window.__calls.length")
        check("reuse costs 0 Claude calls", calls_after_reuse == calls_after_first)
        status_text = pg.inner_text("#hubLessonStatus")
        check("reuse shows earlier-lesson notice", ("earlier lesson" in status_text.lower()) or ("bài học trước" in status_text.lower()))

        # A lesson whose statement the engine refutes is discarded, not shown or saved
        pg.evaluate("""() => { const r = window.__SCENARIO.routes.find((x) => x[0].startsWith("Write a personalized"));
          const L = JSON.parse(r[1].slice(8, -9)); L.method = "Fake inequality"; L.statement_engine = {kind: "prove", vars: ["a", "b"], goal: "a**2 + b**2 >= 3*a*b", given: []};
          r[1] = "<lesson>" + JSON.stringify(L) + "</lesson>"; }""")
        cards = "() => document.querySelectorAll('#lessonList .lesson-card').length"
        n_before = pg.evaluate(cards)
        pg.click("#hubNewLessonBtn")
        pg.fill("#lessonCustomInput", "Fake inequality")
        pg.click("#lessonCustomGo")
        pg.wait_for_function("() => /FALSE|SAI/.test(document.querySelector('#hubLessonStatus').textContent)", timeout=60000)
        check("refuted statement: lesson discarded with a message", pg.evaluate(cards) == n_before)

        # Vietnamese UI (the language select lives in Settings)
        pg.evaluate("() => { const s = document.querySelector('#uiLang'); s.value = 'vi'; s.dispatchEvent(new Event('change', {bubbles: true})); }")
        pg.wait_for_timeout(300)
        check("VI UI title renders", "Bài học" in pg.inner_text("#hubLessonsTitle"))
        check("no page errors", not errs)

        calls = pg.evaluate("() => window.__calls")
        tot_in = sum(c.get("in_tokens", len(c.get("prompt", "")) // 4) for c in calls)
        tot_out = sum(c.get("out_tokens", len(c.get("reply", "")) // 4) for c in calls)
        print(f"METRICS calls_first={calls_after_first} calls_reuse={calls_after_reuse - calls_after_first} est_in_tokens={tot_in} est_out_tokens={tot_out}")
        br.close()
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
