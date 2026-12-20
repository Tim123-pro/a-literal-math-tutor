  // ---------- Gemini Canvas platform adapter stub (waits for Job 18 probe and gemini/canvas-sample.html) ----------
  function createPlatform(cfg) {
    const roles = (cfg && cfg.roles) || {};
    const best = roles.best || { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", tier: "complex", note: "Deep reasoning." };
    const def = roles.default || { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash", tier: "default", note: "Fast and balanced." };
    const quick = roles.quick || { id: "gemini-2.5-flash-lite", name: "Gemini 2.5 Flash-Lite", tier: "quick", note: "Fastest helper." };
    const notBuilt = () => { throw new Error("not built yet"); };
    const stubSample = async () => notBuilt();
    stubSample.limits = async () => notBuilt();
    return {
      name: "gemini-canvas",
      brand: "Gemini",
      models: [
        Object.assign({ role: "best" }, best),
        Object.assign({ role: "default" }, def),
        Object.assign({ role: "quick" }, quick)
      ],
      defaultModel: best.id,
      lightModel: { model: def.id, modelTier: "default" },
      fastModels: {
        solve: { model: def.id, modelTier: "default", effort: "low" },
        repair: { model: def.id, modelTier: "default", effort: "low" },
        intake: { model: quick.id, modelTier: "quick" }
      },
      isBigModel(id) { return id === best.id; },
      answeredBy(m) { return "Answered by " + ((m && m.name) || "Gemini"); },
      sample: stubSample,
      db: null,
      user: null,
      search: null,
      download: null,
      async limits() { notBuilt(); },
      async initStorage() { notBuilt(); },
      async init() { notBuilt(); }
    };
  }
