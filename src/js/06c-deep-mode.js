  // ---------- Deep thinking v2 (2.0.0): SOLVE FIRST, then make it beautiful ----------
  // The owner's complaint (11 Dec 2026): Deep v1 spent 30–40 calls before it had ANY verified solution and still failed an
  // olympiad geometry problem that Normal mode had solved the day before. v2 (research: claude/deep-v2-brief.md):
  //  0. What the student knows + the engines, exactly as Normal mode (readBackground, solverOnly / engineStages).
  //  1. STAGE 1, solve first, escalating step by step and stopping at the first verified solution:
  //     attempt 1 = Normal's own path (the main solve, reviewer B's independent re-solve, the engine step check, reviewers
  //       A ∥ B, the DeepSeekMath-V2 meta-verifier, one located repair), so Deep is never weaker than Normal. In parallel,
  //       NuminaMath-style tool-integrated reasoning: Claude writes small SymPy programs that run in the Pyodide worker
  //       (coordinates for geometry, two independent computations of an answer for a self-consistency vote); their
  //       results go to the reviewers and to any later attempt.
  //     attempts 2–3 (only if attempt 1 isn't verified) = ONE planning call proposes differently-planned approaches,
  //       always with a "sure route" (coordinates, complex numbers, trigonometric or algebraic bashing); DEEP.escalate of
  //       them are solved in parallel, each checked by the engines and a verifier (at most one repair); the most elegant
  //       verified one gets the same final review as Normal (engines, A ∥ B, meta-verifier, one repair).
  //  2. STAGE 2, only if the budget allows: one polishing call (shorter / more elegant, in the chosen presentation
  //     style); a rewrite is kept only if the engines and a verifier pass it and the step check finds no false step.
  //  A per-problem budget in estimated tokens (DEEP.tokenBudget) and a hard cap on calls (DEEP.maxCalls); optional work
  //  stops early when the budget is spent. The answer-key style sets the presentation only, never the knowledge.
  const DEEP = {
    version: 2,
    maxCalls: 24,          // hard cap on Claude calls for one problem (background, engines' translation and step checks included)
    tokenBudget: 200000,   // estimated tokens (in + out) for one problem; optional work stops when it would go past it
    callTokens: 9000,      // a typical call's estimated tokens, to pace the optional work
    reserve: 3,            // calls kept back for the final review of an escalated solution
    reserveTokens: 25000,
    stage2Tokens: 30000,   // stage 2 (beautify) runs only if at least this many tokens are left
    approaches: 4,         // the planner's approaches kept for attempts 2 and 3
    escalate: 2,           // approaches solved in parallel per escalated attempt
    attempts: 3,           // attempt 1 = Normal's path, then at most 2 differently-planned attempts
    newApproaches: 1,      // at most this many approaches may use methods beyond what the student knows
    repairRounds: 1,       // per escalated candidate
    polishRounds: 1,
    polishVerifies: 2,     // rewrites verified in the polishing round (shortest first)
    alternatives: 2,       // other verified solutions shown under "Other ways to solve it" (not in the answer-key style)
    tir: true,             // NuminaMath-style tool-integrated reasoning in attempt 1
    tirPrograms: 3,
    tirSeconds: 15,
    parallel: 5,           // Claude calls in flight at once
    engineSeconds: 20,     // algebra solver budget per check
    strong: { effort: "high" },    // the model picked in Settings: main solve, planner, solvers, verifier, polish
    light: { effort: "medium" }    // lightOptsFor (Sonnet when "Save usage" is on): computing programs, elegance judge
  };
  if (window.__DEEP_TEST) Object.assign(DEEP, window.__DEEP_TEST);   // test pages only (dev-tests/e2e_deep_mode.py lowers the caps)
  const DEEP_STAGES = [
    ["background", "Đọc những gì bạn đã học, máy tính toán", "Reading what you know; the engines work"],
    ["solve", "Giải chắc trước (đường của chế độ Bình thường, kèm chương trình tính)", "Solving first (Normal's path, with computing programs)"],
    ["check", "Máy kiểm và 2 người kiểm duyệt", "Engines and 2 reviewers check it"],
    ["escalate", "Chưa đạt: thử cách giải khác", "Not verified yet: other approaches"],
    ["polish", "Làm đẹp lời giải đã đúng", "Making the verified solution elegant"],
    ["final", "Kiểm lại bản cuối", "Checking the final text"]
  ];

  // ---------- counting and pacing: calls and estimated tokens ----------
  function deepUsed(R) { return ((R.usage && R.usage.calls) || 0) + ((R.deep && R.deep.inflight) || 0); }
  function deepTok(R) { const u = R.usage || {}; return (u.tin || 0) + (u.tout || 0); }
  function deepLeft(R) { return DEEP.maxCalls - deepUsed(R); }
  function deepTokLeft(R) { return DEEP.tokenBudget - deepTok(R); }
  // spare calls for optional work (escalation, repairs, elegance, polishing), keeping the reserve for the final check
  function deepSpare(R) { return Math.min(deepLeft(R) - DEEP.reserve, Math.floor((deepTokLeft(R) - DEEP.reserveTokens) / DEEP.callTokens)); }
  async function deepCall(R, prompt, opts) {
    const D = R.deep;
    if (deepUsed(R) >= DEEP.maxCalls || deepTok(R) >= DEEP.tokenBudget * 1.25) { D.capHit = true; throw { code: "deep_cap" }; }
    while (D.inflight >= DEEP.parallel) { await sleep(60); if (R.ctl && R.ctl.signal.aborted) throw { code: "cancelled" }; }
    D.inflight++; D.calls++;
    deepRender(R);
    try { return await sample(prompt, Object.assign({ __run: R.id, signal: R.ctl.signal }, opts)); }
    finally { D.inflight--; deepRender(R); }
  }
  const deepStrong = (R, extra) => modelOptsFor(R, Object.assign({}, DEEP.strong, { __deep: true }, extra || {}));
  const deepLight = (R, extra) => lightOptsFor(R, Object.assign({}, DEEP.light, extra || {}));
  const deepAsk = (R) => (prompt, opts) => deepCall(R, prompt, opts);
  // a solve or repair call, with the engine tools when they are on (06f)
  const deepSolveCall = (R, prompt, opts) => (ENGINE_TOOLS.deep ? sampleWithTools(R, (p, o) => deepCall(R, p, o), prompt, opts) : deepCall(R, prompt, opts));
  const dl = (R, vi, en) => (isVi(R) ? vi : en);
  const DEEP_SPIRIT = "The goal is the BEST solution: the shortest, cleanest, most creative correct one, in the spirit of Lê Bá Khánh Trình's special-prize solution at IMO 1979 — a short, clever argument that makes the problem look easy, not a long calculation that happens to work.";

  // ---------- shared prompt pieces ----------
  function deepEngineFacts(ctx, noProof) {
    const t = [ctx.agText, ctx.algText, ctx.solverText, ctx.provenFacts, noProof ? "" : ctx.knownProof, ctx.tirText].filter(Boolean).join("\n\n");
    return t ? t + "\n" : "";
  }
  function deepKnown(ctx) {
    return noLimits(ctx)
      ? "NO LIMITS: every method counts as known. Use the most effective and suitable one, and explain each idea it needs."
      : "Build the solution only from what the student knows (profile" + (ctx.matsDigest ? " and their materials" : "") + "), with their curriculum's methods, names and notation.";
  }
  function deepTaskList(tasks) {
    return tasks.map((t, i) => "- " + (t.part ? t.part + ") " : (tasks.length > 1 ? "task " + (i + 1) + ": " : "")) + "[" + t.kind + "] " + (t.plain || t.goal || "") + (t.goal ? "  (" + t.goal + ")" : "")).join("\n");
  }
  // the main solution as the reviewers and the verifier read it
  function deepText(R, C) {
    return ["## Key idea", C.idea || "", "", "## Answer", C.answer || "", "", "## Solution", C.solution || ""].join("\n");
  }
  function deepEngineReport(R, C) {
    const E = C.engine || {};
    const rows = [];
    (E.answer || []).forEach((j) => rows.push("- the final answer" + (j.part ? " (part " + j.part + ")" : "") + ": " + (j.v === "pass" ? "AGREES WITH THE ENGINE" : j.v === "fail" ? "FALSE" : "not settled") + " — " + j.note));
    (E.steps || []).forEach((st) => rows.push("- step " + st.n + " (" + (st.say || "") + "): " + (STEP_WORDS[st.status] || st.status) + (st.note ? " — " + st.note : "")));
    if (!rows.length) return R.useAG === false ? "ENGINE CHECKS: the engines are switched off for this run." : "ENGINE CHECKS: nothing in this solution could be checked by the engines.";
    return "ENGINE CHECKS OF THIS SOLUTION (exact algebra solver and figure tests in the student's browser; FALSE means a counterexample or an exact failure, and the solution must not pass while it has one):\n" + rows.join("\n");
  }

  // ---------- 1. planning ----------
  function deepPlanPrompt(ctx, research, tried) {
    return [
      "You plan solutions for a mathematics tutor in DEEP THINKING mode. " + DEEP_SPIRIT,
      "Do NOT solve the problem here: propose approaches. Each approach will be solved separately by another call.",
      (tried || []).length ? "ALREADY TRIED, NOT VERIFIED (propose approaches that avoid these problems; a different route, not a patch):\n" + tried.map((t) => "- " + t).join("\n") + "\n" : "",
      "",
      profileBlock(ctx, true),
      stuckBlock(ctx.stuck),
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      deepEngineFacts(ctx),
      research ? "WEB RESEARCH (excerpts found by a web search; incomplete and possibly WRONG; hints only):\n" + research.slice(0, 6000) + "\n" : "",
      "TASK: propose 5 or 6 genuinely different approaches, one after another. Each comes from a different METHOD FAMILY (for example: synthetic or angle chasing, a transformation such as reflection, rotation, homothety or inversion, power of a point, trigonometry, coordinates, vectors or complex numbers; a substitution, a factorisation, a classical inequality, SOS, monotonicity or convexity, Vieta, an invariant or extremal argument, induction, counting in two ways, parity or modular arithmetic) and rests on a key idea different from every approach before it: a different route, not a rewording or a reordering of the same computation. For each, think whether it really works and how short its cleanest write-up would be.",
      noLimits(ctx)
        ? "NO LIMITS: every method counts as known (fits \"known\"); order the approaches from the shortest and clearest."
        : "Order them: first the approaches built ONLY from what the student knows (fits \"known\"), the most elegant first; then at most two that need an idea beyond it (fits \"new: <the idea, and the grade or chapter that teaches it>\").",
      ctx.pure
        ? pureRules(ctx) + " So EVERY approach here must be synthetic (no coordinate, vector or complex-number family). The SURE ROUTE is the synthetic route through the engine's verified lemmas and its synthetic route when they are listed above (prove each lemma, then conclude); put \"sure route\" in its family."
        : "At least one approach must be a SURE ROUTE: a computational method that always works for this kind of problem, even if long (geometry: coordinates, complex numbers, barycentric or trigonometric computation; algebra: a substitution then SOS, a case split or a direct computation); put \"sure route\" in its family.",
      "Then choose 3 or 4 of them to try, best first: the most likely to give a VERIFIED solution first (a sure route among the first two), and the most different from each other" + (noLimits(ctx) ? "." : ", \"known\" ones first (at most one \"new\" one, and only if it is much shorter or the only sure route)."),
      "",
      "OUTPUT exactly these tags and nothing else:",
      "<problem>the problem restated precisely, in one to three lines</problem>",
      "<approaches>a JSON array, one object per approach: {\"id\": 1, \"family\": \"the method family, a few words\", \"title\": \"a short name\", \"idea\": \"the key idea in one sentence\", \"sketch\": \"the decisive steps in two to four short sentences\", \"fits\": \"known\" or \"new: …\", \"lines\": the estimated number of lines of the cleanest write-up, \"lemma\": null or an engine task for the approach's key claim ({\"kind\": \"prove\", \"vars\": [\"a:positive\", …], \"goal\": \"…\", \"given\": […]} or {\"kind\": \"evaluate\", \"goal\": \"…\", \"claim\": \"…\"}; SymPy syntax: * products, ** powers, sqrt(), pi)}</approaches>",
      "<keep>a JSON array of the ids to try, best first, e.g. [2, 1, 5]</keep>",
      "",
      "Write <problem> and the family, title, idea and sketch in " + ctx.lang + ". Math in LaTeX with $...$ (never \\( \\))."
    ].join("\n");
  }
  function deepJSON(s) { try { return JSON.parse(String(s || "").replace(/^```(?:json)?|```$/g, "").trim()); } catch (e) { return undefined; } }
  function deepParsePlan(text) {
    let list = deepJSON(tag(text, "approaches"));
    list = Array.isArray(list) ? list.filter((a) => a && typeof a === "object" && (a.idea || a.title)).slice(0, 6) : [];
    list = list.map((a, i) => {
      const fits = String(a.fits || "known").trim();
      return { id: a.id != null ? a.id : i + 1, family: String(a.family || "").trim(), title: String(a.title || a.family || "").trim(), idea: String(a.idea || "").trim(), sketch: String(a.sketch || "").trim(), isNew: /^new\b/i.test(fits), why: fits.replace(/^new\s*:?\s*/i, "").replace(/^known\b/i, "").trim(), lines: parseInt(a.lines, 10) || 0, lemma: a.lemma && typeof a.lemma === "object" && a.lemma.kind ? a.lemma : null };
    });
    let keep = deepJSON(tag(text, "keep"));
    keep = Array.isArray(keep) ? keep.map(String) : [];
    return { problem: tag(text, "problem"), list, keep };
  }
  // the approaches to solve: the planner's choice, at most one per family, allowed ones first, at most DEEP.newApproaches new ones
  function deepChoose(R, plan, lemmaFalse) {
    const nl = noLimits(R.ctx);
    const fam = (a) => a.family.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    const byId = new Map(plan.list.map((a) => [String(a.id), a]));
    const order = plan.keep.map((k) => byId.get(k)).filter(Boolean).concat(plan.list);
    const out = [], fams = new Set();
    let news = 0;
    const take = (a, strict) => {
      if (out.includes(a) || out.length >= DEEP.approaches || lemmaFalse.has(a)) return;
      if (strict && fams.has(fam(a)) && fam(a)) return;
      if (a.isNew && !nl && news >= DEEP.newApproaches) return;
      out.push(a); fams.add(fam(a)); if (a.isNew && !nl) news++;
    };
    order.filter((a) => nl || !a.isNew).forEach((a) => take(a, true));
    order.forEach((a) => take(a, true));
    if (out.length < 3) order.forEach((a) => take(a, false));
    if (out.length < 3) plan.list.filter((a) => lemmaFalse.has(a)).forEach((a) => { if (out.length < 3 && !out.includes(a)) out.push(a); });
    return out.slice(0, DEEP.approaches);
  }
  async function deepPlan(R, research, tried) {
    const D = R.deep;
    const res = await deepCall(R, deepPlanPrompt(R.ctx, research, tried), deepStrong(R));
    const plan = deepParsePlan(res.text);
    if (!plan.list.length) throw { code: "deep_plan" };
    D.problem = plan.problem;
    // the engines test each approach's key lemma: an approach built on a false claim is not tried
    const lemmaFalse = new Set();
    const withLemma = plan.list.filter((a) => a.lemma);
    if (withLemma.length && R.useAG !== false) {
      const out = await fastUntil(ALG.run({ mode: "solve", tasks: withLemma.map((a, i) => Object.assign({}, a.lemma, { id: "l" + i })), seconds: 10 }, 60000), R.ctl.signal);
      if (R.ctl.signal.aborted) throw { code: "cancelled" };
      withLemma.forEach((a, i) => {
        const r = out && out.results && out.results[i];
        if (!r) return;
        const st = {}; applyStepResult(st, r);
        a.lemmaStatus = st.status; a.lemmaNote = st.note;
        if (st.status === "false") lemmaFalse.add(a);
      });
    }
    D.approaches = plan.list;
    const chosen = deepChoose(R, plan, lemmaFalse);
    D.queue = chosen;   // solved a few at a time by deepEscalate, best first
    deepRender(R);
  }

  // ---------- 2. solving one approach ----------
  function deepSolvePrompt(ctx, ap, tasks) {
    const nl = noLimits(ctx);
    return [
      "You are an outstanding, careful mathematics teacher in DEEP THINKING mode. " + DEEP_SPIRIT,
      "",
      profileBlock(ctx, true),
      stuckBlock(ctx.stuck),
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      deepEngineFacts(ctx),
      "YOUR APPROACH (solve the problem with this approach only; the other approaches are tried separately):",
      "- Method family: " + ap.family,
      "- Key idea: " + ap.idea,
      ap.sketch ? "- Sketch: " + ap.sketch : "",
      "",
      ap.isNew && !nl
        ? "This approach uses an idea beyond what the student knows (" + (ap.why || "see the profile") + "). Use it, name it in bold where it is used, and mark it as new in <methods>. Everything else comes from what the student knows."
        : deepKnown(ctx) + (nl ? "" : " If a step truly needs more, use it and mark it as new in <methods>."),
      ctx.matsDigest ? "The student's own materials come first: follow MATERIALS FIRST above." : "",
      "",
      RULES,
      "",
      "WRITE-UP: the shortest complete, rigorous solution along this approach. Every line states a new fact; routine algebra goes in one line; well-known results of the student's curriculum are quoted by name, not re-proved; never restate the givens. Every step that isn't immediate still gets its reason.",
      ctx.examStyle ? "\n" + examStyleBlock(ctx) + "\n" : "",
      keyRules(ctx),
      pureRules(ctx),
      NO_TOOL_TALK,
      "If this approach truly cannot work, write only <dead_end>why, in one or two sentences</dead_end>.",
      tasks.length ? "\nENGINE TASKS (the algebra engine checks your final answer against these):\n" + deepTaskList(tasks) : "",
      "",
      "OUTPUT exactly these tags, in this order, and nothing else:",
      "<idea>the key idea in one sentence</idea>",
      "<answer>the final answer in one or two lines (for a proof: what is proved)</answer>",
      "<solution>" + (ctx.examStyle ? "the exam-style write-up described above (" + (ctx.examGeo ? "figure block first, then " : "") + "the parts line by line)" : "numbered steps '1. …', each one or two short sentences; name a theorem or technique in **bold** when a step uses one") + "</solution>",
      "<methods>one line per method the solution uses: '- name | known' or '- name | new: why it is needed'</methods>",
      tasks.length ? "<claim>the answer for the engine, one line per engine task above (start each line with the part letter and ')' when there are several): equation, system, integer → \"x = 2; x = -3\" (the word none if there is no solution); evaluate, sequence, extremum → the value; inequality_solve, parameter → a SymPy set such as Union(Interval.open(-oo, -2), Interval(1, oo)); prove → an empty line</claim>" : "",
      ctx.stuck ? "<stuck>two or three sentences on exactly the difficulty the student described, pointing to the step that resolves it</stuck>" : "",
      "<checks>a JSON array (may be []) of at most 5 key steps an engine can test: {\"step\": n, \"task\": {…}} for an equality, inequality or value claimed in step n" + (ctx.examStyle ? " (n = the line number of the write-up, not counting a figure block)" : "") + " (kind prove with its conditions in \"given\", or kind evaluate with \"claim\"; vars with domains; SymPy syntax)" + (ctx.examGeo ? ", or {\"step\": n, \"pred\": \"perp A H B C\"} for a fact about the points of your figure block (coll A B C · para A B C D · perp A B C D · cong A B C D · cyclic A B C D · eqangle A B C D E F · eqratio A B C D E F G H · midp M A B · between A B C · oncircle O A B · tangent O A B C)" : "") + "</checks>",
      "",
      NO_FILLER,
      "Math in LaTeX with $...$ and $$...$$ (never \\( \\) or \\[ \\]). Write <idea>, <answer>, <solution>" + (ctx.stuck ? ", <stuck>" : "") + " and the method names in " + ctx.lang + "."
    ].join("\n");
  }
  function deepParseSolution(text) {
    text = String(text || "");
    const methods = tag(text, "methods").split("\n").map((l) => l.replace(/^\s*[-*•]\s*/, "").trim()).filter(Boolean).map((l) => {
      const i = l.indexOf("|"), rest = i < 0 ? "" : l.slice(i + 1).trim();
      return { name: (i < 0 ? l : l.slice(0, i)).trim(), isNew: /^new\b/i.test(rest), why: rest.replace(/^new\s*:?\s*/i, "").replace(/^known\b/i, "").trim() };
    });
    let checks = deepJSON(tag(text, "checks"));
    checks = Array.isArray(checks) ? checks.filter((c) => c && (c.pred || (c.task && typeof c.task === "object" && c.task.kind))).slice(0, 5) : [];
    const claim = /<claim>/i.test(text) ? tag(text, "claim") : "";
    return {
      dead: tag(text, "dead_end"), idea: tag(text, "idea"), answer: tag(text, "answer"), solution: cleanFiller(tag(text, "solution")),
      methods, claimLines: claim ? claim.split("\n").map((l) => l.trim()) : null, checks, stuck: tag(text, "stuck"), raw: text
    };
  }
  const deepLen = (C) => String(C.solution || "").replace(/```\s*(?:figure|hinhve)[\s\S]*?```/gi, "").replace(/\s+/g, " ").trim().length;
  const deepIsNew = (R, C) => !noLimits(R.ctx) && ((C.methods || []).some((m) => m.isNew) || !!(C.ap && C.ap.isNew && !(C.methods || []).length));

  // the engines check one written solution: its answer (against the engine tasks of stage 0) and the steps it marked
  function deepTasks(R) { return R.solver && R.solver.tasks ? R.solver.tasks.filter((t) => t && t.kind).slice(0, 6) : []; }
  async function deepEngineCheck(R, C) {
    const E = { answer: [], steps: [], fails: [] };
    C.engine = E;
    const signal = R.ctl.signal;
    const tasks = R.useAG === false ? [] : deepTasks(R);
    const P = { tasks, claimLines: C.claimLines || [] };
    const claims = tasks.map((t, i) => fastClaim(P, i));
    const ansJob = tasks.length ? ALG.run({ mode: "solve", tasks: tasks.map((t, i) => Object.assign({}, t, { id: "d" + i }, claims[i] && !fastIsNone(claims[i]) && !/^(prove|inequality|identity)$/i.test(t.kind) ? { claim: claims[i] } : {})), seconds: DEEP.engineSeconds }, (DEEP.engineSeconds + 40) * 1000) : null;
    const algChecks = R.useAG === false ? [] : (C.checks || []).filter((c) => c.task && c.task.kind);
    const stepJob = algChecks.length ? ALG.run({ mode: "solve", tasks: algChecks.map((c, i) => Object.assign({}, c.task, { id: "c" + i })), seconds: DEEP.engineSeconds }, (DEEP.engineSeconds + 40) * 1000) : null;
    const fig = (C.checks || []).some((c) => c.pred) ? solutionFigure(C.solution) : null;
    const [ans, stp] = await Promise.all([ansJob ? fastUntil(ansJob, signal) : null, stepJob ? fastUntil(stepJob, signal) : null]);
    if (signal.aborted) throw { code: "cancelled" };
    tasks.forEach((t, i) => {
      const r = ans && ans.results && ans.results[i];
      const j = r ? fastJudge(t, claims[i], r) : { v: "open", note: "the engine didn't answer" };
      E.answer.push(Object.assign({ part: t.part || "", engine: "SymPy" }, j));
      if (j.v === "fail") E.fails.push("[Critical Error] (engine) the final answer" + (t.part ? " of part " + t.part : "") + " " + (claims[i] || C.answer || "") + ": " + j.note);
    });
    (C.checks || []).forEach((c) => {
      const n = parseInt(c.step, 10) || 0;
      const st = { n, say: (c.task && c.task.plain) || c.pred || (c.task && c.task.goal) || "", check: c.pred ? "geo" : "alg", task: c.task || null, pred: c.pred || "" };
      if (c.pred) Object.assign(st, fig ? checkGeoStep(c.pred, fig) : { status: "unchecked", note: "no figure to check it in" }, { engine: "figure" });
      else {
        const k = algChecks.indexOf(c), r = stp && stp.results && stp.results[k];
        if (r) applyStepResult(st, r); else Object.assign(st, { status: "unchecked", note: R.useAG === false ? "engines off" : "the engine didn't answer" });
        st.engine = "SymPy";
      }
      E.steps.push(st);
      if (st.status === "false") E.fails.push("[Critical Error] (engine) step " + n + " (" + st.say + "): FALSE — " + st.note);
      if (st.status === "config") E.fails.push("[Justification Gap] (engine) step " + n + " (" + st.say + "): " + st.note);
    });
    return E;
  }

  // ---------- 3. verify (list issues only) and repair ----------
  function deepVerifyPrompt(R, C) {
    const ctx = R.ctx;
    return [
      "You are a strict verifier of a mathematical solution. Check it step by step, assuming it may contain errors. Do NOT fix anything and do NOT write a corrected solution: only list the issues.",
      "Label every issue exactly as one of:",
      "- [Critical Error] a false statement, a wrong computation, a logical fallacy, or a missing case that breaks the argument;",
      "- [Justification Gap] a claim that may be true but is not adequately justified (a step skipped, a hypothesis of a theorem not checked, a configuration assumed)" + (R.ctx.keyStyle ? ";" : "."),
      R.ctx.keyStyle ? "- [Presentation] a breach of " + keyPresentation() + "." : "",
      R.ctx.pure ? "- [Method] the student asked for a PURE GEOMETRY solution: a step that uses coordinates, vectors or complex numbers (or a computation replacing the geometric argument) is a breach, even when it is correct." : "",
      "",
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      "SOLUTION TO VERIFY:", deepText(R, C),
      "",
      deepEngineReport(R, C),
      ctx.solverText ? "\n" + ctx.solverText + "\nIf the final answer disagrees with an EXACT solver result above, that is a Critical Error unless the solver's task mistranslates the problem.\n" : "",
      RULES,
      "",
      "OUTPUT exactly these tags, the verdict first:",
      "<verdict>PASS when there is no issue at all, otherwise FAIL</verdict>",
      "<issues>one line per issue: '- [Critical Error] step n: \"the quoted text\" — why' or '- [Justification Gap] step n: \"…\" — what is missing'" + (R.ctx.keyStyle ? " or '- [Presentation] \"…\" — what breaks the answer-key style'" : "") + (R.ctx.pure ? " or '- [Method] step n: \"…\" — the non-synthetic method used'" : "") + "; or the single word None</issues>",
      "",
      PROOF_RUBRIC,
      SCORE_TAG,
      "",
      "Write the issues in " + ctx.lang + ". Math in LaTeX with $...$."
    ].join("\n");
  }
  function deepParseIssues(s) {
    s = String(s || "").trim();
    if (!s || /^none\.?$/i.test(s) || /^không( có)?\.?$/i.test(s)) return [];
    return s.split("\n").map((l) => l.replace(/^\s*[-*•]\s*/, "").trim()).filter((l) => l && !/^none\.?$/i.test(l));
  }
  async function deepVerify(R, C) {
    const res = await deepCall(R, deepVerifyPrompt(R, C), deepStrong(R));
    const verdict = tag(res.text, "verdict").toUpperCase();
    const listed = deepParseIssues(tag(res.text, "issues"));
    // engine failures override the verifier's approval
    const issues = (C.engine ? C.engine.fails : []).concat(listed);
    const critical = issues.some((i) => /critical/i.test(i));
    C.score = proofScore(res.text);
    // DeepSeekMath-V2's rubric: a PASS scored 0 contradicts itself and is not a pass (it can't be repaired either: nothing is located)
    if (C.score === 0 && /PASS/.test(verdict) && !issues.length) { C.verdict = { parsed: true, pass: false, issues, score: 0 }; C.issues = issues; return "unread"; }
    C.verdict = { parsed: !!verdict, pass: /PASS/.test(verdict) && !issues.length, issues, score: C.score };
    C.issues = issues;
    if (C.verdict.pass) return "pass";
    if (critical) return "fail";
    return !verdict && !issues.length ? "unread" : "gaps";
  }
  function deepRepairPrompt(R, C, issues, why) {
    const ctx = R.ctx;
    return [
      why || "Your solution below failed verification. Fix exactly the located issues: correct each Critical Error and close each Justification Gap with a real reason (or a case split). Keep the same approach and key idea and keep it as short as possible; change only what the issues require. The problem is fixed: never change, weaken or reinterpret what it asks.",
      "",
      profileBlock(ctx, false),
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      "YOUR SOLUTION:", C.raw || deepText(R, C),
      "",
      "THE ISSUES (an issue marked (engine) was found by an exact engine check: it is real; if you still disagree, re-check whether the engine task translates the problem correctly):",
      issues.join("\n"),
      "",
      deepEngineReport(R, C),
      ctx.solverText ? "\n" + ctx.solverText : "",
      ctx.knownProof ? "\n" + ctx.knownProof : "",
      "",
      RULES,
      "",
      ctx.examStyle ? "Keep the exam-style layout (" + (ctx.examGeo ? "figure block first, then " : "") + "the parts line by line with reasons in brackets)." : "",
      keyRules(ctx),
      pureRules(ctx),
      "OUTPUT the corrected solution with the same tags in the same order (<idea>, <answer>, <solution>, <methods>" + (deepTasks(R).length ? ", <claim>" : "") + (ctx.stuck ? ", <stuck>" : "") + ", <checks>) and nothing else. " + NO_TOOL_TALK + " " + NO_FILLER + " Write in " + ctx.lang + "."
    ].join("\n");
  }
  function deepAdopt(C, P) {
    if (!P || (!P.solution && !P.answer)) return false;
    Object.assign(C, { idea: P.idea || C.idea, answer: P.answer || C.answer, solution: P.solution || C.solution, methods: P.methods.length ? P.methods : C.methods, claimLines: P.claimLines || C.claimLines, checks: P.checks, stuck: P.stuck || C.stuck, raw: P.raw });
    return true;
  }
  // one approach, from the solve call to a verified (or rejected) candidate
  async function deepCandidate(R, C) {
    try {
      C.status = "solving"; deepRender(R);
      const res = await deepSolveCall(R, deepSolvePrompt(R.ctx, C.ap, deepTasks(R)), deepStrong(R));
      const P = deepParseSolution(res.text);
      const solved = () => {};
      if (P.dead && !P.solution) { C.status = "dead"; C.note = P.dead; solved(); deepRender(R); return C; }
      if (!deepAdopt(C, P)) { C.status = "error"; C.note = "unexpected format"; solved(); deepRender(R); return C; }
      C.status = "checking";
      solved();
      deepRender(R);
      await deepEngineCheck(R, C);
      let v = await deepVerify(R, C);
      while ((v === "fail" || v === "gaps") && C.issues.length && C.repairs < DEEP.repairRounds && deepSpare(R) >= 2) {
        C.status = "repairing"; C.repairs++; deepRender(R);
        const told = C.issues.slice();
        (C.history = C.history || []).push(told);
        const fixed = deepParseSolution((await deepSolveCall(R, deepRepairPrompt(R, C, told), deepStrong(R))).text);
        if (!deepAdopt(C, fixed)) break;
        C.status = "checking"; deepRender(R);
        await deepEngineCheck(R, C);
        v = await deepVerify(R, C);
      }
      C.status = v === "pass" ? "verified" : v === "gaps" ? "gaps" : "failed";
    } catch (e) {
      if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e;
      C.status = C.solution ? (C.verdict && C.verdict.pass ? "verified" : "failed") : "error";
      C.note = e && e.code === "deep_cap" ? "call limit reached" : errorCopy(e);
    }
    C.len = deepLen(C);
    deepRender(R);
    return C;
  }

  // ---------- 4. elegance: pairwise, both orders, judged by a call that wrote neither ----------
  function deepJudgePrompt(R, A, B) {
    const ctx = R.ctx;
    return [
      "Two correct solutions of the same problem, written by other authors (both passed verification). Choose the better one to show a student as THE solution. " + DEEP_SPIRIT,
      "Judge, in this order:",
      "1. Essential length: how many lines would remain after cutting everything that can be cut WITHOUT changing the argument (repetition, routine expansions written out, restated givens, commentary). Not the raw length as written.",
      "2. One clear key idea versus case bashing or heavy computation.",
      "3. How easy the remaining computations are, and how natural the idea is to find.",
      noLimits(ctx) ? "" : "4. Both must stay within what the student knows (profile below); a solution that relies on more is worse.",
      "",
      noLimits(ctx) ? "" : "STUDENT PROFILE:\n" + (ctx.profileText || ctx.bg || "").slice(0, 2500) + "\n",
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      "SOLUTION A:", deepText(R, A),
      "",
      "SOLUTION B:", deepText(R, B),
      "",
      "OUTPUT exactly these tags, the verdict first:",
      "<verdict>A, B or TIE</verdict>",
      "<essential>{\"A\": lines, \"B\": lines}</essential>",
      "<why>one sentence comparing them, in " + ctx.lang + " (it is shown to the student under the other solution)</why>"
    ].join("\n");
  }
  async function deepCompare(R, X, Y) {
    // both orders, so neither position is favoured; returns the winner (X on a tie)
    const one = async (A, B) => {
      const res = await deepCall(R, deepJudgePrompt(R, A, B), deepLight(R));
      const v = tag(res.text, "verdict").toUpperCase().trim();
      const ess = deepJSON(tag(res.text, "essential")) || {};
      return { win: /^A\b/.test(v) ? A : /^B\b/.test(v) ? B : null, ess: [Number(ess.A) || 0, Number(ess.B) || 0], why: tag(res.text, "why") };
    };
    const [r1, r2] = await Promise.all([one(X, Y), one(Y, X)]);
    const score = (C) => (r1.win === C ? 1 : 0) + (r2.win === C ? 1 : 0);
    const essX = (r1.ess[0] + r2.ess[1]) / 2, essY = (r1.ess[1] + r2.ess[0]) / 2;
    let win = score(X) > score(Y) ? X : score(Y) > score(X) ? Y : essY && essX && essY < essX ? Y : X;
    const lose = win === X ? Y : X;
    lose.why = (r1.win === win ? r1.why : r2.win === win ? r2.why : r1.why || r2.why) || "";
    const rec = { a: X.n, b: Y.n, win: win.n, orders: [r1.win ? r1.win.n : 0, r2.win ? r2.win.n : 0], ess: [Math.round(essX), Math.round(essY)] };
    R.deep.judge.push(rec);
    return win;
  }
  // the order in which verified candidates compete (verified, within what the student knows, engine-checked, short)
  function deepPreScore(R, C) {
    const E = C.engine || { answer: [], steps: [] };
    const checked = E.answer.filter((j) => j.v === "pass").length + E.steps.filter((s) => ["proven", "general", "numeric"].includes(s.status)).length;
    return (C.status === "verified" ? 1000 : 0) - (deepIsNew(R, C) ? 500 : 0) + 10 * checked - C.len / 100;
  }
  // ---------- 5. polishing: a few targeted rewrites, keep the shortest that still verifies ----------
  function deepPolishPrompt(R, C) {
    const ctx = R.ctx;
    return [
      "Here is a verified solution. Write up to 3 rewrites of it, each trying ONE different targeted improvement that makes it shorter or more elegant without changing what is proved. " + DEEP_SPIRIT,
      "Improvements to try, one per rewrite:",
      "1. Remove a case, a step or a computation that is not needed, and merge routine steps into one line.",
      "2. Replace a computation by a short structural argument: a key lemma, a symmetry, a substitution, a known configuration.",
      "3. State the key lemma or observation first, so the rest follows from it in a few lines.",
      "Each rewrite must stay complete and rigorous (every step keeps its reason), keep the same answer, and " + (noLimits(ctx) ? "explain every idea it needs." : "stay within what the student knows (profile below).") + " Skip an improvement that isn't possible rather than writing a worse version.",
      "",
      profileBlock(ctx, false),
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      "THE VERIFIED SOLUTION:", C.raw || deepText(R, C),
      "",
      deepEngineReport(R, C),
      "",
      RULES,
      ctx.examStyle ? "\nKeep the exam-style layout (" + (ctx.examGeo ? "figure block first, then " : "") + "the parts line by line with reasons in brackets).\n" : "",
      keyRules(ctx),
      pureRules(ctx),
      NO_TOOL_TALK,
      "OUTPUT up to 3 blocks, nothing else:",
      "<rewrite><change>what you changed, in one line</change><idea>…</idea><answer>…</answer><solution>…</solution><methods>…</methods>" + (deepTasks(R).length ? "<claim>…</claim>" : "") + "<checks>[…]</checks></rewrite>",
      "(the tags inside a rewrite mean exactly what they mean in the solution above)",
      NO_FILLER,
      "Math in LaTeX with $...$. Write in " + ctx.lang + "."
    ].join("\n");
  }
  async function deepStepCheck(R, C) {
    // Normal mode's step checker on the exact final text: its results go to reviewer 1, the confirmation and the Steps panel
    const steps = await stepCheckCore(R, deepText(R, C), R.ctl.signal, C.solution, false, deepAsk(R));
    if (steps) { R.steps = { steps, at: Date.now() }; R.ctx.stepsText = stepsSummary(R.steps); }
    else { R.steps = null; R.ctx.stepsText = ""; }
    if (isSel(R)) renderStepsPanel(R);
    return R.steps;
  }

  // ---------- NuminaMath-style tool-integrated reasoning: Claude's own SymPy programs, run in the student's browser ----------
  // NuminaMath-7B-TIR (AIMO progress prize 1) writes Python, runs it and reads the output back, and votes over several
  // samples. Here: ONE call (light model) writes up to DEEP.tirPrograms short programs; the Pyodide worker runs them under
  // the time guard (solver.py, kind "code"); programs that compute the answer by different methods are a self-consistency
  // vote. The results are evidence for the reviewers and later attempts, never a proof by themselves.
  function deepTirPrompt(ctx) {
    return [
      "You are the computing assistant of a mathematics tutor (tool-integrated reasoning, as in NuminaMath). Do NOT write a solution. Write short Python programs whose results help a solver and its reviewers; they run exactly, in the student's browser.",
      "",
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      deepEngineFacts(ctx, true),
      "Write 1 to " + DEEP.tirPrograms + " programs:",
      "- kind \"answer\": when the problem asks for a value, a set or a count, compute it by TWO genuinely different methods (two programs); they are compared (a self-consistency vote).",
      "- kind \"claim\": a key fact the solution will need, tested exactly or on several random instances. Geometry: put the figure in coordinates (exact SymPy numbers where you can: Rational, sqrt), construct every point from the givens, and test the claim (concyclic, collinear, perpendicular, equal lengths, a common point) on 3 different random configurations; print the residuals. Inequality: the equality case and random values.",
      "Rules: Python 3 with SymPy (already imported as from sympy import *), math, itertools, fractions; no files, no network, no other imports; at most a few seconds each. Each program sets the variable answer to its result (a number, an expression, True/False or a short string) and prints at most 5 short lines.",
      "",
      "OUTPUT only this tag:",
      "<programs>a JSON array, one object per program: {\"id\": 1, \"kind\": \"answer\" or \"claim\", \"purpose\": \"what it computes or tests, a few words in " + ctx.lang + "\", \"code\": \"the program\"}</programs>"
    ].join("\n");
  }
  async function deepTIR(R) {
    const D = R.deep, ctx = R.ctx;
    const T = D.tir = { status: "working", programs: [], vote: null };
    deepRender(R);
    try {
      const res = await deepCall(R, deepTirPrompt(ctx), deepLight(R));
      let list = deepJSON(tag(res.text, "programs"));
      list = Array.isArray(list) ? list.filter((x) => x && typeof x.code === "string" && x.code.trim()).slice(0, DEEP.tirPrograms) : [];
      T.programs = list.map((x, i) => ({ id: i + 1, kind: x.kind === "answer" ? "answer" : "claim", purpose: String(x.purpose || "").slice(0, 160), code: x.code }));
      if (!T.programs.length) { T.status = "none"; return T; }
      const out = await fastUntil(ALG.run({ mode: "solve", tasks: T.programs.map((x) => ({ id: "p" + x.id, part: "", kind: "code", code: x.code, plain: x.purpose })), seconds: DEEP.tirSeconds }, (DEEP.tirSeconds * T.programs.length + 40) * 1000), R.ctl.signal);
      if (R.ctl.signal.aborted) throw { code: "cancelled" };
      T.programs.forEach((x, i) => {
        const r = out && out.results && out.results[i];
        x.status = r ? (r.status === "computed" ? "ok" : r.status || "error") : "no answer";
        x.answer = r && r.answer != null ? String(r.answer).slice(0, 300) : "";
        x.output = r && r.output ? String(r.output).trim().split("\n").slice(-5).join("\n").slice(0, 400) : (r && r.message ? String(r.message).slice(0, 200) : "");
        delete x.code;
      });
      // self-consistency: the answer programs that ran vote
      const ans = T.programs.filter((x) => x.kind === "answer" && x.status === "ok" && x.answer);
      if (ans.length >= 2) {
        const norm = (a) => a.replace(/\s+/g, "").replace(/\.0+\b/g, "");
        const groups = new Map();
        ans.forEach((x) => groups.set(norm(x.answer), (groups.get(norm(x.answer)) || []).concat([x])));
        const top = [...groups.values()].sort((a, b) => b.length - a.length)[0];
        T.vote = { answer: top[0].answer, agree: top.length, of: ans.length };
      }
      T.status = "done";
    } catch (e) {
      if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e;
      T.status = "error";
    }
    ctx.tirText = deepTirText(T);
    deepRender(R);
    return T;
  }
  function deepTirText(T) {
    const ran = (T.programs || []).filter((x) => x.status);
    if (!ran.length) return "";
    return ["COMPUTED BY CLAUDE'S OWN PROGRAMS (Python/SymPy run exactly in the student's browser; evidence, not a proof; a program can be wrong too):"]
      .concat(ran.map((x) => "- [" + x.kind + "] " + x.purpose + ": " + (x.status === "ok" ? "answer = " + (x.answer || "(none)") + (x.output ? " · printed: " + x.output.replace(/\n/g, " | ") : "") : "did not run (" + x.status + (x.output ? ": " + x.output : "") + ")")))
      .concat(T.vote ? ["VOTE of the answer programs: " + T.vote.agree + " of " + T.vote.of + " agree on " + T.vote.answer + (T.vote.agree < T.vote.of ? " (they DISAGREE: check the answer with care)" : "") + "."] : [])
      .join("\n");
  }

  // ---------- a Normal-mode markdown solution as a Deep candidate ----------
  function deepFromMarkdown(md) {
    const sec = {};
    let cur = null;
    String(md || "").split("\n").forEach((l) => {
      const h = l.match(/^##\s+(.+?)\s*$/);
      if (h) { cur = h[1].toLowerCase(); sec[cur] = []; } else if (cur) sec[cur].push(l);
    });
    const get = (re) => { const k = Object.keys(sec).find((x) => re.test(x)); return k ? sec[k].join("\n").trim() : ""; };
    const methods = get(/^key ideas/).split("\n").map((l) => l.replace(/^\s*[-*•]\s*/, "").replace(/\*\*/g, "").trim()).filter(Boolean)
      .map((l) => ({ name: l.replace(/\s*\((?:ngoài|beyond)[^)]*\)\s*$/i, ""), isNew: /\((?:ngoài|beyond)/i.test(l), why: "" }));
    return { idea: "", answer: get(/^answer/), solution: get(/^solution/), methods, stuck: get(/sticking/), md: String(md || ""), claimLines: null, checks: [], raw: "", issues: [], engine: null };
  }

  // ---------- stage 1, attempt 1: Normal's path (+ the computing programs in parallel) ----------
  async function deepAttemptNormal(R, research) {
    const D = R.deep, ctx = R.ctx, signal = R.ctl.signal;
    const A = { n: 1, kind: "normal", status: "solving", outcome: "" };
    D.attempts.push(A);
    deepStage(R, "solve");
    runStatus(R, dl(R, "Bước 1: giải chắc trước theo đường của chế độ Bình thường; cùng lúc " + BRAND + " viết vài chương trình SymPy để máy tính kiểm.", "Stage 1: solving first along Normal mode's path; meanwhile " + BRAND + " writes a few SymPy programs that the engine runs."));
    D.resolveP = normalResolve(R, signal);   // reviewer B's own solution, never seeing the main one
    const tirP = DEEP.tir && R.useAG !== false && !engineCertified(R) ? deepTIR(R) : Promise.resolve(null);
    tirP.catch(() => {});
    const draw = throttle((t) => { if (isSel(R)) setMD(el.solution, t, false, solOpts(R)); }, 900);
    let solved;
    try {
      D.inflight++;
      const solveOpts = modelOptsFor(R, { effort: "high", __deep: true, __deepMain: true, signal, onText: ({ text }) => { ctx.solution = text; draw(text); } });
      solved = ENGINE_TOOLS.deep ? await sampleWithTools(R, sample, solvePrompt(ctx, false, research), solveOpts) : await sample(solvePrompt(ctx, false, research), solveOpts);
    } finally { D.inflight--; draw.cancel(); }
    D.calls++;
    let solution = solved.text;
    setRunSolution(R, solution, false);
    R.solMeta = answeredByFor(R, solved) + (R.useWeb ? "" : " · no web search");
    if (isSel(R)) el.solMeta.textContent = R.solMeta;
    await tirP;
    if (signal.aborted) throw { code: "cancelled" };
    deepStage(R, "check");
    A.status = "checking"; deepRender(R);
    const early = examFormatEarly(R, solution, signal);   // the presentation rewrite runs while the solution is checked
    const checked = await normalReview(R, solution, research, D.resolveP, signal);
    (D.reviews = D.reviews || []).push(R.normal);
    A.outcome = checked.outcome; A.normal = normalRecord(R.normal); A.checks = R.checks || "";
    A.status = ["verified", "fixed"].includes(checked.outcome) ? "verified" : checked.outcome === "partial" ? "partial" : "failed";
    solution = checked.solution;
    if (A.status !== "failed" && ctx.examStyle) {
      runStatus(R, dl(R, "Viết lời giải đã kiểm theo cách trình bày đã chọn…", "Writing the checked solution in the chosen presentation…"));
      try { solution = await examFormatFinal(R, early, solution, signal); } catch (e) { if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e; }
    }
    const C = Object.assign(deepFromMarkdown(solution), { n: 1, ap: { title: dl(R, "Đường của chế độ Bình thường", "Normal mode's path"), family: "", isNew: false }, status: A.status === "failed" ? "failed" : "verified", fixed: checked.outcome === "fixed", open: (R.normal.open || []).map((f) => normalFlagLine(R, f)) });
    C.len = deepLen(C);
    A.cand = C;
    deepRender(R);
    return C;
  }

  // ---------- stage 1, attempts 2–3: differently-planned approaches, the first verified one wins ----------
  async function deepEscalate(R, research, first) {
    const D = R.deep;
    deepStage(R, "escalate");
    const tried = first ? [dl(R, "Lần 1 (đường của chế độ Bình thường)", "Attempt 1 (Normal mode's path)") + ": " + (first.open.length ? first.open.join("; ") : first.status)] : [];
    runStatus(R, dl(R, "Lần 1 chưa được kiểm chứng. Lập kế hoạch các cách giải khác (luôn có một cách chắc chắn như tọa độ/số phức).", "Attempt 1 isn't verified. Planning other approaches (always including a sure route such as coordinates or complex numbers)."));
    await deepPlan(R, research, tried);
    const queue = D.queue.slice();
    for (let a = 2; a <= DEEP.attempts && queue.length; a++) {
      if (deepSpare(R) < 2) { D.budgetStop = true; break; }
      const take = queue.splice(0, Math.max(1, Math.min(DEEP.escalate, deepSpare(R) - 1)));
      const A = { n: a, kind: "approaches", status: "solving", outcome: "", ns: [] };
      D.attempts.push(A);
      const cands = take.map((ap) => { const C = { n: D.cands.length + 1, ap, status: "waiting", repairs: 0, issues: [], engine: null }; D.cands.push(C); A.ns.push(C.n); return C; });
      runStatus(R, dl(R, "Lần " + a + ": giải " + cands.length + " cách khác nhau cùng lúc; mỗi lời giải được máy và một người kiểm tra.", "Attempt " + a + ": solving " + cands.length + " different approaches at once; each is checked by the engines and a verifier."));
      await Promise.all(cands.map((C) => deepCandidate(R, C)));
      if (R.ctl.signal.aborted) throw { code: "cancelled" };
      const ok = cands.filter((C) => C.status === "verified");
      if (!ok.length) { A.status = "failed"; deepRender(R); continue; }
      // elegance only between already-verified solutions
      let win = ok.sort((x, y) => deepPreScore(R, y) - deepPreScore(R, x))[0];
      if (ok.length > 1 && deepSpare(R) >= 2) { try { win = await deepCompare(R, ok[0], ok[1]); } catch (e) { if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e; } }
      // the same final review as Normal mode, on this solution only
      deepStage(R, "check");
      const md = deepMarkdownOf(R, win, true);
      const checked = await normalReview(R, md, research, D.resolveP, R.ctl.signal);
      (D.reviews = D.reviews || []).push(R.normal);
      A.outcome = checked.outcome; A.normal = normalRecord(R.normal); A.checks = R.checks || "";
      if (["verified", "fixed", "partial"].includes(checked.outcome)) {
        const C = checked.solution !== md ? Object.assign({}, win, deepFromMarkdown(checked.solution), { n: win.n, ap: win.ap, methods: win.methods, md: "" }) : win;
        C.status = "verified"; C.fixed = checked.outcome === "fixed"; C.open = []; C.len = deepLen(C);
        A.status = checked.outcome === "partial" ? "partial" : "verified"; A.cand = C;
        deepRender(R);
        return C;
      }
      win.status = "failed"; win.open = (R.normal.open || []).map((f) => normalFlagLine(R, f));
      A.status = "failed"; deepRender(R);
      deepStage(R, "escalate");
    }
    return null;
  }

  // ---------- research while solving (06g): the reviewed solution with the fewest open problems, repaired with what
  // research finds, re-checked, until it passes or the next round would not fit Deep's budget ----------
  async function deepResearch(R, research) {
    const D = R.deep, ctx = R.ctx, signal = R.ctl.signal;
    const best = (D.reviews || []).filter((N) => N.solution && N.repaired && (N.open || []).length).sort((a, b) => a.open.length - b.open.length)[0];
    if (!best) return null;
    const A = { n: D.attempts.length + 1, kind: "research", status: "solving", outcome: "", ns: [] };
    D.attempts.push(A);
    deepStage(R, "check");
    R.normal = best;
    best.rounds.forEach((rd) => { rd.blocking = rd.blocking || []; });
    const solution = await researchLoop(R, best.solution, research, D.resolveP, signal, "deep");
    const rd = best.rounds[best.rounds.length - 1];
    best.solution = solution; best.open = rd.blocking;
    best.outcome = rd.blocking.length ? "unverified" : rd.complete ? "fixed" : "partial";
    A.outcome = best.outcome; A.normal = normalRecord(best); A.checks = R.checks || "";
    normalShow(R, true);
    if (rd.blocking.length) { A.status = "failed"; deepRender(R); return null; }
    let md = solution;
    if (ctx.examStyle) { try { md = await examFormatFinal(R, null, solution, signal); } catch (e) { if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e; } }
    const C = Object.assign(deepFromMarkdown(md), { n: D.cands.length + 1, ap: { title: dl(R, "Sửa với tài liệu tìm được", "Repaired with research"), family: "", isNew: false }, status: "verified", fixed: true, partial: best.outcome === "partial", open: [] });
    C.len = deepLen(C);
    D.cands.push(C);
    A.status = best.outcome === "partial" ? "partial" : "verified"; A.cand = C;
    deepRender(R);
    return C;
  }

  // ---------- stage 2: one polishing round; a rewrite is kept only if it verifies ----------
  async function deepPolish(R, main) {
    const D = R.deep;
    deepStage(R, "polish");
    runStatus(R, dl(R, "Bước 2: đã có lời giải đúng; thử viết lại ngắn gọn, đẹp hơn. Bản viết lại chỉ được dùng nếu qua kiểm tra.", "Stage 2: the solution is verified; trying a shorter, more elegant write-up. A rewrite is used only if it passes the checks."));
    let cur = main;
    for (let round = 0; round < DEEP.polishRounds; round++) {
      if (deepSpare(R) < 2) { D.polishSkipped = true; break; }
      let res;
      try { res = await deepCall(R, deepPolishPrompt(R, cur), deepStrong(R)); }
      catch (e) { if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e; break; }
      const blocks = [...String(res.text || "").matchAll(/<rewrite>([\s\S]*?)<\/rewrite>/gi)].slice(0, 3);
      const tries = blocks.map((m) => {
        const P = deepParseSolution(m[1]);
        const T = Object.assign({}, cur, { main: true, md: "", fixed: cur.fixed });
        if (!deepAdopt(T, P)) return null;
        T.raw = m[1]; T.change = tag(m[1], "change"); T.len = deepLen(T);
        return T;
      }).filter((T) => T && T.len < cur.len * 0.95).sort((a, b) => a.len - b.len);
      const log = { round: round + 1, offered: blocks.length, shorter: tries.length, kept: "" };
      D.polish.push(log);
      deepRender(R);
      let won = null, verifies = 0;
      for (const T of tries) {
        await deepEngineCheck(R, T);
        if (T.engine.fails.length) continue;
        if (verifies >= DEEP.polishVerifies || deepSpare(R) < 1) break;
        verifies++;
        let v;
        try { v = await deepVerify(R, T); }
        catch (e) { if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e; break; }
        if (v === "pass") { won = T; break; }
      }
      if (!won) break;
      // the final text: the step checker (exact engines) must find no false step, or the verified stage-1 text stays
      deepStage(R, "final");
      if (deepLeft(R) >= 1) {
        try { await deepStepCheck(R, won); } catch (e) { if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e; }
        if (stepsBad(R).length) { log.kept = ""; log.rejected = dl(R, "máy kiểm bước thấy bước sai", "the step check found a false step"); R.steps = D.stage1Steps || null; R.ctx.stepsText = R.steps ? stepsSummary(R.steps) : ""; break; }
      }
      log.kept = won.change || "shorter rewrite";
      log.from = cur.len; log.to = won.len;
      won.status = "verified"; won.polished = (cur.polished || 0) + 1;
      cur = won;
      deepRender(R);
    }
    return cur;
  }

  // ---------- the run ----------
  function deepStage(R, name) {
    const D = R.deep;
    const i = DEEP_STAGES.findIndex((s) => s[0] === name);
    D.stage = name;
    R.stage = "deep"; R.progress = Math.min(0.97, (i + 0.5) / DEEP_STAGES.length);
    R.stageLabel = dl(R, "Suy nghĩ sâu", "Deep thinking") + " · " + (i + 1) + "/" + DEEP_STAGES.length + " · " + dl(R, DEEP_STAGES[i][1], DEEP_STAGES[i][2]);
    if (isSel(R)) renderProgress();
    renderQueue();
    deepRender(R);
  }
  async function runDeep(R) {
    R.status = "running";
    R.ctl = new AbortController();
    const signal = R.ctl.signal;
    const ctx = R.ctx;
    const D = R.deep = { version: 2, t0: Date.now(), calls: 0, inflight: 0, stage: "", problem: "", approaches: [], queue: [], cands: [], attempts: [], judge: [], polish: [], tir: null, doubts: [], outcome: "", seconds: 0, capHit: false, budgetStop: false };
    setStyle(R);
    renderQueue();
    if (isSel(R)) selectRun(R);
    try {
      // 0. what the student knows and the engines, exactly as in Normal mode (in parallel)
      deepStage(R, "background");
      runStatus(R, dl(R, "Chế độ Suy nghĩ sâu: giải chắc trước (như chế độ Bình thường), chỉ khi chưa đạt mới thử cách khác; còn ngân sách mới làm đẹp lời giải.", "Deep thinking: solve first (like Normal mode), try other approaches only if that isn't verified, and make it elegant only if the budget allows."));
      setRunBadge(R, "", dl(R, "Suy nghĩ sâu · đang làm", "Deep thinking · working"));
      const bgP = readBackground(R, signal);
      const engP = R.useAG === false ? Promise.resolve() : looksGeometric(ctx) ? engineStages(R, signal) : solverOnly(R, signal);
      bgP.catch(() => {}); engP.catch(() => {});
      let research;
      try { [research] = await Promise.all([bgP, engP]); }
      catch (e) { if (R.ctl && !(e && e.code === "cancelled")) R.ctl.abort(); throw e; }

      // 1. solve first: Normal's path, then (only if needed) differently-planned approaches
      let main = await deepAttemptNormal(R, research);
      D.stage1Steps = R.steps;
      if (main.status !== "verified") {
        D.main = main;
        let esc = null;
        try { esc = deepSpare(R) >= 2 ? await deepEscalate(R, research, main) : null; }
        catch (e) { if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e; if (e && e.code === "deep_cap") D.capHit = true; else throw e; }
        if (!esc && deepSpare(R) < 2) D.budgetStop = true;
        if (esc) main = esc;
        // still stuck after the ordinary attempts: research the open gaps until it passes or the budget ends (06g)
        if (!esc && (researchReady(R) || escalateReady(R))) {
          try { const rs = await deepResearch(R, research); if (rs) main = rs; }
          catch (e) { if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e; if (e && e.code === "deep_cap") D.capHit = true; else throw e; }
        }
        D.stage1Steps = R.steps;
      }
      D.main = main;
      if (main.status !== "verified") { deepFinish(R, "unverified"); return deepEnd(R); }
      setRunSolution(R, deepMarkdown(R), false);

      // 2. make it elegant, only with budget left
      if (deepTokLeft(R) >= DEEP.stage2Tokens && deepSpare(R) >= 2) {
        try { D.main = main = await deepPolish(R, main); }
        catch (e) { if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e; if (e && e.code === "deep_cap") D.capHit = true; else throw e; }
      } else D.polishSkipped = true;
      deepFinish(R, main.partial ? "partial" : main.fixed ? "fixed" : "verified");
    } catch (e) {
      if (e && e.code === "cancelled") {
        R.status = "stopped"; D.outcome = "stopped";
        runStatus(R, dl(R, "Đã dừng. Phần đã xong được giữ lại.", "Stopped. What finished is kept."));
        const best = D.main && D.main.status === "verified" ? D.main : D.cands.find((C) => C.status === "verified");
        if (best) { D.main = best; setRunSolution(R, deepMarkdown(R), true); setRunBadge(R, "", dl(R, "Suy nghĩ sâu · đã dừng", "Deep thinking · stopped")); }
      } else if (e && e.code === "deep_cap") {
        D.capHit = true; deepFinish(R, D.main && D.main.status === "verified" ? "verified" : "unverified");
      } else {
        R.status = "error"; D.outcome = "error";
        runStatus(R, e && e.code === "deep_plan" ? dl(R, "Bản kế hoạch các cách giải không đúng định dạng. Dùng “Giải lại” trong Lịch sử để thử lại.", "The plan of approaches came back in an unexpected format. Use “Solve again” in History to retry.") : errorCopy(e).replace("press Build my path to try again", "use “Solve again” in History to retry"), true);
        if (e && isPermanent(e.code)) { sample = null; el.runBtn.disabled = true; }
      }
    }
    deepEnd(R);
  }
  function deepEnd(R) {
    const D = R.deep;
    D.seconds = Math.round((Date.now() - D.t0) / 1000);
    D.tokens = deepTok(R); D.used = deepUsed(R);
    R.ctl = null;
    renderQueue();
    if (isSel(R)) { renderProgress(); deepRender(R); }
    saveRunSoon(R, true);
    pump();
  }

  // ---------- what the student sees ----------
  function deepCheckedLines(R, C, withSteps) {
    const E = C.engine || { answer: [], steps: [] };
    const W = isVi(R) ? { proven: "đã chứng minh chính xác", general: "đúng tổng quát", numeric: "đúng (kiểm bằng số)", figure: "đúng trên hình", config: "phụ thuộc cấu hình", false: "SAI", unchecked: "chưa kiểm" } : { proven: "proved exactly", general: "true in general", numeric: "true (numeric check)", figure: "true in the figure", config: "depends on the configuration", false: "FALSE", unchecked: "not checked" };
    const who = (e) => (e === "figure" ? dl(R, "phép thử trên hình", "figure test") : dl(R, "bộ giải đại số SymPy", "SymPy algebra solver"));
    const out = [];
    if (C.score === 0 || C.score === 0.5 || C.score === 1) out.push("- " + dl(R, "Điểm của người kiểm tra (thang 0 / 0,5 / 1 của DeepSeekMath-V2): ", "Verifier's score (DeepSeekMath-V2's 0 / 0.5 / 1 rubric): ") + String(C.score).replace(".", isVi(R) ? "," : ".") + "/1");
    E.answer.forEach((j) => out.push("- " + dl(R, "Đáp án", "Answer") + (j.part ? " " + j.part + ")" : "") + " (" + who("SymPy") + "): " + (j.v === "pass" ? "✓ " : j.v === "fail" ? "✗ " : "? ") + j.note));
    E.steps.forEach((st) => out.push("- " + dl(R, "Bước ", "Step ") + st.n + (st.say ? ": " + st.say : "") + " (" + who(st.engine) + "): " + (W[st.status] || st.status) + (st.note ? " — " + (isVi(R) ? viNote(st.note) : st.note) : "")));
    if (withSteps && R.steps && R.steps.steps) {
      const rows = R.steps.steps.filter((st) => st.status && st.status !== "skip");
      const ok = rows.filter((st) => ["proven", "general", "numeric"].includes(st.status)).length;
      if (rows.length) out.push("- " + dl(R, "Kiểm từng bước (bộ kiểm bước): " + ok + "/" + rows.length + " khẳng định đã kiểm, chi tiết ở mục Kiểm chứng từng bước", "Step checker: " + ok + " of " + rows.length + " claims checked by the engines (details under Step-by-step check)"));
    }
    if (withSteps && R.ag && R.ag.form) out.push("- AlphaGeometry 2: " + R.ag.status + (R.ag.message ? " — " + R.ag.message : ""));
    return out;
  }
  // a candidate as a full markdown solution (the form Normal mode's reviewers read)
  function deepMarkdownOf(R, C, plain) {
    const ctx = R.ctx, D = R.deep || {};
    if (C.md && !plain) return C.md;
    const extra = (C.methods || []).filter((m) => m.isNew);
    // a method beyond "What you already know": the verified solution is shown anyway, with ONE line naming the extra tools
    const dis = extra.length && !noLimits(ctx) ? "> **" + dl(R, "Ngoài những gì bạn đã học", "Beyond what you've learnt") + ":** " + extra.map((m) => m.name + (m.why ? " (" + m.why + ")" : "")).join("; ") : "";
    const out = ["## Problem", D.problem || ctx.problemRaw || ctx.problem];
    if (C.idea && !plain) out.push("", "## " + dl(R, "Ý tưởng chính", "Key idea"), C.idea);
    if (C.answer) out.push("", "## Answer", C.answer);
    out.push("", "## Solution");
    if (dis) out.push(dis, "");
    out.push(C.solution || "");
    if (C.stuck) out.push("", "## Your sticking point", C.stuck);
    if ((C.methods || []).length) out.push("", "## Key ideas used", C.methods.map((m) => "- **" + m.name + "**" + (m.isNew && !noLimits(ctx) ? " (" + dl(R, "ngoài những gì bạn đã học", "beyond what you've learnt") + ")" : "")).join("\n"));
    return cleanFiller(out.join("\n"));
  }
  function deepMarkdown(R) {
    const D = R.deep, C = D.main;
    let md = deepMarkdownOf(R, C, false);
    // what the engines checked is shown under "Kiểm chứng" (the checking panel), never in the solution
    const alts = deepAlts(R);
    if (alts.length) {
      const more = ["", "## " + dl(R, "Các cách giải khác", "Other ways to solve it")];
      alts.forEach((X, i) => {
        more.push("", "### " + dl(R, "Cách ", "Method ") + (i + 2) + ": " + (X.ap.title || X.ap.family) + (X.ap.family && X.ap.title ? " (" + X.ap.family + ")" : ""));
        if (X.why) more.push("_" + X.why + "_", "");
        if (X.idea) more.push("**" + dl(R, "Ý tưởng", "Idea") + ":** " + X.idea, "");
        more.push(X.solution || "");
      });
      const k = md.search(/^## Key ideas used/m);
      md = k >= 0 ? md.slice(0, k).trimEnd() + "\n" + more.join("\n") + "\n\n" + md.slice(k) : md + "\n" + more.join("\n");
    }
    return cleanFiller(md);
  }
  // other verified solutions under "Other ways to solve it"; none in the answer-key style (ONE solution)
  function deepAlts(R) {
    const D = R.deep, C = D.main;
    if (R.ctx.keyStyle || !C) return [];
    return D.cands.filter((X) => X !== C && X.n !== C.n && X.status === "verified" && X.solution).sort((a, b) => deepPreScore(R, b) - deepPreScore(R, a)).slice(0, DEEP.alternatives);
  }
  const deepK = (n) => (n >= 1000 ? Math.round(n / 1000) + "k" : String(n || 0));
  // the cost estimate: estimated tokens used, against the per-problem budget
  function deepCostLine(R, D) {
    const tok = D.tokens != null && R.status !== "running" ? D.tokens : deepTok(R);
    const et = R.engineTools && R.engineTools.calls ? R.engineTools : null;
    return dl(R, "≈ " + deepK(tok) + " token / ngân sách " + deepK(DEEP.tokenBudget) + " (" + Math.round(100 * tok / DEEP.tokenBudget) + "%)", "≈ " + deepK(tok) + " tokens of a " + deepK(DEEP.tokenBudget) + " budget (" + Math.round(100 * tok / DEEP.tokenBudget) + "%)") +
      (et ? dl(R, " · máy làm " + et.calls + " việc nhỏ cho " + BRAND, " · " + et.calls + " small job" + (et.calls > 1 ? "s" : "") + " done by the engines for " + BRAND) : "") +
      (R.research && R.research.searches ? dl(R, " · " + R.research.searches + " lần tìm tài liệu", " · " + R.research.searches + " research search" + (R.research.searches > 1 ? "es" : "")) : "");
  }
  function deepMeta(R) {
    const D = R.deep || {};
    const m = MODELS.find((x) => x.id === R.model) || MODELS[0];
    return dl(R, "Chế độ Suy nghĩ sâu v2", "Deep thinking v2") + " · " + (m.id === "inherit" ? dl(R, "mô hình bạn dùng trong " + BRAND, "the model you use in " + BRAND) : m.name) + " · " + deepUsedOf(D) + dl(R, " lượt gọi " + BRAND, " " + BRAND + " calls") + " · " + deepCostLine(R, D) + (D.seconds ? " · " + deepTime(D.seconds) : "") + (R.useWeb ? "" : " · " + dl(R, "không tìm trên web", "no web search"));
  }
  const deepUsedOf = (D) => (D.used != null ? D.used : D.calls || 0);
  const deepTime = (s) => (s >= 90 ? Math.round(s / 60) + " min" : s + " s");
  function deepFinish(R, outcome) {
    const D = R.deep;
    D.outcome = outcome;
    D.seconds = Math.round((Date.now() - D.t0) / 1000);
    D.tokens = deepTok(R); D.used = deepUsed(R);
    const C = D.main;
    if (outcome === "unverified" && C) (C.open || []).concat(C.issues || []).forEach((i) => D.doubts.push(i));
    if (outcome === "unverified" && !C) D.doubts.push(dl(R, "Không cách nào cho ra lời giải.", "No approach produced a solution."));
    const doubts = [...new Set(D.doubts.map((d) => String(d).replace(/^-\s*/, "")))];
    D.doubts = doubts;
    const cap = D.capHit || D.budgetStop ? dl(R, " Đã dùng hết ngân sách của bài (" + DEEP.maxCalls + " lượt gọi / " + deepK(DEEP.tokenBudget) + " token).", " The problem's budget (" + DEEP.maxCalls + " calls / " + deepK(DEEP.tokenBudget) + " tokens) was used up.") : "";
    const nA = D.attempts.length;
    const B = {
      verified: ["ok", dl(R, "Suy nghĩ sâu · đã kiểm chứng", "Deep thinking · verified"), dl(R, "Máy không thấy bước nào sai và hai người kiểm duyệt độc lập đều đạt" + (nA > 1 ? " (ở lần thử " + nA + ")" : "") + ".", "The engines found no false step and both independent reviewers passed it" + (nA > 1 ? " (attempt " + nA + ")" : "") + ".")],
      fixed: ["fixed", dl(R, "Suy nghĩ sâu · đã sửa rồi kiểm chứng", "Deep thinking · corrected, then verified"), dl(R, "Bản nháp có lỗi; " + BRAND + " sửa đúng chỗ đó, rồi máy và hai người kiểm duyệt kiểm lại bản sửa và cho đạt.", "The draft had problems; " + BRAND + " fixed exactly those, then the engines and both reviewers checked the correction and passed it.")],
      partial: ["fixed", dl(R, "Suy nghĩ sâu · chưa kiểm chứng đầy đủ", "Deep thinking · not fully verified"), dl(R, "Không ai thấy vấn đề nghiêm trọng, nhưng một người kiểm duyệt chưa xem xong.", "No one found a serious problem, but one reviewer didn't finish.")],
      unverified: ["bad", dl(R, "Suy nghĩ sâu · chưa kiểm chứng", "Deep thinking · not verified"), dl(R, "Chưa có lời giải nào qua được kiểm tra. Đây là bản tốt nhất; đọc kỹ các điểm còn mở bên dưới.", "No solution passed the checks. This is the best one; read the open problems below before you rely on it.") + cap]
    }[outcome];
    if (C) setRunSolution(R, deepMarkdown(R), true);
    setRunBadge(R, B[0], B[1]);
    // the checking panel: the attempts, the computing programs, the final review and the polishing
    const checks = [];
    checks.push("- " + dl(R, "Suy nghĩ sâu v2: ", "Deep thinking v2: ") + nA + dl(R, " lần thử; ", " attempt" + (nA > 1 ? "s" : "") + "; ") + deepUsedOf(D) + dl(R, " lượt gọi " + BRAND + "; ", " " + BRAND + " calls; ") + deepCostLine(R, D));
    D.attempts.forEach((A) => checks.push("  - " + dl(R, "Lần ", "Attempt ") + A.n + " (" + (A.kind === "normal" ? dl(R, "đường của chế độ Bình thường", "Normal mode's path") : A.kind === "research" ? dl(R, "sửa với tài liệu tìm được trên web", "repaired with web research") : dl(R, "cách giải khác: ", "other approaches: ") + A.ns.map((n) => { const X = D.cands.find((c) => c.n === n); return X ? (X.ap.title || X.ap.family) + " — " + deepWord(R, X.status) : ""; }).join("; ")) + "): " + deepWord(R, A.status)));
    if (D.tir && D.tir.programs && D.tir.programs.length) {
      checks.push("- " + dl(R, "Chương trình của " + BRAND + " (kiểu NuminaMath, máy chạy SymPy): ", BRAND + "'s own programs (NuminaMath style, run by SymPy): ") + D.tir.programs.filter((x) => x.status === "ok").length + "/" + D.tir.programs.length + dl(R, " chạy xong", " ran") + (D.tir.vote ? dl(R, "; biểu quyết đáp án: " + D.tir.vote.agree + "/" + D.tir.vote.of + " khớp", "; answer vote: " + D.tir.vote.agree + " of " + D.tir.vote.of + " agree") : ""));
      D.tir.programs.forEach((x) => checks.push("  - " + x.purpose + ": " + (x.status === "ok" ? (x.answer || "—") : "? " + x.status)));
    }
    const last = D.attempts.slice().reverse().find((A) => A.checks);
    if (last) checks.push("", "**" + dl(R, "Kiểm tra lời giải được chọn", "The check of the chosen solution") + "**", "", last.checks);
    (D.polish || []).forEach((p) => checks.push("- " + dl(R, "Làm đẹp: ", "Polishing: ") + (p.kept ? dl(R, "dùng bản viết lại (" + p.kept + "), " + p.from + " → " + p.to + " ký tự, đã qua máy và người kiểm tra", "rewrite kept (" + p.kept + "), " + p.from + " → " + p.to + " characters, passed the engines and a verifier") : p.rejected ? dl(R, "bỏ bản viết lại: ", "rewrite dropped: ") + p.rejected : dl(R, "không có bản viết lại ngắn hơn qua được kiểm tra; giữ lời giải đã kiểm chứng", "no shorter rewrite passed the checks; the verified solution is kept"))));
    if (D.polishSkipped && C && C.status === "verified") checks.push("- " + dl(R, "Làm đẹp: bỏ qua để giữ ngân sách", "Polishing: skipped to stay within the budget"));
    if (C && C.polished) deepCheckedLines(R, C, true).forEach((l) => checks.push(l));
    setRunVerdict(R, { checks: checks.join("\n") || "-", issues: doubts.length ? doubts.map((d) => "- " + d).join("\n") : "None" }, doubts.length ? dl(R, "Còn mở:", "Still open:") : "");
    R.checkSummary = B[2];
    if (isSel(R)) el.checkSummary.textContent = R.checkSummary;
    R.solMeta = deepMeta(R);
    if (isSel(R)) el.solMeta.textContent = R.solMeta;
    R.pathDeferred = !!C;
    R.status = "done";
    const good = outcome !== "unverified";
    runStatus(R, dl(R, "Xong sau " + deepTime(D.seconds) + ", " + deepUsedOf(D) + " lượt gọi " + BRAND + ", " + deepCostLine(R, D) + ".", "Done in " + deepTime(D.seconds) + ", " + deepUsedOf(D) + " " + BRAND + " calls, " + deepCostLine(R, D) + ".") + (good ? " " + dl(R, "Bấm “Tạo lộ trình học” khi bạn muốn các định lý và bước phía sau lời giải.", "Press “Build the learning path” when you want the theorems and steps behind it.") : ""), !good);
    if (isSel(R)) { renderOverview(); updateSolTools(R); }
    deepRender(R);
  }
  function deepWord(R, s) {
    const W = isVi(R)
      ? { waiting: "chờ", solving: "đang giải", checking: "đang kiểm", repairing: "đang sửa", verified: "đã kiểm, đúng", partial: "chưa kiểm xong", gaps: "còn lỗ hổng", failed: "chưa đạt", dead: "bế tắc", error: "lỗi", unverified: "chưa kiểm xong", working: "đang chạy", done: "xong" }
      : { waiting: "waiting", solving: "solving", checking: "checking", repairing: "repairing", verified: "verified", partial: "not fully checked", gaps: "gaps left", failed: "not verified", dead: "dead end", error: "error", unverified: "not fully checked", working: "running", done: "done" };
    return W[s] || s || "";
  }
  // the progress panel above the solution: stages, attempts, approaches, calls and tokens used, what is still open
  function deepRender(R) {
    if (!R || !isSel(R)) return;
    let box = q("#deepPanel");
    if (!box) { box = document.createElement("div"); box.id = "deepPanel"; box.className = "deeppanel"; box.setAttribute("aria-live", "polite"); el.solution.parentNode.insertBefore(box, el.solution); }
    const D = R.mode === "deep" ? R.deep : null;
    box.hidden = !D;
    if (!D) { box.innerHTML = ""; return; }
    const running = R.status === "running";
    const v1 = D.version !== 2;   // a run saved by Deep thinking v1 (before 2.0.0)
    const si = DEEP_STAGES.findIndex((s) => s[0] === D.stage);
    const cls = { verified: "ok", pass: "ok", done: "ok", gaps: "fixed", partial: "fixed", flag: "fixed", repairing: "fixed", failed: "bad", dead: "bad", error: "bad", unreadable: "bad" };
    const h = [];
    const used = running ? deepUsed(R) : deepUsedOf(D);
    h.push('<div class="deep-head"><strong>' + escapeHtml(dl(R, "🧠 Suy nghĩ sâu", "🧠 Deep thinking") + (v1 ? "" : " v2")) + '</strong><span class="footnote">' + escapeHtml(dl(R, "Lượt gọi " + BRAND + ": ", BRAND + " calls: ") + used + dl(R, " / tối đa ", " of at most ") + (v1 ? 40 : DEEP.maxCalls) + (v1 ? "" : " · " + deepCostLine(R, D)) + (D.seconds && !running ? " · " + deepTime(D.seconds) : "")) + "</span></div>");
    if (!v1 && (running || D.outcome === "stopped" || D.outcome === "error")) h.push('<ol class="deep-stages">' + DEEP_STAGES.map((s, i) => '<li class="' + (i < si ? "done" : i === si ? (running ? "now" : "stop") : "") + '">' + escapeHtml(dl(R, s[1], s[2])) + "</li>").join("") + "</ol>");
    if ((D.attempts || []).length) {
      h.push('<p class="deep-sub">' + escapeHtml(dl(R, "Các lần thử", "Attempts")) + '</p><ul class="deep-list">');
      D.attempts.forEach((A) => h.push('<li><span class="badge ' + (cls[A.status] || "") + '">' + escapeHtml(deepWord(R, A.status)) + "</span> " + escapeHtml(dl(R, "Lần ", "Attempt ") + A.n + ": " + (A.kind === "normal" ? dl(R, "đường của chế độ Bình thường", "Normal mode's path") : A.kind === "research" ? dl(R, "sửa với tài liệu tìm được", "repaired with research") : dl(R, "cách giải khác", "other approaches"))) + "</li>"));
      h.push("</ul>");
    }
    if ((D.cands || []).length) {
      h.push('<p class="deep-sub">' + escapeHtml(dl(R, "Các cách giải", "Approaches")) + '</p><ul class="deep-list">');
      D.cands.forEach((C) => h.push('<li><span class="badge ' + (cls[C.status] || "") + '">' + escapeHtml(deepWord(R, C.status)) + "</span> " + escapeHtml(((C.ap && (C.ap.title || C.ap.family)) || "") + (C.ap && C.ap.family && C.ap.title ? " (" + C.ap.family + ")" : "")) + (C.repairs ? ' <span class="footnote">' + escapeHtml("· " + C.repairs + dl(R, " lần sửa", C.repairs > 1 ? " repairs" : " repair")) + "</span>" : "") + (C.main ? ' <span class="footnote">' + escapeHtml(dl(R, "· được chọn", "· chosen")) + "</span>" : "") + "</li>"));
      h.push("</ul>");
    }
    if (D.tir && D.tir.status && D.tir.status !== "none") h.push('<p class="footnote">' + escapeHtml(dl(R, "Chương trình SymPy của " + BRAND + ": ", BRAND + "'s SymPy programs: ") + (D.tir.status === "working" ? dl(R, "đang chạy", "running") : (D.tir.programs || []).filter((x) => x.status === "ok").length + "/" + (D.tir.programs || []).length + dl(R, " chạy xong", " ran") + (D.tir.vote ? dl(R, " · biểu quyết " + D.tir.vote.agree + "/" + D.tir.vote.of, " · vote " + D.tir.vote.agree + "/" + D.tir.vote.of) : ""))) + "</p>");
    if (!running && D.doubts && D.doubts.length) h.push('<div class="deep-doubts"><p><strong>' + escapeHtml(dl(R, "Còn mở", "Still open")) + "</strong></p><ul>" + D.doubts.slice(0, 8).map((d) => "<li>" + escapeHtml(String(d).replace(/^-\s*/, "")) + "</li>").join("") + "</ul></div>");
    box.innerHTML = h.join("");
  }
  function deepRecord(D) {
    return {
      version: D.version || 1, outcome: D.outcome || "", seconds: D.seconds || 0, calls: D.used != null ? D.used : D.calls || 0, tokens: D.tokens || 0, capHit: !!D.capHit, budgetStop: !!D.budgetStop, stage: D.stage || "", problem: D.problem || "",
      attempts: (D.attempts || []).map((A) => ({ n: A.n, kind: A.kind, status: A.status, outcome: A.outcome || "", ns: A.ns || [], normal: A.normal || null })),
      cands: (D.cands || []).map((C) => ({ n: C.n, ap: { title: C.ap && C.ap.title, family: C.ap && C.ap.family, isNew: !!(C.ap && C.ap.isNew) }, status: C.status, repairs: C.repairs || 0, main: !!C.main, len: C.len || 0, score: C.score === undefined ? null : C.score })),
      tir: D.tir ? { status: D.tir.status, programs: (D.tir.programs || []).map((x) => ({ kind: x.kind, purpose: x.purpose, status: x.status || "", answer: x.answer || "" })), vote: D.tir.vote || null } : null,
      judge: D.judge || [], polish: D.polish || [],
      doubts: D.doubts || []
    };
  }
