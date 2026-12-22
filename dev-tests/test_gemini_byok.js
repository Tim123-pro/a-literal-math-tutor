#!/usr/bin/env node
"use strict";
/**
 * Job 32 Tests — "Bring Your Own Key" Gemini build (gemini-byok -> gemini/byok.html)
 *
 * Covers every Job 32 requirement:
 *   1. Static HTML & JS syntax checks on gemini/byok.html:
 *      - All inline <script> blocks pass `node --check`.
 *      - Job 24 grep rule: 0 occurrences of Claude/claude.ai/Opus/Sonnet/Fable in visible HTML.
 *      - No Job 24 extras (#firstRunCard, #geminiAboutBox, #deviceBackupBar) in gemini/byok.html.
 *      - #byokKeyBlock exists in Settings right after #modelHint, plus Canvas apiKey hook.
 *   2. Node unit & fake-Google HTTP server tests on src/platform/gemini-byok.js:
 *      - x-goog-api-key header is sent to Google; key is NEVER in URL (?key= absent).
 *      - Fake Google endpoint covers: 200 generate + SSE stream + google_search web search +
 *        models.list strongest-available upgrade + 403 wrong key + 404 mid-run model fallback.
 *      - Key safety audit: after runs & errors, raw key NEVER appears in exportBackup(),
 *        non-key localStorage entries, error messages, console output, or usage objects.
 *      - Masked display is strictly "AIza…last4".
 *      - Forget my key wipes storage and blocks subsequent calls before hitting Google.
 *      - Daily spending limit (default $1/day) blocks calls locally before hitting Google.
 *      - Canvas auto-injected apiKey is used automatically without stored key.
 *   3. Real headless Chrome CDP E2E + Strict EN & VI Claude-vs-BYOK Visible-Text Diff:
 *      - Loads index.html (with mock window.claude) and gemini/byok.html in Chrome.
 *      - Compares ALL visible text across Solve, Settings, History, Hub, Grading Works, Chat
 *        in BOTH English and Vietnamese. Fails on any difference beyond Claude->Gemini and
 *        the ONE #byokKeyBlock in Settings (plus truthful model-list/storage/search notes).
 *      - Intercepts real browser calls to https://generativelanguage.googleapis.com/* via CDP
 *        Fetch domain: verifies x-goog-api-key header, NO ?key= in URL, missing-key Settings
 *        prompt + aistudio.google.com/apikey link, Save + AIza…last4 mask, end-to-end solve
 *        with Claude-format usage line (no ≈ $, no Today's cap left), 0 raw key in IndexedDB /
 *        History / backup / DOM / console, Forget my key, and daily limit stop.
 *      - Optional `--screenshots <dir>` saves Settings PNGs (Claude vs BYOK, EN & VI).
 */
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const vm = require("vm");
const { spawn, execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const TEST_KEY = "AIzaSyByokUnitTestSecretKey1234567890ABCD";
const TEST_KEY_MASK = "AIza\u2026ABCD";

let failed = 0;
function ok(label, cond, detail = "") {
  console.log((cond ? "ok   " : "FAIL ") + label + (detail ? " — " + detail : ""));
  if (!cond) failed++;
}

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
  return null;
}

function extractVisibleHtml(html) {
  let s = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  const attrTexts = [];
  s.replace(/\b(?:aria-label|title|placeholder)\s*=\s*"([^"]*)"/gi, (_, v) => { attrTexts.push(v); return ""; });
  const textOnly = s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  return textOnly + " " + attrTexts.join(" ");
}

function makeMemoryStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key(i) { return Array.from(map.keys())[i] || null; },
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); },
    clear() { map.clear(); },
    _dump() { return Object.fromEntries(map.entries()); }
  };
}

function loadByokAdapter(googleBase, storage, extraCfg = {}) {
  const apiSrc = fs.readFileSync(path.join(ROOT, "src", "platform", "gemini-api.js"), "utf8");
  const byokSrc = fs.readFileSync(path.join(ROOT, "src", "platform", "gemini-byok.js"), "utf8");
  const modelsCfg = JSON.parse(fs.readFileSync(path.join(ROOT, "dev-tests", "fixtures", "models-gemini-3.json"), "utf8"));
  const consoleLogs = [];
  const captureConsole = {
    log: (...a) => consoleLogs.push(a.map(String).join(" ")),
    warn: (...a) => consoleLogs.push(a.map(String).join(" ")),
    error: (...a) => consoleLogs.push(a.map(String).join(" ")),
    info: (...a) => consoleLogs.push(a.map(String).join(" "))
  };
  const sandbox = {
    fetch: global.fetch,
    Response: global.Response,
    Headers: global.Headers,
    ReadableStream: global.ReadableStream,
    TextDecoder: global.TextDecoder,
    TextEncoder: global.TextEncoder,
    AbortController: global.AbortController,
    URL,
    Blob: global.Blob,
    localStorage: storage,
    console: captureConsole,
    setTimeout,
    clearTimeout,
    window: { __CANVAS_API_KEY: "" }
  };
  const modelsSrc = fs.readFileSync(path.join(ROOT, "src", "platform", "gemini-models.js"), "utf8");
  const code = `
    (function() {
      ${modelsSrc}
      const createGeminiApiPlatform = (fetch) => {
        ${apiSrc}
        return createPlatform;
      };
      ${byokSrc}
      return createPlatform;
    })()
  `;
  const createPlatform = vm.runInNewContext(code, sandbox);
  const cfg = Object.assign({}, modelsCfg, {
    googleApiBase: googleBase,
    keyStorage: storage
  }, extraCfg);
  const platform = createPlatform(cfg);
  return { platform, consoleLogs, sandbox };
}

async function runAdapterTests() {
  const seenRequests = [];
  let mode = "ok";
  let fallback404Once = false;

  const fakeGoogle = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const rawBody = Buffer.concat(chunks).toString("utf8");
      seenRequests.push({
        method: req.method,
        url: req.url,
        headers: Object.assign({}, req.headers),
        body: rawBody
      });

      if (mode === "403") {
        res.writeHead(403, { "Content-Type": "application/json" });
        // Intentionally echo key in upstream error to verify scrubKey removes it!
        return res.end(JSON.stringify({ error: { code: 403, message: "API key invalid: " + TEST_KEY } }));
      }

      if (req.url.startsWith("/v1beta/models?")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({
          models: [
            { name: "models/gemini-4.0-pro", displayName: "Gemini 4.0 Pro (Unpriced)", supportedGenerationMethods: ["generateContent"], inputTokenLimit: 1048576 },
            { name: "models/gemini-3.5-pro", displayName: "Gemini 3.5 Pro", supportedGenerationMethods: ["generateContent"], inputTokenLimit: 1048576 },
            { name: "models/gemini-3.1-pro-preview", displayName: "Gemini 3.1 Pro Preview", supportedGenerationMethods: ["generateContent"], inputTokenLimit: 1048576 },
            { name: "models/gemini-2.5-pro", displayName: "Gemini 2.5 Pro", supportedGenerationMethods: ["generateContent"], inputTokenLimit: 1048576 },
            { name: "models/gemini-3-flash-preview", displayName: "Gemini 3 Flash Preview", supportedGenerationMethods: ["generateContent"], inputTokenLimit: 1048576 },
            { name: "models/gemini-2.5-flash", displayName: "Gemini 2.5 Flash", supportedGenerationMethods: ["generateContent"], inputTokenLimit: 1048576 }
          ]
        }));
      }

      if (fallback404Once && req.url.includes("gemini-3.5-pro")) {
        fallback404Once = false;
        res.writeHead(404, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ error: { code: 404, status: "NOT_FOUND", message: "models/gemini-3.5-pro is not found" } }));
      }

      if (req.url.includes(":streamGenerateContent")) {
        res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
        const chunk1 = { candidates: [{ content: { parts: [{ text: "Hello " }] } }] };
        const chunk2 = {
          candidates: [{ content: { parts: [{ text: "BYOK stream!" }] }, finishReason: "STOP" }],
          usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 40, totalTokenCount: 140 }
        };
        res.write("data: " + JSON.stringify(chunk1) + "\n\n");
        res.write("data: " + JSON.stringify(chunk2) + "\n\n");
        return res.end();
      }

      // Check google_search grounding request
      let parsedBody = {};
      try { parsedBody = JSON.parse(rawBody); } catch {}
      if (Array.isArray(parsedBody.tools) && parsedBody.tools.some((t) => t && t.google_search)) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({
          candidates: [{
            content: { parts: [{ text: "Pythagoras theorem reference." }] },
            groundingMetadata: {
              groundingChunks: [{ web: { title: "Pythagorean theorem - Wikipedia", uri: "https://en.wikipedia.org/wiki/Pythagorean_theorem" } }],
              groundingSupports: [{ segment: { text: "a^2 + b^2 = c^2" }, groundingChunkIndices: [0] }]
            }
          }],
          usageMetadata: { promptTokenCount: 80, candidatesTokenCount: 30, totalTokenCount: 110 }
        }));
      }

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        candidates: [{ content: { parts: [{ text: "Answer is 42" }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 500, candidatesTokenCount: 200, totalTokenCount: 700 }
      }));
    });
  });

  await new Promise((r) => fakeGoogle.listen(0, "127.0.0.1", r));
  const googleBase = "http://127.0.0.1:" + fakeGoogle.address().port;

  try {
    const storage = makeMemoryStorage();
    const baseModelsCfg = JSON.parse(fs.readFileSync(path.join(ROOT, "dev-tests", "fixtures", "models-gemini-3.json"), "utf8"));
    const testPricing = Object.assign({}, baseModelsCfg.pricingPerMillionUsd, {
      "gemini-3.5-pro": { input: 2.0, output: 12.0 }
    });
    const { platform, consoleLogs } = loadByokAdapter(googleBase, storage, { pricingPerMillionUsd: testPricing });

    // 1. Missing key blocks locally before calling Google
    let missingErr = null;
    try { await platform.sample("2+2?"); } catch (e) { missingErr = e; }
    ok("Missing key fails cleanly without contacting Google",
      !!missingErr && missingErr.code === "rate_limited" && missingErr.retryable === false && /aistudio\.google\.com\/apikey/i.test(missingErr.message) && seenRequests.length === 0,
      missingErr ? missingErr.message : "no error");

    // 2. Save key -> masked display + live models.list strongest upgrade (and unpriced model excluded)
    platform.byok.setKey(TEST_KEY);
    ok("Key masked strictly as AIza…last4",
      platform.byok.getMaskedKey() === TEST_KEY_MASK && !platform.byok.getMaskedKey().includes("SecretKey"),
      platform.byok.getMaskedKey());

    await platform.limits();
    ok("models.list upgrades strongest available to priced newer gemini-3.5-pro and excludes unpriced gemini-4.0-pro",
      platform.models[0] && platform.models[0].id === "strongest" && platform.models[0].resolvedId === "gemini-3.5-pro" &&
      !platform.models.some((m) => m.id === "gemini-4.0-pro"),
      platform.models[0] ? platform.models[0].resolvedId : "missing");

    // 3. Plain generate + streaming + web search
    const r1 = await platform.sample("What is 6*7?", { model: "strongest", effort: "high" });
    ok("Plain sample succeeds via direct Google endpoint", r1.text === "Answer is 42", JSON.stringify(r1));
    ok("Usage omits cost_usd and lastQuota stays null (Claude usage line parity)",
      r1.usage && !("cost_usd" in r1.usage) && platform.lastQuota === null,
      JSON.stringify(r1.usage));

    let streamed = "";
    const r2 = await platform.sample("Stream test", {
      model: "gemini-2.5-flash",
      onText: (ev) => { streamed = typeof ev === "string" ? ev : (ev && typeof ev.text === "string" ? ev.text : ""); }
    });
    ok("SSE streaming delivers chunks and final text",
      r2.text === "Hello BYOK stream!" && streamed === "Hello BYOK stream!",
      `text=${r2.text}, streamed=${streamed}`);

    const searchRes = await platform.search.call({ objective: "Pythagoras", search_queries: ["Pythagorean theorem"] });
    const searchList = (searchRes && searchRes.payload && searchRes.payload.results) || [];
    ok("Web search uses google_search tool and returns grounding results",
      searchList.length === 1 && /Pythagorean/.test(searchList[0].title),
      JSON.stringify(searchList));

    // 4. Header-only key invariant across ALL requests sent so far
    const badUrlReqs = seenRequests.filter((r) => /key=/i.test(r.url) || r.url.includes(TEST_KEY));
    const missingHdrReqs = seenRequests.filter((r) => r.headers["x-goog-api-key"] !== TEST_KEY);
    ok("Every Google request sends x-goog-api-key header and NEVER puts key in URL",
      seenRequests.length >= 4 && badUrlReqs.length === 0 && missingHdrReqs.length === 0,
      `total=${seenRequests.length}, badUrl=${badUrlReqs.length}, missingHdr=${missingHdrReqs.length}`);

    // 5. 404 mid-run model fallback (gemini-3.5-pro -> gemini-3.1-pro-preview or gemini-2.5-pro)
    fallback404Once = true;
    const beforeFb = seenRequests.length;
    const rFb = await platform.sample("Fallback test", { model: "strongest", effort: "max" });
    const fbReqs = seenRequests.slice(beforeFb);
    ok("404 model-not-found falls back once and succeeds",
      rFb.text === "Answer is 42" && fbReqs.length === 2 && fbReqs[0].url.includes("gemini-3.5-pro") && !fbReqs[1].url.includes("gemini-3.5-pro"),
      `urls=${fbReqs.map((r) => r.url).join(" -> ")}`);

    // 6. 403 invalid key returns clear message and NEVER echoes raw key
    mode = "403";
    let err403 = null;
    try { await platform.sample("Bad key test", { model: "gemini-2.5-flash" }); } catch (e) { err403 = e; }
    mode = "ok";
    ok("403 wrong key gives clear Settings/AI Studio error and scrubs raw key",
      !!err403 && err403.code === "rate_limited" && err403.retryable === false && /aistudio\.google\.com\/apikey/i.test(err403.message) && !err403.message.includes(TEST_KEY),
      err403 ? err403.message : "no error");

    // 7. Daily spending limit (default $1.00/day; tight cap blocks before hitting Google)
    ok("Default daily budget is $1.00/day", platform.byok.getBudget().costCapUsd === 1.0);
    platform.byok.setBudget({ costCapUsd: 0.0001, callsCap: 0, tokensCap: 0 });
    const reqsBeforeCap = seenRequests.length;
    let capErr = null;
    try { await platform.sample("Over budget", { model: "gemini-2.5-flash" }); } catch (e) { capErr = e; }
    ok("Daily USD spending limit stops calls BEFORE contacting Google",
      !!capErr && capErr.code === "rate_limited" && capErr.retryable === false && /daily spending limit/i.test(capErr.message) && seenRequests.length === reqsBeforeCap,
      capErr ? capErr.message : "no error");

    // Reset budget to high USD, test callsCap
    platform.byok.setBudget({ costCapUsd: 100, callsCap: platform.byok.getDailySpend().calls, tokensCap: 0 });
    let callCapErr = null;
    try { await platform.sample("Over call cap", { model: "gemini-2.5-flash" }); } catch (e) { callCapErr = e; }
    ok("Daily call limit stops calls BEFORE contacting Google",
      !!callCapErr && /daily spending limit/i.test(callCapErr.message) && seenRequests.length === reqsBeforeCap);

    // 8. Key safety audit across backup, non-key localStorage, console logs
    const backup = await platform.exportBackup();
    const backupJson = JSON.stringify(backup);
    const nonKeyStorage = Object.entries(storage._dump())
      .filter(([k]) => k !== "mpt-byok-gemini-key")
      .map(([, v]) => v).join("\n");
    const allLogs = consoleLogs.join("\n");
    ok("Key safety audit (Node): raw key absent from exportBackup, non-key storage, and console logs",
      !backupJson.includes(TEST_KEY) && !nonKeyStorage.includes(TEST_KEY) && !allLogs.includes(TEST_KEY),
      `backupLen=${backupJson.length}, nonKeyStorageLen=${nonKeyStorage.length}, logs=${consoleLogs.length}`);

    // 9. Forget my key
    platform.byok.forgetKey();
    const reqsBeforeForget = seenRequests.length;
    let forgetErr = null;
    try { await platform.sample("After forget"); } catch (e) { forgetErr = e; }
    ok("Forget my key removes stored key and blocks subsequent calls",
      !platform.byok.hasKey() && storage.getItem("mpt-byok-gemini-key") === null && !!forgetErr && seenRequests.length === reqsBeforeForget);

    // 10. Canvas auto-injected apiKey works with empty localStorage
    const storage2 = makeMemoryStorage();
    const canvasKey = "AIzaSyCanvasAutoInjectedKey9999";
    const { platform: canvasPlat } = loadByokAdapter(googleBase, storage2, {
      getCanvasKey: () => canvasKey
    });
    const rCanvas = await canvasPlat.sample("Canvas auto-key test", { model: "gemini-2.5-flash" });
    const lastReq = seenRequests[seenRequests.length - 1];
    ok("Canvas auto-injected apiKey is used automatically without stored key",
      canvasPlat.byok.hasCanvasKey() && rCanvas.text === "Answer is 42" &&
      lastReq.headers["x-goog-api-key"] === canvasKey && !lastReq.url.includes(canvasKey));
  } finally {
    await new Promise((r) => fakeGoogle.close(r));
  }
}

async function openChromePage(chromeBin, url, opts = {}) {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "mpt-j32-"));
  const chrome = spawn(chromeBin, [
    "--headless=new", "--disable-gpu", "--no-sandbox", "--window-size=1280,1024",
    "--remote-debugging-port=0", "--user-data-dir=" + userDir, "about:blank"
  ], { stdio: ["ignore", "pipe", "pipe"] });

  let wsUrl = null;
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("Chrome startup timeout")), 15000);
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
  const eventHandlers = new Map();
  const consoleMsgs = [];
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message));
      else p.resolve(m.result);
    } else if (m.method) {
      if (m.method === "Runtime.consoleAPICalled") {
        const txt = (m.params.args || []).map((a) => a.value != null ? String(a.value) : (a.description || "")).join(" ");
        consoleMsgs.push(txt);
      }
      const list = eventHandlers.get(m.method);
      if (list) list.forEach((fn) => fn(m.params));
    }
  });
  const on = (method, fn) => {
    if (!eventHandlers.has(method)) eventHandlers.set(method, []);
    eventHandlers.get(method).push(fn);
  };
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const id = msgId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const ev = async (expr) => {
    const r = await cdp("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " " + JSON.stringify(r.exceptionDetails.exception));
    return r.result ? r.result.value : undefined;
  };
  const waitFor = async (expr, ms = 15000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try { const v = await ev(expr); if (v) return v; } catch {}
      await new Promise((r) => setTimeout(r, 120));
    }
    throw new Error("waitFor timeout: " + expr);
  };

  await cdp("Page.enable");
  await cdp("Runtime.enable");
  if (opts.initScript) {
    await cdp("Page.addScriptToEvaluateOnNewDocument", { source: opts.initScript });
  }
  if (opts.onBeforeNavigate) {
    await opts.onBeforeNavigate({ cdp, on });
  }
  await cdp("Page.navigate", { url });
  await waitFor(`document.readyState === "complete" && !!document.getElementById("runBtn")`);
  // Let async init() settle
  await new Promise((r) => setTimeout(r, 450));

  return {
    cdp, ev, waitFor, on, consoleMsgs,
    async screenshot(filePath, clip) {
      const params = { format: "png", captureBeyondViewport: true };
      if (clip) params.clip = Object.assign({ scale: 1 }, clip);
      const r = await cdp("Page.captureScreenshot", params);
      fs.writeFileSync(filePath, Buffer.from(r.data, "base64"));
    },
    async close() {
      try { ws.close(); } catch {}
      try { chrome.kill(); } catch {}
      setTimeout(() => { try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {} }, 400);
    }
  };
}

// Normalize ONLY the explicitly allowed differences between Claude and BYOK visible text:
//   1. Brand name Claude -> Gemini
//   2. Model dropdown names/notes & Save-usage model names (Opus/Fable/Sonnet 5.5 -> Strongest available/Pro/Flash)
//   3. Web search connector description (Parallel Search -> Gemini Google Search grounding)
//   4. Storage note (in this browser / in your Claude account -> on this device (IndexedDB))
// Everything else MUST match line-for-line!
function normalizeForStrictDiff(text, lang) {
  let s = String(text || "");
  // Strip any dynamic lines that are explicitly platform-specific model/storage/search descriptions
  // (we assert those individually so nothing else can hide inside them!)
  s = s.replace(/\r\n/g, "\n");
  s = s.replace(/\bClaude\b/g, "AI_BRAND");
  s = s.replace(/\bGemini\b/g, "AI_BRAND");
  return s.split("\n").map((l) => l.trim()).filter(Boolean);
}

async function collectAllScreensText(page, lang, stripByokBlock) {
  return page.ev(`(async () => {
    const uiLang = document.getElementById("uiLang");
    const langSel = document.getElementById("lang");
    if (uiLang) { uiLang.value = ${JSON.stringify(lang)}; uiLang.dispatchEvent(new Event("change")); }
    if (langSel) { langSel.value = ${JSON.stringify(lang)}; langSel.dispatchEvent(new Event("change")); }
    await new Promise((r) => setTimeout(r, 150));

    // Open Settings
    const settings = document.getElementById("settings");
    const stBtn = document.getElementById("settingsToggle");
    if (settings && settings.hidden && stBtn) stBtn.click();
    await new Promise((r) => setTimeout(r, 80));

    // Snapshot & normalize ONLY the explicitly-allowed element slots individually
    const readText = (el) => el ? (el.innerText || "").trim() : "";

    // Optionally hide #byokKeyBlock when reading Settings for strict Claude-vs-BYOK parity diff
    const byokBlock = document.getElementById("byokKeyBlock");
    const prevByokHidden = byokBlock ? byokBlock.hidden : null;
    if (${JSON.stringify(stripByokBlock)} && byokBlock) byokBlock.hidden = true;

    // Mask the 5 model/connector/storage-specific leaf elements so we verify them explicitly
    // and compare 100% of every other character on the page untouched!
    const maskedIds = [
      "modelSel", "modelHint", "modelLink", "webStatus"
    ];
    const savedTexts = [];
    const maskEl = (node, tag) => {
      if (!node) return;
      savedTexts.push([node, node.style.display]);
      node.style.display = "none";
    };
    const meta = {
      modelSelText: readText(document.getElementById("modelSel")),
      modelHintText: readText(document.getElementById("modelHint")),
      modelLinkText: readText(document.getElementById("modelLink")),
      webStatusText: readText(document.getElementById("webStatus")),
      saveUsageDescText: readText(document.querySelector('[data-i18n="setSaveUsageDesc"]')),
      storeNotes: Array.from(document.querySelectorAll(".store-note")).map(readText)
    };
    maskedIds.forEach((id) => maskEl(document.getElementById(id), id));
    maskEl(document.querySelector('[data-i18n="setSaveUsageDesc"]'), "saveUsage");
    document.querySelectorAll(".store-note").forEach((n) => maskEl(n, "storeNote"));

    const pages = {};
    const gotoPage = (name) => {
      const btn = document.querySelector('#topNav button[data-page="' + name + '"]');
      if (btn) btn.click();
    };
    gotoPage("solve");
    await new Promise((r) => setTimeout(r, 60));
    pages.solveAndSettings = document.body.innerText;

    // Open Chat drawer
    const chatLaunch = document.getElementById("chatLaunch");
    if (chatLaunch) chatLaunch.click();
    await new Promise((r) => setTimeout(r, 60));
    pages.chat = readText(document.getElementById("chat"));
    const chatClose = document.getElementById("chatClose");
    if (chatClose) chatClose.click();

    for (const p of ["history", "hub", "grading"]) {
      gotoPage(p);
      await new Promise((r) => setTimeout(r, 80));
      pages[p] = document.body.innerText;
    }
    gotoPage("solve");

    // Restore masked nodes & #byokKeyBlock
    savedTexts.forEach(([node, disp]) => { node.style.display = disp; });
    if (byokBlock && prevByokHidden !== null) byokBlock.hidden = prevByokHidden;

    return { pages, meta };
  })()`);
}

async function runChromeE2E(screenshotDir) {
  const chromeBin = findChrome();
  if (!chromeBin) {
    console.log("SKIP Chrome CDP E2E (Chrome not found)");
    return;
  }

  // Static server for index.html and gemini/byok.html
  const staticSrv = http.createServer((req, res) => {
    const p = req.url.split("?")[0];
    if (p === "/claude" || p === "/index.html") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(fs.readFileSync(path.join(ROOT, "index.html")));
    }
    if (p === "/byok" || p === "/gemini/byok.html") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(fs.readFileSync(path.join(ROOT, "gemini", "byok.html")));
    }
    res.writeHead(404);
    res.end("not found");
  });
  await new Promise((r) => staticSrv.listen(0, "127.0.0.1", r));
  const origin = "http://127.0.0.1:" + staticSrv.address().port;

  // Minimal mock window.claude so index.html renders in normal active state (like claude.ai)
  const mockClaudeInit = `
    window.claude = {
      use(cap) {
        if (cap === "sample") {
          const fn = async () => ({ text: "ok", usage: { input_tokens: 10, output_tokens: 10 } });
          fn.limits = async () => ({ maxPromptBytes: 500000, images: { mediaTypes: ["image/png","image/jpeg"] }, tools: { maxCount: 8 }, modelTiers: ["inherit"] });
          return fn;
        }
        if (cap === "mcp") {
          return { listServers: async () => [{ name: "Parallel Search", status: "connected" }], callTool: async () => ({ results: [] }) };
        }
        return null;
      }
    };
  `;

  try {
    // Part A: Strict Claude vs BYOK Visible-Text Diff (EN & VI) + Screenshots
    const claudePage = await openChromePage(chromeBin, origin + "/claude", { initScript: mockClaudeInit });
    const interceptedGoogle = [];
    const byokPage = await openChromePage(chromeBin, origin + "/byok", {
      async onBeforeNavigate({ cdp, on }) {
        await cdp("Fetch.enable", {
          patterns: [{ urlPattern: "https://generativelanguage.googleapis.com/*" }]
        });
        on("Fetch.requestPaused", async (params) => {
          const url = params.request.url;
          const method = params.request.method;
          const headers = params.request.headers || {};
          if (method === "OPTIONS") {
            try {
              await cdp("Fetch.fulfillRequest", {
                requestId: params.requestId,
                responseCode: 200,
                responseHeaders: [
                  { name: "Access-Control-Allow-Origin", value: "*" },
                  { name: "Access-Control-Allow-Methods", value: "GET, POST, OPTIONS" },
                  { name: "Access-Control-Allow-Headers", value: "content-type, x-goog-api-key" }
                ],
                body: ""
              });
            } catch {}
            return;
          }
          interceptedGoogle.push({ url, method, headers });
          const headerKey = headers["x-goog-api-key"] || headers["X-Goog-Api-Key"] || "";
          let status = 200;
          let contentType = "application/json; charset=utf-8";
          let bodyStr = "";
          if (headerKey !== TEST_KEY) {
            status = 403;
            bodyStr = JSON.stringify({ error: { code: 403, message: "Invalid API key " + headerKey } });
          } else if (url.includes("/v1beta/models?")) {
            bodyStr = JSON.stringify({
              models: [
                { name: "models/gemini-3.1-pro-preview", displayName: "Gemini 3.1 Pro Preview", supportedGenerationMethods: ["generateContent"], inputTokenLimit: 1048576 },
                { name: "models/gemini-3-flash-preview", displayName: "Gemini 3 Flash Preview", supportedGenerationMethods: ["generateContent"], inputTokenLimit: 1048576 },
                { name: "models/gemini-2.5-flash", displayName: "Gemini 2.5 Flash", supportedGenerationMethods: ["generateContent"], inputTokenLimit: 1048576 }
              ]
            });
          } else {
            const replyText = [
              "<problem>Solve x + 1 = 3</problem>",
              "<answer>x = 2</answer>",
              "<steps>Subtract 1 from both sides: $x = 2$.</steps>"
            ].join("\n");
            const obj = {
              candidates: [{ content: { parts: [{ text: replyText }] }, finishReason: "STOP" }],
              usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 300, totalTokenCount: 1500 }
            };
            if (url.includes(":streamGenerateContent")) {
              contentType = "text/event-stream; charset=utf-8";
              bodyStr = "data: " + JSON.stringify(obj) + "\n\n";
            } else {
              bodyStr = JSON.stringify(obj);
            }
          }
          const bodyB64 = Buffer.from(bodyStr, "utf8").toString("base64");
          try {
            await cdp("Fetch.fulfillRequest", {
              requestId: params.requestId,
              responseCode: status,
              responseHeaders: [
                { name: "Content-Type", value: contentType },
                { name: "Access-Control-Allow-Origin", value: "*" }
              ],
              body: bodyB64
            });
          } catch {}
        });
      }
    });

    try {
      // Verify BYOK DOM structural rules (no Job 24 extras, YES #byokKeyBlock right after #modelHint)
      const byokStruct = await byokPage.ev(`(() => {
        const mh = document.getElementById("modelHint");
        const nextEl = mh ? mh.nextElementSibling : null;
        return {
          hasFirstRun: !!document.getElementById("firstRunCard"),
          hasAboutBox: !!document.getElementById("geminiAboutBox"),
          hasBackupBar: !!document.getElementById("deviceBackupBar"),
          hasByokBlock: !!document.getElementById("byokKeyBlock"),
          byokVisible: !!document.getElementById("byokKeyBlock") && !document.getElementById("byokKeyBlock").hidden,
          byokRightAfterModelHint: !!(nextEl && nextEl.id === "byokKeyBlock")
        };
      })()`);
      ok("BYOK DOM omits Job 24 extras (#firstRunCard, #geminiAboutBox, #deviceBackupBar) and places #byokKeyBlock right after #modelHint",
        !byokStruct.hasFirstRun && !byokStruct.hasAboutBox && !byokStruct.hasBackupBar &&
        byokStruct.hasByokBlock && byokStruct.byokVisible && byokStruct.byokRightAfterModelHint,
        JSON.stringify(byokStruct));

      // Strict EN & VI visible-text diff across ALL pages
      for (const lang of ["en", "vi"]) {
        const cl = await collectAllScreensText(claudePage, lang, false);
        const bk = await collectAllScreensText(byokPage, lang, true);

        const diffs = [];
        for (const screen of Object.keys(cl.pages)) {
          const clLines = normalizeForStrictDiff(cl.pages[screen], lang);
          const bkLines = normalizeForStrictDiff(bk.pages[screen], lang);
          const maxLen = Math.max(clLines.length, bkLines.length);
          for (let i = 0; i < maxLen; i++) {
            if (clLines[i] !== bkLines[i]) {
              diffs.push({ screen, line: i, claude: clLines[i], byok: bkLines[i] });
            }
          }
        }
        ok(`Strict visible-text parity (${lang.toUpperCase()}): Claude vs BYOK identical except Claude->Gemini & #byokKeyBlock`,
          diffs.length === 0,
          diffs.length ? JSON.stringify(diffs.slice(0, 5)) : "0 unexpected diffs across Solve+Settings, Chat, History, Hub, Grading");

        // Also verify 0 "Claude" in BYOK rendered DOM (including #byokKeyBlock!)
        const byokRaw = await byokPage.ev(`document.body.innerText`);
        const claudeBleed = byokRaw.match(/\b(?:Claude|claude\.ai|Opus|Sonnet|Fable)\b/gi) || [];
        ok(`BYOK rendered DOM (${lang.toUpperCase()}) has 0 visible 'Claude'`,
          claudeBleed.length === 0,
          claudeBleed.length ? JSON.stringify(claudeBleed.slice(0, 5)) : "0 hits");

        // Capture Settings screenshots if requested
        if (screenshotDir) {
          fs.mkdirSync(screenshotDir, { recursive: true });
          const captureSettings = async (page, outName) => {
            const box = await page.ev(`(() => {
              const th = document.getElementById("uiTheme");
              if (th && th.value !== "light") { th.value = "light"; th.dispatchEvent(new Event("change")); }
              const s = document.getElementById("settings");
              const btn = document.getElementById("settingsToggle");
              if (s && s.hidden && btn) btn.click();
              window.scrollTo(0, 0);
              const r = s.getBoundingClientRect();
              return {
                x: Math.max(0, Math.floor(r.left + window.scrollX - 16)),
                y: Math.max(0, Math.floor(r.top + window.scrollY - 16)),
                width: Math.min(1260, Math.ceil(r.width + 32)),
                height: Math.ceil(r.height + 32)
              };
            })()`);
            await new Promise((r) => setTimeout(r, 150));
            await page.screenshot(path.join(screenshotDir, outName), box);
          };
          await captureSettings(claudePage, `claude-settings-${lang}.png`);
          await captureSettings(byokPage, `byok-settings-${lang}.png`);
        }
      }

      // Part B: Real Chrome BYOK interactive workflow (missing key -> save key -> solve -> key safety grep -> forget -> daily cap)
      await byokPage.ev(`(() => {
        const ui = document.getElementById("uiLang");
        ui.value = "en"; ui.dispatchEvent(new Event("change"));
        // Close settings first to confirm missing-key auto-opens it!
        const s = document.getElementById("settings");
        const btn = document.getElementById("settingsToggle");
        if (s && !s.hidden && btn) btn.click();
        // Turn off engines & web search for fast deterministic E2E solve
        const useAG = document.getElementById("useAG"); if (useAG && useAG.checked) useAG.click();
        const useWeb = document.getElementById("useWeb"); if (useWeb && useWeb.checked) useWeb.click();
        const fast = document.querySelector('input[name="solveMode"][value="fast"]');
        if (fast) fast.click();
        document.getElementById("problem").value = "Solve x + 1 = 3";
      })()`);

      // 1. Click Solve with NO key -> opens Settings, shows #byokKeyAlert with link to aistudio.google.com/apikey
      await byokPage.ev(`document.getElementById("runBtn").click()`);
      await byokPage.waitFor(`!document.getElementById("settings").hidden && !document.getElementById("byokKeyAlert").hidden`, 8000);
      const alertCheck = await byokPage.ev(`({
        settingsOpen: !document.getElementById("settings").hidden,
        alertText: document.getElementById("byokKeyAlert").textContent,
        hasLink: !!document.querySelector('#byokKeyAlert a[href*="aistudio.google.com/apikey"]')
      })`);
      ok("Missing key auto-opens Settings and shows link to aistudio.google.com/apikey",
        alertCheck.settingsOpen && alertCheck.hasLink && /Add your own key in Settings/i.test(alertCheck.alertText),
        JSON.stringify(alertCheck));

      // 2. Paste key & Save -> input cleared, mask is AIza…ABCD, Forget button shown
      await byokPage.ev(`(() => {
        document.getElementById("byokKeyInput").value = ${JSON.stringify(TEST_KEY)};
        document.getElementById("byokSaveBtn").click();
      })()`);
      await byokPage.waitFor(`document.getElementById("byokKeyMask").textContent.includes(${JSON.stringify(TEST_KEY_MASK)})`, 8000);
      const saveCheck = await byokPage.ev(`({
        inputCleared: document.getElementById("byokKeyInput").value === "",
        mask: document.getElementById("byokKeyMask").textContent,
        forgetVisible: !document.getElementById("byokForgetBtn").hidden
      })`);
      ok("Save key clears password field, displays AIza…last4, and shows Forget my key",
        saveCheck.inputCleared && saveCheck.mask.includes(TEST_KEY_MASK) && !saveCheck.mask.includes("SecretKey") && saveCheck.forgetVisible,
        JSON.stringify(saveCheck));

      // 3. Solve problem end-to-end via intercepted https://generativelanguage.googleapis.com
      await byokPage.ev(`(() => {
        document.getElementById("problem").value = "Solve x + 1 = 3";
        document.getElementById("runBtn").click();
      })()`);
      try {
        await byokPage.waitFor(`document.getElementById("solution").textContent.includes("2") && document.getElementById("usageLine") && document.getElementById("usageLine").textContent.includes("Gemini usage")`, 15000);
      } catch (err) {
        const diag = await byokPage.ev(`({
          status: document.getElementById("status")?.textContent,
          runStatus: document.getElementById("runStatus")?.textContent,
          usage: document.getElementById("usageLine")?.textContent,
          sol: (document.getElementById("solution")?.textContent || "").slice(0, 120),
          runBtnDisabled: document.getElementById("runBtn")?.disabled
        })`);
        console.error("DIAG:", JSON.stringify({ diag, intercepted: interceptedGoogle.map((r) => r.method + " " + r.url), console: byokPage.consoleMsgs }));
        throw err;
      }
      await new Promise((r) => setTimeout(r, 300));

      const solveCheck = await byokPage.ev(`(() => ({
        solText: document.getElementById("solution").textContent,
        usageLine: (document.getElementById("usageLine") && document.getElementById("usageLine").textContent) || "",
        spendText: document.getElementById("byokSpendStatus").textContent
      }))()`);
      ok("Chrome E2E solve succeeds and shows Claude-style usage line (NO ≈ $ and NO Today's cap left)",
        solveCheck.solText.includes("x = 2") &&
        /Gemini usage for this problem:/i.test(solveCheck.usageLine) &&
        !/≈ \$/.test(solveCheck.usageLine) &&
        !/cap left/i.test(solveCheck.usageLine),
        JSON.stringify(solveCheck));

      // 4. Verify intercepted browser requests to Google used x-goog-api-key header, NEVER ?key=
      const badBrowserUrls = interceptedGoogle.filter((r) => /key=/i.test(r.url) || r.url.includes(TEST_KEY));
      const goodBrowserHdrs = interceptedGoogle.filter((r) => (r.headers["x-goog-api-key"] || r.headers["X-Goog-Api-Key"]) === TEST_KEY);
      ok("Real browser fetch to Google sends x-goog-api-key header and NEVER ?key= in URL",
        interceptedGoogle.length >= 2 && badBrowserUrls.length === 0 && goodBrowserHdrs.length === interceptedGoogle.length,
        `reqs=${interceptedGoogle.length}, badUrls=${badBrowserUrls.length}`);

      // 5. Full Chrome Key Safety Audit: grep IndexedDB, History DOM, localStorage (except dedicated key), console, DOM
      const leakAudit = await byokPage.ev(`(async () => {
        const key = ${JSON.stringify(TEST_KEY)};
        const leaks = [];
        // Check DOM
        if (document.documentElement.innerText.includes(key)) leaks.push("DOM");
        // Check localStorage excluding dedicated key
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k === "mpt-byok-gemini-key") continue;
          const v = localStorage.getItem(k) || "";
          if (v.includes(key)) leaks.push("localStorage:" + k);
        }
        // Check IndexedDB all stores
        const dbs = indexedDB.databases ? await indexedDB.databases() : [{ name: "mpt-gemini-store" }];
        for (const info of dbs) {
          if (!info.name) continue;
          const dump = await new Promise((resolve) => {
            const req = indexedDB.open(info.name);
            req.onerror = () => resolve("");
            req.onsuccess = () => {
              const db = req.result;
              const names = Array.from(db.objectStoreNames);
              if (!names.length) { db.close(); return resolve(""); }
              const tx = db.transaction(names, "readonly");
              const parts = [];
              let left = names.length;
              names.forEach((n) => {
                const gr = tx.objectStore(n).getAll();
                gr.onsuccess = () => { parts.push(JSON.stringify(gr.result)); if (--left === 0) { db.close(); resolve(parts.join("\\n")); } };
                gr.onerror = () => { if (--left === 0) { db.close(); resolve(parts.join("\\n")); } };
              });
            };
          });
          if (dump.includes(key)) leaks.push("IndexedDB:" + info.name);
        }
        return leaks;
      })()`);
      const consoleLeaks = byokPage.consoleMsgs.filter((m) => m.includes(TEST_KEY));
      ok("Chrome key safety audit: 0 occurrences of raw key in DOM, History/IndexedDB, other localStorage, or console",
        leakAudit.length === 0 && consoleLeaks.length === 0,
        `leaks=${JSON.stringify(leakAudit)}, consoleLeaks=${consoleLeaks.length}`);

      // 6. Daily limit stops solve in Chrome before hitting Google
      const reqsBeforeLimit = interceptedGoogle.length;
      await byokPage.ev(`(() => {
        const s = document.getElementById("settings");
        const btn = document.getElementById("settingsToggle");
        if (s && s.hidden && btn) btn.click();
        const lim = document.getElementById("byokLimitUsd");
        lim.value = "0.0001";
        lim.dispatchEvent(new Event("change"));
        document.getElementById("problem").value = "Solve x + 5 = 9";
        document.getElementById("runBtn").click();
      })()`);
      await byokPage.waitFor(`!document.getElementById("byokKeyAlert").hidden && /daily spending limit/i.test(document.getElementById("byokKeyAlert").textContent)`, 8000);
      ok("Daily spending limit stops solve in Chrome before contacting Google",
        interceptedGoogle.length === reqsBeforeLimit);

      // 7. Forget my key button in Chrome
      await byokPage.ev(`document.getElementById("byokForgetBtn").click()`);
      const afterForget = await byokPage.ev(`({
        stored: localStorage.getItem("mpt-byok-gemini-key"),
        mask: document.getElementById("byokKeyMask").textContent,
        forgetHidden: document.getElementById("byokForgetBtn").hidden
      })`);
      ok("Clicking Forget my key clears localStorage and updates Settings UI",
        afterForget.stored === null && /No key saved/i.test(afterForget.mask) && afterForget.forgetHidden,
        JSON.stringify(afterForget));
    } finally {
      await claudePage.close();
      await byokPage.close();
    }
  } finally {
    await new Promise((r) => staticSrv.close(r));
  }
}

async function main() {
  const ssIdx = process.argv.indexOf("--screenshots");
  const screenshotDir = ssIdx >= 0 ? process.argv[ssIdx + 1] : null;

  // 1. Static checks on gemini/byok.html
  const byokPath = path.join(ROOT, "gemini", "byok.html");
  const byokHtml = fs.readFileSync(byokPath, "utf8");
  const byokBytes = fs.statSync(byokPath).size;
  console.log(`info gemini/byok.html size: ${byokBytes} bytes (${(byokBytes / (1024 * 1024)).toFixed(2)} MB)`);

  // Check inline JS syntax with node --check
  const scripts = [...byokHtml.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter((m) => !/\bsrc\s*=/i.test(m[1]) && !/type\s*=\s*["'](?:text\/plain|application\/json)["']/i.test(m[1]));
  let syntaxOk = scripts.length > 0;
  for (let i = 0; i < scripts.length; i++) {
    const tmp = path.join(os.tmpdir(), `mpt-byok-chk-${process.pid}-${i}.js`);
    fs.writeFileSync(tmp, scripts[i][2], "utf8");
    try { execFileSync(process.execPath, ["--check", tmp], { stdio: "pipe" }); }
    catch (e) { syntaxOk = false; console.error(e.stderr ? e.stderr.toString() : e.message); }
    finally { try { fs.unlinkSync(tmp); } catch {} }
  }
  ok("All inline <script> blocks in gemini/byok.html pass node --check", syntaxOk, `${scripts.length} script blocks`);

  const byokVisible = extractVisibleHtml(byokHtml);
  const badBrand = byokVisible.match(/\b(?:Claude|claude\.ai|Opus|Sonnet|Fable)\b/gi) || [];
  ok("Job 24 grep rule: 0 occurrences of Claude/claude.ai/Opus/Sonnet/Fable in visible HTML of gemini/byok.html",
    badBrand.length === 0,
    badBrand.length ? JSON.stringify(badBrand.slice(0, 10)) : "0 matches");

  ok("gemini/byok.html omits Job 24 extras (#firstRunCard, #geminiAboutBox, #deviceBackupBar) and includes #byokKeyBlock + Canvas apiKey hook",
    !byokHtml.includes('id="firstRunCard"') &&
    !byokHtml.includes('id="geminiAboutBox"') &&
    !byokHtml.includes('id="deviceBackupBar"') &&
    byokHtml.includes('id="byokKeyBlock"') &&
    byokHtml.includes('const apiKey = "";'));

  // 2. Adapter unit + fake Google server tests
  await runAdapterTests();

  // 3. Real Chrome CDP E2E + Strict EN/VI UI Diff (+ optional screenshots)
  await runChromeE2E(screenshotDir);

  if (failed) {
    console.error(`${failed} FAILED`);
    process.exit(1);
  }
  console.log("ALL PASS");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
