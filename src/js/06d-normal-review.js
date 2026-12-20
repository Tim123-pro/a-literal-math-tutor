  // ---------- Normal mode (#42): engines first, then two independent reviewers ----------
  // Research: claude/research-42-solve-modes.md, "Normal mode gets two reviewers that disagree by design".
  //  1. The engines check first: the step checker (exact algebra solver and figure tests; the final answer of each part
  //     is one of its steps, checked against the solver's own result). A FALSE step (critical) or a step that depends on
  //     the configuration (major) blocks, whatever a reviewer says; the reviewers are then skipped and the repair starts.
  //  2. Two reviewers in parallel, never seeing each other, with different roles, inputs and (when "Save usage" is on)
  //     models: A checks every step, grounded on the engine report (and the numeric tools); B solved the problem on its
  //     own while the main solution was being written (never seeing it), then compares answers, hunts missing cases and
  //     checks "What you already know" (or the answer-key rules).
  //  3. Severity: critical and major flags block, minor ones never do. A flag may carry an engine test of the claim it
  //     disputes: the engine refuting the solution's claim confirms the flag; the engine proving it dismisses the flag.
  //  4. DeepSeekMath-V2 (06e-meta-verify.js): each reviewer lists its flags, then scores the whole solution 1 / 0.5 / 0;
  //     a critical or major flag that only a reviewer raised (no engine test decided it) goes to ONE meta-verifier call,
  //     which rules whether it really exists and deserves its severity, before it may block. No flag, no extra call.
  //  5. One located repair, then the engines and BOTH reviewers again on the repaired text (B keeps its independent
  //     solution). Still blocked → "not fully verified", with the open problems listed.
  const NORMAL = { repairs: 1, testSeconds: 20, meta: true, earlyFormat: true };   // earlyFormat: 2.2.1, see examFormatEarly (05)
  if (window.__NORMAL_TEST) Object.assign(NORMAL, window.__NORMAL_TEST);   // test pages only
  const NREV = [
    { id: "A", en: "Every step", vi: "Từng bước" },
    { id: "B", en: "Solved it again: answer, missing cases, what you know", vi: "Giải lại: đáp án, trường hợp bị sót, phạm vi đã học" }
  ];
  function nrevName(R, k) {
    const ctx = R.ctx;
    if (k === 1 && ctx.keyStyle) return dl(R, "Giải lại: đáp án, trường hợp bị sót, cách trình bày đáp án", "Solved it again: answer, missing cases, answer-key rules");
    if (k === 1 && noLimits(ctx)) return dl(R, "Giải lại: đáp án, trường hợp bị sót", "Solved it again: answer, missing cases");
    return dl(R, NREV[k].vi, NREV[k].en);
  }
  const NSEV = { critical: 3, major: 2, minor: 1 };
  function nOutputBlock(ctx) {
    return [
      "SEVERITY of each flag:",
      "- critical: a false statement, a wrong computation, a wrong or incomplete final answer, or a logical error that breaks the argument;",
      "- major: the argument needs something that is missing (a case, a domain condition, a root to reject, a justification of a non-obvious step or of the configuration)" + (noLimits(ctx) ? "" : ", or a method beyond what the student knows used without saying so") + (ctx.keyStyle ? ", or a breach of the answer-key rules that changes the content (a second method, remarks or notes after the solution)" : "") + (ctx.pure ? ", or a coordinate, vector or complex-number step in a solution that must be pure geometry" : "") + ";",
      "- minor: wording, layout or order of lines, a reason that could be more precise, a step that could be clearer, a remark about an engine or a tool (removed automatically): the argument still stands." + (ctx.examStyle ? " The layout of the lines and the answer-key phrases is minor: a formatting pass rewrites it." : ""),
      "Flag only real problems you can point to; taste is not a flag.",
      "",
      "OUTPUT exactly these tags, the verdict first:",
      "<verdict>PASS (no critical or major problem) or FLAG</verdict>",
      "<flags>a JSON array, most serious first, one object per problem: {\"severity\": \"critical\" | \"major\" | \"minor\", \"where\": \"step n, or the line quoted\", \"issue\": \"what is wrong and why, in " + ctx.lang + "\", \"test\": null or an engine task that is TRUE exactly when THE SOLUTION is right on this point}. The test restates the solution's own claim (never your correction): {\"kind\": \"prove\", \"vars\": [\"x\", …], \"goal\": \"the solution's equality or inequality\", \"given\": […]}, {\"kind\": \"evaluate\", \"goal\": \"…\", \"claim\": \"the solution's value\"} or {\"kind\": \"equation\", \"vars\": [\"x\"], \"goal\": \"…\", \"claim\": \"the solution's solution set, e.g. x = 1; x = 6\"}; SymPy syntax (* products, ** powers, sqrt(), pi). An exact engine in the student's browser runs it: if it refutes the solution's claim the flag is confirmed, if it proves it the flag is dropped. Write [] when there is nothing to flag.</flags>",
      PROOF_RUBRIC,
      SCORE_TAG,
      "<checks>Markdown bullet list, in " + ctx.lang + ": what you checked and how (numeric tests and their results included)</checks>",
      "",
      "Math in LaTeX with $...$ inside the strings (JSON-escape backslashes)."
    ].join("\n");
  }

  // ---------- reviewer B, part 1: its own solution, written while the main solver writes (it never sees that one) ----------
  function normalResolvePrompt(ctx) {
    return [
      "You are reviewer B of a mathematics tutor. Solve this problem yourself, independently and carefully, BEFORE you see anyone else's solution: another solver is writing the main solution, and yours is used only to check it.",
      "Be brief but complete: the key steps, every case, domain condition and root to reject, every boundary or equality case, and the final answer of every part.",
      "",
      profileBlock(ctx, false),
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      RULES,
      "",
      "OUTPUT exactly these tags:",
      "<answer>the final answer of every part</answer>",
      "<cases>one line per case, condition or check a complete solution must handle (or the single word None)</cases>",
      "<sketch>your solution: at most 12 short lines</sketch>",
      "",
      "Math in LaTeX with $...$. Write in " + ctx.lang + "."
    ].join("\n");
  }
  async function normalResolve(R, signal) {
    // never throws: a failed re-solve leaves reviewer B with the engine results and its own reading only
    const ctx = R.ctx;
    const opts = (ctx.level === "hard" ? (o) => modelOptsFor(R, o) : (o) => lightOptsFor(R, o))({ effort: "medium", signal, cache: false });
    try {
      const res = await nAsk(R, normalResolvePrompt(ctx), opts);
      const own = { answer: tag(res.text, "answer"), cases: tag(res.text, "cases"), sketch: tag(res.text, "sketch") };
      return own.answer || own.sketch ? own : null;
    } catch (e) { return null; }   // a stop or a permanent error is handled by the main pipeline
  }

  // ---------- reviewer A: every step, grounded on the engines ----------
  function normalReviewAPrompt(ctx, solution, research, withTools) {
    return [
      "You are reviewer A of 2: CORRECTNESS OF EVERY STEP. Assume the solution may contain errors and look for them. Check every step in order: each computation, each transformation (an equivalence, or the lost and gained solutions handled), each theorem's hypotheses, each reason given, and that the final answer is right and complete (no missing or extra roots or intervals, correct endpoints).",
      "Start from the engine checks below: a step they mark FALSE is wrong; a claim they proved exactly is right; a step marked 'not derived' or 'depends on the configuration' needs a real justification in the solution.",
      "A solution that multiplies or divides an inequality by an expression of unknown sign, squares without checking signs, or ignores the domain is wrong even if its final answer happens to be right.",
      ctx.examStyle ? "The ## Solution is an exam-style write-up: check that every reason in brackets is correct and really justifies its line, that each brace system gives its conclusion" + (ctx.examGeo !== false ? " (right criterion: g.g, c.g.c, …)" : "") + ", and that numbered results (1), (2) are quoted correctly." : "",
      withTools
        ? "Use the tools. For an inequality, call sign_scan on (LHS − RHS) over a wide range that contains every critical point (and a second scan zoomed in near them), and compare the + / − / 0 runs with the claimed answer. Use evaluate at test points in the ORIGINAL problem and to check equation roots. Numeric evidence beats algebra: if they disagree, the algebra is wrong."
        : "Test points by hand in the ORIGINAL problem: one inside every interval of the answer and one outside.",
      "Review only: do NOT fix or rewrite the solution. You review alone; another reviewer checks other things (missing cases, what the student knows).",
      "",
      "PROBLEM (as the student typed it; the solution restates it under ## Problem):",
      ctx.problemRaw || "(given as a photo; use the restatement in the solution)",
      "",
      "SOLUTION UNDER REVIEW:", solution,
      "",
      research ? "WEB RESEARCH (may be wrong; use it only to compare final answers, and say in <checks> whether they agree, citing the sources as [n]):\n" + research.slice(0, 8000) + "\n" : "",
      ctx.agText ? ctx.agText + "\n" : "",
      ctx.algText ? ctx.algText + "\n" : "",
      ctx.solverText ? ctx.solverText + "\nIf the solution's final answer disagrees with an EXACT solver result above, that is a critical error unless the solver's task mistranslates the problem.\n" : "",
      ctx.tirText ? ctx.tirText + "\n" : "",
      ctx.claimsText ? ctx.claimsText + "\n" : "",
      ctx.stepsText ? ctx.stepsText + "\n" : "ENGINE STEP CHECK: no claim of this solution could be checked by the engines.\n",
      RULES,
      "",
      nOutputBlock(ctx)
    ].join("\n");
  }

  // ---------- reviewer B, part 2: compare with its own solution, missing cases, what the student knows ----------
  function normalReviewBPrompt(ctx, solution, own) {
    const knows = noLimits(ctx)
      ? "3. THE METHOD: the student set NO LIMITS (nothing in \"What you already know\", no documents), so any method is allowed. Check that every idea beyond standard school mathematics is named and explained well enough to follow (" + NO_LIMITS + ")"

      : "3. WITHIN WHAT THE STUDENT KNOWS: list every theorem, formula, method, term or notation the solution uses that the student has NOT learnt (according to the profile" + (ctx.matsDigest ? " and their materials" : "") + "), quoting the line. It is acceptable ONLY when the solution names it clearly as beyond what they have learnt and it is truly needed: used silently or without need, it is major." + (ctx.matsDigest ? " A step beyond the materials that is named but not marked 'Ngoài tài liệu:' / 'Beyond your materials:' is minor." : "");
    return [
      "You are reviewer B of 2. You solved this problem yourself before seeing the solution below (YOUR OWN SOLUTION). Another reviewer checks every computation step by step; you check:",
      "1. THE ANSWER: compare the solution's final answer with yours. If they differ, find out who is right, using the exact engine results below when there are any. Your own solution may be the wrong one: a difference is a flag only when you can quote the error in the solution.",
      "2. MISSING CASES: domain conditions, extraneous or lost roots, ± cases, signs, boundary and equality cases, degenerate or other configurations of a figure, both directions of an 'if and only if', every part of the question answered with exactly what is asked (not an easier or nearby statement), a hidden assumption, a crux waved through in a sentence. Your own list of cases helps.",
      knows,
      ctx.keyStyle ? "4. THE PRESENTATION: check " + keyPresentation() + ". A second method or remarks after the solution is major; the layout of the lines, the phrases and a mention of an engine or a tool are minor (a formatting pass rewrites them)." : "",
      ctx.pure ? "5. PURE GEOMETRY: the student asked for a synthetic solution. A step that uses coordinates, vectors or complex numbers (or an algebraic or trigonometric computation that replaces the geometric argument) is MAJOR, even when it is correct; quote it." : "",
      "Review only: do NOT fix or rewrite the solution. You review alone and never see the other reviewer's verdict.",
      "",
      "PROBLEM:", ctx.problemRaw || "(given as a photo; use the restatement in the solution)",
      "",
      "SOLUTION UNDER REVIEW:", solution,
      "",
      own ? "YOUR OWN SOLUTION (written before you saw the one above):\nAnswer: " + own.answer + "\nCases: " + (own.cases || "None") + "\n" + own.sketch + "\n"
        : "YOUR OWN SOLUTION: it couldn't be written in time. Work out the answer and the cases yourself before you read the solution above, then compare.\n",
      ctx.solverText ? ctx.solverText + "\n" : "",
      ctx.tirText ? ctx.tirText + "\n" : "",
      ctx.stepsText ? ctx.stepsText + "\n" : "",
      profileBlock(ctx, false),
      RULES,
      "",
      nOutputBlock(ctx)
    ].join("\n");
  }

  // ---------- parsing a reviewer's flags ----------
  function nParseFlags(raw) {
    const s = String(raw || "").trim();
    if (!s || /^(none|\[\s*\])\.?$/i.test(s) || /^không( có)?\.?$/i.test(s)) return [];
    const sev = (x) => { const v = String(x || "").toLowerCase(); return /crit|nghiêm trọng/.test(v) ? "critical" : /minor|nhỏ/.test(v) ? "minor" : "major"; };
    // LaTeX inside the JSON strings often comes with single backslashes (\sqrt, \ge): double them before parsing
    const fix = (t) => t.replace(/\\(?:(\\|"|\/|u[0-9a-fA-F]{4}|[bfnrt](?![A-Za-z]))|)/g, (m, keep) => (keep !== undefined ? m : "\\\\"));
    const m = s.match(/\[[\s\S]*\]/);
    let a = deepJSON(s);
    if (!Array.isArray(a) && m) a = deepJSON(m[0]);
    if (!Array.isArray(a) && m) a = deepJSON(fix(m[0]));
    if (Array.isArray(a)) {
      return a.filter((f) => f && typeof f === "object" && (f.issue || f.where)).slice(0, 12).map((f) => ({
        severity: sev(f.severity), where: String(f.where || "").trim(), issue: String(f.issue || "").trim(),
        test: f.test && typeof f.test === "object" && f.test.kind ? f.test : null
      }));
    }
    // not JSON: one flag per line, '- [Critical] "…" — why'; an unlabelled line counts as major
    return s.split("\n").map((l) => l.replace(/^\s*[-*•]\s*/, "").trim()).filter((l) => l && !/^none\.?$/i.test(l)).slice(0, 12).map((l) => {
      const m = l.match(/^\[([^\]]+)\]\s*/);
      return { severity: m ? sev(m[1]) : "major", where: "", issue: m ? l.slice(m[0].length) : l, test: null };
    });
  }
  // the app's sample() already retries an empty reply (with less effort) and a dropped connection (withRetry)
  function nAsk(R, prompt, opts) { return sample(prompt, Object.assign({ __run: R.id }, opts)); }
  async function normalReviewer(R, rv, k, prompt, opts) {
    rv.status = "working"; normalShow(R, false);
    try {
      const res = await nAsk(R, prompt, opts);
      const v = tag(res.text, "verdict").toUpperCase();
      rv.flags = nParseFlags(tag(res.text, "flags"));
      rv.checks = tag(res.text, "checks");
      rv.score = proofScore(res.text);
      // DeepSeekMath-V2's rubric: a score of 0 needs a critical or major problem; a 0 without one is a flag of its own
      if (rv.score === 0 && !rv.flags.some((f) => f.severity !== "minor")) rv.flags.push({ severity: "major", where: "", issue: dl(R, "Người kiểm duyệt " + NREV[k].id + " chấm lời giải 0 điểm nhưng không nêu lỗi nghiêm trọng nào.", "Reviewer " + NREV[k].id + " scored the solution 0 without naming a serious problem."), test: null });
      // minor flags never block: a FLAG verdict with only minor flags passes; a bare FLAG with nothing listed counts as major
      const serious = rv.flags.some((f) => f.severity !== "minor");
      rv.status = !v && !rv.flags.length ? "unreadable" : serious || (/FLAG/.test(v) && !rv.flags.length) ? "flag" : "pass";
      if (rv.status === "flag" && !serious) rv.flags.push({ severity: "major", where: "", issue: dl(R, "Người kiểm duyệt " + NREV[k].id + " báo có vấn đề nhưng không nêu cụ thể.", "Reviewer " + NREV[k].id + " flagged the solution without saying where."), test: null });
    } catch (e) {
      if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e;
      rv.status = "error"; rv.note = errorCopy(e).replace(" What finished is kept; press Build my path to try again.", "");
    }
    normalShow(R, false);
  }
  // the engine tests the reviewers attached to their flags, in one batch: they decide which flags are real
  async function normalTestFlags(R, flags, signal) {
    const withTest = flags.filter((f) => f.test);
    if (!withTest.length || R.useAG === false) return;
    const out = await fastUntil(ALG.run({ mode: "solve", tasks: withTest.map((f, i) => Object.assign({}, f.test, { id: "f" + i })), seconds: NORMAL.testSeconds }, (NORMAL.testSeconds + 40) * 1000), signal);
    if (signal.aborted) throw { code: "cancelled" };
    withTest.forEach((f, i) => {
      const st = { say: f.test.plain || f.test.goal || "" };
      const r = out && out.results && out.results[i];
      if (r) applyStepResult(st, r); else Object.assign(st, { status: "unchecked", note: "the engine didn't answer" });
      f.tested = st.status;
      f.testNote = st.note || "";
      if (st.status === "false") { f.real = true; f.engine = true; f.why = dl(R, "máy xác nhận: ", "confirmed by the engine: ") + (isVi(R) ? viNote(st.note) : st.note || ""); }
      else if (st.status === "proven" || st.status === "numeric") { f.real = false; f.why = dl(R, "máy kiểm khẳng định của lời giải và thấy đúng: ", "the engine checked the solution's claim and it holds: ") + (isVi(R) ? viNote(st.note) : st.note || ""); }
    });
  }

  // ---------- one round: engines, then (if they pass) both reviewers ----------
  async function normalRound(R, solution, research, resolveP, signal) {
    const N = R.normal;
    const rd = { n: N.rounds.length + 1, engine: [], reviewers: NREV.map((x) => ({ id: x.id, status: "waiting", flags: [], checks: "", note: "" })), blocking: [], complete: false, skipped: false, steps: "" };
    N.rounds.push(rd);
    normalShow(R, false);
    // 1. the engines: a failed check overrides any approval
    runStatus(R, dl(R, "Máy kiểm từng bước của lời giải trước (bộ giải đại số chính xác, phép thử trên hình)…", "The engines check every step first (exact algebra solver, figure tests)…"));
    R.steps = null;   // never judge this text by the previous round's step check
    await checkSteps(R, solution, signal);
    if (!R.steps && isSel(R)) renderStepsPanel(R);
    const S = R.steps && R.steps.steps ? R.steps.steps.filter((st) => st.status && st.status !== "skip") : [];
    rd.steps = S.length ? S.filter((st) => ["proven", "general", "numeric"].includes(st.status)).length + "/" + S.length : "";
    stepsBad(R).forEach((st) => rd.engine.push({ severity: st.status === "false" ? "critical" : "major", where: (st.part ? st.part + ") " : "") + (st.say || st.pred || ""), issue: st.status === "false" ? dl(R, "SAI theo máy kiểm: ", "FALSE in the engine check: ") + (isVi(R) ? viNote(st.note) : st.note || "") : dl(R, "phụ thuộc cấu hình, cần lý giải hoặc chia trường hợp: ", "depends on the configuration; needs a justification or a case split: ") + (isVi(R) ? viNote(st.note) : st.note || ""), engine: true, real: true, who: "engine", task: st.task || null, pred: st.pred || "", part: st.part || "" }));
    rd.numeric = S.filter((st) => st.status === "numeric").map((st) => ({ say: st.say || "", task: st.task || null, part: st.part || "" }));   // research gaps (06g)
    if (rd.engine.length) {
      rd.skipped = true; rd.blocking = rd.engine.slice();
      normalShow(R, false);
      return rd;
    }
    // 2. two reviewers in parallel, never seeing each other
    runStatus(R, dl(R, "Hai người kiểm duyệt độc lập: A kiểm từng bước, B so với lời giải tự làm của mình và tìm trường hợp bị sót…", "Two independent reviewers: A checks every step, B compares with its own solution and looks for missing cases…") + (canTools ? dl(R, " (có chạy phép thử số)", " (with numeric tests)") : ""));
    const stepsClean = S.length && !stepsBad(R).length;
    const cert = (engineCertified(R) || stepsClean) && wantLight(R) && isBig(R.model || MODEL);
    const optsA = cert ? Object.assign({}, LIGHT, { __run: R.id, effort: "medium", signal }) : modelOptsFor(R, { effort: "high", signal });
    if (canTools) optsA.tools = makeTools((name, summary) => { R.toolLog.push([name, summary]); if (isSel(R)) renderToolLog(R); });
    const own = await resolveP;
    N.own = own ? own.answer : "";
    await Promise.all([
      normalReviewer(R, rd.reviewers[0], 0, normalReviewAPrompt(R.ctx, solution, research, canTools), optsA),
      normalReviewer(R, rd.reviewers[1], 1, normalReviewBPrompt(R.ctx, solution, own), lightOptsFor(R, { effort: "medium", signal, cache: false }))
    ]);
    if (signal.aborted) throw { code: "cancelled" };
    // 3. the engine rules on the flags it can test; an untestable critical or major flag counts as real
    const flags = [];
    rd.reviewers.forEach((rv) => rv.flags.forEach((f) => { f.who = rv.id; if (f.real === undefined) f.real = true; flags.push(f); }));
    if (flags.some((f) => f.test && f.severity !== "minor")) {
      runStatus(R, dl(R, "Máy kiểm những điểm người kiểm duyệt nêu ra…", "The engines test what the reviewers flagged…"));
      await normalTestFlags(R, flags.filter((f) => f.severity !== "minor"), signal);
    }
    // 4. the meta-verifier rules on the serious flags no engine decided (DeepSeekMath-V2): do they exist, do they deserve their severity?
    await normalMeta(R, rd, flags.filter((f) => f.real && f.severity !== "minor" && !f.engine), solution, signal);
    rd.blocking = flags.filter((f) => f.real && f.severity !== "minor").sort((a, b) => NSEV[b.severity] - NSEV[a.severity]);
    rd.complete = rd.reviewers.every((rv) => rv.status === "pass" || rv.status === "flag");
    normalShow(R, false);
    return rd;
  }

  // ---------- the meta-verifier: one call, only when a reviewer's serious flag would block ----------
  async function normalMeta(R, rd, flags, solution, signal) {
    if (!NORMAL.meta || !flags.length) return;
    const ctx = R.ctx;
    rd.meta = { status: "working", asked: flags.length, dropped: 0, downgraded: 0 };
    runStatus(R, dl(R, "Kiểm lại những điểm người kiểm duyệt nêu ra: lỗi có thật không, có nặng như vậy không…", "Meta-check: are the reviewers' flags real, and as serious as they say…"));
    normalShow(R, false);
    const issues = flags.map((f) => "[" + f.severity + "] (reviewer " + f.who + ")" + (f.where ? " " + f.where + ":" : "") + " " + f.issue);
    try {
      const res = await nAsk(R, metaVerifyPrompt(ctx, { who: "Two independent reviewers", solution, issues, context: [ctx.solverText, ctx.tirText, ctx.stepsText] }), modelOptsFor(R, { effort: "high", signal }));
      const M = metaParse(res.text);
      if (!M.read) { rd.meta.status = "unreadable"; normalShow(R, false); return; }
      flags.forEach((f, i) => {
        const r = M.rulings.find((x) => x.n === i + 1);
        if (!r) return;   // no ruling: the flag stays real
        f.meta = r.why || r.quote;
        if (!r.real) { f.real = false; f.metaDropped = true; f.why = dl(R, "kiểm lại: không có thật — ", "meta-check: not real — ") + f.meta; rd.meta.dropped++; }
        else if (r.severity === "minor") { f.severity = "minor"; f.metaMinor = true; f.why = dl(R, "kiểm lại: có thật nhưng nhỏ — ", "meta-check: real but minor — ") + f.meta; rd.meta.downgraded++; }
        else if (r.severity && r.severity !== f.severity) f.severity = r.severity;
      });
      rd.meta.status = "done";
    } catch (e) {
      if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e;
      rd.meta.status = "error";   // the flags keep counting as real
    }
    if (signal.aborted) throw { code: "cancelled" };
    normalShow(R, false);
  }

  // ---------- one located repair ----------
  function normalRepairPrompt(ctx, solution, issues, extra) {
    const parts = [
      "Your solution below was checked by exact engines and two independent reviewers, and they found the problems listed. Fix exactly these problems: correct each error, add each missing case, condition or justification" + (noLimits(ctx) ? "" : ", and replace a method beyond what the student knows by one within it (or, when it is truly needed, name it clearly as beyond what they have learnt)") + ". Keep every other line word for word, and the same sections, format and language.",
      "The PROBLEM is fixed: never change, weaken or reinterpret what it asks or assumes to make a step work. If a step can't be repaired, replace it with a correct argument for the same conclusion.",
      "",
      profileBlock(ctx, false),
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      "SOLUTION:", solution,
      "",
      "THE PROBLEMS (one marked (engine) comes from an exact engine check: it is real; if you still disagree, re-check whether the engine's task translates the problem correctly):",
      issues.map((f) => "- [" + f.severity + "]" + (f.engine ? " (engine)" : "") + (f.where ? " " + f.where + ":" : "") + " " + f.issue).join("\n"),
      "",
      ctx.solverText ? ctx.solverText + "\n" : "",
      ctx.provenFacts ? ctx.provenFacts + "\n" : "",
      ctx.knownProof ? ctx.knownProof + "\n" : "",
      ctx.stepsText ? ctx.stepsText + "\n" : "",
      RULES,
      "",
      ctx.examStyle ? "Keep the exam-style write-up of ## Solution (" + (ctx.examGeo !== false ? "figure block first, then " : "") + "parts a), b), … one statement per line with reasons in brackets, brace systems, \\tag numbers)." : "",
      keyRules(ctx),
      pureRules(ctx),
      NO_TOOL_TALK,
      NO_FILLER,
      "OUTPUT the complete corrected solution only, starting with its first '## ' heading (the same sections: ## Problem, ## Answer, ## Solution" + (ctx.alt ? ", ## Another solution if present" : "") + (ctx.stuck ? ", ## Your sticking point" : "") + ", ## Key ideas used). Write in " + ctx.lang + "."
    ];
    // research while solving (06g): the findings after the problem list, and the <missing> line at the end
    if (extra && extra.findings && extra.findings.length) parts.splice(parts.indexOf("THE PROBLEMS (one marked (engine) comes from an exact engine check: it is real; if you still disagree, re-check whether the engine's task translates the problem correctly):") + 3, 0, researchFindingsBlock(extra.findings, extra.R || {}), "");
    if (extra && extra.missing) parts.push(RESEARCH_MISSING);
    return parts.join("\n");
  }
  async function normalRepair(R, solution, issues, signal, extra) {
    runStatus(R, dl(R, "Có " + issues.length + " vấn đề cần sửa. " + BRAND + " sửa đúng những chỗ đó, rồi máy và hai người kiểm duyệt kiểm lại…", issues.length + " problem" + (issues.length > 1 ? "s" : "") + " to fix. " + BRAND + " repairs exactly those, then the engines and both reviewers check again…"));
    try {
      const res = await nAsk(R, normalRepairPrompt(R.ctx, solution, issues, extra ? Object.assign({ R }, extra) : undefined), modelOptsFor(R, { effort: "high", signal }));
      let txt = String(res.text || "");
      if (extra && extra.missing) {   // what Claude says it still lacks becomes a research gap (06g)
        const miss = [...txt.matchAll(/<missing>([\s\S]*?)<\/missing>/gi)].map((m) => m[1].trim()).filter(Boolean).slice(0, 3);
        if (R.normal) R.normal.missing = miss;
        txt = txt.replace(/<missing>[\s\S]*?<\/missing>/gi, "");
      }
      const out = txt.trim().replace(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/i, "$1").trim();
      if (!/^##\s/m.test(out) || out.length < solution.length * 0.5) return null;
      return cleanFiller(out.slice(out.search(/^##\s/m)));
    } catch (e) {
      if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e;
      return null;
    }
  }

  // ---------- the whole check of Normal mode ----------
  // returns { solution, outcome }: verified | fixed | unverified (a real problem is still open) | partial (no problem
  // found, but a reviewer didn't finish) | unchecked (neither reviewer could be read)
  // opts.loop ("normal" | "deep"): research while solving when a problem survives the repair (06g); web off: no change
  async function normalReview(R, solution, research, resolveP, signal, opts) {
    const N = R.normal = { rounds: [], outcome: "", open: [], own: "", repaired: false, t0: Date.now(), cost: { round: [], repair: [] } };
    R.stepRepairs = 0;
    let snap = rSnap(R);
    let rd = await normalRound(R, solution, research, resolveP, signal);
    N.cost.round.push(rDiff(R, snap));
    if (rd.blocking.length && N.rounds.length <= NORMAL.repairs) {
      const first = rd;
      setRunBadge(R, "fixed", dl(R, "Đang sửa", "Repairing"));
      snap = rSnap(R);
      const fixed = await normalRepair(R, solution, first.blocking, signal);
      N.cost.repair.push(rDiff(R, snap));
      if (fixed) {
        solution = fixed; N.repaired = true;
        if (first.skipped) R.stepRepairs = 1;
        setRunSolution(R, solution, false);
        setRunBadge(R, "fixed", dl(R, "Đã sửa, đang kiểm lại", "Corrected, re-checking"));
        saveRunSoon(R);
        snap = rSnap(R);
        rd = await normalRound(R, solution, research, resolveP, signal);
        N.cost.round.push(rDiff(R, snap));
      } else N.repairFailed = true;
    }
    if (opts && opts.loop && rd.blocking.length && N.repaired && (researchReady(R) || escalateReady(R))) {
      solution = await researchLoop(R, solution, research, resolveP, signal, opts.loop);
      rd = N.rounds[N.rounds.length - 1];
    }
    N.solution = solution;
    N.open = rd.blocking;
    const noneRead = rd.reviewers.every((rv) => rv.status === "error" || rv.status === "unreadable");
    N.outcome = rd.blocking.length ? "unverified" : rd.complete ? (N.repaired ? "fixed" : "verified") : noneRead ? "unchecked" : "partial";
    N.seconds = Math.round((Date.now() - N.t0) / 1000);
    return { solution, outcome: N.outcome };
  }

  // ---------- what the student sees: the badge, the summary and the checking panel ----------
  function normalFinish(R) {
    const N = R.normal, n = N.rounds.length;
    const B = {
      verified: ["ok", dl(R, "Đã kiểm · 2 người kiểm duyệt đều đạt", "Verified by 2 reviewers"), dl(R, "Máy không thấy bước nào sai, và cả hai người kiểm duyệt độc lập đều không thấy vấn đề nghiêm trọng.", "The engines found no false step, and both independent reviewers found no serious problem.")],
      fixed: ["fixed", dl(R, "Đã sửa, rồi 2 người kiểm duyệt đều đạt", "Corrected, then verified by 2 reviewers"), dl(R, "Bản nháp đầu có vấn đề; " + BRAND + " đã sửa đúng chỗ đó, rồi máy và cả hai người kiểm duyệt kiểm lại bản sửa và cho đạt.", "The first draft had problems; " + BRAND + " fixed exactly those, then the engines and both reviewers checked the correction and passed it.")],
      unverified: ["bad", dl(R, "Chưa kiểm chứng đầy đủ", "Not fully verified"), dl(R, "Vẫn còn vấn đề chưa giải quyết" + (N.repaired ? (N.repairs > 1 ? " sau " + N.repairs + " lần sửa" : " sau một lần sửa") : "") + ". Đọc kỹ các vấn đề bên dưới lời giải.", "Problems are still open" + (N.repaired ? (N.repairs > 1 ? " after " + N.repairs + " repairs" : " after one repair") : "") + ". Read them under the solution before you rely on it.")],
      partial: ["fixed", dl(R, "Chưa kiểm chứng đầy đủ", "Not fully verified"), dl(R, "Không ai thấy vấn đề nghiêm trọng, nhưng một người kiểm duyệt chưa xem xong.", "No one found a serious problem, but one reviewer didn't finish.")],
      unchecked: ["", dl(R, "Chưa kiểm chứng", "Not verified"), dl(R, "Không đọc được kết quả của người kiểm duyệt nào.", "Neither reviewer's report could be read.")]
    }[N.outcome];
    setRunBadge(R, B[0], B[1]);
    R.checkSummary = B[2];
    if (isSel(R)) el.checkSummary.textContent = R.checkSummary;
    normalShow(R, true);
  }
  function normalFlagLine(R, f) {
    const sev = { critical: dl(R, "nghiêm trọng", "critical"), major: dl(R, "quan trọng", "major"), minor: dl(R, "nhỏ", "minor") }[f.severity] || f.severity;
    return "[" + sev + "] " + (f.where ? f.where + ": " : "") + f.issue;
  }
  function normalShow(R, final) {
    const N = R.normal;
    if (!N) return;
    const checks = [];
    N.rounds.forEach((rd, i) => {
      if (N.rounds.length > 1) checks.push(...(i ? [""] : []), "**" + (i ? (i > 1 ? dl(R, "Lần kiểm " + (i + 1) + " (bản sửa với tài liệu tìm được)", "Check " + (i + 1) + " (repaired with what research found)") : dl(R, "Lần kiểm 2 (bản đã sửa)", "Check 2 (the corrected version)")) : dl(R, "Lần kiểm 1 (bản nháp đầu)", "Check 1 (the first draft)")) + "**", "");
      checks.push("- " + dl(R, "Máy kiểm từng bước: ", "Engine step check: ") + (rd.steps ? rd.steps + dl(R, " khẳng định đã kiểm", " claims checked") : dl(R, "không có khẳng định nào kiểm được", "nothing it could check")) + (rd.engine.length ? " — " + dl(R, rd.engine.length + " bước sai hoặc chưa đủ, nên bỏ qua người kiểm duyệt và sửa ngay", rd.engine.length + " failed, so the reviewers were skipped and the repair started at once") : ""));
      rd.engine.forEach((f) => checks.push("  - ✗ " + normalFlagLine(R, f)));
      if (rd.skipped) return;
      rd.reviewers.forEach((rv, k) => {
        const W = { pass: "✓ " + dl(R, "đạt", "pass"), flag: "⚑ " + dl(R, "có vấn đề", "flagged"), error: "? " + dl(R, "không hoàn thành", "didn't finish") + (rv.note ? " (" + rv.note + ")" : ""), unreadable: "? " + dl(R, "không đọc được", "unreadable"), working: "… " + dl(R, "đang xem", "reviewing"), waiting: "… " + dl(R, "chờ", "waiting") };
        checks.push("- " + dl(R, "Người kiểm duyệt ", "Reviewer ") + rv.id + " (" + nrevName(R, k) + "): " + (W[rv.status] || rv.status) + (rv.score === 0 || rv.score === 0.5 || rv.score === 1 ? dl(R, " · chấm ", " · score ") + String(rv.score).replace(".", isVi(R) ? "," : ".") + "/1" : ""));
        rv.flags.forEach((f) => checks.push("  - " + (f.severity === "minor" ? dl(R, "ghi chú, không chặn: ", "note, not blocking: ") : f.real ? "" : dl(R, "bỏ qua: ", "dropped: ")) + normalFlagLine(R, f) + (f.why ? " — _" + f.why + "_" : "")));
        if (final && rv.checks) rv.checks.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 8).forEach((l) => checks.push("  " + (/^[-*•]/.test(l) ? l.replace(/^[*•]/, "-") : "- " + l)));
      });
      if (rd.meta) {
        const M = rd.meta, kept = M.asked - M.dropped - M.downgraded;
        checks.push("- " + dl(R, "Kiểm lại các lỗi được nêu (kiểu DeepSeekMath-V2): ", "Meta-check of the flags (DeepSeekMath-V2 style): ") + (M.status === "done"
          ? dl(R, M.asked + " lỗi được xem; " + kept + " có thật" + (M.downgraded ? ", " + M.downgraded + " chỉ là lỗi nhỏ" : "") + (M.dropped ? ", " + M.dropped + " không có thật" : ""), M.asked + " ruled; " + kept + " real" + (M.downgraded ? ", " + M.downgraded + " only minor" : "") + (M.dropped ? ", " + M.dropped + " not real" : ""))
          : M.status === "working" ? "… " + dl(R, "đang xem", "working") : dl(R, "không đọc được, nên mọi lỗi vẫn được tính", "couldn't be read, so every flag still counts")));
      }
    });
    if (R.research && N.research !== false) checks.push(...researchLines(R));
    if (!final) {
      // while the check runs, only the "what was checked" list changes
      R.checks = checks.join("\n") || "-";
      if (isSel(R)) setMD(el.checksBox, R.checks);
      return;
    }
    const open = N.open;
    const fixedFirst = N.outcome === "fixed" ? N.rounds[0].blocking : [];
    const issues = open.length ? open.map((f) => "- " + normalFlagLine(R, f)).join("\n") : fixedFirst.length ? fixedFirst.map((f) => "- " + normalFlagLine(R, f)).join("\n") : "None";
    const label = open.length ? dl(R, "Còn mở:", "Still open:") : fixedFirst.length ? dl(R, "Lỗi ở bản nháp đầu, nay đã sửa:", "Errors in the first draft, now fixed:") : "";
    setRunVerdict(R, { checks: checks.join("\n") || "-", issues }, label);
  }
  function normalRecord(N) {
    const fl = (f) => ({ severity: f.severity, where: f.where || "", issue: f.issue || "", who: f.who || "", engine: !!f.engine, real: f.real !== false, tested: f.tested || "", why: f.why || "", meta: f.metaDropped ? "not_real" : f.metaMinor ? "minor" : f.meta !== undefined ? "real" : "" });
    return {
      outcome: N.outcome || "", repaired: !!N.repaired, repairs: N.repairs || (N.repaired ? 1 : 0), seconds: N.seconds || 0, own: N.own || "",
      rounds: (N.rounds || []).map((rd) => ({ n: rd.n, skipped: !!rd.skipped, steps: rd.steps || "", engine: rd.engine.map(fl), blocking: rd.blocking.map(fl), meta: rd.meta ? Object.assign({}, rd.meta) : null, reviewers: rd.reviewers.map((rv) => ({ id: rv.id, status: rv.status, score: rv.score === undefined ? null : rv.score, flags: rv.flags.map(fl), note: rv.note || "" })) })),
      open: (N.open || []).map(fl)
    };
  }
