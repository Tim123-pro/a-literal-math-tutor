  // ---------- DeepSeekMath-V2-style scoring and meta-verification, shared by Normal and Deep ----------
  // Research: claude/research-math-models.md (Project doc), DeepSeekMath-V2 (arXiv 2511.22570) and Huang & Yang
  // (arXiv 2507.15855). No outside model runs here: the page reaches Claude only, and the methods are what carries over.
  //  1. Rubric score. A verifier lists the issues FIRST, then scores the whole solution 1 / 0.5 / 0 (DeepSeekMath-V2's
  //     rubric, appendix A.2). A score of 0 with no critical or major issue listed is inconsistent and never passes.
  //  2. Meta-verification. Before an issue raised by a Claude reviewer blocks a solution, one call checks, for each
  //     issue, whether it really exists in the text and whether it justifies its severity (appendix A.3: verifiers
  //     "hallucinate non-existent issues"; meta-verification raised the quality of verifier analyses from 0.85 to 0.96).
  //     An issue found by an exact engine is never put to the meta-verifier: it is real.
  //  3. Refinement until it passes: Deep's final stage fixes, re-checks and meta-verifies up to DEEP.fixCycles times
  //     (06c-deep-mode.js); Normal keeps its one repair (06d-normal-review.js).
  // When the meta-verifier can't be read, every issue keeps its ruling as real: a failure never lets a solution pass.
  const PROOF_RUBRIC = [
    "SCORE the whole solution with this rubric (after listing the problems, never before):",
    "- 1: completely correct: every step right and justified, every case handled, the final answer of every part right and complete;",
    "- 0.5: correct overall, but a detail is omitted or there is a minor error that doesn't change any conclusion;",
    "- 0: it doesn't answer what is asked, or has a false step, a wrong or incomplete answer, or a severe omission (a missing case, an unjustified crux).",
    "Quoting a result does not replace its proof, unless it is a standard theorem the student may use."
  ].join("\n");
  const SCORE_TAG = "<score>1, 0.5 or 0, by the rubric above, and nothing else</score>";
  function proofScore(text) {
    const s = tag(text, "score").replace(/\\boxed\{([^}]*)\}/, "$1").replace(/[$\s]/g, "");
    if (!s) return null;
    if (/^(1|1\.0+|1\/1)$/.test(s)) return 1;
    if (/^(0?[.,]5|1\/2|½)$/.test(s)) return 0.5;
    if (/^(0|0\.0+|0\/1)$/.test(s)) return 0;
    return null;
  }
  const META_RULES = [
    "For EACH issue, decide two things, as DeepSeekMath-V2's meta-verifier does:",
    "(a) Does it really EXIST? Read the exact lines it points to. It is NOT REAL when it misreads the solution, when the text already handles it (quote where), when it disputes a claim that is in fact true, or when it is only a matter of taste.",
    "(b) Does it JUSTIFY ITS SEVERITY? A real issue that doesn't change any conclusion and leaves the argument standing is minor, however it was labelled; a false statement or a wrong or incomplete answer is critical, however it was labelled.",
    "Do not cast another vote and do not re-review the whole solution: rule only on the issues listed. When you are unsure whether an issue is real, it is REAL."
  ].join("\n");
  // the meta-verifier on its own (Normal's flags, and the doubts of Deep's second look); Deep's final confirmation uses META_RULES in its own prompt
  function metaVerifyPrompt(ctx, o) {
    return [
      "You are the META-VERIFIER of a mathematics tutor. " + (o.who || "Independent reviewers") + " checked the solution below and raised the issues listed. Your job is to check THEIR work, not to review the solution again.",
      META_RULES,
      "An issue marked (engine) comes from an exact engine check: it is real, rule it real.",
      "",
      "PROBLEM:", ctx.problemRaw || ctx.problem,
      "",
      "THE SOLUTION:", o.solution,
      "",
      (o.context || []).filter(Boolean).join("\n\n"),
      noLimits(ctx) ? "The student set NO LIMITS: any method is allowed if it is named and explained." : "WHAT THE STUDENT KNOWS:\n" + String(ctx.profileText || ctx.bg || "").slice(0, 2500),
      ctx.keyStyle ? "PRESENTATION (answer-key style): " + keyPresentation() + "." : "",
      ctx.pure ? "METHOD: pure geometry was required (no coordinates, vectors or complex numbers); a flag that the solution uses one of them is valid." : "",
      "",
      "THE ISSUES:",
      o.issues.map((s, i) => (i + 1) + ". " + s).join("\n"),
      "",
      "OUTPUT exactly these tags, the decision first:",
      "<decision>PASS (no real critical or major issue remains) or FIX</decision>",
      "<rulings>a JSON array, one object per issue: {\"issue\": n, \"real\": true or false, \"severity\": \"critical\" | \"major\" | \"minor\", \"quote\": \"the solution's own words that settle it\", \"why\": \"one sentence, in " + ctx.lang + "\"}</rulings>",
      "",
      "Math in LaTeX with $...$ inside the strings (JSON-escape backslashes)."
    ].join("\n");
  }
  // → { read, rulings: [{ n, real, severity, why }] }; a ruling of NOT REAL needs a reason, or it doesn't count
  function metaParse(text) {
    const d = tag(text, "decision").toUpperCase();
    let a = deepJSON(tag(text, "rulings"));
    if (!Array.isArray(a)) { const m = tag(text, "rulings").match(/\[[\s\S]*\]/); a = m ? deepJSON(m[0].replace(/\\(?![\\"\/bfnrtu])/g, "\\\\")) : undefined; }
    const sev = (x) => { const v = String(x || "").toLowerCase(); return /crit/.test(v) ? "critical" : /minor/.test(v) ? "minor" : /major/.test(v) ? "major" : ""; };
    const rulings = (Array.isArray(a) ? a : []).filter((r) => r && typeof r === "object").map((r) => ({
      n: Number(r.issue !== undefined ? r.issue : r.flag), real: r.real !== false || !String(r.why || r.quote || "").trim(),
      severity: sev(r.severity), why: String(r.why || "").trim(), quote: String(r.quote || "").trim()
    })).filter((r) => r.n > 0);
    return { read: !!d && Array.isArray(a), pass: /PASS/.test(d), rulings };
  }
