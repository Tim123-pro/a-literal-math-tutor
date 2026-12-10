  // ---------- algebra solver: a portfolio of exact + numeric methods, each with a hard time limit ----------
  // Claude only translates (on the light model); the engine solves, and every answer is checked back in the
  // original statement. Parts the engine can't settle are reported as open, so Claude's own solution fills
  // them; a failed task gets ONE repair round (fix the input, or a short program as the gap-filler).
  const SOLVER_KINDS = [
    "equation   one equation in one or more unknowns: \"goal\": \"sqrt(x + 3) = x - 3\"   (all real solutions; complete set when possible)",
    "system     several equations: \"equations\": [\"x + y = 5\", \"x*y = 6\"]",
    "integer    Diophantine / integer solutions: vars like \"x:integer\", \"n:natural\"; optional \"range\": {\"x\": [-100, 100]}",
    "inequality_solve   solution set of ONE-variable inequality: \"goal\": \"(x - 1)/(x + 2) >= 0\"",
    "prove      inequality or identity for all values in the domain: \"goal\": \"a/(b+c) + b/(c+a) + c/(a+b) >= 3/2\", conditions in \"given\": [\"a + b + c = 3\"]",
    "extremum   min or max: \"want\": \"min\" | \"max\", \"goal\": \"1/x + 4/y\", \"given\": [\"x + y = 1\"]",
    "evaluate   a number: expression, Sum(1/(k*(k+1)), (k, 1, 2024)), Limit(…, n, oo), nested radicals",
    "sequence   \"recurrence\": \"a(n) = a(n-1) + a(n-2)\", \"initial\": {\"a(0)\": 0, \"a(1)\": 1}, \"goal\": \"a(2024)\" or \"closed form\"",
    "functional find f among simple families: \"goal\": \"f(x + y) = f(x) + f(y) + 2*x*y\" (the engine finds candidates; uniqueness stays a proof)",
    "parameter  'find m such that …': \"param\": \"m\", \"vars\": [\"x\"], \"goal\": \"x**2 - 2*m*x + m + 2 = 0\" (or an inequality), \"given\": domain conditions on x, \"want\": \"has_solution\" | \"count\" (with \"count\": k) | \"unique\" | \"all_x\" (inequality for every x) | \"exists_x\"",
    "pattern    counting / combinatorics in n: \"code\" defines f(n) by brute force (itertools), \"n_from\"/\"n_to\" a small range; the engine checks \"claim\" (a formula in n) on every case, or guesses a formula (polynomial, recurrence, × n!, 2^n, C(2n,n), Catalan)",
    "code       anything else that a short exact computation settles (counting, brute force, modular arithmetic): \"code\": Python with sympy, itertools, math; set the variable answer"
  ].join("\n");
  function solverPrompt(ctx, feedback) {
    return [
      "Translate this problem for an in-browser algebra engine (SymPy + mpmath). Do not solve it.",
      "",
      "PROBLEM:", ctx.problem,
      "",
      "Write one TASK per part (a), b), …) that the engine can check or compute. Task kinds:",
      SOLVER_KINDS,
      "",
      "Every task: \"part\" (a, b, … or \"\"), \"kind\", \"vars\" with domains (\"x\" real, \"a:positive\", \"x:nonnegative\", \"n:integer\", \"n:natural\"), \"plain\" (the task in a few words, in " + ctx.lang + ").",
      "SymPy syntax: * for products, ** for powers, sqrt(), Abs(), log(x, 2), sin(), pi, E. Write '=' for equations; '>=', '<=', '>', '<' for inequalities.",
      "Put every condition of the problem into \"given\" or the variable domains. For \"prove the inequality\" use kind prove; for \"find all x\" use equation/system/integer; for \"solve the inequality\" use inequality_solve.",
      "Skip a part only when no kind fits it (for example a pure explanation); a geometry part fits only if you can write it with coordinates as an equation, extremum or evaluate.",
      feedback ? "\nTHE ENGINE'S ANSWER TO YOUR PREVIOUS TASKS (fix them: correct the syntax or the translation, or switch to kind code with a short exact program):\n" + feedback : "",
      "",
      "OUTPUT only: <tasks>[ JSON array of task objects ]</tasks>  — or <tasks>[]</tasks> when nothing fits."
    ].join("\n");
  }
  function parseSolverTasks(text) {
    const raw = tag(text, "tasks") || "";
    try {
      const arr = JSON.parse(raw.replace(/^```(?:json)?|```$/g, "").trim());
      return Array.isArray(arr) ? arr.slice(0, 8).map((t, i) => Object.assign({ id: "t" + (i + 1) }, t)) : null;
    } catch (e) { return null; }
  }
  const SOLVER_OK = ["pattern_verified", "pattern_found", "solved_exact", "solved_recognised", "proven", "proven_none", "value_exact", "value_proven", "value_recognised", "computed", "candidates", "solved_search", "false"];
  async function solverStage(R, signal) {
    const ctx = R.ctx;
    R.solver = { status: "working", results: [] };
    runStage(R, "algebra");
    runStatus(R, "Claude is writing the problem for the algebra solver in your browser…");
    ALG.start();
    if (isSel(R)) renderSolverPanel(R);
    let feedback = "", tasks = null, results = [];
    const rounds = R.quick ? 1 : 2;
    for (let round = 0; round < rounds; round++) {
      const res = await sample(solverPrompt(ctx, feedback), lightOptsFor(R, { effort: "medium", signal, cache: false }));
      const fresh = parseSolverTasks(res.text);
      if (!fresh) { feedback = "Your output was not a JSON array inside <tasks>."; continue; }
      if (!fresh.length) break;
      // repair round: keep the tasks that already worked, replace the rest
      if (round > 0) {
        const kept = tasks.filter((t, i) => results[i] && SOLVER_OK.includes(results[i].status));
        const keptRes = results.filter((r) => r && SOLVER_OK.includes(r.status));
        tasks = kept.concat(fresh.map((t, i) => Object.assign(t, { id: "r" + (i + 1) })));
        runStatus(R, "Running the corrected tasks…");
        const out = await ALG.run({ mode: "solve", tasks: fresh, seconds: R.quick ? 12 : 24 }, 70000);
        if (signal.aborted) throw { code: "cancelled" };
        results = keptRes.concat((out && out.results) || fresh.map(() => ({ status: out.status, message: out.message })));
      } else {
        tasks = fresh;
        runStatus(R, "The algebra solver is working on " + tasks.length + " task" + (tasks.length > 1 ? "s" : "") + " in your browser…");
        const out = await ALG.run({ mode: "solve", tasks, seconds: R.quick ? 14 : 30 }, 80000);
        if (signal.aborted) throw { code: "cancelled" };
        results = (out && out.results) || tasks.map(() => ({ status: out.status || "error", message: out.message }));
      }
      R.solver = { status: "done", tasks, results };
      if (isSel(R)) renderSolverPanel(R);
      const bad = results.map((r, i) => [r, tasks[i]]).filter(([r]) => !SOLVER_OK.includes(r.status) && !["holds_numerically", "solved_numeric", "value_numeric", "partial", "no_solution_in_range", "no_real_solution_found"].includes(r.status));
      if (!bad.length) break;
      feedback = bad.map(([r, t]) => "- part " + (t.part || "?") + " (" + t.kind + "): " + r.status + (r.message ? " — " + r.message : "") + (r.notes && r.notes.length ? " — " + r.notes.join("; ") : "") + "\n  task was: " + JSON.stringify(t)).join("\n");
    }
    if (!tasks || !tasks.length) {
      R.solver = null; ctx.solverText = ""; if (isSel(R)) renderSolverPanel(R);
      // nothing the solver could take: the certificate engine still gets inequality proofs
      if (looksIneqProof(ctx)) await algebraOnly(R, signal);
      return;
    }
    R.solver = { status: "done", tasks, results };
    ctx.solverText = solverSummary(R.solver);
    if (isSel(R)) renderSolverPanel(R);
    saveRunSoon(R);
    // gap filling: an inequality the solver couldn't certify goes to the certificate engine (Claude's substitution)
    const openIneq = results.some((r, i) => tasks[i] && tasks[i].kind === "prove" && r.status === "holds_numerically");
    if (openIneq && looksIneqProof(ctx) && !R.quick) await algebraOnly(R, signal);
  }
  function solverLevel(r) {
    const st = r.status;
    if (["solved_exact", "proven", "proven_none", "value_exact", "value_proven"].includes(st)) return "EXACT";
    if (["solved_recognised", "value_recognised"].includes(st)) return "EXACT VALUES RECOGNISED (checked to 50 digits, completeness numeric)";
    if (["computed", "solved_search"].includes(st)) return "COMPUTED";
    if (st === "candidates") return "CANDIDATES (verified identically; uniqueness not proved)";
    if (st === "pattern_verified") return "VERIFIED ON SMALL CASES (brute force; still needs a proof)";
    if (st === "pattern_found") return "PATTERN FOUND (fits every computed case; still needs a proof)";
    if (st === "false") return "FALSE (counterexample)";
    if (["holds_numerically", "solved_numeric", "value_numeric", "partial", "no_solution_in_range", "no_real_solution_found"].includes(st)) return "NUMERIC EVIDENCE ONLY";
    return "NOT SETTLED";
  }
  function solverSummary(S) {
    if (!S || !S.results || !S.results.length) return "";
    const lines = ["ALGEBRA SOLVER RESULTS (SymPy + mpmath portfolio in the student's browser; each answer was checked in the original statement). Use them: an EXACT result is certain, so your final answer must agree with it (if you disagree, re-check your own work: the engine substitutes back exactly). NUMERIC results are strong evidence, not proof. NOT SETTLED parts are yours to solve."];
    S.results.forEach((r, i) => {
      const t = S.tasks[i] || {};
      let line = "- Part " + (t.part || "?") + " [" + t.kind + "] " + (t.plain || t.goal || "") + " → " + solverLevel(r) + ": ";
      if (r.answer_latex) line += "$" + r.answer_latex + "$";
      if (r.complete === false && /solved/.test(r.status)) line += " (the list may be incomplete)";
      if (r.evidence) line += ". " + r.evidence;
      if (r.equality_case) line += ". Equality at " + Object.entries(r.equality_case).map(([k, v]) => k + " = " + v).join(", ");
      if (r.certificate) line += ". Certificate: " + r.certificate;
      if (r.sos) line += ". SOS: " + r.sos + " (a ready-made proof: P is the numerator after clearing denominators)";
      if (r.isolated) line += ". Isolating the parameter: $" + r.isolated + "$";
      if (r.argmin && r.status === "false") line += ". Counterexample: " + JSON.stringify(r.argmin);
      if (r.at) line += ". Attained at " + Object.entries(r.at).map(([k, v]) => k + " = " + v).join(", ");
      if (r.closed_form) line += ". Closed form: $" + r.closed_form + "$";
      if (r.period) line += ". Period " + r.period;
      if (r.families) line += ". Families: " + r.families.join("; ");
      if (r.notes && r.notes.length) line += ". Notes: " + r.notes.join("; ");
      if (r.message && solverLevel(r) === "NOT SETTLED") line += " (" + r.message + ")";
      lines.push(line);
    });
    return lines.join("\n");
  }
  function renderSolverPanel(R) {
    let panel = q("#solverPanel");
    if (!panel) {
      panel = document.createElement("section");
      panel.className = "card geopanel"; panel.id = "solverPanel"; panel.setAttribute("aria-label", "Algebra solver");
      panel.innerHTML = '<div class="geo-head"><h3>Algebra solver</h3><span class="badge alg-status"></span></div><div class="geo-body"></div><p class="footnote geo-credit">Runs in your browser. Each task tries several methods, fastest first, each with its own time limit so nothing hangs: a numeric search, exact SymPy methods (roots, Gröbner bases, certificates such as the Buffalo Way and exact root counting), and turning numbers back into exact values. Every answer is checked in the original problem. Parts it can\'t settle are left to Claude.</p>';
      el.algPanel.parentNode.insertBefore(panel, el.algPanel);
    }
    const S = R && R.solver;
    panel.hidden = !S;
    if (!S) return;
    const badge = panel.querySelector(".alg-status"), body = panel.querySelector(".geo-body");
    body.innerHTML = "";
    if (S.status === "working") { badge.className = "badge alg-status"; badge.textContent = "Working…"; const d = document.createElement("div"); d.className = "md"; d.textContent = "Claude is writing the tasks, then the solver runs them here."; body.appendChild(d); return; }
    const lv = S.results.map(solverLevel);
    const exact = lv.filter((x) => x.startsWith("EXACT") || x === "COMPUTED").length;
    badge.className = "badge alg-status " + (exact === lv.length ? "ok" : exact ? "fixed" : "");
    badge.textContent = exact + " of " + lv.length + " settled exactly";
    const words = { "VERIFIED ON SMALL CASES (brute force; still needs a proof)": "Small cases OK", "PATTERN FOUND (fits every computed case; still needs a proof)": "Pattern", EXACT: "Exact", COMPUTED: "Computed", "FALSE (counterexample)": "False", "NUMERIC EVIDENCE ONLY": "Numeric", "NOT SETTLED": "Open" };
    const ul = document.createElement("ul"); ul.className = "geo-claims";
    S.results.forEach((r, i) => {
      const t = S.tasks[i] || {};
      const li = document.createElement("li");
      const b = document.createElement("span");
      const w = words[lv[i]] || (lv[i].startsWith("EXACT") ? "Exact (recognised)" : lv[i].startsWith("CANDIDATES") ? "Candidates" : lv[i]);
      b.className = "badge " + (/^Exact|Computed/.test(w) ? "ok" : w === "False" ? "bad" : w === "Open" ? "" : "fixed");
      b.textContent = w;
      li.appendChild(b);
      const d = document.createElement("div"); d.className = "md";
      setMD(d, (t.part ? "**" + t.part + ")** " : "") + (t.plain || "") + (r.answer_latex ? " → $" + r.answer_latex + "$" : "") + (r.evidence ? "  \n_" + r.evidence + "_" : "") + (r.message && w === "Open" ? "  \n_" + r.message + "_" : ""));
      li.appendChild(d);
      const det = document.createElement("details"); det.className = "fold";
      det.innerHTML = "<summary>Methods tried</summary><pre class=\"geo-pre\"></pre>";
      det.querySelector("pre").textContent = (r.methods || []).map((m) => m.name + " — " + m.status + " (" + m.seconds + " s)" + (m.info ? ": " + m.info : "")).join("\n") + "\n\nTask: " + JSON.stringify(t, null, 1);
      li.appendChild(det);
      ul.appendChild(li);
    });
    body.appendChild(ul);
  }

  async function engineStages(R, signal) {
    R.ctx.algFocus = "";
    try { await geometryStage(R, signal); }
    catch (e) {
      if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e;
      R.ag = { status: "translate_failed", message: errorCopy(e).replace(" What finished is kept; press Build my path to try again.", "") };
      finishGeometry(R);
    }
    const skipped = (R.ag && R.ag.skipped) || [];
    const whole = R.ag && ["unsupported", "translate_failed"].includes(R.ag.status) && !(R.ag.status === "unsupported" && skipped.length && R.ag.form);
    if (whole || (skipped.length && R.ag && R.ag.form)) {
      R.ctx.algFocus = whole ? "" : skipped.map((x) => "part " + (x.part || "?") + (x.why ? " (" + x.why + ")" : "")).join("; ");
      try { await algebraStage(R, signal); }
      catch (e) {
        if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e;
        R.alg = { status: "model_failed", message: errorCopy(e).replace(" What finished is kept; press Build my path to try again.", "") };
        finishAlgebra(R);
      }
      // third engine: what neither AlphaGeometry nor the coordinate model settled goes to the solver
      const algOk = R.alg && ["proven", "numeric", "holds_numerically", "locus"].includes(R.alg.status);
      if (!algOk && !R.quick) {
        try { await solverStage(R, signal); }
        catch (e) { if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e; R.solver = null; R.ctx.solverText = ""; }
      }
    }
  }

  async function solverOnly(R, signal) {
    try { await solverStage(R, signal); }
    catch (e) {
      if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e;
      R.solver = { status: "done", tasks: [], results: [] }; R.ctx.solverText = "";
      if (isSel(R)) renderSolverPanel(R);
      if (looksIneqProof(R.ctx)) await algebraOnly(R, signal);
    }
  }
  async function algebraOnly(R, signal) {
    try { await algebraStage(R, signal); }
    catch (e) {
      if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e;
      R.alg = { status: "model_failed", message: errorCopy(e).replace(" What finished is kept; press Build my path to try again.", "") };
      finishAlgebra(R);
    }
    if (R.alg && R.alg.status === "unsupported") { R.alg = null; R.ctx.algText = ""; if (isSel(R)) renderAlgebraPanel(R); }
  }

  async function runPipeline(R) {
    if (R.mode === "fast") return runFast(R);
    if (R.mode === "deep") return runDeep(R);
    R.status = "running";
    R.ctl = new AbortController();
    const signal = R.ctl.signal;
    const ctx = R.ctx;
    renderQueue();
    if (isSel(R)) selectRun(R);
    let stage = "background";
    ctx.examStyle = R.examStyle !== false && looksGeometric(ctx);
    ctx.alt = !!R.alt;
    ctx.examPoints = ctx.examStyle && R.examPoints !== false;
    try {
      // The engines don't need the background, so they run while it is being read.
      const bgP = readBackground(R, signal);
      const engP = R.useAG === false ? Promise.resolve()
        : looksGeometric(ctx) ? engineStages(R, signal)
        : solverOnly(R, signal);
      bgP.catch(() => {}); engP.catch(() => {});
      let research;
      try { [research] = await Promise.all([bgP, engP]); }
      catch (e) { if (R.ctl && !(e && e.code === "cancelled")) R.ctl.abort(); throw e; }

      stage = "solve";
      runStage(R, "solve");
      runStatus(R, "Solving with " + modelNameFor(R) + ". The first words usually appear within a minute or two…");
      const draw = throttle((t) => { if (isSel(R)) setMD(el.solution, t, false, solOpts(R)); }, 900);
      let solved;
      const easy = ctx.level === "easy" && wantLight(R) && isBig(R.model || MODEL);
      if (easy && R.usage) R.usage.saved = (R.usage.saved || 0) + 1;
      try { solved = await sample(solvePrompt(ctx, false, research), (easy ? (o) => Object.assign({}, LIGHT, { __run: R.id }, o) : (o) => modelOptsFor(R, o))({ effort: ctx.level === "hard" && !easy ? "high" : "medium", signal, onText: ({ text }) => { ctx.solution = text; draw(text); } })); }
      finally { draw.cancel(); }
      let solution = solved.text;
      setRunSolution(R, solution, false);
      R.solMeta = answeredByFor(R, solved) + (R.useWeb ? "" : " · no web search");
      if (isSel(R)) el.solMeta.textContent = R.solMeta;
      setRunBadge(R, "", "Being checked");
      saveRunSoon(R);

      stage = "verify";
      runStage(R, "verify");
      R.stepRepairs = 0;
      await checkSteps(R, solution, signal);
      if (stepsBad(R).length && !R.quick) {
        const fixed = await repairSteps(R, solution, signal);
        if (fixed) {
          solution = fixed;
          setRunSolution(R, solution, false);
          await checkSteps(R, solution, signal);
        }
      }
      runStatus(R, "A second, independent check is testing every step" + (canTools ? " and running numeric tests" : "") + "…");
      let v = await verifyFor(R, solution, research, signal);
      let outcome = "ok";
      if (!v.parsed) outcome = "unchecked";
      else if (!v.ok) {
        setRunVerdict(R, v, "First check");
        if (v.corrected && /##/.test(v.corrected)) {
          solution = v.corrected;
          setRunSolution(R, solution, false);
          setRunBadge(R, "fixed", "Corrected, re-checking");
          const firstIssues = v.issues;
          if (R.quick) {
            outcome = "fixed_unchecked";
          } else {
            runStatus(R, "The checker found errors and rewrote the solution. Checking the corrected version…");
            await checkSteps(R, solution, signal);
            const v2 = await verifyFor(R, solution, research, signal);
            if (v2.parsed && v2.ok) { outcome = "fixed"; v = v2; v.issues = firstIssues; }
            else if (v2.parsed && v2.corrected && /##/.test(v2.corrected)) { solution = v2.corrected; outcome = "doubtful"; v = v2; }
            else { outcome = "doubtful"; v = v2.parsed ? v2 : v; }
          }
        } else outcome = "doubtful";
      }
      if (ctx.examStyle) {
        runStatus(R, "Writing the checked solution in the answer-key format…");
        solution = await examFormat(R, solution, signal);
      }
      setRunSolution(R, solution, true);
      if (outcome === "ok") { setRunBadge(R, "ok", "Verified"); setRunVerdict(R, v); R.checkSummary = "Passed the independent check."; }
      else if (outcome === "fixed") { setRunBadge(R, "fixed", "Corrected and verified"); setRunVerdict(R, v, "Errors in the first draft, now fixed:"); R.checkSummary = "The first draft had errors; the corrected version passed."; }
      else if (outcome === "fixed_unchecked") { setRunBadge(R, "fixed", "Corrected (Quick mode: not re-checked)"); setRunVerdict(R, v, "Errors in the first draft, now fixed:"); R.checkSummary = "The first draft had errors and was corrected. Quick mode skips the second check, so read it with care."; }
      else if (outcome === "doubtful") { setRunBadge(R, "bad", "Check failed"); setRunVerdict(R, v); R.checkSummary = "The checker still found problems. Treat this solution with care."; }
      else { setRunBadge(R, "", "Not verified"); R.checks = "_The checker's report couldn't be read._"; R.checkSummary = "Couldn't confirm the check."; if (isSel(R)) setMD(el.checksBox, R.checks); }
      if (isSel(R)) el.checkSummary.textContent = R.checkSummary;
      saveRunSoon(R);

      if (!(el.autoPath && el.autoPath.checked)) {
        // token saver: the learning path is written only when the student asks for it
        R.pathDeferred = true;
        R.status = "done";
        runStatus(R, outcome === "doubtful" ? "Done, but the checker wasn't fully satisfied. Read the issues under the solution." : "Done. Press “Build the learning path” when you want the theorems and steps behind this solution.");
        if (isSel(R)) { renderOverview(); updateSolTools(R); }
        R.ctl = null; renderQueue(); if (isSel(R)) renderProgress(); saveRunSoon(R, true); pump();
        return;
      }
      stage = "plan";
      await pathStages(R, signal);
      const failed = R.view.tracks.filter((tr) => tr.status === "error").length;
      R.status = "done";
      runStatus(R, failed
        ? failed + " theorem" + (failed > 1 ? "s" : "") + " couldn't be written. Open it in “Steps” and press Try again."
        : outcome === "doubtful" ? "Done, but the checker wasn't fully satisfied. Read the issues under the solution." : "Done. When you're ready, open “Steps”.", !!failed);
    } catch (e) {
      if (e && e.text && stage === "solve") setRunSolution(R, e.text, false);
      if (e && e.text && stage === "plan") applyPlan(R, e.text, true);
      R.view.planPending = false;
      R.view.quizPending = false;
      if (e && e.code === "cancelled") { R.status = "stopped"; runStatus(R, "Stopped. What finished is kept."); }
      else {
        R.status = "error";
        runStatus(R, e && e.code === "bad_plan" ? "The plan came back in an unexpected format. Use “Solve again” in History to retry." : errorCopy(e).replace("press Build my path to try again", "use “Solve again” in History to retry"), true);
        if (e && isPermanent(e.code)) { sample = null; el.runBtn.disabled = true; }
      }
      if (isSel(R)) { placeholder(el.quiz, "mcqPh", null); renderOverview(); updateStepNav(); }
    }
    R.ctl = null;
    renderQueue();
    if (isSel(R)) renderProgress();
    saveRunSoon(R, true);
    pump();
  }
  // the learning path: plan the theorems, map mechanics, write every track
  async function pathStages(R, signal) {
      const ctx = R.ctx;
      R.pathDeferred = false;
      runStage(R, "plan");
      runStatus(R, "Finding the theorems this solution stands on, and how to build each from your background…");
      R.view.planPending = true;
      R.view.plan = { start: "", theorems: [], finish: "" };
      if (isSel(R)) { renderOverview(); showNode(R.view.pos); }
      const planRes = await sample(planPrompt(ctx), heavyOptsFor(R, { effort: "medium", signal, onText: ({ text }) => applyPlan(R, text, false) }));
      const plan = applyPlan(R, planRes.text, true);
      if (!plan.theorems.length) {
        if (isSel(R)) showRaw(planRes.text);
        throw { code: "bad_plan" };
      }
      ctx.plan = R.view.plan;
      await mapMechanics(R, signal);
      Hub.recordUse(R);
      saveRunSoon(R);

      await writeAllTracks(R, signal);
      if (signal.aborted) throw { code: "cancelled" };
  }
  // the button: build the learning path of a solved problem on request
  async function buildPathNow(R) {
    if (!R || R.pathBusy || R.status === "running" || !R.solutionFinal) return;
    R.pathBusy = true; R.pathDeferred = false;
    const ctl = new AbortController(); R.ctl = ctl;
    R.status = "running"; renderQueue();
    if (isSel(R)) { renderOverview(); updateSolTools(R); }
    try {
      await pathStages(R, ctl.signal);
      const failed = R.view.tracks.filter((tr) => tr.status === "error").length;
      R.status = "done";
      runStatus(R, failed ? failed + " theorem" + (failed > 1 ? "s" : "") + " couldn't be written. Open it in “Steps” and press Try again." : "Done. When you're ready, open “Steps”.", !!failed);
    } catch (e) {
      R.view.planPending = false;
      if (e && e.text) applyPlan(R, e.text, true);
      R.status = "done";
      if (e && e.code === "cancelled") runStatus(R, "Stopped. What finished is kept.");
      else { R.pathDeferred = !theoremCountOf(R); runStatus(R, e && e.code === "bad_plan" ? "The plan came back in an unexpected format. Press “Build the learning path” to try again." : errorCopy(e).replace("press Build my path to try again", "press “Build the learning path” to try again"), true); }
    }
    R.pathBusy = false; R.ctl = null;
    renderQueue();
    if (isSel(R)) { renderProgress(); renderOverview(); updateStepNav(); updateSolTools(R); }
    saveRunSoon(R, true);
  }
  function theoremCountOf(R) { return R && R.view && R.view.plan && R.view.plan.theorems ? R.view.plan.theorems.length : 0; }

  // Start queued problems, at most two at a time.
  function pump() {
    let active = runs.filter((r) => r.status === "running").length;
    for (const r of runs) {
      if (active >= MAX_PARALLEL) break;
      if (r.status === "queued") { active++; runPipeline(r); }
    }
  }
  function stopRun(R) {
    if (!R) return;
    if (R.status === "queued") { R.status = "stopped"; runStatus(R, "Stopped before it started."); renderQueue(); saveRunSoon(R, true); return; }
    if (R.ctl) R.ctl.abort();
  }

