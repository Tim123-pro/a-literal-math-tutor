  // ---------- Deep thinking mode (#42): the BEST solution, confirmed by 5 reviewers ----------
  // The aim is the shortest, cleanest, most creative correct solution, in the spirit of Lê Bá Khánh Trình's
  // special-prize solution at IMO 1979. The run follows the Huang–Yang verify-and-repair loop with extra stages for
  // elegance (research: claude/research-42-solve-modes.md):
  //   1. plan     one planner call proposes 5–6 approaches from different method families (what the student knows
  //               first); the engines test the key lemmas they can; the 3–4 most distinct are kept
  //   2. solve    one solver call per kept approach, in parallel (never several approaches in one call)
  //   3. check    the engines check each candidate's answer and marked steps; a verifier lists issues only
  //               (Critical Error / Justification Gap, it never fixes); at most 2 located repairs per candidate;
  //               an engine failure overrides any approval
  //   4. elegance verified candidates within what the student knows meet in pairs, in both orders, before a judge
  //               that wrote neither; "shortest" = what is left after cutting what can go without changing the argument
  //   5. polish   up to 2 rounds of a few targeted rewrites; the shortest rewrite that still verifies is kept
  //   6. review   5 independent reviewers in parallel (correctness with the engine step check, gaps, what the student
  //               knows, elegance, adversarial with tests the engines run); none sees another's verdict
  //   7. confirm  the final confirmation decides which flags are real (it does not vote); real ones are fixed and
  //               re-checked. "Confirmed by 5 reviewers" only when everything passes; otherwise what is doubtful is said.
  // Normal mode's background reading, engines, step checker and prompt blocks are reused. Every Claude call is
  // counted and capped, so one problem can't run away; later stages keep a reserve of calls.
  const DEEP = {
    maxCalls: 40,                 // hard cap on Claude calls for one problem (background and engine translation included)
    approaches: 6,                // asked of the planner
    keep: 4,                      // approaches solved (the most distinct; at most one beyond what the student knows)
    repairRounds: 2,              // per candidate
    polishRounds: 2, polishTries: 2,
    fixCycles: 2,                 // fix → re-check cycles after the final confirmation
    tournament: 4,                // most candidates in the elegance comparison
    engineSeconds: 10,
    plan: { effort: "high" }, solve: { effort: "high" }, verify: { effort: "high" }, repair: { effort: "high" },
    judge: { effort: "medium", light: true }, polish: { effort: "high" }, confirm: { effort: "high" },
    // narrow roles may run on the lighter model (when "Save usage" is on); rigour and the adversary on the run's model
    reviewers: [
      { id: "correct", effort: "high" }, { id: "gaps", effort: "high" }, { id: "scope", effort: "medium", light: true },
      { id: "elegant", effort: "medium", light: true }, { id: "adversary", effort: "high" }
    ]
  };
  // calls the later stages must keep in reserve (so the 5 reviewers and the confirmation always run)
  const DEEP_TAIL = 7;   // the final step check, 5 reviewers, the confirmation
  const DEEP_FIX = 5;    // one fix cycle: repair, verify, step check, a reviewer again, the confirmation
  const DEEP_POLISH = 2; // one polish call and one verification
  const deepL = (R, vi, en) => (isVi(R) ? vi : en);
  const DEEP_STAGES = ["plan", "solve", "check", "elegance", "polish", "review", "confirm"];
  const DEEP_WORDS = {
    plan: ["Lên kế hoạch các cách giải", "Planning approaches"], solve: ["Giải theo từng cách", "Solving the approaches"],
    check: ["Kiểm từng lời giải", "Checking the candidates"], elegance: ["Chọn lời giải đẹp nhất", "Choosing the most elegant"],
    polish: ["Trau chuốt", "Polishing"], review: ["5 người kiểm tra", "5 reviewers"], confirm: ["Xác nhận cuối cùng", "Final confirmation"]
  };
  const REVIEWER_NAMES = {
    correct: ["Đúng từng bước", "Every step correct"], gaps: ["Lỗ hổng và trường hợp bị sót", "Gaps and missing cases"],
    scope: ["Trong phạm vi đã học", "Within what you know"], elegant: ["Ngắn gọn, đẹp hơn được không", "Shorter or more elegant?"],
    adversary: ["Phản biện (tìm phản ví dụ)", "Adversarial (counterexamples)"]
  };
  const DEEP_SPIRIT = "THE GOAL: the BEST solution. Correct and rigorous first; then the shortest, cleanest and most creative, in the spirit of Lê Bá Khánh Trình's special-prize solution at IMO 1979: not a long calculation that works, but a short, clever argument that makes the problem look easy.";

  // ---------- progress, calls and the cap ----------
  function deepStage(R, name, detail) {
    const D = R.deep, k = DEEP_STAGES.indexOf(name) + 1, w = DEEP_WORDS[name];
    D.stage = name;
    R.stage = "deep"; R.progress = Math.min(0.97, (k - 0.6) / DEEP_STAGES.length);
    R.stageLabel = deepL(R, "Suy nghĩ sâu", "Deep thinking") + " · " + k + "/" + DEEP_STAGES.length + " " + deepL(R, w[0], w[1]) + (detail ? " · " + detail : "") +
      " (" + D.calls + " " + deepL(R, "lượt gọi Claude", "Claude calls") + ", " + Math.round((Date.now() - D.t0) / 1000) + " s)";
    if (isSel(R)) renderProgress();
    renderQueue();
  }
  function deepAfford(R, need, reserve) { return R.deep.calls + need + (reserve || 0) <= DEEP.maxCalls; }
  function deepTake(R, n, signal) {
    if (signal && signal.aborted) throw { code: "cancelled" };
    if (R.deep.calls + (n || 1) > DEEP.maxCalls) throw { code: "deep_cap" };
    R.deep.calls += n || 1;
  }
  async function deepCall(R, prompt, cfg, signal) {
    deepTake(R, 1, signal);
    const opts = cfg.light ? lightOptsFor(R, { effort: cfg.effort, signal }) : modelOptsFor(R, { effort: cfg.effort, signal });
    const res = await sample(prompt, opts);
    if (signal.aborted) throw { code: "cancelled" };
    if (res && res.modelApplied) R.deep.model = res.modelApplied;
    return String((res && res.text) || "");
  }
  function deepJSON(text, name) {
    let s = String(text || "");
    const t = name ? lastTag(s, name) : "";
    if (t) s = t;
    s = s.replace(/^\s*```(?:json)?/i, "").replace(/```\s*$/, "").trim();
    const a = s.search(/[[{]/);
    if (a < 0) return null;
    const close = s[a] === "[" ? "]" : "}";
    const b = s.lastIndexOf(close);
    try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
  }
  // the engine's answer, or null when the run is stopped (a worker job can't be interrupted)
  function deepUntil(promise, signal) { return fastUntil(promise, signal); }

  // ---------- prompt blocks ----------
  function deepScope(ctx) {
    return noBackground(ctx)
      ? "WHAT YOU MAY USE: anything (see NO LIMITS); every method counts as known. Explain each idea the student needs to follow it."
      : "WHAT YOU MAY USE: what the student already knows (background, profile" + (ctx.matsDigest ? ", their materials" : "") + "), with their curriculum's methods, names and notation. A method beyond it is allowed only when the approach truly needs it, and must be marked new in <methods> with the reason.";
  }
  function deepRefs(ctx) {
    return [ctx.agText, ctx.algText, ctx.solverText].filter(Boolean).join("\n\n");
  }
  function deepSolutionMD(R, c) {
    return ["## Problem", R.ctx.problemRaw || R.ctx.problem, "", "## Answer", c.answer || "", "", "## Solution", c.solution || ""].join("\n");
  }
  function deepTagged(c) {
    return ["<keyidea>" + (c.keyidea || "") + "</keyidea>", "<answer>" + (c.answer || "") + "</answer>", "<claim>" + (c.claimLines || []).join("\n") + "</claim>",
      "<methods>" + c.methods.map((m) => "- " + m.name + (m.isNew ? " | new: " + (m.why || "") : " | known")).join("\n") + "</methods>",
      "<solution>" + (c.solution || "") + "</solution>", c.stuck ? "<stuck>" + c.stuck + "</stuck>" : "", "<checks>" + JSON.stringify(c.checks || []) + "</checks>"].filter(Boolean).join("\n");
  }
  function deepTaskList(R) {
    const T = (R.solver && R.solver.tasks) || [];
    return T.filter((t) => t && t.kind && !/^(prove|inequality|identity)$/i.test(t.kind)).map((t) => "- " + (t.part ? "part " + t.part + ": " : "") + t.kind + " · " + (t.plain || t.goal || "")).join("\n");
  }
  function deepOutputFormat(R) {
    const ctx = R.ctx, tl = deepTaskList(R);
    return [
      "OUTPUT exactly these tags, in this order, and nothing else:",
      "<keyidea>the key idea in one sentence</keyidea>",
      "<answer>the final answer in one or two lines (for a proof: what is proved)</answer>",
      tl ? "<claim>the same answer for the engine, one line per engine task below (start each line with the part letter and ')' when there are several): an equation or system → \"x = 2; x = -3\" (the word none if there is no solution); a value → the value; a solution set → a SymPy set such as Union(Interval.open(-oo, -2), Interval(1, oo))</claim>\nENGINE TASKS:\n" + tl : "<claim></claim>",
      "<methods>one line per method the solution uses: '- name | known' when the student knows it, or '- name | new: why it is needed' when it goes beyond what they know</methods>",
      "<solution>numbered steps '1. …'; name a theorem or technique in **bold** when a step uses one; the last step states the answer</solution>",
      ctx.stuck ? "<stuck>two or three sentences on exactly the difficulty the student described, pointing to the step that resolves it</stuck>" : "",
      "<checks>a JSON array (may be []) of at most 6 steps an exact algebra engine can test: {\"step\": n, \"task\": {…}}: an equality or inequality claimed in step n as kind prove (its conditions in \"given\"), or a value as kind evaluate with \"claim\". Kinds:\n" + SOLVER_KINDS + "\nSymPy syntax: * for products, ** for powers, sqrt(), Abs(), log(x, 2), pi, E; \"vars\" with domains (\"x\" real, \"a:positive\").</checks>",
      "",
      NO_FILLER,
      "Math in LaTeX with $...$ (never \\( \\)). Write <keyidea>, <answer>, <solution>" + (ctx.stuck ? ", <stuck>" : "") + " and the method names in " + ctx.lang + "."
    ].filter((x) => x !== "").join("\n");
  }

  // 1. the planner: different approaches, never solved here
  function deepPlanPrompt(ctx, research) {
    const vi = /Vietnamese/.test(ctx.lang);
    return [
      "DEEP THINKING · PLANNER. You are an olympiad coach planning how to attack one problem. Do NOT solve it.",
      DEEP_SPIRIT,
      "",
      profileBlock(ctx, true),
      stuckBlock(ctx.stuck),
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      research ? "WEB RESEARCH (hints only; may be incomplete or wrong):\n" + String(research).slice(0, 6000) + "\n" : "",
      deepRefs(ctx) ? deepRefs(ctx) + "\n" : "",
      "TASK: propose " + DEEP.approaches + " GENUINELY DIFFERENT approaches, each from a different method family (for example: a classical configuration or synthetic argument, a transformation, a clever substitution, an invariant or monotonicity, a classical inequality, SOS or a factorisation, coordinates or vectors, complex numbers, trigonometry, counting in two ways, induction, an extremal argument). Plan them one after another: each new approach must differ from every earlier one in its KEY IDEA, not only in wording.",
      noBackground(ctx)
        ? "Order them from the most promising (shortest and cleanest) to the least."
        : "Order: approaches that use ONLY what the student knows come first (at least three when possible), most promising first; then at most two that need something beyond it, with known: false on the methods they need.",
      "For each one, name the key idea, the key step (lemma) that makes it work, and how many lines a clean write-up needs. When the key step is an algebraic fact an exact engine can test, add \"check\": one engine task (an equality or inequality as kind prove with its conditions in \"given\", or a value as kind evaluate with \"claim\"). Kinds:\n" + SOLVER_KINDS,
      "",
      "OUTPUT only <approaches>[ JSON array ]</approaches>. Each item: {\"family\": the method family in a few words, \"idea\": the key idea in one or two sentences, \"lemma\": the key step to prove, \"methods\": [{\"name\": …, \"known\": true | false, \"why\": why it is needed when not known}], \"lines\": estimated lines, \"check\": an engine task or null}.",
      "Write family, idea, lemma and method names in " + ctx.lang + (vi ? " (the student's curriculum names)" : "") + "."
    ].join("\n");
  }
  // 2. one solver call per approach
  function deepSolvePrompt(R, a, n) {
    const ctx = R.ctx;
    return [
      "DEEP THINKING · SOLVE ONE APPROACH. You are an outstanding mathematician and teacher. Solve the problem with the approach below, and only that approach.",
      DEEP_SPIRIT,
      "",
      profileBlock(ctx, true),
      stuckBlock(ctx.stuck),
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      deepRefs(ctx) ? deepRefs(ctx) + "\n" : "",
      RULES,
      "",
      "APPROACH " + n + ": " + a.family,
      "Key idea: " + (a.idea || ""),
      a.lemma ? "Key step to prove: " + a.lemma : "",
      a.methods.length ? "Methods: " + a.methods.map((m) => m.name + (m.known ? "" : " (beyond what the student knows: " + (m.why || "needed") + ")")).join("; ") : "",
      "",
      deepScope(ctx),
      "Write the shortest COMPLETE and rigorous solution along this approach: every step justified, every case handled, no gaps; no line that restates the givens or repeats an earlier one; routine algebra in one line. Re-check every step and the final answer before writing.",
      "",
      deepOutputFormat(R)
    ].filter((x) => x !== "").join("\n");
  }
  // 3. the verifier finds issues, never fixes them
  function deepVerifyPrompt(R, c, engineText) {
    const ctx = R.ctx;
    return [
      "DEEP THINKING · VERIFIER. You are a meticulous grader of olympiad solutions. Your ONLY job is to find what is wrong or missing. Never fix anything and never write a corrected solution.",
      "",
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      "SOLUTION TO GRADE:", deepSolutionMD(R, c),
      "",
      deepRefs(ctx) ? deepRefs(ctx) + "\nIf the solution's final answer disagrees with an EXACT engine result above, that is a Critical Error.\n" : "",
      engineText ? engineText + "\nA FALSE result above is a Critical Error.\n" : "",
      RULES,
      "",
      "List every issue, each with one label:",
      "- Critical Error: a step that is false or breaks the logic (a wrong claim or computation, a non-equivalent transformation, a lost or extra case that changes the result, a wrong final answer).",
      "- Justification Gap: the conclusion may be right but the argument is incomplete (a key step stated without proof, a case not handled, an unproved claim a careful grader would deduct points for).",
      "Do not list wording, style or length.",
      "",
      "OUTPUT only <report>{\"verdict\": \"pass\" | \"fail\", \"issues\": [{\"type\": \"Critical Error\" | \"Justification Gap\", \"where\": \"step n\", \"quote\": \"the exact words\", \"issue\": \"what is wrong, in one or two sentences\"}]}</report>. The verdict is pass only when issues is empty. Write quote and issue in " + ctx.lang + "."
    ].join("\n");
  }
  // a located repair: told the issues, keeps the rest (also used after the final confirmation)
  function deepRepairPrompt(R, c, issues, from) {
    const ctx = R.ctx;
    return [
      "DEEP THINKING · REPAIR. " + (from === "confirm" ? "The final confirmation found the real issues below in this solution." : "A grader found the issues below in your solution.") + " Fix exactly those issues: correct what is false, fill each gap with a real argument, keep the approach, and keep everything else as it is. The problem is fixed: never change, weaken or reinterpret what it asks.",
      "",
      profileBlock(ctx, false),
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      "THE SOLUTION:", deepTagged(c),
      "",
      "THE ISSUES (located; engine results are exact):", issues.map((x) => "- " + (x.where ? "[" + x.where + "] " : "") + (x.type ? x.type + ": " : "") + (x.quote ? "“" + x.quote + "” — " : "") + x.issue).join("\n"),
      "",
      deepRefs(ctx) ? deepRefs(ctx) + "\n" : "",
      RULES,
      deepScope(ctx),
      "",
      deepOutputFormat(R)
    ].join("\n");
  }
  // 4. the elegance judge (did not write either solution)
  function deepJudgePrompt(R, a, b) {
    const ctx = R.ctx;
    return [
      "DEEP THINKING · ELEGANCE JUDGE. Two correct solutions of the same problem, written by others, are below. Decide which one is more elegant.",
      DEEP_SPIRIT,
      "",
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      "SOLUTION A:", "<keyidea>" + a.keyidea + "</keyidea>", a.solution,
      "",
      "SOLUTION B:", "<keyidea>" + b.keyidea + "</keyidea>", b.solution,
      "",
      "Judge by, in this order: (1) the key idea: an insight that makes the problem look easy beats a computation; (2) essential length: how many lines each would need after cutting everything that can go WITHOUT changing the argument (restated givens, repeated facts, routine algebra written out, unneeded cases), not the raw length as written; (3) how easy each step is to follow and to compute. Both are already checked as correct, so ignore correctness.",
      "",
      "OUTPUT only <judgement>{\"winner\": \"A\" | \"B\" | \"tie\", \"essential_lines_A\": n, \"essential_lines_B\": n, \"reason\": \"one sentence in " + ctx.lang + "\"}</judgement>"
    ].join("\n");
  }
  // 5. polishing: a few targeted rewrites of the winner
  function deepPolishPrompt(R, c) {
    const ctx = R.ctx;
    return [
      "DEEP THINKING · POLISH. Make this verified solution shorter and cleaner without changing what it proves.",
      DEEP_SPIRIT,
      "",
      profileBlock(ctx, false),
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      "THE SOLUTION:", deepTagged(c),
      "",
      RULES,
      deepScope(ctx),
      "",
      "Write up to 3 rewrites, each trying ONE different targeted improvement, for example: remove a case or step that isn't needed; replace a computation with a short structural or synthetic step; state the key lemma first so the rest follows from it; merge routine algebra into one line. Each rewrite stays complete and rigorous, keeps the same answer and stays within what the student may use. If nothing can be cut, write no rewrite.",
      "",
      "OUTPUT only <rewrite>…</rewrite> blocks (at most 3). Inside each: <change>what you changed, in a few words</change>, then the tags below.",
      deepOutputFormat(R)
    ].join("\n");
  }
  // 6. the five reviewers
  function deepReviewPrompt(R, c, role, stepsText, engineText) {
    const ctx = R.ctx, n = DEEP.reviewers.findIndex((x) => x.id === role) + 1;
    const ROLE = {
      correct: "YOUR ANGLE: check that EVERY step is correct: each claim, computation and transformation, and the final answer. Use the engine results below: a step the engines PROVED is correct; a FALSE step is an error; a step they couldn't check is yours to check by hand.",
      gaps: "YOUR ANGLE: GAPS AND MISSING CASES: claims stated without proof, cases not considered (signs, equality cases, degenerate configurations, boundary values, the domain), assumptions used but not stated, a converse not proved, a 'find all' answer without a check that the list is complete.",
      scope: noBackground(ctx)
        ? "YOUR ANGLE: the NO LIMITS rule. The student gave no background and no documents, so any method is allowed. Check that every idea the solution needs is named and explained so the student can follow it, and that nothing rests on a result that is neither standard nor proved."
        : "YOUR ANGLE: does the solution stay WITHIN WHAT THE STUDENT ALREADY KNOWS (their background, profile" + (ctx.matsDigest ? " and materials" : "") + " above)? List every method, theorem or notation it uses that the student hasn't learnt, quoting the line. One beyond it is acceptable only when the solution says so (beyond what they've learnt) and it is truly needed.",
      elegant: "YOUR ANGLE: could it be SHORTER or more ELEGANT without losing rigour? Flag a line or block that can be cut without changing the argument, or a clearly shorter route within what the student may use, with the concrete change. Do not flag a solution that is already short and clean.",
      adversary: "YOUR ANGLE: try to BREAK it. Look for counterexamples, edge cases, special and boundary values, degenerate cases, and claims that fail for some values in the domain. Propose exact or numeric tests that the engines in the student's browser will run: each tests one specific claim of the solution, written as an engine task (kinds below)."
    }[role];
    return [
      "DEEP THINKING · REVIEWER " + n + " (" + REVIEWER_NAMES[role][1].toLowerCase() + "). You are one of five independent reviewers of the solution below. You never see the other reviews. Do not fix or rewrite anything.",
      "",
      role === "scope" ? profileBlock(ctx, true) : "",
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      "THE SOLUTION:", deepSolutionMD(R, c),
      "",
      role === "correct" || role === "adversary" ? [deepRefs(ctx), stepsText, engineText].filter(Boolean).join("\n\n") + "\n" : "",
      ["correct", "gaps", "adversary"].includes(role) ? RULES + "\n" : "",
      ROLE,
      role === "adversary" ? "Engine task kinds:\n" + SOLVER_KINDS + "\nSymPy syntax: * for products, ** for powers, sqrt(), Abs(); \"vars\" with domains; conditions in \"given\"; a claimed value or solution set in \"claim\"." : "",
      "",
      "OUTPUT only <review>{\"pass\": true | false, \"flags\": [{\"severity\": \"critical\" | \"major\" | \"minor\", \"where\": \"step n\", \"quote\": \"the exact words\", \"issue\": \"one or two sentences\"}]" + (role === "adversary" ? ", \"tests\": [{\"claim\": \"what the solution claims, in a few words\", \"task\": {…}}] (at most 4)" : "") + "}</review>",
      "critical: the solution is wrong because of it; major: a real gap a grader would deduct points for; minor: wording or a small improvement. pass is true when there is no critical or major flag. Write quote and issue in " + ctx.lang + "."
    ].filter((x) => x !== "").join("\n");
  }
  // 7. the final confirmation decides; it does not vote
  function deepConfirmPrompt(R, c, flags, stepsText) {
    const ctx = R.ctx;
    return [
      "DEEP THINKING · FINAL CONFIRMATION. Independent reviewers checked the solution below and raised the flags listed. You do not vote. For EACH flag decide whether it is REAL (the solution really has this problem) or NOT REAL (the reviewer misread, the step is justified elsewhere in the solution, or it is only taste), using the quoted evidence and the engine results. Engine results are exact.",
      "",
      noBackground(ctx) ? NO_LIMITS : "STUDENT BACKGROUND (their own words):\n" + (ctx.bg || "") + "\n\nSTUDENT PROFILE:\n" + (ctx.profileText || "").slice(0, 3000),
      "",
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      "THE SOLUTION:", deepSolutionMD(R, c),
      "",
      [deepRefs(ctx), stepsText].filter(Boolean).join("\n\n"),
      "",
      "THE FLAGS:", flags.map((f) => "- " + f.id + " (reviewer: " + f.by + ", " + f.severity + ")" + (f.where ? " [" + f.where + "]" : "") + (f.quote ? " “" + f.quote + "”" : "") + ": " + f.issue).join("\n"),
      "",
      "OUTPUT only <decisions>[{\"id\": \"F1\", \"real\": true | false, \"why\": \"one sentence in " + ctx.lang + "\"}]</decisions> with one entry per flag."
    ].join("\n");
  }

  // ---------- reading the replies ----------
  function deepMethods(block) {
    return String(block || "").split("\n").map((l) => l.replace(/^\s*[-*•]\s*/, "").trim()).filter(Boolean).map((l) => {
      const i = l.indexOf("|"), rest = i < 0 ? "" : l.slice(i + 1).trim();
      return { name: (i < 0 ? l : l.slice(0, i)).trim(), isNew: /^new\b/i.test(rest), why: rest.replace(/^new\s*:?\s*/i, "").replace(/^known\b/i, "").trim() };
    });
  }
  function deepParse(text) {
    text = String(text || "");
    let checks = deepJSON(tag(text, "checks") || "[]");
    checks = Array.isArray(checks) ? checks.filter((x) => x && x.task && typeof x.task === "object" && x.task.kind).slice(0, 6) : [];
    const claim = tag(text, "claim");
    return {
      keyidea: tag(text, "keyidea"), answer: tag(text, "answer"), claimLines: claim ? claim.split("\n").map((l) => l.trim()).filter(Boolean) : [],
      methods: deepMethods(tag(text, "methods")), solution: tag(text, "solution"), stuck: tag(text, "stuck"), checks
    };
  }
  const deepLen = (c) => String(c.solution || "").replace(/\s+/g, "").length;
  const deepOutside = (R, c) => !noBackground(R.ctx) && c.methods.some((m) => m.isNew);

  // ---------- engine checks of one candidate: its answer and the steps it marked ----------
  async function deepEngineCheck(R, c, signal) {
    const base = ((R.solver && R.solver.tasks) || []).filter((t) => t && t.kind && !/^(prove|inequality|identity)$/i.test(t.kind));
    const P = { tasks: base, claimLines: c.claimLines };
    const claims = base.map((t, i) => fastClaim(P, i));
    const ans = base.map((t, i) => ({ t, claim: claims[i] })).filter((x) => x.claim);
    const steps = (c.checks || []).map((x, i) => ({ n: parseInt(x.step, 10) || i + 1, task: Object.assign({}, x.task, { id: "d" + i }), say: x.task.plain || x.task.goal || "" }));
    const E = { answers: [], steps: [], ran: false };
    if (R.useAG !== false && (ans.length || steps.length)) {
      const tasks = ans.map((x, i) => Object.assign({}, x.t, { id: "a" + i }, fastIsNone(x.claim) ? {} : { claim: x.claim })).concat(steps.map((s) => s.task));
      const out = await deepUntil(ALG.run({ mode: "solve", tasks, seconds: DEEP.engineSeconds }, (DEEP.engineSeconds + 25) * 1000), signal);
      if (signal.aborted) throw { code: "cancelled" };
      const res = (out && out.results) || [];
      E.ran = !!(out && out.results);
      ans.forEach((x, i) => {
        let j = res[i] ? fastJudge(x.t, x.claim, res[i]) : { v: "open", note: (out && out.message) || "the engine didn't answer" };
        const plug = fastPlugBack(x.t, x.claim);
        if (j.v === "open" && plug === true) j = { v: "pass", exact: false, note: "substituted into the original problem: it checks out (numeric)" };
        if (j.v === "open" && plug === false) j = { v: "fail", note: "substituted into the original problem, it does not satisfy it" };
        E.answers.push({ part: x.t.part || "", claim: x.claim, v: j.v, exact: !!j.exact, note: j.note });
      });
      steps.forEach((s, i) => {
        const st = { n: s.n, say: s.say, task: s.task };
        const r = res[ans.length + i];
        if (r) applyStepResult(st, r); else Object.assign(st, { status: "unchecked", note: "the engine didn't answer" });
        E.steps.push(st);
      });
    }
    c.engine = E;
    const issues = [];
    E.answers.filter((a) => a.v === "fail").forEach((a) => issues.push({ type: "Critical Error", where: deepL(R, "đáp án", "answer") + (a.part ? " " + a.part + ")" : ""), quote: a.claim, issue: "ENGINE: " + a.note, engine: true }));
    E.steps.filter((s) => s.status === "false").forEach((s) => issues.push({ type: "Critical Error", where: deepL(R, "bước ", "step ") + s.n, quote: s.say, issue: "ENGINE: FALSE — " + s.note, engine: true }));
    return issues;
  }
  function deepEngineText(c) {
    const E = c.engine;
    if (!E || (!E.answers.length && !E.steps.length)) return "";
    const W = { proven: "PROVED (exact)", numeric: "TRUE NUMERICALLY", false: "FALSE", unchecked: "NOT CHECKED" };
    return ["ENGINE CHECK OF THIS SOLUTION (SymPy in the student's browser; exact unless marked numeric):"]
      .concat(E.answers.map((a) => "- final answer" + (a.part ? " " + a.part + ")" : "") + " " + a.claim + ": " + (a.v === "pass" ? "AGREES" : a.v === "fail" ? "FALSE" : "NOT SETTLED") + " — " + a.note))
      .concat(E.steps.map((s) => "- step " + s.n + " (" + s.say + "): " + (W[s.status] || s.status) + (s.note ? " — " + s.note : ""))).join("\n");
  }
  // one line for the reader: which engine checked which step
  function deepEngineLine(R, c, steps) {
    const vi = isVi(R), parts = [];
    const E = c.engine;
    if (E) {
      E.answers.forEach((a) => parts.push((vi ? "đáp án" : "the answer") + (a.part ? " " + a.part + ")" : "") + ": " + (a.v === "pass" ? (a.exact ? (vi ? "SymPy kiểm chính xác" : "checked exactly by SymPy") : (vi ? "kiểm bằng số" : "checked numerically")) : a.v === "fail" ? (vi ? "SAI theo máy" : "FALSE by the engine") : (vi ? "máy chưa kết luận" : "not settled by the engine"))));
      const byStatus = (s) => E.steps.filter((x) => x.status === s).map((x) => x.n);
      if (byStatus("proven").length) parts.push((vi ? "SymPy chứng minh bước " : "SymPy proved step ") + byStatus("proven").join(", "));
      if (byStatus("numeric").length) parts.push((vi ? "kiểm bằng số bước " : "numeric check of step ") + byStatus("numeric").join(", "));
    }
    if (steps && steps.length) {
      const rows = steps.filter((s) => s.status && s.status !== "skip");
      const n = (s) => rows.filter((x) => x.status === s).length;
      if (n("proven")) parts.push((vi ? "bộ kiểm từng bước: SymPy chứng minh " : "step checker: SymPy proved ") + n("proven") + (vi ? " khẳng định" : " claim" + (n("proven") > 1 ? "s" : "")));
      if (n("general")) parts.push(n("general") + (vi ? " khẳng định hình học đúng trên hình và các hình ngẫu nhiên" : " geometry claim" + (n("general") > 1 ? "s" : "") + " true in the figure and random figures"));
      if (n("numeric")) parts.push(n("numeric") + (vi ? " khẳng định đúng bằng số" : " numerically true"));
    }
    if (R.ag && R.ag.status === "proven") parts.push(vi ? "AlphaGeometry 2 chứng minh mệnh đề" : "AlphaGeometry 2 proved the statement");
    return parts.length ? "_" + (vi ? "Máy đã kiểm: " : "Checked by the engines: ") + parts.join(" · ") + "._" : "";
  }

  // ---------- 3. check one candidate (engines, then the verifier), with located repairs ----------
  async function deepVerifyOnce(R, c, signal) {
    const engIssues = await deepEngineCheck(R, c, signal);
    const text = await deepCall(R, deepVerifyPrompt(R, c, deepEngineText(c)), DEEP.verify, signal);
    const rep = deepJSON(text, "report");
    const llm = rep && Array.isArray(rep.issues) ? rep.issues.filter((x) => x && (x.issue || x.quote)).map((x) => ({ type: /critical/i.test(x.type || "") ? "Critical Error" : "Justification Gap", where: String(x.where || ""), quote: String(x.quote || ""), issue: String(x.issue || "") })) : [];
    c.reportRead = !!rep;
    c.issues = engIssues.concat(llm);
    // an engine failure overrides any approval
    c.verified = !!rep && !c.issues.length && !/fail/i.test(String(rep.verdict || ""));
    c.approvedButEngine = !!rep && !llm.length && engIssues.length > 0;
    return c;
  }
  function deepElegCalls(n) { return n >= 3 ? 6 : n === 2 ? 2 : 0; }
  function deepLateReserve(R) {
    const n = Math.min(DEEP.tournament, R.deep.cands.filter((c) => !c.dropped && !c.outside).length);
    return deepElegCalls(n) + DEEP_POLISH + DEEP_TAIL + DEEP_FIX;
  }
  async function deepCheckCandidate(R, c, signal) {
    c.status = "checking"; deepShow(R);
    await deepVerifyOnce(R, c, signal);
    while (!c.verified && c.repairs < DEEP.repairRounds) {
      if (!c.issues.length) { c.note = "unreadable"; break; }
      if (!deepAfford(R, 2, deepLateReserve(R))) { c.note = "cap"; break; }
      c.status = "repairing"; deepShow(R);
      if (!c.firstIssues) c.firstIssues = c.issues.slice();
      const text = await deepCall(R, deepRepairPrompt(R, c, c.issues, "grader"), DEEP.repair, signal);
      const fixed = deepParse(text);
      c.repairs++;
      if (!fixed.solution) { c.note = "repair-format"; break; }
      Object.assign(c, fixed);
      c.outside = deepOutside(R, c);
      await deepVerifyOnce(R, c, signal);
    }
    c.status = c.verified ? "verified" : "failed";
    deepShow(R);
    return c;
  }

  // ---------- 4. the elegance comparison: pairs, both orders ----------
  async function deepMatch(R, a, b, signal) {
    const [t1, t2] = await Promise.all([deepCall(R, deepJudgePrompt(R, a, b), DEEP.judge, signal), deepCall(R, deepJudgePrompt(R, b, a), DEEP.judge, signal)]);
    const j1 = deepJSON(t1, "judgement") || {}, j2 = deepJSON(t2, "judgement") || {};
    const w1 = /^A$/i.test(j1.winner) ? a : /^B$/i.test(j1.winner) ? b : null;
    const w2 = /^A$/i.test(j2.winner) ? b : /^B$/i.test(j2.winner) ? a : null;
    const lines = (j, x) => { const v = Number(j[x]); return isFinite(v) && v > 0 ? v : null; };
    [[a, lines(j1, "essential_lines_A"), lines(j2, "essential_lines_B")], [b, lines(j1, "essential_lines_B"), lines(j2, "essential_lines_A")]].forEach(([c, x, y]) => { [x, y].forEach((v) => { if (v) (c.ess = c.ess || []).push(v); }); });
    // the same winner in both orders counts; a split verdict (position bias) is a tie
    const winner = w1 && w1 === w2 ? w1 : null;
    if (winner) winner.points += 1; else { a.points += 0.5; b.points += 0.5; }
    const m = { a: a.label, b: b.label, winner: winner ? winner.label : "", reason: String((winner === w1 ? j1.reason : j2.reason) || j1.reason || j2.reason || "") };
    R.deep.matches.push(m);
    return winner || (deepEss(a) <= deepEss(b) ? a : b);
  }
  const deepEss = (c) => (c.ess && c.ess.length ? c.ess.reduce((s, v) => s + v, 0) / c.ess.length : deepLen(c) / 60);
  async function deepTournament(R, pool, signal) {
    pool.forEach((c) => { c.points = 0; });
    if (pool.length === 1) return pool[0];
    const need = deepElegCalls(pool.length);
    if (!deepAfford(R, need, DEEP_POLISH + DEEP_TAIL + DEEP_FIX)) {
      // not enough calls left for the comparison: the shortest essential length wins
      R.deep.eleganceNote = "cap";
      return pool.slice().sort((x, y) => deepLen(x) - deepLen(y))[0];
    }
    if (pool.length === 4) {
      // knockout: two semi-finals at once, then the final
      const [w1, w2] = await Promise.all([deepMatch(R, pool[0], pool[1], signal), deepMatch(R, pool[2], pool[3], signal)]);
      const w = await deepMatch(R, w1, w2, signal);
      w.points += 1;
      return w;
    }
    const pairs = [];
    for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) pairs.push([pool[i], pool[j]]);
    await Promise.all(pairs.map(([x, y]) => deepMatch(R, x, y, signal)));
    return pool.slice().sort((x, y) => y.points - x.points || deepEss(x) - deepEss(y) || deepLen(x) - deepLen(y))[0];
  }

  // ---------- 5. polishing: keep the shortest rewrite that still verifies ----------
  async function deepPolish(R, win, signal) {
    const D = R.deep;
    D.polish = { rounds: 0, kept: 0, tried: 0, from: deepLen(win), to: deepLen(win), changes: [] };
    let cur = win;
    for (let round = 0; round < DEEP.polishRounds; round++) {
      if (!deepAfford(R, DEEP_POLISH, DEEP_TAIL + DEEP_FIX)) { D.polish.cap = true; break; }
      deepStage(R, "polish", deepL(R, "vòng ", "round ") + (round + 1));
      runStatus(R, deepL(R, "Đang tìm cách viết ngắn hơn mà vẫn đúng…", "Looking for shorter rewrites that still verify…"));
      const text = await deepCall(R, deepPolishPrompt(R, cur), DEEP.polish, signal);
      D.polish.rounds++;
      const rewrites = [...text.matchAll(/<rewrite>([\s\S]*?)<\/rewrite>/gi)].map((m) => Object.assign(deepParse(m[1]), { change: tag(m[1], "change") }))
        .filter((x) => x.solution && deepLen(x) < deepLen(cur) * 0.95).sort((x, y) => deepLen(x) - deepLen(y));
      let kept = null;
      for (const rw of rewrites.slice(0, DEEP.polishTries)) {
        if (!deepAfford(R, 1, DEEP_TAIL + DEEP_FIX)) { D.polish.cap = true; break; }
        const cand = Object.assign({}, cur, rw, { label: cur.label, family: cur.family, issues: [], ess: null });
        cand.outside = deepOutside(R, cand);
        D.polish.tried++;
        await deepVerifyOnce(R, cand, signal);
        // a rewrite that drifts beyond what the student knows is not an improvement
        if (cand.verified && (!cand.outside || cur.outside)) { kept = cand; break; }
      }
      if (!kept) break;
      D.polish.kept++; D.polish.changes.push(kept.change || "");
      D.polish.to = deepLen(kept);
      cur = kept;
      deepShow(R);
    }
    return cur;
  }

  // ---------- 6. the five reviewers, in parallel ----------
  async function deepReview(R, c, roles, stepsText, signal) {
    const flags = [];
    const out = await Promise.all(roles.map(async (role) => {
      const cfg = DEEP.reviewers.find((x) => x.id === role);
      const text = await deepCall(R, deepReviewPrompt(R, c, role, stepsText, deepEngineText(c)), cfg, signal);
      const rv = deepJSON(text, "review");
      const res = { role, read: !!rv, pass: !!(rv && rv.pass !== false), flags: [], tests: [] };
      if (rv && Array.isArray(rv.flags)) res.flags = rv.flags.filter((f) => f && (f.issue || f.quote)).map((f) => ({ by: role, severity: /critical/i.test(f.severity) ? "critical" : /major/i.test(f.severity) ? "major" : "minor", where: String(f.where || ""), quote: String(f.quote || ""), issue: String(f.issue || "") }));
      if (rv && Array.isArray(rv.tests)) res.tests = rv.tests.filter((t) => t && t.task && typeof t.task === "object" && t.task.kind).slice(0, 4);
      return res;
    }));
    // the adversary's tests run in the engines: a refuted claim is a real flag, whatever anyone says
    for (const res of out) {
      if (!res.tests.length || R.useAG === false) continue;
      const r = await deepUntil(ALG.run({ mode: "solve", tasks: res.tests.map((t, i) => Object.assign({}, t.task, { id: "x" + i })), seconds: DEEP.engineSeconds }, (DEEP.engineSeconds + 25) * 1000), signal);
      if (signal.aborted) throw { code: "cancelled" };
      res.testResults = res.tests.map((t, i) => {
        const st = { say: t.claim || t.task.plain || t.task.goal || "", task: t.task };
        if (r && r.results && r.results[i]) applyStepResult(st, r.results[i]); else Object.assign(st, { status: "unchecked", note: "the engine didn't answer" });
        return st;
      });
      res.testResults.filter((st) => st.status === "false").forEach((st) => res.flags.push({ by: "adversary", severity: "critical", where: "", quote: st.say, issue: deepL(R, "Máy tìm thấy phản ví dụ: ", "The engine refuted it: ") + st.note, engine: true }));
      if (res.testResults.some((st) => st.status === "false")) res.pass = false;
    }
    out.forEach((res) => res.flags.forEach((f) => flags.push(f)));
    return { reviews: out, flags };
  }
  function deepStepFlags(R, steps) {
    return (steps || []).filter((st) => st.status === "false" || st.status === "config").map((st) => ({ by: "engine", severity: st.status === "false" ? "critical" : "major", where: st.part ? "part " + st.part : "", quote: st.say || st.pred || "", issue: (st.status === "false" ? "ENGINE: FALSE — " : "ENGINE: depends on the configuration — ") + (isVi(R) ? viNote(st.note) : st.note), engine: true }));
  }

  // ---------- the run ----------
  function deepNewCand(R, a, i, parsed) {
    const c = Object.assign({ label: String.fromCharCode(65 + i), family: a.family, idea: a.idea, approach: a, repairs: 0, points: 0, issues: [], status: "solved" }, parsed);
    c.outside = deepOutside(R, c) || (!noBackground(R.ctx) && a.outside && !c.methods.length);
    return c;
  }
  function deepPickApproaches(R, list) {
    const seen = new Set(), keep = [];
    const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
    list.forEach((a) => {
      const k = norm(a.family);
      if (!k || seen.has(k)) { a.dropped = a.dropped || "duplicate"; return; }
      seen.add(k);
      if (!a.dropped) keep.push(a);
    });
    const inside = keep.filter((a) => !a.outside), outside = keep.filter((a) => a.outside);
    const nIn = Math.min(inside.length, outside.length ? DEEP.keep - 1 : DEEP.keep);
    const picked = inside.slice(0, nIn).concat(outside.slice(0, DEEP.keep - nIn));
    keep.filter((a) => !picked.includes(a)).forEach((a) => { a.dropped = "not kept"; });
    return picked;
  }
  async function deepPlan(R, research, signal) {
    const D = R.deep, ctx = R.ctx;
    deepStage(R, "plan");
    runStatus(R, deepL(R, "Đang nghĩ ra những cách giải thật sự khác nhau…", "Thinking of genuinely different approaches…"));
    const text = await deepCall(R, deepPlanPrompt(ctx, research), DEEP.plan, signal);
    let arr = deepJSON(text, "approaches");
    if (arr && !Array.isArray(arr) && Array.isArray(arr.approaches)) arr = arr.approaches;
    arr = Array.isArray(arr) ? arr : [];
    D.approaches = arr.filter((a) => a && a.family).slice(0, 8).map((a, i) => {
      const methods = Array.isArray(a.methods) ? a.methods.filter((m) => m && m.name).map((m) => ({ name: String(m.name), known: m.known !== false, why: String(m.why || "") })) : [];
      return { n: i + 1, family: String(a.family), idea: String(a.idea || ""), lemma: String(a.lemma || ""), methods, lines: Number(a.lines) || null, check: a.check && typeof a.check === "object" && a.check.kind ? a.check : null, outside: !noBackground(ctx) && methods.some((m) => !m.known) };
    });
    if (!D.approaches.length) D.approaches = [{ n: 1, family: deepL(R, "Cách hay nhất bạn tìm được", "The best method you can find"), idea: deepL(R, "Con đường ngắn gọn, đẹp nhất.", "The shortest, most elegant route."), lemma: "", methods: [], lines: null, check: null, outside: false, fallback: true }];
    // the engines test the key lemmas they can: an approach whose key step is false is dropped before it is solved
    const probe = D.approaches.filter((a) => a.check);
    if (probe.length && R.useAG !== false) {
      runStatus(R, deepL(R, "Máy đang thử bước then chốt của " + probe.length + " cách…", "The engines are testing the key step of " + probe.length + " approach" + (probe.length > 1 ? "es" : "") + "…"));
      const r = await deepUntil(ALG.run({ mode: "solve", tasks: probe.map((a, i) => Object.assign({}, a.check, { id: "k" + i })), seconds: DEEP.engineSeconds }, (DEEP.engineSeconds + 25) * 1000), signal);
      if (signal.aborted) throw { code: "cancelled" };
      probe.forEach((a, i) => {
        const st = { say: a.lemma, task: a.check };
        if (r && r.results && r.results[i]) applyStepResult(st, r.results[i]); else st.status = "unchecked";
        a.lemmaCheck = { status: st.status, note: st.note || "" };
        if (st.status === "false") a.dropped = "lemma";
      });
    }
    return deepPickApproaches(R, D.approaches);
  }
  async function runDeep(R) {
    R.status = "running";
    R.ctl = new AbortController();
    const signal = R.ctl.signal;
    const ctx = R.ctx;
    const D = R.deep = { t0: Date.now(), calls: 0, stage: "", approaches: [], cands: [], matches: [], reviews: [], flags: [], decisions: [], fixes: 0, outcome: "", doubts: [], note: "", seconds: 0, model: "" };
    ctx.examStyle = false; ctx.alt = false; ctx.examPoints = false;
    renderQueue();
    if (isSel(R)) selectRun(R);
    let main = null;
    try {
      // what the student knows and the engines' own work, exactly as Normal mode does them (in parallel)
      deepStage(R, "plan", deepL(R, "đọc những gì bạn đã học", "reading what you already know"));
      const u0 = (R.usage && R.usage.calls) || 0;
      const web = R.useWeb && mcp && webReady;
      const bgP = readBackground(R, signal);
      const engP = R.useAG === false ? Promise.resolve() : looksGeometric(ctx) ? engineStages(R, signal) : solverOnly(R, signal);
      bgP.catch(() => {}); engP.catch(() => {});
      let research;
      try { [research] = await Promise.all([bgP, engP]); }
      catch (e) { if (R.ctl && !(e && e.code === "cancelled")) R.ctl.abort(); throw e; }
      if (signal.aborted) throw { code: "cancelled" };
      // their Claude calls count towards the cap (the search plan is one more when the web is searched)
      D.calls += ((R.usage && R.usage.calls) || 0) - u0 + (web ? 1 : 0);
      deepShow(R);

      // 1. plan
      const picked = await deepPlan(R, research, signal);
      // the number of approaches solved also respects the cap
      const room = Math.floor((DEEP.maxCalls - D.calls - 6 - DEEP_POLISH - DEEP_TAIL - DEEP_FIX) / 2);
      const todo = picked.slice(0, Math.max(1, Math.min(picked.length, room)));
      picked.slice(todo.length).forEach((a) => { a.dropped = "cap"; });
      deepShow(R);

      // 2. solve each approach in its own call, in parallel
      deepStage(R, "solve", todo.length + " " + deepL(R, "cách cùng lúc", "at once"));
      runStatus(R, deepL(R, "Claude đang giải " + todo.length + " cách khác nhau cùng lúc, mỗi cách một lượt riêng…", "Claude is solving " + todo.length + " different approaches at once, one call each…"));
      todo.forEach((a) => { a.status = "solving"; });
      deepShow(R);
      // 3. as each one is solved it is checked (engines + verifier) and repaired if needed
      await Promise.all(todo.map(async (a, i) => {
        const text = await deepCall(R, deepSolvePrompt(R, a, i + 1), DEEP.solve, signal);
        const parsed = deepParse(text);
        a.status = parsed.solution ? "solved" : "empty";
        if (!parsed.solution) { deepShow(R); return; }
        const c = deepNewCand(R, a, D.cands.length, parsed);
        D.cands.push(c);
        if (D.stage === "solve") deepStage(R, "check");
        runStatus(R, deepL(R, "Máy và người chấm đang kiểm từng lời giải; lỗi được chỉ ra rồi sửa (tối đa 2 lần mỗi lời giải)…", "The engines and a grader are checking each candidate; located errors are repaired (at most twice each)…"));
        deepShow(R);
        await deepCheckCandidate(R, c, signal);
      }));
      if (!D.cands.length) throw { code: "deep_none" };

      // 4. the most elegant verified candidate within what the student knows
      const verified = D.cands.filter((c) => c.verified);
      const inside = verified.filter((c) => !c.outside);
      let pool = inside.length ? inside : verified;
      pool = pool.slice().sort((x, y) => deepLen(x) - deepLen(y)).slice(0, DEEP.tournament);
      if (pool.length) {
        deepStage(R, "elegance", pool.length > 1 ? pool.length + " " + deepL(R, "ứng viên", "candidates") : "");
        runStatus(R, pool.length > 1 ? deepL(R, "Một giám khảo khác so từng cặp lời giải, theo cả hai thứ tự, để chọn lời giải đẹp nhất…", "Another judge compares the candidates in pairs, in both orders, to pick the most elegant…") : deepL(R, "Chỉ một lời giải qua được kiểm tra.", "Only one candidate passed the checks."));
        main = await deepTournament(R, pool, signal);
        main.winner = true;
        deepShow(R);
        // 5. polish
        main = await deepPolish(R, main, signal);
        main.winner = true;
      } else {
        // nothing verified: the least wrong candidate goes on, and its open issues go to the final confirmation
        main = D.cands.slice().sort((x, y) => x.issues.filter((i) => i.type === "Critical Error").length - y.issues.filter((i) => i.type === "Critical Error").length || x.issues.length - y.issues.length || (x.outside ? 1 : 0) - (y.outside ? 1 : 0))[0];
        main.winner = true;
        D.noneVerified = true;
      }
      D.main = main;
      setRunSolution(R, deepMarkdown(R, main), false);

      // 6. five reviewers on the polished winner, with the full step checker on its exact text first
      deepStage(R, "review", deepL(R, "kiểm từng bước bằng máy", "engine step check"));
      deepTake(R, 1, signal);
      const md = deepSolutionMD(R, main);
      main.fullSteps = await stepCheckCore(R, md, signal, md, false);
      if (signal.aborted) throw { code: "cancelled" };
      R.steps = main.fullSteps ? { steps: main.fullSteps, at: Date.now() } : null;
      ctx.stepsText = R.steps ? stepsSummary(R.steps) : "";
      if (isSel(R)) renderStepsPanel(R);
      deepStage(R, "review");
      runStatus(R, deepL(R, "5 người kiểm tra độc lập đang đọc lời giải, mỗi người một góc nhìn, không ai thấy nhận xét của người khác…", "5 independent reviewers are reading the solution, each from a different angle, none seeing the others…"));
      let rv = await deepReview(R, main, DEEP.reviewers.map((x) => x.id), ctx.stepsText, signal);
      D.reviews = rv.reviews.map(deepReviewRecord);
      let flags = deepStepFlags(R, main.fullSteps).concat(rv.flags);
      if (D.noneVerified) main.issues.forEach((x) => flags.push({ by: "verifier", severity: x.type === "Critical Error" ? "critical" : "major", where: x.where, quote: x.quote, issue: x.issue, engine: !!x.engine }));

      // 7. the final confirmation decides which flags are real; real ones are fixed and checked again
      deepStage(R, "confirm");
      let open = await deepConfirm(R, main, flags, signal);
      let cycle = 0;
      while (open.length && cycle < DEEP.fixCycles) {
        const roles = [...new Set(open.map((f) => f.by).filter((b) => DEEP.reviewers.some((x) => x.id === b)))];
        if (!deepAfford(R, 3 + roles.length + 1, 0)) { D.capped = true; break; }
        cycle++;
        deepStage(R, "confirm", deepL(R, "sửa " + open.length + " lỗi thật", "fixing " + open.length + " real issue" + (open.length > 1 ? "s" : "")));
        runStatus(R, deepL(R, "Bước xác nhận cuối thấy " + open.length + " vấn đề thật; Claude đang sửa đúng chỗ đó rồi kiểm lại…", "The final confirmation found " + open.length + " real issue" + (open.length > 1 ? "s" : "") + "; Claude is fixing exactly that, then everything is checked again…"));
        const text = await deepCall(R, deepRepairPrompt(R, main, open.map((f) => ({ where: f.where, type: f.severity, quote: f.quote, issue: f.issue })), "confirm"), DEEP.repair, signal);
        const fixedP = deepParse(text);
        if (!fixedP.solution) break;
        const fixed = Object.assign({}, main, fixedP, { issues: [], ess: null, winner: true });
        fixed.outside = deepOutside(R, fixed);
        await deepVerifyOnce(R, fixed, signal);
        if (!fixed.verified) { D.fixFailed = (fixed.issues.length ? fixed.issues : [{ issue: deepL(R, "bản sửa không qua được kiểm tra", "the fix didn't pass the check") }]).map((x) => x.issue); break; }
        deepTake(R, 1, signal);
        const md2 = deepSolutionMD(R, fixed);
        fixed.fullSteps = await stepCheckCore(R, md2, signal, md2, false);
        if (signal.aborted) throw { code: "cancelled" };
        const sf = deepStepFlags(R, fixed.fullSteps);
        if (sf.length) { D.fixFailed = sf.map((f) => f.issue); break; }
        D.fixes++; D.noneVerified = false;
        main = fixed;
        R.steps = main.fullSteps ? { steps: main.fullSteps, at: Date.now() } : null;
        ctx.stepsText = R.steps ? stepsSummary(R.steps) : "";
        if (isSel(R)) renderStepsPanel(R);
        setRunSolution(R, deepMarkdown(R, main), false);
        // the reviewers whose flags were real look again at the fixed text
        deepStage(R, "confirm", deepL(R, "kiểm lại", "re-checking"));
        rv = await deepReview(R, main, roles, ctx.stepsText, signal);
        rv.reviews.forEach((x) => { const i = D.reviews.findIndex((y) => y.role === x.role); const rec = Object.assign(deepReviewRecord(x), { again: true }); if (i >= 0) D.reviews[i] = rec; else D.reviews.push(rec); });
        open = await deepConfirm(R, main, rv.flags, signal);
      }
      deepFinish(R, main, open);
    } catch (e) {
      if (e && e.code === "cancelled") {
        R.status = "stopped";
        runStatus(R, deepL(R, "Đã dừng. Phần đã xong được giữ lại.", "Stopped. What finished is kept."));
        const best = main || (D.cands.find((c) => c.verified) || D.cands[0]);
        if (best) setRunSolution(R, deepMarkdown(R, best), true);
        D.outcome = "stopped";
      } else if (e && (e.code === "deep_cap" || e.code === "deep_none")) {
        D.capped = e.code === "deep_cap";
        const best = main || D.cands.find((c) => c.verified) || D.cands[0];
        if (best) deepFinish(R, best, [{ issue: e.code === "deep_cap" ? deepL(R, "Đã dùng hết " + DEEP.maxCalls + " lượt gọi Claude trước khi kiểm xong.", "The run used its " + DEEP.maxCalls + " Claude calls before every check finished.") : "" }].filter((x) => x.issue));
        else { R.status = "error"; runStatus(R, deepL(R, "Không có lời giải nào trở về đúng định dạng. Thử chế độ Bình thường.", "No approach came back in the expected format. Try Normal mode."), true); D.outcome = "none"; }
      } else {
        const best = main || D.cands.find((c) => c.verified) || D.cands[0];
        if (best) setRunSolution(R, deepMarkdown(R, best), true);
        R.status = "error";
        D.outcome = "error";
        runStatus(R, errorCopy(e).replace("press Build my path to try again", "use “Solve again” in History to retry"), true);
        if (e && isPermanent(e.code)) { sample = null; el.runBtn.disabled = true; }
      }
    }
    D.seconds = Math.round((Date.now() - D.t0) / 1000);
    R.ctl = null;
    renderQueue();
    if (isSel(R)) { renderProgress(); renderFastNote(R); }
    saveRunSoon(R, true);
    pump();
  }
  function deepReviewRecord(x) {
    return { role: x.role, read: x.read, pass: x.pass, flags: x.flags.map((f) => ({ severity: f.severity, where: f.where, quote: f.quote, issue: f.issue, engine: !!f.engine })), tests: (x.testResults || []).map((t) => ({ say: t.say, status: t.status, note: t.note || "" })) };
  }
  // the confirmation: engine-confirmed flags are real; critical and major ones from reviewers are decided; minor ones never block
  async function deepConfirm(R, c, flags, signal) {
    const D = R.deep;
    const fresh = flags.map((f, i) => Object.assign({}, f, { id: "F" + (D.flags.length + i + 1) }));
    fresh.forEach((f) => D.flags.push(f));
    const engine = fresh.filter((f) => f.engine);
    const ask = fresh.filter((f) => !f.engine && f.severity !== "minor");
    fresh.filter((f) => !f.engine && f.severity === "minor").forEach((f) => { f.real = null; f.why = deepL(R, "nhỏ, không chặn", "minor, doesn't block"); });
    engine.forEach((f) => { f.real = true; f.why = deepL(R, "máy đã xác nhận", "confirmed by an engine"); });
    if (ask.length) {
      runStatus(R, deepL(R, "Bước xác nhận cuối đang xét " + ask.length + " cờ của người kiểm tra là thật hay không…", "The final confirmation is deciding whether " + ask.length + " reviewer flag" + (ask.length > 1 ? "s are" : " is") + " real…"));
      const text = await deepCall(R, deepConfirmPrompt(R, c, ask, R.ctx.stepsText), DEEP.confirm, signal);
      let dec = deepJSON(text, "decisions");
      if (dec && !Array.isArray(dec) && Array.isArray(dec.decisions)) dec = dec.decisions;
      dec = Array.isArray(dec) ? dec : [];
      ask.forEach((f) => {
        const d = dec.find((x) => x && String(x.id).trim().toUpperCase() === f.id);
        // a flag the confirmation didn't answer stays open (doubtful), never silently dropped
        f.real = d ? d.real !== false && !/^false$/i.test(String(d.real)) : true;
        f.why = d ? String(d.why || "") : deepL(R, "bước xác nhận không trả lời về cờ này", "the confirmation didn't decide this flag");
      });
      D.confirmCalls = (D.confirmCalls || 0) + 1;
    }
    return fresh.filter((f) => f.real === true);
  }

  // ---------- what the student sees ----------
  function deepDisclosure(R, c) {
    const extra = c.methods.filter((m) => m.isNew);
    if (noBackground(R.ctx) || !extra.length) return "";
    return "> **" + deepL(R, "Ngoài những gì bạn đã học", "Beyond what you've learnt") + ":** " + extra.map((m) => m.name + (m.why ? " (" + m.why + ")" : "")).join("; ") + "\n\n";
  }
  function deepAlternatives(R, main) {
    // the best other method within what the student knows, and the best one beyond it (clearly disclosed), when they exist
    const D = R.deep;
    const rest = D.cands.filter((c) => c.verified && c !== main && c.label !== main.label).sort((x, y) => y.points - x.points || deepLen(x) - deepLen(y));
    const inside = rest.filter((c) => !c.outside), outside = rest.filter((c) => c.outside);
    return (outside.length ? inside.slice(0, 1).concat(outside.slice(0, 1)) : inside.slice(0, 2)).slice(0, 2);
  }
  function deepMarkdown(R, main) {
    const vi = isVi(R), out = ["## Problem", R.ctx.problemRaw || R.ctx.problem];
    if (main.answer) out.push("", "## Answer", main.answer);
    if (main.keyidea) out.push("", "## " + (vi ? "Ý chính" : "Key idea"), "> " + main.keyidea);
    out.push("", "## Solution", deepDisclosure(R, main) + (main.family ? "_" + (vi ? "Cách: " : "Method: ") + main.family + "_\n\n" : "") + (main.solution || ""));
    const line = deepEngineLine(R, main, main.fullSteps);
    if (line) out.push("", line);
    const alts = R.deep && R.deep.cands ? deepAlternatives(R, main) : [];
    if (alts.length) {
      out.push("", "## " + (vi ? "Các cách giải khác" : "Other ways to solve it"));
      alts.forEach((c, i) => {
        const shorter = deepLen(c) < deepLen(main);
        const verdict = c.outside ? (vi ? "Dùng kiến thức ngoài những gì bạn đã học, nên chỉ để tham khảo." : "Uses something beyond what you've learnt, so it is here for later.")
          : shorter ? (vi ? "Cũng đúng và đã được kiểm; ngắn hơn khi viết ra nhưng giám khảo thấy ý chính kém tự nhiên hơn." : "Also correct and checked; shorter on paper, but the judge found its key idea less natural.")
            : (vi ? "Cũng đúng và đã được kiểm, nhưng dài hơn lời giải chính." : "Also correct and checked, but longer than the main solution.");
        out.push("", "### " + (vi ? "Cách " : "Method ") + (i + 2) + ": " + c.family, "_" + verdict + "_", "", deepDisclosure(R, c) + (c.keyidea ? "**" + (vi ? "Ý chính" : "Key idea") + ":** " + c.keyidea + "\n\n" : "") + c.solution);
        const l2 = deepEngineLine(R, c, null);
        if (l2) out.push("", l2);
      });
      out.push("", vi ? "_So sánh: bước nào trong hai cách làm cùng một việc? Cách nào bạn sẽ nghĩ ra trong phòng thi?_" : "_Compare: which steps of the two methods do the same job? Which one would you find in an exam?_");
    }
    if (main.stuck) out.push("", "## Your sticking point", main.stuck);
    const ms = main.methods.length ? main.methods : [];
    if (ms.length) out.push("", "## Key ideas used", ms.map((m) => "- **" + m.name + "**" + (m.isNew ? " (" + deepL(R, "ngoài những gì bạn đã học", "beyond what you've learnt") + ")" : "")).join("\n"));
    return cleanFiller(out.join("\n"));
  }
  // while it runs: the approaches and where each one is
  function deepShow(R) {
    const D = R.deep;
    if (!D || D.main) return;
    const vi = isVi(R);
    const W = vi ? { solving: "⏳ đang giải", solved: "✍️ đã giải", empty: "✗ không có lời giải", checking: "🔎 đang kiểm", repairing: "🛠 đang sửa", verified: "✓ đã kiểm", failed: "✗ chưa qua kiểm tra" }
      : { solving: "⏳ solving", solved: "✍️ solved", empty: "✗ no solution", checking: "🔎 checking", repairing: "🛠 repairing", verified: "✓ verified", failed: "✗ didn't pass" };
    const DR = vi ? { duplicate: "trùng ý với cách khác", lemma: "máy bác bỏ bước then chốt", "not kept": "không chọn", cap: "giới hạn lượt gọi" } : { duplicate: "same idea as another", lemma: "the engine refuted its key step", "not kept": "not picked", cap: "call limit" };
    const lines = ["## " + (vi ? "Đang suy nghĩ sâu" : "Deep thinking in progress"), ""];
    if (!D.approaches.length) lines.push(vi ? "_Đang lên kế hoạch…_" : "_Planning…_");
    D.approaches.forEach((a) => {
      const c = D.cands.find((x) => x.approach === a);
      const st = a.dropped ? "— " + (DR[a.dropped] || a.dropped) : c ? W[c.status] + (c.repairs ? " (" + c.repairs + (vi ? " lần sửa" : " repair" + (c.repairs > 1 ? "s" : "")) + ")" : "") : a.status ? W[a.status] : (vi ? "chờ" : "waiting");
      lines.push("- **" + a.family + "**" + (a.outside ? " _(" + (vi ? "ngoài những gì bạn đã học" : "beyond what you've learnt") + ")_" : "") + ": " + st);
    });
    setRunSolution(R, lines.join("\n"), false);
  }
  function deepFinish(R, main, open) {
    const D = R.deep, vi = isVi(R);
    D.seconds = Math.round((Date.now() - D.t0) / 1000);
    D.main = main;
    const engineOpen = open.some((f) => f.engine);
    const confirmed = !open.length && !D.noneVerified && !D.capped && (main.verified !== false);
    D.outcome = confirmed ? (D.fixes ? "fixed" : "confirmed") : "doubtful";
    D.doubts = open.map((f) => (f.where ? "[" + f.where + "] " : "") + (f.quote ? "“" + f.quote + "” — " : "") + f.issue);
    if (D.fixFailed) D.doubts.push(deepL(R, "Bản sửa chưa qua kiểm tra: ", "The attempted fix didn't pass: ") + D.fixFailed.join("; "));
    if (D.noneVerified) D.doubts.push(deepL(R, "Không lời giải nào qua được người chấm trước khi đến 5 người kiểm tra.", "No candidate passed the grader before the 5 reviewers."));
    D.doubts = [...new Set(D.doubts)];
    setRunSolution(R, deepMarkdown(R, main), true);
    const badge = confirmed ? ["ok", D.fixes ? deepL(R, "Suy nghĩ sâu · đã sửa, 5 người kiểm xác nhận", "Deep · corrected, confirmed by 5 reviewers") : deepL(R, "Suy nghĩ sâu · 5 người kiểm đã xác nhận", "Deep · confirmed by 5 reviewers")]
      : [engineOpen || open.some((f) => f.severity === "critical") ? "bad" : "fixed", deepL(R, "Suy nghĩ sâu · chưa xác nhận đủ", "Deep · not fully confirmed")];
    setRunBadge(R, badge[0], badge[1]);
    // the checks box: every stage, what it found
    const S = [];
    const done = D.cands.filter((c) => c.verified).length;
    S.push("**" + deepL(R, "Các cách giải", "Approaches") + "** — " + deepL(R, "lên kế hoạch " + D.approaches.length + ", giải " + D.cands.length + ", qua kiểm tra " + done, "planned " + D.approaches.length + ", solved " + D.cands.length + ", verified " + done) + ":");
    D.approaches.forEach((a) => {
      const c = D.cands.find((x) => x.approach === a);
      const why = a.dropped === "lemma" ? deepL(R, "bỏ: máy bác bỏ bước then chốt", "dropped: the engine refuted its key step") + (a.lemmaCheck && a.lemmaCheck.note ? " (" + a.lemmaCheck.note + ")" : "")
        : a.dropped === "duplicate" ? deepL(R, "bỏ: trùng ý", "dropped: same idea as another") : a.dropped ? deepL(R, "không giải", "not solved") + " (" + a.dropped + ")"
          : !c ? deepL(R, "không có lời giải", "no solution came back")
            : (c.verified ? "✓ " + deepL(R, "đã kiểm", "verified") : "✗ " + deepL(R, "chưa qua", "didn't pass")) + (c.repairs ? deepL(R, " sau " + c.repairs + " lần sửa", " after " + c.repairs + " repair" + (c.repairs > 1 ? "s" : "")) : "") + (c.approvedButEngine ? deepL(R, " (người chấm đồng ý nhưng máy tìm ra lỗi)", " (the grader approved it, the engine found an error)") : "") + (c.outside ? deepL(R, " · ngoài những gì bạn đã học", " · beyond what you've learnt") : "") + (c.winner || c.label === main.label ? deepL(R, " · **được chọn**", " · **chosen**") : "");
      S.push("- " + a.family + ": " + why);
    });
    if (D.matches.length) S.push("", "**" + deepL(R, "Độ đẹp", "Elegance") + "** — " + D.matches.map((m) => {
      const fam = (l) => (D.cands.find((c) => c.label === l) || {}).family || l;
      return m.winner ? fam(m.winner) + deepL(R, " thắng ", " beat ") + fam(m.winner === m.a ? m.b : m.a) + deepL(R, " (cả hai thứ tự)", " (both orders)") : fam(m.a) + " = " + fam(m.b) + deepL(R, " (hai thứ tự cho kết quả khác nhau: hòa)", " (the two orders disagreed: a tie)");
    }).join("; ") + ".");
    else if (D.eleganceNote === "cap") S.push("", "**" + deepL(R, "Độ đẹp", "Elegance") + "** — " + deepL(R, "không đủ lượt gọi để so sánh; chọn lời giải ngắn nhất.", "not enough calls left to compare; the shortest was chosen."));
    if (D.polish) S.push("", "**" + deepL(R, "Trau chuốt", "Polishing") + "** — " + deepL(R, D.polish.rounds + " vòng, giữ " + D.polish.kept + " bản viết lại", D.polish.rounds + " round" + (D.polish.rounds !== 1 ? "s" : "") + ", " + D.polish.kept + " rewrite" + (D.polish.kept !== 1 ? "s" : "") + " kept") + (D.polish.kept ? " (" + D.polish.from + " → " + D.polish.to + deepL(R, " ký tự", " characters") + (D.polish.changes.filter(Boolean).length ? ": " + D.polish.changes.filter(Boolean).join("; ") : "") + ")" : "") + ".");
    const line = deepEngineLine(R, main, main.fullSteps);
    if (line) S.push("", "**" + deepL(R, "Máy", "Engines") + "** — " + line.replace(/^_|_$/g, ""));
    if (D.reviews.length) {
      S.push("", "**" + deepL(R, "5 người kiểm tra", "5 reviewers") + "**:");
      D.reviews.forEach((x, i) => {
        const nm = REVIEWER_NAMES[x.role] ? deepL(R, REVIEWER_NAMES[x.role][0], REVIEWER_NAMES[x.role][1]) : x.role;
        const big = x.flags.filter((f) => f.severity !== "minor");
        S.push("- " + (DEEP.reviewers.findIndex((y) => y.id === x.role) + 1) + ". " + nm + (x.again ? deepL(R, " (đọc lại bản sửa)", " (read the fix again)") : "") + ": " + (!x.read ? deepL(R, "không đọc được nhận xét", "its review couldn't be read") : x.pass && !big.length ? "✓" : "⚑ " + big.length + deepL(R, " cờ", " flag" + (big.length !== 1 ? "s" : ""))) + (x.tests.length ? " · " + deepL(R, "máy chạy " + x.tests.length + " phép thử: ", "the engines ran " + x.tests.length + " test" + (x.tests.length > 1 ? "s" : "") + ": ") + x.tests.map((t) => (t.status === "false" ? "✗ " : ["proven", "numeric"].includes(t.status) ? "✓ " : "? ") + t.say).join("; ") : ""));
      });
    }
    const judged = D.flags.filter((f) => f.real !== null && f.real !== undefined);
    if (judged.length) S.push("", "**" + deepL(R, "Xác nhận cuối", "Final confirmation") + "** — " + judged.map((f) => f.id + " " + (f.real ? deepL(R, "thật", "real") : deepL(R, "không thật", "not real")) + (f.why ? " (" + f.why + ")" : "")).join("; ") + (D.fixes ? deepL(R, ". Đã sửa và kiểm lại " + D.fixes + " lần.", ". Fixed and re-checked " + D.fixes + " time" + (D.fixes > 1 ? "s" : "") + ".") : "."));
    else if (D.reviews.length) S.push("", "**" + deepL(R, "Xác nhận cuối", "Final confirmation") + "** — " + deepL(R, "không có cờ nào cần xét; kết quả của máy trên đúng bản cuối đều đạt.", "no flags to decide; the engine results on the exact final text all pass."));
    const firstIssues = (main.firstIssues || []).map((x) => "- " + (x.where ? "[" + x.where + "] " : "") + x.type + ": " + x.issue);
    setRunVerdict(R, { checks: S.join("\n"), issues: D.doubts.length ? D.doubts.map((d) => "- " + d).join("\n") : firstIssues.length ? firstIssues.join("\n") : "None" }, D.doubts.length ? deepL(R, "Vẫn còn nghi ngờ:", "Still doubtful:") : firstIssues.length ? deepL(R, "Lỗi ở bản nháp của cách được chọn, đã sửa:", "Errors in the chosen method's draft, now fixed:") : "");
    R.checkSummary = confirmed
      ? deepL(R, "Lời giải đã qua máy, người chấm, 5 người kiểm tra và bước xác nhận cuối." + (D.fixes ? " Bước xác nhận đã tìm ra một lỗi thật; bản sửa đã được kiểm lại." : ""), "Passed the engines, the grader, 5 reviewers and the final confirmation." + (D.fixes ? " The confirmation found a real issue; the fix was checked again." : ""))
      : deepL(R, "Chưa xác nhận đủ: đọc phần “Vẫn còn nghi ngờ” bên dưới.", "Not fully confirmed: read “Still doubtful” below.");
    if (isSel(R)) el.checkSummary.textContent = R.checkSummary;
    const m = D.model ? (MODELS.find((x) => x.id === D.model) || { name: D.model }).name : "";
    R.solMeta = deepL(R, "Suy nghĩ sâu", "Deep thinking") + (m ? " · " + deepL(R, "Trả lời bởi ", "Answered by ") + m : "") + " · " + D.calls + " " + deepL(R, "lượt gọi Claude", "Claude calls") + " · " + D.seconds + " s" + (R.useWeb ? "" : deepL(R, " · không tìm trên web", " · no web search"));
    if (isSel(R)) el.solMeta.textContent = R.solMeta;
    D.note = confirmed ? "" : deepL(R, "Vẫn còn nghi ngờ:", "Still doubtful:");
    R.pathDeferred = true;
    R.status = "done";
    runStatus(R, confirmed
      ? deepL(R, "Xong sau " + D.seconds + " giây. Bấm “Tạo lộ trình học” nếu bạn muốn các định lý và bước phía sau lời giải.", "Done in " + D.seconds + " s. Press “Build the learning path” when you want the theorems and steps behind it.")
      : deepL(R, "Xong sau " + D.seconds + " giây, nhưng chưa xác nhận đủ. Đọc phần còn nghi ngờ dưới lời giải.", "Done in " + D.seconds + " s, but not fully confirmed. Read what is still doubtful under the solution."));
    if (isSel(R)) { renderOverview(); updateSolTools(R); renderFastNote(R); }
  }
  // the note above a Deep solution that isn't fully confirmed
  function renderDeepNote(R, box) {
    const D = R && R.mode === "deep" && R.status !== "running" ? R.deep : null;
    box.hidden = !(D && D.outcome === "doubtful" && D.doubts && D.doubts.length);
    if (box.hidden) return;
    box.innerHTML = '<p><strong></strong></p><div class="md"></div>';
    box.querySelector("strong").textContent = deepL(R, "Chưa xác nhận đủ. Vẫn còn nghi ngờ:", "Not fully confirmed. Still doubtful:");
    setMD(box.querySelector(".md"), D.doubts.map((d) => "- " + d).join("\n"));
  }
  function deepRecord(D) {
    return {
      outcome: D.outcome || "", doubts: D.doubts || [], calls: D.calls || 0, seconds: D.seconds || 0, t0: D.t0 || 0, model: D.model || "", fixes: D.fixes || 0,
      approaches: (D.approaches || []).map((a) => ({ family: a.family, outside: !!a.outside, dropped: a.dropped || "" })),
      cands: (D.cands || []).map((c) => ({ label: c.label, family: c.family, verified: !!c.verified, repairs: c.repairs || 0, outside: !!c.outside, points: c.points || 0 })),
      matches: D.matches || [], reviews: D.reviews || [], flags: (D.flags || []).map((f) => ({ id: f.id, by: f.by, severity: f.severity, issue: f.issue, real: f.real, why: f.why || "", engine: !!f.engine }))
    };
  }
