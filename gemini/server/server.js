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
  const allowedFamilies = new Set(
    (Array.isArray(modelsCfg.allowedFamilies) && modelsCfg.allowedFamilies.length
      ? modelsCfg.allowedFamilies
      : ["pro", "flash", "flash-lite"]
    ).map((f) => String(f || "").toLowerCase())
  );
  const strengthList = Array.isArray(modelsCfg.strength) ? modelsCfg.strength : [];
  const deepThinkEnabled = opts.deepThinkEnabled != null
    ? !!opts.deepThinkEnabled
    : (process.env.ENABLE_DEEP_THINK === "1" || !!modelsCfg.deepThinkEnabled);
  const roleCaps = modelsCfg.roleCaps || {
    best: { maxOutputTokens: 16384, maxThinkingBudget: 24576, maxThinkingLevel: "xhigh" },
    default: { maxOutputTokens: 8192, maxThinkingBudget: 8192, maxThinkingLevel: "medium" },
    quick: { maxOutputTokens: 4096, maxThinkingBudget: 2048, maxThinkingLevel: "low" }
  };
  const LEVEL_ORDER = ["minimal", "low", "medium", "high", "xhigh"];
  const NON_TEXT_RE = /(imagen|veo|video|image|tts|audio|live|embedding|aqa|robotics|computer-use|learnlm|gemma)/i;

  function getModelPrice(modelId) {
    if (!modelId || modelId === "default") return null;
    if (!Object.prototype.hasOwnProperty.call(pricingTable, modelId)) return null;
    const p = pricingTable[modelId];
    if (!p || typeof p !== "object") return null;
    if (typeof p.input !== "number" || !isFinite(p.input) || p.input < 0) return null;
    if (typeof p.output !== "number" || !isFinite(p.output) || p.output < 0) return null;
    return p;
  }

  function parseGeminiModelId(id) {
    const s = String(id || "").toLowerCase().trim();
    const vm = s.match(/^gemini-(\d+)(?:\.(\d+))?/);
    const major = vm ? Number(vm[1]) : 0;
    const minor = vm && vm[2] != null ? Number(vm[2]) : 0;
    let family = null;
    if (/deep[-_]?think/.test(s)) family = "deep-think";
    else if (/\bultra\b|-ultra/.test(s)) family = "ultra";
    else if (/flash[-_]?lite/.test(s)) family = "flash-lite";
    else if (/\bflash\b|-flash/.test(s)) family = "flash";
    else if (/\bpro\b|-pro/.test(s)) family = "pro";
    const isPreview = /(preview|exp)/.test(s);
    const thinkingMode = major >= 3 ? "level" : "budget";
    const tier = family === "flash-lite" ? "quick" : (family === "flash" ? "default" : "complex");
    const role = tier === "quick" ? "quick" : (tier === "default" ? "default" : "best");
    return { major, minor, family, isPreview, thinkingMode, tier, role };
  }

  function prettyModelName(id, liveMeta) {
    if (liveMeta && liveMeta.displayName) return String(liveMeta.displayName);
    return String(id || "")
      .split("-")
      .map((w) => (w === "lite" ? "Lite" : w ? (w[0].toUpperCase() + w.slice(1)) : ""))
      .join(" ")
      .replace(/Flash Lite/g, "Flash-Lite");
  }

  function defaultModelNotes(family) {
    if (family === "deep-think" || family === "ultra" || family === "pro") {
      return {
        note: "Careful reasoning. Recommended for hard problems and Deep mode.",
        noteVi: "Suy luận cẩn thận. Khuyên dùng cho bài khó và chế độ Sâu."
      };
    }
    if (family === "flash-lite") {
      return {
        note: "Fastest and lowest cost for light helper steps.",
        noteVi: "Nhanh nhất và tiết kiệm nhất cho các bước nhẹ."
      };
    }
    return {
      note: "Faster and balanced. Good for most school problems.",
      noteVi: "Nhanh và cân bằng. Phù hợp với đa số bài tập ở trường."
    };
  }

  const strengthFamilyOrder = [];
  const strengthById = new Map();
  strengthList.forEach((entry, idx) => {
    if (!entry || typeof entry !== "object") return;
    if (entry.family) {
      const f = String(entry.family).toLowerCase();
      if (!strengthFamilyOrder.includes(f)) strengthFamilyOrder.push(f);
    }
    if (entry.id) strengthById.set(entry.id, { idx, entry });
  });
  ["deep-think", "ultra", "pro", "flash", "flash-lite"].forEach((f) => {
    if (!strengthFamilyOrder.includes(f)) strengthFamilyOrder.push(f);
  });

  function familyRank(f) {
    const idx = strengthFamilyOrder.indexOf(String(f || "").toLowerCase());
    return idx >= 0 ? idx : 999;
  }

  function compareStrength(a, b) {
    const fa = familyRank(a.family), fb = familyRank(b.family);
    if (fa !== fb) return fa - fb;
    if ((b.major || 0) !== (a.major || 0)) return (b.major || 0) - (a.major || 0);
    if ((b.minor || 0) !== (a.minor || 0)) return (b.minor || 0) - (a.minor || 0);
    if (!!a.isPreview !== !!b.isPreview) return a.isPreview ? 1 : -1;
    const ea = strengthById.get(a.id), eb = strengthById.get(b.id);
    const ia = ea ? ea.idx : 9999, ib = eb ? eb.idx : 9999;
    if (ia !== ib) return ia - ib;
    return String(a.id).localeCompare(String(b.id));
  }

  function supportsTextGenerate(liveMeta, id) {
    if (!id || NON_TEXT_RE.test(id)) return false;
    if (liveMeta && Array.isArray(liveMeta.supportedGenerationMethods)) {
      return liveMeta.supportedGenerationMethods.includes("generateContent");
    }
    return true;
  }

  function buildInitialAvailableModels() {
    const seen = new Set();
    const out = [];
    const roles = modelsCfg.roles || {};
    ["best", "default", "quick"].forEach((r) => {
      const sp = roles[r];
      if (!sp || !sp.id || seen.has(sp.id)) return;
      const price = getModelPrice(sp.id);
      if (!price) return;
      const p = parseGeminiModelId(sp.id);
      if (!p.family || !allowedFamilies.has(p.family)) return;
      const notes = defaultModelNotes(p.family);
      seen.add(sp.id);
      out.push({
        id: sp.id,
        name: sp.name || prettyModelName(sp.id),
        family: p.family,
        major: p.major,
        minor: p.minor,
        isPreview: p.isPreview,
        tier: sp.tier || p.tier,
        role: r,
        thinkingMode: sp.thinkingMode || p.thinkingMode,
        maxThinkingBudget: sp.maxThinkingBudget || (p.thinkingMode === "budget" ? 24576 : undefined),
        maxThinkingLevel: sp.maxThinkingLevel || (p.thinkingMode === "level" ? "high" : undefined),
        supportsDeepThink: !!sp.supportsDeepThink || p.family === "deep-think",
        inputTokenLimit: sp.inputTokenLimit || 1048576,
        note: sp.note || notes.note,
        noteVi: sp.noteVi || notes.noteVi,
        price
      });
    });
    return out.sort(compareStrength);
  }

  const validatedModels = {
    checked: false,
    roles: JSON.parse(JSON.stringify(modelsCfg.roles || {})),
    availableModels: buildInitialAvailableModels(),
    strongest: {
      id: (modelsCfg.roles && modelsCfg.roles.best && modelsCfg.roles.best.id) || "gemini-2.5-pro",
      name: (modelsCfg.roles && modelsCfg.roles.best && modelsCfg.roles.best.name) || "Gemini 2.5 Pro",
      upgraded: false,
      notice: "",
      reason: "default configured best role before models.list check"
    },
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
    const price = getModelPrice(modelId);
    let cost = 0;
    if (price) {
      const inRate = (pin > 200000 && typeof price.inputLong === "number") ? price.inputLong : price.input;
      const outRate = (pin > 200000 && typeof price.outputLong === "number") ? price.outputLong : price.output;
      cost = (pin / 1e6) * inRate + (pout / 1e6) * outRate;
    }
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
    const p = parseGeminiModelId(pref.id);
    spec.id = pref.id;
    spec.name = pref.name || prettyModelName(pref.id, liveMeta);
    spec.family = pref.family || p.family || spec.family;
    spec.thinkingMode = pref.thinkingMode || p.thinkingMode || "budget";
    spec.maxThinkingBudget = pref.maxThinkingBudget != null ? pref.maxThinkingBudget : (spec.thinkingMode === "budget" ? 24576 : undefined);
    spec.maxThinkingLevel = pref.maxThinkingLevel != null ? pref.maxThinkingLevel : (spec.thinkingMode === "level" ? "high" : undefined);
    spec.supportsDeepThink = !!(pref.supportsDeepThink || p.family === "deep-think");
    spec.inputTokenLimit = (liveMeta && Number(liveMeta.inputTokenLimit) > 0) ? Number(liveMeta.inputTokenLimit) : (pref.inputTokenLimit || spec.inputTokenLimit || 1048576);
    spec.available = true;
    spec.reason = reason;
  }

  function buildLiveCandidate(id, liveMeta) {
    if (!supportsTextGenerate(liveMeta, id)) return null;
    const parsed = parseGeminiModelId(id);
    if (!parsed.family || !allowedFamilies.has(parsed.family)) return null;
    const price = getModelPrice(id);
    if (!price) return null; // Job 31: a model with no price in pricingPerMillionUsd is NEVER offered

    // Merge metadata from strength table or configured role preferences if present
    const stEntry = strengthById.get(id) && strengthById.get(id).entry;
    let prefEntry = null;
    ["best", "default", "quick"].forEach((r) => {
      if (!prefEntry) {
        const hit = rolePrefs(r).find((x) => x && x.id === id);
        if (hit) prefEntry = hit;
      }
    });
    const notes = defaultModelNotes(parsed.family);
    const thinkingMode = (stEntry && stEntry.thinkingMode) || (prefEntry && prefEntry.thinkingMode) || parsed.thinkingMode;
    const liveMaxBudget = liveMeta && Number(liveMeta.maxThinkingBudget) > 0 ? Number(liveMeta.maxThinkingBudget) : null;
    const maxThinkingBudget = thinkingMode === "budget"
      ? (liveMaxBudget || (stEntry && stEntry.maxThinkingBudget) || (prefEntry && prefEntry.maxThinkingBudget) || 24576)
      : undefined;
    const liveLevels = liveMeta && Array.isArray(liveMeta.supportedThinkingLevels) ? liveMeta.supportedThinkingLevels.map((x) => String(x).toLowerCase()) : null;
    const liveMaxLevel = liveLevels && liveLevels.length
      ? LEVEL_ORDER.slice().reverse().find((lv) => liveLevels.includes(lv))
      : (liveMeta && liveMeta.maxThinkingLevel ? String(liveMeta.maxThinkingLevel).toLowerCase() : null);
    const maxThinkingLevel = thinkingMode === "level"
      ? (liveMaxLevel || (stEntry && stEntry.maxThinkingLevel) || (prefEntry && prefEntry.maxThinkingLevel) || "high")
      : undefined;

    return {
      id,
      name: (prefEntry && prefEntry.name) || prettyModelName(id, liveMeta),
      family: parsed.family,
      major: parsed.major,
      minor: parsed.minor,
      isPreview: parsed.isPreview,
      tier: (stEntry && stEntry.tier) || parsed.tier,
      role: parsed.role,
      thinkingMode,
      maxThinkingBudget,
      maxThinkingLevel,
      supportsDeepThink: !!(
        (liveMeta && liveMeta.supportsDeepThink) ||
        (stEntry && stEntry.supportsDeepThink) ||
        (prefEntry && prefEntry.supportsDeepThink) ||
        parsed.family === "deep-think"
      ),
      inputTokenLimit: (liveMeta && Number(liveMeta.inputTokenLimit) > 0)
        ? Number(liveMeta.inputTokenLimit)
        : ((prefEntry && prefEntry.inputTokenLimit) || 1048576),
      outputTokenLimit: (liveMeta && Number(liveMeta.outputTokenLimit) > 0) ? Number(liveMeta.outputTokenLimit) : undefined,
      note: (prefEntry && prefEntry.note) || notes.note,
      noteVi: (prefEntry && prefEntry.noteVi) || notes.noteVi,
      price
    };
  }

  // Rule 7 + Job 26 + Job 31: read live `models.list`, keep text generateContent models in allowedFamilies
  // that have an explicit price, rank by strength (newer family versions automatically outrank older ones),
  // and update "Strongest available" (`roles.best`) plus `availableModels` for the user picker.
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
      const eligible = [];
      liveList.forEach((m) => {
        const id = String(m.name || "").replace(/^models\//, "");
        if (!id) return;
        byId.set(id, m);
        const cand = buildLiveCandidate(id, m);
        if (cand) eligible.push(cand);
      });
      eligible.sort(compareStrength);
      validatedModels.availableModels = eligible;

      let maxIn = validatedModels.inputTokenLimit;

      // 1. Pick "Strongest available" (roles.best) from strength-ranked live models
      const bestPrefs = rolePrefs("best");
      const bestPrefIds = new Set(bestPrefs.map((p) => p && p.id).filter(Boolean));
      const topLive = eligible.find((c) => !unavailableModels.has(c.id));
      if (topLive) {
        const topPrefLive = bestPrefs.find((p) => p && !unavailableModels.has(p.id) && byId.has(p.id) && getModelPrice(p.id));
        const isAutoNewer = !bestPrefIds.has(topLive.id) || (topPrefLive && topLive.id !== topPrefLive.id && compareStrength(topLive, buildLiveCandidate(topPrefLive.id, byId.get(topPrefLive.id)) || parseGeminiModelId(topPrefLive.id)) < 0);
        let reason, notice = "";
        if (isAutoNewer) {
          notice = "đã chuyển sang " + topLive.id + " (mới hơn)";
          reason = notice;
        } else {
          const prefIdx = bestPrefs.findIndex((p) => p && p.id === topLive.id);
          const skipped = prefIdx > 0 ? bestPrefs.slice(0, prefIdx).map((p) => p.id) : [];
          reason = skipped.length
            ? ("preferred [" + skipped.join(", ") + "] not in models.list; fell back to #" + (prefIdx + 1) + " (" + topLive.id + ")")
            : ("matched preferred #1 (" + topLive.id + ") in models.list");
        }
        applyRoleChoice("best", topLive, byId.get(topLive.id), reason);
        validatedModels.strongest = {
          id: topLive.id,
          name: topLive.name,
          upgraded: !!isAutoNewer,
          notice,
          reason
        };
        maxIn = Math.max(maxIn, validatedModels.roles.best.inputTokenLimit || 0);
      } else if (validatedModels.roles.best) {
        const skipped = bestPrefs.map((p) => p.id);
        validatedModels.roles.best.available = false;
        validatedModels.roles.best.reason = "none of configured preferences [" + skipped.join(", ") + "] found in models.list; keeping " + validatedModels.roles.best.id;
      }

      // 2. Pick default (flash) and quick (flash-lite) roles from their families / preference lists
      [["default", "flash"], ["quick", "flash-lite"]].forEach(([role, fam]) => {
        const spec = validatedModels.roles[role];
        if (!spec) return;
        const prefs = rolePrefs(role);
        const prefIds = new Set(prefs.map((p) => p && p.id).filter(Boolean));
        const famTop = eligible.find((c) => c.family === fam && !unavailableModels.has(c.id));
        if (famTop) {
          const isNewer = !prefIds.has(famTop.id);
          const prefIdx = prefs.findIndex((p) => p && p.id === famTop.id);
          const skipped = prefIdx > 0 ? prefs.slice(0, prefIdx).map((p) => p.id) : [];
          const reason = isNewer
            ? ("đã chuyển sang " + famTop.id + " (mới hơn)")
            : (skipped.length
              ? ("preferred [" + skipped.join(", ") + "] not in models.list; fell back to #" + (prefIdx + 1) + " (" + famTop.id + ")")
              : ("matched preferred #1 (" + famTop.id + ") in models.list"));
          applyRoleChoice(role, famTop, byId.get(famTop.id), reason);
          maxIn = Math.max(maxIn, spec.inputTokenLimit || 0);
        } else {
          spec.available = false;
          spec.reason = "none of configured preferences [" + prefs.map((p) => p.id).join(", ") + "] found in models.list; keeping " + spec.id;
        }
      });

      validatedModels.inputTokenLimit = maxIn;
      validatedModels.checked = true;
    } catch (e) {
      // Offline / unreachable: keep gemini/models.json defaults safely
    }
    return validatedModels;
  }

  // Allowlist (Job 31): (configured role lists U live text models in allowedFamilies), all requiring an explicit price.
  // Special id "strongest" (and "" / "best") resolves to the live strongest available model.
  // Anything else -> 400 model_not_allowed.
  function resolveAllowedModel(requested) {
    const id = String(requested || "").trim();
    const roles = validatedModels.roles || {};
    if (!id || id === "strongest" || id === "best") {
      return roles.best ? { role: "best", id: roles.best.id, spec: roles.best, viaStrongest: true } : null;
    }
    if (roles[id]) {
      return { role: id, id: roles[id].id, spec: roles[id], viaStrongest: false };
    }
    // Job 31: a model with no price in pricingPerMillionUsd is NEVER offered or forwarded
    if (!getModelPrice(id)) return null;

    const liveHit = (validatedModels.availableModels || []).find((m) => m && m.id === id);
    if (liveHit) {
      const r = liveHit.role || "best";
      if (unavailableModels.has(id) && roles[r] && !unavailableModels.has(roles[r].id)) {
        return { role: r, id: roles[r].id, spec: roles[r], viaStrongest: false };
      }
      return { role: r, id: liveHit.id, spec: liveHit, viaStrongest: false };
    }

    for (const r of Object.keys(roles)) {
      const prefs = rolePrefs(r);
      const hit = prefs.find((p) => p && p.id === id);
      if (hit) {
        const parsed = parseGeminiModelId(hit.id);
        if (parsed.family && !allowedFamilies.has(parsed.family)) return null;
        if (unavailableModels.has(id) && roles[r] && !unavailableModels.has(roles[r].id)) {
          return { role: r, id: roles[r].id, spec: roles[r], viaStrongest: false };
        }
        return { role: r, id: hit.id, spec: hit, viaStrongest: false };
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

  function nextFallbackModel(role, failedId, viaStrongest) {
    if (failedId) unavailableModels.add(failedId);
    // Remove unavailable model from availableModels? Keep list accurate for subsequent /api/models calls
    if (Array.isArray(validatedModels.availableModels)) {
      validatedModels.availableModels = validatedModels.availableModels.filter((m) => m && !unavailableModels.has(m.id));
    }
    let next = null;
    if (viaStrongest || role === "best") {
      next = (validatedModels.availableModels || []).find((m) => m && m.id !== failedId && !unavailableModels.has(m.id));
    } else {
      const fam = role === "quick" ? "flash-lite" : "flash";
      next = (validatedModels.availableModels || []).find((m) => m && m.family === fam && m.id !== failedId && !unavailableModels.has(m.id));
    }
    if (!next) {
      const prefs = rolePrefs(role);
      next = prefs.find((p) => p && p.id && p.id !== failedId && !unavailableModels.has(p.id) && getModelPrice(p.id));
    }
    if (!next) return null;
    const reason = "mid-run fallback after " + failedId + " returned not found/deprecated";
    applyRoleChoice(role, next, null, reason);
    if (role === "best") {
      validatedModels.strongest = {
        id: next.id,
        name: next.name || prettyModelName(next.id),
        upgraded: false,
        notice: "",
        reason
      };
    }
    return next;
  }

  function adaptPayloadForModel(payload, spec, role, reqMeta) {
    const out = Object.assign({}, payload);
    const meta = reqMeta || {};
    const caps = (role && roleCaps[role]) || roleCaps.default || { maxOutputTokens: 8192, maxThinkingBudget: 8192, maxThinkingLevel: "medium" };
    const gc = Object.assign({}, out.generationConfig || {});
    // Server-side per-role cap on maxOutputTokens
    if (gc.maxOutputTokens == null || Number(gc.maxOutputTokens) > caps.maxOutputTokens) {
      gc.maxOutputTokens = caps.maxOutputTokens;
    }

    const specMode = (spec && spec.thinkingMode) || "budget";
    const modelMaxBudget = (spec && Number(spec.maxThinkingBudget) > 0) ? Number(spec.maxThinkingBudget) : 24576;
    const modelMaxLevel = (spec && spec.maxThinkingLevel) ? String(spec.maxThinkingLevel).toLowerCase() : "high";

    if (meta.maxThinking) {
      const tc = Object.assign({ includeThoughts: false }, gc.thinkingConfig || {});
      if (specMode === "level") {
        tc.thinkingLevel = modelMaxLevel;
        delete tc.thinkingBudget;
      } else {
        tc.thinkingBudget = modelMaxBudget;
        delete tc.thinkingLevel;
      }
      gc.thinkingConfig = tc;
    }

    if (gc.thinkingConfig && spec) {
      const tc = Object.assign({}, gc.thinkingConfig);
      if (specMode === "budget" && tc.thinkingLevel && tc.thinkingBudget == null) {
        const budgets = modelsCfg.thinkingBudgets || { low: 1024, medium: 4096, high: 8192, xhigh: 16384, max: 24576 };
        tc.thinkingBudget = budgets[String(tc.thinkingLevel).toLowerCase()] || 4096;
        delete tc.thinkingLevel;
      } else if (specMode === "level" && tc.thinkingBudget != null && !tc.thinkingLevel) {
        tc.thinkingLevel = tc.thinkingBudget <= 1500 ? "low" : (tc.thinkingBudget <= 5000 ? "medium" : "high");
        delete tc.thinkingBudget;
      }
      // Server-side per-role AND per-model cap on thinkingBudget / thinkingLevel
      if (tc.thinkingBudget != null) {
        const effMaxBudget = Math.min(caps.maxThinkingBudget, modelMaxBudget);
        if (Number(tc.thinkingBudget) > effMaxBudget) tc.thinkingBudget = effMaxBudget;
        delete tc.thinkingLevel;
      }
      if (tc.thinkingLevel) {
        const reqIdx = LEVEL_ORDER.indexOf(String(tc.thinkingLevel).toLowerCase());
        const roleCapIdx = caps.maxThinkingLevel ? LEVEL_ORDER.indexOf(String(caps.maxThinkingLevel).toLowerCase()) : LEVEL_ORDER.length - 1;
        const modelCapIdx = LEVEL_ORDER.indexOf(modelMaxLevel);
        const effCapIdx = Math.min(roleCapIdx >= 0 ? roleCapIdx : LEVEL_ORDER.length - 1, modelCapIdx >= 0 ? modelCapIdx : LEVEL_ORDER.length - 1);
        if (reqIdx > effCapIdx && effCapIdx >= 0) tc.thinkingLevel = LEVEL_ORDER[effCapIdx];
        delete tc.thinkingBudget;
      }
      // Deep Think mode: only for Deep mode's main solve, behind the opt-in flag, when supported by the model
      if (meta.deepMainSolve && deepThinkEnabled && spec.supportsDeepThink) {
        tc.deepThink = true;
      } else {
        delete tc.deepThink;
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
        availableModels: validatedModels.availableModels,
        strongest: validatedModels.strongest,
        allowedFamilies: Array.from(allowedFamilies),
        pricingPerMillionUsd: pricingTable,
        pricingCheckedDate: modelsCfg.pricingCheckedDate || null,
        deepThinkEnabled,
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
        const reqMeta = { maxThinking: !!body.maxThinking, deepMainSolve: !!body.deepMainSolve };

        if (pathname === "/api/generate") {
          let up, cleanText;
          for (let attempt = 0; attempt < 2; attempt++) {
            const payload = adaptPayloadForModel(basePayload, activeSpec, resolved.role, reqMeta);
            up = await fetch(`${geminiBase}/v1beta/models/${encodeURIComponent(activeModel)}:generateContent`, {
              method: "POST",
              headers: { "Content-Type": "application/json", "x-goog-api-key": key },
              body: JSON.stringify(payload)
            });
            cleanText = scrubSecret(await up.text(), key);
            if (up.ok) break;
            if (attempt === 0 && isModelGoneError(up.status, cleanText, activeModel)) {
              const fb = nextFallbackModel(resolved.role, activeModel, resolved.viaStrongest);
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
          const callCostUsd = recordUsage(parsed && parsed.usageMetadata, activeModel, did) || 0;
          const hdrs = {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Gemini-Model-Used": activeModel,
            "X-Gemini-Call-Cost-Usd": callCostUsd.toFixed(6),
            "X-Gemini-Quota": JSON.stringify(quotaInfo(did))
          };
          if (fallbackUsed) hdrs["X-Gemini-Model-Fallback"] = fallbackUsed;
          res.writeHead(200, hdrs);
          return res.end(cleanText);
        }

        // POST /api/stream -> SSE proxy (with 1 mid-run fallback retry on 404/deprecated)
        let up, errTxt = "";
        for (let attempt = 0; attempt < 2; attempt++) {
          const payload = adaptPayloadForModel(basePayload, activeSpec, resolved.role, reqMeta);
          up = await fetch(`${geminiBase}/v1beta/models/${encodeURIComponent(activeModel)}:streamGenerateContent?alt=sse`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": key },
            body: JSON.stringify(payload)
          });
          if (up.ok) break;
          errTxt = scrubSecret(await up.text(), key);
          if (attempt === 0 && isModelGoneError(up.status, errTxt, activeModel)) {
            const fb = nextFallbackModel(resolved.role, activeModel, resolved.viaStrongest);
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
          "Connection": "keep-alive",
          "X-Gemini-Model-Used": activeModel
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
