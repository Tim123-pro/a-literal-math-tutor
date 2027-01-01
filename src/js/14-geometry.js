  // ---------- engine self-test (no Claude usage) ----------
  async function runSelfTest() {
    let suite;
    try { suite = JSON.parse(q("#selftest-suite").textContent); } catch (e) { return; }
    const btn = el.selfTestBtn, list = el.selfTestList, sum = el.selfTestSum;
    btn.disabled = true;
    list.hidden = false;
    list.innerHTML = "";
    const rows = suite.map((t) => {
      const li = document.createElement("li");
      li.innerHTML = '<span class="st-res">…</span><span class="st-name"></span><span class="st-time"></span>';
      li.querySelector(".st-name").textContent = (t.engine === "ag" ? "Geometry · " : "Algebra · ") + t.name;
      list.appendChild(li);
      return li;
    });
    sum.textContent = "Loading the engines in your browser (the first time downloads about 43 MB; later visits load from this device)…";
    const t0 = performance.now();
    const loads = await Promise.all([AG, ALG].map(async (E) => { const s0 = performance.now(); try { await E.start(); return ((performance.now() - s0) / 1000).toFixed(1) + " s"; } catch (e) { return "failed: " + (E.error || e.message); } }));
    sum.textContent = "Engines loaded (geometry " + loads[0] + ", algebra " + loads[1] + "). Running the tests…";
    let pass = 0;
    for (let i = 0; i < suite.length; i++) {
      const t = suite[i], li = rows[i];
      li.querySelector(".st-res").textContent = "running";
      const s0 = performance.now();
      const r = await (t.engine === "ag" ? AG : ALG).run(t.job, 240000);
      const secs = (performance.now() - s0) / 1000;
      const ok = r.status === t.expect && (!t.expect_results || JSON.stringify(r.results) === JSON.stringify(t.expect_results))
        && (!t.expect_bash || JSON.stringify((r.results || []).map((x) => x.status)) === JSON.stringify(t.expect_bash));
      if (ok) pass++;
      li.className = ok ? "st-pass" : "st-fail";
      li.querySelector(".st-res").textContent = ok ? "pass" : "FAIL";
      li.querySelector(".st-time").textContent = secs.toFixed(1) + " s";
      if (!ok) {
        const why = document.createElement("span");
        why.className = "st-why";
        why.textContent = "Expected " + t.expect + (t.expect_results ? " " + t.expect_results.join("/") : "") + (t.expect_bash ? " " + t.expect_bash.join("/") : "") + ", got " + r.status + (r.results ? " " + r.results.map((x) => (typeof x === "string" ? x : x.status)).join("/") : "") + (r.message ? ": " + r.message : "");
        li.appendChild(why);
      }
    }
    sum.textContent = pass + " of " + suite.length + " passed in " + ((performance.now() - t0) / 1000).toFixed(0) + " s (engine loading " + loads.join(" / ") + ")." + (pass === suite.length ? " The engines work in this browser." : " Some tests failed; the details are under each one.");
    btn.disabled = false;
    btn.textContent = "Run the test again";
  }

  // ---------- prompts for the geometry engine ----------
  const GEO_AUX_MODEL = true;   // 2.10.0: learned order for the aux-point search (aux_model_data.py, owner's Colab run; gate PASS). false = hand-tuned order
  const AG_LANG = [
    "ALPHAGEOMETRY 2 PREDICATES (point names only; angles are directed angles between LINES, measured mod 180°):",
    "coll a b c …            a, b, c, … are collinear",
    "para a b c d            line ab ∥ line cd",
    "perp a b c d            line ab ⊥ line cd",
    "cong a b c d            |ab| = |cd|",
    "eqangle a b c d e f g h  ∠(ab, cd) = ∠(ef, gh)",
    "aconst a b c d 1pi/3    ∠(ab, cd) = 60°   (write k pi/n, for example 1pi/2, 2pi/3, 1pi/4)",
    "eqratio a b c d e f g h  |ab|/|cd| = |ef|/|gh|",
    "rconst a b c d 1/2      |ab|/|cd| = 1/2",
    "cyclic a b c d …        the points lie on one circle",
    "cyclic_with_centers 1 o a b c   o is the centre of the circle through a, b, c (the number counts the centres)",
    "acompute a b c d        (goal only) the engine finds ∠(ab, cd)",
    "Common translations: midpoint m of ab: coll a m b, cong a m m b. Foot d from a to bc: coll b c d, perp a d b c. Circle with centre o through a and b: cong o a o b. Tangent at a to the circle with centre o, meeting another point t on the tangent: perp o a a t. Bisector ad of angle bac: eqangle a b a d a d a c.",
    "",
    "CONSTRUCTION HELPERS (Python; every point is a 2D numpy array):",
    "Pt(x, y) free point · Mid(a, b) · OnLine(a, b, t) = a + t(b − a) · Foot(p, a, b) foot from p to line ab · Reflect(p, a, b) mirror p in line ab · ReflectPoint(p, c) · Rotate(p, o, deg) · Translate(p, a, b) = p + (b − a) · PerpPoint(p, a, b) = p + (ab turned 90°) · LL(a, b, c, d) intersection of lines ab and cd · Circumcenter(a, b, c) · Orthocenter(a, b, c) · Centroid(a, b, c) · Incenter(a, b, c) · Excenter(a, b, c) (opposite a) · Bisector(a, b, c) a second point on the bisector of angle abc · OnCircle(o, r, deg) point on the circle centre o through r · LC(a, b, o, r, k) intersection k (0 or 1) of line ab with circle (o through r) · LCOther(a, b, o, r, known) the intersection that is not `known` · CC(o1, r1, o2, r2, k) and CCOther(o1, r1, o2, r2, known) for two circles · Tangent(p, o, r, k) touch point of a tangent from p · sqrt, sin, cos, tan (degrees)."
  ].join("\n");

  function agFormalizePrompt(ctx, feedback) {
    return [
      "You translate a plane-geometry problem into the AlphaGeometry 2 language, so that Google DeepMind's AlphaGeometry 2 symbolic engine (DDAR) can try to prove it.",
      "",
      "PROBLEM:", ctx.problem,
      "",
      AG_LANG,
      "",
      "RULES:",
      "- Every given condition must appear in <facts>; the engine knows nothing else. Constructed points need their defining facts too (if d = Foot(a, b, c), add coll b c d, perp a d b c).",
      "- The construction must make every fact true. Put free points at irregular coordinates in about [-1, 1] (like 0.13, 0.91), so the figure has no accidental coincidences. Build special shapes (isosceles, right angles, given angle sizes) only when the problem demands them.",
      "- Point names: a lowercase letter, optionally followed by digits (a, b, h1). Never a helper name.",
      "- Never put a conclusion, or anything equivalent to it, into <facts>. Add no auxiliary points yet.",
      "- USE THE ENGINE FOR EVERY PART IT CAN EXPRESS. Give one <goal> per claim: a part that asks for two things ('BFEC nội tiếp và AFE = ACB') gives two goals; every part a), b), c), … that can be written with the predicates gets its goals. A part asking to find an angle gives an acompute goal.",
      "- Points that a later part introduces ('Kẻ đường kính AS', 'Gọi I là giao điểm …') go into the same construction, with their defining facts; they do not change the earlier parts.",
      "- A part that cannot be written this way (a length or area as a number, a ratio's value, an inequality, max/min, a locus, trigonometry, counting) goes in a <skip> block with a short reason; it is handled by another engine. Never drop a part silently.",
      "- Answer <fit>no</fit> (with <why>) only if NO part can be expressed (3D, counting, pure algebra).",
      "",
      "EXAMPLE (the feet of two altitudes are equidistant from the midpoint of the third side):",
      "<fit>yes</fit>",
      "<plain>Triangle abc with feet d (from b) and e (from c) of two altitudes and m the midpoint of bc. Prove md = me.</plain>",
      "<construction>\na = Pt(0.13, 0.91)\nb = Pt(-0.62, -0.18)\nc = Pt(0.97, -0.21)\nd = Foot(b, a, c)\ne = Foot(c, a, b)\nm = Mid(b, c)\n</construction>",
      "<points>a b c d e m</points>",
      "<facts>coll a c d, perp b d a c, coll a b e, perp c e a b, coll b m c, cong b m m c</facts>",
      "<goal><part>a</part><say>$MD = ME$</say><pred>cong m d m e</pred></goal>",
      "<draw>seg a b; seg b c; seg c a; seg b d; seg c e; seg m d; seg m e</draw>",
      "If the problem also had 'c) Tính $DE$ theo $R$', you would add: <skip><part>c</part><why>a length as a number</why></skip>",
      "",
      feedback ? "YOUR PREVIOUS ATTEMPT FAILED THE ENGINE'S CHECKS. Fix it:\n" + feedback + "\n" : "",
      "OUTPUT only these tags: <fit>, <why> (only if not a fit), <plain>, <construction>, <points>, <facts>, one <goal> per claim (with <part>, <say> in the student's language, <pred>), one <skip> per part that can't be expressed (with <part>, <why>), <draw>.",
      "<draw> lists what to draw for a clear figure, separated by semicolons: seg a b · dash a b · circle o a (centre o through a) · circle3 a b c · right k b a (right-angle mark at k) · line p n k (collinear points: one highlighted line through all) · tick a b 1 (equal segments share a tick count) · angle b a c 1 (equal angles share an arc count). Connect every point you define (an end of a drawn segment or on a drawn circle); draw only what the problem uses. Write <plain> in " + ctx.lang + "."
    ].join("\n");
  }
  function formalText(form, aux) {
    return [
      "Plain description: " + form.plain,
      "Construction:\n" + form.construction + (aux && aux.length ? "\n" + aux.map((a) => a.construction).join("\n") : ""),
      "Points: " + form.points.join(" ") + (aux && aux.length ? " " + aux.map((a) => a.points.join(" ")).join(" ") : ""),
      "Facts: " + form.facts + (aux && aux.length ? ", " + aux.map((a) => a.facts).join(", ") : ""),
      "Goal: " + form.goal
    ].join("\n");
  }
  // The goals of a multi-part problem, as the engine sees them.
  function goalsText(goals) {
    return (goals || []).map((g) => "- part " + (g.part || "?") + ": " + g.pred + (g.say ? " (" + g.say + ")" : "")).join("\n");
  }
  function agAuxPrompt(ctx, form, tried) {
    return [
      "Google DeepMind's AlphaGeometry 2 engine (DDAR) could not prove this geometry problem from its givens. In AlphaGeometry 2, a language model proposes auxiliary points that unlock a proof; you play that role.",
      "",
      "PROBLEM:", ctx.problem,
      "",
      "FORMAL STATEMENT:", formalText(form, []),
      "",
      tried.length ? "AUXILIARY POINTS ALREADY TRIED WITHOUT SUCCESS:\n" + tried.map((a) => "- " + a.points.join(" ") + ": " + a.facts).join("\n") + "\n" : "",
      AG_LANG,
      "",
      "Propose up to 3 different auxiliary constructions, best first. Each adds one or two new points that a strong olympiad solver would draw: a midpoint, a foot, a reflection, a second intersection with a circle, a circumcentre, a parallel through a point, an intersection of two lines, a point making a key cyclic quadrilateral or similar triangle.",
      "Rules: new point names must not clash with existing ones; <facts> contains only the facts that DEFINE the new points (never the conclusion); the construction uses existing points and must make those facts true.",
      "",
      "OUTPUT only, one block per candidate:",
      "<aux><why>one plain sentence: what this point reveals</why><construction>python lines</construction><points>new names</points><facts>defining facts</facts><draw>optional: seg …; circle …</draw></aux>",
      "Write <why> in " + ctx.lang + "."
    ].join("\n");
  }
  function splitNames(s) { return String(s || "").split(/[\s,]+/).map((x) => x.trim()).filter(Boolean); }
  function parseFormal(text) {
    return {
      fit: !/^\s*no/i.test(tag(text, "fit")),
      why: tag(text, "why"),
      plain: tag(text, "plain"),
      construction: tag(text, "construction"),
      points: splitNames(tag(text, "points")),
      facts: tag(text, "facts").replace(/\n/g, " "),
      goals: parseGoals(text),
      skipped: [...text.matchAll(/<skip>([\s\S]*?)<\/skip>/gi)].map((m) => ({ part: tag(m[1], "part"), why: tag(m[1], "why") })).filter((x) => x.part || x.why),
      get goal() { return this.goals.length ? this.goals[0].pred : ""; },
      draw: tag(text, "draw")
    };
  }
  function parseGoals(text) {
    const out = [...text.matchAll(/<goal>([\s\S]*?)<\/goal>/gi)].map((m) => {
      const b = m[1];
      if (/<pred>/i.test(b)) return { part: tag(b, "part"), say: tag(b, "say"), pred: tag(b, "pred").replace(/\n/g, " ").trim() };
      return { part: "", say: "", pred: b.replace(/\n/g, " ").trim() };   // the older single-goal form
    }).filter((g) => g.pred);
    return out.slice(0, 10);
  }
  function parseAux(text) {
    return [...text.matchAll(/<aux>([\s\S]*?)<\/aux>/gi)].map((m) => ({
      why: tag(m[1], "why"), construction: tag(m[1], "construction"), points: splitNames(tag(m[1], "points")),
      facts: tag(m[1], "facts").replace(/\n/g, " "), draw: tag(m[1], "draw")
    })).filter((a) => a.construction && a.points.length);
  }
  function engineFeedback(r) {
    const why = {
      bad_input: "The input could not be read",
      bad_construction: "The construction failed",
      facts_false: "Some facts are false in your constructed figure",
      goal_false: "The goal is false in your constructed figure, so the translation does not match the problem",
      error: "The engine reported an error"
    }[r.status] || r.status;
    return why + ": " + (r.message || "") + (r.coords ? "\nComputed coordinates: " + Object.entries(r.coords).map(([k, v]) => k + "=(" + v.map((x) => x.toFixed(3)).join(", ") + ")").join(" ") : "");
  }

  // ---------- the geometry stage of a run ----------
  const GEO_WORDS = /triangle|circle|quadrilateral|perpendicular|parallel|tangent|circumcircle|incircle|orthocent|midpoint|angle\b|cyclic|tam giác|đường tròn|tứ giác|vuông góc|song song|tiếp tuyến|trung điểm|nội tiếp|ngoại tiếp|góc/i;
  const PROVE_WORDS = /\bprove\b|\bshow that\b|chứng minh|cmr\b|chứng tỏ/i;
  const INEQ_SIGNS = /\\ge|\\le|\\geq|\\leq|≥|≤|>=|<=/;
  function looksIneqProof(ctx) { const t = ctx.problem || ""; return PROVE_WORDS.test(t) && INEQ_SIGNS.test(t); }
  function looksGeometric(ctx) { return ctx.kind === "geometry" || (!ctx.kind && GEO_WORDS.test(ctx.problem || "")); }

  async function geometryStage(R, signal) {
    const ctx = R.ctx;
    R.ag = { status: "working", aux: [], tries: 0 };
    runStage(R, "geometry");
    runStatus(R, "Translating the problem for AlphaGeometry 2 and loading its engine in your browser…");
    AG.start();
    if (PORISM.on) PORISM.start().catch(() => {});
    // the coordinate prover (algebra engine) loads now too, while Claude translates: on a first visit both share one
    // worker, and loading it later, between slices of the auxiliary-point search, would take far longer
    ALG.start();
    if (isSel(R)) renderGeometryPanel(R);
    let form = null, check = null, feedback = "";
    const attempts = 2;
    const base = () => ({ construction: form.construction, points: form.points, facts: form.facts, goal: form.goal });
    // 1) translate every part, then check all goals in one pass of the engine
    for (let attempt = 0; attempt < attempts; attempt++) {
      // Speed: the first translation is done by the fast model; if the engine rejects it, the chosen model takes over.
      const fast = attempt === 0 && isBig(R.model || MODEL);
      const res = await sample(agFormalizePrompt(ctx, feedback), fast ? Object.assign({}, LIGHT, { __run: R.id, effort: "medium", signal }) : modelOptsFor(R, { effort: "medium", signal }));
      form = parseFormal(res.text);
      R.ag.tries = attempt + 1;
      if (!form.fit) { R.ag = { status: "unsupported", message: form.why || "This problem can't be written in AlphaGeometry 2's language." }; break; }
      if (!form.construction || !form.points.length || !form.goals.length) {
        if (form.construction && !form.goals.length && form.skipped.length) { R.ag = { status: "unsupported", message: form.skipped.map((x) => x.part + ") " + x.why).join("; "), skipped: form.skipped }; break; }
        feedback = "Some tags were missing or empty."; continue;
      }
      runStatus(R, "Running AlphaGeometry 2's engine on " + form.goals.length + " goal" + (form.goals.length > 1 ? "s" : "") + (attempt ? " (corrected translation)" : "") + "…");
      check = await AG.run(Object.assign(base(), { mode: "claims", claims: form.goals.map((g) => g.pred), aux: [], closure_seconds: R.quick ? 30 : 60 }), 240000);
      if (signal.aborted) throw { code: "cancelled" };
      if (check.status === "engine_unavailable" || check.status === "timeout") break;
      if (check.status !== "checked") { feedback = engineFeedback(check); check = null; continue; }
      const bad = form.goals.map((g, i) => [g, check.results[i]]).filter(([, r]) => r === "false" || /^bad/.test(r || ""));
      if (bad.length) {
        feedback = bad.map(([g, r]) => "Goal '" + g.pred + "' (part " + (g.part || "?") + ") " + (r === "false" ? "is FALSE in your constructed figure, so the translation of that part does not match the problem" : "could not be read: " + r)).join("\n") +
          (check.coords ? "\nComputed coordinates: " + Object.entries(check.coords).map(([k, v]) => k + "=(" + v.map((x) => x.toFixed(3)).join(", ") + ")").join(" ") : "");
        if (attempt < attempts - 1) { check = null; continue; }
        // last attempt: keep the goals that are right, drop the wrong ones into the skip list
        const keep = form.goals.filter((g, i) => !(check.results[i] === "false" || /^bad/.test(check.results[i] || "")));
        form.skipped = form.skipped.concat(bad.map(([g]) => ({ part: g.part, why: "couldn't be translated reliably" })));
        check.results = check.results.filter((r) => !(r === "false" || /^bad/.test(r || "")));
        check.values = (check.values || []).filter((v, i) => !(bad.some(([g]) => g === form.goals[i])));
        form.goals = keep;
        if (!keep.length) check = null;
      }
      break;
    }
    if (R.ag.status === "unsupported") { finishGeometry(R); return; }
    if (!check) { R.ag = { status: "translate_failed", message: BRAND + "'s translation kept failing the engine's checks: " + feedback.split("\n")[0], form, skipped: form && form.skipped }; finishGeometry(R); return; }
    if (check.status === "engine_unavailable" || check.status === "timeout") { R.ag = { status: check.status, message: check.message, form }; finishGeometry(R); return; }
    const goals = form.goals.map((g, i) => Object.assign({}, g, { status: check.results[i] === "follows" ? "proven" : "not_proven", value_deg: (check.values || [])[i] || null, aux: [], theorem: (check.named || [])[i] || null }));
    R.ag.theorems = (check.theorems || []).slice(0, 6);   // 2.6.0: named theorems the deduction used (theorems.py)
    Object.assign(R.ag, { form, goals, skipped: form.skipped, coords: check.coords, seconds: check.seconds, timeLimited: check.complete === false });
    const refresh = () => {
      const n = goals.filter((g) => g.status === "proven").length;
      R.ag.status = n === goals.length ? "proven" : n ? "partial" : "not_proven";
      if (goals.length === 1) R.ag.value_deg = goals[0].value_deg;
      if (isSel(R)) renderGeometryPanel(R);
    };
    refresh();
    // 1b) exact random verification (exact_check.py): the construction rebuilt at random parameters in exact arithmetic
    //     (integers mod a 127-bit prime) or at 60 digits; a goal true there is certain (error bound < 1e-30), a goal
    //     false there is not a theorem of this construction. Then lemma mining (lemmas.py) on the same figures.
    const synthetic = (g) => g.status === "proven" && !["exact", "coords"].includes(g.method);
    // a goal that failed at a random exact figure is not a theorem of this construction: no search can prove it
    const refuted = (g) => !!(g.exactFalse && g.exact && g.exact.exact);
    const wantSynth = (g) => !refuted(g) && (R.pure ? !synthetic(g) : g.status !== "proven");
    runStatus(R, "Checking every part exactly at random figures…");
    const ex = await AG.run(Object.assign(base(), { mode: "exact", goals: goals.map((g) => g.pred), figures: PORISM.on }), 60000).catch(() => null);
    if (signal.aborted) throw { code: "cancelled" };
    if (ex && ex.status === "done") {
      R.ag.exact = { exact: !!ex.exact, why: ex.why_not_exact || "", rigid: ex.rigid || [], seconds: ex.seconds };
      (ex.results || []).forEach((x, i) => {
        const g = goals[i];
        if (!g) return;
        g.exact = { status: x.status, exact: !!x.exact, error: x.error || null, value_deg: x.value_deg || null };
        if (x.status === "true" && g.status !== "proven") {
          if (x.exact && (!/^acompute\b/.test(g.pred) || x.value_deg)) { g.status = "proven"; g.method = "exact"; if (x.value_deg) g.value_deg = x.value_deg; }
          else g.verified = true;
        }
        if (x.status === "false") g.exactFalse = true;
      });
      refresh();
    }
    runStatus(R, "Looking for the lemmas that hold in the figure…");
    const mineP = AG.run(Object.assign(base(), { mode: "mine", goals: goals.map((g) => g.pred), seconds: 3, closure_seconds: R.quick ? 4 : 8, max_lemmas: 14, max_aux: 6 }), 90000).catch(() => null).then((mined) => {
      if (mined && mined.status === "done" && !signal.aborted) { R.ag.lemmas = mined.lemmas || []; R.ag.mineAux = mined.aux || []; R.ag.lemmaSeconds = mined.seconds; }
    });
    // 1c) porism (07b-porism.js), at the same time as the mining, for the goals DDAR left without a synthetic proof. Its
    //     proof was checked line by line against our givens and our figures; a goal the exact check calls false is never
    //     asked. All proved: no need to wait for the lemmas. Nothing found: at most lateMs later than without it.
    const ask = PORISM.on ? goals.filter((g) => !synthetic(g) && !g.exactFalse) : [];
    R.mining = mineP;          // not saved with the run; the tool geo_ideas waits for it
    let porismDone = !ask.length;
    if (ask.length) {
      const P = porismStage(R, form, ask, ex && ex.status === "done" ? ex : null, check.coords, (g) => {
        if (signal.aborted || g.exactFalse) return;
        g.status = "proven"; g.method = "porism"; refresh();
      }).catch(() => {}).then(() => { porismDone = true; });
      const late = mineP.then(() => new Promise((res) => setTimeout(res, ask.some(wantSynth) ? PORISM.hardMs : PORISM.lateMs)));
      await Promise.race([P, late]);
      if (signal.aborted) throw { code: "cancelled" };
    }
    if (!(ask.length && porismDone && ask.every((g) => g.method === "porism"))) await mineP;
    if (signal.aborted) throw { code: "cancelled" };
    // After an auxiliary point is found for one goal, re-check the others with it (it often helps them too).
    const recheck = async () => {
      const open = goals.filter(wantSynth);
      if (!open.length || !R.ag.aux.length) return;
      const r = await AG.run(Object.assign(base(), { mode: "claims", claims: open.map((g) => g.pred), aux: R.ag.aux }));
      if (r.status !== "checked") return;
      open.forEach((g, i) => { if (r.results[i] === "follows") { g.status = "proven"; delete g.method; g.aux = R.ag.aux.slice(); if (r.values && r.values[i]) g.value_deg = r.values[i]; } });
      if (r.coords) R.ag.coords = r.coords;
    };
    const addAux = (list, g, r) => {
      list.forEach((a) => { if (!R.ag.aux.some((x) => x.construction === a.construction)) R.ag.aux.push(Object.assign({}, a, { forPart: g.part })); });
      g.status = "proven"; g.aux = R.ag.aux.slice(); delete g.method;
      if (r.value_deg) g.value_deg = r.value_deg;
      if (r.coords) R.ag.coords = r.coords;
    };
    // 2a) core engine, algebraic side: the same construction with symbolic coordinates (Wu-style "bash"),
    //     in the algebra worker, at the same time as the auxiliary-point search below
    const openGoals = () => goals.filter((g) => g.status !== "proven" && !refuted(g));
    let bashP = null;
    if (openGoals().length) {
      ALG.start();
      bashP = ALG.run({ mode: "bash", construction: form.construction, facts: form.facts, coords: check.coords, goals: openGoals().map((g) => g.pred), seconds: R.quick ? 20 : 40 }, 120000);
    }
    const applyBash = (b) => {
      if (!b || b.status !== "done") { R.ag.bash = b ? { status: b.status, message: b.message } : null; return; }
      R.ag.bash = { status: "done", seconds: b.seconds };
      (b.results || []).forEach((x) => {
        const g = goals.find((q) => q.pred === x.pred);
        if (!g || g.status === "proven") return;
        if (x.status === "proven" || x.status === "verified") { R.usage = R.usage || { calls: 0, tin: 0, tout: 0, saved: 0 }; R.usage.saved++; }
        if (x.status === "proven") { g.status = "proven"; g.method = "coords"; }
        else if (x.status === "verified") g.verified = true;
      });
    };
    // The coordinate check's results are used as soon as they arrive, so the search below stops for goals it settles.
    let bashDone = !bashP;
    if (bashP) bashP.then((b) => { bashDone = true; if (signal.aborted) return; applyBash(b); refresh(); });
    // 2b) the engine's own search over standard auxiliary points, goal by goal (no Claude usage), in short slices:
    //     between slices it stops once the coordinate check has proved the goal (no 45 s wait for a settled goal)
    const budget = R.quick ? 25 : 45;
    // On a first visit the algebra engine loads in the same worker as the search, and installing it needs the worker
    // between jobs: searching first would hold it back until the search ends. Let it finish loading (at most 20 s).
    if (!bashDone && ALG.state === "loading") {
      runStatus(R, "Loading the coordinate prover in your browser (first time only)…");
      await Promise.race([ALG.start().catch(() => {}), new Promise((res) => setTimeout(res, 20000))]);
      if (signal.aborted) throw { code: "cancelled" };
    }
    for (const g of goals.filter(wantSynth)) {
      if (!wantSynth(g)) continue;
      runStatus(R, "Part " + (g.part || "?") + " isn't proved from the givens alone. The engine is trying standard auxiliary points…");
      // first the points the lemma miner ranked highest (they create the most coincidences in the figure)
      for (const a of (R.ag.mineAux || []).slice(0, 4)) {
        if (!wantSynth(g)) break;
        const nm = ["x1", "x2", "x3", "x4"].find((n) => !form.points.includes(n) && !R.ag.aux.some((q) => q.points.includes(n)));
        if (!nm) break;
        const c = { construction: a.construction.replace(/X/g, nm), points: [nm], facts: a.facts.replace(/X/g, nm), why: a.why, auto: true, draw: "" };
        const r = await AG.run(Object.assign(base(), { goal: g.pred, aux: R.ag.aux.concat([c]), closure_seconds: 8 }), 60000).catch(() => null);
        if (signal.aborted) throw { code: "cancelled" };
        if (r && r.status === "proven") { addAux([c], g, r); await recheck(); refresh(); }
      }
      // a goal already certified (exact check, coordinates) only lacks a synthetic proof (pure option): a shorter search
      const share = Math.round(budget / Math.max(1, goals.filter(wantSynth).length));
      const end = Date.now() + 1000 * (g.status === "proven" ? Math.max(8, Math.round(share / 2)) : Math.max(15, share));
      let start = 0, tried = 0, slice = 1.5, r = null;
      while (wantSynth(g)) {
        const left = (end - Date.now()) / 1000;
        if (left < 1) break;
        r = await AG.run(Object.assign(base(), { goal: g.pred, mode: "auto", aux: R.ag.aux, aux_model: GEO_AUX_MODEL, start, seconds: Math.min(slice, left), limit: left }), 200000);
        if (signal.aborted) throw { code: "cancelled" };
        tried += r.tried || 0;
        if (r.status === "proven") { if (wantSynth(g)) { addAux(r.aux, g, r); await recheck(); } break; }
        if (r.status !== "not_proven" || r.next == null || r.next >= (r.candidates || 0)) break;
        // short slices while the coordinate check is pending (on a first visit it shares this worker, and may still be
        // loading between slices), longer ones after it has answered
        start = r.next; slice = bashDone ? Math.min(6, slice * 2) : 1.5;
      }
      g.auto = { tried, status: r ? r.status : "not_proven" };
      R.ag.auto = { tried: ((R.ag.auto && R.ag.auto.tried) || 0) + tried };
      refresh();
    }
    // wait for the coordinate check only while it can still settle something
    if (!bashDone && openGoals().length) { runStatus(R, "Finishing the exact coordinate check…"); await bashP; refresh(); }
    // 2c) a synthetic proof through the mined lemmas (lemmas.py run_chain): which lemmas make DDAR prove the goal, and
    //     which of those DDAR proves from the givens (maybe with an auxiliary point). For the pure-geometry option and
    //     Deep thinking, where a synthetic route matters most.
    if (R.pure || R.mode === "deep") {
      for (const g of goals.filter(wantSynth)) {
        runStatus(R, "Part " + (g.part || "?") + ": looking for a synthetic route through the lemmas…");
        const ch = await AG.run(Object.assign(base(), { mode: "chain", goal: g.pred, aux: R.ag.aux, seconds: R.quick ? 8 : 15 }), 120000).catch(() => null);
        if (signal.aborted) throw { code: "cancelled" };
        if (ch && (ch.status === "synthetic" || ch.status === "lemmas")) {
          g.chain = { status: ch.status, steps: ch.steps || [] };
          if (ch.status === "synthetic" && (g.status !== "proven" || g.method)) { g.status = "proven"; g.method = "chain"; }
        }
        refresh();
      }
    }
    // 3) Claude proposes auxiliary points only for goals nothing has settled yet (saves tokens)
    let rounds = R.quick ? 0 : 1;
    const tried = [];
    for (const g of goals.filter((q) => wantSynth(q) && !q.verified && !(q.chain && q.chain.status === "synthetic"))) {
      for (let round = 1; wantSynth(g) && rounds > 0 && round <= 2; round++) {
        rounds--;
        runStatus(R, "Part " + (g.part || "?") + " needs auxiliary points. " + BRAND + " proposes constructions, the engine tests each one…");
        const gform = Object.assign({}, form, { goal: g.pred, plain: form.plain + " (now: part " + (g.part || "?") + ", " + (g.say || g.pred) + ")" });
        const res = await sample(agAuxPrompt(ctx, gform, tried), modelOptsFor(R, { effort: "medium", signal, cache: false }));
        const cands = parseAux(res.text).slice(0, 3);
        if (!cands.length) continue;
        let won = null;
        for (const c of cands) {
          const r = await AG.run(Object.assign(base(), { goal: g.pred, aux: R.ag.aux.concat([c]) }));
          if (signal.aborted) throw { code: "cancelled" };
          if (r.status === "proven") { won = { list: [c], r }; break; }
          if (r.status === "engine_unavailable" || r.status === "timeout") break;
          if (r.status === "not_proven") tried.push(c);
        }
        if (!won && cands.length > 1) {
          const usable = cands.filter((c) => tried.includes(c));
          if (usable.length > 1) {
            const r = await AG.run(Object.assign(base(), { goal: g.pred, aux: R.ag.aux.concat(usable) }));
            if (r.status === "proven") won = { list: usable, r };
          }
        }
        if (won) { addAux(won.list, g, won.r); await recheck(); }
        refresh();
      }
    }
    refresh();
    finishGeometry(R);
  }
  function finishGeometry(R) {
    R.ctx.agText = agSummaryForPrompts(R.ag);
    if (isSel(R)) renderGeometryPanel(R);
    saveRunSoon(R);
  }
  function agSummaryForPrompts(ag) {
    if (!ag || !ag.form || !["proven", "not_proven", "partial"].includes(ag.status)) return "";
    const goals = ag.goals || [{ part: "", pred: ag.form.goal, status: ag.status, value_deg: ag.value_deg, aux: ag.aux || [] }];
    const lines = ["GEOMETRY ENGINE RESULT (Google DeepMind's AlphaGeometry 2 symbolic engine, DDAR, run on Claude's formal translation of the problem, part by part):", formalText(ag.form, ag.aux || []), "Goals:"];
    goals.forEach((g) => {
      const head = "- Part " + (g.part || "?") + ": " + (g.say ? g.say + " (" + g.pred + ")" : g.pred) + " → ";
      if (g.status === "proven" && g.value_deg) lines.push(head + "the engine CERTIFIED the directed angle = " + g.value_deg + "° (mod 180°); your answer must match it (the undirected angle is that value or 180° minus it; decide from the figure).");
      else if (g.status === "proven" && g.method === "coords") lines.push(head + "PROVEN TRUE by an exact coordinate computation (no synthetic proof found by the engine). Write a synthetic proof the student can follow; coordinates are a last resort.");
      else if (g.status === "proven" && g.method === "exact") lines.push(head + "CERTAINLY TRUE: the figure was rebuilt at random positions in exact arithmetic and the statement held every time (no synthetic proof found by the engine yet). Write a synthetic proof the student can follow; the lemmas below are the stepping stones.");
      else if (g.status === "proven" && g.method === "porism") lines.push(head + "PROVEN synthetically, every step checked" + (g.porism && g.porism.beyond ? ", with a theorem outside what the student has learnt: find another way." : "."));
      else if (g.status === "proven" && g.method === "chain") lines.push(head + "PROVEN synthetically by the engine through the lemmas listed under 'Synthetic route'.");
      else if (g.status === "proven") lines.push(head + "PROVEN" + (g.aux && g.aux.length ? " with the auxiliary point(s) " + g.aux.map((a) => a.points.join(", ")).join("; ") : " from the givens alone") + (g.theorem ? "; this is " + g.theorem.name + " (points " + g.theorem.points.join(", ") + "): a well-known theorem the solution may cite" : "") + ".");
      else if (g.verified) lines.push(head + "TRUE: confirmed at random figures to 22+ digits (no symbolic proof yet). Prove it with care.");
      else if (g.exactFalse) lines.push(head + "FALSE in general figures of this construction (it held only in the drawn one): the translation or the statement is suspect; check the problem's hypotheses carefully.");
      else lines.push(head + "NOT PROVEN by the engine within its search (this does not make it false; prove it with extra care).");
      if (g.method === "porism") lines.push(...porismPrompt(g));
      if (g.chain && (g.chain.steps || []).length) {
        lines.push("  Synthetic route for part " + (g.part || "?") + (g.chain.status === "synthetic" ? " (every step checked by the deduction engine)" : " (the goal follows from these lemmas by the deduction engine; steps marked OPEN still need your own proof)") + ":");
        g.chain.steps.forEach((st, i) => lines.push("   " + (i + 1) + ". " + st.text + " (" + st.lemma + ") — " + (st.by === "ddar" ? "follows from the givens and the steps before" : st.by === "aux" ? "follows with the auxiliary point " + ((st.aux && st.aux.why) || (st.aux && st.aux.construction) || "") : "OPEN: true (checked exactly) but not derived by the engine")));
        lines.push("   then the goal follows.");
      }
    });
    if ((ag.theorems || []).length) lines.push("Named theorems the deduction engine used here (premises proven from the givens): " + ag.theorems.map((t) => t.name + " (" + t.points.join(", ") + (t.fact ? ": " + t.fact : "") + ")").join("; ") + ".");
    const shown = (g) => g.method === "porism" && !(g.porism || {}).beyond;
    if (goals.some(shown)) lines.push("(Checked proofs are private: the solution must stand on its own; write ordinary angles for ∡, the angle between two lines, and take a shorter human argument when there is one.)");
    // with a checked proof for everything DDAR left open, the list of lemmas would only add tokens
    const routed = goals.some(shown) && goals.every((g) => shown(g) || (g.status === "proven" && !g.method));
    if (!routed && (ag.lemmas || []).length) {
      lines.push("LEMMAS THAT HOLD IN THIS FIGURE (found by testing every relation among the points at random exact figures; all are TRUE, none follows directly from the givens by the deduction engine; private stepping stones for you, never mention how they were found; a lemma you use still needs its own proof in the solution):");
      ag.lemmas.slice(0, 12).forEach((l) => lines.push("- " + l.text + (l.pred ? " (" + l.pred + ")" : "")));
    }
    if (!routed && (ag.mineAux || []).length) {
      lines.push("Auxiliary points that create the most coincidences in this figure (may unlock the lemmas): " + ag.mineAux.slice(0, 3).map((a) => a.why + (a.relations && a.relations.length ? " [" + a.relations.slice(0, 3).join("; ") + "]" : "")).join(" · ") + ".");
    }
    (ag.aux || []).forEach((a) => lines.push("Auxiliary " + a.points.join(", ") + ": " + a.facts + (a.why ? " — " + a.why : "") + (a.forPart ? " (found for part " + a.forPart + ")" : "")));
    if ((ag.aux || []).length) lines.push("These auxiliary points show that a proof exists; use them only if they give the SHORTEST proof. A transformation or a classical lemma that avoids extra points is better.");
    if ((ag.skipped || []).length) lines.push("Parts the geometry engine could not express (handled separately): " + ag.skipped.map((x) => (x.part || "?") + ") " + (x.why || "")).join("; ") + ".");
    lines.push("The engine confirms statements but does not write proofs; write the shortest clear human proof for every part.");
    return lines.join("\n");
  }

  // ---------- checking the written proof's key steps with the engine ----------
  function claimsPrompt(ctx, ag, solution) {
    return [
      "A geometry problem was translated into the AlphaGeometry 2 language, and a solution was written in words. Pick out the solution's key intermediate claims so the engine can check each one in the figure.",
      "",
      "FORMAL STATEMENT (use exactly these lowercase point names):", formalText(ag.form, ag.aux || []),
      "",
      "SOLUTION:", solution.slice(0, 12000),
      "",
      AG_LANG,
      "",
      "TASK: list up to 8 claims the solution states or relies on (cyclic quadrilaterals, equal angles, parallel or perpendicular lines, equal lengths, equal ratios, collinear points, the final conclusion). Each must be ONE predicate from the list above. Translate the solution's point names into the formal names; if a name means the same point, use the formal one.",
      "If the solution introduces points that are not in the formal statement and its claims need them, define those points in one <newpoints> block, with the same rules as a construction: helpers on existing points, only the facts that define the new points. Otherwise leave <newpoints> out.",
      "Skip claims that cannot be written as a predicate (areas, numeric lengths, trigonometry).",
      "",
      "OUTPUT only:",
      "<newpoints><construction>python lines</construction><points>names</points><facts>defining facts</facts></newpoints>   (optional)",
      "<claim><step>the solution's step number, or a 2–4 word label</step><say>the claim in plain words, with $...$ math</say><pred>one predicate</pred></claim>   (one per claim)",
      "Write <say> in " + ctx.lang + "."
    ].join("\n");
  }
  function parseClaims(text) {
    const npm = text.match(/<newpoints>([\s\S]*?)<\/newpoints>/i);
    const np = npm ? { construction: tag(npm[1], "construction"), points: splitNames(tag(npm[1], "points")), facts: tag(npm[1], "facts").replace(/\n/g, " "), why: "Point used in the written solution", draw: "" } : null;
    const claims = [...text.matchAll(/<claim>([\s\S]*?)<\/claim>/gi)].map((m) => ({
      step: tag(m[1], "step"), say: tag(m[1], "say"), pred: tag(m[1], "pred").replace(/\n/g, " ").trim()
    })).filter((c) => c.pred).slice(0, 8);
    return { newpoints: np && np.construction && np.points.length ? np : null, claims };
  }
