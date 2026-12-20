  // ---------- Gemini BYOK ("bring your own key") platform adapter (Job 32) ----------
  // Reuses `createGeminiApiPlatform` (from src/platform/gemini-api.js) with a direct
  // browser-to-Google fetch transport. No server required.
  //
  // Security guarantees:
  // - API key lives ONLY in localStorage["mpt-byok-gemini-key"] (never IndexedDB, History,
  //   backups/exports, mistake log, learner model, error messages, console, or usage lines).
  // - Sent ONLY to https://generativelanguage.googleapis.com (or test googleApiBase) in the
  //   `x-goog-api-key` HTTP header (verified CORS-allowed with HTTP 200), NEVER in the URL.
  // - Masked everywhere in UI as "AIza…last4".

  function createPlatform(cfg) {
    const DEFAULT_GOOGLE_BASE = "https://generativelanguage.googleapis.com";
    const BYOK_KEY_STORAGE = "mpt-byok-gemini-key";
    const BYOK_BUDGET_STORAGE = "mpt-byok-daily-budget";
    const BYOK_SPEND_STORAGE = "mpt-byok-daily-spend";
    const LEVEL_ORDER = ["minimal", "low", "medium", "high", "xhigh"];
    const NON_TEXT_RE = /(imagen|veo|video|image|tts|audio|live|embedding|aqa|robotics|computer-use|learnlm|gemma)/i;

    const googleBase = ((cfg && cfg.googleApiBase) || DEFAULT_GOOGLE_BASE).replace(/\/+$/, "");
    const rawFetch = (cfg && typeof cfg.fetch === "function") ? cfg.fetch : ((u, o) => fetch(u, o));
    const kvStore = (cfg && cfg.keyStorage) || (typeof localStorage !== "undefined" ? localStorage : null);
    const nowFn = (cfg && typeof cfg.now === "function") ? cfg.now : () => Date.now();
    const canvasKeyFn = (cfg && typeof cfg.getCanvasKey === "function")
      ? cfg.getCanvasKey
      : () => (typeof window !== "undefined" && typeof window.__CANVAS_API_KEY === "string" ? window.__CANVAS_API_KEY : "");

    const modelsCfg = cfg || {};
    const pricingTable = modelsCfg.pricingPerMillionUsd || {};
    const allowedFamilies = new Set(
      (Array.isArray(modelsCfg.allowedFamilies) && modelsCfg.allowedFamilies.length
        ? modelsCfg.allowedFamilies
        : ["pro", "flash", "flash-lite"]
      ).map((f) => String(f || "").toLowerCase())
    );
    const strengthList = Array.isArray(modelsCfg.strength) ? modelsCfg.strength : [];
    const roleCaps = modelsCfg.roleCaps || {
      best: { maxOutputTokens: 16384, maxThinkingBudget: 24576, maxThinkingLevel: "xhigh" },
      default: { maxOutputTokens: 8192, maxThinkingBudget: 8192, maxThinkingLevel: "medium" },
      quick: { maxOutputTokens: 4096, maxThinkingBudget: 2048, maxThinkingLevel: "low" }
    };

    // ---------- Key storage, masking & scrubbing ----------
    let memKey = null;

    function getCanvasInjectedKey() {
      try {
        const k = String(canvasKeyFn() || "").trim();
        return k.length > 0 ? k : "";
      } catch (e) { return ""; }
    }

    function readStoredKey() {
      if (memKey != null) return memKey;
      if (!kvStore) return "";
      try {
        memKey = String(kvStore.getItem(BYOK_KEY_STORAGE) || "").trim();
      } catch (e) { memKey = ""; }
      return memKey;
    }

    function getActiveKey() {
      const ck = getCanvasInjectedKey();
      if (ck) return ck;
      return readStoredKey();
    }

    function setStoredKey(k) {
      const clean = String(k || "").trim();
      memKey = clean;
      if (kvStore) {
        try {
          if (clean) kvStore.setItem(BYOK_KEY_STORAGE, clean);
          else kvStore.removeItem(BYOK_KEY_STORAGE);
        } catch (e) {}
      }
      // Clear cached models so next limits() fetches live models with the new key
      liveState.checked = false;
      unavailableModels.clear();
    }

    function forgetStoredKey() {
      memKey = "";
      if (kvStore) {
        try { kvStore.removeItem(BYOK_KEY_STORAGE); } catch (e) {}
      }
      liveState.checked = false;
      unavailableModels.clear();
    }

    function maskApiKey(k) {
      const s = String(k || "").trim();
      if (!s) return "";
      if (s.length <= 4) return "••••";
      const prefix = s.length >= 10 ? s.slice(0, 4) : "";
      return prefix + "…" + s.slice(-4);
    }

    function scrubKey(str) {
      let out = String(str == null ? "" : str);
      const active = getActiveKey();
      if (active && active.length >= 6) {
        out = out.split(active).join("[REDACTED]");
      }
      out = out.replace(/AIza[0-9A-Za-z_-]{15,}/g, "[REDACTED]");
      return out;
    }

    // ---------- Per-device daily spending limit (default $1.00 / UTC day) ----------
    function utcDayKey() {
      return new Date(nowFn()).toISOString().slice(0, 10);
    }

    function readBudget() {
      const dflt = { costCapUsd: 1.0, callsCap: 0, tokensCap: 0 };
      if (!kvStore) return dflt;
      try {
        const raw = kvStore.getItem(BYOK_BUDGET_STORAGE);
        if (!raw) return dflt;
        const p = JSON.parse(raw);
        return {
          costCapUsd: (typeof p.costCapUsd === "number" && isFinite(p.costCapUsd) && p.costCapUsd >= 0) ? p.costCapUsd : 1.0,
          callsCap: (typeof p.callsCap === "number" && isFinite(p.callsCap) && p.callsCap >= 0) ? Math.floor(p.callsCap) : 0,
          tokensCap: (typeof p.tokensCap === "number" && isFinite(p.tokensCap) && p.tokensCap >= 0) ? Math.floor(p.tokensCap) : 0
        };
      } catch (e) { return dflt; }
    }

    function writeBudget(b) {
      const clean = {
        costCapUsd: (typeof b.costCapUsd === "number" && isFinite(b.costCapUsd) && b.costCapUsd >= 0) ? b.costCapUsd : 1.0,
        callsCap: (typeof b.callsCap === "number" && isFinite(b.callsCap) && b.callsCap >= 0) ? Math.floor(b.callsCap) : 0,
        tokensCap: (typeof b.tokensCap === "number" && isFinite(b.tokensCap) && b.tokensCap >= 0) ? Math.floor(b.tokensCap) : 0
      };
      if (kvStore) {
        try { kvStore.setItem(BYOK_BUDGET_STORAGE, JSON.stringify(clean)); } catch (e) {}
      }
      return clean;
    }

    function readSpend() {
      const today = utcDayKey();
      const empty = { day: today, calls: 0, tokens: 0, costUsd: 0 };
      if (!kvStore) return empty;
      try {
        const raw = kvStore.getItem(BYOK_SPEND_STORAGE);
        if (!raw) return empty;
        const p = JSON.parse(raw);
        if (!p || p.day !== today) return empty;
        return {
          day: today,
          calls: Number(p.calls || 0),
          tokens: Number(p.tokens || 0),
          costUsd: Number(p.costUsd || 0)
        };
      } catch (e) { return empty; }
    }

    function writeSpend(sp) {
      if (kvStore) {
        try { kvStore.setItem(BYOK_SPEND_STORAGE, JSON.stringify(sp)); } catch (e) {}
      }
    }

    function getModelPrice(modelId) {
      if (!modelId || modelId === "default") return null;
      if (!Object.prototype.hasOwnProperty.call(pricingTable, modelId)) return null;
      const p = pricingTable[modelId];
      if (!p || typeof p !== "object") return null;
      if (typeof p.input !== "number" || !isFinite(p.input) || p.input < 0) return null;
      if (typeof p.output !== "number" || !isFinite(p.output) || p.output < 0) return null;
      return p;
    }

    function checkDailyLimit() {
      const b = readBudget();
      const s = readSpend();
      if (b.costCapUsd > 0 && s.costUsd >= b.costCapUsd) {
        return { exceeded: true, reason: "cost", budget: b, spend: s };
      }
      if (b.callsCap > 0 && s.calls >= b.callsCap) {
        return { exceeded: true, reason: "calls", budget: b, spend: s };
      }
      if (b.tokensCap > 0 && s.tokens >= b.tokensCap) {
        return { exceeded: true, reason: "tokens", budget: b, spend: s };
      }
      return { exceeded: false, budget: b, spend: s };
    }

    function recordSpend(meta, modelId) {
      const s = readSpend();
      s.calls += 1;
      if (meta && typeof meta === "object") {
        const pin = Number(meta.promptTokenCount || 0);
        const pout = Number(meta.candidatesTokenCount || 0) + Number(meta.thoughtsTokenCount || 0);
        s.tokens += pin + pout;
        const p = getModelPrice(modelId);
        if (p) {
          const inRate = (pin > 200000 && typeof p.inputLong === "number") ? p.inputLong : p.input;
          const outRate = (pin > 200000 && typeof p.outputLong === "number") ? p.outputLong : p.output;
          s.costUsd = Math.round((s.costUsd + (pin / 1e6) * inRate + (pout / 1e6) * outRate) * 1e6) / 1e6;
        }
      }
      writeSpend(s);
      notifyByokUi();
      return s;
    }

    // ---------- Model ranking, allowlist & fallback (Job 31 logic on client) ----------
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
      return String(id || "").split("-").map((w) => (w === "lite" ? "Lite" : w ? (w[0].toUpperCase() + w.slice(1)) : "")).join(" ").replace(/Flash Lite/g, "Flash-Lite");
    }

    function defaultModelNotes(family) {
      if (family === "deep-think" || family === "ultra" || family === "pro") {
        return { note: "Careful reasoning. Recommended for hard problems and Deep mode.", noteVi: "Suy luận cẩn thận. Khuyên dùng cho bài khó và chế độ Sâu." };
      }
      if (family === "flash-lite") {
        return { note: "Fastest and lowest cost for light helper steps.", noteVi: "Nhanh nhất và tiết kiệm nhất cho các bước nhẹ." };
      }
      return { note: "Faster and balanced. Good for most school problems.", noteVi: "Nhanh và cân bằng. Phù hợp với đa số bài tập ở trường." };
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

    const unavailableModels = new Set();
    const liveState = {
      checked: false,
      roles: JSON.parse(JSON.stringify(modelsCfg.roles || {
        best: { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", tier: "complex", thinkingMode: "budget", maxThinkingBudget: 24576, inputTokenLimit: 1048576 },
        default: { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash", tier: "default", thinkingMode: "budget", maxThinkingBudget: 24576, inputTokenLimit: 1048576 },
        quick: { id: "gemini-2.5-flash-lite", name: "Gemini 2.5 Flash-Lite", tier: "quick", thinkingMode: "budget", maxThinkingBudget: 24576, inputTokenLimit: 1048576 }
      })),
      availableModels: [],
      strongest: null,
      inputTokenLimit: 1048576
    };

    function rolePrefs(role) {
      const sp = liveState.roles && liveState.roles[role];
      if (!sp) return [];
      return Array.isArray(sp.preferences) && sp.preferences.length ? sp.preferences : [sp];
    }

    function buildInitialAvailable() {
      const seen = new Set(), out = [];
      ["best", "default", "quick"].forEach((r) => {
        const sp = liveState.roles[r];
        if (!sp || !sp.id || seen.has(sp.id)) return;
        const p = parseGeminiModelId(sp.id);
        const price = getModelPrice(sp.id);
        if (!price || !p.family || !allowedFamilies.has(p.family)) return;
        seen.add(sp.id);
        const notes = defaultModelNotes(p.family);
        out.push({
          id: sp.id, name: sp.name || prettyModelName(sp.id), family: p.family,
          major: p.major, minor: p.minor, isPreview: p.isPreview, tier: sp.tier || p.tier, role: r,
          thinkingMode: sp.thinkingMode || p.thinkingMode,
          maxThinkingBudget: sp.maxThinkingBudget || (p.thinkingMode === "budget" ? 24576 : undefined),
          maxThinkingLevel: sp.maxThinkingLevel || (p.thinkingMode === "level" ? "high" : undefined),
          inputTokenLimit: sp.inputTokenLimit || 1048576,
          note: sp.note || notes.note, noteVi: sp.noteVi || notes.noteVi, price
        });
      });
      return out.sort(compareStrength);
    }
    liveState.availableModels = buildInitialAvailable();
    liveState.strongest = { id: liveState.roles.best.id, name: liveState.roles.best.name, upgraded: false, notice: "" };

    function applyRoleChoice(role, pref, liveMeta, reason) {
      const sp = liveState.roles[role];
      if (!sp || !pref) return;
      const p = parseGeminiModelId(pref.id);
      sp.id = pref.id;
      sp.name = pref.name || prettyModelName(pref.id, liveMeta);
      sp.family = pref.family || p.family || sp.family;
      sp.thinkingMode = pref.thinkingMode || p.thinkingMode || "budget";
      sp.maxThinkingBudget = pref.maxThinkingBudget != null ? pref.maxThinkingBudget : (sp.thinkingMode === "budget" ? 24576 : undefined);
      sp.maxThinkingLevel = pref.maxThinkingLevel != null ? pref.maxThinkingLevel : (sp.thinkingMode === "level" ? "high" : undefined);
      sp.inputTokenLimit = (liveMeta && Number(liveMeta.inputTokenLimit) > 0) ? Number(liveMeta.inputTokenLimit) : (pref.inputTokenLimit || sp.inputTokenLimit || 1048576);
      sp.available = true;
      sp.reason = reason;
    }

    function resolveTargetModel(requested) {
      const id = String(requested || "").trim();
      if (!id || id === "strongest" || id === "best") {
        return { role: "best", id: liveState.roles.best.id, spec: liveState.roles.best, viaStrongest: true };
      }
      if (liveState.roles[id]) {
        return { role: id, id: liveState.roles[id].id, spec: liveState.roles[id], viaStrongest: false };
      }
      const liveHit = liveState.availableModels.find((m) => m && m.id === id);
      if (liveHit) {
        const r = liveHit.role || "best";
        if (unavailableModels.has(id) && liveState.roles[r] && !unavailableModels.has(liveState.roles[r].id)) {
          return { role: r, id: liveState.roles[r].id, spec: liveState.roles[r], viaStrongest: false };
        }
        return { role: r, id: liveHit.id, spec: liveHit, viaStrongest: false };
      }
      for (const r of ["best", "default", "quick"]) {
        const hit = rolePrefs(r).find((p) => p && p.id === id);
        if (hit) {
          if (unavailableModels.has(id) && liveState.roles[r] && !unavailableModels.has(liveState.roles[r].id)) {
            return { role: r, id: liveState.roles[r].id, spec: liveState.roles[r], viaStrongest: false };
          }
          return { role: r, id: hit.id, spec: hit, viaStrongest: false };
        }
      }
      const p = parseGeminiModelId(id);
      return { role: p.role, id, spec: { id, thinkingMode: p.thinkingMode, maxThinkingBudget: 24576, maxThinkingLevel: "high" }, viaStrongest: false };
    }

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
      liveState.availableModels = liveState.availableModels.filter((m) => m && !unavailableModels.has(m.id));
      let next = null;
      if (viaStrongest || role === "best") {
        next = liveState.availableModels.find((m) => m && m.id !== failedId && !unavailableModels.has(m.id));
      } else {
        const fam = role === "quick" ? "flash-lite" : "flash";
        next = liveState.availableModels.find((m) => m && m.family === fam && m.id !== failedId && !unavailableModels.has(m.id));
      }
      if (!next) {
        next = rolePrefs(role).find((p) => p && p.id && p.id !== failedId && !unavailableModels.has(p.id));
      }
      if (!next) return null;
      applyRoleChoice(role, next, null, "mid-run fallback after " + failedId);
      if (role === "best") {
        liveState.strongest = { id: next.id, name: next.name || prettyModelName(next.id), upgraded: false, notice: "" };
      }
      return next;
    }

    function adaptPayloadForModel(body, spec, role) {
      const out = { contents: body.contents || [] };
      if (Array.isArray(body.tools) && body.tools.length) out.tools = body.tools;
      if (body.systemInstruction) out.systemInstruction = body.systemInstruction;
      const caps = (role && roleCaps[role]) || roleCaps.default || { maxOutputTokens: 8192, maxThinkingBudget: 8192, maxThinkingLevel: "medium" };
      const gc = Object.assign({}, body.generationConfig || {});
      const specMode = (spec && spec.thinkingMode) || "budget";
      const modelMaxBudget = (spec && Number(spec.maxThinkingBudget) > 0) ? Number(spec.maxThinkingBudget) : 24576;
      const modelMaxLevel = (spec && spec.maxThinkingLevel) ? String(spec.maxThinkingLevel).toLowerCase() : "high";
      if (body.maxThinking) {
        const tc = Object.assign({ includeThoughts: false }, gc.thinkingConfig || {});
        if (specMode === "level") { tc.thinkingLevel = modelMaxLevel; delete tc.thinkingBudget; }
        else { tc.thinkingBudget = modelMaxBudget; delete tc.thinkingLevel; }
        gc.thinkingConfig = tc;
      }
      if (gc.thinkingConfig) {
        const tc = Object.assign({}, gc.thinkingConfig);
        if (specMode === "budget" && tc.thinkingLevel && tc.thinkingBudget == null) {
          const budgets = modelsCfg.thinkingBudgets || { low: 1024, medium: 4096, high: 8192, xhigh: 16384, max: 24576 };
          tc.thinkingBudget = budgets[String(tc.thinkingLevel).toLowerCase()] || 4096;
          delete tc.thinkingLevel;
        } else if (specMode === "level" && tc.thinkingBudget != null && !tc.thinkingLevel) {
          tc.thinkingLevel = tc.thinkingBudget <= 1500 ? "low" : (tc.thinkingBudget <= 5000 ? "medium" : "high");
          delete tc.thinkingBudget;
        }
        if (tc.thinkingBudget != null) {
          tc.thinkingBudget = Math.min(Number(tc.thinkingBudget), Math.min(caps.maxThinkingBudget, modelMaxBudget));
          delete tc.thinkingLevel;
        }
        if (tc.thinkingLevel) {
          const reqIdx = LEVEL_ORDER.indexOf(String(tc.thinkingLevel).toLowerCase());
          const capIdx = Math.min(
            caps.maxThinkingLevel ? LEVEL_ORDER.indexOf(String(caps.maxThinkingLevel).toLowerCase()) : LEVEL_ORDER.length - 1,
            LEVEL_ORDER.indexOf(modelMaxLevel) >= 0 ? LEVEL_ORDER.indexOf(modelMaxLevel) : LEVEL_ORDER.length - 1
          );
          if (reqIdx > capIdx && capIdx >= 0) tc.thinkingLevel = LEVEL_ORDER[capIdx];
          delete tc.thinkingBudget;
        }
        delete tc.deepThink;
        gc.thinkingConfig = tc;
      }
      if (Object.keys(gc).length) out.generationConfig = gc;
      return out;
    }

    function extractGroundingResults(data) {
      const out = [], seen = new Set();
      const cand = data && Array.isArray(data.candidates) && data.candidates[0];
      const gm = cand && cand.groundingMetadata;
      const chunks = (gm && Array.isArray(gm.groundingChunks)) ? gm.groundingChunks : [];
      const supports = (gm && Array.isArray(gm.groundingSupports)) ? gm.groundingSupports : [];
      const snippetsByIdx = new Map();
      supports.forEach((sup) => {
        const seg = sup && sup.segment && sup.segment.text ? String(sup.segment.text).trim() : "";
        (sup && Array.isArray(sup.groundingChunkIndices) ? sup.groundingChunkIndices : []).forEach((idx) => {
          if (seg && !snippetsByIdx.has(idx)) snippetsByIdx.set(idx, seg);
        });
      });
      chunks.forEach((ch, idx) => {
        const web = ch && ch.web;
        if (!web || !web.uri || seen.has(web.uri)) return;
        seen.add(web.uri);
        out.push({ title: String(web.title || web.uri), url: String(web.uri), snippet: snippetsByIdx.get(idx) || "" });
      });
      const candText = ((cand && cand.content && cand.content.parts) || [])
        .filter((p) => p && !p.thought && typeof p.text === "string").map((p) => p.text).join("\n");
      if (!out.length && candText) {
        const urls = [...new Set(candText.match(/https?:\/\/[^\s)"'\]]+/g) || [])].slice(0, 8);
        urls.forEach((u) => out.push({ title: u, url: u, snippet: candText.slice(0, 400) }));
        if (!out.length) out.push({ title: "Gemini Search Summary", url: "", snippet: candText.slice(0, 1200) });
      }
      return out.slice(0, 8);
    }

    function jsonResp(status, obj, extraHeaders) {
      const headers = Object.assign({ "Content-Type": "application/json; charset=utf-8" }, extraHeaders || {});
      return new Response(JSON.stringify(obj), { status, headers });
    }

    function googleUrl(relPath) {
      // Security invariant: key is NEVER put in the URL; sent strictly via x-goog-api-key header.
      return googleBase + relPath;
    }

    // ---------- Direct browser-to-Google fetch transport for gemini-api.js ----------
    const uiListeners = [];
    function notifyByokUi(alertInfo) {
      for (const fn of uiListeners) { try { fn(alertInfo || null); } catch (e) {} }
    }

    async function refreshLiveModels(key) {
      if (!key) return liveState;
      try {
        const resp = await rawFetch(googleUrl("/v1beta/models?pageSize=200"), {
          method: "GET",
          headers: { "x-goog-api-key": key }
        });
        if (!resp.ok) return liveState;
        const data = await resp.json();
        const liveList = Array.isArray(data && data.models) ? data.models : [];
        const byId = new Map();
        const eligible = [];
        liveList.forEach((m) => {
          const id = String(m.name || "").replace(/^models\//, "");
          if (!id || NON_TEXT_RE.test(id)) return;
          if (Array.isArray(m.supportedGenerationMethods) && !m.supportedGenerationMethods.includes("generateContent")) return;
          byId.set(id, m);
          const p = parseGeminiModelId(id);
          if (!p.family || !allowedFamilies.has(p.family)) return;
          const price = getModelPrice(id);
          if (!price) return;
          const stEntry = strengthById.get(id) && strengthById.get(id).entry;
          let prefEntry = null;
          ["best", "default", "quick"].forEach((r) => {
            if (!prefEntry) prefEntry = rolePrefs(r).find((x) => x && x.id === id) || null;
          });
          const notes = defaultModelNotes(p.family);
          const tm = (stEntry && stEntry.thinkingMode) || (prefEntry && prefEntry.thinkingMode) || p.thinkingMode;
          eligible.push({
            id, name: (prefEntry && prefEntry.name) || prettyModelName(id, m),
            family: p.family, major: p.major, minor: p.minor, isPreview: p.isPreview,
            tier: (stEntry && stEntry.tier) || p.tier, role: p.role, thinkingMode: tm,
            maxThinkingBudget: tm === "budget" ? ((stEntry && stEntry.maxThinkingBudget) || (prefEntry && prefEntry.maxThinkingBudget) || 24576) : undefined,
            maxThinkingLevel: tm === "level" ? ((stEntry && stEntry.maxThinkingLevel) || (prefEntry && prefEntry.maxThinkingLevel) || "high") : undefined,
            inputTokenLimit: (Number(m.inputTokenLimit) > 0) ? Number(m.inputTokenLimit) : ((prefEntry && prefEntry.inputTokenLimit) || 1048576),
            note: (prefEntry && prefEntry.note) || notes.note,
            noteVi: (prefEntry && prefEntry.noteVi) || notes.noteVi,
            price
          });
        });
        eligible.sort(compareStrength);
        if (eligible.length) {
          liveState.availableModels = eligible;
          const top = eligible.find((c) => !unavailableModels.has(c.id));
          if (top) {
            const prefIds = new Set(rolePrefs("best").map((x) => x && x.id).filter(Boolean));
            const isNewer = !prefIds.has(top.id);
            const notice = isNewer ? ("đã chuyển sang " + top.id + " (mới hơn)") : "";
            applyRoleChoice("best", top, byId.get(top.id), notice || ("matched " + top.id));
            liveState.strongest = { id: top.id, name: top.name, upgraded: isNewer, notice };
            liveState.inputTokenLimit = Math.max(liveState.inputTokenLimit, top.inputTokenLimit || 0);
          }
          [["default", "flash"], ["quick", "flash-lite"]].forEach(([role, fam]) => {
            const famTop = eligible.find((c) => c.family === fam && !unavailableModels.has(c.id));
            if (famTop) {
              applyRoleChoice(role, famTop, byId.get(famTop.id), "matched " + famTop.id);
              liveState.inputTokenLimit = Math.max(liveState.inputTokenLimit, famTop.inputTokenLimit || 0);
            }
          });
        }
        liveState.checked = true;
      } catch (e) {}
      return liveState;
    }

    async function byokFetch(url, init) {
      const uStr = String(url || "");
      const opts = init || {};

      // 1. /api/models -> live models.list if key present, else configured defaults
      if (uStr.endsWith("/api/models")) {
        const key = getActiveKey();
        if (key && !liveState.checked) await refreshLiveModels(key);
        return jsonResp(200, {
          roles: liveState.roles,
          availableModels: liveState.availableModels,
          strongest: liveState.strongest,
          pricingPerMillionUsd: pricingTable,
          inputTokenLimit: liveState.inputTokenLimit,
          checked: liveState.checked
        });
      }

      // All generation/search calls require a valid key and must stay within the local daily spending limit
      const key = getActiveKey();
      if (!key) {
        notifyByokUi({ kind: "missing_key" });
        return jsonResp(429, {
          code: "rate_limited",
          daily: true,
          byokReason: "missing_key",
          message: "Add your own Gemini API key in Settings (get one at aistudio.google.com/apikey)."
        });
      }

      const lim = checkDailyLimit();
      if (lim.exceeded) {
        notifyByokUi({ kind: "daily_limit", budget: lim.budget, spend: lim.spend, reason: lim.reason });
        const fmtUsd = (v) => "$" + Number(v || 0).toFixed(2);
        return jsonResp(429, {
          code: "rate_limited",
          daily: true,
          byokReason: "daily_limit",
          message: "Daily spending limit reached (" + fmtUsd(lim.spend.costUsd) + "/" + fmtUsd(lim.budget.costCapUsd) + ", " + lim.spend.calls + " calls). Raise your limit in Settings or wait until tomorrow."
        });
      }

      let body = {};
      try { body = opts.body ? JSON.parse(opts.body) : {}; } catch (e) { body = {}; }

      // 2. /api/search -> direct Google Search grounding via default Flash model
      if (uStr.endsWith("/api/search")) {
        const searchModel = (liveState.roles.default && liveState.roles.default.id) || "gemini-2.5-flash";
        const objective = String(body.objective || "").slice(0, 800);
        const queries = Array.isArray(body.queries) ? body.queries.slice(0, 4).map((q) => String(q).slice(0, 200)) : [];
        const prompt = [
          "Search the web for mathematical references, theorems, or facts relevant to:",
          objective,
          queries.length ? ("Queries: " + queries.join("; ")) : "",
          "Summarize the relevant mathematical facts concisely and cite the sources."
        ].filter(Boolean).join("\n");

        const up = await rawFetch(googleUrl("/v1beta/models/" + encodeURIComponent(searchModel) + ":generateContent"), {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            tools: [{ google_search: {} }]
          }),
          signal: opts.signal
        });
        const txt = scrubKey(await up.text());
        if (!up.ok) {
          if (up.status === 401 || up.status === 403) {
            notifyByokUi({ kind: "invalid_key", status: up.status });
            return jsonResp(429, { code: "rate_limited", daily: true, byokReason: "invalid_key", message: "Your Gemini API key was rejected (" + up.status + "). Add a valid key in Settings (aistudio.google.com/apikey)." });
          }
          let errObj; try { errObj = JSON.parse(txt); } catch (e) { errObj = { message: txt }; }
          return jsonResp(up.status, errObj);
        }
        let data = {}; try { data = JSON.parse(txt); } catch (e) {}
        recordSpend(data && data.usageMetadata, searchModel);
        return jsonResp(200, { results: extractGroundingResults(data) });
      }

      // 3. /api/generate and /api/stream -> direct Google generateContent / streamGenerateContent
      const isStream = uStr.endsWith("/api/stream");
      const resolved = resolveTargetModel(body.model);
      let activeModel = resolved.id;
      let activeSpec = resolved.spec;
      let fallbackUsed = null;

      let up = null, errText = "";
      for (let attempt = 0; attempt < 2; attempt++) {
        const payload = adaptPayloadForModel(body, activeSpec, resolved.role);
        const suffix = isStream ? ":streamGenerateContent?alt=sse" : ":generateContent";
        up = await rawFetch(googleUrl("/v1beta/models/" + encodeURIComponent(activeModel) + suffix), {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify(payload),
          signal: opts.signal
        });
        if (up.ok) break;
        errText = scrubKey(await up.text());
        if (attempt === 0 && isModelGoneError(up.status, errText, activeModel)) {
          const fb = nextFallbackModel(resolved.role, activeModel, resolved.viaStrongest);
          if (fb) { activeModel = fb.id; activeSpec = fb; fallbackUsed = fb.id; continue; }
        }
        break;
      }

      if (!up.ok) {
        if (up.status === 401 || up.status === 403) {
          notifyByokUi({ kind: "invalid_key", status: up.status });
          return jsonResp(429, {
            code: "rate_limited",
            daily: true,
            byokReason: "invalid_key",
            message: "Your Gemini API key was rejected (" + up.status + "). Add a valid key in Settings (aistudio.google.com/apikey)."
          });
        }
        let errObj; try { errObj = JSON.parse(errText); } catch (e) { errObj = { message: errText }; }
        return jsonResp(up.status, errObj);
      }

      if (!isStream) {
        const cleanText = scrubKey(await up.text());
        let parsed = {}; try { parsed = JSON.parse(cleanText); } catch (e) {}
        recordSpend(parsed && parsed.usageMetadata, activeModel);
        const hdrs = { "Content-Type": "application/json; charset=utf-8", "X-Gemini-Model-Used": activeModel };
        if (fallbackUsed) hdrs["X-Gemini-Model-Fallback"] = fallbackUsed;
        return new Response(cleanText, { status: 200, headers: hdrs });
      }

      // Stream SSE through while scrubbing any accidental key echo and recording usageMetadata
      const hdrs = { "Content-Type": "text/event-stream; charset=utf-8", "X-Gemini-Model-Used": activeModel };
      if (fallbackUsed) hdrs["X-Gemini-Model-Fallback"] = fallbackUsed;
      if (!up.body || !up.body.getReader) {
        const cleanText = scrubKey(await up.text());
        recordSpend(null, activeModel);
        return new Response(cleanText, { status: 200, headers: hdrs });
      }
      const reader = up.body.getReader();
      const dec = new TextDecoder();
      const enc = new TextEncoder();
      let sseBuf = "", lastUsage = null;
      const stream = new ReadableStream({
        async pull(controller) {
          const { done, value } = await reader.read();
          if (done) {
            recordSpend(lastUsage, activeModel);
            controller.close();
            return;
          }
          const chunkStr = scrubKey(dec.decode(value, { stream: true }));
          sseBuf += chunkStr;
          const lines = sseBuf.split(/\r?\n/);
          sseBuf = lines.pop() || "";
          for (const ln of lines) {
            const tr = ln.trim();
            if (tr.startsWith("data:")) {
              const p = tr.slice(5).trim();
              if (p && p !== "[DONE]") {
                try { const obj = JSON.parse(p); if (obj && obj.usageMetadata) lastUsage = obj.usageMetadata; } catch (e) {}
              }
            }
          }
          controller.enqueue(enc.encode(chunkStr));
        },
        cancel() { try { reader.cancel(); } catch (e) {} }
      });
      return new Response(stream, { status: 200, headers: hdrs });
    }

    // Build the underlying platform by reusing createGeminiApiPlatform with our direct Google transport
    const basePlatform = createGeminiApiPlatform(byokFetch)(Object.assign({}, cfg, { apiBase: "" }));

    // Enforce exact Claude usage line parity (no cost_usd / no server lastQuota in usage line)
    // and ensure no API key can ever leak into thrown errors.
    const rawBaseSample = basePlatform.sample;
    const byokSample = async function (input, opts) {
      try {
        const res = await rawBaseSample(input, opts);
        if (res && res.usage && Object.prototype.hasOwnProperty.call(res.usage, "cost_usd")) {
          delete res.usage.cost_usd;
        }
        basePlatform.lastQuota = null;
        return res;
      } catch (e) {
        if (e && e.message) e.message = scrubKey(e.message);
        throw e;
      }
    };
    byokSample.limits = async () => {
      const lim = await basePlatform.limits();
      basePlatform.lastQuota = null;
      return lim;
    };

    // Strip cachePrefix (no SW registration in standalone single-file BYOK build)
    basePlatform.name = "gemini-byok";
    basePlatform.brand = "Gemini";
    basePlatform.cachePrefix = undefined;
    basePlatform.lastQuota = null;
    basePlatform.sample = byokSample;

    // Guarantee exportBackup() NEVER contains the user's API key
    const origExportBackup = basePlatform.exportBackup;
    basePlatform.exportBackup = async () => {
      const bundle = await origExportBackup();
      if (bundle && bundle.entries) {
        const cleanEntries = {};
        for (const k of Object.keys(bundle.entries)) {
          if (/api[-_]?key|byok[-_]?key/i.test(k)) continue;
          cleanEntries[k] = bundle.entries[k];
        }
        bundle.entries = cleanEntries;
      }
      bundle.provider = "gemini-byok";
      return bundle;
    };

    // Override init() so no /sw.js registration happens, and wire #byokKeyBlock in DOM
    basePlatform.init = async () => {
      await byokSample.limits();
      wireByokUi();
      return basePlatform;
    };

    // ---------- Settings UI wiring for the ONE BYOK block (#byokKeyBlock) ----------
    let _wired = false;
    function wireByokUi() {
      if (_wired || typeof document === "undefined") return;
      const block = document.getElementById("byokKeyBlock");
      if (!block) return;
      _wired = true;

      const isVi = () => {
        const sel = document.getElementById("uiLang");
        return sel ? sel.value === "vi" : document.documentElement.lang === "vi";
      };
      const fmtUsd = (v) => "$" + Number(v || 0).toFixed(2);

      // If Canvas injected apiKey itself, use it and skip the key box!
      if (getCanvasInjectedKey()) {
        block.hidden = true;
        return;
      }
      block.hidden = false;

      const inp = document.getElementById("byokKeyInput");
      const saveBtn = document.getElementById("byokSaveBtn");
      const forgetBtn = document.getElementById("byokForgetBtn");
      const maskEl = document.getElementById("byokKeyMask");
      const limitUsd = document.getElementById("byokLimitUsd");
      const limitCalls = document.getElementById("byokLimitCalls");
      const limitTokens = document.getElementById("byokLimitTokens");
      const spendEl = document.getElementById("byokSpendStatus");
      const alertEl = document.getElementById("byokKeyAlert");

      function syncByokLabels() {
        const vi = isVi();
        const title = document.getElementById("byokTitle");
        const keyLbl = document.getElementById("byokKeyLbl");
        const limLbl = document.getElementById("byokLimitLbl");
        const noteEl = document.getElementById("byokPrivacyNote");
        if (title) title.textContent = vi ? "Gemini API key của bạn" : "Your Gemini API key";
        if (keyLbl) keyLbl.textContent = vi ? "API key" : "API key";
        if (inp) inp.placeholder = vi ? "Dán Gemini API key (AIza…)…" : "Paste your Gemini API key (AIza…)…";
        if (saveBtn) saveBtn.textContent = vi ? "Lưu" : "Save";
        if (forgetBtn) forgetBtn.textContent = vi ? "Quên key của tôi" : "Forget my key";
        if (limLbl) limLbl.textContent = vi ? "Giới hạn hằng ngày (USD / lượt / token)" : "Daily limit (USD / calls / tokens)";
        if (limitCalls) limitCalls.placeholder = vi ? "lượt" : "calls";
        if (limitTokens) limitTokens.placeholder = vi ? "token" : "tokens";
        if (noteEl) {
          noteEl.innerHTML = vi
            ? 'Key này là của bạn, chỉ lưu trên thiết bị này, và ai có key đều có thể dùng hạn mức của bạn. Ở gói miễn phí, Google có thể dùng câu hỏi của bạn để cải thiện sản phẩm. Hãy đặt ngân sách trong <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Google AI Studio</a>.'
            : 'This key is yours, stays only on this device, and anyone with it can use your quota. On the free tier, Google may use your prompts to improve its products. Set a budget in <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Google AI Studio</a>.';
        }
        // Keep exact Claude->Gemini parity for setAccountHint & webStatus in VI too
        const accHint = document.querySelector('[data-i18n="setAccountHint"]');
        if (accHint && vi) {
          accHint.textContent = "Chạy bằng chính tài khoản Gemini của bạn. Nếu gói của bạn không có mô hình đã chọn, mô hình gần nhất sẽ trả lời và trang sẽ báo cho bạn biết. Một lượt giải mất vài phút vì mọi lời giải đều được kiểm chứng và mọi định lý đều được xây dựng từng bước.";
        }
        renderByokState();
      }

      function renderByokState() {
        const vi = isVi();
        const k = readStoredKey();
        if (maskEl) {
          maskEl.textContent = k
            ? (vi ? "Đã lưu: " : "Saved: ") + maskApiKey(k)
            : (vi ? "Chưa lưu key." : "No key saved.");
        }
        if (forgetBtn) forgetBtn.hidden = !k;
        const b = readBudget();
        const s = readSpend();
        if (limitUsd && document.activeElement !== limitUsd) limitUsd.value = String(b.costCapUsd);
        if (limitCalls && document.activeElement !== limitCalls) limitCalls.value = b.callsCap ? String(b.callsCap) : "";
        if (limitTokens && document.activeElement !== limitTokens) limitTokens.value = b.tokensCap ? String(b.tokensCap) : "";
        if (spendEl) {
          spendEl.textContent = (vi ? "Hôm nay đã dùng: " : "Used today: ") +
            fmtUsd(s.costUsd) + (b.costCapUsd > 0 ? "/" + fmtUsd(b.costCapUsd) : "") +
            " · " + s.calls + (b.callsCap > 0 ? "/" + b.callsCap : "") + (vi ? " lượt" : " calls") +
            " · " + s.tokens + (b.tokensCap > 0 ? "/" + b.tokensCap : "") + " tokens";
        }
      }

      function showAlert(info) {
        if (!info) return;
        const vi = isVi();
        let html = "", plain = "";
        if (info.kind === "missing_key" || info.kind === "invalid_key") {
          const prefix = info.kind === "invalid_key"
            ? (vi ? "API key không hợp lệ hoặc bị từ chối (" + info.status + "). " : "Your Gemini API key was rejected (" + info.status + "). ")
            : "";
          plain = prefix + (vi ? "Hãy nhập API key của bạn trong Cài đặt (aistudio.google.com/apikey)." : "Add your own key in Settings (aistudio.google.com/apikey).");
          html = prefix + (vi
            ? 'Hãy nhập API key của bạn trong Cài đặt — lấy tại <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">aistudio.google.com/apikey</a>.'
            : 'Add your own key in Settings — get one at <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">aistudio.google.com/apikey</a>.');
          // Open Settings and focus the key input so the user lands directly on the block
          const settings = document.getElementById("settings");
          const stBtn = document.getElementById("settingsToggle");
          if (settings && settings.hidden && stBtn) stBtn.click();
          if (inp) setTimeout(() => { try { inp.focus(); } catch (e) {} }, 50);
        } else if (info.kind === "daily_limit") {
          plain = vi
            ? "Đã đạt giới hạn chi tiêu hằng ngày (" + fmtUsd(info.spend.costUsd) + "/" + fmtUsd(info.budget.costCapUsd) + "). Bạn có thể đổi giới hạn trong Cài đặt hoặc chờ sang ngày mai."
            : "Daily spending limit reached (" + fmtUsd(info.spend.costUsd) + "/" + fmtUsd(info.budget.costCapUsd) + "). Raise your limit in Settings or wait until tomorrow.";
          html = plain;
        }
        if (alertEl && html) {
          alertEl.innerHTML = html;
          alertEl.hidden = false;
        }
        // Surface in top #storeAlert and status line too (never containing any key)
        const topAlert = document.getElementById("storeAlert");
        if (topAlert && html) {
          const sp = topAlert.querySelector("span");
          if (sp) sp.innerHTML = html;
          topAlert.hidden = false;
        }
        const statusEl = document.getElementById("status");
        const runStatusEl = document.getElementById("runStatus");
        if (plain) {
          setTimeout(() => {
            if (statusEl) { statusEl.textContent = plain; statusEl.classList.add("error"); }
            if (runStatusEl) { runStatusEl.textContent = plain; runStatusEl.classList.add("error"); }
          }, 30);
        }
      }

      uiListeners.push((info) => {
        renderByokState();
        if (info) showAlert(info);
      });

      const persistBudgetInputs = () => {
        const usd = limitUsd ? parseFloat(limitUsd.value) : 1.0;
        const calls = limitCalls ? parseInt(limitCalls.value, 10) : 0;
        const toks = limitTokens ? parseInt(limitTokens.value, 10) : 0;
        writeBudget({
          costCapUsd: isFinite(usd) && usd >= 0 ? usd : 1.0,
          callsCap: isFinite(calls) && calls >= 0 ? calls : 0,
          tokensCap: isFinite(toks) && toks >= 0 ? toks : 0
        });
        renderByokState();
      };

      if (saveBtn) {
        saveBtn.addEventListener("click", async () => {
          const val = inp ? inp.value.trim() : "";
          if (val) setStoredKey(val);
          if (inp) inp.value = "";
          persistBudgetInputs();
          if (alertEl) { alertEl.hidden = true; alertEl.textContent = ""; }
          const topAlert = document.getElementById("storeAlert");
          if (topAlert) topAlert.hidden = true;
          renderByokState();
          // Refresh live models from Google with the newly saved key
          try {
            const k = getActiveKey();
            if (k) {
              await refreshLiveModels(k);
              // Rebuild platform.models and #modelSel options if live models arrived
              if (liveState.availableModels.length) {
                const bestName = (liveState.strongest && liveState.strongest.name) || liveState.roles.best.name || liveState.roles.best.id;
                const notice = liveState.strongest && liveState.strongest.notice ? liveState.strongest.notice : "";
                const baseEn = "Automatically uses the strongest live Gemini model (" + bestName + "). Recommended for hard problems and Deep mode.";
                const baseVi = "Tự động dùng mô hình Gemini mạnh nhất hiện có (" + bestName + "). Khuyên dùng cho bài khó và chế độ Sâu.";
                const nextModels = [{
                  id: "strongest", role: "best", resolvedId: liveState.roles.best.id,
                  name: "Strongest available (" + bestName + ")",
                  nameVi: "Mạnh nhất hiện có (" + bestName + ")",
                  tier: "complex",
                  thinkingMode: liveState.roles.best.thinkingMode,
                  maxThinkingBudget: liveState.roles.best.maxThinkingBudget,
                  maxThinkingLevel: liveState.roles.best.maxThinkingLevel,
                  inputTokenLimit: liveState.roles.best.inputTokenLimit || 1048576,
                  note: notice ? (baseEn + " — " + notice) : baseEn,
                  noteVi: notice ? (baseVi + " — " + notice) : baseVi
                }].concat(liveState.availableModels.map((m) => Object.assign({}, m)));
                basePlatform.models.splice(0, basePlatform.models.length, ...nextModels);
                Object.assign(basePlatform.lightModel, { model: liveState.roles.default.id, modelTier: "default" });
                Object.assign(basePlatform.fastModels.solve, { model: liveState.roles.default.id, modelTier: "default", effort: "low" });
                Object.assign(basePlatform.fastModels.repair, { model: liveState.roles.default.id, modelTier: "default", effort: "low" });
                Object.assign(basePlatform.fastModels.intake, { model: liveState.roles.quick.id, modelTier: "quick" });
                const sel = document.getElementById("modelSel");
                if (sel) {
                  const prev = sel.value;
                  sel.innerHTML = "";
                  basePlatform.models.forEach((m) => {
                    const o = document.createElement("option");
                    o.value = m.id;
                    o.textContent = isVi() && m.nameVi ? m.nameVi : m.name;
                    sel.appendChild(o);
                  });
                  if (Array.from(sel.options).some((o) => o.value === prev)) sel.value = prev;
                  sel.dispatchEvent(new Event("change"));
                }
              }
            }
          } catch (e) {}
        });
      }

      if (forgetBtn) {
        forgetBtn.addEventListener("click", () => {
          forgetStoredKey();
          if (inp) inp.value = "";
          if (alertEl) { alertEl.hidden = true; alertEl.textContent = ""; }
          renderByokState();
        });
      }

      [limitUsd, limitCalls, limitTokens].forEach((elInput) => {
        if (elInput) elInput.addEventListener("change", persistBudgetInputs);
      });

      const uiLangSel = document.getElementById("uiLang");
      if (uiLangSel) {
        uiLangSel.addEventListener("change", () => {
          syncByokLabels();
          setTimeout(syncByokLabels, 0);
        });
      }

      syncByokLabels();
    }

    basePlatform.byok = {
      getMaskedKey: () => maskApiKey(getActiveKey()),
      hasKey: () => !!getActiveKey(),
      hasCanvasKey: () => !!getCanvasInjectedKey(),
      setKey: setStoredKey,
      forgetKey: forgetStoredKey,
      getBudget: readBudget,
      setBudget: writeBudget,
      getDailySpend: readSpend,
      resetDailySpend: () => writeSpend({ day: utcDayKey(), calls: 0, tokens: 0, costUsd: 0 }),
      scrubKey,
      maskApiKey
    };

    return basePlatform;
  }
