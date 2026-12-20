  // ---------- engine-made variants facade (Job 13): template once (1 light call, cached), then 0-call variants ----------
  // A min/max answer has no claim check in the solver: compare the stated number with the engine's value.
  // "match" | "mismatch" | null (not comparable: the item then stays "unchecked", never "checked").
  function answerNumber(s) {
    let t = String(s == null ? "" : s).replace(/\$/g, "").split("=").pop().trim();
    t = t.replace(/\\[dt]frac/g, "\\frac").replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "($1)/($2)").replace(/\\sqrt\{([^{}]+)\}/g, "sqrt($1)")
      .replace(/\\cdot|\\times/g, "*").replace(/\^/g, "**").replace(/\\left|\\right|\\,|\s/g, "").replace(/,/g, ".");
    t = t.replace(/(\d|\))(sqrt|\()/g, "$1*$2");
    if (!t || !/^[-+*/().\d\s]*(sqrt\([-+*/().\d]+\)[-+*/().\d]*)*$/.test(t)) return null;
    try {
      const v = Function("sqrt", "return (" + t + ");")(Math.sqrt);
      return typeof v === "number" && isFinite(v) ? v : null;
    } catch (e) { return null; }
  }
  function extremumVerdict(task, answer, r) {
    if (!task || task.kind !== "extremum" || !r) return null;
    const a = answerNumber(answer), b = answerNumber(r.answer_latex != null ? r.answer_latex : r.exact);
    if (a == null || b == null) return null;
    return Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)) ? "match" : "mismatch";
  }
  const Variants = {
    VERSION: 1,
    MAX: 120,
    MAX_BYTES: 180000,
    templates: new Map(),
    ready: false,
    saveTimer: null,

    keyFor(item) {
      if (!item || !item.engine) return "";
      const raw = JSON.stringify({
        q: String(item.q || "").trim().toLowerCase(),
        k: item.engine.kind, g: item.engine.goal, eq: item.engine.equations, v: item.engine.vars
      });
      return "vt-" + hashStr(raw);
    },

    async init() {
      this.templates.clear();
      this.ready = true;
      if (typeof Store === "undefined" || Store.mode === "none") return;
      try {
        const res = await Store.readKV("variant-templates-v1");
        const v = res && res.ok ? res.v : null;
        if (!v || v.version !== this.VERSION || !Array.isArray(v.entries)) return;
        v.entries.slice(-this.MAX).forEach((e) => { if (e && e.key && e.template) this.templates.set(e.key, e); });
      } catch (e) {}
    },

    saveSoon() {
      if (typeof Store === "undefined" || Store.mode === "none") return;
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => {
        this.saveTimer = null;
        const entries = [...this.templates.values()].slice(-this.MAX);
        while (entries.length > 10 && byteSize({ version: this.VERSION, entries }) > this.MAX_BYTES) entries.shift();
        Store.setKV("variant-templates-v1", { version: this.VERSION, entries });
      }, 400);
    },

    templatePrompt(item, lang) {
      return [
        "Turn this math exercise into a reusable numeric TEMPLATE so an algebra engine can generate fresh variants automatically.",
        "Replace 1–3 key numeric constants by placeholders {a}, {b}, {c} (in q_template, solution_template, and task).",
        "In solution_template you may also use {ans} for the engine's final answer and simple integer expressions like {a+b}.",
        "",
        "QUESTION: " + String(item.q || ""),
        "SOLUTION: " + String(item.solution || "").slice(0, 1200),
        "ENGINE TASK: " + JSON.stringify(item.engine || {}),
        "",
        "Write question/solution text in " + (lang || "English") + ". Keep SymPy syntax in task.",
        'OUTPUT only: <template>{"q_template": "…", "solution_template": "…", "params": {"a": {"range": [1, 12], "type": "int"}}, "task": {…}, "seed_values": {"a": 3}}</template>'
      ].join("\n");
    },

    async ensureTemplate(item, R, signal) {
      if (!item || !item.engine) return null;
      const key = this.keyFor(item);
      if (this.templates.has(key)) {
        const hit = this.templates.get(key);
        this.templates.delete(key); this.templates.set(key, hit);
        return hit.template;
      }
      if (!sample) return null;
      const lang = (R && R.ctx && R.ctx.lang) || (LANGS[el.lang && el.lang.value]) || "English";
      const opts = R ? lightOptsFor(R, { effort: "low", signal, cache: false }) : lightOpts({ effort: "low", signal, cache: false });
      const res = await sample(this.templatePrompt(item, lang), opts);
      const tpl = parseJsonTag(res.text, "template");
      if (!tpl || !tpl.task || !tpl.params) return null;
      this.templates.set(key, { key, template: tpl, at: Date.now() });
      while (this.templates.size > this.MAX) this.templates.delete(this.templates.keys().next().value);
      this.saveSoon();
      return tpl;
    },

    // Templates come in two shapes: the engine's ({q_template, solution_template, params {x: {range, type}}, task})
    // and the short one used by the built-in drills ({q, solution, params {x: {type, min, max}}, engine} with the
    // parameter names bare inside the task). The engine only reads the first, so the short one is converted.
    normTemplate(t) {
      if (!t || typeof t !== "object") return null;
      if (t.q_template && t.task) return t;
      if (!t.q || !t.engine || !t.params) return null;
      const names = Object.keys(t.params).filter((n) => /^[A-Za-z_]\w*$/.test(n));
      if (!names.length) return null;
      const re = new RegExp("(^|[^\\w{])(" + names.join("|") + ")(?![\\w}])", "g");
      const brace = (v) => typeof v === "string" ? v.replace(re, (m, pre, n) => pre + "{" + n + "}") : Array.isArray(v) ? v.map(brace) : v;
      const task = {};
      Object.keys(t.engine).forEach((k) => { task[k] = k === "vars" || k === "kind" || k === "sense" ? t.engine[k] : brace(t.engine[k]); });
      const params = {};
      names.forEach((n) => {
        const p = t.params[n] || {};
        params[n] = Object.assign({}, p, { range: p.range || [p.min != null ? p.min : 1, p.max != null ? p.max : 12], type: p.type || "int" });
      });
      return { q_template: t.q, solution_template: t.solution || "", params, task, topic: t.topic || "" };
    },
    // Variants straight from a template (0 Claude calls): an array of engine-verified items, [] when none.
    async fromTemplate(tpl, count, seed, exclude) {
      const T = this.normTemplate(tpl);
      if (!T || typeof ALG === "undefined" || ALG.state === "failed") return [];
      const out = await ALG.run({ mode: "variants", template: T, count: count || 3, seed: seed || Date.now() % 100000,
        exclude: Array.isArray(exclude) ? exclude : [], per_variant_s: 1.0, seconds: Math.min(30, 6 + 2 * (count || 3)) }, 60000);
      return (out && out.status === "done" && Array.isArray(out.variants)) ? out.variants : [];
    },
    // Keep a template made elsewhere (e.g. by the homework call) with what it is about, for later sets.
    remember(item, tpl, meta) {
      const T = this.normTemplate(tpl);
      if (!T) return false;
      const key = this.keyFor(item && item.engine ? item : { engine: T.task, q: T.q_template });
      this.templates.set(key, Object.assign({ key, template: T, at: Date.now() }, meta || {}));
      while (this.templates.size > this.MAX) this.templates.delete(this.templates.keys().next().value);
      this.saveSoon();
      return true;
    },
    // A stored template for a mechanic (by id) or a topic (by words), newest first.
    findTemplate(meta) {
      const m = meta || {};
      const norm = (x) => (typeof Hub !== "undefined" && Hub.norm) ? Hub.norm(x) : String(x || "").toLowerCase();
      const topic = norm(m.topic);
      const list = [...this.templates.values()].reverse();
      return (list.find((e) => m.mechId && e.mechId === m.mechId) ||
              list.find((e) => topic && e.topic && (norm(e.topic) === topic || norm(e.topic).includes(topic) || topic.includes(norm(e.topic)))) || {}).template || null;
    },

    // Generate `count` verified variants with 0 Claude calls once the template is cached.
    async generate(item, count, R, exclude, signal) {
      const tpl = (item && item.template) || (await this.ensureTemplate(item, R, signal));
      if (!tpl) return [];
      const out = await ALG.run({
        mode: "variants",
        template: tpl,
        count: count || 3,
        exclude: Array.isArray(exclude) ? exclude : [],
        per_variant_s: 1.0,
        seconds: Math.min(30, 6 + 2 * (count || 3))
      }, 60000);
      return (out && out.status === "done" && Array.isArray(out.variants)) ? out.variants : [];
    }
  };
