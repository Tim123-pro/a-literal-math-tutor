  // ---------- Gemini API (Route B) platform adapter (Job 19) ----------
  function createPlatform(cfg) {
    const MAX_TOOL_ROUNDS = 7;
    const TOOL_RESULT_CAP = 2400;
    const BLOCK_REASONS = new Set(["SAFETY", "RECITATION", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "IMAGE_SAFETY", "MALFORMED_FUNCTION_CALL"]);

    const baseRoles = (cfg && cfg.roles) || {};
    const roleMap = {
      best: Object.assign({ id: "gemini-4-carbon", name: "Gemini 4 Carbon", tier: "complex", thinkingMode: "level", maxThinkingLevel: "high", inputTokenLimit: 1048576, note: "Careful reasoning. Recommended for hard problems and Deep mode.", noteVi: "Suy luận cẩn thận. Khuyên dùng cho bài khó và chế độ Sâu." }, baseRoles.best || {}),
      default: Object.assign({ id: "gemini-helium", name: "Gemini Helium", tier: "default", thinkingMode: "level", maxThinkingLevel: "xhigh", inputTokenLimit: 1048576, note: "Faster and balanced. Good for most school problems.", noteVi: "Nhanh và cân bằng. Phù hợp với đa số bài tập ở trường." }, baseRoles.default || {}),
      quick: Object.assign({ id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash-Lite", tier: "quick", thinkingMode: "level", maxThinkingLevel: "high", inputTokenLimit: 1048576, note: "Fastest and lowest cost for light helper steps.", noteVi: "Nhanh nhất và tiết kiệm nhất cho các bước nhẹ." }, baseRoles.quick || {})
    };
    let availableModels = [
      Object.assign({ role: "best" }, roleMap.best),
      Object.assign({ role: "default" }, roleMap.default),
      Object.assign({ role: "quick" }, roleMap.quick)
    ];
    let strongestInfo = { id: roleMap.best.id, name: roleMap.best.name, upgraded: false, notice: "", reason: "" };
    let pricingTable = Object.assign({}, (cfg && cfg.pricingPerMillionUsd) || {});
    const usageListeners = [];
    function notifyUsage() {
      for (const fn of usageListeners) {
        try { fn(); } catch (e) {}
      }
    }
    function estimateCostUsd(modelId, tin, tout) {
      return GeminiModels.costUsd(GeminiModels.priceAt(pricingTable, modelId, Date.now()), tin, tout);
    }
    // ---------- which model answered for which (told once a day), and today's locked models ----------
    const modelListeners = [], noticeListeners = [];
    const TOLD_KEY = "mpt-gemini-told";
    const nameOf = (id) => { const m = availableModels.find((x) => x.id === id) || ((cfg && cfg.strength) || []).find((x) => x.id === id); return (m && m.name) || GeminiModels.prettyModelName(id); };
    function resetsAt() {   // Google's daily quotas restart at midnight Pacific: say when that is on this device's clock
      const day = GeminiModels.pacificDay(Date.now());
      let t = Math.ceil(Date.now() / 3600000) * 3600000;
      for (let i = 0; i < 30 && GeminiModels.pacificDay(t) === day; i++) t += 3600000;
      const d = new Date(t);
      return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    }
    function modelNotice(why, from, to) {
      const a = nameOf(from), b = nameOf(to);
      if (why === "free") return { why, en: "This key is on Google's free tier, which doesn't include " + a + ", so " + b + " answered.", vi: "Key này thuộc gói miễn phí của Google, không dùng được " + a + ", nên " + b + " đã trả lời." };
      if (why === "day") return { why, en: "Today's free uses of " + a + " are used up, so " + b + " answered. They come back at " + resetsAt() + ".", vi: "Hôm nay đã hết lượt dùng " + a + ", nên " + b + " đã trả lời. Lượt mới có lại lúc " + resetsAt() + "." };
      return { why, en: a + " isn't available any more, so " + b + " answered.", vi: a + " không còn dùng được nữa, nên " + b + " đã trả lời." };
    }
    function tellOnce(key, notice) {
      const day = GeminiModels.pacificDay(Date.now());
      let told = null;
      try { told = JSON.parse(localStorage.getItem(TOLD_KEY) || "null"); } catch (e) {}
      if (!told || told.day !== day) told = platform.told && platform.told.day === day ? platform.told : { day, keys: [] };
      if (told.keys.includes(key)) return;
      told.keys.push(key); platform.told = told;
      try { localStorage.setItem(TOLD_KEY, JSON.stringify(told)); } catch (e) {}
      noticeListeners.forEach((fn) => { try { fn(notice); } catch (e) {} });
    }
    const thinkingBudgets = Object.assign({ low: 1024, medium: 4096, high: 8192, xhigh: 16384, max: 24576 }, (cfg && cfg.thinkingBudgets) || {});
    const thinkingLevels = Object.assign({ low: "low", medium: "medium", high: "high", xhigh: "xhigh", max: "xhigh" }, (cfg && cfg.thinkingLevels) || {});

    const apiBase = () => {
      if (cfg && typeof cfg.apiBase === "string") return cfg.apiBase.replace(/\/+$/, "");
      if (typeof window !== "undefined" && typeof window.__GEMINI_API_BASE === "string") return window.__GEMINI_API_BASE.replace(/\/+$/, "");
      return "";
    };

    function strongestEntry() {
      const bestName = (strongestInfo && strongestInfo.name) || roleMap.best.name || roleMap.best.id;
      const notice = strongestInfo && strongestInfo.notice ? strongestInfo.notice : "";
      const noticeEn = notice ? (strongestInfo.noticeEn || notice) : "";
      const baseEn = "Automatically uses the strongest live Gemini model (" + bestName + "). Recommended for hard problems and Deep mode.";
      const baseVi = "Tự động dùng mô hình Gemini mạnh nhất hiện có (" + bestName + "). Khuyên dùng cho bài khó và chế độ Sâu.";
      return {
        id: "strongest",
        role: "best",
        resolvedId: roleMap.best.id,
        name: "Strongest available (" + bestName + ")",
        nameVi: "Mạnh nhất hiện có (" + bestName + ")",
        tier: "complex",
        thinkingMode: roleMap.best.thinkingMode,
        maxThinkingBudget: roleMap.best.maxThinkingBudget,
        maxThinkingLevel: roleMap.best.maxThinkingLevel,
        supportsDeepThink: !!roleMap.best.supportsDeepThink,
        inputTokenLimit: roleMap.best.inputTokenLimit || 1048576,
        note: noticeEn ? (baseEn + " — " + noticeEn) : baseEn,
        noteVi: notice ? (baseVi + " — " + notice) : baseVi
      };
    }

    function allModels() {
      const out = [strongestEntry()];
      const seen = new Set(["strongest"]);
      const src = Array.isArray(availableModels) && availableModels.length ? availableModels : [roleMap.best, roleMap.default, roleMap.quick];
      src.forEach((m) => {
        if (!m || !m.id || seen.has(m.id)) return;
        seen.add(m.id);
        const x = Object.assign({}, m);
        if (m.locked && m.id !== roleMap.best.id) {
          const nm = roleMap.best.name;
          x.note = m.locked === "free" ? "Needs a paid key. With this key, " + nm + " answers instead." : "Today's free uses are used up (new ones at " + resetsAt() + "). Until then, " + nm + " answers instead.";
          x.noteVi = m.locked === "free" ? "Cần key trả phí. Với key này, " + nm + " sẽ trả lời thay." : "Hôm nay đã hết lượt miễn phí (có lại lúc " + resetsAt() + "). Từ giờ tới đó, " + nm + " sẽ trả lời thay.";
        }
        out.push(x);
      });
      return out;
    }

    function resolveModel(opts) {
      const o = opts || {};
      const list = allModels();
      if (o.model === "strongest" || o.model === "best") {
        return Object.assign({}, roleMap.best, { requestModel: "strongest" });
      }
      if (o.model) {
        const hit = list.find((m) => m.id === o.model || m.role === o.model);
        if (hit) {
          if (hit.id === "strongest") return Object.assign({}, roleMap.best, { requestModel: "strongest" });
          return Object.assign({}, hit, { requestModel: hit.id });
        }
        // Unknown explicit id: Gemini 3 and newer take a thinking level, 2.5 a budget
        const mode = GeminiModels.parseModelId(o.model).thinkingMode;
        return { id: o.model, requestModel: o.model, name: o.model, tier: o.modelTier || "default", thinkingMode: mode, maxThinkingBudget: mode === "budget" ? 24576 : undefined, maxThinkingLevel: mode === "level" ? "high" : undefined, inputTokenLimit: 1048576 };
      }
      if (o.modelTier === "quick") return Object.assign({}, roleMap.quick, { requestModel: roleMap.quick.id });
      if (o.modelTier === "default") return Object.assign({}, roleMap.default, { requestModel: roleMap.default.id });
      return Object.assign({}, roleMap.best, { requestModel: "strongest" });
    }

    function buildThinkingConfig(modelSpec, effort, opts) {
      const wantMax = String(effort || "").toLowerCase() === "max" || !!(opts && (opts.__deep || opts.__deepMain));
      if (!effort && !wantMax) return undefined;
      const e = String(effort || "high").toLowerCase();
      if (modelSpec.thinkingMode === "level") {
        const maxLv = modelSpec.maxThinkingLevel || "high";
        const lv = wantMax ? maxLv : (thinkingLevels[e] || "medium");
        // Never exceed the model's own maximum level
        const ord = ["minimal", "low", "medium", "high", "xhigh"];
        const effLv = (ord.indexOf(lv) > ord.indexOf(maxLv) && ord.indexOf(maxLv) >= 0) ? maxLv : lv;
        return { thinkingLevel: effLv, includeThoughts: false };
      }
      const maxB = modelSpec.maxThinkingBudget || thinkingBudgets.max || 24576;
      const budget = wantMax ? maxB : thinkingBudgets[e];
      return budget != null ? { thinkingBudget: Math.min(budget, maxB), includeThoughts: false } : undefined;
    }

    // Sanitize JSON Schema for Gemini functionDeclarations
    function sanitizeSchema(s) {
      if (!s || typeof s !== "object") return { type: "OBJECT", properties: {} };
      const out = {};
      if (s.type) out.type = String(s.type).toUpperCase();
      if (s.nullable === true) out.nullable = true;
      if (s.description) out.description = String(s.description);
      if (Array.isArray(s.enum)) out.enum = s.enum.slice();
      if (s.properties && typeof s.properties === "object") {
        out.properties = {};
        Object.keys(s.properties).forEach((k) => { out.properties[k] = sanitizeSchema(s.properties[k]); });
      }
      if (Array.isArray(s.required) && s.required.length) out.required = s.required.slice();
      if (s.items && typeof s.items === "object") out.items = sanitizeSchema(s.items);
      return out;
    }

    async function toInlineImagePart(img) {
      if (!img) return null;
      if (typeof img === "string") {
        const m = img.match(/^data:([^;]+);base64,(.+)$/i);
        if (m) return { inlineData: { mimeType: m[1], data: m[2] } };
        return { inlineData: { mimeType: "image/png", data: img } };
      }
      if (typeof Blob !== "undefined" && img instanceof Blob) {
        const buf = await img.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let bin = "";
        for (let i = 0; i < bytes.length; i += 8192) {
          bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
        }
        return { inlineData: { mimeType: img.type || "image/png", data: btoa(bin) } };
      }
      if (typeof img === "object" && img.data) {
        return { inlineData: { mimeType: img.mimeType || img.mediaType || "image/png", data: String(img.data) } };
      }
      return null;
    }

    async function buildContents(input, images) {
      const contents = [];
      if (Array.isArray(input)) {
        for (let i = 0; i < input.length; i++) {
          const msg = input[i];
          if (!msg) continue;
          const role = msg.role === "assistant" || msg.role === "model" ? "model" : "user";
          const parts = [];
          if (typeof msg.content === "string") parts.push({ text: msg.content });
          else if (Array.isArray(msg.content)) {
            for (const p of msg.content) {
              if (typeof p === "string") parts.push({ text: p });
              else if (p && p.type === "text") parts.push({ text: String(p.text || "") });
              else if (p && (p.inlineData || p.data)) {
                const ip = p.inlineData ? p : await toInlineImagePart(p);
                if (ip) parts.push(ip);
              }
            }
          }
          if (parts.length) contents.push({ role, parts });
        }
      } else {
        contents.push({ role: "user", parts: [{ text: String(input == null ? "" : input) }] });
      }
      if (Array.isArray(images) && images.length) {
        const lastUser = [...contents].reverse().find((c) => c.role === "user") || contents[contents.length - 1];
        for (const img of images) {
          const ip = await toInlineImagePart(img);
          if (ip && lastUser) lastUser.parts.push(ip);
        }
      }
      return contents;
    }

    function extractCandidateInfo(data) {
      if (data && data.promptFeedback && data.promptFeedback.blockReason) {
        return { blocked: true, reason: data.promptFeedback.blockReason, text: "", calls: [], parts: [] };
      }
      const cand = data && Array.isArray(data.candidates) && data.candidates[0];
      if (!cand) return { blocked: false, reason: "no_candidates", text: "", calls: [], parts: [] };
      const finish = cand.finishReason || "";
      const rawParts = (cand.content && Array.isArray(cand.content.parts)) ? cand.content.parts : [];
      let text = "";
      const calls = [];
      for (const p of rawParts) {
        if (!p) continue;
        // Thought parts are NEVER concatenated into text
        if (p.thought === true) continue;
        if (typeof p.text === "string") text += p.text;
        if (p.functionCall && p.functionCall.name) calls.push(p.functionCall);
      }
      const blocked = BLOCK_REASONS.has(finish) && !text.trim() && !calls.length;
      return { blocked, reason: finish, text, calls, parts: rawParts };
    }

    function mapHttpError(status, body) {
      const msg = (body && (body.error && (body.error.message || body.error) || body.message)) || ("HTTP " + status);
      const codeStr = String((body && (body.code || (body.error && body.error.status))) || "");
      if (codeStr === "offline" || (status === 503 && /offline|cần mạng/i.test(String(msg)))) {
        return Object.assign(new Error(String(msg)), { code: "offline" });
      }
      if (status === 413 || /prompt.*too.*large|too many tokens|exceeds.*token/i.test(String(msg))) {
        return Object.assign(new Error(String(msg)), { code: "prompt_too_large" });
      }
      if (status === 429 && body && body.code === "model_quota") {
        const free = body.why === "free";
        noticeListeners.forEach((fn) => { try { fn(free
          ? { why: "stop", en: "This key's plan doesn't include any model that can solve this. Use a key with billing turned on.", vi: "Gói của key này không có mô hình nào giải được bài. Hãy dùng key đã bật thanh toán." }
          : { why: "stop", en: "Today's free uses of every solving model are used up. They come back at " + resetsAt() + ".", vi: "Hôm nay đã hết lượt miễn phí của mọi mô hình giải bài. Lượt mới có lại lúc " + resetsAt() + "." }); } catch (e) {} });
        return Object.assign(new Error(String(msg)), { code: "rate_limited", retryable: false });
      }
      if (status === 429) {
        const isDaily = !(body && body.daily === false) && body && (body.daily === true || body.code === "daily_cap" || body.code === "rate_limited") ||
          (!(body && body.daily === false) && !/per minute/i.test(String(msg)) && /daily|per day|quota.*exceeded|daily_cap/i.test(String(msg) + " " + codeStr));
        return Object.assign(new Error(String(msg)), {
          code: isDaily ? "rate_limited" : "transient_429",
          retryable: !isDaily
        });
      }
      if (status === 400 && /image|mime/i.test(String(msg))) {
        return Object.assign(new Error(String(msg)), { code: "image_rejected" });
      }
      if (status === 401 || status === 403) {
        return Object.assign(new Error(String(msg)), { code: "not_granted" });
      }
      return Object.assign(new Error(String(msg)), { code: "server_error", status });
    }

    function addUsage(acc, meta) {
      if (!meta || typeof meta !== "object") return;
      const pin = Number(meta.promptTokenCount || 0);
      const cout = Number(meta.candidatesTokenCount || 0);
      const th = Number(meta.thoughtsTokenCount || 0);
      acc.input_tokens += pin;
      acc.output_tokens += cout + th;
      acc.thoughts_tokens += th;
    }

    function isBrowserOffline() {
      return typeof navigator !== "undefined" && navigator.onLine === false;
    }

    async function callOnce(endpoint, body, signal, onChunk) {
      if (isBrowserOffline()) {
        throw Object.assign(new Error("Offline"), { code: "offline" });
      }
      let resp;
      try {
        resp = await fetch(apiBase() + endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal
        });
      } catch (e) {
        if ((signal && signal.aborted) || (e && e.name === "AbortError")) {
          throw Object.assign(new Error("Request aborted"), { code: "cancelled" });
        }
        if (isBrowserOffline()) {
          throw Object.assign(new Error("Offline"), { code: "offline" });
        }
        throw Object.assign(new Error(String((e && e.message) || e)), { code: "network_error" });
      }

      if (!resp.ok) {
        let errBody = null;
        try { errBody = await resp.json(); } catch (e) { try { errBody = { message: await resp.text() }; } catch (e2) {} }
        throw mapHttpError(resp.status, errBody);
      }

      const modelUsed = resp.headers && typeof resp.headers.get === "function" ? (resp.headers.get("x-gemini-model-used") || null) : null;
      const callCostHdr = resp.headers && typeof resp.headers.get === "function" ? resp.headers.get("x-gemini-call-cost-usd") : null;
      const quotaHdr = resp.headers && typeof resp.headers.get === "function" ? resp.headers.get("x-gemini-quota") : null;
      if (modelUsed) platform.lastModelUsed = modelUsed;
      const hdr = (k) => (resp.headers && typeof resp.headers.get === "function" ? resp.headers.get(k) : null);
      const why = hdr("x-gemini-fallback-reason");
      if (why && modelUsed) {
        const from = hdr("x-gemini-fallback-from") || "";
        tellOnce(why + ":" + (why === "free" ? "" : from), modelNotice(why, from, modelUsed));
        refreshModels().catch(() => {});   // the menu shows which models this key can't use today
      }
      if (quotaHdr) {
        try { platform.lastQuota = JSON.parse(quotaHdr); } catch (e) {}
      }
      const callCostUsd = callCostHdr != null && isFinite(Number(callCostHdr)) ? Number(callCostHdr) : null;

      if (!onChunk) {
        const data = await resp.json();
        return { info: extractCandidateInfo(data), usageMetadata: data && data.usageMetadata, raw: data, modelUsed, callCostUsd };
      }

      // Parse Server-Sent Events stream (`data: {...}\n\n`)
      const reader = resp.body && resp.body.getReader ? resp.body.getReader() : null;
      if (!reader) {
        const data = await resp.json();
        const info = extractCandidateInfo(data);
        if (info.text) onChunk(info.text);
        return { info, usageMetadata: data && data.usageMetadata, raw: data, modelUsed, callCostUsd };
      }

      const dec = new TextDecoder();
      let buf = "", fullText = "", blocked = false, reason = "", lastUsage = null;
      const calls = [], rawParts = [];

      const handleLine = (line) => {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith("data:")) return;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === "[DONE]") return;
        let obj;
        try { obj = JSON.parse(payload); } catch (e) { return; }
        if (obj.error) throw mapHttpError(obj.status || 500, obj);
        if (obj.usageMetadata) lastUsage = obj.usageMetadata;
        const chunkInfo = extractCandidateInfo(obj);
        if (chunkInfo.blocked) { blocked = true; reason = chunkInfo.reason; }
        if (chunkInfo.reason) reason = chunkInfo.reason;
        if (chunkInfo.parts.length) chunkInfo.parts.forEach((p) => rawParts.push(p));
        if (chunkInfo.calls.length) chunkInfo.calls.forEach((c) => calls.push(c));
        if (chunkInfo.text) {
          fullText += chunkInfo.text;
          onChunk(fullText);
        }
      };

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const lines = buf.split(/\r?\n/);
          buf = lines.pop() || "";
          for (const ln of lines) handleLine(ln);
        }
        buf += dec.decode();
        if (buf.trim()) buf.split(/\r?\n/).forEach(handleLine);
      } catch (e) {
        if ((signal && signal.aborted) || (e && e.name === "AbortError")) {
          throw Object.assign(new Error("Request aborted"), { code: "cancelled" });
        }
        throw e;
      }

      return {
        info: { blocked, reason, text: fullText, calls, parts: rawParts },
        usageMetadata: lastUsage,
        modelUsed,
        callCostUsd
      };
    }

    function clipToolOutput(val) {
      const s = JSON.stringify(val);
      if (s.length <= TOOL_RESULT_CAP) return typeof val === "object" && val !== null && !Array.isArray(val) ? val : { result: val };
      return { truncated: true, json: s.slice(0, TOOL_RESULT_CAP - 60) };
    }

    async function sampleFn(input, opts) {
      const o = opts || {};
      if (o.signal && o.signal.aborted) throw Object.assign(new Error("Request aborted"), { code: "cancelled" });

      const modelSpec = resolveModel(o);
      const contents = await buildContents(input, o.images);
      const wantMaxThinking = String(o.effort || "").toLowerCase() === "max" || !!(o.__deep || o.__deepMain);
      const thinkingConfig = buildThinkingConfig(modelSpec, o.effort, o);
      const generationConfig = {};
      if (thinkingConfig) generationConfig.thinkingConfig = thinkingConfig;

      const toolList = Array.isArray(o.tools) && o.tools.length ? o.tools : null;
      const toolMap = new Map();
      const toolsPayload = toolList ? [{
        functionDeclarations: toolList.map((t) => {
          toolMap.set(t.name, t);
          return {
            name: t.name,
            description: String(t.description || ""),
            parameters: sanitizeSchema(t.inputSchema || t.parameters)
          };
        })
      }] : undefined;

      // Structured output via Gemini responseSchema (when no function-calling tools are attached)
      let schemaTag = null;
      if (o.schema && !toolsPayload) {
        const schemaObj = (o.schema && o.schema.schema && typeof o.schema.schema === "object") ? o.schema.schema : o.schema;
        schemaTag = (o.schema && typeof o.schema.tag === "string") ? o.schema.tag : null;
        if (schemaObj && typeof schemaObj === "object") {
          generationConfig.responseMimeType = "application/json";
          generationConfig.responseSchema = sanitizeSchema(schemaObj);
        }
      }

      const useStream = typeof o.onText === "function";
      const usageAcc = { input_tokens: 0, output_tokens: 0, thoughts_tokens: 0 };
      let combinedText = "";

      let lastModelUsed = modelSpec.id;
      let totalCostUsd = 0;
      for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
        if (o.signal && o.signal.aborted) throw Object.assign(new Error("Request aborted"), { code: "cancelled" });
        const body = {
          model: modelSpec.requestModel || modelSpec.id,
          contents,
          generationConfig
        };
        if (wantMaxThinking) body.maxThinking = true;
        if (o.__deepMain) body.deepMainSolve = true;
        if (toolsPayload && round < MAX_TOOL_ROUNDS) body.tools = toolsPayload;

        const prefix = combinedText;
        const onChunk = useStream ? (roundText) => { o.onText({ text: prefix + roundText }); } : null;
        const prevIn = usageAcc.input_tokens, prevOut = usageAcc.output_tokens;
        const { info, usageMetadata, modelUsed, callCostUsd } = await callOnce(useStream ? "/api/stream" : "/api/generate", body, o.signal, onChunk);
        if (modelUsed) lastModelUsed = modelUsed;
        addUsage(usageAcc, usageMetadata);
        const roundIn = usageAcc.input_tokens - prevIn;
        const roundOut = usageAcc.output_tokens - prevOut;
        const roundCost = callCostUsd != null ? callCostUsd : estimateCostUsd(lastModelUsed, roundIn, roundOut);
        totalCostUsd += roundCost;
        if (callCostUsd == null && platform.lastQuota) {
          // Locally decrement cached quota after SSE streams so the UI reflects spend immediately
          const q = platform.lastQuota;
          if (typeof q.callsUsed === "number") q.callsUsed += 1;
          if (typeof q.callsRemaining === "number") q.callsRemaining = Math.max(0, q.callsRemaining - 1);
          if (typeof q.tokensUsed === "number") q.tokensUsed += (roundIn + roundOut);
          if (typeof q.tokensRemaining === "number") q.tokensRemaining = Math.max(0, q.tokensRemaining - (roundIn + roundOut));
          if (typeof q.costUsedUsd === "number") q.costUsedUsd = Math.round((q.costUsedUsd + roundCost) * 1e6) / 1e6;
          if (typeof q.costRemainingUsd === "number") q.costRemainingUsd = Math.max(0, Math.round((q.costRemainingUsd - roundCost) * 1e6) / 1e6);
        }
        notifyUsage();

        if (info.blocked) {
          throw Object.assign(new Error("Gemini blocked response (" + info.reason + ")"), { code: "empty_completion", blocked: true, reason: info.reason });
        }

        if (info.text) combinedText += info.text;

        if (!info.calls.length || !toolList || round >= MAX_TOOL_ROUNDS) {
          if (!combinedText.trim()) {
            throw Object.assign(new Error("Gemini returned an empty response"), { code: "empty_completion", reason: info.reason || "empty" });
          }
          let finalText = combinedText;
          if (schemaTag) {
            const openRe = new RegExp("<" + schemaTag + ">", "i");
            if (!openRe.test(finalText)) {
              finalText = "<" + schemaTag + ">" + finalText.trim() + "</" + schemaTag + ">";
            }
          }
          return {
            text: finalText,
            usage: { input_tokens: usageAcc.input_tokens, output_tokens: usageAcc.output_tokens, cost_usd: totalCostUsd },
            model: lastModelUsed || modelSpec.id,
            // the model that answered; false when it isn't the one that was picked
            modelApplied: modelSpec.requestModel === "strongest" || lastModelUsed === modelSpec.id ? (lastModelUsed || modelSpec.id) : false
          };
        }

        // Execute all tool calls in this round IN PARALLEL
        contents.push({ role: "model", parts: info.parts });
        const toolResults = await Promise.all(info.calls.map(async (fc) => {
          const tool = toolMap.get(fc.name);
          if (!tool || typeof tool.execute !== "function") {
            return { functionResponse: { name: fc.name, response: { error: "Unknown tool: " + fc.name } } };
          }
          try {
            const out = await tool.execute(fc.args || {});
            return { functionResponse: { name: fc.name, response: clipToolOutput(out) } };
          } catch (e) {
            return { functionResponse: { name: fc.name, response: { error: String((e && e.message) || e).slice(0, 300) } } };
          }
        }));
        contents.push({ role: "user", parts: toolResults });
      }

      throw Object.assign(new Error("Tool call limit reached without final answer"), { code: "empty_completion" });
    }

    let _limitsCache = null;
    function takeModels(data) {
      if (!data) return;
      if (data.roles) ["best", "default", "quick"].forEach((r) => { if (data.roles[r]) Object.assign(roleMap[r], data.roles[r]); });
      strongestInfo = Object.assign({}, strongestInfo, data.strongest || { id: roleMap.best.id, name: roleMap.best.name });
      if (Array.isArray(data.availableModels) && data.availableModels.length) availableModels = data.availableModels.map((m) => Object.assign({}, m));
      else availableModels = ["best", "default", "quick"].map((r) => Object.assign({ role: r }, roleMap[r]));
      if (data.pricingPerMillionUsd && typeof data.pricingPerMillionUsd === "object") pricingTable = Object.assign({}, pricingTable, data.pricingPerMillionUsd);
      if (data.quota && typeof data.quota === "object") platform.lastQuota = data.quota;
      platform.freeKey = !!data.freeKey;
      platform.modelsChecked = !!data.checked;
      searchAdapter.off = !!data.searchOff;
      if (data.roles || data.availableModels) {
        platform.models.splice(0, platform.models.length, ...allModels());
        platform.defaultModel = "strongest";
        Object.assign(platform.lightModel, { model: roleMap.default.id, modelTier: "default" });
        Object.assign(platform.fastModels.solve, { model: roleMap.default.id, modelTier: "default", effort: "low" });
        Object.assign(platform.fastModels.repair, { model: roleMap.default.id, modelTier: "default", effort: "low" });
        Object.assign(platform.fastModels.intake, { model: roleMap.quick.id, modelTier: "quick" });
        modelListeners.forEach((fn) => { try { fn(); } catch (e) {} });
      }
      notifyUsage();
    }
    async function refreshModels() {
      const resp = await fetch(apiBase() + "/api/models");
      if (!resp || !resp.ok) return null;
      const data = await resp.json();
      takeModels(data);
      return data;
    }
    async function limitsFn() {
      if (_limitsCache) return _limitsCache;
      let maxInTokens = roleMap.best.inputTokenLimit || 1048576;
      try {
        const data = await refreshModels();
        if (data && Number(data.inputTokenLimit) > 0) maxInTokens = Number(data.inputTokenLimit);
      } catch (e) {}
      _limitsCache = {
        maxPromptBytes: Math.floor(maxInTokens * 3),
        inputTokenLimit: maxInTokens,
        images: { mediaTypes: ["image/jpeg", "image/png", "image/webp"] },
        tools: { maxCount: 20 },
        modelTiers: ["complex", "default", "quick"]
      };
      return _limitsCache;
    }
    sampleFn.limits = limitsFn;

    const searchAdapter = {
      available: true,
      async status() {
        return { ready: true, key: "webStatusReady", err: false };
      },
      async call(input, opts) {
        const signal = opts && opts.signal;
        if (isBrowserOffline()) throw { code: "offline" };
        if (searchAdapter.off) throw { code: "search_not_free" };
        let resp;
        try {
          resp = await fetch(apiBase() + "/api/search", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              objective: input && input.objective || "",
              queries: (input && input.search_queries) || []
            }),
            signal
          });
        } catch (e) {
          if ((signal && signal.aborted) || (e && e.name === "AbortError")) throw { code: "cancelled" };
          if (isBrowserOffline()) throw { code: "offline" };
          throw e;
        }
        if (!resp.ok) throw mapHttpError(resp.status, await resp.json().catch(() => ({})));
        const data = await resp.json();
        if (data && data.off) { searchAdapter.off = true; throw { code: "search_not_free" }; }
        const list = Array.isArray(data && data.results) ? data.results : [];
        return {
          payload: {
            results: list.map((r) => ({
              title: r.title || r.url || "",
              url: r.url || "",
              excerpts: [r.snippet || r.text || ""]
            }))
          }
        };
      }
    };

    const downloadAdapter = {
      async save({ filename, data }) {
        if (typeof document === "undefined" || typeof URL === "undefined") return;
        const blob = data instanceof Blob ? data : new Blob([data]);
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = filename || "download";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }
    };

    // IndexedDB storage behind the exact Store db/user contract (250 KB per-record cap + trusted backup/restore)
    const IDB_NAME = "mpt-gemini-v1";
    const IDB_STORE = "docs";
    const MAX_REC_BYTES = 250000;
    const BACKUP_META_KEY = "mpt-gemini-backup-meta";
    const REMINDER_WRITES = 20;
    const REMINDER_DAYS_MS = 14 * 86400000;
    const nowFn = (cfg && typeof cfg.now === "function") ? cfg.now : () => Date.now();
    const changeListeners = [];
    let _idbP = null;

    function isQuotaErr(e) {
      if (!e) return false;
      const name = String(e.name || "");
      const msg = String(e.message || "");
      return e.code === "quota_exceeded" || e.code === 22 || name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED" || /quota/i.test(msg);
    }

    function normalizeIdbErr(e) {
      if (isQuotaErr(e)) {
        return Object.assign(new Error("Device storage quota exceeded"), { code: "quota_exceeded", cause: e });
      }
      return e || new Error("IndexedDB error");
    }

    function getMetaStore() {
      if (cfg && cfg.metaStorage) return cfg.metaStorage;
      try { return typeof localStorage !== "undefined" ? localStorage : null; } catch (e) { return null; }
    }

    function readBackupMeta() {
      const dflt = { lastBackupAt: null, writesSinceBackup: 0, firstWriteAt: null };
      const ms = getMetaStore();
      if (!ms) return dflt;
      try {
        const raw = ms.getItem(BACKUP_META_KEY);
        if (!raw) return dflt;
        const p = JSON.parse(raw);
        return {
          lastBackupAt: typeof p.lastBackupAt === "number" ? p.lastBackupAt : null,
          writesSinceBackup: Number(p.writesSinceBackup) || 0,
          firstWriteAt: typeof p.firstWriteAt === "number" ? p.firstWriteAt : null
        };
      } catch (e) { return dflt; }
    }

    function writeBackupMeta(m) {
      const ms = getMetaStore();
      if (!ms) return;
      try { ms.setItem(BACKUP_META_KEY, JSON.stringify(m)); } catch (e) {}
    }

    function notifyStorageChange() {
      for (const fn of changeListeners) {
        try { fn(); } catch (e) {}
      }
    }

    function recordStorageWrite() {
      const m = readBackupMeta();
      m.writesSinceBackup = (Number(m.writesSinceBackup) || 0) + 1;
      if (!m.firstWriteAt) m.firstWriteAt = nowFn();
      writeBackupMeta(m);
      notifyStorageChange();
    }

    function markBackedUp() {
      const m = readBackupMeta();
      m.lastBackupAt = nowFn();
      m.writesSinceBackup = 0;
      writeBackupMeta(m);
      notifyStorageChange();
    }

    function backupReminderStatus() {
      const m = readBackupMeta();
      const t = nowFn();
      const ref = m.lastBackupAt || m.firstWriteAt;
      const daysSince = ref ? Math.floor(Math.max(0, t - ref) / 86400000) : 0;
      const overdueWrites = m.writesSinceBackup >= REMINDER_WRITES;
      const overdueDays = !!(ref && (t - ref) >= REMINDER_DAYS_MS && (m.writesSinceBackup > 0 || m.lastBackupAt != null));
      return {
        needed: overdueWrites || overdueDays,
        overdueWrites,
        overdueDays,
        writesSinceBackup: m.writesSinceBackup,
        lastBackupAt: m.lastBackupAt,
        daysSince
      };
    }

    function openIdb() {
      if (cfg && cfg.idb) return Promise.resolve(cfg.idb);
      if (typeof indexedDB === "undefined") return Promise.resolve(null);
      if (_idbP) return _idbP;
      _idbP = new Promise((resolve, reject) => {
        try {
          const req = indexedDB.open(IDB_NAME, 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        } catch (e) { resolve(null); }
      }).catch(() => null);
      return _idbP;
    }

    function idbTx(db, mode, fn) {
      return new Promise((resolve, reject) => {
        let done = false;
        const fail = (e) => { if (!done) { done = true; reject(normalizeIdbErr(e)); } };
        const ok = (v) => { if (!done) { done = true; resolve(v); } };
        let tx;
        try {
          tx = db.transaction(IDB_STORE, mode);
        } catch (e) { return fail(e); }
        const st = tx.objectStore(IDB_STORE);
        let val;
        try { val = fn(st); } catch (e) { return fail(e); }
        tx.onabort = () => fail(tx.error || (val && val.error) || new Error("Transaction aborted"));
        tx.onerror = () => fail(tx.error || (val && val.error));
        if (val && typeof val.onsuccess !== "undefined") {
          val.onsuccess = () => ok(val.result);
          val.onerror = () => fail(val.error || tx.error);
        } else {
          tx.oncomplete = () => ok(val);
        }
      });
    }

    function idbAllKeys(db) {
      return idbTx(db, "readonly", (st) => st.getAllKeys());
    }

    function makeIdbAdapter(idb) {
      function docRef(fullPath) {
        return {
          async get() {
            const v = await idbTx(idb, "readonly", (st) => st.get(fullPath));
            return v === undefined ? { exists: false, data: () => undefined } : { exists: true, data: () => v };
          },
          async set(obj) {
            const clean = JSON.parse(JSON.stringify(obj));
            const bytes = new TextEncoder().encode(JSON.stringify(clean)).length;
            if (bytes > MAX_REC_BYTES) throw Object.assign(new Error("Record exceeds 250 KB"), { code: "invalid_argument" });
            await idbTx(idb, "readwrite", (st) => st.put(clean, fullPath));
            recordStorageWrite();
          },
          async delete() {
            await idbTx(idb, "readwrite", (st) => st.delete(fullPath));
            notifyStorageChange();
          },
          collection(colName) {
            return colRef(fullPath + "/" + colName);
          }
        };
      }
      function colRef(prefix, opts) {
        const qOpts = opts || {};
        return {
          doc(id) { return docRef(prefix + "/" + String(id)); },
          orderBy(field, dir) { return colRef(prefix, Object.assign({}, qOpts, { orderBy: field, dir: dir || "asc" })); },
          limit(n) { return colRef(prefix, Object.assign({}, qOpts, { limit: Number(n) || 500 })); },
          async get() {
            const keys = (await idbAllKeys(idb)) || [];
            const p = prefix + "/";
            const matched = keys.filter((k) => typeof k === "string" && k.startsWith(p) && k.indexOf("/", p.length) === -1);
            const docs = [];
            for (const k of matched) {
              const v = await idbTx(idb, "readonly", (st) => st.get(k));
              if (v !== undefined) docs.push({ id: k.slice(p.length), _val: v, data: () => v });
            }
            if (qOpts.orderBy) {
              const f = qOpts.orderBy, mult = qOpts.dir === "desc" ? -1 : 1;
              docs.sort((a, b) => {
                const av = a._val && a._val[f] != null ? a._val[f] : 0;
                const bv = b._val && b._val[f] != null ? b._val[f] : 0;
                return av < bv ? -mult : av > bv ? mult : 0;
              });
            }
            const lim = qOpts.limit ? docs.slice(0, qOpts.limit) : docs;
            return { docs: lim.map((d) => ({ id: d.id, data: d.data })) };
          }
        };
      }
      return { doc: docRef };
    }

    function parseValidBackupEntries(bundle) {
      if (!bundle || bundle.kind !== "mpt-device-backup" || !bundle.entries || typeof bundle.entries !== "object" || Array.isArray(bundle.entries)) {
        throw new Error("Invalid backup file");
      }
      const valid = [];
      let skippedInvalid = 0;
      for (const k of Object.keys(bundle.entries)) {
        if (typeof k !== "string" || !k.startsWith("data/users/")) { skippedInvalid++; continue; }
        let clean;
        try { clean = JSON.parse(JSON.stringify(bundle.entries[k])); } catch (e) { skippedInvalid++; continue; }
        if (clean === undefined) { skippedInvalid++; continue; }
        if (new TextEncoder().encode(JSON.stringify(clean)).length > MAX_REC_BYTES) { skippedInvalid++; continue; }
        valid.push([k, clean]);
      }
      return { valid, skippedInvalid };
    }

    async function exportBackup() {
      const idb = await openIdb();
      const entries = {};
      if (idb) {
        const keys = (await idbAllKeys(idb)) || [];
        for (const k of keys) {
          const v = await idbTx(idb, "readonly", (st) => st.get(k));
          if (v !== undefined) entries[k] = v;
        }
      }
      markBackedUp();
      return {
        kind: "mpt-device-backup",
        version: 1,
        provider: "gemini-api",
        exportedAt: new Date(nowFn()).toISOString(),
        entries
      };
    }

    async function inspectBackup(bundle) {
      const { valid, skippedInvalid } = parseValidBackupEntries(bundle);
      const idb = await openIdb();
      if (!idb) throw new Error("IndexedDB unavailable");
      const existing = new Set((await idbAllKeys(idb)) || []);
      let overwriteCount = 0, newCount = 0;
      for (const [k] of valid) {
        if (existing.has(k)) overwriteCount++;
        else newCount++;
      }
      return {
        valid: true,
        exportedAt: typeof bundle.exportedAt === "string" ? bundle.exportedAt : null,
        total: valid.length,
        overwriteCount,
        newCount,
        skippedInvalid
      };
    }

    async function importBackup(bundle, opts) {
      const { valid } = parseValidBackupEntries(bundle);
      const mode = (opts && opts.mode) || "overwrite";
      const idb = await openIdb();
      if (!idb) throw new Error("IndexedDB unavailable");
      const existing = new Set((await idbAllKeys(idb)) || []);
      let overwritten = 0, added = 0, skippedExisting = 0;
      for (const [k, clean] of valid) {
        const has = existing.has(k);
        if (mode === "add_only" && has) {
          skippedExisting++;
          continue;
        }
        await idbTx(idb, "readwrite", (st) => st.put(clean, k));
        if (has) overwritten++;
        else { added++; existing.add(k); }
      }
      notifyStorageChange();
      return { count: overwritten + added, overwritten, added, skippedExisting };
    }

    async function storageStatus(opts) {
      const stApi = (cfg && cfg.navigatorStorage) || (typeof navigator !== "undefined" ? navigator.storage : null);
      let usage = null, quota = null, pct = null, persisted = null;
      if (stApi && typeof stApi.estimate === "function") {
        try {
          const est = await stApi.estimate();
          if (est && typeof est.usage === "number") usage = est.usage;
          if (est && typeof est.quota === "number" && est.quota > 0) quota = est.quota;
          if (usage != null && quota != null && quota > 0) pct = Math.min(100, Math.round((usage / quota) * 1000) / 10);
        } catch (e) {}
      }
      if (stApi) {
        try {
          if (typeof stApi.persisted === "function") persisted = !!(await stApi.persisted());
          if (!persisted && opts && opts.requestPersist && typeof stApi.persist === "function") {
            persisted = !!(await stApi.persist());
          }
        } catch (e) {}
      }
      return {
        usage,
        quota,
        pct,
        highUsage: pct != null && pct >= 80,
        persisted
      };
    }

    const platform = {
      name: "gemini-api",
      brand: "Gemini",
      models: allModels(),
      defaultModel: "strongest",
      lightModel: { model: roleMap.default.id, modelTier: "default" },
      fastModels: {
        solve: { model: roleMap.default.id, modelTier: "default", effort: "low" },
        repair: { model: roleMap.default.id, modelTier: "default", effort: "low" },
        intake: { model: roleMap.quick.id, modelTier: "quick" }
      },
      modelsChecked: false,
      freeKey: false,
      retired: (cfg && cfg.retired) || {},
      // "Save usage" sends the small jobs of these to the fast model
      isBigModel(id) {
        if (id === "strongest" || id === "best") return true;
        const m = availableModels.find((x) => x.id === id);
        return ((m && m.tier) || GeminiModels.parseModelId(id).tier) === "complex";
      },
      answeredBy(m, res) {
        const used = (res && res.model) || "";
        if (!m || m.id === "strongest") return "Answered by " + (used ? nameOf(used) : roleMap.best.name || "Gemini");
        if (used && used !== m.id && res.modelApplied === false) return m.name + " wasn't available, so " + nameOf(used) + " answered";
        return res && res.modelApplied !== false ? "Answered by " + m.name : m.name + " wasn't available, so the closest Gemini model answered";
      },
      refreshModels,
      onModelsChange(fn) { if (typeof fn === "function") modelListeners.push(fn); },
      onModelNotice(fn) { if (typeof fn === "function") noticeListeners.push(fn); },
      sample: sampleFn,
      db: null,
      user: null,
      search: searchAdapter,
      download: downloadAdapter,
      limits: limitsFn,
      exportBackup,
      inspectBackup,
      importBackup,
      storageStatus,
      backupReminderStatus,
      lastModelUsed: null,
      lastQuota: null,
      onUsageUpdate(fn) {
        if (typeof fn === "function") usageListeners.push(fn);
      },
      onStorageChange(fn) {
        if (typeof fn === "function") changeListeners.push(fn);
      },
      cachePrefix: "mpt-app-v",
      async initStorage() {
        if (!platform.db) {
          const idb = await openIdb();
          if (idb) {
            platform.db = makeIdbAdapter(idb);
            platform.user = {
              async id() { return "local-device"; },
              async can() { return true; }
            };
          }
        }
        return { db: platform.db, user: platform.user };
      },
      async init() {
        if (typeof navigator !== "undefined" && navigator.serviceWorker && typeof location !== "undefined" && /^https?:$/.test(location.protocol)) {
          try { navigator.serviceWorker.register("/sw.js").catch(() => {}); } catch (e) {}
        }
        await limitsFn();
        return platform;
      }
    };
    return platform;
  }
