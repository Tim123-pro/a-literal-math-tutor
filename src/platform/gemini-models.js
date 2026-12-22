  // ---------- Gemini models: ONE catalogue, shared by the Route B server and the own-key page ----------
  // gemini/server/server.js requires this file; tools/build.py embeds it in the Gemini builds (never in the Claude
  // build). It owns: which models exist and are offered, how strong they are, which one answers, what each accepts
  // (thinking levels, output limits), what a refusal from Google means, and which model answers instead.
  const GeminiModels = (function () {
    const LEVELS = ["minimal", "low", "medium", "high", "xhigh"];
    const NON_TEXT_RE = /(imagen|veo|video|image|tts|audio|live|embedding|aqa|robotics|computer-use|learnlm|gemma|transcribe|decision|banana|omni|genie|lyria)/i;
    // Gemini 4 names carry an element instead of pro/flash; newer ones carry no number at all ("gemini-helium").
    const ELEMENTS = { carbon: "complex", neon: "complex", helium: "default", hydrogen: "default", argon: "complex" };
    const FAMILY_ORDER = ["deep-think", "ultra", "carbon", "neon", "helium", "hydrogen", "pro", "flash", "flash-lite"];
    const DEFAULT_CAPS = {
      best: { maxOutputTokens: 65536, maxThinkingBudget: 24576, maxThinkingLevel: "xhigh" },
      default: { maxOutputTokens: 32768, maxThinkingBudget: 8192, maxThinkingLevel: "high" },
      quick: { maxOutputTokens: 16384, maxThinkingBudget: 2048, maxThinkingLevel: "low" }
    };
    const DEFAULT_BUDGETS = { low: 1024, medium: 4096, high: 8192, xhigh: 16384, max: 24576 };
    const ROLES = ["best", "default", "quick"];
    const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);

    function parseModelId(id) {
      const s = String(id || "").toLowerCase().trim();
      const vm = s.match(/^gemini-(\d+)(?:\.(\d+))?/);
      let major = vm ? Number(vm[1]) : 0;
      const minor = vm && vm[2] != null ? Number(vm[2]) : 0;
      const el = s.match(/(?:^|-)(carbon|neon|helium|hydrogen|argon)(?:-|$)/);
      let family = null;
      if (el) { family = el[1]; if (!vm) major = 4; }
      else if (/deep[-_]?think/.test(s)) family = "deep-think";
      else if (/\bultra\b|-ultra/.test(s)) family = "ultra";
      else if (/flash[-_]?lite/.test(s)) family = "flash-lite";
      else if (/\bflash\b|-flash/.test(s)) family = "flash";
      else if (/\bpro\b|-pro/.test(s)) family = "pro";
      const tier = el ? ELEMENTS[family] : family === "flash-lite" ? "quick" : family === "flash" ? "default" : "complex";
      return {
        major, minor, family, tier,
        isPreview: /(preview|exp)/.test(s),
        thinkingMode: major >= 3 ? "level" : "budget",
        role: tier === "quick" ? "quick" : tier === "default" ? "default" : "best"
      };
    }

    function prettyModelName(id, live) {
      if (live && live.displayName) return String(live.displayName);
      return String(id || "").split("-").map((w) => (w ? w[0].toUpperCase() + w.slice(1) : "")).join(" ").replace(/Flash Lite/g, "Flash-Lite");
    }

    function defaultNotes(tier) {
      if (tier === "complex") return { note: "Careful reasoning. Recommended for hard problems and Deep mode.", noteVi: "Suy luận cẩn thận. Khuyên dùng cho bài khó và chế độ Sâu." };
      if (tier === "quick") return { note: "Fastest and lowest cost for light helper steps.", noteVi: "Nhanh nhất và tiết kiệm nhất cho các bước nhẹ." };
      return { note: "Faster and balanced. Good for most school problems.", noteVi: "Nhanh và cân bằng. Phù hợp với đa số bài tập ở trường." };
    }

    // The price in force at `now` (a price can carry `from: [{ date, input, output }]` for an announced change).
    function priceAt(table, id, now) {
      if (!id || id === "default" || !own(table, id)) return null;
      let p = table[id];
      const good = (x) => !!x && typeof x === "object" && typeof x.input === "number" && isFinite(x.input) && x.input >= 0 && typeof x.output === "number" && isFinite(x.output) && x.output >= 0;
      if (!good(p)) return null;
      const day = new Date(now == null ? Date.now() : now).toISOString().slice(0, 10);
      (Array.isArray(p.from) ? p.from : []).forEach((c) => { if (good(c) && String(c.date) <= day) p = c; });
      return p;
    }
    function costUsd(price, tin, tout) {
      if (!price) return 0;
      const long = tin > 200000;
      return (tin / 1e6) * (long && typeof price.inputLong === "number" ? price.inputLong : price.input) +
        (tout / 1e6) * (long && typeof price.outputLong === "number" ? price.outputLong : price.output);
    }

    // Google's daily quotas restart at midnight Pacific time.
    function pacificDay(now) {
      const d = new Date(now == null ? Date.now() : now);
      try { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(d); }
      catch (e) { return new Date(d.getTime() - 8 * 3600000).toISOString().slice(0, 10); }
    }

    function retryDelayMs(raw) {
      const m = String(raw || "").match(/"retryDelay"\s*:\s*"([\d.]+)s"/) || null;
      if (m) return Math.round(Number(m[1]) * 1000);
      const t = String(raw || "").match(/retry in\s+(?:([\d.]+)h)?(?:([\d.]+)m(?!s))?(?:([\d.]+)(ms|s))?/i);
      if (!t || (!t[1] && !t[2] && !t[3])) return null;
      return Math.round(Number(t[1] || 0) * 3600000 + Number(t[2] || 0) * 60000 + (t[4] === "ms" ? Number(t[3] || 0) : Number(t[3] || 0) * 1000));
    }

    // What a failed answer from Google means for the model that was asked:
    //   gone   - the model doesn't exist any more
    //   free   - the key is on the free tier and this model isn't ("limit: 0")
    //   day    - today's quota for this model is used up
    //   minute - too many requests this minute: wait and ask the SAME model again
    //   level  - this model doesn't accept the thinking level that was sent
    //   null   - anything else (a wrong key above all): never a reason to change models
    function classifyError(status, text, modelId) {
      const raw = String(text || "");
      let e = null;
      try { const j = JSON.parse(raw); e = (Array.isArray(j) ? j[0] : j); e = e && e.error; } catch (x) { return { kind: null }; }
      if (!e || typeof e !== "object") return { kind: null };
      const msg = String(e.message || "");
      const aboutModel = /\bmodels?\b/i.test(msg) || (!!modelId && msg.includes(modelId));
      if (status === 404) return { kind: aboutModel ? "gone" : null };
      if (status === 400 && /thinking[\s_]?level/i.test(msg) && /unsupported|not supported|invalid|unknown/i.test(msg)) return { kind: "level" };
      if (status === 400 && aboutModel && /not found|deprecated|no longer available|not supported for generateContent/i.test(msg)) return { kind: "gone" };
      if ((status === 400 || status === 403) && modelId && msg.includes(modelId) && /free[\s_-]?tier/i.test(msg)) return { kind: "free" };
      if (status !== 429) return { kind: null };
      const limits = [];
      let ids = msg;
      (Array.isArray(e.details) ? e.details : []).forEach((d) => (d && Array.isArray(d.violations) ? d.violations : []).forEach((v) => {
        ids += " " + (v.quotaId || "") + " " + (v.quotaMetric || "");
        const n = v.limit != null ? v.limit : v.quotaValue;
        if (n != null && isFinite(Number(n))) limits.push(Number(n));
      }));
      (msg.match(/limit:\s*(\d+)/gi) || []).forEach((x) => limits.push(Number(x.replace(/\D+/g, ""))));
      if (limits.includes(0)) return { kind: "free", freeKey: /free_?tier/i.test(ids) };
      const wait = retryDelayMs(raw);
      const freeKey = /free_?tier/i.test(ids);
      if (/per\s?day/i.test(ids) || (wait != null && wait > 15 * 60000)) return { kind: "day", freeKey };
      if (/per\s?minute/i.test(ids) || wait != null) {
        const rpm = /requests?[\s_]?per[\s_]?minute|requestsPerMinute/i.test(ids) && limits.length ? Math.min.apply(null, limits) : 0;
        return { kind: "minute", freeKey, retryAfterMs: Math.min(65000, (wait == null ? 20000 : wait) + 400), rpm };
      }
      return { kind: null };
    }

    function createCatalog(cfg, options) {
      const C = cfg || {}, O = options || {};
      const nowFn = typeof O.now === "function" ? O.now : () => Date.now();
      const deepThink = !!O.deepThinkEnabled;
      const pricing = C.pricingPerMillionUsd || {};
      const retired = C.retired || {};
      const caps = C.roleCaps || DEFAULT_CAPS;
      const budgets = C.thinkingBudgets || DEFAULT_BUDGETS;
      const strength = (Array.isArray(C.strength) ? C.strength : []).filter((x) => x && typeof x === "object");
      const allowed = new Set((Array.isArray(C.allowedFamilies) && C.allowedFamilies.length ? C.allowedFamilies : ["pro", "flash", "flash-lite"]).map((f) => String(f || "").toLowerCase()));
      const order = [];
      const byId = new Map();
      strength.forEach((x, idx) => {
        const f = String(x.family || "").toLowerCase();
        if (f && !order.includes(f)) order.push(f);
        if (x.id) byId.set(x.id, { idx, entry: x });
      });
      FAMILY_ORDER.forEach((f) => { if (!order.includes(f)) order.push(f); });

      const price = (id) => priceAt(pricing, id, nowFn());
      const famRank = (f) => { const i = order.indexOf(String(f || "").toLowerCase()); return i >= 0 ? i : 999; };
      function compareStrength(a, b) {
        const fa = famRank(a.family), fb = famRank(b.family);
        if (fa !== fb) return fa - fb;
        if ((b.major || 0) !== (a.major || 0)) return (b.major || 0) - (a.major || 0);
        if ((b.minor || 0) !== (a.minor || 0)) return (b.minor || 0) - (a.minor || 0);
        if (!!a.isPreview !== !!b.isPreview) return a.isPreview ? 1 : -1;
        const ia = byId.has(a.id) ? byId.get(a.id).idx : 9999, ib = byId.has(b.id) ? byId.get(b.id).idx : 9999;
        return ia !== ib ? ia - ib : String(a.id).localeCompare(String(b.id));
      }

      const state = {
        checked: false,
        roles: JSON.parse(JSON.stringify(C.roles || {})),
        list: [],                 // offered models, strongest first
        strongest: null,
        inputTokenLimit: 1048576
      };
      // What was learnt about THIS key today. `blocked` never holds "minute" (that one is waited out).
      const learnt = { day: pacificDay(nowFn()), freeKey: false, blocked: {}, levels: {}, rpm: {}, searchOff: false };
      const gone = new Set();
      const starts = {};          // model -> start times in the last minute, for keys with a small per-minute limit

      function prefs(role) {
        const sp = state.roles[role];
        if (!sp) return [];
        const arr = Array.isArray(sp.preferences) && sp.preferences.length ? sp.preferences : [sp];
        return arr.map((p) => (typeof p === "string" ? Object.assign({ id: p }, byId.has(p) ? byId.get(p).entry : {}) : p)).filter((p) => p && p.id);
      }
      function prefEntry(id) {
        for (const r of ROLES) { const hit = prefs(r).find((p) => p.id === id); if (hit) return hit; }
        const role = ROLES.map((r) => state.roles[r]).find((sp) => sp && sp.id === id);
        return role || null;
      }

      function describe(id, live) {
        if (!id || NON_TEXT_RE.test(id) || own(retired, id)) return null;
        if (live && Array.isArray(live.supportedGenerationMethods) && !live.supportedGenerationMethods.includes("generateContent")) return null;
        const p = parseModelId(id);
        if (!p.family || !allowed.has(p.family)) return null;
        const pr = price(id);
        if (!pr) return null;     // a model with no price is never offered or called
        const st = byId.has(id) ? byId.get(id).entry : {}, pe = prefEntry(id) || {};
        const pick = (k) => (st[k] != null ? st[k] : pe[k]);
        const tier = st.tier || p.tier, notes = defaultNotes(tier);
        const mode = pick("thinkingMode") || p.thinkingMode;
        const liveLv = live && Array.isArray(live.supportedThinkingLevels) ? live.supportedThinkingLevels.map((x) => String(x).toLowerCase()) : null;
        const liveMax = liveLv && liveLv.length ? LEVELS.slice().reverse().find((l) => liveLv.includes(l)) : (live && live.maxThinkingLevel ? String(live.maxThinkingLevel).toLowerCase() : null);
        const level = mode === "level" ? (learnt.levels[id] || liveMax || pick("maxThinkingLevel") || "high") : undefined;
        const out = {
          id, name: st.name || pe.name || prettyModelName(id, live), family: p.family, major: p.major, minor: p.minor, isPreview: p.isPreview,
          tier, role: tier === "quick" ? "quick" : tier === "default" ? "default" : "best", thinkingMode: mode,
          maxThinkingBudget: mode === "budget" ? ((live && Number(live.maxThinkingBudget) > 0 && Number(live.maxThinkingBudget)) || pick("maxThinkingBudget") || 24576) : undefined,
          maxThinkingLevel: level,
          supportsDeepThink: !!((live && live.supportsDeepThink) || pick("supportsDeepThink") || p.family === "deep-think"),
          inputTokenLimit: live && Number(live.inputTokenLimit) > 0 ? Number(live.inputTokenLimit) : (pick("inputTokenLimit") || 1048576),
          note: st.note || pe.note || notes.note, noteVi: st.noteVi || pe.noteVi || notes.noteVi, price: pr
        };
        if (live && Number(live.outputTokenLimit) > 0) out.outputTokenLimit = Number(live.outputTokenLimit);
        if (pick("syncOutputTokens")) out.syncOutputTokens = pick("syncOutputTokens");
        if (st.freeTier != null) out.freeTier = !!st.freeTier;
        if (p.major < 4 && byId.size && strength.some((x) => /^(carbon|neon|helium|hydrogen)$/.test(x.family || ""))) out.older = true;
        return out;
      }

      function rollDay() {
        const d = pacificDay(nowFn());
        if (learnt.day !== d) Object.assign(learnt, { day: d, freeKey: false, blocked: {}, rpm: {}, searchOff: false });
      }
      // why a model can't be used right now: "gone", "free", "day" or null
      function blockedWhy(m) {
        rollDay();
        const id = typeof m === "string" ? m : m.id;
        if (gone.has(id)) return "gone";
        if (learnt.blocked[id]) return learnt.blocked[id];
        const st = byId.has(id) ? byId.get(id).entry : null;
        return learnt.freeKey && st && st.freeTier === false ? "free" : null;
      }
      const usable = () => state.list.filter((m) => !blockedWhy(m));

      function applyRole(role, m, reason) {
        const sp = state.roles[role] || (state.roles[role] = {});
        const keep = { preferences: sp.preferences, note: sp.note, noteVi: sp.noteVi };
        ["id", "name", "family", "thinkingMode", "maxThinkingBudget", "maxThinkingLevel", "supportsDeepThink", "inputTokenLimit", "syncOutputTokens"].forEach((k) => { sp[k] = m[k]; });
        sp.tier = role === "best" ? "complex" : role;
        Object.assign(sp, keep, { available: true, reason });
      }
      // Which model plays each part, from the models that can be used right now.
      function assignRoles() {
        const ok = usable();
        ROLES.forEach((role) => {
          const sp = state.roles[role];
          if (!sp) return;
          const order_ = prefs(role).map((p) => p.id);
          let m = null;
          if (role === "best") m = ok[0];
          else if (role === "quick") m = ok.find((x) => x.tier === "quick");
          else {
            const fast = ok.filter((x) => x.tier === "default");
            // A free key has a small daily quota PER MODEL: the small jobs take another model than the main solve,
            // so they don't use up its quota.
            m = learnt.freeKey && fast.length > 1 && ok[0] && fast[0].id === ok[0].id ? fast[1] : fast[0];
          }
          if (!m && state.checked && role !== "best") m = role === "quick" ? ok.find((x) => x.tier === "default") : ok.find((x) => x.tier === "quick");
          if (!m) {
            sp.available = false;
            sp.reason = "none of the configured models [" + order_.join(", ") + "] can be used; keeping " + sp.id;
            return;
          }
          const at = order_.indexOf(m.id), newer = at < 0 && byId.size > 0 && !byId.has(m.id);
          const reason = newer ? "đã chuyển sang " + m.id + " (mới hơn)"
            : at > 0 ? "preferred [" + order_.slice(0, at).join(", ") + "] not available; fell back to #" + (at + 1) + " (" + m.id + ")"
            : "matched " + m.id;
          applyRole(role, m, reason);
          if (role === "best") state.strongest = { id: m.id, name: m.name, upgraded: newer, notice: newer ? reason : "", noticeEn: newer ? "switched to " + m.id + " (newer)" : "", reason };
        });
        const best = state.roles.best;
        if (!state.strongest && best) state.strongest = { id: best.id, name: best.name || prettyModelName(best.id), upgraded: false, notice: "", noticeEn: "", reason: "configured" };
        state.inputTokenLimit = Math.max.apply(null, ROLES.map((r) => (state.roles[r] && state.roles[r].inputTokenLimit) || 0).concat(state.checked ? [0] : [1048576])) || 1048576;
      }

      function fromConfig() {
        const ids = [];
        ROLES.forEach((r) => { const sp = state.roles[r]; if (sp && sp.id) ids.push(sp.id); });
        strength.forEach((x) => { if (x.id && x.name) ids.push(x.id); });   // named entries are menu entries
        state.list = Array.from(new Set(ids)).map((id) => describe(id, null)).filter(Boolean).sort(compareStrength);
        assignRoles();
      }
      // `models.list` answered: only what it returns AND has a price is offered.
      function setLive(models) {
        const list = [];
        (Array.isArray(models) ? models : []).forEach((m) => {
          const d = describe(String((m && m.name) || "").replace(/^models\//, ""), m);
          if (d && !list.some((x) => x.id === d.id)) list.push(d);
        });
        state.checked = true;
        if (list.length) { state.list = list.sort(compareStrength); assignRoles(); }
        return state;
      }
      fromConfig();

      function specOf(id) {
        const hit = state.list.find((m) => m.id === id);
        if (hit) return hit;
        const p = prefEntry(id), d = parseModelId(id);
        return Object.assign({ id, name: prettyModelName(id), family: d.family, major: d.major, minor: d.minor, isPreview: d.isPreview, tier: d.tier, thinkingMode: d.thinkingMode, maxThinkingBudget: 24576, maxThinkingLevel: "high" }, p || {});
      }

      // The model that answers when `id` can't: the next weaker one, else the nearest that can.
      // The main solve never drops to a "quick" model just because today's quota ran out (accuracy first).
      function nextAfter(id, role, why) {
        let ok = usable().filter((m) => m.id !== id);
        if (role !== "best" && ok.some((m) => m.tier !== "complex")) ok = ok.filter((m) => m.tier !== "complex");
        if (role === "best" && why !== "gone") ok = ok.filter((m) => m.tier !== "quick");
        if (!ok.length) {
          const p = prefs(role).find((x) => x.id !== id && !blockedWhy(x) && price(x.id) && !(role === "best" && why !== "gone" && parseModelId(x.id).tier === "quick"));
          return p ? specOf(p.id) : null;
        }
        const me = specOf(id);
        return ok.find((m) => compareStrength(me, m) < 0) || ok[ok.length - 1];
      }

      // -> { id, spec, role, viaStrongest, asked, why } ("why" when another model answers for the one asked), or null (not allowed)
      function resolve(requested) {
        rollDay();
        let id = String(requested || "").trim();
        const R = state.roles;
        const out = (role, spec, extra) => Object.assign({ role, id: spec.id, spec, viaStrongest: false, asked: id, why: null }, extra || {});
        if (!id || id === "strongest" || id === "best") {
          if (!R.best) return null;
          assignRoles();
          const why = blockedWhy(R.best.id);
          const nx = why ? nextAfter(R.best.id, "best", why) : null;
          return out("best", nx || specOf(R.best.id), { viaStrongest: true, asked: "strongest", exhausted: !!why && !nx ? why : null });
        }
        if (own(R, id)) return out(id, specOf(R[id].id));
        if (own(retired, id)) id = retired[id];   // Google answers old ids with their replacement; so does the app
        if (!price(id)) return null;
        const hit = state.list.find((m) => m.id === id) || (gone.has(id) ? specOf(id) : null) || (prefEntry(id) && allowed.has(parseModelId(id).family) ? specOf(id) : null);
        if (!hit) return null;
        const role = hit.role || parseModelId(id).role;
        const why = blockedWhy(id);
        if (!why) return out(role, hit);
        const nx = nextAfter(id, role, why);
        return out(role, nx || hit, nx ? { why } : { exhausted: why });
      }

      // Learn from a refusal. Returns the classification; "level" and "minute" mean "ask the same model again".
      function learn(status, text, id) {
        rollDay();
        const c = classifyError(status, text, id);
        if (c.freeKey && !learnt.freeKey && c.kind) learnt.freeKey = true;
        if (c.kind === "gone") { gone.add(id); state.list = state.list.filter((m) => m.id !== id); }
        else if (c.kind === "free" || c.kind === "day") learnt.blocked[id] = c.kind;
        else if (c.kind === "minute" && c.rpm > 0 && c.rpm <= 15) learnt.rpm[id] = c.rpm;
        else if (c.kind === "level") {
          const spec = specOf(id), cur = LEVELS.indexOf(String(spec.maxThinkingLevel || "high"));
          learnt.levels[id] = LEVELS[Math.max(1, cur - 1)];
          state.list.forEach((m) => { if (m.id === id) m.maxThinkingLevel = learnt.levels[id]; });
          if (cur <= 1) c.kind = null;
        }
        if (c.kind && c.kind !== "minute") assignRoles();
        return c;
      }

      function adaptPayload(payload, spec, role, meta, how) {
        const M = meta || {}, H = how || {};
        const out = Object.assign({}, payload);
        // A Deep-mode solve is a main solve whichever model does it, so it gets the main solve's limits.
        const cap = (M.maxThinking && caps.best) || (role && caps[role]) || caps.default || DEFAULT_CAPS.default;
        const gc = Object.assign({}, out.generationConfig || {});
        if (H.capOutput && (gc.maxOutputTokens == null || Number(gc.maxOutputTokens) > cap.maxOutputTokens)) gc.maxOutputTokens = cap.maxOutputTokens;
        if (gc.maxOutputTokens != null && !H.stream && spec && spec.syncOutputTokens) gc.maxOutputTokens = Math.min(Number(gc.maxOutputTokens), spec.syncOutputTokens);
        const mode = (spec && spec.thinkingMode) || "budget";
        const maxBudget = spec && Number(spec.maxThinkingBudget) > 0 ? Number(spec.maxThinkingBudget) : 24576;
        const maxLevel = String((spec && (learnt.levels[spec.id] || spec.maxThinkingLevel)) || "high").toLowerCase();
        if (M.maxThinking) {
          const tc = Object.assign({ includeThoughts: false }, gc.thinkingConfig || {});
          if (mode === "level") { tc.thinkingLevel = maxLevel; delete tc.thinkingBudget; } else { tc.thinkingBudget = maxBudget; delete tc.thinkingLevel; }
          gc.thinkingConfig = tc;
        }
        if (gc.thinkingConfig) {
          const tc = Object.assign({}, gc.thinkingConfig);
          if (mode === "budget") {
            if (tc.thinkingLevel && tc.thinkingBudget == null) tc.thinkingBudget = budgets[String(tc.thinkingLevel).toLowerCase()] || 4096;
            delete tc.thinkingLevel;
            if (tc.thinkingBudget != null) tc.thinkingBudget = Math.min(Number(tc.thinkingBudget), cap.maxThinkingBudget, maxBudget);
          } else {
            // Gemini 4 refuses a request that carries a thinking budget next to a level: send the level alone.
            if (tc.thinkingBudget != null && !tc.thinkingLevel) tc.thinkingLevel = tc.thinkingBudget <= 1500 ? "low" : tc.thinkingBudget <= 5000 ? "medium" : "high";
            delete tc.thinkingBudget;
            if (tc.thinkingLevel) {
              const at = (l, d) => { const i = LEVELS.indexOf(String(l || "").toLowerCase()); return i >= 0 ? i : d; };
              const lim = Math.min(at(cap.maxThinkingLevel, LEVELS.length - 1), at(maxLevel, LEVELS.length - 1));
              if (at(tc.thinkingLevel, 0) > lim) tc.thinkingLevel = LEVELS[lim];
            }
          }
          if (M.deepMainSolve && deepThink && spec && spec.supportsDeepThink) tc.deepThink = true; else delete tc.deepThink;
          gc.thinkingConfig = tc;
        }
        if (Object.keys(gc).length) out.generationConfig = gc; else delete out.generationConfig;
        return out;
      }

      const wait = (ms, signal) => new Promise((res, rej) => {
        if (signal && signal.aborted) return rej(Object.assign(new Error("Request aborted"), { name: "AbortError" }));
        const t = setTimeout(() => { if (signal && signal.removeEventListener) signal.removeEventListener("abort", stop); res(); }, ms);
        function stop() { clearTimeout(t); rej(Object.assign(new Error("Request aborted"), { name: "AbortError" })); }
        if (signal && signal.addEventListener) signal.addEventListener("abort", stop, { once: true });
      });
      const sleep = typeof O.sleep === "function" ? O.sleep : wait;
      // Once Google has said "N requests a minute" for a model, later requests wait their turn instead of failing
      // (a failed request can count against the free daily quota too).
      async function takeTurn(id, signal) {
        for (;;) {
          rollDay();
          const now = nowFn(), a = (starts[id] = (starts[id] || []).filter((t) => now - t < 60000));
          const rpm = learnt.rpm[id];
          if (!rpm || a.length < rpm) { a.push(now); return; }
          await sleep(Math.max(250, 60000 - (now - a[0]) + 250), signal);
        }
      }

      // Ask Google, and deal with refusals: another model when this one can't be used, a wait when it is only busy.
      // send(modelId, spec, role) -> a fetch Response. Resolves to { resp, errText, modelId, spec, role, asked, why, exhausted }.
      async function run(requested, send, opts) {
        const signal = opts && opts.signal, scrub = (opts && opts.scrub) || ((x) => x);
        const r = typeof requested === "object" ? requested : resolve(requested);
        let id = r.id, spec = r.spec, why = r.why, waits = 0, levels = 0;
        const first = r.id;
        for (let switches = 0; ;) {
          await takeTurn(id, signal);
          const resp = await send(id, spec, r.role);
          if (resp.ok) return { resp, modelId: id, spec, role: r.role, asked: why ? r.asked : null, from: why ? (r.why ? r.asked : first) : null, why };
          const errText = scrub(await resp.text());
          const c = learn(resp.status, errText, id);
          if (c.kind === "minute" && waits < 4) { waits++; await sleep(c.retryAfterMs, signal); continue; }
          if (c.kind === "level" && levels < 3) { levels++; spec = specOf(id); continue; }
          if ((c.kind === "gone" || c.kind === "free" || c.kind === "day") && switches < 8) {
            const nx = nextAfter(id, r.role, c.kind);
            if (nx) { switches++; why = why === "free" ? why : c.kind; id = nx.id; spec = nx; continue; }
            return { resp, errText, modelId: id, spec, role: r.role, exhausted: c.kind };
          }
          return { resp, errText, modelId: id, spec, role: r.role, busy: c.kind === "minute" };
        }
      }

      return {
        state, price, compareStrength, setLive, resolve, learn, nextAfter, adaptPayload, run, specOf, blockedWhy,
        cost: (id, tin, tout) => costUsd(price(id), tin, tout),
        isFreeKey: () => { rollDay(); return learnt.freeKey; },
        searchOff: () => { rollDay(); return learnt.searchOff; },
        setSearchOff() { rollDay(); learnt.searchOff = true; },
        has: (id) => state.list.some((m) => m.id === id),
        // What the pages show: every offered model, with why it can't be used right now (if so).
        offered: () => state.list.filter((m) => !gone.has(m.id)).map((m) => { const w = blockedWhy(m); return Object.assign({}, m, w ? { locked: w } : {}); }),
        forgetLearnt() { gone.clear(); Object.assign(learnt, { day: pacificDay(nowFn()), freeKey: false, blocked: {}, levels: {}, rpm: {}, searchOff: false }); Object.keys(starts).forEach((k) => delete starts[k]); fromConfig(); state.checked = false; },
        exportLearnt: () => JSON.parse(JSON.stringify(learnt)),
        importLearnt(x) {
          if (!x || typeof x !== "object" || x.day !== pacificDay(nowFn())) return;
          ["blocked", "levels", "rpm"].forEach((k) => { if (x[k] && typeof x[k] === "object") learnt[k] = Object.assign({}, x[k]); });
          learnt.freeKey = !!x.freeKey; learnt.searchOff = !!x.searchOff;
          state.list.forEach((m) => { if (learnt.levels[m.id]) m.maxThinkingLevel = learnt.levels[m.id]; });
          assignRoles();
        }
      };
    }

    // Google Search grounding -> [{ title, url, snippet }]
    function groundingResults(data) {
      const out = [], seen = new Set();
      const cand = data && Array.isArray(data.candidates) && data.candidates[0];
      const gm = cand && cand.groundingMetadata;
      const snippets = new Map();
      (gm && Array.isArray(gm.groundingSupports) ? gm.groundingSupports : []).forEach((sup) => {
        const seg = sup && sup.segment && sup.segment.text ? String(sup.segment.text).trim() : "";
        (sup && Array.isArray(sup.groundingChunkIndices) ? sup.groundingChunkIndices : []).forEach((i) => { if (seg && !snippets.has(i)) snippets.set(i, seg); });
      });
      (gm && Array.isArray(gm.groundingChunks) ? gm.groundingChunks : []).forEach((ch, i) => {
        const web = ch && ch.web;
        if (!web || !web.uri || seen.has(web.uri)) return;
        seen.add(web.uri);
        out.push({ title: String(web.title || web.uri), url: String(web.uri), snippet: snippets.get(i) || "" });
      });
      const text = ((cand && cand.content && cand.content.parts) || []).filter((p) => p && !p.thought && typeof p.text === "string").map((p) => p.text).join("\n");
      if (!out.length && text) {
        Array.from(new Set(text.match(/https?:\/\/[^\s)"'\]]+/g) || [])).slice(0, 8).forEach((u) => out.push({ title: u, url: u, snippet: text.slice(0, 400) }));
        if (!out.length) out.push({ title: "Gemini Search Summary", url: "", snippet: text.slice(0, 1200) });
      }
      return out.slice(0, 8);
    }
    // One web search. Free keys have no Google Search on Gemini 3 and newer; the one older model that has it is tried
    // once, and after that the page is told search is off (and isn't asked again today).
    async function runSearch(catalog, body, send, opts) {
      const b = body || {}, scrub = (opts && opts.scrub) || ((x) => x);
      if (catalog.searchOff()) return { off: true };
      const queries = Array.isArray(b.queries) ? b.queries.slice(0, 4).map((x) => String(x).slice(0, 200)) : [];
      const prompt = ["Search the web for mathematical references, theorems, or facts relevant to:", String(b.objective || "").slice(0, 800),
        queries.length ? "Queries: " + queries.join("; ") : "", "Summarize the relevant mathematical facts concisely and cite the sources."].filter(Boolean).join("\n");
      const payload = { contents: [{ role: "user", parts: [{ text: prompt }] }], tools: [{ google_search: {} }] };
      const main = catalog.resolve("default"), OLD = "gemini-2.5-flash-lite";
      const tries = [main.id].concat(catalog.has(OLD) && main.id !== OLD ? [OLD] : []);
      for (let i = 0; i < tries.length; i++) {
        const resp = await send(tries[i], payload);
        const text = scrub(await resp.text());
        if (resp.ok) { let data = {}; try { data = JSON.parse(text); } catch (e) {} return { modelId: tries[i], data, results: groundingResults(data) }; }
        const c = classifyError(resp.status, text, tries[i]);
        const refused = c.kind === "free" || (i > 0 && c.kind === "gone");
        if (!refused) return { status: resp.status, errText: text, modelId: tries[i] };
      }
      catalog.setSearchOff();
      return { off: true };
    }

    return { LEVELS, NON_TEXT_RE, parseModelId, prettyModelName, defaultNotes, priceAt, costUsd, pacificDay, classifyError, createCatalog, groundingResults, runSearch };
  })();
  if (typeof module === "object" && module && module.exports) module.exports = GeminiModels;
