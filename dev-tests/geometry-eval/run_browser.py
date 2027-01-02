"""Run problems.json in real Chrome through the app's own engine worker (Pyodide 0.29.5 from the repo's pyodide/),
following the app's sequence (pipeline.py): the numbers students get.

Setup (server root ROOT, default /home/claude, served with `python3 -m http.server 8770 --bind 127.0.0.1 --directory ROOT`):
  ROOT/pyodide          the repo's pyodide/ folder (copy or symlink)
  ROOT/geometry-eval/   this folder (copy or symlink)
  ROOT/<engine dir>     the engine .py files to test (e.g. a copy of engine-src/)
  ROOT/bench-worker.js  written by this script from src/js/07-engine-loader.js (the app's own worker)
Usage: python3 run_browser.py ENGINE_DIR_NAME OUT.json [--quick] [--label text] [--only id,id] [--bash-all] [--port 8770] [--root DIR]
"""
import json, os, shutil, sys, time, subprocess
from playwright.sync_api import sync_playwright
from run_native import run_all, args

HERE = os.path.dirname(os.path.abspath(__file__))

class Browser:
    def __init__(self, page): self.pg = page
    def call(self, module, job):
        out, s = self.pg.evaluate("([m, j]) => window.run(0, m, j)", [module, job])
        return out, s
    def start(self, module, job):
        self.pg.evaluate("([m, j]) => window.start(m, j)", [module, job])
        pg = self.pg
        class H:
            def join(_):
                out, s = pg.evaluate("() => window.join()")
                return out, s
            def poll(_):
                r = pg.evaluate("() => window.__bgres || null")
                return (r[0], r[1]) if r else None
        return H()

    def beside(self, mine_job, porism_job, late):
        return tuple(self.pg.evaluate("([m, j, l]) => window.beside(m, j, l)", [mine_job, porism_job, late]))

ap = args()
ap.add_argument("--port", type=int, default=8770); ap.add_argument("--root", default="/home/claude")
a = ap.parse_args()
subprocess.run(["node", os.path.join(HERE, "..", "solver-eval", "extract_worker.js"), os.path.join(HERE, "..", "..", "src", "js", "07-engine-loader.js"),
                os.path.join(a.root, "bench-worker.js")], check=True)
for f in ("src/worker/porism-worker.js", "porism/porism.wasm"):
    shutil.copy(os.path.join(HERE, "..", "..", f), os.path.join(a.root, "bench-" + os.path.basename(f)))
P = json.load(open(os.path.join(HERE, "problems.json")))
url = "http://127.0.0.1:%d/geometry-eval/bench.html?engine=/%s&worker=/bench-worker.js" % (a.port, a.engine)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = b.new_page(); pg.set_default_timeout(600000)
    errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(url)
    t0 = time.time()
    while not pg.evaluate("window.__ready"):
        time.sleep(1)
        if time.time() - t0 > 600: sys.exit("engines did not load")
    load = pg.evaluate("window.__load"); print("engines loaded in %.1f s" % load, flush=True)
    res = run_all(Browser(pg), a, P)
    b.close()
json.dump({"label": a.label or a.engine, "where": "chrome", "quick": a.quick, "flow": a.flow, "bash_all": a.bash_all, "load_seconds": load, "results": res, "page_errors": errs},
          open(a.out, "w"), indent=1, ensure_ascii=False)
print("load %.1f s, %d results, errors %s" % (load, len(res), errs[:2]))
