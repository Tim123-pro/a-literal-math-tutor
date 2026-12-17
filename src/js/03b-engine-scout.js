
  // ---------- engine scout (2.3.0, plan E3): common problems go straight to the solver, no translation call ----------
  // A rule-based reader for the plainest problems: "Giải phương trình $…$" / "Solve $…$", one inequality, one system.
  // When the WHOLE text is such a command around ONE formula, the formula is turned into SymPy syntax here and the
  // solver starts at once, in parallel with Claude's usual translation call. If the solver settles it exactly, the
  // translation call is stopped (one call and ~15 s saved); otherwise nothing changes. Anything unusual (parts,
  // parameters, integer or interval conditions, unknown LaTeX, more than one formula) → no scout.
  const SCOUT = { on: true, seconds: 8 };
  if (window.__SCOUT_TEST) Object.assign(SCOUT, window.__SCOUT_TEST);   // test pages only
  const SCOUT_CERTAIN = ["solved_exact", "proven", "proven_none", "value_exact", "value_proven"];
  const SCOUT_FUNCS = { sin: "sin", cos: "cos", tan: "tan", cot: "cot", ln: "log", log: "log", exp: "exp" };

  // LaTeX → SymPy for school formulas; null on anything it does not know for sure
  function scoutTex(src) {
    let s = String(src).replace(/−/g, "-").replace(/\\left|\\right|\\[,;:!]|\\displaystyle|\\quad/g, " ").replace(/\\(?:d|t)frac/g, "\\frac");
    // groups {…} with balanced braces
    const group = (i) => {
      if (s[i] !== "{") return null;
      let d = 0;
      for (let j = i; j < s.length; j++) { if (s[j] === "{") d++; else if (s[j] === "}" && --d === 0) return [s.slice(i + 1, j), j + 1]; }
      return null;
    };
    let out = "", i = 0;
    const tok = [];   // a token stream: {t: "num"|"var"|"fn"|"op"|"(" |")", v}
    const push = (t, v) => tok.push({ t, v });
    const sub = (txt) => { const r = scoutTex(txt); if (r == null) throw 0; return r; };
    try {
      while (i < s.length) {
        const c = s[i];
        if (/\s/.test(c)) { i++; continue; }
        if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(s[i + 1] || ""))) { const m = s.slice(i).match(/^[0-9]*[.,]?[0-9]+/); const d = m[0].replace(",", "."), k = d.indexOf(".");
          push("num", k < 0 ? d : "(" + (d.slice(0, k) + d.slice(k + 1)).replace(/^0+(?=\d)/, "") + "/" + Math.pow(10, d.length - k - 1) + ")"); i += m[0].length; continue; }
        if (/[a-zA-Z]/.test(c)) { push("var", c); i++; continue; }
        if (c === "\\") {
          const m = s.slice(i + 1).match(/^[a-zA-Z]+/);
          if (!m) throw 0;
          const name = m[0]; i += 1 + name.length;
          while (s[i] === " ") i++;
          if (name === "frac") { const a = group(i); if (!a) throw 0; const b = group(a[1]); if (!b) throw 0; push("(", "("); push("raw", "(" + sub(a[0]) + ")/(" + sub(b[0]) + ")"); push(")", ")"); i = b[1]; continue; }
          if (name === "sqrt") {
            let n = null;
            if (s[i] === "[") { const j = s.indexOf("]", i); if (j < 0) throw 0; n = sub(s.slice(i + 1, j)); i = j + 1; }
            const a = group(i); if (!a) throw 0;
            push("raw", n ? "root(" + sub(a[0]) + ", " + n + ")" : "sqrt(" + sub(a[0]) + ")"); i = a[1]; continue;
          }
          if (name === "abs") { const a = group(i); if (!a) throw 0; push("raw", "Abs(" + sub(a[0]) + ")"); i = a[1]; continue; }
          if (name === "cdot" || name === "times") { push("op", "*"); continue; }
          if (name === "pi") { push("raw", "pi"); continue; }
          if (SCOUT_FUNCS[name]) { push("fn", SCOUT_FUNCS[name]); continue; }
          throw 0;
        }
        if (c === "{") { const a = group(i); if (!a) throw 0; push("raw", "(" + sub(a[0]) + ")"); i = a[1]; continue; }
        if (c === "^") {
          i++; while (s[i] === " ") i++;
          if (s[i] === "{") { const a = group(i); if (!a) throw 0; push("op", "**"); push("raw", "(" + sub(a[0]) + ")"); i = a[1]; }
          else if (/[0-9a-zA-Z]/.test(s[i] || "")) { push("op", "**"); push(/[0-9]/.test(s[i]) ? "num" : "var", s[i]); i++; }
          else throw 0;
          continue;
        }
        if (c === "(" || c === "[") { push("(", "("); i++; continue; }
        if (c === ")" || c === "]") { push(")", ")"); i++; continue; }
        if ("+-*/".includes(c)) { push("op", c); i++; continue; }
        throw 0;
      }
    } catch (e) { return null; }
    // implicit multiplication: 2x, x(x+1), )(, 3sqrt(x), x y
    const val = (t) => t && (t.t === "num" || t.t === "var" || t.t === ")" || t.t === "raw");
    const start = (t) => t && (t.t === "num" || t.t === "var" || t.t === "(" || t.t === "fn" || t.t === "raw");
    let depth = 0;
    for (let k = 0; k < tok.length; k++) {
      const a = tok[k - 1], b = tok[k];
      if (k && val(a) && start(b) && !(a.t === "num" && b.t === "num")) out += "*";
      if (b.t === "fn") { const n = tok[k + 1]; if (!n || (n.t !== "(" && n.t !== "raw")) return null; }
      if (b.t === "(") depth++;
      if (b.t === ")" && --depth < 0) return null;
      out += b.v;
    }
    if (depth !== 0 || !out) return null;
    return out;
  }
  // a relation "A = B" / "A >= B" … in SymPy syntax, with its variables
  // an equation number written after the formula ("x^2 = 4   (1)", "\quad (2)", "\tag{1}") would be read as a factor
  const SCOUT_LABEL = /(?:\\(?:quad|qquad|tag)\b|\s)\s*[({]\s*\d+\s*[)}]\s*\.?\s*$/;
  function scoutRelation(tex) {
    if (SCOUT_LABEL.test(String(tex))) return null;
    let t = String(tex).replace(/\\(?:leq?slant|leq?)\b/g, "<=").replace(/\\(?:geq?slant|geq?)\b/g, ">=").replace(/\\ne(?:q)?\b/g, "!=").replace(/≤/g, "<=").replace(/≥/g, ">=");
    // absolute values: |A| → \abs{A} (one level only)
    const bars = (t.match(/\|/g) || []).length;
    if (bars % 2) return null;
    if (bars) t = t.replace(/\|([^|]+)\|/g, "\\abs{$1}");
    const m = t.split(/(<=|>=|!=|<|>|=)/);
    if (m.length !== 3 || m[1] === "!=") return null;
    const L = scoutTex(m[0]), Rr = scoutTex(m[2]);
    if (L == null || Rr == null || !L.trim() || !Rr.trim()) return null;
    const vars = [...new Set((L + " " + Rr).replace(/\b(sqrt|root|Abs|sin|cos|tan|cot|log|exp|pi)\b/g, "").match(/[a-zA-Z]/g) || [])];
    return { rel: m[1], text: L + " " + m[1] + " " + Rr, vars };
  }
  const SCOUT_CMD = /^\s*(?:(?:hãy\s+)?giải\s+(?:các\s+)?(phương trình|bất phương trình|hệ phương trình)|solve(?:\s+the)?(?:\s+following)?(?:\s+(equation|inequality|system(?:\s+of\s+equations)?))?)\s*(?:sau(?:\s+đây)?|below)?\s*:?\s*$/i;
  // Bounded direct routes for common equation, system and numeric-evaluation prompts.
  function engineScout(text) {
    if (!SCOUT.on) return null;
    const src = String(text || "").trim();
    if (!src || src.length > 400) return null;
    const mathRE = /\$\$([\s\S]+?)\$\$|\$([^$]+?)\$|\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g;
    const unwrap = (body, allowPlain) => {
      const maths = [...body.matchAll(mathRE)];
      if (maths.length === 1) {
        const tex = maths[0][1] || maths[0][2] || maths[0][3] || maths[0][4];
        const rest = body.replace(maths[0][0], " ").replace(/\s+/g, " ").trim();
        return { tex, rest };
      }
      if (maths.length === 0 && allowPlain) return { tex: body.trim(), rest: "" };
      return null;
    };
    const makeEquation = (tex, what) => {
      const sys = tex.match(/\\begin\{cases\}([\s\S]*?)\\end\{cases\}/)
        || tex.match(/\\left\\\{\s*\\begin\{(?:array|aligned)\}(?:\{[^}]*\})?([\s\S]*?)\\end\{(?:array|aligned)\}/)
        || tex.match(/\\left\\\{\s*\\begin\{matrix\}([\s\S]*?)\\end\{matrix\}\s*\\right\./);
      if (sys) {
        if (what && !/hệ|system/.test(what)) return null;
        const rows = sys[1].split(/\\\\/).map((x) => x.replace(/&/g, " ").trim()).filter(Boolean);
        if (rows.length < 2 || rows.length > 3) return null;
        const rels = rows.map(scoutRelation);
        if (rels.some((r) => !r || r.rel !== "=")) return null;
        const vars = [...new Set(rels.flatMap((r) => r.vars))].sort();
        if (vars.length < 2 || vars.length > rows.length || vars.some((v) => /[ei]/.test(v))) return null;
        return { kind: "system", task: { id: "t1", part: "", kind: "system", vars, equations: rels.map((r) => r.text), plain: "scout: system" } };
      }
      if (/hệ|system/.test(what || "")) return null;
      const r = scoutRelation(tex);
      if (!r || r.vars.length !== 1 || /[ei]/.test(r.vars[0])) return null;
      if (r.rel === "=") {
        if (/bất|inequality/.test(what || "")) return null;
        return { kind: "equation", task: { id: "t1", part: "", kind: "equation", vars: r.vars, goal: r.text, plain: "scout: equation" } };
      }
      if (what && !/bất|inequality/.test(what)) return null;
      return { kind: "inequality_solve", task: { id: "t1", part: "", kind: "inequality_solve", vars: r.vars, goal: r.text, plain: "scout: inequality" } };
    };
    // "Tìm x, biết ..." has two possible math spans ($x$ and the equation).
    const find = src.match(/^\s*Tìm\s+\$?([a-df-hj-zA-Z])\$?\s*,?\s*biết\s*:?\s*([\s\S]+?)\s*\.?\s*$/i);
    if (find) {
      const f = unwrap(find[2], true);
      if (!f || f.rest) return null;
      const out = makeEquation(f.tex, "");
      return out && out.kind === "equation" && out.task.vars.length === 1 && out.task.vars[0] === find[1] ? out : null;
    }
    // Evaluation accepts only numeric expressions built from digits, roots, fractions, powers and pi.
    const ev = src.match(/^\s*(?:Tính(?:\s+giá\s+trị(?:\s+(?:của\s+)?biểu\s+thức(?:\s+sau(?:\s+đây)?)?(?:\s+[A-Za-z]\s*=)?)?)?|Evaluate|Compute)\s*:?\s*([\s\S]+?)\s*\.?\s*$/i);
    if (ev) {
      const f = unwrap(ev[1], true);
      if (!f || f.rest) return null;
      let tex = f.tex.trim();
      tex = tex.replace(/^[A-Z]\s*=\s*/, "");
      if (SCOUT_LABEL.test(tex)) return null;
      const commands = [...tex.matchAll(/\\([A-Za-z]+)/g)].map((m) => m[1]);
      if (commands.some((n) => !["sqrt", "frac", "dfrac", "tfrac", "pi", "left", "right", "cdot", "times"].includes(n))) return null;
      if (/[A-Za-z]/.test(tex.replace(/\\[A-Za-z]+/g, ""))) return null;
      const goal = scoutTex(tex);
      if (!goal) return null;
      return { kind: "evaluate", task: { id: "t1", part: "", kind: "evaluate", vars: [], goal, plain: "scout: evaluate" } };
    }
    // "Giải phương trình sau:" may put a bare formula on the next line.
    let f = unwrap(src, false);
    if (!f) {
      const colon = src.indexOf(":");
      if (colon > 0 && SCOUT_CMD.test(src.slice(0, colon + 1))) {
        f = { tex: src.slice(colon + 1).trim(), rest: src.slice(0, colon + 1).trim() };
      } else {
        const lines = src.split(/\r?\n/);
        if (lines.length !== 2 || !SCOUT_CMD.test(lines[0])) return null;
        f = { tex: lines[1].trim(), rest: lines[0].trim() };
      }
    }
    const cmd = f.rest.replace(/[.]\s*$/, "").trim().match(SCOUT_CMD);
    if (!cmd) return null;
    const what = (cmd[1] || cmd[2] || "").toLowerCase();
    return makeEquation(f.tex, what);
  }
  // the scout's solver run; resolves with {tasks, results} only when every result is exact, else null
  async function scoutRun(R, signal) {
    const sc = engineScout(R.ctx.problemRaw || R.ctx.problem);
    if (!sc || R.useAG === false) return null;
    const vi = isVi(R);
    sc.task.plain = { equation: vi ? "giải phương trình" : "solve the equation", inequality_solve: vi ? "giải bất phương trình" : "solve the inequality", system: vi ? "giải hệ phương trình" : "solve the system", evaluate: vi ? "tính giá trị biểu thức" : "evaluate the expression" }[sc.kind];
    R.scout = { kind: sc.kind, task: sc.task, t0: Date.now() };
    const out = await fastUntil(ALG.run({ mode: "solve", tasks: [sc.task], seconds: SCOUT.seconds }, (SCOUT.seconds + 20) * 1000), signal);
    const r = out && out.results && out.results[0];
    R.scout.status = r ? r.status : (out && out.status) || "none";
    R.scout.seconds = Math.round((Date.now() - R.scout.t0) / 100) / 10;
    return r && SCOUT_CERTAIN.includes(r.status) ? { tasks: [sc.task], results: [r] } : null;
  }
