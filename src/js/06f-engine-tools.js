
  // ---------- engine tools: small jobs Claude hands to the engines while it solves (2.2.0, plan E1) ----------
  // claude/engine-tools-plan.md Part A. sample() runs page tools between Claude's rounds: execute may be async, and
  // several calls in one round run at the same time (runtime contract 0.2.96). Every tool has a hard deadline and a
  // compact reply; results are cached per run; every call is logged in the checking panel. A tool round is one more
  // request that re-reads the prompt, so it is metered into R.usage (Deep's token budget sees it).
  const ENGINE_TOOLS = {
    deep: true,           // Deep's solve calls (attempt 1 and the escalated candidates) get the tools
    maxCalls: 6,          // tool calls per Claude call; later ones are refused with "write the answer now"
    seconds: { solve: 20, check: 15, sympy: 10, geo_check: 10, geo_prove: 15, geo_ideas: 1, numeric: 5 },
    resultChars: 2400     // one tool reply, at most
  };
  if (window.__TOOLS_TEST) Object.assign(ENGINE_TOOLS, window.__TOOLS_TEST);   // test pages only

  // the compact form of one solver result
  function toolSolverResult(r) {
    if (!r) return { status: "no answer" };
    const keep = {};
    ["status", "answer", "value", "certificate", "evidence", "counterexample", "solutions", "message", "output", "claim_status"].forEach((k) => {
      if (r[k] == null || r[k] === "") return;
      keep[k] = typeof r[k] === "string" ? r[k].slice(0, 400) : r[k];
    });
    if (Array.isArray(r.notes) && r.notes.length) keep.notes = r.notes.slice(0, 3).map((n) => String(n).slice(0, 160));
    return keep;
  }
  function toolClip(x) {
    const s = JSON.stringify(x);
    if (s.length <= ENGINE_TOOLS.resultChars) return x;
    return { truncated: true, json: s.slice(0, ENGINE_TOOLS.resultChars - 60) };
  }
  function toolDeadline(p, seconds, signal) {
    return new Promise((resolve) => {
      const t = setTimeout(() => resolve({ status: "timeout", message: "no answer within " + seconds + " s; go on without it" }), seconds * 1000);
      const off = () => { clearTimeout(t); resolve({ status: "cancelled" }); };
      if (signal) { if (signal.aborted) return off(); signal.addEventListener("abort", off, { once: true }); }
      Promise.resolve(p).then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); resolve({ status: "error", message: String((e && e.message) || e).slice(0, 200) }); });
    });
  }
  function geoToolsReady(R) { return !!(R.ag && R.ag.form && R.ag.form.construction && AG.state !== "failed"); }
  function algToolsReady() { return ALG.state !== "failed"; }

  // The tools for one Claude call. Returns { tools, prompt (the block to add to the prompt), wrap(opts), text(res) }.
  function engineTools(R, promptChars) {
    const st = R.engineTools = R.engineTools || { calls: 0, rounds: 0, cached: 0, timeouts: 0, seconds: 0, by: {} };
    const cache = R.toolCache = R.toolCache || new Map();
    const signal = R.ctl && R.ctl.signal;
    const geo = geoToolsReady(R), alg = algToolsReady();
    let used = 0, lastStart = -1e9, streamed = "", marks = [], outChars = 0;
    const log = (name, summary) => { R.toolLog.push([name, summary]); if (isSel(R)) renderToolLog(R); };
    const numeric = makeTools((name, summary) => log("numeric " + name, summary));
    const base = () => ({ construction: R.ag.form.construction, points: R.ag.form.points, facts: R.ag.form.facts, goal: R.ag.form.goal });
    const auxWith = (np) => (R.ag.aux || []).concat(np && np.construction && np.points ? [{ construction: String(np.construction), points: (Array.isArray(np.points) ? np.points : splitNames(String(np.points))).map(String), facts: String(np.facts || "") }] : []);
    const NEWPOINTS = { type: "object", description: "optional points not in the formal statement: {construction: python lines with the same helpers, points: [names], facts: 'defining facts'}", properties: { construction: { type: "string" }, points: { type: "array", items: { type: "string" } }, facts: { type: "string" } } };
    const list = [];
    if (alg) list.push({
      name: "solve",
      description: "Exact algebra engine (SymPy) for ONE task. kind: equation, system, inequality_solve, extremum, parameter, integer, prove, evaluate, sequence. Fields as in SymPy syntax: goal ('=' for equations), equations [..], vars ['x', 'a:positive', 'n:integer'], given [conditions], want (min|max; for parameter: has_solution|count|unique|all_x|exists_x), param. Returns status (solved_exact, proven, value_exact, false, holds_numerically, unknown, timeout), answer, certificate or counterexample. Only proven/solved_exact/value_exact are certain.",
      inputSchema: { type: "object", properties: { kind: { type: "string" }, goal: { type: "string" }, equations: { type: "array", items: { type: "string" } }, vars: { type: "array", items: { type: "string" } }, given: { type: "array", items: { type: "string" } }, want: { type: "string" }, param: { type: "string" } }, required: ["kind"] },
      run: async (input) => {
        const task = Object.assign({}, input, { id: "tool", part: "", plain: String(input.plain || input.goal || "").slice(0, 120) });
        const s = ENGINE_TOOLS.seconds.solve;
        const out = await toolDeadline(ALG.run({ mode: "solve", tasks: [task], seconds: s }, (s + 15) * 1000), s + 5, signal);
        const r = toolSolverResult(out && out.results ? out.results[0] : out);
        return [r, (input.kind || "?") + " " + String(input.goal || (input.equations || []).join("; ")).slice(0, 80) + " → " + r.status + (r.answer ? " " + String(r.answer).slice(0, 60) : "")];
      }
    });
    if (alg) list.push({
      name: "check",
      description: "Check up to 10 claimed equalities or inequalities exactly, in one batch: each {claim: 'a**2 + b**2 >= 2*a*b' or 'sqrt(2)*sqrt(8) = 4', vars: ['a', 'b:positive'], given: [conditions]}. Returns per claim: proven, false (with a counterexample), numeric (held at many sample points, not proven) or unchecked.",
      inputSchema: { type: "object", properties: { claims: { type: "array", maxItems: 10, items: { type: "object", properties: { claim: { type: "string" }, vars: { type: "array", items: { type: "string" } }, given: { type: "array", items: { type: "string" } } }, required: ["claim"] } } }, required: ["claims"] },
      run: async (input) => {
        const claims = (Array.isArray(input.claims) ? input.claims : []).slice(0, 10).filter((c) => c && c.claim);
        if (!claims.length) throw new Error("Pass claims: [{claim, vars, given}]");
        const s = ENGINE_TOOLS.seconds.check;
        const out = await toolDeadline(ALG.run({ mode: "solve", tasks: claims.map((c, i) => ({ id: "c" + i, part: "", kind: "prove", goal: String(c.claim), vars: c.vars || [], given: c.given || [], plain: String(c.claim).slice(0, 80) })), seconds: s }, (s + 15) * 1000), s + 5, signal);
        const word = (r) => !r ? "unchecked" : r.status === "proven" || r.status === "proven_none" ? "proven" : r.status === "false" ? "false" : r.status === "holds_numerically" ? "numeric" : "unchecked";
        const res = claims.map((c, i) => { const r = out && out.results && out.results[i]; const o = { claim: String(c.claim).slice(0, 160), result: word(r) }; if (r && r.counterexample) o.counterexample = r.counterexample; if (r && r.certificate) o.certificate = String(r.certificate).slice(0, 120); return o; });
        return [{ results: res, status: out && out.status === "timeout" ? "timeout" : "done" }, res.map((x) => x.result).join(", ")];
      }
    });
    if (alg) list.push({
      name: "sympy",
      description: "Run a short exact Python program (SymPy imported as from sympy import *, plus math, itertools, fractions; no files, no network) in the student's browser, " + ENGINE_TOOLS.seconds.sympy + " s cap. Set the variable answer; print at most a few lines. Use it for a computation that is long or error-prone by hand.",
      inputSchema: { type: "object", properties: { code: { type: "string" }, purpose: { type: "string" } }, required: ["code"] },
      run: async (input) => {
        const s = ENGINE_TOOLS.seconds.sympy;
        const out = await toolDeadline(ALG.run({ mode: "solve", tasks: [{ id: "py", part: "", kind: "code", code: String(input.code || ""), plain: String(input.purpose || "").slice(0, 120) }], seconds: s }, (s + 15) * 1000), s + 5, signal);
        const r = toolSolverResult(out && out.results ? out.results[0] : out);
        return [r, String(input.purpose || "program").slice(0, 60) + " → " + r.status + (r.answer != null ? " " + String(r.answer).slice(0, 60) : "")];
      }
    });
    if (geo) list.push({
      name: "geo_check",
      description: "Exact check of up to 10 geometry claims in THIS problem's figure (rebuilt at random positions in exact arithmetic), in milliseconds. Each claim is ONE AlphaGeometry predicate on the formal point names: coll a b c, para a b c d, perp a b c d, cong a b c d, cyclic a b c d, eqangle a b c d e f g h, eqratio a b c d e f g h, aconst a b c d 1pi/3, rconst a b c d 1/2, midp m a b. Returns true / false / degenerate / unknown per claim.",
      inputSchema: { type: "object", properties: { claims: { type: "array", maxItems: 10, items: { type: "string" } }, newpoints: NEWPOINTS }, required: ["claims"] },
      run: async (input) => {
        const claims = (Array.isArray(input.claims) ? input.claims : []).slice(0, 10).map((c) => String(c).trim()).filter(Boolean);
        if (!claims.length) throw new Error("Pass claims: ['perp a b c d', …]");
        const out = await toolDeadline(AG.run(Object.assign(base(), { mode: "exact", goals: claims, aux: auxWith(input.newpoints) }), 60000), ENGINE_TOOLS.seconds.geo_check, signal);
        if (!out || out.status !== "done") return [{ status: (out && out.status) || "no answer", message: out && out.message ? String(out.message).slice(0, 200) : undefined }, "→ " + ((out && out.status) || "no answer")];
        const res = claims.map((c, i) => ({ claim: c, result: (out.results[i] || {}).status || "unknown" }));
        return [{ results: res, exact: !!out.exact }, res.map((x) => x.claim + ": " + x.result).join(" · ")];
      }
    });
    if (geo) list.push({
      name: "geo_prove",
      description: "Synthetic deduction engine (AlphaGeometry 2 DDAR) on THIS figure: tries to prove ONE predicate from the givens, optionally assuming extra predicates you name (assume) and with new points. Returns proven / not_proven / goal_false. A proof that used assume is only as good as the assumed facts.",
      inputSchema: { type: "object", properties: { goal: { type: "string" }, assume: { type: "array", maxItems: 6, items: { type: "string" } }, newpoints: NEWPOINTS }, required: ["goal"] },
      run: async (input) => {
        const s = ENGINE_TOOLS.seconds.geo_prove;
        const assume = (Array.isArray(input.assume) ? input.assume : []).map(String).filter(Boolean).slice(0, 6);
        const job = Object.assign(base(), { goal: String(input.goal || ""), aux: auxWith(input.newpoints), closure_seconds: s });
        if (assume.length) job.facts = [job.facts].concat(assume).filter(Boolean).join(", ");
        const out = await toolDeadline(AG.run(job, (s + 20) * 1000), s + 5, signal);
        const r = { status: (out && out.status) || "no answer" };
        if (out && out.message) r.message = String(out.message).slice(0, 200);
        if (out && out.value_deg) r.value_deg = out.value_deg;
        if (assume.length) r.assumed = assume;
        return [r, String(input.goal).slice(0, 60) + (assume.length ? " (assuming " + assume.length + ")" : "") + " → " + r.status];
      }
    });
    if (geo && ((R.ag.lemmas || []).length || (R.ag.mineAux || []).length || (R.ag.goals || []).some((g) => g.chain || g.method === "porism"))) list.push({
      name: "geo_ideas",
      description: "Instant: the lemmas the engine found to hold in THIS figure (beyond the givens, ranked most useful first), the auxiliary points ranked by how many coincidences they create, and any synthetic route the engine found. Use it when you need the key idea.",
      run: async () => {
        // with porism's proofs at hand the solving starts before the lemma mining is done: wait for it here
        if (R.mining) await Promise.race([R.mining, new Promise((res) => setTimeout(res, 8000))]);
        const lem = (R.ag.lemmas || []).filter((l) => l && l.pred && l.status !== "known").slice(0, 10).map((l) => ({ pred: l.pred, say: l.text }));
        const aux = (R.ag.mineAux || []).slice(0, 6).map((a) => ({ construction: a.construction, points: a.points, facts: a.facts, why: a.why || a.text }));
        const routes = (R.ag.goals || []).filter((g) => g.chain).map((g) => ({ part: g.part, status: g.chain.status, steps: (g.chain.steps || []).slice(0, 6).map((x) => x.text || x.lemma) }));
        return [{ lemmas: lem, aux_points: aux, routes }, lem.length + " lemmas, " + aux.length + " points"];
      }
    });
    if (researchReady(R)) list.push(researchTool(R, signal));   // 2.9.0: look up a missing fact (06g)
    list.push({
      name: "numeric",
      description: "Numeric tests in math.js syntax. op 'evaluate': items [{expr, vars}] (≤ 40); op 'sign_scan': expr, variable, from, to (sign runs of a one-variable expression); op 'integrate': expr, variable, from, to. Evidence only, never a proof.",
      inputSchema: { type: "object", properties: { op: { type: "string", enum: ["evaluate", "sign_scan", "integrate"] }, items: { type: "array" }, expr: { type: "string" }, variable: { type: "string" }, from: { type: "number" }, to: { type: "number" } }, required: ["op"] },
      run: async (input) => {
        if (!window.math) throw new Error("numeric tests are not available");
        const t = numeric.find((x) => x.name === String(input.op || "evaluate"));
        if (!t) throw new Error("op must be evaluate, sign_scan or integrate");
        return [t.execute(input), null];
      }
    });
    const tools = list.map((T) => ({
      name: T.name, description: T.description, inputSchema: T.inputSchema,
      async execute(input) {
        input = input && typeof input === "object" ? input : {};
        const now = performance.now();
        marks.push(streamed.length);
        if (now - lastStart > 300) {   // a new tool round: one more request that re-reads the prompt and what came back
          st.rounds++;
          const u = R.usage = R.usage || { calls: 0, tin: 0, tout: 0, saved: 0 };
          u.tin += Math.round((promptChars + streamed.length + outChars) / 3.2);
          u.rounds = (u.rounds || 0) + 1;
          if (isSel(R)) renderUsage(R);
        }
        lastStart = now;
        if (used >= ENGINE_TOOLS.maxCalls) throw new Error("The tool budget for this answer is used up: write the answer now, without more tool calls.");
        used++; st.calls++;
        st.by[T.name] = (st.by[T.name] || 0) + 1;
        const key = T.name + " " + JSON.stringify(input);
        let res, summary;
        if (cache.has(key)) { st.cached++; [res, summary] = cache.get(key); summary = summary && summary + " (cached)"; }
        else {
          [res, summary] = await T.run(input);
          if (res && res.status === "timeout") st.timeouts++;
          else cache.set(key, [res, summary]);
        }
        st.seconds += (performance.now() - now) / 1000;
        if (summary) log("engine " + T.name, summary);
        const out = toolClip(res);
        outChars += JSON.stringify(out).length;
        return out;
      }
    }));
    const names = list.map((T) => T.name);
    const prompt = [
      "ENGINE TOOLS (optional; at most " + ENGINE_TOOLS.maxCalls + " calls; several in one turn run at the same time): " + names.join(", ") + ". Call one when it REPLACES guessing or a long hand computation: solve or check an equation, inequality or value exactly, run a short SymPy computation" + (geo ? ", test geometry claims in the figure (geo_check), try a deduction (geo_prove), or get the lemmas and auxiliary points the engine found (geo_ideas)" : "") + (names.includes("research") ? ", or look up a fact, lemma, formula or known result you are really missing (research: only when one is missing; its web results are unverified, so check them and never cite them as proven)" : "") + ". Batch claims into one call. Do not call a tool for what you are already sure of. Write nothing before or between tool calls; after the last one write the complete answer in the required format. Never mention the tools in the solution: it must stand on its own as an answer-key solution.",
      geo ? "FORMAL STATEMENT for the geometry tools (use exactly these lowercase point names):\n" + formalText(R.ag.form, R.ag.aux || []) : ""
    ].filter(Boolean).join("\n");
    return {
      tools, names, prompt,
      // the call's options with the tools and the stream watcher (a call with tools may not be cached)
      wrap(opts) {
        const o = Object.assign({}, opts || {}, { tools });
        if (o.cache !== false) delete o.cache;
        const inner = o.onText;
        o.onText = (u) => { streamed = u.text; if (inner) inner(u); };
        return o;
      },
      // the text written after the last tool call (text before or between tool rounds is dropped)
      text(res) {
        const t = String((res && res.text) || "");
        if (!marks.length) return t;
        const cut = Math.max(...marks);
        const tail = t.slice(cut).trim();
        return tail.length > 40 ? tail : t;
      }
    };
  }
  // One Claude call with the engine tools; without them when the view can't run tools.
  async function sampleWithTools(R, call, prompt, opts) {
    if (!canTools) return call(prompt, opts);
    const T = engineTools(R, prompt.length);
    const full = prompt + "\n\n" + T.prompt;
    try {
      const res = await call(full, T.wrap(opts));
      return Object.assign({}, res, { text: T.text(res), toolsUsed: true });
    } catch (e) {
      if (e && e.code === "tools_unavailable") { canTools = false; return call(prompt, opts); }
      throw e;
    }
  }
