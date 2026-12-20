  // ---------- Claude artifact platform adapter (preserves exact window.claude.use behavior) ----------
  function createPlatform() {
    const SEARCH_SERVER_NAME = "Parallel Search";
    const MODELS_LIST = [
      { id: "claude-opus-5-5", name: "Claude Opus 5.5", note: "Careful reasoning. Recommended for hard problems.", tier: "complex" },
      { id: "claude-fable-5-2", name: "Claude Fable 5.2", note: "The most capable model. Slower, and uses more of your plan.", tier: "complex" },
      { id: "claude-opus-5", name: "Claude Opus 5", note: "The earlier Opus model.", tier: "complex" },
      { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", note: "Faster. Good for most school problems.", tier: "default" },
      { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", note: "Fastest, but makes more mistakes on hard problems.", tier: "quick" },
      { id: "inherit", name: "Same model as my Claude chat", note: "Uses whichever model you picked in Claude.", tier: "inherit" }
    ];
    let _inited = false, _initP = null;
    let _sample = null, _db = null, _user = null, _mcp = null, _downloads = null;

    const platform = {
      name: "claude",
      brand: "Claude",
      models: MODELS_LIST,
      defaultModel: "claude-opus-5-5",
      lightModel: { model: "claude-sonnet-5-5", modelTier: "default" },
      fastModels: {
        solve: { model: "claude-sonnet-5-5", modelTier: "default", effort: "low" },
        repair: { model: "claude-sonnet-5-5", modelTier: "default", effort: "low" },
        intake: { modelTier: "quick" }
      },
      isBigModel(id) { return /opus|fable/.test(id || ""); },
      answeredBy(m, res) {
        if (m && m.id === "inherit") return "Answered by the model you use in Claude";
        const nm = (m && m.name) || "Claude";
        return res && res.modelApplied ? "Answered by " + nm : nm + " wasn't available on your plan, so the closest model answered";
      },
      sample: null,
      db: null,
      user: null,
      search: null,
      download: null,
      async limits() {
        if (_sample && typeof _sample.limits === "function") return _sample.limits();
        return null;
      },
      async initStorage() {
        const hasClaude = !!(typeof window !== "undefined" && window.claude && window.claude.use);
        if (!hasClaude) return { db: null, user: null };
        if (_db === null) { try { _db = await window.claude.use("db"); } catch (e) { _db = null; } }
        if (_user === null) { try { _user = await window.claude.use("user"); } catch (e) { _user = null; } }
        platform.db = _db;
        platform.user = _user;
        return { db: _db, user: _user };
      },
      async init() {
        if (_inited) return platform;
        if (_initP) return _initP;
        _initP = (async () => {
          const hasClaude = !!(typeof window !== "undefined" && window.claude && window.claude.use);
          try {
            const rawSample = hasClaude ? await window.claude.use("sample") : null;
            if (rawSample) {
              // Strip Gemini-only opts (schema, __deep, __deepMain) so Claude receives the exact same options object
              const wrapped = (input, opts) => {
                if (opts && (Object.prototype.hasOwnProperty.call(opts, "schema") || Object.prototype.hasOwnProperty.call(opts, "__deep") || Object.prototype.hasOwnProperty.call(opts, "__deepMain"))) {
                  const clean = Object.assign({}, opts);
                  delete clean.schema;
                  delete clean.__deep;
                  delete clean.__deepMain;
                  return rawSample(input, clean);
                }
                return rawSample(input, opts);
              };
              Object.keys(rawSample).forEach((k) => { wrapped[k] = typeof rawSample[k] === "function" ? rawSample[k].bind(rawSample) : rawSample[k]; });
              ["json", "limits"].forEach((k) => { if (typeof rawSample[k] === "function") wrapped[k] = rawSample[k].bind(rawSample); });
              _sample = wrapped;
            } else {
              _sample = null;
            }
          } catch (e) { _sample = null; }
          try { _mcp = hasClaude ? await window.claude.use("mcp") : null; } catch (e) { _mcp = null; }
          try { _downloads = hasClaude ? await window.claude.use("downloads") : null; } catch (e) { _downloads = null; }
          platform.sample = _sample;
          platform.download = _downloads;
          platform.search = _mcp ? {
            available: true,
            async status() {
              try {
                const lt = await _mcp.listTools(SEARCH_SERVER_NAME);
                const srv = (lt.servers || []).find((s) => s.server === SEARCH_SERVER_NAME);
                if (!srv) return { ready: false, key: "webStatusMissing", err: true };
                if (srv.authStatus === "needs_reauth") return { ready: false, key: "webStatusReauth", err: true };
                return { ready: true, key: "webStatusReady", err: false };
              } catch (e) {
                return { ready: true, key: "webStatusMaybe", err: false };
              }
            },
            async call(input, opts) {
              return _mcp.callTool(SEARCH_SERVER_NAME, "web_search", input, opts);
            }
          } : null;
          _inited = true;
          return platform;
        })();
        return _initP;
      }
    };
    return platform;
  }
