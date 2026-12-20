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
  const pricingTable = modelsCfg.pricingPerMillionUsd || {};
  const roleCaps = modelsCfg.roleCaps || {
    best: { maxOutputTokens: 16384, maxThinkingBudget: 16384, maxThinkingLevel: "high" },
    default: { maxOutputTokens: 8192, maxThinkingBudget: 8192, maxThinkingLevel: "medium" },
    quick: { maxOutputTokens: 4096, maxThinkingBudget: 2048, maxThinkingLevel: "low" }
  };
  const LEVEL_ORDER = ["minimal", "low", "medium", "high"];
  const validatedModels = {
    checked: false,
    roles: JSON.parse(JSON.stringify(modelsCfg.roles || {})),
    inputTokenLimit: (modelsCfg.roles && modelsCfg.roles.best && modelsCfg.roles.best.inputTokenLimit) || 1048576
  };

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
    const price = pricingTable[modelId] || pricingTable.default || { input: 1.25, output: 10.0 };
    const cost = (pin / 1e6) * Number(price.input || 0) + (pout / 1e6) * Number(price.output || 0);
    if (add > 0) daily.tokens += add;
    if (cost > 0) daily.costUsd += cost;
    if (did) {
      const dev = daily.devices[did] || (daily.devices[did] = { calls: 0, tokens: 0, costUsd: 0 });
      if (add > 0) dev.tokens += add;
      if (cost > 0) dev.costUsd += cost;
    }
    saveCountersSoon();
  }

  const unavailableModels = new Set();

  function rolePrefs(role) {
    const spec = validatedModels.roles && validatedModels.roles[role];
    if (!spec) return [];
    if (Array.isArray(spec.preferences) && spec.preferences.length) return spec.preferences;
    return [{ id: spec.id, name: spec.name, thinkingMode: spec.thinkingMode || "budget", inputTokenLimit: spec.inputTokenLimit || 1048576 }];
  }

  function applyRoleChoice(role, pref, liveMeta, reason) {
    const spec = validatedModels.roles[role];
    if (!spec || !pref) return;
    spec.id = pref.id;
    spec.name = pref.name || pref.id;
    spec.thinkingMode = pref.thinkingMode || (/gemini-(?:[3-9]|\d{2})/i.test(pref.id) ? "level" : "budget");
    spec.inputTokenLimit = (liveMeta && Number(liveMeta.inputTokenLimit) > 0) ? Number(liveMeta.inputTokenLimit) : (pref.inputTokenLimit || spec.inputTokenLimit || 1048576);
    spec.available = true;
    spec.reason = reason;
  }

  // Rule 7 + Job 26: pick the first live model in each role's ordered preference list from `models.list`
  async function validateLiveModels() {
    const key = getApiKey();
    if (!key) return validatedModels;
    try {
      const resp = await fetch(`${geminiBase}/v1beta/models?pageSize=200`, {
        headers: { "x-goog-api-key": key }
      });
      if (!resp.ok) return validatedModels;
      const data = await resp.json();
      const liveList = Array.isArray(data && data.models) ? data.models : [];
      const byId = new Map();
      liveList.forEach((m) => {
        const id = String(m.name || "").replace(/^models\//, "");
        if (id) byId.set(id, m);
      });
      let maxIn = validatedModels.inputTokenLimit;
      Object.keys(validatedModels.roles).forEach((role) => {
        const spec = validatedModels.roles[role];
        const prefs = rolePrefs(role);
        const skipped = [];
        let picked = null;
        for (let i = 0; i < prefs.length; i++) {
          const p = prefs[i];
          if (!p || !p.id) continue;
          if (!unavailableModels.has(p.id) && byId.has(p.id)) {
            const reason = skipped.length
              ? ("preferred [" + skipped.join(", ") + "] not in models.list; fell back to #" + (i + 1) + " (" + p.id + ")")
              : ("matched preferred #1 (" + p.id + ") in models.list");
            applyRoleChoice(role, p, byId.get(p.id), reason);
            picked = p;
            maxIn = Math.max(maxIn, spec.inputTokenLimit || 0);
            break;
          }
          skipped.push(p.id);
        }
        if (!picked) {
          spec.available = false;
          spec.reason = "none of configured preferences [" + skipped.join(", ") + "] found in models.list; keeping " + spec.id;
        }
      });
      validatedModels.inputTokenLimit = maxIn;
      validatedModels.checked = true;
    } catch (e) {
      // Offline / unreachable: keep gemini/models.json defaults safely
    }
    return validatedModels;
  }

  // Allowlist = union of all configured role preference lists (plus role names). Anything else -> 400 model_not_allowed.
  function resolveAllowedModel(requested) {
    const id = String(requested || "").trim();
    const roles = validatedModels.roles || {};
    if (!id) {
      return roles.best ? { role: "best", id: roles.best.id, spec: roles.best } : null;
    }
    if (roles[id]) {
      return { role: id, id: roles[id].id, spec: roles[id] };
    }
    for (const r of Object.keys(roles)) {
      const prefs = rolePrefs(r);
      const hit = prefs.find((p) => p && p.id === id);
      if (hit) {
        if (unavailableModels.has(id) && roles[r] && !unavailableModels.has(roles[r].id)) {
          return { role: r, id: roles[r].id, spec: roles[r] };
        }
        return { role: r, id: hit.id, spec: hit };
      }
    }
    return null;
  }

  // Only Google's own "this model doesn't exist / is retired" answer counts (any other 404, e.g. a wrong path or the
  // replay proxy's "needs a fresh recording", must not demote the role's model for every user until a restart).
  function isModelGoneError(status, errText, modelId) {
    if (status !== 404 && status !== 400) return false;
    let e = null;
    try { const j = JSON.parse(String(errText || "")); e = j && j.error; } catch (x) { return false; }
    if (!e || typeof e !== "object") return false;
    const msg = String(e.message || "");
    const aboutModel = /\bmodels?\b/i.test(msg) || (modelId && msg.includes(modelId));
    if (status === 404) return !!aboutModel;
    return aboutModel && /not found|deprecated|no longer available|not supported for generateContent/i.test(msg);
  }

  function nextFallbackModel(role, failedId) {
    if (failedId) unavailableModels.add(failedId);
    const prefs = rolePrefs(role);
    const next = prefs.find((p) => p && p.id && p.id !== failedId && !unavailableModels.has(p.id));
    if (!next) return null;
    applyRoleChoice(role, next, null, "mid-run fallback after " + failedId + " returned not found/deprecated");
    return next;
  }

  function adaptPayloadForModel(payload, spec, role) {
    const out = Object.assign({}, payload);
    const caps = (role && roleCaps[role]) || roleCaps.default || { maxOutputTokens: 8192, maxThinkingBudget: 8192, maxThinkingLevel: "medium" };
    const gc = Object.assign({}, out.generationConfig || {});
    // Server-side per-role cap on maxOutputTokens
    if (gc.maxOutputTokens == null || Number(gc.maxOutputTokens) > caps.maxOutputTokens) {
      gc.maxOutputTokens = caps.maxOutputTokens;
    }
    if (gc.thinkingConfig && spec) {
      const tc = Object.assign({}, gc.thinkingConfig);
      if (spec.thinkingMode === "budget" && tc.thinkingLevel && tc.thinkingBudget == null) {
        const budgets = modelsCfg.thinkingBudgets || { low: 1024, medium: 4096, high: 8192 };
        tc.thinkingBudget = budgets[String(tc.thinkingLevel).toLowerCase()] || 4096;
        delete tc.thinkingLevel;
      } else if (spec.thinkingMode === "level" && tc.thinkingBudget != null && !tc.thinkingLevel) {
        tc.thinkingLevel = tc.thinkingBudget <= 1500 ? "low" : (tc.thinkingBudget <= 5000 ? "medium" : "high");
        delete tc.thinkingBudget;
      }
      // Server-side per-role cap on thinkingBudget / thinkingLevel
      if (tc.thinkingBudget != null && Number(tc.thinkingBudget) > caps.maxThinkingBudget) {
        tc.thinkingBudget = caps.maxThinkingBudget;
      }
      if (tc.thinkingLevel && caps.maxThinkingLevel) {
        const reqIdx = LEVEL_ORDER.indexOf(String(tc.thinkingLevel).toLowerCase());
        const capIdx = LEVEL_ORDER.indexOf(String(caps.maxThinkingLevel).toLowerCase());
        if (reqIdx > capIdx && capIdx >= 0) tc.thinkingLevel = caps.maxThinkingLevel;
      }
      gc.thinkingConfig = tc;
    }
    out.generationConfig = gc;
    return out;
  }

  function extractGroundingResults(data) {
    const out = [];
    const seen = new Set();
    const cand = data && Array.isArray(data.candidates) && data.candidates[0];
    const gm = cand && cand.groundingMetadata;
    const chunks = (gm && Array.isArray(gm.groundingChunks)) ? gm.groundingChunks : [];
    const supports = (gm && Array.isArray(gm.groundingSupports)) ? gm.groundingSupports : [];

    // Map chunk index -> supporting snippet text
    const snippetsByIdx = new Map();
    supports.forEach((sup) => {
      const seg = sup && sup.segment && sup.segment.text ? String(sup.segment.text).trim() : "";
      (sup && Array.isArray(sup.groundingChunkIndices) ? sup.groundingChunkIndices : []).forEach((idx) => {
        if (seg && !snippetsByIdx.has(idx)) snippetsByIdx.set(idx, seg);
      });
    });

    chunks.forEach((ch, idx) => {
      const web = ch && ch.web;
      if (!web || !web.uri) return;
      if (seen.has(web.uri)) return;
      seen.add(web.uri);
      out.push({
        title: String(web.title || web.uri),
        url: String(web.uri),
        snippet: snippetsByIdx.get(idx) || ""
      });
    });

    // Fallback: extract text & any URLs if no groundingChunks returned
    const candText = ((cand && cand.content && cand.content.parts) || [])
      .filter((p) => p && !p.thought && typeof p.text === "string")
      .map((p) => p.text)
      .join("\n");
    if (!out.length && candText) {
      const urls = [...new Set(candText.match(/https?:\/\/[^\s)"'\]]+/g) || [])].slice(0, 8);
      urls.forEach((u) => out.push({ title: u, url: u, snippet: candText.slice(0, 400) }));
      if (!out.length) {
        out.push({ title: "Gemini Search Summary", url: "", snippet: candText.slice(0, 1200) });
      }
    }
    return out.slice(0, 8);
  }

  function serveStatic(req, res, pathname) {
    let rel = null;
    if (pathname === "/" || pathname === "/index.html") {
      rel = path.join("gemini", "index.html");
    } else if (pathname === "/sw.js" || pathname === "/manifest.webmanifest" || pathname === "/icon.svg") {
      rel = path.join("gemini", pathname.slice(1));
    } else if (pathname.startsWith("/pyodide/")) {
      rel = pathname.slice(1);
    } else if (pathname.startsWith("/engine-src/")) {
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
      if (!validatedModels.checked) await validateLiveModels();
      const did = resolveDeviceId(req, res);
      return sendJson(res, 200, {
        roles: validatedModels.roles,
        inputTokenLimit: validatedModels.inputTokenLimit,
        checked: validatedModels.checked,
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
          const searchModel = (validatedModels.roles.default && validatedModels.roles.default.id) || "gemini-2.5-flash";
          const objective = String(body.objective || "").slice(0, 800);
          const queries = Array.isArray(body.queries) ? body.queries.slice(0, 4).map((q) => String(q).slice(0, 200)) : [];
          const prompt = [
            "Search the web for mathematical references, theorems, or facts relevant to:",
            objective,
            queries.length ? ("Queries: " + queries.join("; ")) : "",
            "Summarize the relevant mathematical facts concisely and cite the sources."
          ].filter(Boolean).join("\n");

          const up = await fetch(`${geminiBase}/v1beta/models/${encodeURIComponent(searchModel)}:generateContent`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": key },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: prompt }] }],
              tools: [{ google_search: {} }]
            })
          });
          const data = await up.json().catch(() => ({}));
          if (!up.ok) {
            return sendJson(res, up.status, {
              code: up.status === 429 ? "rate_limited" : "upstream_error",
              message: scrubSecret((data && data.error && data.error.message) || ("Gemini Search HTTP " + up.status), key)
            });
          }
          recordUsage(data && data.usageMetadata, searchModel, did);
          return sendJson(res, 200, { results: extractGroundingResults(data) });
        }

        const resolved = resolveAllowedModel(body.model);
        if (!resolved) {
          return sendJson(res, 400, { code: "model_not_allowed", message: "This server only serves the models configured in gemini/models.json." });
        }
        let activeModel = resolved.id;
        let activeSpec = resolved.spec;
        let fallbackUsed = null;
        const basePayload = { contents: body.contents || [] };
        if (body.generationConfig && Object.keys(body.generationConfig).length) basePayload.generationConfig = body.generationConfig;
        if (Array.isArray(body.tools) && body.tools.length) basePayload.tools = body.tools;
        if (body.systemInstruction) basePayload.systemInstruction = body.systemInstruction;

        if (pathname === "/api/generate") {
          let up, cleanText;
          for (let attempt = 0; attempt < 2; attempt++) {
            const payload = adaptPayloadForModel(basePayload, activeSpec, resolved.role);
            up = await fetch(`${geminiBase}/v1beta/models/${encodeURIComponent(activeModel)}:generateContent`, {
              method: "POST",
              headers: { "Content-Type": "application/json", "x-goog-api-key": key },
              body: JSON.stringify(payload)
            });
            cleanText = scrubSecret(await up.text(), key);
            if (up.ok) break;
            if (attempt === 0 && isModelGoneError(up.status, cleanText, activeModel)) {
              const fb = nextFallbackModel(resolved.role, activeModel);
              if (fb) { activeModel = fb.id; activeSpec = fb; fallbackUsed = fb.id; continue; }
            }
            break;
          }
          if (!up.ok) {
            let errObj;
            try { errObj = JSON.parse(cleanText); } catch { errObj = { message: cleanText }; }
            return sendJson(res, up.status, errObj);
          }
          let parsed;
          try { parsed = JSON.parse(cleanText); } catch { parsed = {}; }
          recordUsage(parsed && parsed.usageMetadata, activeModel, did);
          const hdrs = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
          if (fallbackUsed) hdrs["X-Gemini-Model-Fallback"] = fallbackUsed;
          res.writeHead(200, hdrs);
          return res.end(cleanText);
        }

        // POST /api/stream -> SSE proxy (with 1 mid-run fallback retry on 404/deprecated)
        let up, errTxt = "";
        for (let attempt = 0; attempt < 2; attempt++) {
          const payload = adaptPayloadForModel(basePayload, activeSpec, resolved.role);
          up = await fetch(`${geminiBase}/v1beta/models/${encodeURIComponent(activeModel)}:streamGenerateContent?alt=sse`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": key },
            body: JSON.stringify(payload)
          });
          if (up.ok) break;
          errTxt = scrubSecret(await up.text(), key);
          if (attempt === 0 && isModelGoneError(up.status, errTxt, activeModel)) {
            const fb = nextFallbackModel(resolved.role, activeModel);
            if (fb) { activeModel = fb.id; activeSpec = fb; fallbackUsed = fb.id; continue; }
          }
          break;
        }
        if (!up.ok) {
          let errObj;
          try { errObj = JSON.parse(errTxt); } catch { errObj = { message: errTxt }; }
          return sendJson(res, up.status, errObj);
        }

        const sseHdrs = {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          "Connection": "keep-alive"
        };
        if (fallbackUsed) sseHdrs["X-Gemini-Model-Fallback"] = fallbackUsed;
        res.writeHead(200, sseHdrs);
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
