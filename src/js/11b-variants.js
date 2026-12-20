  // ---------- engine-made variants facade (Job 13): template once (1 light call, cached), then 0-call variants ----------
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
