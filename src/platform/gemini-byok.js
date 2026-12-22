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
    const BYOK_LEARNT_STORAGE = "mpt-byok-models-today";   // what this key can't use today (never the key itself)

    const googleBase = ((cfg && cfg.googleApiBase) || DEFAULT_GOOGLE_BASE).replace(/\/+$/, "");
    const rawFetch = (cfg && typeof cfg.fetch === "function") ? cfg.fetch : ((u, o) => fetch(u, o));
    const kvStore = (cfg && cfg.keyStorage) || (typeof localStorage !== "undefined" ? localStorage : null);
    const nowFn = (cfg && typeof cfg.now === "function") ? cfg.now : () => Date.now();
    const canvasKeyFn = (cfg && typeof cfg.getCanvasKey === "function")
      ? cfg.getCanvasKey
      : () => (typeof window !== "undefined" && typeof window.__CANVAS_API_KEY === "string" ? window.__CANVAS_API_KEY : "");

    const modelsCfg = cfg || {};
    // Which models exist, how strong they are, which one answers and what a refusal means: gemini-models.js
    const catalog = GeminiModels.createCatalog(modelsCfg, { now: nowFn, sleep: cfg && cfg.sleep });
    let learntText = "";
    function saveLearnt() {
      const t = JSON.stringify(catalog.exportLearnt());
      if (!kvStore || t === learntText) return;
      learntText = t;
      try { kvStore.setItem(BYOK_LEARNT_STORAGE, t); } catch (e) {}
    }
    function forgetLearnt() {
      catalog.forgetLearnt(); learntText = "";
      if (kvStore) { try { kvStore.removeItem(BYOK_LEARNT_STORAGE); } catch (e) {} }
    }
    if (kvStore) { try { catalog.importLearnt(JSON.parse(kvStore.getItem(BYOK_LEARNT_STORAGE) || "null")); } catch (e) {} }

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
      forgetLearnt();   // a new key (or the same one, now with billing on) is asked afresh
    }

    function forgetStoredKey() {
      memKey = "";
      if (kvStore) {
        try { kvStore.removeItem(BYOK_KEY_STORAGE); } catch (e) {}
      }
      forgetLearnt();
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
        // a free key isn't billed, so it doesn't use up the student's own $ limit
        if (!catalog.isFreeKey()) s.costUsd = Math.round((s.costUsd + catalog.cost(modelId, pin, pout)) * 1e6) / 1e6;
      }
      writeSpend(s);
      notifyByokUi();
      return s;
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
      if (!key) return;
      try {
        const resp = await rawFetch(googleUrl("/v1beta/models?pageSize=200"), { method: "GET", headers: { "x-goog-api-key": key } });
        if (!resp.ok) return;
        const data = await resp.json();
        catalog.setLive(data && data.models);
      } catch (e) {}
    }
    function askGoogle(key, id, method, payload, signal) {
      return rawFetch(googleUrl("/v1beta/models/" + encodeURIComponent(id) + ":" + method), {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify(payload),
        signal
      });
    }
    function rejectedKey(status) {
      notifyByokUi({ kind: "invalid_key", status });
      return jsonResp(429, {
        code: "rate_limited", daily: true, byokReason: "invalid_key",
        message: "Your Gemini API key was rejected (" + status + "). Add a valid key in Settings (aistudio.google.com/apikey)."
      });
    }

    async function byokFetch(url, init) {
      const uStr = String(url || "");
      const opts = init || {};

      // 1. /api/models -> live models.list if key present, else configured defaults
      if (uStr.endsWith("/api/models")) {
        const key = getActiveKey();
        if (key && !catalog.state.checked) await refreshLiveModels(key);
        return jsonResp(200, {
          roles: catalog.state.roles,
          availableModels: catalog.offered(),
          strongest: catalog.state.strongest,
          freeKey: catalog.isFreeKey(),
          searchOff: catalog.searchOff(),
          pricingPerMillionUsd: modelsCfg.pricingPerMillionUsd || {},
          inputTokenLimit: catalog.state.inputTokenLimit,
          checked: catalog.state.checked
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

      // 2. /api/search -> Google Search grounding
      if (uStr.endsWith("/api/search")) {
        const found = await GeminiModels.runSearch(catalog, body, (id, payload) => askGoogle(key, id, "generateContent", payload, opts.signal), { scrub: scrubKey });
        saveLearnt();
        if (found.off) return jsonResp(200, { results: [], off: true });
        if (!found.results) {
          if (found.status === 401 || found.status === 403) return rejectedKey(found.status);
          let errObj; try { errObj = JSON.parse(found.errText); } catch (e) { errObj = { message: found.errText }; }
          return jsonResp(found.status, errObj);
        }
        recordSpend(found.data && found.data.usageMetadata, found.modelId);
        return jsonResp(200, { results: found.results });
      }

      // 3. /api/generate and /api/stream -> generateContent / streamGenerateContent
      const isStream = uStr.endsWith("/api/stream");
      const meta = { maxThinking: !!body.maxThinking, deepMainSolve: !!body.deepMainSolve };
      const base = { contents: body.contents || [] };
      if (Array.isArray(body.tools) && body.tools.length) base.tools = body.tools;
      if (body.systemInstruction) base.systemInstruction = body.systemInstruction;
      if (body.generationConfig) base.generationConfig = body.generationConfig;
      const A = await catalog.run(catalog.resolve(body.model) || catalog.resolve("strongest"),
        (id, spec, role) => askGoogle(key, id, isStream ? "streamGenerateContent?alt=sse" : "generateContent", catalog.adaptPayload(base, spec, role, meta, { stream: isStream }), opts.signal),
        { signal: opts.signal, scrub: scrubKey });
      saveLearnt();
      const up = A.resp, activeModel = A.modelId;
      if (!up.ok) {
        if (up.status === 401 || up.status === 403) return rejectedKey(up.status);
        let errObj; try { errObj = JSON.parse(A.errText); } catch (e) { errObj = { message: A.errText }; }
        if (A.exhausted) Object.assign(errObj, { code: "model_quota", daily: true, why: A.exhausted, model: activeModel });
        else if (A.busy) Object.assign(errObj, { code: "transient_429", daily: false });
        else if (up.status === 400 && /api key not valid|API_KEY_INVALID/i.test(A.errText || "")) return rejectedKey(up.status);
        return jsonResp(up.status, errObj);
      }
      const how = { "X-Gemini-Model-Used": activeModel };
      if (A.why) Object.assign(how, { "X-Gemini-Model-Fallback": activeModel, "X-Gemini-Fallback-From": A.from, "X-Gemini-Fallback-Reason": A.why });

      if (!isStream) {
        const cleanText = scrubKey(await up.text());
        let parsed = {}; try { parsed = JSON.parse(cleanText); } catch (e) {}
        recordSpend(parsed && parsed.usageMetadata, activeModel);
        return new Response(cleanText, { status: 200, headers: Object.assign({ "Content-Type": "application/json; charset=utf-8" }, how) });
      }

      // Stream SSE through while scrubbing any accidental key echo and recording usageMetadata
      const hdrs = Object.assign({ "Content-Type": "text/event-stream; charset=utf-8" }, how);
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
          topAlert.removeAttribute("style");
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
          // Ask Google again which models this key has; the menu follows (onModelsChange)
          try { if (getActiveKey()) await basePlatform.refreshModels(); } catch (e) {}
        });
      }

      if (forgetBtn) {
        forgetBtn.addEventListener("click", () => {
          forgetStoredKey();
          basePlatform.refreshModels().catch(() => {});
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
