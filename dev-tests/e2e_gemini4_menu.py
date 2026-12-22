#!/usr/bin/env python3
"""Job 33: the Gemini model menu in a real browser, in both Gemini pages (gemini/byok.html and gemini/index.html).

A fake Google answers (free or paid key). Checked: the menu's order, divider and labels in English and Vietnamese,
locked models, the hint and the notice, "Strongest available" naming the real model, the choice kept after a reload,
and a saved model that Google has retired. `--shots DIR` saves pictures.
"""
import json, os, socket, subprocess, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEY = "AIzaFAKE_menu_test_key_000000000WXYZ"
LIST = ["gemini-4-carbon", "gemini-4-neon", "gemini-helium", "gemini-4-hydrogen", "gemini-4-argon", "gemini-3.1-pro-preview", "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-2.5-pro"]
STATE = {"free": True, "asked": []}
fails = []


def ok(label, cond, detail=""):
    print(("ok   " if cond else "FAIL ") + label + ("" if cond else " — " + str(detail)))
    if not cond:
        fails.append(label)


def google(path, body):
    """(status, content type, text)"""
    if "/models?" in path:
        return 200, "application/json", json.dumps({"models": [{"name": "models/" + i, "displayName": i, "inputTokenLimit": 1048576, "supportedGenerationMethods": ["generateContent"]} for i in LIST]})
    mid = path.split("/models/")[1].split(":")[0]
    STATE["asked"].append(mid)
    if STATE["free"] and any(x in mid for x in ("carbon", "neon", "pro")):
        return 429, "application/json", json.dumps({"error": {"code": 429, "status": "RESOURCE_EXHAUSTED", "message": "You exceeded your current quota.\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 0, model: %s\nPlease retry in 10h1m2.5s." % mid}})
    out = {"candidates": [{"content": {"parts": [{"text": "Solving $x + 1 = 3$ gives $x = 2$.\n<final>x = 2</final>"}]}, "finishReason": "STOP"}], "usageMetadata": {"promptTokenCount": 1200, "candidatesTokenCount": 300}}
    if "stream" in path:
        return 200, "text/event-stream", "data: " + json.dumps(out) + "\n\n"
    return 200, "application/json", json.dumps(out)


class Fake(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def answer(self):
        n = int(self.headers.get("content-length") or 0)
        st, ct, text = google(self.path, self.rfile.read(n))
        self.send_response(st); self.send_header("Content-Type", ct); self.end_headers(); self.wfile.write(text.encode())
    do_GET = do_POST = answer


def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p


MENU = """() => { const s = document.querySelector('#modelSel');
  return { value: s.value, top: Array.from(s.children).filter(x => x.tagName === 'OPTION').map(o => o.textContent),
    group: s.querySelector('optgroup') ? s.querySelector('optgroup').label : '', older: Array.from(s.querySelectorAll('optgroup option')).map(o => o.textContent),
    grey: Array.from(s.options).filter(o => o.style.color).map(o => o.value), hint: document.querySelector('#modelHint').textContent, link: document.querySelector('#modelLink').textContent,
    notice: document.querySelector('#storeAlert').hidden ? '' : document.querySelector('#storeAlert span').textContent, desc: document.querySelector('[data-i18n="setSaveUsageDesc"]').textContent }; }"""


def lang(pg, l):
    pg.evaluate("(l) => { const s = document.querySelector('#uiLang'); s.value = l; s.dispatchEvent(new Event('change')); }", l)
    pg.wait_for_timeout(200)


def check(pw, name, url, shots, own):
    b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    cx = b.new_context(viewport={"width": 412, "height": 900}, device_scale_factor=2)
    errs = []

    def route(r):
        u = r.request.url
        if u.startswith("http://127.0.0.1"):
            return r.continue_()
        if u.startswith("https://generativelanguage.googleapis.com"):
            if r.request.method == "OPTIONS":
                return r.fulfill(status=200, headers={"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, x-goog-api-key"})
            st, ct, text = google(u, None)
            return r.fulfill(status=st, content_type=ct, headers={"Access-Control-Allow-Origin": "*"}, body=text)
        return r.abort()
    cx.route("**/*", route)
    pg = cx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))

    def fresh():
        pg.goto(url); pg.wait_for_function("() => !document.querySelector('#runBtn').disabled")
        pg.evaluate("() => { const f = document.querySelector('#frSkipBtn, #frSkip'); if (f && f.offsetParent) f.click(); if (document.querySelector('#settings').hidden) document.querySelector('#settingsToggle').click(); }")
        pg.wait_for_timeout(300)
    STATE.update(free=False); STATE["asked"].clear()
    fresh(); lang(pg, "en")
    if own:
        pg.fill("#byokKeyInput", KEY); pg.click("#byokSaveBtn"); pg.wait_for_timeout(500)
    m = pg.evaluate(MENU)
    ok(name + " EN: order before the divider", m["top"] == ["Strongest available (Gemini 4 Carbon)", "Gemini 4 Carbon", "Gemini 4 Neon", "Gemini Helium", "Gemini 4 Hydrogen"], m)
    ok(name + " EN: older models under the divider", m["group"] == "Older models" and m["older"] == ["Gemini 3.1 Pro Preview", "Gemini 3.8 Flash", "Gemini 3.6 Flash", "Gemini 3.5 Flash-Lite"], m)
    ok(name + " EN: the save-usage text names today's models", "Carbon, Neon" in m["desc"] and "Helium" in m["desc"], m["desc"])
    if shots: pg.locator("#settings").screenshot(path=os.path.join(shots, name.replace(" ", "-") + "-paid-en.png"))
    pg.select_option("#modelSel", "gemini-4-neon"); fresh()
    m = pg.evaluate(MENU)
    ok(name + ": the choice is kept after a reload", m["value"] == "gemini-4-neon" and "Gemini 4 Neon" in m["link"] and m["hint"].startswith("Almost as strong as Carbon"), m)
    pg.evaluate("() => localStorage.setItem('mpt-model', 'gemini-2.5-pro')"); fresh()
    m = pg.evaluate(MENU)
    ok(name + ": a retired saved model goes back to Strongest and says so", m["value"] == "strongest" and "isn't available any more" in m["notice"], m)
    pg.evaluate("() => { document.querySelector('#storeAlert').hidden = true; }"); fresh()
    ok(name + ": ... only once", pg.evaluate(MENU)["notice"] == "")

    # a free key: one Fast solve is enough for Google to say so when Carbon is picked; Fast itself uses the fast model
    STATE.update(free=True); STATE["asked"].clear()
    lang(pg, "vi")
    pg.evaluate("""() => { const r = document.querySelector('input[name="solveMode"][value="normal"]'); if (r) r.click();
      ['useWeb', 'useAG', 'saveUsage'].forEach((i) => { const c = document.getElementById(i); if (c && c.checked) c.click(); });
      document.querySelector('#problem').value = 'Solve x + 1 = 3'; document.querySelector('#runBtn').click(); }""")
    try:
        pg.wait_for_function("() => /gói miễn phí/.test(document.querySelector('#storeAlert span').textContent)", timeout=20000)
        pg.wait_for_function("() => document.querySelector('#modelSel').querySelector('option').textContent.includes('Helium')", timeout=8000)
    except Exception as e:
        print("  (no notice)", STATE["asked"], pg.evaluate("() => document.querySelector('#status').textContent"), e.__class__.__name__)
    pg.evaluate("() => { const n = document.querySelector('[data-page=solve]'); if (n) n.click(); if (document.querySelector('#settings').hidden) document.querySelector('#settingsToggle').click(); }")
    m = pg.evaluate(MENU)
    ok(name + " VI: told in plain words", m["notice"].startswith("Key này thuộc gói miễn phí của Google, không dùng được Gemini 4 Carbon, nên Gemini Helium đã trả lời."), m["notice"])
    ok(name + " VI: Strongest names Helium; paid models listed, greyed, labelled", m["top"] == ["Mạnh nhất hiện có (Gemini Helium)", "Gemini 4 Carbon (cần key trả phí)", "Gemini 4 Neon (cần key trả phí)", "Gemini Helium", "Gemini 4 Hydrogen"]
       and m["group"] == "Mô hình đời trước" and m["grey"] == ["gemini-4-carbon", "gemini-4-neon", "gemini-3.1-pro-preview"], m)
    ok(name + ": Carbon was asked once, Neon never", STATE["asked"].count("gemini-4-carbon") == 1 and "gemini-4-neon" not in STATE["asked"], STATE["asked"])
    pg.select_option("#modelSel", "gemini-4-neon"); m = pg.evaluate(MENU)
    ok(name + " VI: picking a locked model says who answers instead", m["hint"] == "Cần key trả phí. Với key này, Gemini Helium sẽ trả lời thay.", m["hint"])
    if shots: pg.wait_for_timeout(300); pg.locator("#settings").screenshot(path=os.path.join(shots, name.replace(" ", "-") + "-free-vi.png")); pg.evaluate("() => scrollTo(0,0)"); pg.screenshot(path=os.path.join(shots, name.replace(" ", "-") + "-notice.png"))
    ok(name + ": no script errors", not errs, errs[:3])
    b.close()


def main():
    shots = sys.argv[sys.argv.index("--shots") + 1] if "--shots" in sys.argv else None
    if shots: os.makedirs(shots, exist_ok=True)
    fake = ThreadingHTTPServer(("127.0.0.1", 0), Fake); threading.Thread(target=fake.serve_forever, daemon=True).start()
    p1, p2 = free_port(), free_port()
    env = dict(os.environ, PORT=str(p1), GEMINI_API_KEY=KEY, GEMINI_BASE_URL="http://127.0.0.1:%d" % fake.server_port, RATE_LIMIT_RPM="500", DEVICE_DAILY_CALL_CAP="500", DEVICE_DAILY_COST_CAP_USD="50", DAILY_COST_CAP_USD="50")
    srv = subprocess.Popen(["node", os.path.join(ROOT, "gemini/server/server.js")], env=env, stdout=subprocess.DEVNULL)
    stat = subprocess.Popen([sys.executable, "-m", "http.server", str(p2), "--bind", "127.0.0.1", "-d", os.path.join(ROOT, "gemini")], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.5)
    try:
        with sync_playwright() as pw:
            check(pw, "own key", "http://127.0.0.1:%d/byok.html" % p2, shots, True)
            check(pw, "server", "http://127.0.0.1:%d/" % p1, shots, False)
    finally:
        srv.terminate(); stat.terminate(); fake.shutdown()
    print("%d FAILED" % len(fails) if fails else "ALL PASS")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
