from playwright.sync_api import sync_playwright
URL = "file:///home/claude/test-mats.html"; D = "/home/claude/tests/mats/"
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(viewport={"width": 1100, "height": 1000}); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(URL); pg.evaluate("localStorage.clear(); localStorage.setItem('mpt-lang','vi')"); pg.reload(); pg.wait_for_timeout(2500)
    print("button:", pg.inner_text("label[for=matsFile]"))
    pg.set_input_files("#matsFile", [D + f for f in ["typed.pdf", "scanned.pdf", "notes.docx", "photo.png", "summary.txt", "old.doc"]])
    for i in range(120):
        pg.wait_for_timeout(500)
        if not pg.query_selector(".mat.reading .mat-meta"): break
    rows = pg.evaluate("[...document.querySelectorAll('#matsList li')].map(li => li.querySelector('.mat-name').textContent + ' | ' + (li.querySelector('.mat-meta, .coach-err')||{}).textContent)")
    print("1 documents:"); [print("   ", r) for r in rows]
    print("   note:", pg.inner_text("#matsNote"))
    calls = lambda needle: pg.evaluate("(n) => window.__calls.filter(c => (c.prompt||'').includes(n))", needle)
    print("   Claude reads (scans/photos):", len(calls("of a student's study material")), "| summaries:", len(calls("A student uploaded this study material")))
    word = [c for c in calls("A student uploaded this study material") if "notes.docx" in c["prompt"]]
    print("   Word text reached the summary:", bool(word) and "đặt điều kiện" in word[0]["prompt"], "| typed PDF text (no Claude read):", any("trong trái, ngoài cùng" in c["prompt"] for c in calls("A student uploaded this study material")))
    # solve the demo inequality with the documents
    def solve(text):
        n0 = len(calls("You are a strict examiner"))
        pg.fill("#problem", text); pg.click("#runBtn")
        for i in range(120):
            pg.wait_for_timeout(500)
            if len(calls("You are a strict examiner")) > n0: break
        pg.wait_for_timeout(800)
    solve("Giải bất phương trình $\\frac{1}{x-1}+\\frac{1}{x+1}\\ge\\frac{2}{x}$.")
    sp = calls("You are an outstanding, careful mathematics teacher")[-1]["prompt"]; pp = calls("experienced mathematics teacher who knows school curricula")[-1]["prompt"]; vp = calls("You are a strict examiner")[-1]["prompt"]
    ex = sp.split("PASSAGES FROM THE MATERIALS MOST RELATED TO THIS PROBLEM:")[1].split("MATERIALS FIRST")[0] if "PASSAGES FROM" in sp else ""
    print("2 solve prompt: materials", "THE STUDENT'S OWN MATERIALS" in sp, "| rule", "MATERIALS FIRST" in sp and "Ngoài tài liệu" in sp, "| excerpts", len(ex), "chars, top passage:", ex.strip().split("\n")[0][:60])
    print("   passages include Ví dụ 3 and the sign-chart method:", "Ví dụ 3" in ex, "bảng xét dấu" in ex, "| unrelated Vi-ét passage left out:", "Vi-ét" not in ex)
    print("   profile prompt uses the documents:", "THE STUDENT'S OWN MATERIALS" in pp, "| checker checks it:", "outside the materials" in vp)
    print("   profile shown:", pg.inner_text("#profileSummary")[-120:])
    # untick everything: same problem is solved again without documents (not reused)
    for i in range(len(pg.query_selector_all("#matsList li:not(.reading) input[type=checkbox]"))):
        pg.locator("#matsList li:not(.reading) input[type=checkbox]").nth(i).uncheck(); pg.wait_for_timeout(150)
    n_solve = len(calls("You are an outstanding, careful mathematics teacher"))
    solve("Giải bất phương trình $\\frac{1}{x-1}+\\frac{1}{x+1}\\ge\\frac{2}{x}$.")
    sp2 = calls("You are an outstanding, careful mathematics teacher")
    print("3 no documents ticked: solved again (not reused):", len(sp2) > n_solve, "| materials in prompt:", "THE STUDENT'S OWN MATERIALS" in sp2[-1]["prompt"], "| note:", pg.inner_text("#matsNote")[:60])
    # reload: the list and ticks persist; tick only the Word notes and solve a radical equation
    pg.wait_for_timeout(1000); pg.reload(); pg.wait_for_timeout(3000)
    print("4 after reload:", pg.evaluate("[...document.querySelectorAll('#matsList li')].map(li => li.querySelector('.mat-name').textContent + (li.querySelector('input').checked ? ' ✓' : ''))"))
    pg.locator("#matsList li", has_text="notes.docx").locator("input").check(); pg.wait_for_timeout(300)
    solve("Giải phương trình $\\sqrt{x+3} = x - 3$.")
    sp3 = calls("You are an outstanding, careful mathematics teacher")[-1]["prompt"]
    ex3 = sp3.split("PASSAGES FROM THE MATERIALS MOST RELATED TO THIS PROBLEM:")[1].split("MATERIALS FIRST")[0] if "PASSAGES FROM" in sp3 else ""
    print("   only notes.docx used:", "notes.docx" in sp3 and "typed.pdf" not in sp3, "| its passage (text reloaded from storage):", "bình phương hai vế" in ex3)
    # remove a document
    pg.once("dialog", lambda d: d.accept())
    pg.locator("#matsList li", has_text="summary.txt").locator("button.danger").click(); pg.wait_for_timeout(800)
    print("5 removed: list now", len(pg.query_selector_all("#matsList li")), "| stored text parts left for it:", pg.evaluate("Object.keys(JSON.parse(localStorage.getItem('mockdb')||'{}')).filter(k => k.includes('/kv/mat-')).length"))
    pg.screenshot(path="/tmp/mats.png", clip={"x": 0, "y": 150, "width": 1100, "height": 620})
    print("errors:", errs); b.close()
