  // ---------- Deep thinking mode (#42): the BEST solution, confirmed by 5 reviewers and a final confirmation ----------
  // The aim is the shortest, cleanest, most creative correct solution, in the spirit of Lê Bá Khánh Trình's
  // special-prize solution at IMO 1979. The pipeline (research: claude/research-42-solve-modes.md):
  //  0. What the student knows + the engines, exactly as Normal mode (readBackground, solverOnly / engineStages).
  //  1. Planning: ONE call proposes 5–6 approaches from different method families, allowed methods first; the 3–4
  //     most distinct are kept (the engines test each approach's key lemma first). Never one call for several solves.
  //  2. Solving: one call per kept approach, in parallel; the engines check each answer and the key steps it marks.
  //  3. Checking: a verifier that only LISTS issues (Critical Error / Justification Gap), never fixes; at most 2
  //     repair rounds per candidate, told the located issues. An engine failure overrides any approval.
  //  4. Elegance: the verified candidates are compared in pairs, in both orders, by a judge that didn't write them;
  //     "shortest" = what is left after cutting everything that can go without changing the argument.
  //  5. Polishing: up to 2 rounds of a few targeted rewrites; the shortest rewrite that still verifies is kept.
  //  6. Five reviewers in parallel, each with its own role, none seeing another's verdict.
  //  7. Final confirmation: rules which flags are real (not a sixth vote; DeepSeekMath-V2's meta-verification rules,
  //     06e-meta-verify.js); real ones are fixed and re-checked. A re-check's doubts are meta-verified too, and a real one
  //     sends the text back for another fix: up to DEEP.fixCycles fixes, accepted only when a fresh check passes.
  //  The verifier of stage 3 lists issues first, then scores the solution 1 / 0.5 / 0 (DeepSeekMath-V2's rubric).
  // Every Claude call of the run is counted; at DEEP.maxCalls the run stops asking and says what is unconfirmed.
  const DEEP = {
    maxCalls: 40,          // hard cap on Claude calls for one problem (background, engines' translation and step checks included)
    reserve: 10,           // calls kept back for the end: step check, 5 reviewers, confirmation, one fix + its re-check
    approaches: 4,         // at most this many approaches are solved (at least 3 when the planner gives them)
    newApproaches: 1,      // at most this many of them may use methods beyond what the student knows
    repairRounds: 2,       // per candidate
    fixCycles: 2,          // final stage: fix → engines + step check + second look → meta-check of its doubts, at most this many times
    polishRounds: 2,
    polishVerifies: 2,     // rewrites verified per polishing round (shortest first)
    alternatives: 2,       // shown under "Other ways to solve it"
    parallel: 5,           // Claude calls in flight at once
    engineSeconds: 20,     // algebra solver budget per check
    strong: { effort: "high" },    // the model picked in Settings: planner, solvers, verifier, polish, reviewers 1, 2, 5, confirmation
    light: { effort: "medium" }    // lightOptsFor (Sonnet when "Save usage" is on): elegance judge, reviewers 3 and 4
  };
  if (window.__DEEP_TEST) Object.assign(DEEP, window.__DEEP_TEST);   // test pages only (dev-tests/e2e_deep_mode.py lowers maxCalls)
  const dl = (R, vi, en) => (isVi(R) ? vi : en);
  const DEEP_SPIRIT = "The goal is the BEST solution: the shortest, cleanest, most creative correct one, in the spirit of Lê Bá Khánh Trình's special-prize solution at IMO 1979 — a short, clever argument that makes the problem look easy, not a long calculation that happens to work.";
  const DEEP_STAGES = [
    ["background", "Đọc những gì bạn đã học, máy tính toán", "Reading what you know; the engines work"],
    ["plan", "Lập kế hoạch các cách giải", "Planning the approaches"],
    ["solve", "Giải theo từng cách", "Solving the approaches"],
    ["check", "Kiểm tra từng lời giải", "Checking each solution"],
    ["elegance", "Chọn lời giải đẹp nhất", "Choosing the most elegant"],
    ["polish", "Trau chuốt lời giải", "Polishing"],
    ["review", "5 người kiểm duyệt", "5 reviewers"],
    ["confirm", "Xác nhận cuối cùng", "Final confirmation"]
  ];
  const REVIEWERS = [
    { id: "steps", strong: true, en: "Every step correct", vi: "Mọi bước đều đúng" },
    { id: "gaps", strong: true, en: "Gaps and missing cases", vi: "Lỗ hổng và trường hợp bị sót" },
    { id: "known", strong: false, en: "Within what you know", vi: "Trong phạm vi bạn đã học" },
    { id: "elegance", strong: false, en: "Shorter or more elegant?", vi: "Có cách ngắn, đẹp hơn?" },
    { id: "adversary", strong: true, en: "Tries to break it", vi: "Tìm cách bác bỏ" }
  ];

  // ---------- counting and pacing the Claude calls ----------
  function deepUsed(R) { return R.deep.base + R.deep.calls; }
  function deepLeft(R) { return DEEP.maxCalls - deepUsed(R); }
  // spare calls for optional work (repairs, elegance, polishing), keeping the reserve for the end
  function deepSpare(R) { return deepLeft(R) - DEEP.reserve; }
  async function deepCall(R, prompt, opts) {
    const D = R.deep;
    if (deepUsed(R) >= DEEP.maxCalls) { D.capHit = true; throw { code: "deep_cap" }; }
    D.calls++;
    while (D.inflight >= DEEP.parallel) { await sleep(60); if (R.ctl && R.ctl.signal.aborted) throw { code: "cancelled" }; }
    D.inflight++;
    deepRender(R);
    try { return await sample(prompt, Object.assign({ __run: R.id, signal: R.ctl.signal }, opts)); }
    finally { D.inflight--; }
  }
  const deepStrong = (R, extra) => modelOptsFor(R, Object.assign({}, DEEP.strong, extra || {}));
  const deepLight = (R, extra) => lightOptsFor(R, Object.assign({}, DEEP.light, extra || {}));
  const deepAsk = (R) => (prompt, opts) => deepCall(R, prompt, opts);

  // ---------- shared prompt pieces ----------
  function deepEngineFacts(ctx) {
    const t = [ctx.agText, ctx.algText, ctx.solverText].filter(Boolean).join("\n\n");
    return t ? t + "\n" : "";
  }
  function deepKnown(ctx) {
    return noLimits(ctx)
      ? "NO LIMITS: every method counts as known. Use the most effective and suitable one, and explain each idea it needs."
      : "Build the solution only from what the student knows (" + (noBackground(ctx) ? "the grade-9 knowledge limit" : "profile" + (ctx.matsDigest ? " and their materials" : "")) + "), with their curriculum's methods, names and notation." + (ctx.keyStyle ? " A fact beyond it is proved in the solution from what is allowed." : "");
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
  function deepPlanPrompt(ctx, research) {
    return [
      "You plan solutions for a mathematics tutor in DEEP THINKING mode. " + DEEP_SPIRIT,
      "Do NOT solve the problem here: propose approaches. Each approach will be solved separately by another call.",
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
      "Then choose 3 or 4 of them to try: the most promising AND the most different from each other, \"known\" ones first (at most one \"new\" one, and only if it is much shorter).",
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
  async function deepPlan(R, research) {
    const D = R.deep;
    deepStage(R, "plan");
    const res = await deepCall(R, deepPlanPrompt(R.ctx, research), deepStrong(R));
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
    D.cands = chosen.map((ap, i) => ({ n: i + 1, ap, status: "waiting", repairs: 0, issues: [], engine: null }));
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
      R.ctx.keyStyle ? "- [Presentation] a breach of the answer-key style: more than ONE solution, remarks, numbered steps or bullets instead of answer-key lines, a mention of an engine, a tool, a numeric test or a source, or a method beyond " + keyKnowledgeShort(R.ctx) + "." : "",
      R.ctx.keyStyle && noBackground(R.ctx) ? GRADE9 : "",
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
      "<issues>one line per issue: '- [Critical Error] step n: \"the quoted text\" — why' or '- [Justification Gap] step n: \"…\" — what is missing'" + (R.ctx.keyStyle ? " or '- [Presentation] \"…\" — what breaks the answer-key style'" : "") + "; or the single word None</issues>",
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
      "",
      RULES,
      "",
      ctx.examStyle ? "Keep the exam-style layout (" + (ctx.examGeo ? "figure block first, then " : "") + "the parts line by line with reasons in brackets)." : "",
      keyRules(ctx),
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
      const res = await deepCall(R, deepSolvePrompt(R.ctx, C.ap, deepTasks(R)), deepStrong(R));
      const P = deepParseSolution(res.text);
      const solved = () => { if (R.deep.stage === "solve" && R.deep.cands.every((X) => !["waiting", "solving"].includes(X.status))) deepStage(R, "check"); };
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
        const fixed = deepParseSolution((await deepCall(R, deepRepairPrompt(R, C, told), deepStrong(R))).text);
        if (!deepAdopt(C, fixed)) break;
        C.status = "checking"; deepRender(R);
        await deepEngineCheck(R, C);
        v = await deepVerify(R, C);
      }
      C.status = v === "pass" ? "verified" : v === "gaps" ? "gaps" : v === "unread" ? "unverified" : "failed";
    } catch (e) {
      if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e;
      C.status = C.solution ? (C.verdict && C.verdict.pass ? "verified" : "unverified") : "error";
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
  // verified candidates within what the student knows compete for the main solution; the rest are disclosed alternatives
  function deepPreScore(R, C) {
    const E = C.engine || { answer: [], steps: [] };
    const checked = E.answer.filter((j) => j.v === "pass").length + E.steps.filter((s) => ["proven", "general", "numeric"].includes(s.status)).length;
    return (C.status === "verified" ? 1000 : 0) - (deepIsNew(R, C) ? 500 : 0) + 10 * checked - C.len / 100;
  }
  async function deepElegance(R) {
    const D = R.deep;
    deepStage(R, "elegance");
    const ok = D.cands.filter((C) => C.status === "verified" || C.status === "gaps");
    if (!ok.length) return null;
    const ranked = ok.slice().sort((a, b) => deepPreScore(R, b) - deepPreScore(R, a));
    const verified = ranked.filter((C) => C.status === "verified");
    const pool = (verified.length ? verified : ranked).filter((C) => !deepIsNew(R, C));
    const field = pool.length ? pool : (verified.length ? verified : ranked).filter((C, i, a) => C.methods.filter((m) => m.isNew).length === Math.min(...a.map((x) => x.methods.filter((m) => m.isNew).length)));
    let champ = field[0];
    for (const ch of field.slice(1)) {
      if (deepSpare(R) < 2) { D.judgeSkipped = true; break; }
      try { champ = await deepCompare(R, champ, ch); }
      catch (e) { if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e; break; }
      deepRender(R);
    }
    champ.main = true;
    return champ;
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
      NO_TOOL_TALK,
      "OUTPUT up to 3 blocks, nothing else:",
      "<rewrite><change>what you changed, in one line</change><idea>…</idea><answer>…</answer><solution>…</solution><methods>…</methods>" + (deepTasks(R).length ? "<claim>…</claim>" : "") + "<checks>[…]</checks></rewrite>",
      "(the tags inside a rewrite mean exactly what they mean in the solution above)",
      NO_FILLER,
      "Math in LaTeX with $...$. Write in " + ctx.lang + "."
    ].join("\n");
  }
  async function deepPolish(R, main) {
    const D = R.deep;
    deepStage(R, "polish");
    let cur = main;
    for (let round = 0; round < DEEP.polishRounds; round++) {
      if (deepSpare(R) < 2) { D.polishSkipped = true; break; }
      let res;
      try { res = await deepCall(R, deepPolishPrompt(R, cur), deepStrong(R)); }
      catch (e) { if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e; break; }
      const blocks = [...String(res.text || "").matchAll(/<rewrite>([\s\S]*?)<\/rewrite>/gi)].slice(0, 3);
      const tries = blocks.map((m) => {
        const P = deepParseSolution(m[1]);
        const T = Object.assign({}, cur, { main: true, history: cur.history, why: cur.why });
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
      log.kept = won.change || "shorter rewrite";
      log.from = cur.len; log.to = won.len;
      won.status = "verified"; won.polished = (cur.polished || 0) + 1;
      D.cands[D.cands.indexOf(cur) >= 0 ? D.cands.indexOf(cur) : D.cands.findIndex((C) => C.n === cur.n)] = won;
      cur = won;
      deepRender(R);
    }
    return cur;
  }

  // ---------- 6. five reviewers, in parallel, never seeing each other ----------
  function deepReviewPrompt(R, C, k) {
    const ctx = R.ctx, rv = REVIEWERS[k];
    const role = {
      steps: [
        "You are reviewer 1 of 5: CORRECTNESS OF EVERY STEP. Check each step: every computation, every equivalence, every theorem's hypotheses, and that the final answer is right. Use the engine results below: a step the engine marks FALSE is wrong; a claim the engine proved is right.",
        deepEngineReport(R, C), ctx.stepsText ? ctx.stepsText : "", ctx.solverText || "", ctx.agText || ""
      ],
      gaps: [
        "You are reviewer 2 of 5: GAPS AND MISSING CASES. Look for what the solution does not cover: domain conditions, boundary and equality cases, degenerate or other configurations of a figure, signs, both directions of an 'if and only if', every part of the question answered, a claim asserted without a reason, a hidden assumption, a crux waved through in a sentence. Do not re-check routine arithmetic."
      ],
      known: [
        noLimits(ctx)
          ? "You are reviewer 3 of 5: THE STUDENT'S KNOWLEDGE. The student set NO LIMITS (nothing in \"What you already know\", no documents), so any method is allowed. Check instead that every idea beyond standard school mathematics is named and explained well enough to follow, and that the method is effective and suitable (" + NO_LIMITS + ")"
          : ctx.keyStyle
          ? "You are reviewer 3 of 5: THE ANSWER-KEY STYLE AND WHAT THE STUDENT KNOWS. (a) List every theorem, formula, method, term or notation the solution uses beyond " + keyKnowledgeShort(ctx) + ", quoting the line: here nothing beyond it is acceptable unless the solution proves it from what is allowed. (b) Check that it reads like the official answer key of the grade-10 entrance exams (PTNK, Sở GD-ĐT TP.HCM): exactly ONE solution, one statement per line with reasons in brackets, the answer-key phrases, each part ending with 'Vậy …'; no second method, no remarks, no numbered steps or bullets, and no mention of an engine, a tool, a numeric test or a source. Flag each breach as [Beyond what they know] or [Presentation]."
          : "You are reviewer 3 of 5: WITHIN WHAT THE STUDENT KNOWS. List every theorem, formula, method, term or notation the solution uses that the student has NOT learnt (according to the profile" + (ctx.matsDigest ? " and their materials" : "") + "), quoting the line. Something beyond it is acceptable ONLY when the solution says so clearly (names the idea as new / beyond what they have learnt) and it is truly needed; flag it when it is used silently or isn't needed.",
        profileBlock(ctx, false)
      ],
      elegance: [
        "You are reviewer 4 of 5: COULD IT BE SHORTER OR MORE ELEGANT? " + DEEP_SPIRIT + " Flag only a CONCRETE, clearly better change: which lines can be cut without changing the argument, or which short idea replaces which steps (and check that it really works). Taste alone is not a flag. If the solution is already as short and clean as it reasonably can be, PASS.",
        noLimits(ctx) ? "" : "Any change must stay within what the student knows:\n" + (ctx.profileText || ctx.bg || "").slice(0, 2500)
      ],
      adversary: [
        "You are reviewer 5 of 5: THE ADVERSARY. Try hard to BREAK the solution: look for a counterexample to the answer or to any step, an edge case (zero, equal values, boundary of the domain, a degenerate figure, large or negative values), a misreading of the problem. Propose concrete numeric tests; an exact engine in the student's browser runs them and its results decide.",
        deepEngineReport(R, C), ctx.solverText || ""
      ]
    }[rv.id];
    return [
      role[0],
      "Review only; do NOT fix or rewrite the solution. You review alone: other reviewers check other things.",
      "",
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      "SOLUTION UNDER REVIEW:", deepText(R, C),
      "",
      role.slice(1).filter(Boolean).join("\n\n"),
      "",
      rv.id === "steps" || rv.id === "gaps" || rv.id === "adversary" ? RULES + "\n" : "",
      "OUTPUT exactly these tags, the verdict first:",
      "<verdict>PASS or FLAG</verdict>",
      "<flags>one line per problem found: '- [Critical Error | Justification Gap | Missing case | Beyond what they know | " + (ctx.keyStyle ? "Presentation | " : "") + "Shorter way | Counterexample] \"the quoted text\" — why'; or the single word None</flags>",
      rv.id === "adversary" ? "<tests>a JSON array of 1 to 5 engine tasks that would expose an error if there is one: {\"kind\": \"prove\", \"vars\": [\"x\", …], \"goal\": \"…\", \"given\": […], \"plain\": \"what it tests\"} for a claimed equality or inequality, or {\"kind\": \"evaluate\", \"goal\": \"…\", \"claim\": \"…\", \"plain\": \"…\"} for a claimed value, or {\"kind\": \"equation\", \"vars\": [\"x\"], \"goal\": \"…\", \"claim\": \"x = …\", \"plain\": \"…\"} for a claimed solution set. SymPy syntax.</tests>" : "",
      "",
      "Write the flags in " + ctx.lang + ". Math in LaTeX with $...$."
    ].join("\n");
  }
  async function deepRunTests(R, tests) {
    if (!tests.length || R.useAG === false) return [];
    const out = await fastUntil(ALG.run({ mode: "solve", tasks: tests.map((t, i) => Object.assign({}, t, { id: "a" + i })), seconds: DEEP.engineSeconds }, (DEEP.engineSeconds + 40) * 1000), R.ctl.signal);
    if (R.ctl.signal.aborted) throw { code: "cancelled" };
    return tests.map((t, i) => { const st = { say: t.plain || t.goal || "", task: t }; const r = out && out.results && out.results[i]; if (r) applyStepResult(st, r); else Object.assign(st, { status: "unchecked", note: "the engine didn't answer" }); return st; });
  }
  async function deepReview(R, C) {
    const D = R.deep;
    deepStage(R, "review");
    D.reviewers = REVIEWERS.map((rv) => ({ id: rv.id, status: "waiting", flags: [] }));
    deepRender(R);
    await Promise.all(REVIEWERS.map(async (rv, k) => {
      const out = D.reviewers[k];
      out.status = "working"; deepRender(R);
      try {
        const res = await deepCall(R, deepReviewPrompt(R, C, k), rv.strong ? deepStrong(R) : deepLight(R));
        const v = tag(res.text, "verdict").toUpperCase();
        out.flags = deepParseIssues(tag(res.text, "flags"));
        out.parsed = !!v;
        if (rv.id === "adversary") {
          let tests = deepJSON(tag(res.text, "tests"));
          tests = Array.isArray(tests) ? tests.filter((t) => t && t.kind).slice(0, 5) : [];
          D.tests = tests;
          out.tests = await deepRunTests(R, tests);
          out.tests.filter((t) => t.status === "false").forEach((t) => out.flags.push("[Counterexample] (engine) " + t.say + ": " + t.note));
        }
        out.status = !v ? "unreadable" : out.flags.length || /FLAG/.test(v) ? "flag" : "pass";
      } catch (e) {
        if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e;
        out.status = "error"; out.note = e && e.code === "deep_cap" ? "call limit reached" : errorCopy(e);
      }
      deepRender(R);
    }));
  }

  // ---------- 7. final confirmation: rule on every flag, fix the real ones, check again ----------
  function deepConfirmPrompt(R, C, flags) {
    const ctx = R.ctx;
    return [
      "You give the FINAL CONFIRMATION of a solution that five independent reviewers have checked. You do not cast another vote: you decide, for each flag they raised, whether it is REAL (the solution really has this problem) or NOT REAL (a misreading of the solution, a matter of taste, or already handled in the text), quoting the solution to support each ruling. A flag marked (engine) comes from an exact engine check and is real. A 'Shorter way' flag is real only if the proposed change clearly works and clearly makes the solution shorter or cleaner.",
      META_RULES.replace("For EACH issue", "For EACH flag").replace(" is minor, however it was labelled", " is NOT REAL here unless it is a 'Shorter way' worth making"),
      flags.length ? "" : "The reviewers raised no flags. Read the final text once more and confirm it only if nothing in it would make \"confirmed\" wrong.",
      "",
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      "THE SOLUTION:", deepText(R, C),
      "",
      deepEngineReport(R, C),
      ctx.stepsText ? "\n" + ctx.stepsText : "",
      ctx.solverText ? "\n" + ctx.solverText : "",
      "",
      noLimits(ctx) ? "" : "STUDENT PROFILE (what they know):\n" + (ctx.profileText || ctx.bg || "").slice(0, 2500) + "\n",
      "THE REVIEWERS' FLAGS:",
      flags.length ? flags.map((f, i) => (i + 1) + ". (reviewer " + (f.k + 1) + ", " + REVIEWERS[f.k].en + ") " + f.text).join("\n") : "None.",
      "",
      "OUTPUT exactly these tags, the decision first:",
      "<decision>CONFIRMED (no real flag) or FIX (at least one real flag)" + (flags.length ? "" : "; with no flags, FIX only for a real error you can quote") + "</decision>",
      "<rulings>a JSON array, one object per flag: {\"flag\": n, \"real\": true or false, \"why\": \"one sentence, in " + ctx.lang + "\"}" + (flags.length ? "" : "; with no flags, [] or one object {\"flag\": 0, \"real\": true, \"why\": \"the error, quoted\"}") + "</rulings>"
    ].join("\n");
  }
  function deepRecheckPrompt(R, C, fixed) {
    const ctx = R.ctx;
    return [
      "FINAL CONFIRMATION, second look. The solution below was corrected for these confirmed issues:",
      fixed.map((f) => "- " + f.text).join("\n"),
      "",
      "Check that (1) each issue is really fixed, and (2) the correction introduced no new error, using the engine results. Do not fix anything yourself.",
      "",
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      "THE CORRECTED SOLUTION:", deepText(R, C),
      "",
      deepEngineReport(R, C),
      ctx.stepsText ? "\n" + ctx.stepsText : "",
      "",
      RULES,
      "",
      "OUTPUT exactly these tags, the verdict first:",
      "<verdict>CONFIRMED or NOT</verdict>",
      "<doubts>one line per thing that is still wrong or doubtful, or the single word None (in " + ctx.lang + ")</doubts>"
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
  async function deepConfirm(R, C) {
    const D = R.deep;
    deepStage(R, "confirm");
    const flags = [];
    D.reviewers.forEach((rv, k) => rv.flags.forEach((text) => flags.push({ k, text, engine: /\(engine\)/.test(text) })));
    (stepsBad(R) || []).forEach((st) => flags.push({ k: 0, text: (st.status === "config" ? "[Justification Gap]" : "[Critical Error]") + " (engine) step check: " + (st.say || st.pred || "") + ": " + (st.note || "false"), engine: true }));
    D.flags = flags;
    const notRead = D.reviewers.filter((rv) => rv.status === "error" || rv.status === "unreadable");
    const res = await deepCall(R, deepConfirmPrompt(R, C, flags), deepStrong(R));
    const decision = tag(res.text, "decision").toUpperCase();
    let rulings = deepJSON(tag(res.text, "rulings"));
    rulings = Array.isArray(rulings) ? rulings : [];
    if (!decision) { D.doubts.push(dl(R, "Không đọc được kết quả xác nhận cuối cùng.", "The final confirmation couldn't be read.")); return "not_confirmed"; }
    flags.forEach((f, i) => {
      const r = rulings.find((x) => Number(x && x.flag) === i + 1);
      f.real = f.engine || !r || r.real !== false;   // engine-confirmed flags are real; a flag left without a ruling counts as real
      f.why = r && r.why ? String(r.why) : f.engine ? dl(R, "máy đã xác nhận", "confirmed by an exact engine check") : "";
    });
    const own = rulings.filter((x) => x && Number(x.flag) === 0 && x.real);
    own.forEach((x) => flags.push({ k: -1, text: String(x.why || ""), real: true, why: "" }));
    let real = flags.filter((f) => f.real);
    notRead.forEach((rv) => D.doubts.push(dl(R, "Người kiểm duyệt “", "Reviewer “") + dl(R, REVIEWERS[D.reviewers.indexOf(rv)].vi, REVIEWERS[D.reviewers.indexOf(rv)].en) + dl(R, "” không hoàn thành", "” didn't finish") + (rv.note ? ": " + rv.note : "") + "."));
    deepRender(R);
    if (!real.length) return notRead.length ? "not_confirmed" : "confirmed";
    // fix the real flags, then check the corrected text afresh (engines, step checker, a second look); the second look's
    // doubts are meta-verified, and real ones go back for another fix, up to DEEP.fixCycles (DeepSeekMath-V2, Huang & Yang)
    let todo = real.map((f) => "- " + f.text), base = C;
    const WHY = ["Five reviewers checked your solution and the final confirmation ruled these flags REAL. Fix each of them (a 'Shorter way' flag: make that change only if it keeps every step rigorous). Keep everything else word for word and keep the solution as short as it is; never change, weaken or reinterpret what the problem asks.",
      "Your corrected solution was checked again, and these problems are still there (each one checked and ruled real). Fix each of them with a real reason or a case split. Keep everything else word for word and keep the solution as short as it is; never change, weaken or reinterpret what the problem asks."];
    D.cycles = [];
    for (let cycle = 1; ; cycle++) {
      if (deepLeft(R) < 3) { todo.forEach((t) => D.doubts.push(t.replace(/^- /, ""))); D.capHit = true; return "not_confirmed"; }
      D.fixing = todo.length; deepRender(R);
      const fixed = Object.assign({}, base, { history: base.history, score: null });   // the verifier's score was for the text before the fix
      const P = deepParseSolution((await deepCall(R, deepRepairPrompt(R, base, todo, WHY[cycle === 1 ? 0 : 1]), deepStrong(R))).text);
      if (!deepAdopt(fixed, P)) { todo.forEach((t) => D.doubts.push(t.replace(/^- /, ""))); return "not_confirmed"; }
      await deepEngineCheck(R, fixed);
      const adv = D.reviewers.find((rv) => rv.id === "adversary");
      const retest = D.tests && D.tests.length ? await deepRunTests(R, D.tests) : [];
      retest.filter((t) => t.status === "false").forEach((t) => fixed.engine.fails.push("[Counterexample] (engine) " + t.say + ": " + t.note));
      if (adv) adv.retests = retest;
      await deepStepCheck(R, fixed);
      stepsBad(R).forEach((st) => fixed.engine.fails.push((st.status === "config" ? "[Justification Gap]" : "[Critical Error]") + " (engine) step check: " + (st.say || st.pred || "") + ": " + (st.note || "false")));
      fixed.len = deepLen(fixed); fixed.fixed = true;
      D.main = fixed;
      const cy = { n: cycle, told: todo.length, fails: fixed.engine.fails.length, verdict: "", doubts: 0, meta: "", real: 0 };
      D.cycles.push(cy); deepRender(R);
      let open;
      if (fixed.engine.fails.length) open = fixed.engine.fails.slice();   // exact engine findings are real: no meta-check
      else {
        const r2 = await deepCall(R, deepRecheckPrompt(R, fixed, todo.map((t) => ({ text: t.replace(/^- /, "") }))), deepStrong(R));
        const v2 = tag(r2.text, "verdict").toUpperCase();
        const doubts = deepParseIssues(tag(r2.text, "doubts"));
        D.recheck = { verdict: v2, doubts };
        cy.verdict = v2; cy.doubts = doubts.length;
        if (/CONFIRMED/.test(v2) && !/NOT/.test(v2) && !doubts.length) open = [];
        else if (!doubts.length) open = [dl(R, "Lần xem lại cuối cùng chưa xác nhận bản sửa.", "The second look didn't confirm the correction.")];
        else open = await deepMetaDoubts(R, fixed, doubts, cy);
      }
      cy.real = open.length; deepRender(R);
      if (!open.length) return notRead.length ? "not_confirmed" : "fixed_confirmed";
      if (cycle >= DEEP.fixCycles || deepLeft(R) < 4) { open.forEach((d) => D.doubts.push(d)); return "not_confirmed"; }
      todo = open.map((d) => "- " + d); base = fixed;
    }
  }
  // the second look's doubts, meta-verified before they count (one call); unreadable → every doubt stays
  async function deepMetaDoubts(R, C, doubts, cy) {
    if (deepLeft(R) < 1) { cy.meta = "skipped"; return doubts; }
    try {
      const res = await deepCall(R, metaVerifyPrompt(R.ctx, { who: "A final second look", solution: deepText(R, C), issues: doubts, context: [deepEngineReport(R, C), R.ctx.stepsText, R.ctx.solverText] }), deepStrong(R));
      const M = metaParse(res.text);
      if (!M.read) { cy.meta = "unreadable"; return doubts; }
      cy.meta = "done";
      return doubts.filter((d, i) => { const r = M.rulings.find((x) => x.n === i + 1); return !r || (r.real && r.severity !== "minor"); });
    } catch (e) {
      if (e && (e.code === "cancelled" || isPermanent(e.code) || e.code === "deep_cap")) throw e;
      cy.meta = "error"; return doubts;
    }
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
    const D = R.deep = { t0: Date.now(), calls: 0, base: 0, inflight: 0, stage: "", problem: "", approaches: [], cands: [], judge: [], polish: [], reviewers: [], flags: [], doubts: [], outcome: "", seconds: 0, capHit: false };
    setStyle(R);
    renderQueue();
    if (isSel(R)) selectRun(R);
    try {
      // 0. what the student knows and the engines, exactly as in Normal mode (in parallel)
      deepStage(R, "background");
      runStatus(R, dl(R, "Chế độ Suy nghĩ sâu: thử nhiều cách giải, chọn cách đẹp nhất, 5 người kiểm duyệt rồi xác nhận lần cuối. Chậm hơn và dùng nhiều lượt Claude hơn hẳn.", "Deep thinking: several approaches, the most elegant one chosen, 5 reviewers and a final confirmation. Slower, and uses much more of your Claude plan."));
      setRunBadge(R, "", dl(R, "Suy nghĩ sâu · đang làm", "Deep thinking · working"));
      const bgP = readBackground(R, signal);
      const engP = R.useAG === false ? Promise.resolve() : looksGeometric(ctx) ? engineStages(R, signal) : solverOnly(R, signal);
      bgP.catch(() => {}); engP.catch(() => {});
      let research;
      try { [research] = await Promise.all([bgP, engP]); }
      catch (e) { if (R.ctl && !(e && e.code === "cancelled")) R.ctl.abort(); throw e; }
      D.base = (R.usage && R.usage.calls) || 0;

      // 1. plan, 2–3. solve and check each kept approach in parallel
      await deepPlan(R, research);
      deepStage(R, "solve");
      runStatus(R, dl(R, "Đang giải " + D.cands.length + " cách khác nhau cùng lúc; mỗi lời giải được máy và một người kiểm tra.", "Solving " + D.cands.length + " different approaches at once; each is checked by the engines and a verifier."));
      await Promise.all(D.cands.map((C) => deepCandidate(R, C)));
      if (signal.aborted) throw { code: "cancelled" };
      if (D.stage === "solve") deepStage(R, "check");

      // 4. the most elegant verified candidate
      let main = await deepElegance(R);
      if (!main) { deepFinish(R, "none_verified"); return deepEnd(R); }
      // 5. polish it
      main = await deepPolish(R, main);
      D.main = main;
      setRunSolution(R, deepMarkdown(R), false);
      // 6. the engine step check on the final text, then 5 reviewers
      deepStage(R, "review");
      runStatus(R, dl(R, "Máy kiểm từng bước của lời giải cuối cùng, rồi 5 người kiểm duyệt độc lập.", "The engines check every step of the final text, then 5 independent reviewers."));
      let outcome;
      try {
        await deepStepCheck(R, main);
        await deepReview(R, main);
        // 7. final confirmation
        outcome = await deepConfirm(R, D.main);
      } catch (e) {
        if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e;
        if (e && e.code !== "deep_cap") throw e;
        D.capHit = true; outcome = "not_confirmed";
        D.reviewers.forEach((rv, k) => { if (rv.status !== "pass" && rv.status !== "flag") D.doubts.push(dl(R, "Người kiểm duyệt " + (k + 1) + " (" + REVIEWERS[k].vi + ") chưa xem xong.", "Reviewer " + (k + 1) + " (" + REVIEWERS[k].en + ") didn't finish.")); });
        D.doubts.push(dl(R, "Đã chạm giới hạn " + DEEP.maxCalls + " lượt gọi Claude trước khi xác nhận cuối cùng xong.", "The limit of " + DEEP.maxCalls + " Claude calls was reached before the final confirmation finished."));
      }
      deepFinish(R, outcome);
    } catch (e) {
      if (e && e.code === "cancelled") {
        R.status = "stopped"; D.outcome = "stopped";
        runStatus(R, dl(R, "Đã dừng. Phần đã xong được giữ lại.", "Stopped. What finished is kept."));
        const best = D.main || D.cands.find((C) => C.status === "verified");
        if (best) { D.main = best; setRunSolution(R, deepMarkdown(R), true); setRunBadge(R, "", dl(R, "Suy nghĩ sâu · đã dừng", "Deep thinking · stopped")); }
      } else if (e && e.code === "deep_cap") {
        D.capHit = true; deepFinish(R, D.main ? "not_confirmed" : "none_verified");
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
    const adv = withSteps && R.deep && R.deep.reviewers && R.deep.reviewers.find((rv) => rv.id === "adversary");
    const tests = adv ? (adv.retests && adv.retests.length ? adv.retests : adv.tests || []) : [];
    if (tests.length) {
      const bad = tests.filter((t) => t.status === "false").length, done = tests.filter((t) => t.status !== "unchecked").length;
      out.push("- " + dl(R, "Phép thử của người kiểm duyệt 5 (máy chạy): " + done + "/" + tests.length + " đã chạy, " + (bad ? bad + " thất bại" : "không cái nào thất bại"), "The adversarial reviewer's tests (run by the engine): " + done + " of " + tests.length + " ran, " + (bad ? bad + " failed" : "none failed")));
    }
    return out;
  }
  function deepMarkdown(R) {
    const D = R.deep, C = D.main, ctx = R.ctx;
    const disclose = (X) => { const extra = (X.methods || []).filter((m) => m.isNew); return extra.length && !noLimits(ctx) ? "> **" + dl(R, "Ngoài những gì bạn đã học", "Beyond what you've learnt") + ":** " + extra.map((m) => m.name + (m.why ? " (" + m.why + ")" : "")).join("; ") : ""; };
    const out = ["## Problem", D.problem || ctx.problemRaw || ctx.problem];
    if (C.idea) out.push("", "## " + dl(R, "Ý tưởng chính", "Key idea"), C.idea);
    if (C.answer) out.push("", "## Answer", C.answer);
    out.push("", "## Solution");
    const dis = ctx.keyStyle ? "" : disclose(C);   // the answer key has no remarks: a new idea is marked under Key ideas used
    if (dis) out.push(dis, "");
    out.push(C.solution || "");
    if (C.stuck) out.push("", "## Your sticking point", C.stuck);
    // what the engines checked is shown under "Kiểm chứng" (the checking panel), never in the solution
    const alts = deepAlts(R);
    if (alts.length) {
      out.push("", "## " + dl(R, "Các cách giải khác", "Other ways to solve it"));
      alts.forEach((X, i) => {
        out.push("", "### " + dl(R, "Cách ", "Method ") + (i + 2) + ": " + (X.ap.title || X.ap.family) + (X.ap.family && X.ap.title ? " (" + X.ap.family + ")" : ""));
        if (X.why) out.push("_" + X.why + "_", "");
        const d = disclose(X);
        if (d) out.push(d, "");
        if (X.idea) out.push("**" + dl(R, "Ý tưởng", "Idea") + ":** " + X.idea, "");
        out.push(X.solution || "");
      });
    }
    if ((C.methods || []).length) out.push("", "## Key ideas used", C.methods.map((m) => "- **" + m.name + "**" + (m.isNew && !noLimits(ctx) ? " (" + dl(R, "ngoài những gì bạn đã học", "beyond what you've learnt") + ")" : "")).join("\n"));
    return cleanFiller(out.join("\n"));
  }
  // the verified alternatives shown under "Other ways to solve it"; none in the answer-key style (ONE solution)
  function deepAlts(R) {
    const D = R.deep, C = D.main;
    if (R.ctx.keyStyle || !C) return [];
    return D.cands.filter((X) => X !== C && X.n !== C.n && X.status === "verified").sort((a, b) => deepPreScore(R, b) - deepPreScore(R, a)).slice(0, DEEP.alternatives);
  }
  function deepMeta(R) {
    const D = R.deep || {};
    const m = MODELS.find((x) => x.id === R.model) || MODELS[0];
    return dl(R, "Chế độ Suy nghĩ sâu", "Deep thinking") + " · " + (m.id === "inherit" ? dl(R, "mô hình bạn dùng trong Claude", "the model you use in Claude") : m.name) + " · " + deepUsedOf(D) + dl(R, " lượt gọi Claude", " Claude calls") + (D.seconds ? " · " + deepTime(D.seconds) : "") + (R.useWeb ? "" : " · " + dl(R, "không tìm trên web", "no web search"));
  }
  const deepUsedOf = (D) => (D.base || 0) + (D.calls || 0);
  const deepTime = (s) => (s >= 90 ? Math.round(s / 60) + " min" : s + " s");
  function deepFinish(R, outcome) {
    const D = R.deep;
    D.outcome = outcome;
    D.seconds = Math.round((Date.now() - D.t0) / 1000);
    const C = D.main;
    const verifiedN = D.cands.filter((X) => X.status === "verified").length;
    const realN = D.flags.filter((f) => f.real).length;
    if (outcome === "none_verified") {
      // nothing passed: show the candidate with the fewest issues, clearly labelled
      const best = D.cands.filter((X) => X.solution).sort((a, b) => a.issues.length - b.issues.length)[0];
      if (best) { D.main = best; best.issues.forEach((i) => D.doubts.push(i)); }
      if (!best) D.doubts.push(dl(R, "Không cách nào cho ra lời giải.", "No approach produced a solution."));
    }
    const doubts = [...new Set(D.doubts)];
    D.doubts = doubts;
    const cap = D.capHit ? dl(R, " Đã chạm giới hạn " + DEEP.maxCalls + " lượt gọi Claude.", " The limit of " + DEEP.maxCalls + " Claude calls was reached.") : "";
    const B = {
      confirmed: ["ok", dl(R, "Suy nghĩ sâu · 5 người kiểm duyệt đã xác nhận", "Deep thinking · confirmed by 5 reviewers"), dl(R, "Cả 5 người kiểm duyệt và lần xác nhận cuối cùng đều không thấy vấn đề thật nào; máy đã kiểm những gì kiểm được.", "All 5 reviewers and the final confirmation found no real issue; the engines checked what they could.")],
      fixed_confirmed: ["fixed", dl(R, "Suy nghĩ sâu · đã sửa rồi xác nhận", "Deep thinking · corrected, then confirmed"), dl(R, "Người kiểm duyệt nêu " + realN + " vấn đề thật; chúng đã được sửa, máy kiểm lại và lần xác nhận cuối cùng chấp nhận bản sửa.", "The reviewers raised " + realN + " real issue" + (realN > 1 ? "s" : "") + "; they were fixed, re-checked by the engines, and the final confirmation accepted the correction.")],
      not_confirmed: ["bad", dl(R, "Suy nghĩ sâu · chưa xác nhận", "Deep thinking · not confirmed"), dl(R, "Lời giải chưa được xác nhận. Đọc những điểm còn nghi ngờ bên dưới.", "This solution is not confirmed. Read what is still doubtful below.") + cap],
      none_verified: ["bad", dl(R, "Suy nghĩ sâu · không cách nào qua kiểm tra", "Deep thinking · no approach passed the check"), dl(R, "Không lời giải nào qua được bước kiểm tra. Đây là bản có ít lỗi nhất; đừng tin nó.", "No solution passed verification. This is the one with the fewest issues; don't rely on it.") + cap]
    }[outcome];
    if (D.main) setRunSolution(R, deepMarkdown(R), true);
    setRunBadge(R, B[0], B[1]);
    // the verdict box: each reviewer, the confirmation's rulings, and what is still doubtful
    const checks = [];
    D.reviewers.forEach((rv, k) => checks.push("- " + dl(R, "Người kiểm duyệt ", "Reviewer ") + (k + 1) + " (" + dl(R, REVIEWERS[k].vi, REVIEWERS[k].en) + "): " + (rv.status === "pass" ? "✓ " + dl(R, "đạt", "pass") : rv.status === "flag" ? "⚑ " + rv.flags.length + dl(R, " điểm cần xem", " flag" + (rv.flags.length > 1 ? "s" : "")) : "? " + (rv.note || rv.status))));
    D.flags.forEach((f) => checks.push("  - " + (f.real ? dl(R, "THẬT: ", "REAL: ") : dl(R, "không thật: ", "not real: ")) + f.text + (f.why ? " — _" + f.why + "_" : "")));
    if (D.reviewers.length) checks.push("- " + dl(R, "Xác nhận cuối cùng: ", "Final confirmation: ") + ({ confirmed: dl(R, "đã xác nhận", "confirmed"), fixed_confirmed: dl(R, "đã sửa các điểm thật và xác nhận bản sửa", "real flags fixed, correction confirmed"), not_confirmed: dl(R, "chưa xác nhận", "not confirmed") }[outcome] || outcome));
    (D.cycles || []).forEach((cy) => checks.push("  - " + dl(R, "Lần sửa " + cy.n + ": ", "Fix " + cy.n + ": ") + (cy.fails
      ? dl(R, cy.fails + " lỗi máy tìm thấy", cy.fails + " found by the engines")
      : dl(R, "lần xem lại " + (cy.doubts ? "nêu " + cy.doubts + " điểm nghi ngờ" : "đạt"), "second look " + (cy.doubts ? "raised " + cy.doubts + " doubt" + (cy.doubts > 1 ? "s" : "") : "passed")) + (cy.meta === "done" ? dl(R, "; kiểm lại (kiểu DeepSeekMath-V2): " + cy.real + " có thật", "; meta-check (DeepSeekMath-V2 style): " + cy.real + " real") : cy.meta ? dl(R, "; kiểm lại không đọc được, nên mọi điểm vẫn được tính", "; meta-check couldn't be read, so every doubt still counts") : ""))));
    if (C) deepCheckedLines(R, D.main, true).forEach((l) => checks.push(l));
    if (C) deepAlts(R).forEach((X, i) => { const l = deepCheckedLines(R, X, false); if (l.length) checks.push("- " + dl(R, "Cách ", "Method ") + (i + 2) + " (" + (X.ap.title || X.ap.family) + "):", ...l.map((x) => "  " + x)); });
    setRunVerdict(R, { checks: checks.join("\n") || "-", issues: doubts.length ? doubts.map((d) => "- " + d.replace(/^-\s*/, "")).join("\n") : "None" }, doubts.length ? dl(R, "Còn nghi ngờ:", "Still doubtful:") : "");
    R.checkSummary = B[2];
    if (isSel(R)) el.checkSummary.textContent = R.checkSummary;
    R.solMeta = deepMeta(R);
    if (isSel(R)) el.solMeta.textContent = R.solMeta;
    R.pathDeferred = !!D.main;
    R.status = "done";
    runStatus(R, dl(R, "Xong sau " + deepTime(D.seconds) + ", " + deepUsedOf(D) + " lượt gọi Claude, " + verifiedN + "/" + D.cands.length + " cách giải qua kiểm tra.", "Done in " + deepTime(D.seconds) + ", " + deepUsedOf(D) + " Claude calls, " + verifiedN + " of " + D.cands.length + " approaches verified.") + (outcome === "confirmed" || outcome === "fixed_confirmed" ? " " + dl(R, "Bấm “Tạo lộ trình học” khi bạn muốn các định lý và bước phía sau lời giải.", "Press “Build the learning path” when you want the theorems and steps behind it.") : ""), outcome === "none_verified");
    if (isSel(R)) { renderOverview(); updateSolTools(R); }
    deepRender(R);
  }
  // the progress panel above the solution: stages, approaches, reviewers, calls used, and what is still doubtful
  function deepRender(R) {
    if (!R || !isSel(R)) return;
    let box = q("#deepPanel");
    if (!box) { box = document.createElement("div"); box.id = "deepPanel"; box.className = "deeppanel"; box.setAttribute("aria-live", "polite"); el.solution.parentNode.insertBefore(box, el.solution); }
    const D = R.mode === "deep" ? R.deep : null;
    box.hidden = !D;
    if (!D) { box.innerHTML = ""; return; }
    const running = R.status === "running";
    const si = DEEP_STAGES.findIndex((s) => s[0] === D.stage);
    const W = isVi(R)
      ? { waiting: "chờ", solving: "đang giải", checking: "đang kiểm", repairing: "đang sửa", verified: "đã kiểm, đúng", gaps: "còn lỗ hổng", failed: "sai", dead: "bế tắc", error: "lỗi", unverified: "chưa kiểm xong", working: "đang xem", pass: "đạt", flag: "có điểm cần xem", unreadable: "không đọc được" }
      : { waiting: "waiting", solving: "solving", checking: "checking", repairing: "repairing", verified: "verified", gaps: "gaps left", failed: "failed", dead: "dead end", error: "error", unverified: "not fully checked", working: "reviewing", pass: "pass", flag: "flagged", unreadable: "unreadable" };
    const cls = { verified: "ok", pass: "ok", gaps: "fixed", flag: "fixed", repairing: "fixed", failed: "bad", dead: "bad", error: "bad", unreadable: "bad" };
    const h = [];
    h.push('<div class="deep-head"><strong>' + escapeHtml(dl(R, "🧠 Suy nghĩ sâu", "🧠 Deep thinking")) + '</strong><span class="footnote">' + escapeHtml(dl(R, "Lượt gọi Claude: ", "Claude calls: ") + (D.stage === "background" && running ? (R.usage && R.usage.calls) || 0 : deepUsedOf(D)) + dl(R, " / tối đa ", " of at most ") + DEEP.maxCalls + (D.seconds && !running ? " · " + deepTime(D.seconds) : "")) + "</span></div>");
    if (running || D.outcome === "stopped" || D.outcome === "error") h.push('<ol class="deep-stages">' + DEEP_STAGES.map((s, i) => '<li class="' + (i < si ? "done" : i === si ? (running ? "now" : "stop") : "") + '">' + escapeHtml(dl(R, s[1], s[2])) + "</li>").join("") + "</ol>");
    if (D.cands.length) {
      h.push('<p class="deep-sub">' + escapeHtml(dl(R, "Các cách giải", "Approaches")) + '</p><ul class="deep-list">');
      D.cands.forEach((C) => h.push('<li><span class="badge ' + (cls[C.status] || "") + '">' + escapeHtml(W[C.status] || C.status) + "</span> " + escapeHtml((C.ap.title || C.ap.family) + (C.ap.family && C.ap.title ? " (" + C.ap.family + ")" : "")) + (C.ap.isNew && !noLimits(R.ctx) ? ' <span class="footnote">' + escapeHtml(dl(R, "· ngoài những gì đã học", "· beyond what you've learnt")) + "</span>" : "") + (C.repairs ? ' <span class="footnote">' + escapeHtml("· " + C.repairs + dl(R, " lần sửa", C.repairs > 1 ? " repairs" : " repair")) + "</span>" : "") + (C.main ? ' <span class="footnote">' + escapeHtml(dl(R, "· được chọn", "· chosen")) + (C.polished ? escapeHtml(dl(R, ", đã trau chuốt", ", polished")) : "") + "</span>" : "") + "</li>"));
      h.push("</ul>");
    }
    if (D.reviewers.length) {
      h.push('<p class="deep-sub">' + escapeHtml(dl(R, "5 người kiểm duyệt", "5 reviewers")) + '</p><ul class="deep-list">');
      D.reviewers.forEach((rv, k) => h.push('<li><span class="badge ' + (cls[rv.status] || "") + '">' + escapeHtml(W[rv.status] || rv.status) + "</span> " + escapeHtml((k + 1) + ". " + dl(R, REVIEWERS[k].vi, REVIEWERS[k].en)) + "</li>"));
      h.push("</ul>");
    }
    if (!running && D.doubts && D.doubts.length) h.push('<div class="deep-doubts"><p><strong>' + escapeHtml(dl(R, "Còn nghi ngờ", "Still doubtful")) + "</strong></p><ul>" + D.doubts.slice(0, 8).map((d) => "<li>" + escapeHtml(d.replace(/^-\s*/, "")) + "</li>").join("") + "</ul></div>");
    box.innerHTML = h.join("");
  }
  function deepRecord(D) {
    return {
      outcome: D.outcome || "", seconds: D.seconds || 0, calls: D.calls || 0, base: D.base || 0, capHit: !!D.capHit, stage: D.stage || "", problem: D.problem || "",
      cands: (D.cands || []).map((C) => ({ n: C.n, ap: { title: C.ap.title, family: C.ap.family, isNew: !!C.ap.isNew }, status: C.status, repairs: C.repairs || 0, main: !!C.main, polished: C.polished || 0, len: C.len || 0, score: C.score === undefined ? null : C.score })),
      cycles: D.cycles || [],
      judge: D.judge || [], polish: D.polish || [],
      reviewers: (D.reviewers || []).map((rv) => ({ id: rv.id, status: rv.status, flags: rv.flags || [], note: rv.note || "" })),
      flags: (D.flags || []).map((f) => ({ k: f.k, text: f.text, real: !!f.real, why: f.why || "" })),
      doubts: D.doubts || []
    };
  }
