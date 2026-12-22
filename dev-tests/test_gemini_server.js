#!/usr/bin/env node
// Tests for Job 20: Route B Gemini server endpoints, Google Search grounding,
// rate limiting, daily cap, request size cap, MIME types, path traversal, no prompt logging, and secret-leak grep.
const fs = require("fs");
const http = require("http");
const path = require("path");
const { createServer } = require("../gemini/server/server");

const ROOT = path.join(__dirname, "..");
const FAKE_SECRET = "TEST_SECRET_KEY_DO_NOT_LEAK_987654321";
// The generic rules (ranking, prices, fallback, thinking) are tested on the frozen Gemini 3 list; today's list has
// its own tests in test_gemini4.js.
const OLD_MODELS = path.join(ROOT, "dev-tests", "fixtures", "models-gemini-3.json");
const PROMPT_MARKER = "SECRET_PROMPT_MARKER_XYZ_42";

let failed = 0;
function ok(label, cond, detail = "") {
  console.log((cond ? "ok   " : "FAIL ") + label + (detail ? " — " + detail : ""));
  if (!cond) failed++;
}

async function run() {
  let upstreamReqs = [];
  const serverLogs = [];

  // Fake Gemini upstream API server
  const fakeUpstream = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      let body = {};
      try { body = raw ? JSON.parse(raw) : {}; } catch {}
      upstreamReqs.push({ url: req.url, headers: req.headers, body });

      if (req.url.startsWith("/v1beta/models?")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({
          models: [
            { name: "models/gemini-2.5-pro", inputTokenLimit: 1048576 },
            { name: "models/gemini-2.5-flash", inputTokenLimit: 1048576 },
            { name: "models/gemini-2.5-flash-lite", inputTokenLimit: 1048576 }
          ]
        }));
      }

      // Google Search grounding request
      if (Array.isArray(body.tools) && body.tools.some((t) => t.google_search)) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({
          candidates: [{
            content: { parts: [{ text: "Power of a point theorem states PA*PB = PC*PD." }] },
            groundingMetadata: {
              groundingChunks: [
                { web: { uri: "https://math.example.org/power-of-point", title: "Power of a Point" } }
              ],
              groundingSupports: [
                { segment: { text: "For chords intersecting at P, PA*PB = PC*PD." }, groundingChunkIndices: [0] }
              ]
            }
          }],
          usageMetadata: { promptTokenCount: 30, candidatesTokenCount: 25 }
        }));
      }

      if (req.url.includes("gemini-3.1-pro-preview:") || req.url.includes("gemini-3-pro:")) {
        const txt0 = (body.contents && body.contents[0] && body.contents[0].parts && body.contents[0].parts[0] && body.contents[0].parts[0].text) || "";
        if (txt0.includes("SIMULATE_404_31") && req.url.includes("gemini-3.1-pro-preview:")) {
          res.writeHead(404, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ error: { message: "models/gemini-3.1-pro-preview is not found for API version v1beta" } }));
        }
        if (txt0.includes("SIMULATE_PLAIN_404")) {
          res.writeHead(404, { "Content-Type": "text/plain" });
          return res.end("Not Found");
        }
        if (txt0.includes("SIMULATE_404_30") && req.url.includes("gemini-3-pro:")) {
          res.writeHead(404, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ error: { message: "models/gemini-3-pro is deprecated" } }));
        }
      }

      const txt = (body.contents && body.contents[0] && body.contents[0].parts && body.contents[0].parts[0] && body.contents[0].parts[0].text) || "";
      if (txt.includes("LEAK_ERROR_TEST")) {
        res.writeHead(500, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ error: { message: "Upstream failed with key " + FAKE_SECRET } }));
      }

      if (req.url.includes(":streamGenerateContent")) {
        res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
        res.write("data: " + JSON.stringify({ candidates: [{ content: { parts: [{ text: "Stream " }] } }] }) + "\n\n");
        res.write("data: " + JSON.stringify({ candidates: [{ content: { parts: [{ text: "OK" }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 15, candidatesTokenCount: 5 } }) + "\n\n");
        return res.end();
      }

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        candidates: [{ content: { parts: [{ text: "Generated OK" }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 25, candidatesTokenCount: 10 }
      }));
    });
  });

  await new Promise((r) => fakeUpstream.listen(0, "127.0.0.1", r));
  const upPort = fakeUpstream.address().port;

  const srv = createServer({
    repoRoot: ROOT,
    modelsPath: OLD_MODELS,
    geminiBaseUrl: `http://127.0.0.1:${upPort}`,
    apiKey: FAKE_SECRET,
    rateLimitRpm: 10,
    dailyCallCap: 20,
    dailyTokenCap: 100000,
    maxBodyBytes: 4096,
    log: (line) => serverLogs.push(line)
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  const base = `http://127.0.0.1:${port}`;

  const allResponses = [];
  const fetchText = async (url, init) => {
    const r = await fetch(url, init);
    const t = await r.text();
    allResponses.push(t);
    return { status: r.status, headers: r.headers, text: t };
  };

  try {
    // 1. Static files, MIME types, and path traversal guard
    const home = await fetchText(base + "/");
    ok("GET / serves gemini/index.html (200)", home.status === 200 && home.text.includes("gemini-api"));
    const lock = await fetchText(base + "/pyodide/pyodide-lock.json");
    ok("GET /pyodide/pyodide-lock.json serves with application/json", lock.status === 200 && (lock.headers.get("content-type") || "").includes("application/json"));
    const trav = await fetchText(base + "/pyodide/..%2F..%2Fpackage.json");
    ok("path traversal outside allowed dirs is blocked", trav.status === 403 || trav.status === 404, `status=${trav.status}`);

    // 2. /api/models validates against live models.list (newest 3.x missing -> picks 2.5 fallback and explains why)
    const mods = await fetchText(base + "/api/models");
    const modsJson = JSON.parse(mods.text);
    ok("GET /api/models checks live models.list and falls back when newest preferred ids are missing",
      mods.status === 200 && modsJson.checked === true && modsJson.roles.best.id === "gemini-2.5-pro" && /fell back/i.test(modsJson.roles.best.reason || "") && modsJson.quota.callsCap === 20,
      modsJson.roles.best.reason);

    // 3. /api/generate sends key via header ONLY (not URL) and tracks usage
    const gen = await fetchText(base + "/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gemini-2.5-flash", contents: [{ role: "user", parts: [{ text: PROMPT_MARKER }] }] })
    });
    const lastUp = upstreamReqs[upstreamReqs.length - 1];
    ok("POST /api/generate succeeds and passes API key only in x-goog-api-key header",
      gen.status === 200 && lastUp.headers["x-goog-api-key"] === FAKE_SECRET && !lastUp.url.includes(FAKE_SECRET));

    // 4. /api/stream proxies SSE chunks and meters tokens
    const st = await fetchText(base + "/api/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gemini-2.5-flash", contents: [{ role: "user", parts: [{ text: "stream please" }] }] })
    });
    ok("POST /api/stream returns SSE stream", st.status === 200 && st.text.includes("Stream ") && st.text.includes("OK"));

    // 5. /api/search returns grounded {title, url, snippet}
    const sr = await fetchText(base + "/api/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ objective: "power of a point", queries: ["power of a point theorem"] })
    });
    const srJson = JSON.parse(sr.text);
    ok("POST /api/search returns grounded {title, url, snippet}",
      sr.status === 200 && srJson.results.length === 1 && srJson.results[0].url === "https://math.example.org/power-of-point" && srJson.results[0].snippet.includes("PA*PB"));

    // 6. Request size cap (413)
    const big = await fetchText(base + "/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gemini-2.5-flash", contents: [{ role: "user", parts: [{ text: "A".repeat(6000) }] }] })
    });
    ok("oversized request rejected with HTTP 413 prompt_too_large", big.status === 413 && big.text.includes("prompt_too_large"));

    // 7. Secret scrubbing on upstream error
    const leak = await fetchText(base + "/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gemini-2.5-flash", contents: [{ role: "user", parts: [{ text: "LEAK_ERROR_TEST" }] }] })
    });
    ok("upstream error echoing secret key is scrubbed to [REDACTED]", leak.status === 500 && !leak.text.includes(FAKE_SECRET) && leak.text.includes("[REDACTED]"));

    // 8. Daily call cap & per-IP rate limit checks (dedicated small-cap server)
    const capSrv = createServer({
      repoRoot: ROOT,
    modelsPath: OLD_MODELS,
      geminiBaseUrl: `http://127.0.0.1:${upPort}`,
      apiKey: FAKE_SECRET,
      rateLimitRpm: 2,
      dailyCallCap: 5,
      log: () => {}
    });
    await new Promise((r) => capSrv.listen(0, "127.0.0.1", r));
    const capBase = `http://127.0.0.1:${capSrv.address().port}`;
    try {
      const pBody = JSON.stringify({ model: "gemini-2.5-flash", contents: [{ role: "user", parts: [{ text: "hi" }] }] });
      await fetchText(capBase + "/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: pBody });
      await fetchText(capBase + "/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: pBody });
      const rpmHit = await fetchText(capBase + "/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: pBody });
      ok("per-IP rate limit triggers HTTP 429 with Retry-After", rpmHit.status === 429 && rpmHit.headers.get("retry-after") != null && !JSON.parse(rpmHit.text).daily);
      // a fake X-Forwarded-For per request must not dodge the limit (the client writes that header)
      const spoof = await fetchText(capBase + "/api/generate", { method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113." + Math.floor(Math.random() * 250) }, body: pBody });
      ok("a faked X-Forwarded-For does not reset the per-IP limit", spoof.status === 429, `status=${spoof.status}`);
    } finally { capSrv.close(); }

    // 8b. only the configured models may be called with the owner's key
    const n0 = upstreamReqs.length;
    const other = await fetchText(base + "/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: "gemini-ultra-expensive-image", contents: [{ role: "user", parts: [{ text: "hi" }] }] }) });
    ok("a model outside gemini/models.json is refused (400) and never sent upstream", other.status === 400 && other.text.includes("model_not_allowed") && upstreamReqs.length === n0, `status=${other.status}`);
    const role = await fetchText(base + "/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: "gemini-2.5-flash-lite", contents: [{ role: "user", parts: [{ text: "hi" }] }] }) });
    ok("a configured role model is served", role.status === 200, `status=${role.status}`);

    // 8b. Job 26: mid-run 404 retries ONCE on next preference in that role, marks failed model unavailable, adapts thinkingConfig
    const fbSrv = createServer({
      repoRoot: ROOT,
    modelsPath: OLD_MODELS,
      geminiBaseUrl: `http://127.0.0.1:${upPort}`,
      apiKey: FAKE_SECRET,
      rateLimitRpm: 50,
      dailyCallCap: 50,
      log: () => {}
    });
    await new Promise((r) => fbSrv.listen(0, "127.0.0.1", r));
    const fbBase = `http://127.0.0.1:${fbSrv.address().port}`;
    try {
      // a 404 that isn't Google's "model not found" (wrong path, a proxy, the replay harness) must not switch models
      const plain = await fetchText(fbBase + "/api/generate", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "gemini-3.1-pro-preview", contents: [{ role: "user", parts: [{ text: "SIMULATE_PLAIN_404" }] }] }) });
      const modsAfter = JSON.parse((await fetchText(fbBase + "/api/models")).text);
      ok("a plain 404 is passed on and does NOT switch the role's model", plain.status !== 200 && !plain.headers.get("x-gemini-model-fallback") && JSON.stringify(modsAfter).includes("gemini-3.1-pro-preview"), `status=${plain.status}`);
      const r404 = await fetchText(fbBase + "/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "gemini-3.1-pro-preview",
          contents: [{ role: "user", parts: [{ text: "SIMULATE_404_31" }] }],
          generationConfig: { thinkingConfig: { thinkingLevel: "high" } }
        })
      });
      ok("mid-run 404 on gemini-3.1-pro-preview retries once on next live model (gemini-2.5-pro) and succeeds",
        r404.status === 200 && r404.headers.get("x-gemini-model-fallback") === "gemini-2.5-pro",
        `fallback=${r404.headers.get("x-gemini-model-fallback")}`);

      // Second call requesting deprecated gemini-3.1-pro-preview skips straight to gemini-3-pro without another 404
      const nBefore = upstreamReqs.length;
      const rSkip = await fetchText(fbBase + "/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "gemini-3.1-pro-preview", contents: [{ role: "user", parts: [{ text: "SIMULATE_404_31" }] }] })
      });
      ok("marked-unavailable model routes directly to fallback on next call (1 upstream req)",
        rSkip.status === 200 && upstreamReqs.length - nBefore === 1);

      // Fallback from level-mode gemini-3-pro -> budget-mode gemini-2.5-pro translates thinkingLevel -> thinkingBudget
      const rAdapt = await fetchText(fbBase + "/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "gemini-3-pro",
          contents: [{ role: "user", parts: [{ text: "SIMULATE_404_30" }] }],
          generationConfig: { thinkingConfig: { thinkingLevel: "high" } }
        })
      });
      const lastAdapted = upstreamReqs[upstreamReqs.length - 1];
      ok("fallback from 3.x to 2.5 translates thinkingLevel -> thinkingBudget",
        rAdapt.status === 200 && rAdapt.headers.get("x-gemini-model-fallback") === "gemini-2.5-pro" && lastAdapted.body.generationConfig.thinkingConfig.thinkingBudget === 8192,
        `fallback=${rAdapt.headers.get("x-gemini-model-fallback")}`);
    } finally { fbSrv.close(); }

    const daySrv = createServer({
      repoRoot: ROOT,
    modelsPath: OLD_MODELS,
      geminiBaseUrl: `http://127.0.0.1:${upPort}`,
      apiKey: FAKE_SECRET,
      rateLimitRpm: 50,
      dailyCallCap: 1,
      log: () => {}
    });
    await new Promise((r) => daySrv.listen(0, "127.0.0.1", r));
    const dayBase = `http://127.0.0.1:${daySrv.address().port}`;
    try {
      const pBody = JSON.stringify({ model: "gemini-2.5-flash", contents: [{ role: "user", parts: [{ text: "hi" }] }] });
      await fetchText(dayBase + "/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: pBody });
      const dayHit = await fetchText(dayBase + "/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: pBody });
      const dj = JSON.parse(dayHit.text);
      ok("daily call cap triggers HTTP 429 with daily=true and clear reset message", dayHit.status === 429 && dj.daily === true && dj.code === "daily_cap" && dj.message.includes("Resets at"));
    } finally { daySrv.close(); }

    // 8c. Job 27: USD cost cap, per-role request clamping, per-device fair share, same-origin 403, persistent counters
    const os = require("os");
    const cFile = path.join(os.tmpdir(), "mpt-counters-test-" + Date.now() + ".json");
    const guardSrv = createServer({
      repoRoot: ROOT,
    modelsPath: OLD_MODELS,
      geminiBaseUrl: `http://127.0.0.1:${upPort}`,
      apiKey: FAKE_SECRET,
      rateLimitRpm: 50,
      dailyCallCap: 50,
      dailyCostCapUsd: 0.0001, // tiny cap to verify USD spend triggers 429
      deviceDailyCallCap: 2,
      countersFile: cFile,
      log: () => {}
    });
    await new Promise((r) => guardSrv.listen(0, "127.0.0.1", r));
    const gBase = `http://127.0.0.1:${guardSrv.address().port}`;
    try {
      // Cross-origin -> 403; same-origin -> 200
      const badOrig = await fetchText(gBase + "/api/models", { headers: { Origin: "https://evil-site.example" } });
      ok("cross-origin request to /api/* is rejected with 403 origin_not_allowed", badOrig.status === 403 && badOrig.text.includes("origin_not_allowed"));
      const goodOrig = await fetchText(gBase + "/api/models", { headers: { Origin: gBase } });
      const gmJson = JSON.parse(goodOrig.text);
      ok("same-origin /api/models succeeds and reports USD cost quota", goodOrig.status === 200 && gmJson.quota.costCapUsd === 0.0001);

      // Per-role clamping: quick role clamps maxOutputTokens & thinkingBudget
      const clampRes = await fetchText(gBase + "/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Device-Id": "device_alpha_001" },
        body: JSON.stringify({
          model: "gemini-2.5-flash-lite",
          contents: [{ role: "user", parts: [{ text: "clamp test" }] }],
          generationConfig: { maxOutputTokens: 999999, thinkingConfig: { thinkingBudget: 999999 } }
        })
      });
      const clampedUp = upstreamReqs[upstreamReqs.length - 1];
      ok("server clamps maxOutputTokens and thinkingBudget by role (quick <= 4096 / 2048)",
        clampRes.status === 200 && clampedUp.body.generationConfig.maxOutputTokens === 4096 && clampedUp.body.generationConfig.thinkingConfig.thinkingBudget === 2048);

      // Trigger USD cost cap using Pro model (25 in + 10 out tokens at $1.25/$10 per 1M = $0.00013125 > $0.0001!)
      await fetchText(gBase + "/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Device-Id": "device_alpha_001" },
        body: JSON.stringify({ model: "gemini-2.5-pro", contents: [{ role: "user", parts: [{ text: "spend" }] }] })
      });
      const costHit = await fetchText(gBase + "/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Device-Id": "device_beta_002" },
        body: JSON.stringify({ model: "gemini-2.5-flash", contents: [{ role: "user", parts: [{ text: "after cap" }] }] })
      });
      ok("DAILY_COST_CAP_USD triggers HTTP 429 daily_cap with USD message",
        costHit.status === 429 && JSON.parse(costHit.text).code === "daily_cap" && costHit.text.includes("$"));
    } finally { guardSrv.close(); }

    // Counters survive restart when COUNTERS_FILE is set
    const restartSrv = createServer({
      repoRoot: ROOT,
    modelsPath: OLD_MODELS,
      geminiBaseUrl: `http://127.0.0.1:${upPort}`,
      apiKey: FAKE_SECRET,
      countersFile: cFile,
      log: () => {}
    });
    await new Promise((r) => restartSrv.listen(0, "127.0.0.1", r));
    try {
      const mAfter = JSON.parse((await fetchText(`http://127.0.0.1:${restartSrv.address().port}/api/models`)).text);
      ok("counters persist across server restart via COUNTERS_FILE", mAfter.quota.callsUsed === 2 && mAfter.quota.costUsedUsd > 0, JSON.stringify(mAfter.quota));
    } finally {
      restartSrv.close();
      try { fs.unlinkSync(cFile); } catch {}
    }

    // Per-device fair share: Device A hits cap while Device B still succeeds
    const fairSrv = createServer({
      repoRoot: ROOT,
    modelsPath: OLD_MODELS,
      geminiBaseUrl: `http://127.0.0.1:${upPort}`,
      apiKey: FAKE_SECRET,
      rateLimitRpm: 50,
      dailyCallCap: 50,
      dailyCostCapUsd: 10,
      deviceDailyCallCap: 1,
      log: () => {}
    });
    await new Promise((r) => fairSrv.listen(0, "127.0.0.1", r));
    const fBase = `http://127.0.0.1:${fairSrv.address().port}`;
    try {
      const b1 = JSON.stringify({ model: "gemini-2.5-flash", contents: [{ role: "user", parts: [{ text: "dev" }] }] });
      await fetchText(fBase + "/api/generate", { method: "POST", headers: { "Content-Type": "application/json", "X-Device-Id": "device_heavy_01" }, body: b1 });
      const devBlocked = await fetchText(fBase + "/api/generate", { method: "POST", headers: { "Content-Type": "application/json", "X-Device-Id": "device_heavy_01" }, body: b1 });
      const devOther = await fetchText(fBase + "/api/generate", { method: "POST", headers: { "Content-Type": "application/json", "X-Device-Id": "device_fresh_02" }, body: b1 });
      ok("per-device fair share blocks heavy device (429) while another device still succeeds (200)",
        devBlocked.status === 429 && JSON.parse(devBlocked.text).code === "device_daily_cap" && devOther.status === 200);
    } finally { fairSrv.close(); }

    // 8d. Job 31: Strongest available auto-upgrade for newer Pro id, fallback when it disappears,
    // allowedFamilies filtering, unpriced model exclusion, and max thinking + deepThink flag
    const j31Reqs = [];
    let failNewer40 = false;
    const j31Up = http.createServer((req, res) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        let body = {};
        try { body = raw ? JSON.parse(raw) : {}; } catch {}
        j31Reqs.push({ url: req.url, body });
        if (req.url.startsWith("/v1beta/models?")) {
          res.writeHead(200, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({
            models: [
              // Newer Pro id NOT in roles.best.preferences, priced in temp models.json -> should win "Strongest available"!
              { name: "models/gemini-4.0-pro", displayName: "Gemini 4.0 Pro", supportedGenerationMethods: ["generateContent"], inputTokenLimit: 2097152, supportedThinkingLevels: ["low", "medium", "high", "xhigh"], supportsDeepThink: true },
              { name: "models/gemini-3.1-pro-preview", displayName: "Gemini 3.1 Pro Preview", supportedGenerationMethods: ["generateContent"], inputTokenLimit: 1048576 },
              { name: "models/gemini-2.5-pro", displayName: "Gemini 2.5 Pro", supportedGenerationMethods: ["generateContent"], inputTokenLimit: 1048576 },
              { name: "models/gemini-3-flash", displayName: "Gemini 3 Flash", supportedGenerationMethods: ["generateContent"], inputTokenLimit: 1048576 },
              { name: "models/gemini-2.5-flash-lite", displayName: "Gemini 2.5 Flash-Lite", supportedGenerationMethods: ["generateContent"], inputTokenLimit: 1048576 },
              // Unpriced model in allowed family -> MUST NOT be offered or forwarded!
              { name: "models/gemini-9.0-pro", displayName: "Gemini 9.0 Pro Unpriced", supportedGenerationMethods: ["generateContent"], inputTokenLimit: 1048576 },
              // Disallowed family / non-text models -> MUST NOT be offered or forwarded!
              { name: "models/gemini-3-ultra", displayName: "Gemini 3 Ultra", supportedGenerationMethods: ["generateContent"], inputTokenLimit: 1048576 },
              { name: "models/imagen-3.0-generate-002", displayName: "Imagen 3", supportedGenerationMethods: ["predict"] },
              { name: "models/gemini-2.5-flash-preview-tts", displayName: "Gemini TTS", supportedGenerationMethods: ["generateContent"] },
              { name: "models/gemini-2.5-flash-image", displayName: "Gemini Image", supportedGenerationMethods: ["generateContent"] },
              { name: "models/embedding-001", displayName: "Embedding", supportedGenerationMethods: ["embedContent"] }
            ]
          }));
        }
        if (failNewer40 && req.url.includes("gemini-4.0-pro:")) {
          res.writeHead(404, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ error: { message: "models/gemini-4.0-pro is no longer available" } }));
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
          candidates: [{ content: { parts: [{ text: "Job31 OK" }] }, finishReason: "STOP" }],
          usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 10 }
        }));
      });
    });
    await new Promise((r) => j31Up.listen(0, "127.0.0.1", r));
    const j31UpPort = j31Up.address().port;

    const tmpModelsFile = path.join(os.tmpdir(), "mpt-j31-models-" + Date.now() + ".json");
    const j31Cfg = JSON.parse(fs.readFileSync(OLD_MODELS, "utf8"));
    // Add explicit price for gemini-4.0-pro & gemini-3-ultra (ultra is still outside allowedFamilies!),
    // while leaving gemini-9.0-pro UNPRICED to test strict pricing guard.
    j31Cfg.pricingPerMillionUsd["gemini-4.0-pro"] = { input: 2.50, output: 15.00 };
    j31Cfg.pricingPerMillionUsd["gemini-3-ultra"] = { input: 10.00, output: 40.00 };
    fs.writeFileSync(tmpModelsFile, JSON.stringify(j31Cfg), "utf8");

    const j31Srv = createServer({
      repoRoot: ROOT,
      modelsPath: tmpModelsFile,
      geminiBaseUrl: `http://127.0.0.1:${j31UpPort}`,
      apiKey: FAKE_SECRET,
      deepThinkEnabled: true,
      rateLimitRpm: 50,
      dailyCallCap: 50,
      log: () => {}
    });
    await new Promise((r) => j31Srv.listen(0, "127.0.0.1", r));
    const j31Base = `http://127.0.0.1:${j31Srv.address().port}`;
    try {
      const mRes = await fetchText(j31Base + "/api/models");
      const mj = JSON.parse(mRes.text);
      const offeredIds = (mj.availableModels || []).map((m) => m.id);
      ok("Job 31: Strongest available automatically picks newer Pro id (gemini-4.0-pro) with upgrade notice",
        mj.strongest && mj.strongest.id === "gemini-4.0-pro" && mj.roles.best.id === "gemini-4.0-pro" &&
        mj.strongest.notice === "đã chuyển sang gemini-4.0-pro (mới hơn)",
        JSON.stringify(mj.strongest));
      ok("Job 31: unpriced model (gemini-9.0-pro) is NOT offered in availableModels",
        !offeredIds.includes("gemini-9.0-pro"), JSON.stringify(offeredIds));
      ok("Job 31: models outside allowedFamilies / non-text (ultra, imagen, tts, image, embedding) are NOT offered",
        !offeredIds.includes("gemini-3-ultra") && !offeredIds.includes("imagen-3.0-generate-002") &&
        !offeredIds.includes("gemini-2.5-flash-preview-tts") && !offeredIds.includes("gemini-2.5-flash-image") &&
        !offeredIds.includes("embedding-001"),
        JSON.stringify(offeredIds));

      // Direct calls to unpriced / outside-family models -> 400 and never forwarded upstream
      const uBefore = j31Reqs.length;
      const unpricedReq = await fetchText(j31Base + "/api/generate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "gemini-9.0-pro", contents: [{ role: "user", parts: [{ text: "hi" }] }] })
      });
      const disallowedFamReq = await fetchText(j31Base + "/api/generate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "gemini-3-ultra", contents: [{ role: "user", parts: [{ text: "hi" }] }] })
      });
      const ttsReq = await fetchText(j31Base + "/api/generate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "gemini-2.5-flash-preview-tts", contents: [{ role: "user", parts: [{ text: "hi" }] }] })
      });
      ok("Job 31: unpriced & outside-allowedFamilies models return 400 and are never forwarded",
        unpricedReq.status === 400 && disallowedFamReq.status === 400 && ttsReq.status === 400 && j31Reqs.length === uBefore,
        `statuses=${unpricedReq.status}/${disallowedFamReq.status}/${ttsReq.status}`);

      // Deep mode max thinking + deepThink flag ONLY on Deep main solve
      const deepMainRes = await fetchText(j31Base + "/api/generate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "strongest", maxThinking: true, deepMainSolve: true, contents: [{ role: "user", parts: [{ text: "deep main" }] }] })
      });
      const deepMainUp = j31Reqs[j31Reqs.length - 1];
      ok("Job 31: Strongest + Deep main solve sends model's max thinkingLevel (xhigh) and opt-in deepThink=true",
        deepMainRes.status === 200 && deepMainRes.headers.get("x-gemini-model-used") === "gemini-4.0-pro" &&
        deepMainUp.body.generationConfig.thinkingConfig.thinkingLevel === "xhigh" &&
        deepMainUp.body.generationConfig.thinkingConfig.deepThink === true,
        JSON.stringify(deepMainUp.body.generationConfig.thinkingConfig));

      const nonMainRes = await fetchText(j31Base + "/api/generate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "strongest", maxThinking: true, contents: [{ role: "user", parts: [{ text: "deep verifier" }] }] })
      });
      const nonMainUp = j31Reqs[j31Reqs.length - 1];
      ok("Job 31: non-main Deep call sends max thinkingLevel without deepThink flag",
        nonMainRes.status === 200 && nonMainUp.body.generationConfig.thinkingConfig.thinkingLevel === "xhigh" &&
        nonMainUp.body.generationConfig.thinkingConfig.deepThink === undefined,
        JSON.stringify(nonMainUp.body.generationConfig.thinkingConfig));

      // Budget model max thinking -> 24576
      await fetchText(j31Base + "/api/generate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "gemini-2.5-pro", maxThinking: true, contents: [{ role: "user", parts: [{ text: "deep 2.5" }] }] })
      });
      const b25Up = j31Reqs[j31Reqs.length - 1];
      ok("Job 31: Gemini 2.5 Pro with maxThinking sends full maxThinkingBudget=24576 (no thinkingLevel)",
        b25Up.body.generationConfig.thinkingConfig.thinkingBudget === 24576 &&
        b25Up.body.generationConfig.thinkingConfig.thinkingLevel === undefined,
        JSON.stringify(b25Up.body.generationConfig.thinkingConfig));

      // Newer Pro disappears -> Strongest falls back cleanly to next strongest (gemini-3.1-pro-preview)
      failNewer40 = true;
      const fbNewer = await fetchText(j31Base + "/api/generate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "strongest", maxThinking: true, contents: [{ role: "user", parts: [{ text: "after 4.0 gone" }] }] })
      });
      const fbUp = j31Reqs[j31Reqs.length - 1];
      const mAfterGone = JSON.parse((await fetchText(j31Base + "/api/models")).text);
      ok("Job 31: when newer Pro disappears (404), Strongest falls back to next strongest (gemini-3.1-pro-preview) and caps thinkingLevel to high",
        fbNewer.status === 200 && fbNewer.headers.get("x-gemini-model-fallback") === "gemini-3.1-pro-preview" &&
        fbUp.body.generationConfig.thinkingConfig.thinkingLevel === "high" &&
        mAfterGone.strongest.id === "gemini-3.1-pro-preview",
        `fallback=${fbNewer.headers.get("x-gemini-model-fallback")}, level=${fbUp.body.generationConfig.thinkingConfig.thinkingLevel}, strongest=${mAfterGone.strongest.id}`);
    } finally {
      j31Srv.close();
      j31Up.close();
      try { fs.unlinkSync(tmpModelsFile); } catch {}
    }

    // 9. Strict secret-leak & no-prompt-logging audit across ALL responses, gemini/index.html, and server logs
    const builtHtml = fs.readFileSync(path.join(ROOT, "gemini", "index.html"), "utf8");
    const keyLeaked = builtHtml.includes(FAKE_SECRET) || allResponses.some((t) => t.includes(FAKE_SECRET)) || serverLogs.some((l) => l.includes(FAKE_SECRET));
    const promptLogged = serverLogs.some((l) => l.includes(PROMPT_MARKER));
    ok("GEMINI_API_KEY never appears in gemini/index.html, any HTTP response, or any server log", !keyLeaked);
    ok("user prompts are never logged by the server", !promptLogged);

  } finally {
    srv.close();
    fakeUpstream.close();
  }

  console.log(failed ? `${failed} FAILED` : "ALL PASS");
  process.exit(failed ? 1 : 0);
}

run();
