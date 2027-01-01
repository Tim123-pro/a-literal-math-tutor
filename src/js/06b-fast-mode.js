  // ---------- Fast mode (#42): one quick Claude call, the engines in the browser check it ----------
  // Claude writes the engine task first (the problem formalised), then the methods, the answer and a few short
  // steps, in ONE low-effort call. The algebra solver starts checking the answer (plug-back / equivalence) as soon
  // as it is written, while the steps still stream; the step checker tests the steps Claude marked. Only when a
  // check fails is there ONE repair call, told the engine's answer and the failing step. Everything stops at a
  // hard deadline: the best checked result is shown, or the page says it ran out of time and offers Normal mode.
  // No web search, no reviewer call, no automatic learning path. Geometry gets a short engine pass only.
  // The speed settings are all here, so they are easy to change after timing sample() with the probe page.
  const FAST = {
    solve: Platform.fastModels.solve,   // the one solve call
    repair: Platform.fastModels.repair,  // the repair call, only after a failed check
    intake: Platform.fastModels.intake,  // splitting and formatting what was typed (before the run's clock starts)
    deadlineMs: 60000,               // hard stop for the whole run
    repairByMs: 38000,               // a repair starts only if this much time hasn't passed yet
    engineSeconds: 8,                // algebra solver budget for the answer check
    stepSeconds: 8,                  // … and for the marked steps
    geometryMs: 30000,               // the short geometry engine pass
    maxSteps: 6
  };
  const fastL = (R, vi, en) => (isVi(R) ? vi : en);

  // ---------- the selector on the Solve page ----------
  function solveMode() {
    const r = el.modeSel && el.modeSel.querySelector('input[name="solveMode"]:checked');
    return r && !r.disabled && (r.value === "fast" || r.value === "deep") ? r.value : "normal";
  }
  function setSolveMode(m) {
    const r = el.modeSel && el.modeSel.querySelector('input[name="solveMode"][value="' + m + '"]');
    if (r && !r.disabled) r.checked = true;
  }
  function modeHints() {
    const h = q("#modeGeoHint");
    if (h) h.hidden = !(solveMode() === "fast" && looksGeometric({ problem: el.problem.value }));
  }
  // Fast mode can't wait for a first download of the engines: start it as soon as the student types a problem.
  // Deep (2.2.0) too: its solve calls hand small jobs to the engines (engine tools), so they should be warm.
  // Normal (answer-key style): only when the typed text is a routine problem, which the engine solves alone (03c).
  function fastWarm() {
    const alone = () => solveMode() === "normal" && el.presentSel.value === "key" && !!routineIntake(el.problem.value);
    if ((["fast", "deep"].includes(solveMode()) || (ALG.state === "idle" && alone())) && el.useAG.checked && el.problem.value.trim().length > 3 && ALG.state === "idle") ALG.start();
  }

  // ---------- the prompts ----------
  function fastPrompt(ctx, geo) {
    return [
      "You are a careful mathematics teacher in FAST MODE: solve quickly and write briefly. An exact algebra engine (SymPy, in the student's browser) checks your answer against your engine task, so write the task carefully.",
      "",
      profileBlock(ctx, true),
      stuckBlock(ctx.stuck),
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      RULES,
      "",
      noLimits(ctx)
        ? "Use the most effective and suitable method, at any level (see NO LIMITS); every method counts as known."
        : "Build the solution only from what the student knows (profile" + (ctx.matsDigest ? " and their materials" : "") + ") with their curriculum's methods, names and notation. If the problem truly needs something beyond that, use it anyway and mark it as new in <methods>.",
      ctx.keyStyle ? "\n" + examStyleBlock(ctx) + "\n\n" + keyRules(ctx) : "",
      pureRules(ctx),
      "",
      "OUTPUT exactly these tags, in this order, and nothing else:",
      "<problem>the problem restated precisely in one or two lines</problem>",
      "<task>the engine task, written from the problem alone BEFORE you solve it: ONE JSON object for the whole question, or a JSON array with one object per part (a), b), …). Kinds:\n" + SOLVER_KINDS +
        "\nEvery task: \"part\" (a, b, … or \"\"), \"kind\", \"vars\" with domains (\"x\" real, \"a:positive\", \"x:nonnegative\", \"n:integer\", \"n:natural\"), \"plain\" (a few words in " + ctx.lang + "). Every condition of the problem goes into \"given\" or the variable domains. SymPy syntax: * for products, ** for powers, sqrt(), Abs(), log(x, 2), pi, E; '=' in equations. No \"claim\" here. Write [] when no kind fits (a proof that is not an inequality or identity" + (geo ? "; a geometry part fits only if you can write it with coordinates as an equation, extremum or evaluate" : "") + ").</task>",
      "<methods>one line per method the solution uses: '- name | known' when the student knows it, or '- name | new: why it is needed' when it goes beyond what they know</methods>",
      "<answer>the final answer in one line</answer>",
      "<claim>the same answer for the engine, one line per task (start each line with the part letter and ')' when there are several): equation, system, integer → \"x = 2; x = -3\" (\"x = 1, y = 2\" for one solution of a system; the word none if there is no solution); evaluate, sequence, extremum → the value; inequality_solve, parameter → a SymPy set such as Union(Interval.open(-oo, -2), Interval(1, oo)); prove → an empty line</claim>",
      ctx.keyStyle
        ? "<steps>the solution in the answer-key style above" + (ctx.examGeo ? " (figure block first)" : "") + ", at most about " + (FAST.maxSteps + 4) + " lines, one statement per line, no numbering; the last line of each part is 'Vậy …' / 'Therefore …'. Write no numeric check here.</steps>"
        : "<steps>at most " + FAST.maxSteps + " numbered steps '1. …', each one or two short sentences with its key computation; name a theorem or technique in **bold** when a step uses one. The last step states the answer. Write no numeric check here.</steps>",
      ctx.stuck ? "<stuck>two or three sentences on exactly the difficulty the student described, pointing to the step that resolves it</stuck>" : "",
      "<checks>a JSON array (may be []) of at most 4 steps an engine can test: {\"step\": n, \"task\": {…}}: an equality or inequality claimed in step n" + (ctx.keyStyle ? " (n = the line number in <steps>, not counting a figure block)" : "") + " as kind prove (its conditions in \"given\"), or a value as kind evaluate with \"claim\"</checks>",
      "",
      NO_TOOL_TALK,
      NO_FILLER,
      "Math in LaTeX with $...$ (never \\( \\)). Write <problem>, <answer>, <steps>" + (ctx.stuck ? ", <stuck>" : "") + " and the method names in " + ctx.lang + "."
    ].join("\n");
  }
  function fastRepairPrompt(ctx, draftText, issues) {
    return [
      "Your quick solution below failed an exact engine check. Fix it: find the correct answer and repair only the steps that are wrong. The problem is fixed: never change, weaken or reinterpret what it asks.",
      "",
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      profileBlock(ctx, false),
      "YOUR SOLUTION:", draftText,
      "",
      "WHAT THE ENGINE FOUND (it substitutes back exactly; if you still disagree, re-check whether your <task> translates the problem correctly):", issues.join("\n"),
      "",
      RULES,
      "",
      "OUTPUT the corrected solution with the same tags in the same order (<problem>, <task>, <methods>, <answer>, <claim>, <steps>" + (ctx.stuck ? ", <stuck>" : "") + ", <checks>) and nothing else, in the same language" + (ctx.keyStyle ? " and the same answer-key style (ONE solution, one statement per line)" : "") + ". Keep <task> unless it mistranslated the problem.",
      NO_TOOL_TALK
    ].join("\n");
  }

  // ---------- reading the reply (also while it streams) ----------
  function fastParse(text) {
    text = String(text || "");
    const closed = (n) => new RegExp("</" + n + ">", "i").test(text);
    const open = (n) => { const m = text.match(new RegExp("<" + n + ">([\\s\\S]*)$", "i")); return m && !closed(n) ? m[1].trim() : ""; };
    const json = (s) => { try { return JSON.parse(String(s || "").replace(/^```(?:json)?|```$/g, "").trim()); } catch (e) { return undefined; } };
    let tasks = closed("task") ? json(tag(text, "task")) : undefined;
    if (tasks && !Array.isArray(tasks) && typeof tasks === "object") tasks = tasks.kind ? [tasks] : [];
    tasks = Array.isArray(tasks) ? tasks.filter((t) => t && typeof t === "object" && t.kind).slice(0, 4).map((t, i) => Object.assign({}, t, { id: "f" + (i + 1) })) : null;
    let checks = closed("checks") ? json(tag(text, "checks")) : null;
    checks = Array.isArray(checks) ? checks.filter((c) => c && c.task && typeof c.task === "object" && c.task.kind).slice(0, 4) : [];
    const methods = tag(text, "methods").split("\n").map((l) => l.replace(/^\s*[-*•]\s*/, "").trim()).filter(Boolean).map((l) => {
      const i = l.indexOf("|"), rest = i < 0 ? "" : l.slice(i + 1).trim();
      return { name: (i < 0 ? l : l.slice(0, i)).trim(), isNew: /^new\b/i.test(rest), why: rest.replace(/^new\s*:?\s*/i, "").replace(/^known\b/i, "").trim() };
    });
    return {
      problem: tag(text, "problem") || open("problem"), tasks, methods,
      answer: tag(text, "answer"), claimLines: closed("claim") ? tag(text, "claim").split("\n").map((l) => l.trim()) : null,
      steps: tag(text, "steps") || open("steps"), stepsDone: closed("steps"), stuck: tag(text, "stuck") || open("stuck"),
      checks, raw: text
    };
  }
  const FAST_PART = /^\(?([a-h])\)\s*:?\s*/i;
  function fastClaim(P, i) {
    const t = P.tasks[i], L = (P.claimLines || []).filter(Boolean);
    if (t.part) { const hit = L.find((l) => { const m = l.match(FAST_PART); return m && m[1].toLowerCase() === String(t.part).toLowerCase(); }); if (hit) return hit.replace(FAST_PART, "").trim(); }
    if (P.tasks.length === 1) return L.map((l) => l.replace(FAST_PART, "")).join("; ").trim();
    return L.length === P.tasks.length ? L[i].replace(FAST_PART, "").trim() : "";
  }
  const fastIsNone = (c) => /^(none|no solutions?|no real solutions?|∅|\\varnothing|\\emptyset|EmptySet|vô nghiệm)\.?$/i.test(String(c || "").trim());
  // the solution as Markdown, in the same sections as Normal mode (so History, the PDF and the learning path work)
  function fastMarkdown(R, P) {
    const out = ["## Problem", P.problem || R.ctx.problemRaw || R.ctx.problem];
    if (P.answer) out.push("", "## Answer", P.answer);
    if (P.steps) {
      out.push("", "## Solution");
      const extra = R.ctx.keyStyle || noLimits(R.ctx) ? [] : P.methods.filter((m) => m.isNew);   // the answer key has no remarks: a new idea is marked under Key ideas used
      if (extra.length) out.push("> **" + fastL(R, "Ngoài những gì bạn đã học", "Beyond what you've learnt") + ":** " + extra.map((m) => m.name + (m.why ? " (" + m.why + ")" : "")).join("; "), "");
      out.push(P.steps);
    }
    if (P.stuck) out.push("", "## Your sticking point", P.stuck);
    if (P.stepsDone && P.methods.length) out.push("", "## Key ideas used", P.methods.map((m) => "- **" + m.name + "**" + (m.isNew && !noLimits(R.ctx) ? " (" + fastL(R, "ngoài những gì bạn đã học", "beyond what you've learnt") + ")" : "")).join("\n"));
    return cleanFiller(out.join("\n"));
  }

  // ---------- checks ----------
  // instant numeric substitution with math.js, so the answer gets a first check even before the engines finish loading
  function fastPlugBack(task, claim) {
    try {
      if (!window.math || !claim || fastIsNone(claim)) return null;
      const kind = String(task.kind || "").toLowerCase();
      const js = (s) => String(s).replace(/\*\*/g, "^").replace(/\bAbs\(/g, "abs(").replace(/\bE\b/g, "e").replace(/\boo\b/g, "Infinity").replace(/\bI\b/g, "i");
      const num = (s, scope) => { const v = math.evaluate(js(s), Object.assign({}, scope)); return typeof v === "number" ? v : v && typeof v.re === "number" && Math.abs(v.im) < 1e-9 ? v.re : NaN; };
      const close = (a, b) => isFinite(a) && isFinite(b) && Math.abs(a - b) < 1e-7 * (1 + Math.abs(a) + Math.abs(b));
      if (["evaluate", "value", "compute"].includes(kind)) return close(num(task.goal || ""), num(claim.split("=").pop()));
      if (!["equation", "system", "integer", "diophantine"].includes(kind)) return null;
      const doms = (task.vars || []).map((v) => String(v).split(":").map((x) => x.trim()));
      const names = doms.map((d) => d[0]);
      const eqs = (task.equations || [task.goal]).filter(Boolean).map(String).filter((e) => /=/.test(e) && !/[<>!]/.test(e));
      if (!eqs.length || !names.length) return null;
      const sols = claim.replace(/\bor\b/g, ";").split(";").map((c) => c.trim()).filter(Boolean).map((c) => {
        const sc = {};
        if (/=/.test(c)) c.split(",").forEach((a) => { const k = a.split("="); if (k.length === 2) sc[k[0].trim()] = num(k[1]); });
        else c.replace(/^\(|\)$/g, "").split(",").forEach((v, i) => { if (names[i]) sc[names[i]] = num(v); });
        return sc;
      });
      const inDomain = (sc) => doms.every(([n, d]) => {
        const x = sc[n];
        if (!isFinite(x)) return false;
        if (/positive/.test(d || "")) return x > 0;
        if (/nonnegative/.test(d || "")) return x >= 0;
        if (/natural/.test(d || "")) return Math.abs(x - Math.round(x)) < 1e-9 && x >= 0;
        if (/integer/.test(d || "")) return Math.abs(x - Math.round(x)) < 1e-9;
        return true;
      });
      const givenOk = (sc) => (task.given || []).every((g) => {
        try { const v = math.evaluate(js(String(g).replace(/(^|[^<>=!])=(?!=)/g, "$1==")), Object.assign({}, sc)); return typeof v === "boolean" ? v : true; } catch (e) { return true; }
      });
      if (!sols.length) return null;
      return sols.every((sc) => inDomain(sc) && givenOk(sc) && eqs.every((e) => { const [L, Rr] = e.split("="); return close(num(L, sc), num(Rr, sc)); }));
    } catch (e) { return null; }
  }
  // the engine's verdict on one claimed answer → { v: "pass" | "fail" | "open", exact, note }
  function fastJudge(task, claim, r) {
    if (!r) return { v: "open", note: "no engine result" };
    const st = r.status, lv = solverLevel(r), cc = r.claim_check, exactLv = lv.startsWith("EXACT") || lv === "COMPUTED";
    const eng = r.answer_latex ? "$" + r.answer_latex + "$" : "";
    if (["prove", "inequality", "identity"].includes(String(task.kind || "").toLowerCase())) {
      if (st === "proven") return { v: "pass", exact: true, note: r.evidence || "proved exactly" };
      if (st === "holds_numerically") return { v: "pass", exact: false, note: r.evidence || "holds in every numeric test" };
      if (st === "false") return { v: "fail", note: "the engine found a counterexample" + (r.argmin ? ": " + JSON.stringify(r.argmin) : "") };
      return { v: "open", note: r.message || st };
    }
    if (fastIsNone(claim)) {
      const n = (r.solutions || []).length;
      if (st === "proven_none" || (!n && r.complete && exactLv)) return { v: "pass", exact: true, note: "the engine proved there is no solution" };
      if (n) return { v: "fail", note: "the engine found solutions: " + eng };
      return { v: "open", note: r.message || st };
    }
    if (!claim) return { v: "open", note: "no claimed answer to check" };
    if (st === "false") return { v: "fail", note: r.evidence || "counterexample found" };
    if (cc && !cc.error) {
      const inv = cc.invalid && cc.invalid.length ? cc.invalid.map((o) => Object.entries(o).map(([k, v]) => "$" + k + " = " + v + "$").join(", ")).join("; ") : "";
      if (inv || cc.matches === false) return { v: "fail", note: "the engine's answer is " + (eng || "different") + (inv ? "; these claimed values fail: " + inv : "") };
      if (cc.count_matches === false) return { v: "fail", note: "the number of solutions differs: the engine's answer is " + eng };
      if (cc.matches === true) return { v: "pass", exact: exactLv && !cc.numeric, note: "agrees with the engine's " + (exactLv ? "exact" : "numeric") + " answer " + eng };
      if (cc.checked && cc.valid === cc.checked) return { v: "pass", exact: exactLv && cc.count_matches === true, note: cc.count_matches === true ? "every claimed solution checks out and none is missing" : "every claimed solution checks out; the engine couldn't prove that none is missing" };
    }
    return { v: "open", note: r.message || (cc && cc.error ? "the engine couldn't read the claimed answer" : "the engine couldn't settle it") };
  }
  function fastUntil(promise, signal) {
    // the engine's answer, or null once the run is stopped or out of time (a worker job can't be interrupted)
    return new Promise((resolve) => {
      if (signal.aborted) return resolve(null);
      const off = () => resolve(null);
      signal.addEventListener("abort", off, { once: true });
      Promise.resolve(promise).then((v) => { signal.removeEventListener("abort", off); resolve(v); }, () => resolve(null));
    });
  }
  function fastEngineAnswer(R, P) {
    if (R.useAG === false || !P.tasks || !P.tasks.length) return null;
    const tasks = P.tasks.map((t, i) => { const c = fastClaim(P, i); return Object.assign({}, t, c && !fastIsNone(c) && !/^(prove|inequality|identity)$/i.test(t.kind) ? { claim: c } : {}); });
    return ALG.run({ mode: "solve", tasks, seconds: FAST.engineSeconds }, (FAST.engineSeconds + 20) * 1000);
  }
  // check one draft: the answer (engine, plus math.js at once) and the marked steps
  async function fastVerify(R, P, signal, answerP) {
    const F = R.fast;
    const tasks = P.tasks || [];
    const claims = tasks.map((t, i) => fastClaim(P, i));
    const plug = tasks.map((t, i) => fastPlugBack(t, claims[i]));
    if (plug.length && plug.every((x) => x === true)) setRunBadge(R, "", fastL(R, "Nhanh · đã thử bằng số, máy đang kiểm", "Fast · checked by substitution, engine still checking"));
    const stepTasks = R.useAG === false ? [] : P.checks.map((c, i) => Object.assign({}, c.task, { id: "s" + i, step: true }));
    if (tasks.length || stepTasks.length) fastStage(R, 0.7, fastL(R, "Máy đang kiểm đáp án", "The engine is checking the answer"));
    const ansP = answerP || fastEngineAnswer(R, P);
    const stepP = stepTasks.length ? ALG.run({ mode: "solve", tasks: stepTasks, seconds: FAST.stepSeconds }, (FAST.stepSeconds + 20) * 1000) : null;
    const [ans, stp] = await Promise.all([ansP ? fastUntil(ansP, signal) : null, stepP ? fastUntil(stepP, signal) : null]);
    const results = tasks.map((t, i) => (ans && ans.results && ans.results[i]) || (ans ? { status: ans.status || "error", message: ans.message } : null));
    const judged = tasks.map((t, i) => {
      const j = ans ? fastJudge(t, claims[i], results[i]) : { v: "open", note: "the engine didn't answer in time" };
      // the engine couldn't settle it, but the claimed answer satisfies the equation numerically
      if (j.v === "open" && plug[i] === true) return { v: "pass", exact: false, note: "substituted into the original problem: it checks out (numeric)", plug: true };
      if (j.v === "open" && plug[i] === false) return { v: "fail", note: "substituted into the original problem, it does not satisfy it" };
      return j;
    });
    const steps = P.checks.map((c, i) => {
      const n = parseInt(c.step, 10) || i + 1;
      const st = { part: "", say: fastL(R, "Bước ", "Step ") + n + (c.task.plain ? ": " + c.task.plain : ""), check: "alg", task: c.task, n };
      const r = stp && stp.results && stp.results[i];
      if (r) applyStepResult(st, r); else Object.assign(st, { status: "unchecked", note: stepP ? "the engine didn't answer in time" : "not checked" });
      return st;
    });
    const fails = [];
    judged.forEach((j, i) => { if (j.v === "fail") fails.push("- " + (tasks[i].part ? "part " + tasks[i].part + ": " : "") + "your answer " + (claims[i] || P.answer) + " — " + j.note); });
    steps.forEach((st) => { if (st.status === "false") fails.push("- step " + st.n + " (" + (st.task.plain || st.task.goal || "") + "): FALSE — " + st.note); });
    const v = fails.length ? "fail" : judged.length && judged.every((j) => j.v === "pass") ? "pass" : "open";
    return { v, exact: v === "pass" && judged.every((j) => j.exact) && !steps.some((st) => st.status === "numeric"), judged, claims, results, steps, fails, tasks };
  }

  // ---------- the run ----------
  function fastStage(R, p, label) {
    R.stage = "fast"; R.progress = p; R.stageLabel = fastL(R, "Nhanh", "Fast") + " · " + label + " (" + Math.round((Date.now() - R.fast.t0) / 1000) + " s)";
    if (isSel(R)) renderProgress();
    renderQueue();
  }
  async function fastCall(R, prompt, which, signal) {
    const F = R.fast;
    let started = null;
    const draw = throttle((t) => {
      const P = fastParse(t);
      F.live = P;
      // speculative check: the engine starts on the answer while the steps are still being written
      if (!started && P.claimLines && P.tasks) { started = fastEngineAnswer(R, P); if (started) fastStage(R, 0.45, fastL(R, "Đang viết các bước; máy đã bắt đầu kiểm đáp án", "Writing the steps; the engine is already checking the answer")); }
      if (isSel(R) && (P.problem || P.answer)) setMD(el.solution, fastMarkdown(R, P), false, solOpts(R));
    }, 300);
    try {
      const res = await sample(prompt, Object.assign({}, FAST[which], { __run: R.id, signal, onText: ({ text }) => { F.raw = text; draw(text); } }));
      draw.cancel();
      const P = fastParse(res.text);
      F.live = P;
      F.model = res.modelApplied || "";
      if (!started && P.claimLines && P.tasks) started = fastEngineAnswer(R, P);
      return { P, answerP: started };
    } finally { draw.cancel(); }
  }
  async function runFast(R) {
    R.status = "running";
    R.ctl = new AbortController();
    const signal = R.ctl.signal;
    const ctx = R.ctx;
    const F = R.fast = { t0: Date.now(), outcome: "", note: "", offerNormal: false, seconds: 0, timedOut: false };
    const timer = setTimeout(() => { F.timedOut = true; if (R.ctl) R.ctl.abort(); }, FAST.deadlineMs);
    const geo = looksGeometric(ctx);
    setStyle(R, true);
    renderQueue();
    if (isSel(R)) selectRun(R);
    let best = null, geoP = null, outcome = "";
    const halt = () => { if (signal.aborted) throw F.timedOut ? { code: "fast_timeout" } : { code: "cancelled" }; };
    try {
      fastStage(R, 0.05, fastL(R, "Đọc những gì bạn đã học", "Reading what you already know"));
      // "What you already know", exactly as Normal mode reads it, but without a separate call: a profile already worked
      // out for this background is reused; otherwise the student's own words (and documents) go straight into the prompt
      await matsPrepare(ctx);
      const bgK = ctx.bg + (ctx.matsDigest && ctx.mats ? "|mats:" + ctx.mats.key : "");
      const cached = profileCacheGet(bgK, ctx.lang, false) || profileCacheGet(bgK, ctx.lang, true);
      const profile = cached ? Object.assign({}, cached, { cached: true }) : defaultProfile(ctx);
      R.view.profile = ctx.matsDigest && ctx.mats ? Object.assign({}, profile, { summary: (profile.summary || "") + " " + uiL("(Theo tài liệu của bạn: ", "(From your documents: ") + ctx.mats.names.join(", ") + ")" }) : profile;
      ctx.profile = profile; ctx.profileText = profileToText(profile);
      if (isSel(R)) renderProfile(R.view.profile);
      R.sources = [{ title: "Web sources.", note: " Fast mode: no web search.", results: [] }];
      if (isSel(R)) renderSourceGroups(R.sources);
      // geometry: a short engine pass beside the solve call
      if (geo && R.useAG !== false) {
        const gctl = new AbortController();
        const stop = () => gctl.abort();
        signal.addEventListener("abort", stop, { once: true });
        const gtimer = setTimeout(stop, FAST.geometryMs);
        const run = geometryStage(R, gctl.signal).catch(() => {});
        geoP = fastUntil(run, gctl.signal).then(() => {
          clearTimeout(gtimer);
          if (R.ag && R.ag.status === "working") { R.ag = Object.assign({}, R.ag, { status: "timeout", message: fastL(R, "Lượt chạy ngắn của máy trong chế độ Nhanh đã hết giờ.", "Fast mode's short engine pass ran out of time.") }); finishGeometry(R); }
        });
      }

      fastStage(R, 0.15, fastL(R, "Đang giải", "Solving"));
      runStatus(R, fastL(R, "Chế độ Nhanh: một lượt giải ngắn, máy trong trình duyệt kiểm đáp án. Tối đa " + FAST.deadlineMs / 1000 + " giây.", "Fast mode: one short solve, checked by the engines in your browser. " + FAST.deadlineMs / 1000 + " s at most."));
      setRunBadge(R, "", fastL(R, "Nhanh · đang giải", "Fast · solving"));
      const first = await fastCall(R, fastPrompt(ctx, geo), "solve", signal);
      let P = first.P;
      if (!P.answer && !P.steps) throw { code: "fast_format" };
      best = { P, res: null };
      setRunSolution(R, fastMarkdown(R, P), false);
      R.solMeta = fastMeta(R);
      if (isSel(R)) el.solMeta.textContent = R.solMeta;
      let res = await fastVerify(R, P, signal, first.answerP);
      halt();
      best = { P, res };
      outcome = res.v === "pass" ? (res.exact ? "verified" : "numeric") : res.v === "fail" ? "failed" : "unchecked";
      // one repair, told the engine's answer and the failing steps
      if (res.v === "fail" && Date.now() - F.t0 < FAST.repairByMs) {
        fastStage(R, 0.8, fastL(R, "Máy thấy lỗi; " + BRAND + " đang sửa", "The engine found an error; " + BRAND + " is fixing it"));
        setRunBadge(R, "fixed", fastL(R, "Nhanh · đang sửa", "Fast · fixing"));
        F.firstIssues = res.fails;
        const again = await fastCall(R, fastRepairPrompt(ctx, P.raw, res.fails), "repair", signal);
        const P2 = again.P;
        if (P2.answer || P2.steps) {
          if (!P2.tasks || !P2.tasks.length) P2.tasks = P.tasks;
          const res2 = await fastVerify(R, P2, signal, again.answerP);
          halt();
          if (res2.v !== "fail") { best = { P: P2, res: res2 }; outcome = res2.v === "pass" ? "fixed" : "fixed_unchecked"; }
          else { best = { P: P2, res: res2 }; outcome = "failed"; }
        }
      }
      if (geoP) { fastStage(R, 0.9, fastL(R, "Chờ máy hình học", "Waiting for the geometry engine")); await geoP; if (!F.timedOut) halt(); }
      fastFinish(R, best, outcome);
    } catch (e) {
      if (F.timedOut) fastFinish(R, best, "timeout");
      else if (e && e.code === "cancelled") {
        R.status = "stopped"; runStatus(R, "Stopped. What finished is kept.");
        if (best) setRunSolution(R, fastMarkdown(R, best.P), true);
      } else {
        if (best) setRunSolution(R, fastMarkdown(R, best.P), true);
        else if (F.raw) setRunSolution(R, fastMarkdown(R, fastParse(F.raw)), false);
        R.status = "error";
        F.offerNormal = true;
        F.note = e && e.code === "fast_format" ? fastL(R, "Câu trả lời nhanh không đúng định dạng.", "The quick answer came back in an unexpected format.") : "";
        runStatus(R, e && e.code === "fast_format" ? fastL(R, "Câu trả lời nhanh không đúng định dạng. Thử chế độ Bình thường.", "The quick answer came back in an unexpected format. Try Normal mode.") : errorCopy(e).replace("press Build my path to try again", "use “Solve again” in History to retry"), true);
        if (e && isPermanent(e.code)) { sample = null; el.runBtn.disabled = true; }
        if (isSel(R)) renderFastNote(R);
      }
    }
    clearTimeout(timer);
    F.seconds = Math.round((Date.now() - F.t0) / 1000);
    R.ctl = null;
    renderQueue();
    if (isSel(R)) renderProgress();
    saveRunSoon(R, true);
    pump();
  }
  function fastMeta(R) {
    const F = R.fast || {};
    const m = F.model ? (MODELS.find((x) => x.id === F.model) || { name: F.model }).name : "";
    return fastL(R, "Chế độ Nhanh", "Fast mode") + (m ? " · " + fastL(R, "Trả lời bởi ", "Answered by ") + m : "") + (F.seconds ? " · " + F.seconds + " s" : "") + " · " + fastL(R, "không tìm trên web", "no web search");
  }
  // the end of a Fast run: the solution, its badge, what was checked, and the note under it
  function fastFinish(R, best, outcome) {
    const F = R.fast;
    F.seconds = Math.round((Date.now() - F.t0) / 1000);
    const geo = R.ag && R.ag.form ? R.ag : null;
    const res = best && best.res;
    const noTasks = !best || !best.P.tasks || !best.P.tasks.length;
    if (noTasks && geo && outcome !== "timeout") outcome = geo.status === "proven" ? "geo_proved" : "geo_open";
    else if (noTasks && looksGeometric(R.ctx) && outcome !== "timeout") outcome = "geo_open";
    F.outcome = outcome;
    const normal = fastL(R, " Chế độ Bình thường giải đầy đủ và kiểm từng bước.", " Normal mode writes a full solution and checks every step.");
    const B = {
      verified: ["ok", fastL(R, "Nhanh · máy đã kiểm chính xác", "Fast · verified by the engine"), fastL(R, "Đáp án đã được máy kiểm chính xác.", "The answer was checked exactly by the engine."), ""],
      numeric: ["ok", fastL(R, "Nhanh · đã kiểm bằng số", "Fast · checked numerically"), fastL(R, "Đáp án đã được kiểm bằng số; chưa có chứng minh chính xác.", "The answer was checked numerically, not proved exactly."), ""],
      fixed: ["fixed", fastL(R, "Nhanh · đã sửa và kiểm lại", "Fast · corrected, then verified"), fastL(R, "Bản nháp đầu sai; bản sửa đã qua kiểm tra của máy.", "The first draft was wrong; the corrected one passed the engine's check."), ""],
      fixed_unchecked: ["fixed", fastL(R, "Nhanh · đã sửa, chưa kiểm xong", "Fast · corrected, not confirmed"), fastL(R, "Bản nháp đầu sai và đã được sửa, nhưng máy chưa xác nhận bản sửa.", "The first draft was wrong and was corrected, but the engine couldn't confirm the correction."), fastL(R, "Máy chưa xác nhận bản sửa.", "The engine couldn't confirm the corrected answer.") + normal],
      failed: ["bad", fastL(R, "Nhanh · kiểm tra không đạt", "Fast · check failed"), fastL(R, "Máy tìm thấy lỗi trong đáp án. Đừng tin lời giải này.", "The engine found an error in this answer. Don't rely on it."), fastL(R, "Máy tìm thấy lỗi mà chế độ Nhanh không sửa kịp.", "The engine found an error that Fast mode couldn't fix in time.") + normal],
      unchecked: ["", fastL(R, "Nhanh · chưa kiểm", "Fast · not checked"), fastL(R, "Máy không kiểm được đáp án này.", "The engine couldn't check this answer."), fastL(R, "Máy không kiểm được đáp án này, nên hãy đọc cẩn thận.", "The engine couldn't check this answer, so read it with care.") + normal],
      geo_proved: ["ok", fastL(R, "Nhanh · máy đã chứng minh mệnh đề", "Fast · statement proved by the engine"), fastL(R, "AlphaGeometry 2 đã chứng minh mệnh đề; lời giải ngắn này chưa được kiểm từng bước.", "AlphaGeometry 2 proved the statement; this short write-up wasn't checked step by step."), ""],
      geo_open: ["", fastL(R, "Nhanh · chưa kiểm", "Fast · not checked"), fastL(R, "Lượt chạy ngắn của máy hình học chưa chứng minh xong.", "The short geometry engine pass didn't finish the proof."), fastL(R, "Bài hình học thường giải tốt hơn ở chế độ Bình thường: lượt chạy ngắn của máy chưa chứng minh xong, nên lời giải ngắn này chưa được kiểm.", "Geometry is usually better in Normal mode: the short engine pass didn't finish the proof, so this short solution wasn't checked.")],
      timeout: ["", fastL(R, "Nhanh · hết giờ", "Fast · out of time"), fastL(R, "Chế độ Nhanh hết " + FAST.deadlineMs / 1000 + " giây trước khi kiểm xong.", "Fast mode reached its " + FAST.deadlineMs / 1000 + " s limit before the check finished."), fastL(R, "Chế độ Nhanh đã hết " + FAST.deadlineMs / 1000 + " giây.", "Fast mode ran out of time (" + FAST.deadlineMs / 1000 + " s).") + normal]
    }[outcome] || ["", "Fast", "", ""];
    if (outcome === "timeout" && res && res.v === "pass") { B[0] = "ok"; B[1] = res.exact ? fastL(R, "Nhanh · máy đã kiểm chính xác", "Fast · verified by the engine") : fastL(R, "Nhanh · đã kiểm bằng số", "Fast · checked numerically"); }
    else if (outcome === "timeout" && res && res.v === "fail") { B[0] = "bad"; B[1] = fastL(R, "Nhanh · kiểm tra không đạt", "Fast · check failed"); B[2] = fastL(R, "Máy tìm thấy lỗi trong đáp án. Đừng tin lời giải này.", "The engine found an error in this answer. Don't rely on it."); }
    else if (outcome === "timeout" && best && !res) { B[1] = fastL(R, "Nhanh · chưa kiểm kịp", "Fast · not confirmed in time"); }
    F.note = B[3]; F.offerNormal = !!B[3];
    if (outcome === "geo_open" && geo && geo.status === "proven") F.note = "";
    // engine panels: the answer check (solver panel) and the marked steps (step-check panel)
    if (res && res.tasks.length) { R.solver = { status: "done", tasks: res.tasks.map((t, i) => Object.assign({}, t, res.claims[i] ? { claim: res.claims[i] } : {})), results: res.results.map((r) => r || { status: "timeout", message: "the engine didn't answer in time" }) }; R.ctx.solverText = solverSummary(R.solver); R.ctx.knownProof = knownProofText(R.solver, R.ctx.lang); }
    if (res && res.steps.length) { R.steps = { steps: res.steps, at: Date.now() }; R.ctx.stepsText = stepsSummary(R.steps); }
    if (isSel(R)) { renderSolverPanel(R); renderStepsPanel(R); }
    const checks = [];
    if (res) res.judged.forEach((j, i) => checks.push("- " + fastL(R, "Đáp án", "Answer") + (res.tasks[i].part ? " " + res.tasks[i].part + ")" : "") + ": " + (j.v === "pass" ? "✓ " : j.v === "fail" ? "✗ " : "? ") + j.note));
    const W = isVi(R) ? { proven: "đã chứng minh chính xác", numeric: "đúng (kiểm bằng số)", false: "SAI", unchecked: "chưa kiểm" } : { proven: "proved exactly", numeric: "true (numeric check)", false: "FALSE", unchecked: "not checked" };
    if (res) res.steps.forEach((st) => checks.push("- " + st.say + ": " + (W[st.status] || st.status) + (st.note ? " — " + (isVi(R) ? viNote(st.note) : st.note) : "")));
    if (geo) checks.push("- AlphaGeometry 2: " + geo.status + (geo.message ? " — " + geo.message : ""));
    if (!checks.length) checks.push("- " + fastL(R, "Không có gì để máy kiểm.", "Nothing the engines could check."));
    const issues = (F.firstIssues && outcome !== "failed" ? F.firstIssues : res && res.fails.length ? res.fails : []).join("\n") || "None";
    if (best) setRunSolution(R, fastMarkdown(R, best.P), true);
    else if (F.raw) setRunSolution(R, fastMarkdown(R, fastParse(F.raw)), false);
    setRunBadge(R, B[0], B[1]);
    setRunVerdict(R, { checks: checks.join("\n"), issues }, F.firstIssues && outcome !== "failed" ? fastL(R, "Lỗi ở bản nháp đầu, đã sửa:", "Errors in the first draft, now fixed:") : "");
    R.checkSummary = B[2];
    if (isSel(R)) el.checkSummary.textContent = R.checkSummary;
    R.solMeta = fastMeta(R);
    if (isSel(R)) el.solMeta.textContent = R.solMeta;
    R.pathDeferred = !!best;
    R.status = "done";
    runStatus(R, best
      ? fastL(R, "Xong sau " + F.seconds + " giây. ", "Done in " + F.seconds + " s. ") + (F.note ? "" : fastL(R, "Bấm “Tạo lộ trình học” nếu bạn muốn các định lý và bước phía sau lời giải.", "Press “Build the learning path” when you want the theorems and steps behind it."))
      : fastL(R, "Chế độ Nhanh hết giờ trước khi có câu trả lời.", "Fast mode ran out of time before an answer arrived."), !best);
    if (isSel(R)) { renderOverview(); updateSolTools(R); renderFastNote(R); }
  }
  // the note under a Fast solution, with a button to solve the same problem in Normal mode
  function renderFastNote(R) {
    let box = q("#fastNote");
    if (!box) { box = document.createElement("div"); box.id = "fastNote"; box.className = "fastnote"; box.setAttribute("role", "status"); el.solution.parentNode.insertBefore(box, el.solution); }
    const F = R && R.mode === "fast" && R.status !== "running" ? R.fast : null;
    box.hidden = !(F && (F.note || F.offerNormal));
    if (box.hidden) return;
    box.innerHTML = '<p></p><button type="button" class="ghost small"></button>';
    box.querySelector("p").textContent = F.note || fastL(R, "Chế độ Nhanh không hoàn thành.", "Fast mode didn't finish.");
    const b = box.querySelector("button");
    b.textContent = fastL(R, "Giải ở chế độ Bình thường", "Solve in Normal mode");
    b.hidden = !F.offerNormal || !sample;
    b.addEventListener("click", () => {
      queueProblems([{ title: R.title, text: R.ctx.problem, kind: R.ctx.kind || "", level: R.ctx.level || "" }], { bg: R.ctx.bg || "", stuck: R.ctx.stuck || "", lang: R.ctx.lang, mats: R.ctx.mats || null, mode: "normal", keepInput: true });
    });
  }
  function fastRecord(F) { return { outcome: F.outcome || "", note: F.note || "", offerNormal: !!F.offerNormal, seconds: F.seconds || 0, model: F.model || "", t0: F.t0 || 0 }; }
