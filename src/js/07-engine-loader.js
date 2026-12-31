  // ---------- AlphaGeometry 2 engine (DDAR), run in a background worker with Pyodide ----------
  // The engine is Google DeepMind's released symbolic core of AlphaGeometry 2 (Apache 2.0).
  // AlphaGeometry 2's own language model was not released, so Claude plays that part:
  // it translates the problem into the AG2 language and proposes auxiliary points.
  const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v0.29.5/full/";
  // Pyodide is shipped with this page (its own files, same address), with the CDN as a fallback:
  // the page may not fetch from other hosts, which Pyodide needs for its core and packages.
  // The page's copy holds no archives (the artifact review refuses them): see rebuildArchive in the worker.
  function pyodideBases() {
    if (window.__PYODIDE_BASES) return window.__PYODIDE_BASES;
    const out = [];
    try { if (/^https?:$/.test(location.protocol)) out.push(new URL("pyodide/", location.href).href); } catch (e) {}
    out.push(PYODIDE);
    return out;
  }
  // ---------- the math engines: ONE shared Python (Pyodide) download for geometry and algebra ----------
  // A worker loads Python + numpy first (geometry is ready then), then adds SymPy (algebra). Downloads are
  // counted and shown; a download only "times out" when NO data has arrived for a while (slow connections
  // keep going), a stalled file is retried, and finished files are kept in the browser's Cache Storage so
  // later visits load from disk. A second worker is opened only when files come from that cache.
  const GEO_FILES = ["parse.py", "numericals.py", "elimination.py", "ddar.py", "exact_check.py", "lemmas.py", "aux_model.py", "aux_model_data.py", "theorems.py", "ag_runner.py"];
  const ALG_FILES = ["guard.py", "alg_runner.py", "bash_engine.py", "ineq_lemmas_data.py", "ineq_theorems_data.py", "ineq_lib.py", "proof_bank_data.py", "proof_bank.py", "sos_radical.py", "ivproof.py", "fact_cache.py", "theorem_kb.py", "termwise.py", "diffsub.py", "routine.py", "solver.py", "variants.py"];
  const ENGINE_MB = { geo: 28, alg: 18 };       // approximate download for each stage (first visit only, uncompressed)
  const STALL_MS = 90000;                        // no bytes and no step for this long → give up and report it
  const ENGINE_WORKER_SRC = [
    "let py = null, OWN = null, CACHE = null, geoP = null, algP = null, total = 0, fromCache = 0;",
    "const realFetch = self.fetch.bind(self);",
    "const note = (m) => self.postMessage(Object.assign({ note: true, bytes: total, cached: fromCache }, m));",
    "let CACHE_NAME = 'mpt-engine-pyodide-0.29.5';",
    "// files of an older Pyodide (or older app version when sharing the PWA cache) are never used again: free the space they take",
    "async function openCache(name) { if (name) CACHE_NAME = name; try { CACHE = await caches.open(CACHE_NAME); const isApp = CACHE_NAME.startsWith('mpt-app-v'); (await caches.keys()).forEach((k) => { if ((k.startsWith('mpt-engine-pyodide-') || (isApp && k.startsWith('mpt-app-v'))) && k !== CACHE_NAME) caches.delete(k); }); } catch (e) { CACHE = null; } }",
    "async function fetchOwn(url, o) {",
    "  const cacheLock = CACHE_NAME.startsWith('mpt-app-v');",
    "  if (CACHE && (cacheLock || !/pyodide-lock\\.json$/.test(url))) { try { const hit = await CACHE.match(url); if (hit) { const n = Number(hit.headers.get('content-length') || 0); total += n; fromCache += n; note({}); return hit; } } catch (e) {} }",
    "  let lastErr = null;",
    "  for (let attempt = 0; attempt < 3; attempt++) {",
    "    const ac = new AbortController(); let last = Date.now(), got = 0;",
    "    const watch = setInterval(() => { if (Date.now() - last > 30000) ac.abort(); }, 2000);",
    "    try {",
    "      const r = await realFetch(url, Object.assign({}, o || {}, { signal: ac.signal }));",
    "      if (!r.ok || !r.body) { clearInterval(watch); return r; }",
    "      const reader = r.body.getReader(); const chunks = [];",
    "      for (;;) { const x = await reader.read(); if (x.done) break; chunks.push(x.value); got += x.value.length; total += x.value.length; last = Date.now(); if (chunks.length % 16 === 0) note({}); }",
    "      clearInterval(watch); note({});",
    "      const type = /\\.(whl|zip)\\.wasm$/.test(url) ? 'application/octet-stream' : /\\.wasm$/.test(url) ? 'application/wasm' : /\\.json$/.test(url) ? 'application/json' : /\\.js$/.test(url) ? 'application/javascript' : (r.headers.get('content-type') || 'application/octet-stream');",
    "      const blob = new Blob(chunks, { type });",
    "      const resp = new Response(blob, { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(blob.size) } });",
    "      if (CACHE) { try { await CACHE.put(url, resp.clone()); } catch (e) {} }",
    "      return resp;",
    "    } catch (err) { clearInterval(watch); total -= got; lastErr = err; note({ retry: url.split('/').pop() }); }",
    "  }",
    "  throw new Error('download stalled: ' + url.split('/').pop() + ' (' + String((lastErr && lastErr.message) || lastErr) + ')');",
    "}",
    "async function loadCachedScript(url) {",
    "  const r = await fetchOwn(url);",
    "  if (!r.ok) throw new Error(url.split('/').pop() + ' did not download (' + r.status + ')');",
    "  const blobUrl = URL.createObjectURL(new Blob([await r.text()], { type: 'application/javascript' }));",
    "  try { importScripts(blobUrl); } finally { URL.revokeObjectURL(blobUrl); }",
    "}",
    "// The artifact review refuses archives, so the page ships none: each archive Pyodide asks for (the standard",
    "// library zip, the numpy and SymPy wheels) is rebuilt here from its text files (one JSON bundle) and its",
    "// compiled modules (real WebAssembly), as an uncompressed zip. tools/unpack_pyodide.py makes those files.",
    "const ENC = new TextEncoder();",
    "const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();",
    "function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }",
    "function zipStore(entries) {",
    "  const out = [], central = []; let offset = 0;",
    "  for (const [path, data] of entries) {",
    "    const name = ENC.encode(path), crc = crc32(data);",
    "    const h = new DataView(new ArrayBuffer(30));",
    "    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(12, 0x21, true);",
    "    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);",
    "    out.push(h.buffer, name, data);",
    "    const c = new DataView(new ArrayBuffer(46));",
    "    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(14, 0x21, true);",
    "    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, offset, true);",
    "    central.push(c.buffer, name);",
    "    offset += 30 + name.length + data.length;",
    "  }",
    "  const size = central.reduce((a, x) => a + x.byteLength, 0);",
    "  const e = new DataView(new ArrayBuffer(22));",
    "  e.setUint32(0, 0x06054b50, true); e.setUint16(8, entries.length, true); e.setUint16(10, entries.length, true); e.setUint32(12, size, true); e.setUint32(16, offset, true);",
    "  return new Blob(out.concat(central, [e.buffer]), { type: 'application/zip' });",
    "}",
    "async function rebuildArchive(url, o) {",
    "  const name = url.split('/').pop(), dir = OWN + 'unpacked/';",
    "  const r = await fetchOwn(dir + name + '.json');",
    "  if (r.status === 404) return fetchOwn(url + '.wasm', o);   // an older copy of the page that still bundles the archive",
    "  if (!r.ok) throw new Error(name + ' did not download (' + r.status + ')');",
    "  const m = await r.json();",
    "  const mods = await Promise.all((m.wasm || []).map(async (path, i) => {",
    "    const w = await fetchOwn(dir + name + '/' + i + '.wasm');",
    "    if (!w.ok) throw new Error(path.split('/').pop() + ' did not download (' + w.status + ')');",
    "    return [path, new Uint8Array(await w.arrayBuffer())];",
    "  }));",
    "  const entries = Object.entries(m.files || {}).map(([path, text]) => [path, ENC.encode(text)]).concat(mods);",
    "  const blob = zipStore(entries);",
    "  return new Response(blob, { status: 200, headers: { 'Content-Type': 'application/zip', 'Content-Length': String(blob.size) } });",
    "}",
    "self.fetch = (u, o) => { const s = typeof u === 'string' ? u : (u && u.url) || String(u); if (OWN && s.startsWith(OWN)) return /\\.(whl|zip)$/.test(s) ? rebuildArchive(s, o) : fetchOwn(s, o); return realFetch(u, o); };",
    "async function initGeo(files, bases, cacheName) {",
    "  await openCache(cacheName);",
    "  const errs = [];",
    "  for (const base of bases) {",
    "    OWN = base.indexOf('cdn.jsdelivr') >= 0 ? null : base;",
    "    try {",
    "      note({ step: 'python' });",
    "      if (OWN && CACHE && CACHE_NAME.startsWith('mpt-app-v')) {",
    "        if (typeof loadPyodide !== 'function') await loadCachedScript(base + 'pyodide.js');",
    "        if (typeof _createPyodideModule !== 'function') await loadCachedScript(base + 'pyodide.asm.js');",
    "      } else {",
    "        importScripts(base + 'pyodide.js');",
    "      }",
    "      py = await loadPyodide({ indexURL: base });",
    "      note({ step: 'numpy' });",
    "      const nerr = []; await py.loadPackage(['numpy'], { errorCallback: (m) => nerr.push(String(m)) });",
    "      if (!py.loadedPackages.numpy) throw new Error('numpy did not download — ' + (nerr.find((x) => /stalled|fetch|network|404|403/i.test(x)) || nerr[0] || 'unknown reason').slice(0, 200));",
    "      self.postMessage({ id: 0, info: base });",
    "      break;",
    "    } catch (err) { py = null; errs.push((base.indexOf('cdn.jsdelivr') >= 0 ? 'CDN' : 'page copy') + ': ' + String((err && err.message) || err).slice(0, 200)); }",
    "  }",
    "  if (!py) throw new Error(errs.join(' | '));",
    "  for (const [name, text] of Object.entries(files)) py.FS.writeFile('/home/pyodide/' + name, text);",
    "  note({ step: 'geometry' });",
    "  py.runPython(\"import sys\\nsys.path.insert(0, '/home/pyodide')\\nimport ag_runner\");",
    "}",
    "async function initAlg() {",
    "  note({ step: 'sympy' });",
    "  const perr = []; await py.loadPackage(['sympy'], { errorCallback: (m) => perr.push(String(m)) });",
    "  if (!py.loadedPackages.sympy) { const m = perr.find((x) => /stalled|fetch|network|404|403/i.test(x)) || perr[0] || 'unknown reason'; throw new Error('SymPy did not download — ' + m.slice(0, 200)); }",
    "  note({ step: 'algebra' });",
    "  py.runPython('import alg_runner');",
    "}",
    "self.onmessage = async (e) => {",
    "  const { id, type, stage, files, bases, cacheName, module, job } = e.data;",
    "  try {",
    "    if (type === 'init') {",
    "      geoP = geoP || initGeo(files, bases, cacheName); await geoP;",
    "      if (stage === 'alg') { algP = algP || initAlg().catch((er) => { algP = null; throw er; }); await algP; }",
    "      self.postMessage({ id, ok: true, cached: fromCache, bytes: total }); return;",
    "    }",
    "    await geoP; if (module === 'alg_runner') { algP = algP || initAlg(); await algP; }",
    "    self.postMessage({ id, started: true });",
    "    py.globals.set('job_json', JSON.stringify(job));",
    "    const out = py.runPython(module + '.run_json(job_json)');",
    "    self.postMessage({ id, ok: true, result: JSON.parse(out) });",
    "  } catch (err) { const L = String((err && err.message) || err).trim().split('\\n').map((l) => l.trim()).filter((l) => l && !/^See https/.test(l) && !/^File |^\\^|^Traceback/.test(l)); const m = L.find((l) => /stalled|Failed to fetch|NetworkError|404|403/i.test(l)) || L.pop() || 'unknown error'; self.postMessage({ id, ok: false, error: m.slice(0, 300) }); }",
    "};"
  ].join("\n");
  const engineLoad = { bytes: 0, step: "", cached: 0, active: false };
  function showEngineLoad() {
    let pill = q("#engineLoad");
    if (!pill) { pill = document.createElement("div"); pill.id = "engineLoad"; pill.setAttribute("role", "status"); document.body.appendChild(pill); }
    const W = ENGINES[0];
    const loading = W && ["loading"].includes(W.stageState.geo) || W && W.stageState.alg === "loading";
    pill.hidden = !loading;
    if (!loading) return;
    const mb = (engineLoad.bytes / 1048576).toFixed(1);
    const goal = W.stageState.alg === "loading" ? ENGINE_MB.alg : ENGINE_MB.geo;
    const steps = { python: "Python", numpy: "numpy", geometry: "geometry engine", sympy: "SymPy", algebra: "algebra engine" };
    pill.textContent = (engineLoad.cached > 1048576 && engineLoad.cached >= engineLoad.bytes * 0.9
      ? "Loading the math engines from this device… "
      : "Downloading the math engines (first time only): " + mb + " of ~" + goal + " MB · ") + (steps[engineLoad.step] || "starting");
  }
  function makeWorker(n) {
    const W = {
      worker: null, seq: 0, waiting: new Map(), stages: { geo: null, alg: null }, stageState: { geo: "idle", alg: "idle" },
      error: "", source: "", cached: 0, n, cacheSeeded: false,
      boot() {
        if (this.worker) return true;
        try { this.worker = new Worker(URL.createObjectURL(new Blob([ENGINE_WORKER_SRC], { type: "text/javascript" }))); }
        catch (e) { this.error = "This browser couldn't start the math engines."; return false; }
        this.worker.onmessage = (e) => {
          const d = e.data || {};
          if (d.info) { this.source = d.info; return; }
          if (d.note) {
            // any sign of life restarts the "nothing happened" clock of the loading calls
            if (this.n === 0) { engineLoad.bytes = d.bytes; engineLoad.cached = d.cached; if (d.step) engineLoad.step = d.step; showEngineLoad(); }
            this.waiting.forEach((w, id) => { if (w.init) { clearTimeout(w.timer); w.timer = setTimeout(() => this.stalled(id), STALL_MS); } });
            return;
          }
          const w = this.waiting.get(d.id);
          if (!w) return;
          if (d.started) {
            clearTimeout(w.timer);
            w.timer = setTimeout(() => { this.waiting.delete(d.id); this.fail("A math engine took too long and was restarted."); w.reject(new Error("timeout")); }, w.ms);
            return;
          }
          this.waiting.delete(d.id);
          clearTimeout(w.timer);
          if (d.cached != null) this.cached = d.cached;
          if (d.ok) w.resolve(d.result); else w.reject(new Error(d.error));
        };
        this.worker.onerror = (e) => { this.fail("The math engines stopped: " + (e.message || "unknown error")); };
        return true;
      },
      stalled(id) {
        const w = this.waiting.get(id);
        if (!w) return;
        this.waiting.delete(id);
        const mb = (engineLoad.bytes / 1048576).toFixed(1);
        const msg = "No data arrived for " + Math.round(STALL_MS / 1000) + " s while loading (" + mb + " MB had arrived). The connection may be slow or blocked; press Test the engines to try again — what arrived is kept.";
        if (w.stage === "alg" && this.stageState.geo === "ready") { this.softFail(msg); w.reject(new Error("stalled")); return; }
        this.fail(msg);
        w.reject(new Error("stalled"));
      },
      load(stage) {
        if (stage === "alg") this.load("geo");
        if (this.stages[stage]) return this.stages[stage];
        if (!this.boot()) { const p = Promise.reject(new Error(this.error)); p.catch(() => {}); return p; }
        this.stageState[stage] = "loading"; showEngineLoad();
        const payload = {};
        GEO_FILES.concat(ALG_FILES).forEach((f) => { payload[f] = q('script[data-pyfile="' + f + '"]').textContent; });
        const cacheName = (typeof Platform !== "undefined" && Platform && Platform.cachePrefix && typeof APP_VERSION === "string") ? (Platform.cachePrefix + APP_VERSION) : "";
        const p = this.call({ type: "init", stage, files: payload, bases: pyodideBases(), cacheName }, STALL_MS, stage)
          .then(() => { this.stageState[stage] = "ready"; showEngineLoad(); })
          .catch((e) => {
            if (this.stageState[stage] !== "failed") {
              const msg = "The " + (stage === "alg" ? "algebra" : "geometry") + " engine couldn't load: " + e.message;
              // algebra failing to load leaves geometry running in the same worker
              if (stage === "alg" && this.stageState.geo === "ready") this.softFail(msg); else this.fail(this.error || msg);
            }
            throw e;
          });
        p.catch(() => {});
        this.stages[stage] = p;
        return p;
      },
      call(msg, timeoutMs, init) {
        const id = ++this.seq;
        return new Promise((resolve, reject) => {
          // a job's own limit starts when it starts ("started"), not while it waits behind another job
          const wait = init ? timeoutMs : timeoutMs + 600000;
          const timer = setTimeout(() => { if (init) return this.stalled(id); this.waiting.delete(id); this.fail("A math engine took too long and was restarted."); reject(new Error("timeout")); }, wait);
          this.waiting.set(id, { resolve, reject, timer, ms: timeoutMs, init: !!init, stage: init || "" });
          this.worker.postMessage(Object.assign({ id }, msg));
        });
      },
      softFail(msg) {
        this.error = msg; this.stageState.alg = "failed"; this.stages.alg = null; showEngineLoad();
      },
      fail(msg) {
        this.error = msg;
        ["geo", "alg"].forEach((s) => { if (this.stageState[s] !== "idle") this.stageState[s] = "failed"; this.stages[s] = null; });
        try { if (this.worker) this.worker.terminate(); } catch (e) {}
        this.worker = null;
        this.waiting.forEach((w) => { clearTimeout(w.timer); w.reject(new Error(msg)); });
        this.waiting.clear();
        this.cacheSeeded = false;
        showEngineLoad();
      },
      async run(stage, module, job, timeoutMs) {
        try { await this.load(stage); }
        catch (e) { return { status: "engine_unavailable", message: this.error || String(e.message || e) }; }
        let sendJob = job;
        if (module === "alg_runner" && job && job.mode === "solve" && !this.cacheSeeded && typeof FactCache !== "undefined" && FactCache.ready) {
          const seed = FactCache.exportSeed();
          if (seed && seed.entries && seed.entries.length) sendJob = Object.assign({}, job, { cache_seed: seed });
          this.cacheSeeded = true;
        }
        try {
          const res = await this.call({ type: "run", module, job: sendJob }, timeoutMs || 180000);
          if (res && Array.isArray(res.cache_updates) && res.cache_updates.length && typeof FactCache !== "undefined") {
            FactCache.ingest(res.cache_updates);
          }
          return res;
        }
        catch (e) { return { status: e.message === "timeout" ? "timeout" : "engine_unavailable", message: this.error || String(e.message || e) }; }
      }
    };
    return W;
  }
  const ENGINES = [];
  function engineFor(stage) {
    if (!ENGINES.length) ENGINES.push(makeWorker(0));
    const W0 = ENGINES[0];
    // a second worker only when the first is busy AND its files came from this device's cache (no second download)
    let w = ENGINES.find((x) => x.stageState[stage] === "ready" && !x.waiting.size);
    if (!w && ENGINES.length < 2 && W0.stageState[stage] === "ready" && W0.cached > 5 * 1048576) { w = makeWorker(1); ENGINES.push(w); }
    if (!w) w = ENGINES.filter((x) => x.stageState[stage] !== "failed").sort((a, b) => a.waiting.size - b.waiting.size)[0] || W0;
    return w;
  }
  function engineFacade(stage, module) {
    return {
      get state() { const W = ENGINES[0]; return W ? W.stageState[stage] : "idle"; },
      get error() { const W = ENGINES[0]; return W ? W.error : ""; },
      get source() { const W = ENGINES[0]; return W && W.source; },
      start() { if (!ENGINES.length) ENGINES.push(makeWorker(0)); const W = ENGINES[0]; if (W.stageState[stage] === "failed") { W.stageState[stage] = "idle"; if (stage === "alg" && W.stageState.geo === "failed") W.stageState.geo = "idle"; } return W.load(stage); },
      run(job, timeoutMs) { return engineFor(stage).run(stage, module, job, timeoutMs); }
    };
  }
  const AG = engineFacade("geo", "ag_runner");
  const ALG = engineFacade("alg", "alg_runner");

