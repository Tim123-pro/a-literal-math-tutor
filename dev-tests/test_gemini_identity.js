#!/usr/bin/env node
"use strict";
/**
 * Job 24 Tests — Gemini Identity Grep Test, First-Run Screen, Settings About Note & Usage/Cap Line
 *
 * 1. Static HTML grep test on gemini/index.html: strips <script>, <style>, and <!-- comments -->
 *    and fails if any visible text or user-facing attribute (aria-label, title, placeholder)
 *    contains "Claude", "claude.ai", "Opus", "Sonnet", or "Fable".
 * 2. Verifies Claude's index.html still says "Claude" (no accidental branding bleed).
 * 3. Real headless Chrome CDP E2E on gemini/index.html + real gemini/server/server.js:
 *    - First-run screen: shown on first visit, switching language + background + presentation style
 *      and saving persists all 3 values across reload, and does NOT show again on second visit.
 *    - First-run screen "Skip" on a fresh profile hides it and keeps it hidden across reload.
 *    - Rendered DOM across Solve, Settings, History, Hub, Grading Works, and Chat has 0 visible "Claude".
 *    - Settings About note displays the model from X-Gemini-Model-Used and engine-independence text.
 *    - Solving displays "Gemini usage ... ≈ $..." plus today's remaining cap (calls / tokens / $) from /api/models.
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
  return null;
}

let failed = 0;
function ok(label, cond, detail = "") {
  console.log((cond ? "ok   " : "FAIL ") + label + (detail ? " — " + detail : ""));
  if (!cond) failed++;
}

function extractVisibleHtml(html) {
  let s = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  // Keep user-facing attributes (aria-label, title, placeholder) alongside inner text
  const attrTexts = [];
  s.replace(/\b(?:aria-label|title|placeholder)\s*=\s*"([^"]*)"/gi, (_, v) => { attrTexts.push(v); return ""; });
  const textOnly = s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  return textOnly + " " + attrTexts.join(" ");
}

async function runChromeCheck(origin, testFn) {
  const chromeBin = findChrome();
  if (!chromeBin) throw new Error("Chrome not found");
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "mpt-j24-"));
  const chrome = spawn(chromeBin, [
    "--headless=new", "--disable-gpu", "--no-sandbox",
    "--remote-debugging-port=0", "--user-data-dir=" + userDir, origin + "/"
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
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message));
      else p.resolve(m.result);
    }
  });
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

  try {
    await cdp("Page.enable");
    return await testFn({ cdp, ev, waitFor });
  } finally {
    try { ws.close(); } catch {}
    try { chrome.kill(); } catch {}
    setTimeout(() => { try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {} }, 400);
  }
}

async function main() {
  // 1. Static HTML grep test on gemini/index.html & index.html
  const geminiHtml = fs.readFileSync(path.join(ROOT, "gemini", "index.html"), "utf8");
  const claudeHtml = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");

  const geminiVisible = extractVisibleHtml(geminiHtml);
  const badMatches = geminiVisible.match(/\b(?:Claude|claude\.ai|Opus|Sonnet|Fable)\b/gi) || [];
  ok("grep test: 0 occurrences of Claude/claude.ai/Opus/Sonnet/Fable in visible HTML of gemini/index.html",
    badMatches.length === 0,
    badMatches.length ? `found=${JSON.stringify(badMatches.slice(0, 10))}` : "0 matches");

  ok("gemini/index.html visible HTML contains Gemini branding (Ask Gemini, etc.)",
    geminiVisible.includes("Ask Gemini") && geminiVisible.includes("About this Gemini build"));

  const claudeVisible = extractVisibleHtml(claudeHtml);
  ok("Claude index.html keeps Claude branding unchanged",
    claudeVisible.includes("Ask Claude") && claudeVisible.includes("Runs on your own Claude account"));

  // Verify publishing checklist exists in gemini/README.md
  const readme = fs.readFileSync(path.join(ROOT, "gemini", "README.md"), "utf8");
  ok("gemini/README.md includes publishing checklist referencing build, tests, deploy & /api/models",
    /Publishing a New Version/i.test(readme) && readme.includes("tools/build.py --all --check") && readme.includes("/api/models"));

  // 2. Real Chrome CDP E2E: First-run screen (save + skip), 0 visible Claude in DOM, Settings About, Usage + Cap left
  if (!findChrome()) {
    console.log("SKIP Chrome CDP checks (Chrome not found)");
    process.exit(failed ? 1 : 0);
  }

  const fakeUpstream = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      if (req.url.startsWith("/v1beta/models?")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({
          models: [
            { name: "models/gemini-3.1-pro-preview", displayName: "Gemini 3.1 Pro Preview", supportedGenerationMethods: ["generateContent"], inputTokenLimit: 1048576 },
            { name: "models/gemini-3-flash", displayName: "Gemini 3 Flash", supportedGenerationMethods: ["generateContent"], inputTokenLimit: 1048576 },
            { name: "models/gemini-2.5-flash-lite", displayName: "Gemini 2.5 Flash-Lite", supportedGenerationMethods: ["generateContent"], inputTokenLimit: 1048576 }
          ]
        }));
      }
      const reply = "Solving $x + 2 = 5$ gives $x = 3$.\n<final>x = 3</final>";
      if (req.url.includes(":streamGenerateContent")) {
        res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
        res.write("data: " + JSON.stringify({
          candidates: [{ content: { parts: [{ text: reply }] }, finishReason: "STOP" }],
          usageMetadata: { promptTokenCount: 1500, candidatesTokenCount: 400 }
        }) + "\n\n");
        return res.end();
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        candidates: [{ content: { parts: [{ text: reply }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 1500, candidatesTokenCount: 400 }
      }));
    });
  });
  await new Promise((r) => fakeUpstream.listen(0, "127.0.0.1", r));

  const appServer = createServer({
    repoRoot: ROOT,
    geminiBaseUrl: `http://127.0.0.1:${fakeUpstream.address().port}`,
    apiKey: "TEST-FAKE-KEY-JOB24",
    dailyCallCap: 500,
    dailyTokenCap: 2000000,
    dailyCostCapUsd: 5.0,
    log: () => {}
  });
  await new Promise((r) => appServer.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${appServer.address().port}`;

  try {
    // 2a. First-run screen: Save flow, persistence across reload, 0 visible Claude across tabs, About note & Usage line
    await runChromeCheck(origin, async ({ cdp, ev, waitFor }) => {
      await waitFor(`Boolean(document.querySelector('#firstRunCard') && !document.querySelector('#firstRunCard').hidden && !document.querySelector('#runBtn').disabled)`);
      const firstShow = await ev(`!document.querySelector('#firstRunCard').hidden`);
      ok("First-run screen is shown on initial visit in Gemini build", firstShow === true);

      // Select Vietnamese, Detailed explanation, and custom background -> Save & start
      await ev(`(() => {
        const l = document.querySelector('#frLang'); l.value = 'vi'; l.dispatchEvent(new Event('change'));
        const p = document.querySelector('#frPresent'); p.value = 'detail';
        document.querySelector('#frBg').value = 'Lớp 9 (Việt Nam), vững Vi-ét';
        document.querySelector('#frSaveBtn').click();
      })()`);

      const afterSave = await ev(`({
        cardHidden: document.querySelector('#firstRunCard').hidden,
        uiLang: document.querySelector('#uiLang').value,
        lang: document.querySelector('#lang').value,
        present: document.querySelector('#presentSel').value,
        bg: document.querySelector('#background').value
      })`);
      ok("First-run Save hides card and updates language, presentation style & background",
        afterSave.cardHidden && afterSave.uiLang === "vi" && afterSave.lang === "vi" &&
        afterSave.present === "detail" && afterSave.bg.includes("Lớp 9"),
        JSON.stringify(afterSave));

      // Reload -> first-run screen must stay hidden and saved values must persist
      await ev(`window.__preReload = 1`);
      await cdp("Page.reload", { ignoreCache: false });
      await waitFor(`!window.__preReload && Boolean(document.querySelector('#runBtn') && !document.querySelector('#runBtn').disabled)`);
      const afterReload = await ev(`({
        cardHidden: document.querySelector('#firstRunCard').hidden,
        uiLang: document.querySelector('#uiLang').value,
        present: document.querySelector('#presentSel').value,
        bg: document.querySelector('#background').value
      })`);
      ok("First-run screen stays hidden on second visit and saved values persist",
        afterReload.cardHidden && afterReload.uiLang === "vi" && afterReload.present === "detail" && afterReload.bg.includes("Lớp 9"),
        JSON.stringify(afterReload));

      // Check rendered visible text across ALL tabs + Settings + Chat for ZERO occurrences of "Claude"
      const domAudit = await ev(`(async () => {
        const chunks = [];
        document.querySelector('#settingsToggle').click();
        chunks.push(document.body.innerText);
        document.querySelector('#chatLaunch').click();
        chunks.push(document.querySelector('#chat').innerText);
        document.querySelector('#chatClose').click();
        for (const p of ['history', 'hub', 'grading', 'solve']) {
          document.querySelector('[data-page="' + p + '"]').click();
          await new Promise(r => setTimeout(r, 120));
          chunks.push(document.body.innerText);
        }
        const all = chunks.join(' ');
        const hits = all.match(/\\bclaude(?:\\.ai)?\\b/gi) || [];
        return { hits, aboutModel: document.querySelector('#geminiAboutModel')?.textContent || '', aboutEngines: document.querySelector('#geminiAboutEngines')?.textContent || '', aboutQuota: document.querySelector('#geminiAboutQuota')?.textContent || '' };
      })()`);
      ok("Rendered DOM across Solve, Settings, Chat, History, Hub & Grading Works has 0 visible 'Claude'",
        domAudit.hits.length === 0,
        domAudit.hits.length ? JSON.stringify(domAudit.hits) : "0 hits");

      // Run a Fast solve (without engines so it completes in <2s) -> check About X-Gemini-Model-Used + Usage line with ≈ $ + cap left
      await ev(`(() => {
        document.querySelector('input[name="solveMode"][value="fast"]').click();
        const useAG = document.querySelector('#useAG'); if (useAG.checked) useAG.click();
        const useWeb = document.querySelector('#useWeb'); if (useWeb.checked) useWeb.click();
        document.querySelector('#problem').value = 'Solve x + 2 = 5';
        document.querySelector('#runBtn').click();
      })()`);
      await waitFor(`(() => {
        const u = document.querySelector('#usageLine')?.textContent || '';
        return u.includes('Gemini usage') && u.includes('$') ? u : '';
      })()`, 20000);

      const postSolve = await ev(`({
        usageLine: document.querySelector('#usageLine')?.textContent || '',
        aboutModel: document.querySelector('#geminiAboutModel')?.textContent || '',
        aboutEngines: document.querySelector('#geminiAboutEngines')?.textContent || '',
        aboutQuota: document.querySelector('#geminiAboutQuota')?.textContent || ''
      })`);
      ok("Usage line reports Gemini tokens, calls, ≈ $ cost, and today's cap left",
        postSolve.usageLine.includes("Gemini usage") && postSolve.usageLine.includes("≈ $") &&
        /(Today's cap left|Hạn mức hôm nay còn lại)/.test(postSolve.usageLine) &&
        postSolve.usageLine.includes("/500"),
        postSolve.usageLine);
      ok("Settings About note shows X-Gemini-Model-Used and engine independence",
        postSolve.aboutModel.includes("X-Gemini-Model-Used") && postSolve.aboutModel.includes("gemini-3-flash") &&
        /AlphaGeometry 2.*SymPy/i.test(postSolve.aboutEngines) && postSolve.aboutQuota.includes("/500"),
        JSON.stringify({ model: postSolve.aboutModel, quota: postSolve.aboutQuota }));
    });

    // 2b. Fresh profile: verify "Skip" button dismisses first-run screen and stays hidden on reload
    await runChromeCheck(origin, async ({ cdp, ev, waitFor }) => {
      await waitFor(`Boolean(document.querySelector('#firstRunCard') && !document.querySelector('#firstRunCard').hidden)`);
      await ev(`document.querySelector('#frSkipBtn').click()`);
      const skippedNow = await ev(`document.querySelector('#firstRunCard').hidden`);
      await ev(`window.__preSkip = 1`);
      await cdp("Page.reload", { ignoreCache: false });
      await waitFor(`!window.__preSkip && Boolean(document.querySelector('#runBtn'))`);
      const skippedReload = await ev(`document.querySelector('#firstRunCard').hidden`);
      ok("First-run screen is skippable and stays hidden after reload", skippedNow === true && skippedReload === true);
    });
  } finally {
    appServer.close();
    fakeUpstream.close();
  }

  console.log(failed ? `${failed} FAILED` : "ALL PASS");
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
