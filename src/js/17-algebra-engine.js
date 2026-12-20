  // ---------- algebra engine: coordinates + SymPy for what AlphaGeometry 2 can't express ----------
  const ALG_HELP = [
    "HELPERS (points are pairs of exact expressions; names may be capital letters):",
    "P(x, y) · vec(a, b) · add(a, v) · scale(v, k) · dot(u, v) · cross(u, v) · dist2(a, b) squared length · dist(a, b) · mid(a, b) · onseg(a, b, t) = a + t(b − a) · foot(p, a, b) · reflect(p, a, b) mirror in line ab · reflect_pt(p, c) · inter(a, b, c, d) lines ab and cd · circumcenter(a, b, c) · orthocenter · centroid · incenter · rot(p, o, c, s) rotate by the angle with cosine c and sine s · rot90(p, o) · rotdeg(p, o, deg) exact for 30°, 45°, 60°… · unit(t) rational point on the unit circle · on_circle(o, r, t) point on the circle with centre o and radius r, rational in t · other_lc(p, q, o) second intersection of line pq with the circle centred o through p · other_cc(o1, o2, p) the other common point of two circles through p · area(a, b, c) signed · area_abs(p1, …, pn) polygon area · cos_angle(a, b, c) cosine of angle abc · angle_deg(a, b, c) · tangent_len2(p, o, r) · sqrt, Rational, pi, sin, cos, tan, atan, Abs, S"
  ].join("\n");
  function algModelPrompt(ctx, feedback) {
    return [
      "You turn a problem into a model that a computer-algebra engine (SymPy) can check exactly: either a coordinate model of a geometry problem (lengths and areas as numbers, trigonometric relations, inequalities, loci — what AlphaGeometry 2's language can't express), or, for an algebraic inequality, the inequality itself in its variables.",
      "",
      "PROBLEM:", ctx.problem,
      "",
      ctx.algFocus ? "FOCUS: AlphaGeometry 2 already handles the other parts. Model only " + ctx.algFocus + ". Build the figure for the whole problem as needed, but the goal is that part's quantity or claim.\n" : "",
      "CHOOSE ONE KIND:",
      "- identity: prove an expression is 0 for every allowed figure (equal lengths, areas, trigonometric relations). The goal is LHS − RHS.",
      "- value: the problem asks for a number (a length, area, ratio, cosine, or an angle in degrees with angle_deg). Give the expression; the engine checks it is the same in every allowed figure and finds its exact form.",
      "- inequality: prove expression ≥ 0 (bigger − smaller, or quantity − claimed minimum). The engine searches for the minimum, the equality case or a counterexample. This is numeric evidence, not a proof.",
      "- locus: a point moves as one parameter changes; the engine finds the curve it traces.",
      "",
      ALG_HELP,
      "",
      "MODELLING RULES:",
      "- Everything the problem leaves free becomes a parameter. Fix position and scale without loss of generality (for example B = P(0, 0), C = P(1, 0)) unless lengths are given; use given numbers exactly (Rational(3, 2), sqrt(3)).",
      "- Build every condition into the construction; there are no separate equations. Prefer constructions that stay rational: on_circle with a parameter instead of angles, other_lc and other_cc instead of solving equations.",
      "- <domain> gives each parameter's sampling range, chosen so every figure is valid (non-degenerate, points on the correct side, acute if required).",
      "- For an algebraic inequality, the parameters are its variables, <model> may be empty, and the goal is bigger − smaller. Express constraints through the domain or a substitution (for a + b + c = 3, use parameters a, b and c = 3 - a - b with a domain that keeps c > 0).",
      "- If the problem fits none of the kinds (3D, counting, existence, solving an equation or finding a solution set), answer <fit>no</fit> and explain in <why>.",
      "",
      "CERTIFICATE (inequalities only; give one whenever you can, because it turns numeric evidence into a PROOF):",
      "<cert_vars>x y z</cert_vars>: 1–4 new variables, all > 0.",
      "<cert_subs>a = y + z; b = z + x; c = x + y</cert_subs>: every parameter the goal uses, written in the new variables, so that the allowed figures are exactly the positive values of the new variables.",
      "The engine substitutes, clears positive denominators and square roots of positive quantities, then checks that every coefficient is ≥ 0, directly or after the Buffalo Way (for each ordering of the variables, put the smallest = t, the next = t + u, …). If so, the inequality is proven.",
      "Good choices: positive variables with no other condition: a = x. Triangle side lengths: Ravi, a = y + z, b = z + x, c = x + y. Square roots in the goal: a = x**2. For triangle problems, model the triangle by its side lengths so the certificate can use them: B = P(0, 0); C = P(a, 0); xA = (a**2 + c**2 - b**2)/(2*a); A = P(xA, sqrt(c**2 - xA**2)).",
      "Optional <cert_expr>: the goal already rewritten in the new variables, if that is simpler; the engine checks it equals the substituted goal.",
      "",
      "EXAMPLE (the median formula):",
      "<fit>yes</fit><plain>Triangle ABC with B and C fixed and A free; M is the midpoint of BC. Prove AM² = (2AB² + 2AC² − BC²)/4.</plain>",
      "<kind>identity</kind><params>p q</params><domain>p: -1..2; q: 0.2..2</domain>",
      "<model>\nB = P(0, 0)\nC = P(1, 0)\nA = P(p, q)\nM = mid(B, C)\n</model>",
      "<goal>dist2(A, M) - (2*dist2(A, B) + 2*dist2(A, C) - dist2(B, C))/4</goal>",
      "<points>A B C M</points><draw>seg A B; seg B C; seg C A; seg A M</draw>",
      "",
      feedback ? "FEEDBACK ON YOUR PREVIOUS MODEL. Fix it:\n" + feedback + "\n" : "",
      "EXAMPLE (an algebraic inequality with a certificate): prove a/(b+c) + b/(c+a) + c/(a+b) ≥ 3/2 for positive a, b, c.",
      "<fit>yes</fit><plain>Nesbitt's inequality for positive a, b, c.</plain><kind>inequality</kind><params>a b c</params><domain>a: 0.05..3; b: 0.05..3; c: 0.05..3</domain><model></model>",
      "<goal>a/(b+c) + b/(c+a) + c/(a+b) - Rational(3, 2)</goal><cert_vars>x y z</cert_vars><cert_subs>a = x; b = y; c = z</cert_subs><points></points><draw></draw>",
      "",
      "OUTPUT only these tags: <fit>, <why> (only if not a fit), <plain>, <kind>, <params>, <domain>, <model>, <goal>, <cert_vars>, <cert_subs> and <cert_expr> (inequalities), <locus_point> and <move> (locus only), <points>, <draw> (seg A B; circle O A; circle3 A B C). Write <plain> in " + ctx.lang + "."
    ].join("\n");
  }
  function parseAlgModel(text) {
    const dom = {};
    tag(text, "domain").split(/[;\n]+/).forEach((part) => {
      const m = part.match(/([A-Za-z_]\w*)\s*:\s*(-?[\d.]+(?:e-?\d+)?)\s*\.\.\s*(-?[\d.]+(?:e-?\d+)?)/);
      if (m) dom[m[1]] = [parseFloat(m[2]), parseFloat(m[3])];
    });
    return {
      fit: !/^\s*no/i.test(tag(text, "fit")), why: tag(text, "why"), plain: tag(text, "plain"),
      kind: (tag(text, "kind").match(/identity|value|inequality|locus/i) || ["identity"])[0].toLowerCase(),
      params: splitNames(tag(text, "params")), domain: dom, model: tag(text, "model"), goal: tag(text, "goal").replace(/\n/g, " ").trim() || "0",
      locus_point: tag(text, "locus_point").trim(), move: tag(text, "move").trim(), points: splitNames(tag(text, "points")), draw: tag(text, "draw"),
      cert: parseCert(text)
    };
  }
  function parseCert(text) {
    const vars = splitNames(tag(text, "cert_vars"));
    if (!vars.length) return null;
    const subs = {};
    tag(text, "cert_subs").split(/[;\n]+/).forEach((part) => {
      const m = part.match(/^\s*([A-Za-z_]\w*)\s*=\s*(.+?)\s*$/);
      if (m) subs[m[1]] = m[2];
    });
    if (!Object.keys(subs).length) return null;
    const c = { vars, subs };
    const ex = tag(text, "cert_expr").replace(/\n/g, " ").trim();
    if (ex) c.expr = ex;
    return c;
  }
  function algFeedback(r) {
    if (r.status === "bad_model" || r.status === "error") return "The engine couldn't run it: " + (r.message || "");
    if (r.status === "false") return "The engine found the claim false in your model at " + JSON.stringify(r.counterexample || r.argmin || {}) + ". The problem says it is true, so the model probably misses a condition or the domain allows invalid figures.";
    if (r.status === "not_constant") return (r.message || "The value changes from figure to figure.") + " The problem implies one value, so the model probably misses a condition.";
    return "";
  }

  async function algebraStage(R, signal) {
    const ctx = R.ctx;
    R.alg = { status: "working" };
    runStage(R, "algebra");
    runStatus(R, looksGeometric(ctx) ? "This problem doesn't fit AlphaGeometry 2, so " + BRAND + " is writing a coordinate model for the algebra engine…" : BRAND + " is writing the inequality for the algebra engine, with a certificate to try…");
    ALG.start();
    if (isSel(R)) renderAlgebraPanel(R);
    let model = null, result = null, feedback = "", certTries = 0, best = null;
    const attempts = R.quick ? 1 : 2;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const res = await sample(algModelPrompt(ctx, feedback), modelOptsFor(R, { effort: "medium", signal, cache: false }));
      model = parseAlgModel(res.text);
      if (!model.fit) { R.alg = { status: "unsupported", message: model.why || "This problem can't be modelled with coordinates." }; finishAlgebra(R); return; }
      if (!model.model && (!model.goal || model.goal === "0" || model.kind === "locus")) { feedback = "The <model> tag was empty."; continue; }
      runStatus(R, "Running the algebra engine in your browser" + (attempt ? " on the corrected model" : "") + "…");
      const job = { params: model.params, domain: model.domain, model: model.model, goal: model.goal, kind: model.kind, points: model.points, locus_point: model.locus_point, move: model.move, seconds: 40 };
      if (model.kind === "inequality" && model.cert) job.cert = model.cert;
      // Two phases: the fast numeric check always comes back; the exact symbolic proof runs separately,
      // so if it is slow it can't take the numeric result down with it.
      const quickRes = await ALG.run(Object.assign({}, job, { phase: "numeric", seconds: 25 }), 60000);
      if (signal.aborted) throw { code: "cancelled" };
      if (quickRes.status === "engine_unavailable" || quickRes.status === "timeout") { result = quickRes; break; }
      result = quickRes;
      if (["numeric", "holds_numerically"].includes(quickRes.status)) {
        runStatus(R, "The numbers agree. The algebra engine is now trying an exact proof…");
        const full = await ALG.run(job, 90000);
        if (signal.aborted) throw { code: "cancelled" };
        if (full.status === "timeout" || full.status === "engine_unavailable") result = Object.assign({}, quickRes, { symbolic_note: "The exact proof took too long, so this is the numeric result." });
        else result = full;
      }
      const fb = algFeedback(result);
      if (fb && attempt < attempts - 1) { feedback = fb; continue; }
      // Holds numerically but no proof yet: one more try at a certificate.
      if (!R.quick && result.status === "holds_numerically" && certTries < 1 && attempt < attempts - 1) {
        certTries++;
        best = { result, model };
        R.alg = Object.assign({}, result, { model, status: result.status });
        if (isSel(R)) renderAlgebraPanel(R);
        runStatus(R, "The inequality holds numerically. " + BRAND + " is trying a different certificate to turn that into a proof…");
        feedback = "The inequality holds in every figure tried (smallest value " + cleanMin(result.min) + " at " + JSON.stringify(result.argmin || {}) + "), but there is no proof yet. " +
          (model.cert ? "Your certificate failed: " + (result.cert_message || result.cert_status || "unknown reason") + ". Try a different substitution (Ravi for triangle sides, squares to remove square roots, or model the figure by side lengths)." : "Give a certificate (<cert_vars>, <cert_subs>) this time.") +
          " Keep the same kind, goal and domain unless they were wrong.";
        continue;
      }
      break;
    }
    if (best && (!result || !["proven", "holds_numerically"].includes(result.status))) { result = best.result; model = best.model; }
    if (!result) { R.alg = { status: "model_failed", message: BRAND + "'s model kept failing: " + feedback, model }; finishAlgebra(R); return; }
    R.alg = Object.assign({}, result, { model });
    finishAlgebra(R);
  }
  function finishAlgebra(R) {
    R.ctx.algText = algSummaryForPrompts(R.alg);
    if (isSel(R)) renderAlgebraPanel(R);
    saveRunSoon(R);
  }
  const cleanMin = (v) => (Math.abs(Number(v)) < 1e-9 ? 0 : Number(Number(v).toPrecision(6)));
  function algSummaryForPrompts(a) {
    if (!a || !a.model || ["engine_unavailable", "timeout", "model_failed", "unsupported", "working", "bad_model", "error"].includes(a.status)) return "";
    const m = a.model;
    const lines = [
      "ALGEBRA ENGINE RESULT (SymPy, run on Claude's coordinate model of the problem):",
      "Model: " + m.plain, "Parameters: " + m.params.join(", ") + "  Construction:\n" + m.model, "Goal (" + m.kind + "): " + m.goal
    ];
    if (a.kind === "identity") lines.push(a.status === "proven" ? "RESULT: PROVEN EXACTLY — the expression simplifies to 0 for every figure. A coordinate/algebraic proof works; you may also give a synthetic proof." : a.status === "numeric" ? "RESULT: zero in " + a.samples + " random figures, but SymPy couldn't simplify it in time." : "RESULT: the model says the claim is false — re-read the problem carefully.");
    if (a.kind === "value") lines.push(a.status === "proven" ? "RESULT: VALUE CERTIFIED EXACTLY = " + a.value_exact + " (LaTeX). Your final answer must equal this." : a.status === "numeric" ? "RESULT: value ≈ " + a.value_float + " (likely " + a.value_exact + "), constant in every figure tried; exact simplification didn't finish." : "RESULT: " + (a.message || "the value is not constant in the model."));
    if (a.kind === "inequality" && a.status === "proven") lines.push("RESULT: PROVEN by a certificate. Substituting " + Object.entries(a.cert_subs || {}).map(([k, v]) => k + " = " + v).join(", ") + " (all of " + (a.cert_vars || []).join(", ") + " > 0)" + (a.cert_multiplier ? " and multiplying by the positive factor " + a.cert_multiplier : "") + ", the numerator " + (a.cert_method === "buffalo_way" ? "has only non-negative coefficients after the Buffalo Way substitution for every ordering of the variables" : "has only non-negative coefficients") + ". " + (a.equality ? "Equality case: " + JSON.stringify(a.argmin) + ". " : "") + "Write a proof the student can follow; this substitution is a valid route (SOS, AM–GM or Schur may give a nicer write-up).");
    if (a.kind === "inequality" && a.cert_status && a.status !== "proven") lines.push("Certificate attempt: " + a.cert_status + (a.cert_message ? " (" + a.cert_message + ")" : "") + ".");
    if (a.kind === "inequality" && a.status !== "proven") lines.push(a.status === "holds_numerically" ? "RESULT: holds in " + a.samples + " random figures plus a local search (numeric evidence, not a proof). Smallest value " + cleanMin(a.min) + " at " + JSON.stringify(a.argmin) + (a.equality ? " — this is the EQUALITY CASE; aim the proof at it." : ".") : "RESULT: counterexample found at " + JSON.stringify(a.argmin) + " — check the problem's conditions.");
    if (a.kind === "locus" && a.status === "locus") lines.push("RESULT: the moving point traces a " + a.curve + (a.center ? " with centre (" + a.center.map((x) => x.toFixed(4)).join(", ") + ") and radius " + a.radius.toFixed(4) : "") + " in the model's coordinates (" + a.equation + ")" + (a.exact_equation ? "; exact implicit equation (X, Y = its coordinates, found by elimination and checked by substitution; the point covers only the part reached for the parameter's range): " + a.exact_equation : "") + ". Describe it in the problem's terms and prove it.");
    return lines.join("\n");
  }

  function renderAlgebraPanel(R) {
    const a = R && R.alg;
    el.algPanel.hidden = !a;
    if (!a) return;
    const badge = el.algPanel.querySelector(".alg-status");
    const body = el.algBody;
    body.innerHTML = "";
    const words = {
      working: ["", "Working…"], proven: ["ok", a.kind === "value" ? "Value certified" : a.kind === "inequality" ? "Proved by certificate" : "Proved exactly"], numeric: ["fixed", "Numerically confirmed"],
      holds_numerically: ["fixed", a.equality ? "Holds · equality case found" : "Holds numerically"], false: ["bad", "Counterexample found"],
      not_constant: ["bad", "Not constant"], locus: ["ok", "Locus found"], unsupported: ["", "Not a fit"], model_failed: ["bad", "Couldn't model"],
      engine_unavailable: ["bad", "Engine unavailable"], timeout: ["bad", "Timed out"], bad_model: ["bad", "Couldn't model"], error: ["bad", "Error"]
    }[a.status] || ["", a.status];
    badge.className = "badge alg-status " + words[0];
    badge.textContent = words[1];
    const say = (md) => { const d = document.createElement("div"); d.className = "md"; setMD(d, md); body.appendChild(d); };
    if (a.status === "working") { say(BRAND + " is writing a coordinate model, then SymPy checks it here in your browser."); return; }
    if (["unsupported", "model_failed", "engine_unavailable", "timeout", "bad_model", "error"].includes(a.status)) { say((a.message || "") + " The problem was still solved and checked as usual."); return; }
    if (a.coords && Object.keys(a.coords).length) body.appendChild(drawFigure({ coords: a.coords, form: { draw: a.model.draw }, aux: [], trace: a.trace }, a.kind === "locus" ? "The moving point's path is drawn in colour." : a.kind === "inequality" ? "Figure at the smallest value found." : "One of the figures the engine checked."));
    if (a.model.plain) say("**Model:** " + a.model.plain);
    if (a.kind === "identity") say(a.status === "proven" ? "SymPy simplified the expression to exactly 0 for every value of the parameters, so the statement holds for **every** figure." : a.status === "numeric" ? "The statement held in all " + a.samples + " random figures, but SymPy couldn't finish the exact simplification in time." : "The model gives a counterexample, so the translation probably misses a condition.");
    if (a.kind === "value") say(a.status === "proven" ? "The value is the same in every figure and equals exactly $" + a.value_exact + "$ (≈ " + Number(a.value_float).toPrecision(10) + "). SymPy confirmed it symbolically." : a.status === "numeric" ? "The value is ≈ " + Number(a.value_float).toPrecision(10) + " in every figure tried, most likely $" + a.value_exact + "$; the exact check didn't finish." : a.message || "");
    if (a.kind === "inequality" && a.status === "proven") say("**Proved.** After substituting " + Object.entries(a.cert_subs || {}).map(([k, v]) => "$" + k + " = " + v.replace(/\*\*/g, "^").replace(/\*/g, "") + "$").join(", ") + " with " + (a.cert_vars || []).join(", ") + " > 0" + (a.cert_multiplier ? " and multiplying by the positive factor $" + a.cert_multiplier + "$" : "") + ", the numerator has only non-negative coefficients" + (a.cert_method === "buffalo_way" ? " once the variables are ordered (the Buffalo Way, checked for all " + (a.cert_orderings || "") + " orderings)" : "") + ", so it can't be negative." + (a.equality ? (a.coords && Object.keys(a.coords).length ? " Equality holds at the figure shown." : " Equality holds at " + Object.entries(a.argmin || {}).map(([k, v]) => k + " ≈ " + cleanMin(v)).join(", ") + ".") : "") + (a.cert_cover ? " The substitution covered all " + a.cert_cover.samples + " sampled figures." : ""));
    if (a.kind === "inequality" && a.status !== "proven" && a.cert_status) say("_Certificate: " + (a.cert_message || a.cert_status) + "._");
    if (a.kind === "inequality" && a.status !== "proven") say(a.status === "holds_numerically" ? "No counterexample in " + a.samples + " random figures plus a local search. The smallest value found is " + cleanMin(a.min) + (a.equality ? ", so **equality holds** at the figure shown: that is the case the proof has to reach." : ".") + " This is numeric evidence, not a proof." : "The engine found a figure where the inequality fails (shown). Either the problem has a condition the model missed, or the claim is false.");
    if (a.kind === "locus" && a.status === "locus") say("The moving point traces a **" + a.curve + "**" + (a.center ? " with centre (" + a.center.map((x) => Number(x).toFixed(4)).join(", ") + ") and radius " + Number(a.radius).toFixed(4) : "") + " in the model's coordinates.");
    const det = document.createElement("details");
    det.className = "fold";
    det.innerHTML = '<summary>Model the engine checked</summary><pre class="geo-pre"></pre>';
    det.querySelector("pre").textContent = "Parameters: " + (a.model.params.join(", ") || "none") + "\n" + a.model.model + "\nGoal (" + a.model.kind + "): " + a.model.goal;
    body.appendChild(det);
  }

