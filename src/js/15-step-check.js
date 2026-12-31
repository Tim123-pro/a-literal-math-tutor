  // ---------- step-by-step verification, the way Lean checks a chain of `have` steps ----------
  // Claude (light model) breaks the written solution into its claims; each claim goes to the engine that can
  // check it: geometry claims are tested in the solution's own figure AND in random figures built by the same
  // construction (a claim true only in one drawing is caught), algebra claims go to the solver (exact proof or
  // counterexample). Failed steps are repaired locally: Claude rewrites only those steps, then they are checked
  // again. The results are evidence for the final check, and decide how much that check costs.
  const GEO_PRED_ARGS = { coll: 3, para: 4, perp: 4, cong: 4, cyclic: 4, eqangle: 6, eqratio: 8, eqprod: 8, midp: 3, between: 3, tangent: 4, circtangent: 6, oncircle: 3 };
  function geoResidual(pred, X) {
    const t = String(pred).trim().split(/\s+/), k = t[0];
    const P = t.slice(1).map((n) => X[n]);
    if (!GEO_PRED_ARGS[k] || P.length < GEO_PRED_ARGS[k] || P.some((p) => !p)) return NaN;
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], len = (v) => Math.hypot(v[0], v[1]);
    const cr = (u, v) => u[0] * v[1] - u[1] * v[0], dt = (u, v) => u[0] * v[0] + u[1] * v[1];
    const d = (a, b) => len(sub(a, b));
    const ang = (a, b, c) => { const u = sub(a, b), v = sub(c, b); return Math.atan2(Math.abs(cr(u, v)), dt(u, v)); };
    const circ = (a, b, c) => { try { const o = FIG_HELPERS.circumcenter(a, b, c); return [o, d(o, a)]; } catch (e) { return null; } };
    const [a, b, c, e, f, g, h, i] = P;
    switch (k) {
      case "coll": case "between": {
        const r = Math.abs(cr(sub(b, a), sub(c, a))) / (d(a, b) * d(a, c) || 1);
        if (k === "coll") return r;
        return r + (dt(sub(a, b), sub(c, b)) > 0 ? 1 : 0);      // b strictly between a and c
      }
      case "para": return Math.abs(cr(sub(b, a), sub(e, c))) / (d(a, b) * d(c, e) || 1);
      case "perp": return Math.abs(dt(sub(b, a), sub(e, c))) / (d(a, b) * d(c, e) || 1);
      case "cong": return Math.abs(d(a, b) - d(c, e)) / Math.max(d(a, b), d(c, e), 1e-12);
      case "oncircle": return Math.abs(d(a, b) - d(a, c)) / Math.max(d(a, b), d(a, c), 1e-12);
      case "midp": return d(a, FIG_HELPERS.mid(b, c)) / (d(b, c) || 1);
      case "cyclic": { const C0 = circ(a, b, c); if (!C0) return NaN; return Math.abs(d(C0[0], e) - C0[1]) / C0[1]; }
      case "eqangle": return Math.abs(ang(a, b, c) - ang(e, f, g)) / Math.PI;
      case "eqratio": { const x = d(a, b) * d(h, i), y = d(c, e) * d(f, g); return Math.abs(x - y) / Math.max(x + y, 1e-12); }
      case "eqprod": { const x = d(a, b) * d(c, e), y = d(f, g) * d(h, i); return Math.abs(x - y) / Math.max(x + y, 1e-12); }
      case "tangent": { // circle centre a through b, tangent to line c e
        const r = d(a, b), u = sub(e, c), dist = Math.abs(cr(u, sub(a, c))) / (len(u) || 1); return Math.abs(dist - r) / (r || 1);
      }
      case "circtangent": { // circle (a b c) tangent to circle (e f g)
        const C1 = circ(a, b, c), C2 = circ(e, f, g); if (!C1 || !C2) return NaN;
        const dd = d(C1[0], C2[0]); return Math.min(Math.abs(dd - (C1[1] + C2[1])), Math.abs(dd - Math.abs(C1[1] - C2[1]))) / Math.max(C1[1], C2[1]);
      }
    }
    return NaN;
  }
  // random figures from the same construction: free points move a little, everything else is rebuilt
  function figureSamples(defs, n) {
    const base = {};
    try { defs.forEach((dd) => { base[dd.name] = FIG_HELPERS[dd.fn](...dd.args.map((a) => (typeof a === "number" ? a : base[a]))); }); } catch (e) { return []; }
    const xs = Object.values(base).map((p) => p[0]), ys = Object.values(base).map((p) => p[1]);
    const scale = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1e-9);
    let seed = 12345;
    const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 * 2 - 1; };
    const out = [];
    for (let tries = 0; tries < n * 4 && out.length < n; tries++) {
      const X = {};
      try {
        defs.forEach((dd) => {
          let args = dd.args.slice();
          if ((dd.fn === "P" || dd.fn === "Pt") && typeof args[0] === "number" && typeof args[1] === "number") args = [args[0] + 0.06 * scale * rnd(), args[1] + 0.06 * scale * rnd()];
          else if (/^(polar|OnCircle|on_circle|unit)$/.test(dd.fn) && typeof args[args.length - 1] === "number") args[args.length - 1] += (dd.fn === "polar" || dd.fn === "OnCircle" ? 6 : 0.05) * rnd();
          const v = FIG_HELPERS[dd.fn](...args.map((a) => (typeof a === "number" ? a : X[a])));
          if (!v || !isFinite(v[0]) || !isFinite(v[1])) throw new Error("bad");
          X[dd.name] = v;
        });
      } catch (e) { continue; }
      // skip degenerate figures (two points on top of each other that were apart before)
      const names = Object.keys(X);
      let bad = false;
      for (let p = 0; p < names.length && !bad; p++) for (let q = p + 1; q < names.length; q++) {
        const d0 = Math.hypot(base[names[p]][0] - base[names[q]][0], base[names[p]][1] - base[names[q]][1]);
        const d1 = Math.hypot(X[names[p]][0] - X[names[q]][0], X[names[p]][1] - X[names[q]][1]);
        if (d0 > 1e-6 * scale && d1 < 1e-6 * scale) { bad = true; break; }
      }
      if (!bad) out.push(X);
    }
    return out;
  }
  function checkGeoStep(pred, fig) {
    const k = String(pred).trim().split(/\s+/)[0];
    const r0 = geoResidual(pred, fig.coords);
    if (!isFinite(r0)) return { status: "unchecked", note: "the claim uses a point or a form the figure doesn't have" };
    if (r0 > 1e-5) return { status: "false", note: "false in the solution's own figure (off by " + r0.toExponential(1) + ")" };
    const samples = fig.samples || [];
    if (k === "between") {
      let keep = 0, flip = 0;
      samples.forEach((X) => { const r = geoResidual(pred, X); if (!isFinite(r)) return; if (r < 1e-6) keep++; else flip++; });
      if (flip) return { status: "config", note: "the order of the points changes in " + flip + " of " + (keep + flip) + " nearby figures with the same givens: the solution must justify this order (or split into cases)" };
      if (keep >= 3) return { status: "general", note: "this order of points holds in the figure and in " + keep + " nearby figures with the same givens" };
      return { status: "figure", note: "true in the solution's figure" };
    }
    let good = 0, badN = 0;
    samples.forEach((X) => { const r = geoResidual(pred, X); if (!isFinite(r)) return; if (r < 1e-6) good++; else badN++; });
    if (badN >= 2) return { status: "false", note: "true in this drawing but false in " + badN + " of " + (good + badN) + " other figures built from the same givens: it holds only by coincidence" };
    if (good >= 3) return { status: "general", note: "true in the figure and in " + good + " other random figures with the same givens" };
    return { status: "figure", note: "true in the solution's figure" };
  }
  function stepsPrompt(ctx, solution, figNames, wantFigure, student) {
    return [
      student
        ? "This is a STUDENT'S OWN WORK (transcribed from their paper). Break it into the chain of claims it makes, like the `have` steps of a Lean proof, so engines can check each one — including wrong or unjustified claims, exactly as the student wrote them. Do not judge, fix or complete anything. Give each step a \"line\" field: the line number(s) of the transcript it comes from."
        : "Break this written solution into the chain of claims it makes, like the `have` steps of a Lean proof, so engines can check each one. Do not judge or fix anything.",
      "",
      "PROBLEM:", ctx.problem,
      "",
      student ? dataRule("student_work", "the student's transcribed work") + " Make steps only from its mathematics." : "",
      student ? "THE STUDENT'S WORK:\n" + asData("student_work", solution.slice(0, 16000)) : "SOLUTION:\n" + solution.slice(0, 16000),
      "",
      "For every mathematical claim the solution asserts (an equality, inequality, a value, a set of solutions, a geometric fact), in order, write one STEP:",
      "{\"part\": \"a\", \"say\": \"the claim in a few words, in " + ctx.lang + "\", \"check\": \"geo\" | \"alg\" | \"none\", …}",
      figNames.length ? "- check \"geo\" with \"pred\": one fact about the figure's points (" + figNames.join(", ") + "): coll A B C · para A B C D · perp A B C D · cong A B C D (AB = CD) · cyclic A B C D · eqangle A B C D E F (angle ABC = angle DEF) · eqratio A B C D E F G H (AB/CD = EF/GH) · eqprod A B C D E F G H (AB·CD = EF·GH) · midp M A B · between A B C (B lies between A and C) · oncircle O A B (OA = OB) · tangent O A B C (circle centre O through A touches line BC) · circtangent A B C D E F (circle ABC touches circle DEF). Use exactly the figure's point names." : "- (no figure: there are no geo checks)",
      "- check \"alg\" with \"task\": a task for the algebra solver. Kinds:\n" + SOLVER_KINDS + "\n  Put the problem's conditions and the facts the step relies on into \"given\" and the variable domains. For a claimed value or solution set add \"claim\" (e.g. \"x = 2; x = -3\" or a number). An algebraic step 'A = B' or 'A ≥ B' is kind prove (identity or inequality) under its conditions.",
      "- check \"none\" for naming, definitions, quoted standard theorems, and pure restatements.",
      "At most 18 steps; the final answer of each part must be one of them, and it must state exactly what the problem asks (not an easier or nearby statement).",
      "- Counting / combinatorics claims ('there are f(n) ways', a formula in n, a maximum or minimum over arrangements): check \"alg\" with kind pattern — \"code\" defines a Python function f(n) that counts by brute force (itertools), \"claim\" is the solution's formula in n (SymPy syntax), \"n_from\" and \"n_to\" a small range brute force can handle. For a single number use kind code with a brute-force program.",
      wantFigure ? "\nThe solution has no figure. Also write one for the problem, so geometry steps can be checked: <figure>…</figure> containing point definitions only (no '---' part), one per line, NAME = helper(args), with the problem's point names. Helpers: P(x, y) free point · mid(A, B) · onseg(A, B, t) · foot(P, A, B) · inter(A, B, C, D) · circumcenter(A, B, C) · orthocenter(A, B, C) · centroid(A, B, C) · incenter(A, B, C) · reflect(P, A, B) · reflect_pt(P, C) · rotdeg(P, O, deg) · polar(O, r, deg) · other_lc(P, Q, O) second meet of line PQ with circle centre O through P · line_circle(P, Q, O, A, k) · other_cc(O1, O2, P) · tangent_pt(P, O, A, k). Free points with P(x, y) in general position matching the statement (acute triangle, AB < AC, … when stated); every other point constructed from them. Then use these names in the geo checks." : "",
      "",
      "OUTPUT only: <steps>[ JSON array ]</steps>" + (wantFigure ? " then <figure>…</figure>" : "")
    ].join("\n");
  }
  function parseSteps(text) {
    const raw = tag(text, "steps") || "";
    try { const a = JSON.parse(raw.replace(/^```(?:json)?|```$/g, "").trim()); return Array.isArray(a) ? a.slice(0, 18) : null; } catch (e) { return null; }
  }
  function solutionFigure(solution) {
    const m = String(solution || "").match(/```\s*(?:figure|hinhve)[^\n]*\n([\s\S]*?)```/i);
    if (!m) return null;
    const f = parseFigureSpec(m[1]);
    if (Object.keys(f.coords).length < 3) return null;
    return { coords: f.coords, defs: f.errors.length ? null : f.defs, samples: f.errors.length ? [] : figureSamples(f.defs, 8) };
  }
  async function checkSteps(R, solution, signal) {
    R.ctx.stepsText = "";
    runStatus(R, "Checking the solution step by step, the way a proof assistant checks each line…");
    const steps = await stepCheckCore(R, solution, signal, solution, false);
    if (!steps) return null;
    R.steps = { steps, at: Date.now() };
    R.ctx.stepsText = stepsSummary(R.steps);
    if (typeof FactCache !== "undefined") R.ctx.provenFacts = FactCache.relevantBlock(R, 600);
    if (isSel(R)) renderStepsPanel(R);
    saveRunSoon(R);
    return R.steps;
  }
  // ---------- a student's long paper: one step check per group of questions, in parallel (2.15.0) ----------
  // One breakdown call used to take the first 16,000 characters and at most 18 steps, so the later questions of a
  // long test got no engine check. A paper longer than STEP_PARTS.minChars is cut at its question headings
  // ("Câu 2", "Bài 3", "Question 4", "2.", …) into pieces of at most STEP_PARTS.maxChars and maxQuestions questions
  // (the breakdown gives at most 18 steps per call), each checked on its own,
  // STEP_PARTS.parallel at a time; the line numbers (L12: …) stay those of the whole transcript.
  const STEP_PARTS = { minChars: 9000, maxChars: 12000, maxQuestions: 4, parallel: 2 };
  const Q_HEAD = /^(?:L\d+:\s*)?[\s*#>_-]*(?:(?:câu|bài|question|problem|exercise|phần|part)\s*\d+|\d+\s*[.)]\s)/i;
  function splitStudentWork(text, maxChars, maxQ) {
    maxQ = maxQ || 1e9;
    const lines = String(text || "").split("\n");
    const groups = [];
    let cur = [];
    lines.forEach((l) => {
      if (Q_HEAD.test(l) && cur.some((x) => x.trim())) { groups.push(cur.join("\n")); cur = []; }
      cur.push(l);
    });
    if (cur.length) groups.push(cur.join("\n"));
    const pieces = [];
    let acc = "", nq = 0;
    groups.forEach((g) => {
      if (acc && (acc.length + g.length + 1 > maxChars || nq >= maxQ)) { pieces.push(acc); acc = g; nq = 1; }
      else { acc = acc ? acc + "\n" + g : g; nq++; }
    });
    if (acc) pieces.push(acc);
    return pieces;
  }
  async function stepCheckStudent(R, text, signal, figSource, ask) {
    const t = String(text || "");
    const pieces = splitStudentWork(t, STEP_PARTS.maxChars, STEP_PARTS.maxQuestions);
    if (t.length <= STEP_PARTS.minChars && pieces.length <= 1) return stepCheckCore(R, t, signal, figSource, true, ask);
    if (pieces.length < 2) return stepCheckCore(R, t, signal, figSource, true, ask);
    const out = new Array(pieces.length);
    let next = 0;
    const worker = async () => {
      while (next < pieces.length) {
        const i = next++;
        const head = "[" + (isVi(R) ? "Phần " + (i + 1) + "/" + pieces.length + " của bài làm; các phần khác được kiểm riêng" : "Piece " + (i + 1) + " of " + pieces.length + " of the work; the other pieces are checked separately") + "]\n";
        out[i] = await stepCheckCore(R, head + pieces[i], signal, figSource, true, ask);
      }
    };
    await Promise.all(Array.from({ length: Math.min(STEP_PARTS.parallel, pieces.length) }, worker));
    const all = out.filter(Array.isArray).flat();
    return all.length ? all : null;
  }
  // the engine check itself, for the solution or for a student's own work (figure: the solution's, by name)
  // ask: optional stand-in for sample() (Deep thinking mode passes one that counts its calls)
  async function stepCheckCore(R, solution, signal, figSource, student, ask) {
    const ctx = R.ctx;
    let fig = solutionFigure(figSource || solution);
    const wantFigure = !fig && looksGeometric(ctx);
    let steps;
    try {
      const res = await (ask || sample)(stepsPrompt(ctx, solution, fig ? Object.keys(fig.coords) : [], wantFigure, student), lightOptsFor(R, Object.assign({ effort: "medium", signal, cache: false }, !wantFigure ? { schema: SCHEMAS.steps } : {})));
      steps = parseSteps(res.text);
      if (wantFigure) {
        const fx = tag(res.text, "figure");
        if (fx) { fig = solutionFigure("```figure\n" + fx.replace(/^\s*-{3,}[\s\S]*$/m, "") + "\n```"); if (fig) fig.own = true; }
      }
    } catch (e) {
      if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e;
      return null;
    }
    if (!steps || !steps.length) return null;
    steps.forEach((st) => {
      if (st.check === "geo" && st.pred) {
        Object.assign(st, fig ? checkGeoStep(st.pred, fig) : { status: "unchecked", note: "no figure to check it in" });
        if (fig && fig.own && st.note) st.note += " (in the figure written for the check)";
      }
      else if (st.check !== "alg") Object.assign(st, { status: "skip" });
    });
    const algSteps = steps.filter((st) => st.check === "alg" && st.task && typeof st.task === "object");
    steps.filter((st) => st.check === "alg" && !(st.task && typeof st.task === "object")).forEach((st) => Object.assign(st, { status: "unchecked", note: "no task" }));
    if (algSteps.length) {
      runStatus(R, "The algebra solver is checking " + algSteps.length + " algebraic step" + (algSteps.length > 1 ? "s" : "") + "…");
      const out = await ALG.run({ mode: "solve", tasks: algSteps.map((st, i) => Object.assign({ id: "s" + i, step: true }, st.task, stepEquality(R, st))), seconds: Math.min(40, 6 + 3 * algSteps.length) }, 90000);
      if (signal.aborted) throw { code: "cancelled" };
      algSteps.forEach((st, i) => applyStepResult(st, (out && out.results && out.results[i]) || { status: out.status || "error", message: out.message }));
    }
    try { if (student && !R.gw && typeof Mistakes !== "undefined" && Mistakes) Mistakes.ingestSteps(steps, "step_check"); } catch (e) {}
    return steps;
  }
  // the problem's own equality case (from the solver stage), for an inequality step of the same part: the engine then
  // reports a step that is true but not an equality there (it loses, so a chain through it can't reach a tight target)
  function stepEquality(R, st) {
    const t = st.task || {};
    if (String(t.kind || "").toLowerCase() !== "prove" || !/[<>]/.test(String(t.goal || ""))) return {};
    const S = R.solver;
    if (!S || !S.results) return {};
    const hits = S.results.map((r, i) => ({ r, t: S.tasks[i] || {} })).filter(({ r, t: mt }) => mt.kind === "prove" && r && r.equality && r.argmin && ["proven", "holds_numerically"].includes(r.status));
    const same = hits.filter(({ t: mt }) => (mt.part || "") === (st.part || ""));
    const h = same.length === 1 ? same[0] : hits.length === 1 ? hits[0] : null;
    if (!h) return {};
    return { equality_at: h.r.argmin, equality_ray: !!(h.r.tightness && h.r.tightness.homogeneous) };
  }
  // one algebra step's engine result → its status (proven, numeric, false, unchecked) and note
  function applyStepResult(st, r) {
    const lv = solverLevel(r);
    const cc = r.claim_check;
    const claimBad = cc && (cc.invalid && cc.invalid.length || cc.matches === false || cc.count_matches === false);
    st.engine = { status: r.status, answer: r.answer_latex, evidence: r.evidence || "", claim: cc || null };
    const inv = cc && cc.invalid && cc.invalid.length ? cc.invalid.map((o) => Object.entries(o).map(([k2, v2]) => "$" + k2 + " = " + v2 + "$").join(", ")).join("; ") : "";
    if (r.status === "false" || claimBad) Object.assign(st, { status: "false", note: r.status === "false" ? (r.evidence || "counterexample found") : "the engine's answer is $" + (r.answer_latex || "?") + "$" + (inv ? "; these claimed values fail: " + inv : "") + (cc && cc.count_matches === false ? "; the number of solutions differs" : "") });
    else if (lv === "EXACT" || lv.startsWith("EXACT") || lv === "COMPUTED") Object.assign(st, { status: "proven", note: r.evidence || (r.certificate ? "certificate: " + r.certificate : "checked exactly") });
    else if (lv === "NUMERIC EVIDENCE ONLY" || lv.startsWith("VERIFIED ON SMALL") || lv.startsWith("PATTERN")) Object.assign(st, { status: "numeric", note: r.evidence || "holds in every numeric test" });
    else Object.assign(st, { status: "unchecked", note: r.message || "the solver couldn't settle it" });
    if (r.lossy && st.status !== "false") {
      st.lossy = r.lossy;
      const ln = (r.notes || []).find((x) => /^true, but it is not an equality/.test(x));
      if (ln) st.note = (st.note ? st.note + "; " : "") + ln;
    }
  }
  const STEP_WORDS = { config: "DEPENDS ON THE CONFIGURATION (needs a justification or a case split)", proven: "PROVED (exact)", general: "TRUE IN GENERAL (own figure + random figures)", numeric: "NUMERICALLY TRUE", figure: "TRUE IN THE FIGURE", false: "FALSE", unchecked: "NOT CHECKED", skip: "" };
  function stepsSummary(S) {
    if (!S || !S.steps) return "";
    const rows = S.steps.filter((st) => st.status && st.status !== "skip");
    if (!rows.length) return "";
    return ["STEP-BY-STEP ENGINE CHECK OF THE SOLUTION (each claim checked separately; FALSE means a counterexample or a failure in an exact figure; a geometry claim true in the drawing but false in other figures with the same givens holds only by coincidence):"]
      .concat(rows.map((st) => "- " + (st.part ? "[" + st.part + "] " : "") + (st.say || st.pred || "") + (st.pred ? " (" + st.pred + ")" : "") + ": " + STEP_WORDS[st.status] + (st.note ? " — " + st.note : ""))).join("\n");
  }
  function stepsBad(R) { return R.steps && R.steps.steps ? R.steps.steps.filter((st) => st.status === "false" || st.status === "config") : []; }
  function stepsAllGood(R) {
    const s = R.steps && R.steps.steps ? R.steps.steps.filter((st) => st.status !== "skip") : [];
    return s.length >= 2 && s.every((st) => ["proven", "general", "numeric"].includes(st.status));
  }
  // Vietnamese for the notes under each checked step. Notes come from the geometry step check (JS) and from
  // solver.py (evidence, certificate messages, errors); LaTeX inside them is left alone. Longer patterns first.
  const VI_CERT = { positive_coefficients: "mọi hệ số đều không âm", sturm: "đếm Sturm (một biến)", sos: "tổng bình phương (SOS)", buffalo_way: "Buffalo Way", buffalo_amgm: "Buffalo Way + AM-GM có trọng số (hệ số hữu tỉ chính xác)", lemma_chain: "chuỗi bất đẳng thức có tên (AM-GM, Cauchy–Schwarz, Hölder, …)", theorem_chain: "chuỗi định lý (KB)", proof_bank: "lời giải đã lưu, vừa được kiểm lại", sos_radical: "SOS cho bất đẳng thức chứa căn", radical_isolation: "cô lập một căn thức", termwise: "chặn từng hạng tử (tiếp tuyến / cát tuyến)", power_weights: "chặn từng hạng tử theo tỉ lệ lũy thừa", difference_substitution: "thế hiệu liên tiếp (chia trường hợp theo thứ tự)", bernstein: "dạng Bernstein chia nhỏ khoảng", strict_margin: "bất đẳng thức chặt (trừ đi một lượng dương vẫn không âm)" };
  const VI_NOTES = [
    // geometry step check
    [/ \(in the figure written for the check\)/, " (trên hình dựng riêng để kiểm)"],
    [/true in the figure and in (\d+) other random figures with the same givens/, "đúng trên hình và trên $1 hình ngẫu nhiên khác dựng theo cùng giả thiết"],
    [/false in the solution's own figure \(off by ([^)]*)\)/, "sai ngay trên hình của lời giải (lệch $1)"],
    [/true in this drawing but false in (\d+) of (\d+) other figures built from the same givens: it holds only by coincidence/, "đúng trên hình này nhưng sai trên $1/$2 hình khác cùng giả thiết: chỉ đúng do tình cờ"],
    [/true in the figure \(an order of points; it depends on the figure's shape\)/, "đúng trên hình (thứ tự điểm, phụ thuộc hình dạng)"],
    [/the order of the points changes in (\d+) of (\d+) nearby figures with the same givens: the solution must justify this order \(or split into cases\)/, "thứ tự các điểm thay đổi trên $1/$2 hình gần đó cùng giả thiết: lời giải cần lý giải thứ tự này (hoặc chia trường hợp)"],
    [/this order of points holds in the figure and in (\d+) nearby figures with the same givens/, "thứ tự điểm này đúng trên hình và trên $1 hình gần đó cùng giả thiết"],
    [/true in the solution's figure/, "đúng trên hình của lời giải"],
    [/the figure written for the check/, "hình dựng riêng để kiểm"],
    [/the claim uses a point or a form the figure doesn't have/, "khẳng định dùng điểm hoặc dạng mà hình không có"],
    [/no figure to check it in/, "không có hình để kiểm"],
    // algebra step check (JS)
    [/the engine's answer is/, "đáp án của máy là"], [/these claimed values fail:/, "các giá trị khẳng định không thỏa:"],
    [/the number of solutions differs/, "số nghiệm khác với lời giải"],
    [/^counterexample found$/, "có phản ví dụ"], [/^checked exactly$/, "đã kiểm chính xác"],
    [/holds in every numeric test/, "đúng ở mọi phép thử số"], [/the solver couldn't settle it/, "bộ giải chưa kết luận được"],
    [/^no task$/, "bước này không có bài toán cho bộ giải"],
    [/^certificate: (\w+)$/, (m, c) => "chứng chỉ: " + (VI_CERT[c] || c)],
    // solver.py: inequality certificates
    [/an SOS proof found by the engine \(Lagrange form, SOS criteria, local bounds, Buffalo Way \+ AM-GM\), every identity and polynomial checked exactly/, "máy tìm được chứng minh SOS (dạng Lagrange, tiêu chuẩn SOS, các đánh giá cục bộ, Buffalo Way + AM-GM), mọi đẳng thức và đa thức đều đã kiểm chính xác"],
    [/a stored proof of this statement, re-checked now \(proof bank: (\d+) certificates re-checked in ([\d.]+) s\)/, "có lời giải đã lưu cho mệnh đề này, vừa kiểm lại ($1 chứng chỉ, $2 s)"],
    [/after clearing positive denominators every coefficient is non-negative/, "sau khi khử các mẫu dương, mọi hệ số đều không âm"],
    [/one variable: the numerator has no real root of odd multiplicity in the domain \(Sturm count\) and is positive at a test point/, "một biến: tử số không có nghiệm thực bội lẻ trong miền (đếm Sturm) và dương tại một điểm thử"],
    [/sum of squares \(SOS\), checked exactly: after clearing positive denominators the numerator P satisfies/, "tổng bình phương (SOS), đã kiểm chính xác: sau khi khử các mẫu dương, tử số P thỏa"],
    [/\$, with (?=\S+ = \S+\^2)/, "$, với "],
    [/Buffalo Way: for every ordering of the variables, writing each as the smaller plus a non-negative gap gives only non-negative coefficients/, "Buffalo Way: với mọi thứ tự của các biến, viết mỗi biến bằng biến nhỏ hơn cộng một khoảng không âm thì mọi hệ số đều không âm"],
    [/using (.+?) = (.+?) to make the inequality homogeneous, the Buffalo Way \(each variable = the smaller one \+ a non-negative gap, for every ordering\) gives only non-negative coefficients/, "dùng $1 = $2 để thuần nhất hóa bất đẳng thức, Buffalo Way (mỗi biến = biến nhỏ hơn + một khoảng không âm, với mọi thứ tự) cho mọi hệ số đều không âm"],
    [/using (.+?) = (.+?) to make the inequality homogeneous, every coefficient is non-negative/, "dùng $1 = $2 để thuần nhất hóa bất đẳng thức, mọi hệ số đều không âm"],
    [/substituting (.+?) \(allowed because the product is (.+?)\), the Buffalo Way gives only non-negative coefficients/, "đặt $1 (được vì tích bằng $2), Buffalo Way cho mọi hệ số đều không âm"],
    [/substituting (.+?), every coefficient is non-negative/, "đặt $1, mọi hệ số đều không âm"],
    [/successive difference substitution: /, "thế hiệu liên tiếp: "], [/Bernstein form with subdivision: /, "dạng Bernstein chia nhỏ khoảng: "],
    [/(\d+) cases, in each of them all coefficients are non-negative/, "$1 trường hợp, ở mỗi trường hợp mọi hệ số đều không âm"],
    [/all coefficients are non-negative; exact/, "mọi hệ số đều không âm; exact"], [/; exact, and the certificate was checked again/, "; tính chính xác, chứng chỉ đã được kiểm lại"],
    [/termwise bounds by a share of a power sum, every step checked exactly/, "chặn từng hạng tử theo tỉ lệ lũy thừa, mọi bước đã kiểm chính xác"],
    [/termwise bounds \(tangent \/ secant line trick\), every step checked exactly/, "chặn từng hạng tử (tiếp tuyến / cát tuyến), mọi bước đã kiểm chính xác"],
    [/one radical isolated, every step checked exactly/, "cô lập một căn thức, mọi bước đã kiểm chính xác"],
    [/after clearing denominators the difference stays >= 0 when (.+) > 0 is subtracted from it \((.+), exact\), so it is > 0/, "sau khi khử mẫu, hiệu trừ đi $1 > 0 vẫn không âm ($2, chính xác), nên hiệu > 0"],
    [/the strict inequality fails at (.+): both sides are equal there \(exact point\)/, "bất đẳng thức chặt sai tại $1: hai vế bằng nhau ở đó (điểm chính xác)"],
    [/ \(exact point, found by subdivision; exact arithmetic\)/, " (điểm chính xác, tìm bằng cách chia nhỏ miền)"],
    // solver.py: extremum, identity, inequality
    [/the bound holds by /, "cận đúng nhờ: "], [/ and is attained at /, "; dấu bằng đạt tại "],
    [/the inequality fails at the problem's equality case/, "bất đẳng thức sai tại điểm xảy ra dấu bằng của bài"],
    [/true, but it is not an equality at the problem's equality case (.+?) \(left side (.+?), right side (.+?)\): it loses there, so a chain of estimates through it cannot reach a target that is an equality at that point/, "đúng, nhưng không xảy ra dấu bằng tại điểm dấu bằng của bài $1 (vế trái $2, vế phải $3): bước này làm mất ở đó, nên chuỗi đánh giá đi qua nó không thể tới được bất đẳng thức cần chứng minh"],
    [/: left side (.+?), right side (.+?)(?= \(exact|$)/, ": vế trái $1, vế phải $2"], [/ \(exact point, checked to 50 digits\)/, " (điểm chính xác, đã kiểm tới 50 chữ số)"],
    [/the inequality fails at/, "bất đẳng thức sai tại"], [/the two sides differ, e\.g\. by/, "hai vế khác nhau, ví dụ lệch"],
    [/the difference simplifies to 0 exactly/, "hiệu rút gọn chính xác về 0"],
    [/zero to 30\+ digits at (\d+) random points/, "bằng 0 tới hơn 30 chữ số tại $1 điểm ngẫu nhiên"],
    // solver.py: equations and integers
    [/exact values recognised from 40-digit numerics and checked to 50 digits in the original equation; completeness from a numeric search on/, "giá trị chính xác nhận ra từ phép tính số 40 chữ số và kiểm tới 50 chữ số trong phương trình ban đầu; tính đầy đủ dựa vào tìm kiếm số trên"],
    [/no solution found numerically on/, "không tìm thấy nghiệm bằng tìm kiếm số trên"],
    [/every value of the left side is non-zero modulo (\d+), so there are no integer solutions/, "mọi giá trị của vế trái đều khác 0 theo modulo $1, nên không có nghiệm nguyên"],
    [/^all solutions with /, "mọi nghiệm với "], [/^search stopped early$/, "tìm kiếm dừng sớm"],
    // solver.py: sequences, functional equations, parameters
    [/^period (\d+)$/, "chu kỳ $1"],
    [/these satisfy the equation identically; that there are no other solutions still needs a proof/, "các hàm này thỏa phương trình đồng nhất; việc không còn nghiệm nào khác vẫn cần chứng minh"],
    [/from the table of variation of (.+) on the domain \(exact critical points and end values\)/, "từ bảng biến thiên của $1 trên miền xác định (điểm tới hạn và giá trị đầu mút chính xác)"],
    [/boundaries are exact critical values; /, "các điểm biên là giá trị tới hạn chính xác; "],
    [/the property was evaluated on (\d+) values of (\w+) in \[([^\]]*)\] and at every boundary/, "tính chất được kiểm tại $1 giá trị của $2 trong [$3] và tại mọi điểm biên"],
    [/; it still holds at the window's edge, so the set continues to (.+?) \(assumed\)/, (m, w) => "; tính chất vẫn đúng ở mép khoảng quét, nên tập hợp kéo dài tới " + w.replace(/ and /g, " và ") + " (giả định)"],
    // solver.py: combinatorics patterns
    [/matches the brute-force count for n = (\d+)…(\d+)/, "khớp với phép đếm vét cạn cho n = $1…$2"],
    [/the formula gives (.+) at n = (\d+) but brute force counts (.+)$/, "công thức cho $1 tại n = $2 nhưng đếm vét cạn được $3"],
    [/small cases computed by brute force; no simple formula found/, "đã tính các trường hợp nhỏ bằng vét cạn; chưa tìm được công thức đơn giản"],
    [/a recurrence with coefficients polynomial in n fits all (\d+) computed values \(evidence, not a proof\)/, "một hệ thức truy hồi với hệ số đa thức theo n khớp cả $1 giá trị đã tính (bằng chứng, chưa phải chứng minh)"],
    [/a linear recurrence of order (\d+) fits all (\d+) computed values \(evidence, not a proof\)/, "một hệ thức truy hồi tuyến tính cấp $1 khớp cả $2 giá trị đã tính (bằng chứng, chưa phải chứng minh)"],
    [/^polynomial( × \S+)? fits all computed values for n = (\d+)…(\d+) \(evidence, not a proof\)/, (m, k, a, b) => "dạng đa thức" + (k || "") + " khớp mọi giá trị đã tính cho n = " + a + "…" + b + " (bằng chứng, chưa phải chứng minh)"],
    // solver.py / alg_runner.py: messages when a step couldn't be run
    [/^stopped at the time limit$/, "dừng vì hết thời gian"], [/^timeout$/, "hết thời gian"],
    [/^the scan ran out of time$/, "quét hết thời gian"],
    [/^too few small cases computed \((\d+)\)$/, "tính được quá ít trường hợp nhỏ ($1)"],
    [/^the program didn't define f\(n\): /, "chương trình chưa định nghĩa f(n): "],
    [/^the program must define f\(n\)$/, "chương trình phải định nghĩa f(n)"],
    [/^no code$/, "không có chương trình"], [/^empty expression$/, "biểu thức rỗng"],
    [/^can't read '(.*)': /, "không đọc được '$1': "],
    [/^no equation found$/, "không tìm thấy phương trình"],
    [/^goal must be an inequality or an identity$/, "mục tiêu phải là bất đẳng thức hoặc đẳng thức"],
    [/^goal must be an inequality$/, "mục tiêu phải là bất đẳng thức"],
    [/^inequality solving needs exactly one variable$/, "giải bất phương trình cần đúng một biến"],
    [/^recurrence must look like a\(n\) = …$/, "hệ thức truy hồi phải có dạng a(n) = …"],
    [/^initial values missing$/, "thiếu giá trị ban đầu"],
    [/^parameter problems need exactly one main variable$/, "bài toán tham số cần đúng một biến chính"],
    [/^error: /, "lỗi: "]
  ];
  function viNote(n) {
    return VI_NOTES.reduce((t, [re, to]) => t.replace(re, to), String(n || ""));
  }
  function renderStepsPanel(R) {
    let panel = q("#stepsPanel");
    if (!panel) {
      panel = document.createElement("section");
      panel.className = "card geopanel"; panel.id = "stepsPanel"; panel.setAttribute("aria-label", "Step-by-step check");
      panel.innerHTML = '<div class="geo-head"><h3></h3><span class="badge alg-status"></span></div><div class="geo-body"></div><p class="footnote geo-credit"></p>';
      el.algPanel.parentNode.insertBefore(panel, el.algPanel);
    }
    const S = R && R.steps;
    panel.hidden = !S || !S.steps || !S.steps.some((st) => st.status !== "skip");
    if (panel.hidden) return;
    const vi = /Vietnamese/.test(R.ctx.lang);
    panel.querySelector("h3").textContent = vi ? "Kiểm chứng từng bước" : "Step-by-step check";
    panel.querySelector(".geo-credit").textContent = vi
      ? "Như cách Lean kiểm từng dòng của một chứng minh: mỗi khẳng định của lời giải được kiểm riêng. Khẳng định hình học được thử trên hình của lời giải và trên nhiều hình ngẫu nhiên dựng theo cùng giả thiết (bắt được điều chỉ đúng tình cờ); khẳng định đại số được bộ giải chứng minh chính xác hoặc tìm phản ví dụ. Bước sai được sửa riêng rồi kiểm lại."
      : "Like Lean checking each line of a proof: every claim of the solution is checked on its own. Geometry claims are tested in the solution's figure and in random figures built from the same givens (catching claims true only by coincidence); algebra claims are proved exactly or refuted by the solver. Failed steps are repaired on their own and checked again.";
    const rows = S.steps.filter((st) => st.status !== "skip");
    const ok = rows.filter((st) => ["proven", "general", "numeric"].includes(st.status)).length, bad = rows.filter((st) => st.status === "false").length;
    const badge = panel.querySelector(".alg-status");
    badge.className = "badge alg-status " + (bad ? "bad" : ok === rows.length ? "ok" : "fixed");
    badge.textContent = bad ? (vi ? bad + " bước sai" : bad + " false") : (vi ? ok + "/" + rows.length + " bước đã kiểm" : ok + " of " + rows.length + " checked");
    const W = vi
      ? { config: "Phụ thuộc cấu hình", proven: "Chứng minh", general: "Đúng tổng quát", numeric: "Đúng (số)", figure: "Đúng trên hình", false: "Sai", unchecked: "Chưa kiểm" }
      : { config: "Depends on configuration", proven: "Proved", general: "True in general", numeric: "True (numeric)", figure: "True in figure", false: "False", unchecked: "Not checked" };
    const body = panel.querySelector(".geo-body");
    body.innerHTML = "";
    if (R.stepRepairs) { const d = document.createElement("div"); d.className = "md coach-note"; setMD(d, vi ? "_Có bước sai ở bản nháp đầu; " + BRAND + " đã sửa riêng các bước đó và lời giải được kiểm lại._" : "_The first draft had failing steps; " + BRAND + " repaired just those steps and the solution was checked again._"); body.appendChild(d); }
    const ul = document.createElement("ul"); ul.className = "geo-claims";
    rows.forEach((st) => {
      const li = document.createElement("li");
      const b = document.createElement("span");
      b.className = "badge " + ({ proven: "ok", general: "ok", numeric: "fixed", figure: "fixed", config: "fixed", false: "bad" }[st.status] || "");
      b.textContent = W[st.status] || st.status;
      li.appendChild(b);
      const d = document.createElement("div"); d.className = "md";
      setMD(d, (st.part ? "**" + st.part + ")** " : "") + (st.say || "") + (st.note ? "  \n_" + (vi ? viNote(st.note) : st.note) + "_" : ""));
      li.appendChild(d);
      ul.appendChild(li);
    });
    body.appendChild(ul);
  }

  async function checkClaims(R, solution, signal) {
    const ag = R.ag;
    R.ctx.claimsText = "";
    if (!ag || !ag.form || !["proven", "not_proven", "partial"].includes(ag.status) || AG.state === "failed") return;
    ag.claims = null;
    runStatus(R, "AlphaGeometry 2 is checking the key steps of the written proof in the figure…");
    let parsed;
    try {
      const res = await sample(claimsPrompt(R.ctx, ag, solution), lightOptsFor(R, { effort: "medium", signal, cache: false }));
      parsed = parseClaims(res.text);
    } catch (e) {
      if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e;
      return;
    }
    if (!parsed.claims.length) return;
    const base = { construction: ag.form.construction, points: ag.form.points, facts: ag.form.facts, goal: ag.form.goal, mode: "claims", claims: parsed.claims.map((c) => c.pred) };
    let r = await AG.run(Object.assign({}, base, { aux: (ag.aux || []).concat(parsed.newpoints ? [parsed.newpoints] : []) }), 120000);
    if (signal.aborted) throw { code: "cancelled" };
    let used = parsed.newpoints;
    if (r.status !== "checked" && parsed.newpoints) { r = await AG.run(Object.assign({}, base, { aux: ag.aux || [] }), 120000); used = null; }
    if (r.status !== "checked") return;
    ag.claims = parsed.claims.map((c, i) => Object.assign({}, c, { result: r.results[i] || "bad" }));
    ag.claimPoints = used;
    R.ctx.claimsText = claimsSummaryForPrompts(ag.claims);
    if (isSel(R)) renderGeometryPanel(R);
    saveRunSoon(R);
  }
  const CLAIM_WORDS = { follows: "follows from the givens (derived by the engine)", unconfirmed: "true in the figure, but the engine could not derive it from the givens", false: "FALSE in the figure" };
  function claimsSummaryForPrompts(claims) {
    const rows = (claims || []).filter((c) => CLAIM_WORDS[c.result]);
    if (!rows.length) return "";
    return ["ENGINE CHECK OF THE SOLUTION'S KEY STEPS (AlphaGeometry 2's DDAR, run on the computed figure; 'follows' is a symbolic derivation from the givens, 'false' means the claim fails numerically in an exact figure satisfying all givens):"]
      .concat(rows.map((c) => "- " + (c.step ? "[" + c.step + "] " : "") + c.say + " (" + c.pred + "): " + (c.result === "unconfirmed" ? "not derived; true in the figure, so it needs a justification in the solution" : CLAIM_WORDS[c.result])))
      .join("\n");
  }

