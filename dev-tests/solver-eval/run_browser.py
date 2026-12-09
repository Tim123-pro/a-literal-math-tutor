"""Run problems.json in real Chrome through the app's engine worker (Pyodide 0.29.5 from the repo's pyodide/).

Setup (paths are relative to a server root ROOT, default /home/claude, served with
`python3 -m http.server 8770 --bind 127.0.0.1 --directory ROOT`):
  ROOT/pyodide            the repo's pyodide/ folder (copy or symlink)
  ROOT/solver-eval/       this folder (bench.html, problems.json) (copy or symlink)
  ROOT/<engine dir>       the engine .py files to test (e.g. a copy of engine-src/)
  ROOT/bench-worker.js    written by this script: the app's own worker (ENGINE_WORKER_SRC in src/js/07-engine-loader.js)
Usage: python3 run_browser.py ENGINE_DIR_NAME OUT.json [--seconds 30] [--label text] [--only id,id] [--port 8770] [--root DIR]
"""
import json, sys, time, argparse, subprocess, os
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))

def extract_worker(root):
    """The worker exactly as the app builds it, so the bench measures the app's own loading and job handling."""
    subprocess.run(["node", os.path.join(HERE, "extract_worker.js"), os.path.join(HERE, "..", "..", "src", "js", "07-engine-loader.js"),
                    os.path.join(root, "bench-worker.js")], check=True)

ap = argparse.ArgumentParser()
ap.add_argument("engine"); ap.add_argument("out")
ap.add_argument("--seconds", type=float, default=30); ap.add_argument("--label", default="")
ap.add_argument("--only", default=""); ap.add_argument("--port", type=int, default=8770)
ap.add_argument("--root", default="/home/claude")
a = ap.parse_args()
extract_worker(a.root)
url = "http://127.0.0.1:%d/solver-eval/bench.html?engine=/%s&worker=/bench-worker.js&seconds=%g&only=%s" % (a.port, a.engine, a.seconds, a.only)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = b.new_page()
    errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(url)
    t0 = time.time(); last = ""
    while not pg.evaluate("window.__done"):
        time.sleep(2)
        txt = pg.inner_text("#log").splitlines()[-1]
        if txt != last: print(txt, flush=True); last = txt
        if time.time() - t0 > 7200: break
    res = pg.evaluate("window.__results"); load = pg.evaluate("window.__load")
    b.close()
json.dump({"label": a.label or a.engine, "seconds": a.seconds, "load_seconds": load, "results": res, "page_errors": errs}, open(a.out, "w"), indent=1, ensure_ascii=False)
print("load %.1f s, %d results, errors %s" % (load or -1, len(res), errs[:2]))
