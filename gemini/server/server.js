#!/usr/bin/env node
"use strict";
/**
 * Math Path Tutor — Route B Gemini API Server (Job 20)
 * Zero external dependencies (Node 18+ built-ins only).
 *
 * Security & cost protections:
 * - Reads GEMINI_API_KEY strictly from process.env; NEVER logged, NEVER sent to browser,
 *   NEVER placed in URL query strings (sent via `x-goog-api-key` header only), and scrubbed
 *   from any upstream error message.
 * - Per-IP sliding-window rate limit (RATE_LIMIT_RPM, default 30/min).
 * - Global daily call cap (DAILY_CALL_CAP, default 500/day) and daily token cap
 *   (DAILY_TOKEN_CAP, default 2,000,000/day), resetting at midnight UTC.
 * - Request body size cap (MAX_BODY_BYTES, default 12 MB).
 * - Never logs prompts or request bodies.
 */
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const path = require("path");
const GeminiModels = require("../../src/platform/gemini-models.js");   // shared with gemini/byok.html

const REPO_ROOT = path.resolve(__dirname, "..", "..");
const DEFAULT_MODELS_PATH = path.join(REPO_ROOT, "gemini", "models.json");
const DEFAULT_GEMINI_BASE = "https://generativelanguage.googleapis.com";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".wasm": "application/wasm",
  ".py": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".whl": "application/octet-stream",
  ".zip": "application/octet-stream",
  ".data": "application/octet-stream"
};

function utcDayKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

function nextUtcMidnightIso(now = Date.now()) {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0)).toISOString();
}

function scrubSecret(str, secret) {
  let out = String(str == null ? "" : str);
  if (secret && secret.length >= 6) {
    out = out.split(secret).join("[REDACTED]");
  }
  return out;
}

function createServer(opts = {}) {
  const repoRoot = opts.repoRoot || REPO_ROOT;
  const geminiBase = (opts.geminiBaseUrl || process.env.GEMINI_BASE_URL || DEFAULT_GEMINI_BASE).replace(/\/+$/, "");
  const getApiKey = () => (opts.apiKey !== undefined ? opts.apiKey : (process.env.GEMINI_API_KEY || ""));
  const rateLimitRpm = Number(opts.rateLimitRpm || process.env.RATE_LIMIT_RPM || 30);
  const dailyCallCap = Number(opts.dailyCallCap || process.env.DAILY_CALL_CAP || 500);
  const dailyTokenCap = Number(opts.dailyTokenCap || process.env.DAILY_TOKEN_CAP || 2000000);
  const dailyCostCapUsd = Number(opts.dailyCostCapUsd != null ? opts.dailyCostCapUsd : (process.env.DAILY_COST_CAP_USD != null ? process.env.DAILY_COST_CAP_USD : 5.0));
  const deviceDailyCallCap = Number(opts.deviceDailyCallCap != null ? opts.deviceDailyCallCap : (process.env.DEVICE_DAILY_CALL_CAP != null ? process.env.DEVICE_DAILY_CALL_CAP : 60));
  const deviceDailyCostCapUsd = Number(opts.deviceDailyCostCapUsd != null ? opts.deviceDailyCostCapUsd : (process.env.DEVICE_DAILY_COST_CAP_USD != null ? process.env.DEVICE_DAILY_COST_CAP_USD : 0.75));
  const allowedOrigins = (opts.allowedOrigins || (process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(",") : []))
    .map((x) => String(x || "").trim().replace(/\/+$/, "").toLowerCase()).filter(Boolean);
  const countersFile = opts.countersFile || process.env.COUNTERS_FILE || "";
  const countersBucket = opts.countersBucket || process.env.COUNTERS_BUCKET || "";
  const maxBodyBytes = Number(opts.maxBodyBytes || process.env.MAX_BODY_BYTES || 12 * 1024 * 1024);
  const logFn = opts.log || ((line) => process.stdout.write(line + "\n"));

  const modelsCfg = JSON.parse(fs.readFileSync(opts.modelsPath || DEFAULT_MODELS_PATH, "utf8"));
  const deepThinkEnabled = opts.deepThinkEnabled != null
    ? !!opts.deepThinkEnabled
    : (process.env.ENABLE_DEEP_THINK === "1" || !!modelsCfg.deepThinkEnabled);
  // Which models exist, how strong they are, which one answers and what a refusal means: src/platform/gemini-models.js
  const catalog = GeminiModels.createCatalog(modelsCfg, { deepThinkEnabled, now: opts.now, sleep: opts.sleep });

  // Rate limiting & daily quota state (with optional disk / GCS persistence)
  const ipHits = new Map(); // ip -> number[] timestamps in last 60s
  const deviceHits = new Map(); // did -> number[] timestamps in last 60s
  const daily = { day: utcDayKey(), calls: 0, tokens: 0, costUsd: 0, devices: {} };

  function loadPersistedCounters() {
    if (!countersFile) return;
    try {
      if (!fs.existsSync(countersFile)) return;
      const saved = JSON.parse(fs.readFileSync(countersFile, "utf8"));
      if (saved && saved.day === utcDayKey()) {
        daily.day = saved.day;
        daily.calls = Number(saved.calls || 0);
        daily.tokens = Number(saved.tokens || 0);
        daily.costUsd = Number(saved.costUsd || 0);
        daily.devices = (saved.devices && typeof saved.devices === "object") ? saved.devices : {};
      }
    } catch (e) {}
  }
  loadPersistedCounters();

  let persistTimer = null;
  function saveCountersSoon() {
    if (!countersFile && !countersBucket) return;
    if (countersFile) {
      try {
        const tmp = countersFile + ".tmp";
        fs.mkdirSync(path.dirname(countersFile), { recursive: true });
        fs.writeFileSync(tmp, JSON.stringify(daily), "utf8");
        fs.renameSync(tmp, countersFile);
      } catch (e) {}
    }
    if (countersBucket && !persistTimer) {
      persistTimer = setTimeout(async () => {
        persistTimer = null;
        try {
          const tokRes = await fetch("http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token", {
            headers: { "Metadata-Flavor": "Google" }
          });
          if (!tokRes.ok) return;
          const { access_token } = await tokRes.json();
          const objName = encodeURIComponent(`mpt-counters-${daily.day}.json`);
          await fetch(`https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(countersBucket)}/o?uploadType=media&name=${objName}`, {
            method: "POST",
            headers: { "Authorization": "Bearer " + access_token, "Content-Type": "application/json" },
            body: JSON.stringify(daily)
          });
        } catch (e) {}
      }, 2000);
      if (persistTimer.unref) persistTimer.unref();
    }
  }

  function rollDailyIfNeeded() {
    const today = utcDayKey();
    if (daily.day !== today) {
      daily.day = today;
      daily.calls = 0;
      daily.tokens = 0;
      daily.costUsd = 0;
      daily.devices = {};
      saveCountersSoon();
    }
  }

  function roundUsd(x) { return Math.round(Math.max(0, Number(x) || 0) * 10000) / 10000; }

  function quotaInfo(did) {
    rollDailyIfNeeded();
    const q = {
      day: daily.day,
      callsUsed: daily.calls,
      callsCap: dailyCallCap,
      callsRemaining: Math.max(0, dailyCallCap - daily.calls),
      tokensUsed: daily.tokens,
      tokensCap: dailyTokenCap,
      tokensRemaining: Math.max(0, dailyTokenCap - daily.tokens),
      costUsedUsd: roundUsd(daily.costUsd),
      costCapUsd: roundUsd(dailyCostCapUsd),
      costRemainingUsd: roundUsd(Math.max(0, dailyCostCapUsd - daily.costUsd)),
      resetAt: nextUtcMidnightIso()
    };
    if (did && daily.devices[did]) {
      const ds = daily.devices[did];
      q.device = {
        callsUsed: ds.calls,
        callsCap: deviceDailyCallCap,
        costUsedUsd: roundUsd(ds.costUsd),
        costCapUsd: roundUsd(deviceDailyCostCapUsd)
      };
    }
    return q;
  }

  function parseCookie(header, name) {
    const raw = String(header || "");
    const parts = raw.split(";");
    for (const p of parts) {
      const idx = p.indexOf("=");
      if (idx > 0 && p.slice(0, idx).trim() === name) return decodeURIComponent(p.slice(idx + 1).trim());
    }
    return "";
  }

  function resolveDeviceId(req, res) {
    const hdr = String(req.headers["x-device-id"] || "").trim();
    const cookieId = parseCookie(req.headers.cookie, "mpt_did");
    const candidate = hdr || cookieId;
    if (candidate && /^[a-zA-Z0-9_-]{8,64}$/.test(candidate)) return candidate;
    const fresh = crypto.randomBytes(12).toString("hex");
    res.setHeader("Set-Cookie", `mpt_did=${fresh}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`);
    return fresh;
  }

  function checkSameOrigin(req, res) {
    const origin = String(req.headers.origin || "").trim().replace(/\/+$/, "").toLowerCase();
    if (!origin) return true;
    const host = String(req.headers.host || "").trim().toLowerCase();
    let originHost = "";
    try { originHost = new URL(origin).host.toLowerCase(); } catch (e) { originHost = ""; }
    if (host && originHost === host) return true;
    if (allowedOrigins.includes(origin)) return true;
    sendJson(res, 403, {
      code: "origin_not_allowed",
      message: "Cross-origin API requests are not allowed by this server."
    });
    return false;
  }

  // The client's address for the per-IP limit. X-Forwarded-For's FIRST entry is written by the client and can be
  // anything (a new fake address per request would dodge the limit), so only the entries added by trusted proxies
  // count: TRUST_PROXY_HOPS (default 1 on Cloud Run, which appends the real client address; 0 elsewhere).
  const trustHops = Number(process.env.TRUST_PROXY_HOPS != null ? process.env.TRUST_PROXY_HOPS : (process.env.K_SERVICE ? 1 : 0)) || 0;
  function clientIp(req) {
    const fwd = req.headers["x-forwarded-for"];
    if (trustHops > 0 && typeof fwd === "string" && fwd.trim()) {
      const list = fwd.split(",").map((x) => x.trim()).filter(Boolean);
      if (list.length >= trustHops) return list[list.length - trustHops];
    }
    return (req.socket && req.socket.remoteAddress) || "unknown";
  }

  function checkProtections(req, res, did) {
    rollDailyIfNeeded();
    if (daily.calls >= dailyCallCap || daily.tokens >= dailyTokenCap || daily.costUsd >= dailyCostCapUsd) {
      sendJson(res, 429, {
        code: "daily_cap",
        daily: true,
        message: "Daily Gemini usage cap reached ($" + roundUsd(daily.costUsd) + "/$" + roundUsd(dailyCostCapUsd) + ", " + daily.calls + "/" + dailyCallCap + " calls). Resets at " + nextUtcMidnightIso() + ".",
        quota: quotaInfo(did)
      });
      return false;
    }
    const dev = daily.devices[did] || (daily.devices[did] = { calls: 0, tokens: 0, costUsd: 0 });
    if (dev.calls >= deviceDailyCallCap || dev.costUsd >= deviceDailyCostCapUsd) {
      sendJson(res, 429, {
        code: "device_daily_cap",
        daily: true,
        message: "Your device's daily fair-share limit has been reached (" + dev.calls + "/" + deviceDailyCallCap + " calls, $" + roundUsd(dev.costUsd) + "/$" + roundUsd(deviceDailyCostCapUsd) + "). Resets at " + nextUtcMidnightIso() + ".",
        quota: quotaInfo(did)
      });
      return false;
    }
    const ip = clientIp(req);
    const now = Date.now();
    const list = (ipHits.get(ip) || []).filter((ts) => now - ts < 60000);
    if (list.length >= rateLimitRpm) {
      res.setHeader("Retry-After", "10");
      sendJson(res, 429, {
        code: "rate_limit_rpm",
        daily: false,
        message: "Too many requests from this IP (" + rateLimitRpm + "/min). Please wait a moment and try again."
      });
      return false;
    }
    const dList = (deviceHits.get(did) || []).filter((ts) => now - ts < 60000);
    if (dList.length >= rateLimitRpm) {
      res.setHeader("Retry-After", "10");
      sendJson(res, 429, {
        code: "rate_limit_rpm",
        daily: false,
        message: "Too many requests from this device (" + rateLimitRpm + "/min). Please wait a moment and try again."
      });
      return false;
    }
    list.push(now);
    ipHits.set(ip, list);
    dList.push(now);
    deviceHits.set(did, dList);
    return true;
  }

  function sendJson(res, status, obj) {
    const payload = JSON.stringify(obj);
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    });
    res.end(payload);
  }

  function readJsonBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let total = 0;
      let aborted = false;
      req.on("data", (chunk) => {
        if (aborted) return;
        total += chunk.length;
        if (total > maxBodyBytes) {
          aborted = true;
          reject(Object.assign(new Error("Request body exceeds " + maxBodyBytes + " bytes"), { status: 413, code: "prompt_too_large" }));
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", () => {
        if (aborted) return;
        const raw = Buffer.concat(chunks).toString("utf8");
        if (!raw.trim()) return resolve({});
        try { resolve(JSON.parse(raw)); }
        catch (e) { reject(Object.assign(new Error("Invalid JSON body"), { status: 400, code: "bad_request" })); }
      });
      req.on("error", (e) => { if (!aborted) reject(e); });
    });
  }

  function recordUsage(meta, modelId, did) {
    if (!meta || typeof meta !== "object") return;
    rollDailyIfNeeded();
    const pin = Number(meta.promptTokenCount || 0);
    const pout = Number(meta.candidatesTokenCount || 0) + Number(meta.thoughtsTokenCount || 0);
    const add = pin + pout;
    const cost = catalog.cost(modelId, pin, pout);
    if (add > 0) daily.tokens += add;
    if (cost > 0) daily.costUsd += cost;
    if (did) {
      const dev = daily.devices[did] || (daily.devices[did] = { calls: 0, tokens: 0, costUsd: 0 });
      if (add > 0) dev.tokens += add;
      if (cost > 0) dev.costUsd += cost;
    }
    saveCountersSoon();
    return cost;
  }

  // Rule 7 + Jobs 26, 31, 33: ask Google which models this key has; only those with a price are offered.
  async function validateLiveModels() {
    const key = getApiKey();
    if (!key) return catalog.state;
    try {
      const resp = await fetch(`${geminiBase}/v1beta/models?pageSize=200`, { headers: { "x-goog-api-key": key } });
      if (!resp.ok) return catalog.state;
      const data = await resp.json();
      catalog.setLive(data && data.models);
    } catch (e) {
      // Offline / unreachable: keep gemini/models.json defaults safely
    }
    return catalog.state;
  }

  function serveStatic(req, res, pathname) {
    let rel = null;
    if (pathname === "/" || pathname === "/index.html") {
      rel = path.join("gemini", "index.html");
    } else if (pathname === "/sw.js" || pathname === "/manifest.webmanifest" || pathname === "/icon.svg") {
      rel = path.join("gemini", pathname.slice(1));
    } else if (pathname.startsWith("/pyodide/")) {
      rel = pathname.slice(1);
    } else if (pathname.startsWith("/engine-src/") || pathname === "/porism/porism.wasm") {
      rel = pathname.slice(1);
    } else {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Not found");
    }

    // Strict path traversal protection
    const abs = path.resolve(repoRoot, rel);
    const allowedPrefix = pathname.startsWith("/pyodide/")
      ? path.resolve(repoRoot, "pyodide")
      : pathname.startsWith("/engine-src/")
        ? path.resolve(repoRoot, "engine-src")
        : pathname.startsWith("/porism/")
          ? path.resolve(repoRoot, "porism")
        : path.resolve(repoRoot, "gemini");

    if (abs !== allowedPrefix && !abs.startsWith(allowedPrefix + path.sep)) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Forbidden");
    }

    fs.stat(abs, (err, st) => {
      if (err || !st.isFile()) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("Not found");
      }
      const ext = path.extname(abs).toLowerCase();
      const mime = MIME_TYPES[ext] || "application/octet-stream";
      const headers = {
        "Content-Type": mime,
        "Content-Length": st.size,
        "Cache-Control": pathname.startsWith("/pyodide/") ? "public, max-age=86400" : "no-cache"
      };
      res.writeHead(200, headers);
      if (req.method === "HEAD") return res.end();
      fs.createReadStream(abs).pipe(res);
    });
  }

  function askGoogle(key, id, method, payload) {
    return fetch(`${geminiBase}/v1beta/models/${encodeURIComponent(id)}:${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(payload)
    });
  }

  const server = http.createServer(async (req, res) => {
    const t0 = Date.now();
    const parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
    const pathname = parsedUrl.pathname;

    res.on("finish", () => {
      // Never log prompts, request bodies, or API keys
      logFn(`[${new Date().toISOString()}] ${req.method} ${pathname} ${res.statusCode} ${Date.now() - t0}ms`);
    });

    if (req.method === "GET" && pathname === "/healthz") {
      return sendJson(res, 200, { ok: true, provider: "gemini-api" });
    }

    if (pathname.startsWith("/api/")) {
      if (!checkSameOrigin(req, res)) return;
    }

    if (req.method === "GET" && pathname === "/api/models") {
      if (!catalog.state.checked) await validateLiveModels();
      const did = resolveDeviceId(req, res);
      return sendJson(res, 200, {
        roles: catalog.state.roles,
        availableModels: catalog.offered(),
        strongest: catalog.state.strongest,
        freeKey: catalog.isFreeKey(),
        searchOff: catalog.searchOff(),
        retired: modelsCfg.retired || {},
        pricingPerMillionUsd: modelsCfg.pricingPerMillionUsd || {},
        pricingCheckedDate: modelsCfg.pricingCheckedDate || null,
        deepThinkEnabled,
        inputTokenLimit: catalog.state.inputTokenLimit,
        checked: catalog.state.checked,
        quota: quotaInfo(did)
      });
    }

    if (req.method === "POST" && (pathname === "/api/generate" || pathname === "/api/stream" || pathname === "/api/search")) {
      const key = getApiKey();
      if (!key) {
        return sendJson(res, 503, { code: "not_granted", message: "Server GEMINI_API_KEY is not configured." });
      }
      const did = resolveDeviceId(req, res);
      if (!checkProtections(req, res, did)) return;

      let body;
      try { body = await readJsonBody(req); }
      catch (e) { return sendJson(res, e.status || 400, { code: e.code || "bad_request", message: e.message }); }

      rollDailyIfNeeded();
      daily.calls += 1;
      const devRec = daily.devices[did] || (daily.devices[did] = { calls: 0, tokens: 0, costUsd: 0 });
      devRec.calls += 1;
      saveCountersSoon();

      try {
        if (pathname === "/api/search") {
          const found = await GeminiModels.runSearch(catalog, body, (id, payload) => askGoogle(key, id, "generateContent", payload), { scrub: (t) => scrubSecret(t, key) });
          if (found.off) return sendJson(res, 200, { results: [], off: true });
          if (!found.results) {
            let msg = "";
            try { msg = JSON.parse(found.errText).error.message; } catch {}
            return sendJson(res, found.status, { code: found.status === 429 ? "rate_limited" : "upstream_error", message: msg || ("Gemini Search HTTP " + found.status) });
          }
          recordUsage(found.data && found.data.usageMetadata, found.modelId, did);
          return sendJson(res, 200, { results: found.results });
        }

        const resolved = catalog.resolve(body.model);
        if (!resolved) {
          return sendJson(res, 400, { code: "model_not_allowed", message: "This server only serves the models configured in gemini/models.json." });
        }
        const basePayload = { contents: body.contents || [] };
        if (body.generationConfig && Object.keys(body.generationConfig).length) basePayload.generationConfig = body.generationConfig;
        if (Array.isArray(body.tools) && body.tools.length) basePayload.tools = body.tools;
        if (body.systemInstruction) basePayload.systemInstruction = body.systemInstruction;
        const reqMeta = { maxThinking: !!body.maxThinking, deepMainSolve: !!body.deepMainSolve };

        const stream = pathname !== "/api/generate";
        const gone = new AbortController();
        res.on("close", () => { if (!res.writableEnded) gone.abort(); });   // the student left: stop waiting for a turn
        const A = await catalog.run(resolved, (id, spec, role) => askGoogle(key, id, stream ? "streamGenerateContent?alt=sse" : "generateContent",
          catalog.adaptPayload(basePayload, spec, role, reqMeta, { capOutput: true, stream })), { signal: gone.signal, scrub: (t) => scrubSecret(t, key) });
        const up = A.resp, activeModel = A.modelId;
        if (!up.ok) {
          let errObj;
          try { errObj = JSON.parse(A.errText); } catch { errObj = { message: A.errText }; }
          if (A.exhausted) Object.assign(errObj, { code: "model_quota", daily: true, why: A.exhausted, model: activeModel, freeKey: catalog.isFreeKey() });
          else if (A.busy) Object.assign(errObj, { code: "transient_429", daily: false });
          return sendJson(res, up.status, errObj);
        }
        const hdrs = { "X-Gemini-Model-Used": activeModel };
        if (A.why) Object.assign(hdrs, { "X-Gemini-Model-Fallback": activeModel, "X-Gemini-Fallback-From": A.from, "X-Gemini-Fallback-Reason": A.why });

        if (!stream) {
          const cleanText = scrubSecret(await up.text(), key);
          let parsed;
          try { parsed = JSON.parse(cleanText); } catch { parsed = {}; }
          const callCostUsd = recordUsage(parsed && parsed.usageMetadata, activeModel, did) || 0;
          res.writeHead(200, Object.assign(hdrs, {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Gemini-Call-Cost-Usd": callCostUsd.toFixed(6),
            "X-Gemini-Quota": JSON.stringify(quotaInfo(did))
          }));
          return res.end(cleanText);
        }

        // POST /api/stream -> SSE proxy
        res.writeHead(200, Object.assign(hdrs, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache", "Connection": "keep-alive" }));
        const reader = up.body.getReader();
        const dec = new TextDecoder();
        let sseBuf = "", lastUsage = null;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunkStr = scrubSecret(dec.decode(value, { stream: true }), key);
          res.write(chunkStr);
          sseBuf += chunkStr;
          const lines = sseBuf.split(/\r?\n/);
          sseBuf = lines.pop() || "";
          for (const ln of lines) {
            const tr = ln.trim();
            if (tr.startsWith("data:")) {
              const p = tr.slice(5).trim();
              if (p && p !== "[DONE]") {
                try {
                  const obj = JSON.parse(p);
                  if (obj && obj.usageMetadata) lastUsage = obj.usageMetadata;
                } catch {}
              }
            }
          }
        }
        if (lastUsage) recordUsage(lastUsage, activeModel, did);
        return res.end();
      } catch (e) {
        return sendJson(res, 502, {
          code: "upstream_error",
          message: scrubSecret((e && e.message) || "Upstream Gemini request failed", key)
        });
      }
    }

    if (req.method === "GET" || req.method === "HEAD") {
      return serveStatic(req, res, pathname);
    }

    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Method not allowed");
  });

  server.validateLiveModels = validateLiveModels;
  server.quotaInfo = quotaInfo;
  return server;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 8080);
  const srv = createServer();
  srv.validateLiveModels().finally(() => {
    srv.listen(port, () => {
      process.stdout.write(`Math Path Tutor (Gemini Route B) listening on http://127.0.0.1:${port}\n`);
    });
  });
}

module.exports = { createServer };
