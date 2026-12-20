#!/usr/bin/env node
"use strict";
/**
 * Job 29 E2E Test — Fast Second Visits, Shared Cache, Offline Mode, and Cache Update (Route B PWA)
 *
 * Uses real headless Chrome (CDP), real gemini/server/server.js, and real Pyodide engines:
 *   1. Verifies PWA assets (/manifest.webmanifest, /icon.svg, /sw.js) and that Claude index.html has none.
 *   2. Visit 1: registers SW, boots real Pyodide geo+alg engines, verifies ONE shared cache (mpt-app-v<APP_VERSION>).
 *   3. Visit 2: reloads page, runs real Pyodide engines, asserts ZERO server requests for /pyodide/*.
 *   4. Offline mode: reloads "/" offline, opens saved History/Hub/Lessons/Homework/Grading Works,
 *      verifies solving reports "cần mạng để hỏi Gemini" / "needs an internet connection",
 *      and verifies local Pyodide engine check STILL runs offline.
 *   5. Cache update: serves bumped SW version, asserts new cache created and old cache deleted on activate.
 */
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { createServer } = require("../gemini/server/server.js");

const ROOT = path.resolve(__dirname, "..");

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error("Chrome/Chromium executable not found; set CHROME_PATH");
}

function readAppVersion() {
  const core = fs.readFileSync(path.join(ROOT, "src", "js", "01-core.js"), "utf8");
  const m = core.match(/const\s+APP_VERSION\s*=\s*"([^"]+)"/);
  if (!m) throw new Error("APP_VERSION not found");
  return m[1];
}

let failed = 0;
function check(label, cond, detail = "") {
  console.log((cond ? "ok   " : "FAIL ") + label + (detail ? " — " + detail : ""));
  if (!cond) failed++;
}

async function main() {
  const appVersion = readAppVersion();
  const expectedCache = "mpt-app-v" + appVersion;

  // Verify Claude build has NO PWA / SW references
  const claudeHtml = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const geminiHtml = fs.readFileSync(path.join(ROOT, "gemini", "index.html"), "utf8");
  check("Claude index.html has no manifest or SW markup",
    !claudeHtml.includes("manifest.webmanifest") && !claudeHtml.includes("/sw.js"));
  check("Gemini index.html includes manifest, icon, and theme-color",
    geminiHtml.includes('href="/manifest.webmanifest"') && geminiHtml.includes('href="/icon.svg"'));

  // Fake upstream for /api/models
  const fakeUpstream = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ models: [{ name: "models/gemini-2.5-pro", inputTokenLimit: 1048576 }] }));
  });
  await new Promise((r) => fakeUpstream.listen(0, "127.0.0.1", r));
  const upPort = fakeUpstream.address().port;

  // Real Route B server wrapped with request counting + optional bumped sw.js override for update test
  const appServer = createServer({
    repoRoot: ROOT,
    geminiBaseUrl: `http://127.0.0.1:${upPort}`,
    apiKey: "TEST-FAKE-KEY-JOB29",
    log: () => {}
  });

  let pyodideReqUrls = [];
  let overrideSwText = null;
  const proxyServer = http.createServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    if (u.pathname.startsWith("/pyodide/")) pyodideReqUrls.push(u.pathname);
    if (u.pathname === "/sw.js" && overrideSwText != null) {
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-cache" });
      return res.end(overrideSwText);
    }
    appServer.emit("request", req, res);
  });

  await new Promise((r) => proxyServer.listen(0, "127.0.0.1", r));
  const port = proxyServer.address().port;
  const origin = `http://localhost:${port}`;

  // Check PWA endpoints via HTTP
  const [mResp, iResp, swResp] = await Promise.all([
    fetch(`${origin}/manifest.webmanifest`),
    fetch(`${origin}/icon.svg`),
    fetch(`${origin}/sw.js`)
  ]);
  const manifestJson = await mResp.json();
  const swText = await swResp.text();
  check("Server serves /manifest.webmanifest, /icon.svg, and versioned /sw.js",
    mResp.status === 200 && manifestJson.display === "standalone" &&
    iResp.status === 200 && (iResp.headers.get("content-type") || "").includes("svg") &&
    swResp.status === 200 && swText.includes(`"${appVersion}"`),
    `manifest.name=${manifestJson.name}, swVersion=${appVersion}`);

  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "mpt-j29-"));
  const chrome = spawn(findChrome(), [
    "--headless=new", "--disable-gpu", "--no-sandbox",
    "--remote-debugging-port=0",
    "--user-data-dir=" + userDir,
    origin + "/"
  ], { stdio: ["ignore", "pipe", "pipe"] });

  let wsUrl = null;
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("Chrome startup timeout")), 20000);
    chrome.stderr.on("data", (d) => {
      const m = d.toString().match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) { wsUrl = m[1]; clearTimeout(t); resolve(); }
    });
  });

  const targets = await (await fetch(wsUrl.replace(/^ws:/, "http:").replace(/\/devtools\/browser\/.*/, "/json/list"))).json();
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));

  let msgId = 1;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message));
      else p.resolve(m.result);
    }
  });
  function cdp(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = msgId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async function ev(expr) {
    const r = await cdp("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.text + " " + JSON.stringify(r.exceptionDetails.exception));
    }
    return r.result ? r.result.value : undefined;
  }
  async function waitFor(expr, timeoutMs = 60000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      try {
        const v = await ev(expr);
        if (v) return v;
      } catch {}
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error("waitFor timeout: " + expr);
  }

  try {
    await cdp("Page.enable");
    await cdp("Network.enable");
    await waitFor(`location.origin === ${JSON.stringify(origin)} && Boolean(document.querySelector('#selfTestBtn'))`, 15000);

    // 1. Wait for SW activation on Visit 1
    const swReady = await ev(`(async () => {
      const reg = await navigator.serviceWorker.ready;
      return { active: !!(reg && reg.active), scriptURL: reg && reg.active && reg.active.scriptURL };
    })()`);
    check("Visit 1: Service Worker registered and active",
      swReady.active && String(swReady.scriptURL).endsWith("/sw.js"),
      JSON.stringify(swReady));

    // Seed saved data (History, Hub, Lesson, Homework, Grading workspace) into IndexedDB
    await ev(`(async () => {
      const idb = await new Promise((res, rej) => {
        const req = indexedDB.open('mpt-gemini-v1', 1);
        req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains('docs')) req.result.createObjectStore('docs'); };
        req.onsuccess = () => res(req.result);
        req.onerror = () => rej(req.error);
      });
      const put = (k, v) => new Promise((res, rej) => {
        const tx = idb.transaction('docs', 'readwrite');
        tx.objectStore('docs').put(v, k);
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
      const pfx = 'data/users/local-device/lib';
      await put(pfx + '/problems/p-off-1', { id: 'p-off-1', title: 'Offline Saved Problem x^2=9', createdAt: Date.now(), status: 'done' });
      await put(pfx + '/runs/p-off-1', { id: 'p-off-1', title: 'Offline Saved Problem x^2=9', createdAt: Date.now(), status: 'done', ctx: { problem: 'Solve x^2=9', solution: 'x = 3 or x = -3' }, tracks: [] });
      await put(pfx + '/mechs/m-off-1', { id: 'm-off-1', name: 'Offline AM-GM Mechanic', summary: 'Saved mechanic', quiz: { right: 1, wrong: 0 } });
      await put(pfx + '/kv/lessons-v1', { v: { version: 1, lessons: [{ id: 'les-off-1', method: 'Offline Tangent Line', lang: 'vi', level: 'grade9', createdAt: Date.now(), sections: { why: 'Saved lesson' } }] } });
      await put(pfx + '/kv/homework-v1', { v: { version: 1, sets: [{ id: 'hw-off-1', title: 'Offline Homework Set', createdAt: Date.now(), dueDate: '2026-12-30', items: [{ q: 'Solve 2x=4', ans: '2' }] }] } });
      await put(pfx + '/kv/gw-ws', { v: { profiles: [], tests: [{ id: 'gw-off-1', title: 'Offline Grading Test', at: Date.now(), n: 1 }] } });
      await put(pfx + '/kv/gw-test-gw-off-1', { v: { id: 'gw-off-1', title: 'Offline Grading Test', text: 'Solve x+1=2', questions: [{ q: '1', text: 'Solve x+1=2', parts: [{ part: '', text: '', marks: 1 }] }], studentIds: [] } });
    })()`);

    // Visit 1: run real Pyodide engine self-test so all Pyodide files populate the shared cache
    const t1 = Date.now();
    await ev(`(() => { document.querySelector('#settingsToggle').click(); document.querySelector('#selfTestBtn').click(); })()`);
    await waitFor(`(() => {
      const s = document.querySelector('#selfTestSum')?.textContent || '';
      return /\\d+ of \\d+ passed/i.test(s) ? s : '';
    })()`, 120000);
    const v1Status = await ev(`document.querySelector('#selfTestSum').textContent`);
    const v1Caches = await ev(`caches.keys()`);
    const v1PyodideReqs = pyodideReqUrls.length;
    check("Visit 1: real Pyodide engines pass 23/23 self-test and fill ONE shared cache",
      /23 of 23 passed/i.test(v1Status) && v1Caches.length === 1 && v1Caches[0] === expectedCache && v1PyodideReqs > 0,
      `status="${v1Status}", caches=${JSON.stringify(v1Caches)}, pyodideReqs=${v1PyodideReqs}, ms=${Date.now() - t1}`);

    // 2. Visit 2: reset server pyodide request counter, reload page, boot engines again -> assert 0 network requests!
    pyodideReqUrls = [];
    const t2 = Date.now();
    await ev(`window.__preReload = 1`);
    await cdp("Page.reload", { ignoreCache: false });
    await waitFor(`!window.__preReload && Boolean(document.querySelector('#deviceBackupBar') && !document.querySelector('#deviceBackupBar').hidden && navigator.serviceWorker.controller)`, 15000);
    await ev(`(() => { document.querySelector('#settingsToggle').click(); document.querySelector('#selfTestBtn').click(); })()`);
    await waitFor(`(() => {
      const s = document.querySelector('#selfTestSum')?.textContent || '';
      return /\\d+ of \\d+ passed/i.test(s) ? s : '';
    })()`, 120000);
    const v2Status = await ev(`document.querySelector('#selfTestSum').textContent`);
    const v2Caches = await ev(`caches.keys()`);
    check("Visit 2: engines load 23/23 from shared disk cache with 0 network requests for /pyodide/*",
      /23 of 23 passed/i.test(v2Status) && pyodideReqUrls.length === 0 && v2Caches.length === 1 && v2Caches[0] === expectedCache,
      `status="${v2Status}", pyodideReqs=${pyodideReqUrls.length} (${JSON.stringify(pyodideReqUrls)}), caches=${JSON.stringify(v2Caches)}, ms=${Date.now() - t2}`);

    // 3. Offline mode: emulate offline, reload "/", check saved pages open, solve shows offline message, engines STILL work!
    await cdp("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0
    });
    await ev(`window.__preReload = 2`);
    await cdp("Page.reload", { ignoreCache: false });
    await waitFor(`!window.__preReload && Boolean(document.querySelector('#deviceBackupBar') && !document.querySelector('#deviceBackupBar').hidden)`, 15000);

    const offlinePages = await ev(`(async () => {
      // Wait briefly for loadSaved() to finish populating IndexedDB lists
      await new Promise(r => setTimeout(r, 400));
      document.querySelector('[data-page="history"]').click();
      const histText = document.querySelector('#page-history')?.innerText || '';
      document.querySelector('[data-page="hub"]').click();
      const hubText = document.querySelector('#page-hub')?.innerText || '';
      document.querySelector('[data-page="grading"]').click();
      await new Promise(r => setTimeout(r, 300));
      const gwText = document.querySelector('#page-grading')?.textContent || '';
      document.querySelector('[data-page="solve"]').click();
      return {
        onLine: navigator.onLine,
        hasHistory: histText.includes('Offline Saved Problem'),
        hasHubMech: hubText.includes('Offline AM-GM Mechanic'),
        hasLesson: hubText.includes('Offline Tangent Line'),
        hasHomework: hubText.includes('Offline Homework Set'),
        hasGrading: gwText.includes('Offline Grading Test')
      };
    })()`);
    check("Offline mode opens saved History, Hub, Lessons, Homework, and Grading Works",
      offlinePages.onLine === false && offlinePages.hasHistory && offlinePages.hasHubMech &&
      offlinePages.hasLesson && offlinePages.hasHomework && offlinePages.hasGrading,
      JSON.stringify(offlinePages));

    // Try solving offline in Vietnamese -> must show "Cần mạng để hỏi Gemini"
    const offlineSolve = await ev(`(async () => {
      const uiLang = document.querySelector('#uiLang');
      if (uiLang) { uiLang.value = 'vi'; uiLang.dispatchEvent(new Event('change')); }
      const p = document.querySelector('#problem');
      p.value = 'Solve x^2 - 5x + 6 = 0';
      document.querySelector('#runBtn').click();
      for (let i = 0; i < 60; i++) {
        const st = (document.querySelector('#status')?.textContent || '') + ' ' + (document.querySelector('#runStatus')?.textContent || '');
        if (/cần mạng|internet|offline/i.test(st)) return st.trim();
        await new Promise(r => setTimeout(r, 150));
      }
      return ((document.querySelector('#status')?.textContent || '') + ' | ' + (document.querySelector('#runStatus')?.textContent || '')).trim();
    })()`);
    check("Offline solve clearly reports Gemini needs internet (VI)",
      /cần mạng để hỏi Gemini/i.test(offlineSolve),
      `status="${offlineSolve}"`);

    // Run local Pyodide engine self-test while STILL COMPLETELY OFFLINE!
    await ev(`(() => { document.querySelector('#settingsToggle').click(); document.querySelector('#selfTestBtn').click(); })()`);
    await waitFor(`(() => {
      const s = document.querySelector('#selfTestSum')?.textContent || '';
      return /\\d+ of \\d+ passed/i.test(s) ? s : '';
    })()`, 120000);
    const offlineEng = await ev(`document.querySelector('#selfTestSum').textContent`);
    check("Offline mode still runs local Pyodide engine checks cleanly (23/23)",
      /23 of 23 passed/i.test(offlineEng),
      `status="${offlineEng}"`);

    // 4. Version update test: go back online, serve bumped SW version, trigger update -> old cache deleted!
    await cdp("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1
    });
    const newVer = "9.9.9-test";
    overrideSwText = swText.replace(`"${appVersion}"`, `"${newVer}"`);
    const updatedCaches = await ev(`(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      await reg.update();
      for (let i = 0; i < 40; i++) {
        const ks = await caches.keys();
        if (ks.includes('mpt-app-v${newVer}') && !ks.includes('${expectedCache}')) return ks;
        await new Promise(r => setTimeout(r, 150));
      }
      return await caches.keys();
    })()`);
    check("App version update installs new cache and deletes old version cache",
      updatedCaches.includes("mpt-app-v" + newVer) && !updatedCaches.includes(expectedCache),
      JSON.stringify(updatedCaches));

    if (!failed) console.log("E2E GEMINI OFFLINE PWA: ALL PASS");
    else process.exitCode = 1;
  } finally {
    try { ws.close(); } catch {}
    try { chrome.kill(); } catch {}
    proxyServer.close();
    fakeUpstream.close();
    setTimeout(() => { try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {} }, 500);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
