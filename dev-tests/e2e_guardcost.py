from playwright.sync_api import sync_playwright
import json
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = b.new_context().new_page()
    pg.goto("http://127.0.0.1:8770/test-guardcost.html"); pg.wait_for_timeout(2500)
    r = pg.evaluate("""async () => {
      const suite = JSON.parse(document.querySelector('#selftest-suite').textContent);
      const t = suite.find(x => /core engine/.test(x.name));
      await window.__ALG.start();
      const out = [];
      for (const ng of [true, false, true, false]) {
        const s0 = performance.now();
        const r = await window.__ALG.run(Object.assign({}, t.job, { _noguard: ng }), 240000);
        out.push([ng, ((performance.now() - s0)/1000).toFixed(2), (r.results||[]).map(x=>x.status).join('/')]);
      }
      const j2 = { mode: 'solve', seconds: 20, tasks: suite.find(x => /Nesbitt and/.test(x.name)).job.tasks };
      for (const ng of [true, false, true, false]) { const s0 = performance.now(); await window.__ALG.run(Object.assign({}, j2, { _noguard: ng }), 240000); out.push(['solve', ng, ((performance.now() - s0)/1000).toFixed(2)]); }
      return out;
    }""")
    for x in r: print(x)
    b.close()
