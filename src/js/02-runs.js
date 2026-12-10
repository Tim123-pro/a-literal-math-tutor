  // ---------- runs: one per problem ----------
  // A run holds everything about one problem. The Solve page shows the selected run;
  // `view` and `current` always point at the selected run's view and inputs.
  const runs = [];
  let selRun = null;
  let view = null, current = null;
  const MAX_PARALLEL = 2;

  function newView() {
    return {
      profile: null, plan: null, tracks: [], done: new Set(), review: new Set(), mcqs: [],
      answered: 0, correct: 0, planPending: false, quizPending: false,
      pos: { t: 0, s: 0 }, activeQ: 0, sectionPractice: {}, cardCache: new Map()
    };
  }
  function newRun(fields) {
    return Object.assign({
      id: "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      title: "", createdAt: Date.now(), status: "queued",
      stage: "", stageLabel: "", progress: 0, statusText: "", statusError: false,
      ctx: { problem: "", problemRaw: "", bg: "", stuck: "", lang: "English", solution: "", profile: null, profileText: "", plan: null },
      view: newView(),
      badge: null, solMeta: "", checks: "", issues: "", issuesLabel: "", checkSummary: "", sources: null, toolLog: [],
      model: MODEL, useWeb: true, ctl: null, demo: false, mechMap: [], chatTurns: []
    }, fields || {});
  }
  const isSel = (R) => R === selRun;
  function modelOptsFor(R, extra) {
    const id = (R && R.model) || MODEL;
    const m = MODELS.find((x) => x.id === id) || MODELS[0];
    const o = m.id === "inherit" ? { modelTier: "inherit" } : { model: m.id, modelTier: m.tier };
    if (R && R.id) o.__run = R.id;
    return Object.assign(o, extra || {});
  }
  // Small jobs go to Sonnet when the chosen model is a large one and "Save usage" is on.
  const LIGHT = { model: "claude-sonnet-5-5", modelTier: "default" };
  function isBig(id) { return /opus|fable/.test(id || ""); }
  function wantLight(R) { return R ? R.saveUsage !== false : !!(el.saveUsage && el.saveUsage.checked); }
  function lightOptsFor(R, extra) {
    const id = (R && R.model) || MODEL;
    if (wantLight(R) && isBig(id)) return Object.assign({}, LIGHT, R && R.id ? { __run: R.id } : {}, extra || {});
    return modelOptsFor(R, extra);
  }
  function lightOpts(extra) { return lightOptsFor(null, extra); }
  // Quick mode: plan and steps also use the light model, with less effort.
  function heavyOptsFor(R, extra) {
    if (R && R.quick) return lightOptsFor(R, Object.assign({}, extra, { effort: "low" }));
    return modelOptsFor(R, extra);
  }
  function modelNameFor(R) { const m = MODELS.find((x) => x.id === ((R && R.model) || MODEL)) || MODELS[0]; return m.name; }
  function answeredByFor(R, res) {
    const m = MODELS.find((x) => x.id === R.model) || MODELS[0];
    if (m.id === "inherit") return "Answered by the model you use in Claude";
    return res && res.modelApplied ? "Answered by " + m.name : m.name + " wasn't available on your plan, so the closest model answered";
  }

  // ---------- rendering the selected run ----------
  function selectRun(R, tab) {
    selRun = R; view = R.view; current = R.ctx;
    if (!view.cardCache) view.cardCache = new Map();
    chatTurns = R.chatTurns;
    rebuildChatLog();
    el.banner.hidden = !R.demo;
    renderSolutionPanel(R);
    renderGeometryPanel(R);
    renderAlgebraPanel(R);
    renderSolverPanel(R);
    renderStepsPanel(R);
    q("#gradeMax").value = "";
    renderGrade(R);
    renderPractice(R);
    renderGuide(R);
    renderProfile(view.profile);
    showFocus(R.ctx.stuck);
    el.startBox.hidden = !(view.plan && view.plan.start);
    if (!el.startBox.hidden) setMD(el.startText, view.plan.start);
    el.rawBox.hidden = true;
    renderOverview();
    showNode(view.pos);
    rebuildQuiz();
    renderProgress();
    renderQueue();
    renderCoach(R);
    applyStudyVeil(R);
    renderWalk(R);
    renderUsage(R);
    if (tab) selectTab(tab);
  }
  function solOpts(R) { return R.ctx.examStyle ? { breaks: true, caption: isVi(R) ? "Hình vẽ" : "Figure" } : { caption: isVi(R) ? "Hình vẽ" : "Figure" }; }
  function isVi(R) { return /Vietnamese/.test((R && R.ctx && R.ctx.lang) || ""); }
  function updateSolTools(R) {
    el.solution.classList.toggle("exam", !!(R && R.ctx.examStyle));
    el.solTools.hidden = !(R && R.ctx.solution && R.solutionFinal);
    if (el.pathBtn) { el.pathBtn.hidden = !(R && R.pathDeferred && R.solutionFinal); el.pathBtn.disabled = !!(R && R.pathBusy); el.pathBtn.textContent = isVi(R) ? "Tạo lộ trình học" : "Build the learning path"; }
    el.pdfBtn.textContent = isVi(R) ? "Tải bài làm (PDF)" : "Download PDF";
  }
  function renderSolutionPanel(R) {
    const sol = R.ctx.solution;
    updateSolTools(R);
    if (sol) { setMD(el.solution, sol, false, solOpts(R)); if (R.solutionFinal) attachSolutionPractice(R); }
    else el.solution.innerHTML = '<p class="footnote">' + escapeHtml(R.status === "queued" ? "Waiting for its turn. Two problems are solved at a time." : R.status === "error" || R.status === "stopped" ? "No solution yet." : "Reading your background first…") + "</p>";
    if (R.badge) setBadge(R.badge.kind, R.badge.text); else { el.solBadge.hidden = true; }
    el.solMeta.textContent = R.solMeta || "";
    el.checkSummary.textContent = R.checkSummary || "";
    if (R.checks || R.issues) showVerdict({ checks: R.checks, issues: R.issues }, R.issuesLabel);
    else { el.issuesBox.innerHTML = ""; el.issuesBox.className = "md issues"; el.checksBox.innerHTML = '<p class="footnote">Not checked yet.</p>'; }
    if (R.sources) renderSourceGroups(R.sources); else el.sourcesBox.innerHTML = '<p class="footnote">Not run.</p>';
    renderToolLog(R);
    renderFastNote(R);
    deepRender(R);
    applyStudyVeil(R);
  }
  function renderToolLog(R) {
    el.toolLog.innerHTML = "";
    R.toolLog.forEach((line) => {
      const li = document.createElement("li");
      li.innerHTML = '<span class="tname"></span> · <span class="tres"></span>';
      li.querySelector(".tname").textContent = line[0];
      li.querySelector(".tres").textContent = line[1];
      el.toolLog.appendChild(li);
    });
    el.toolBlock.hidden = !R.toolLog.length;
  }
  function rebuildQuiz() {
    el.quiz.innerHTML = "";
    el.quizSum.hidden = true; el.quizSum.innerHTML = "";
    view.mcqs.forEach((m, i) => el.quiz.appendChild(mcqCard(m, i)));
    if (!view.mcqs.length) {
      if (view.quizPending || (selRun && selRun.status === "running")) placeholder(el.quiz, "mcqPh", "The quiz is written after the plan.");
      else el.quiz.innerHTML = '<p class="footnote">No quiz yet.</p>';
    }
    updateScore();
  }
  function renderProgress() {
    const R = selRun;
    const show = R && !R.demo && (R.status === "running" || R.status === "queued" || R.statusText);
    el.runBar.hidden = !show;
    if (!show) return;
    const active = R.status === "running" || R.status === "queued";
    el.progress.hidden = !active;
    el.progressFill.style.width = Math.round((R.status === "queued" ? 0.02 : R.progress) * 100) + "%";
    el.progressText.textContent = R.status === "queued" ? "Waiting for its turn" : R.stageLabel;
    el.runStatus.textContent = R.statusText || "";
    el.runStatus.classList.toggle("error", !!R.statusError);
    el.stopBtn.hidden = !active;
  }
  function renderQueue() {
    const list = runs.filter((r) => !r.demo);
    el.queue.hidden = !list.length;
    el.qlist.innerHTML = "";
    list.forEach((r) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "qchip" + (r === selRun ? " sel" : "") + " st-" + r.status;
      b.setAttribute("aria-pressed", String(r === selRun));
      b.innerHTML = '<span class="qdot" aria-hidden="true"></span><span class="qtitle"></span><span class="qsub"></span>';
      const t = b.querySelector(".qtitle");
      t.innerHTML = mdToHtml(r.title || "Problem", true);
      typesetEl(t);
      b.querySelector(".qsub").textContent =
        r.status === "queued" ? "Waiting" : r.status === "running" ? (r.stageLabel ? r.stageLabel.split(" · ")[0] : "Starting") :
        r.status === "done" ? "Done" : r.status === "error" ? "Failed" : "Stopped";
      b.addEventListener("click", () => { selectRun(r); showPage("solve"); });
      el.qlist.appendChild(b);
    });
  }

  // ---------- per-run stage and status ----------
  const STAGES = { algebra: [2, "Checking with the algebra engine"], geometry: [2, "Proving with AlphaGeometry 2"], background: [1, "Reading your background"], solve: [2, "Solving"], verify: [3, "Checking every step"], plan: [4, "Planning the theorems"], tracks: [5, "Writing the steps"] };
  function runStage(R, name, label) {
    const k = STAGES[name][0];
    R.stage = name;
    R.progress = (k - 0.5) / 5;
    R.stageLabel = k + " of 5 · " + (label || STAGES[name][1]);
    if (isSel(R)) renderProgress();
    renderQueue();
  }
  function runStatus(R, text, isErr) {
    R.statusText = text || ""; R.statusError = !!isErr;
    if (isSel(R)) renderProgress();
  }

  // ---------- applying streamed plan and track text to a run ----------
  function applyPlan(R, text, final) {
    const v = R.view;
    const p = parsePlan(text);
    const before = v.plan ? v.plan.theorems.length : 0;
    v.planPending = !final && !p.finish;
    v.plan = { start: p.start, theorems: p.theorems, finish: p.finish };
    const firstNewQ = v.mcqs.length;
    for (let i = v.mcqs.length; i < p.mcqs.length; i++) v.mcqs.push(p.mcqs[i]);
    v.quizPending = !final;
    if (!isSel(R)) return p;
    if (p.start && el.startBox.hidden) { setMD(el.startText, p.start); el.startBox.hidden = false; }
    for (let i = firstNewQ; i < v.mcqs.length; i++) { placeholder(el.quiz, "mcqPh", null); el.quiz.appendChild(mcqCard(v.mcqs[i], i)); }
    placeholder(el.quiz, "mcqPh", !final && !v.mcqs.length ? "The quiz is being written…" : null);
    el.quiz.querySelectorAll('[data-act="nextq"]').forEach((b) => labelNextQ(b, +b.closest(".mcq").dataset.i));
    const count = v.plan.theorems.length;
    if (before !== count || final) {
      renderOverview();
      if (!before && count) showNode({ t: 0, s: 0 });
      else updateStepNav();
    }
    if (!count) showNode(v.pos);
    updateScore();
    return p;
  }
  function applyTrack(R, t, text, final) {
    const v = R.view;
    const tr = v.tracks[t];
    if (!tr) return;
    const parsed = parseTrack(text);
    let added = false;
    for (let i = tr.steps.length; i < parsed.steps.length; i++) { tr.steps.push(parsed.steps[i]); added = true; }
    if (final) tr.status = tr.steps.length ? "done" : "error";
    if (!isSel(R) || !(added || final)) return;
    renderOverview();
    if (v.pos.t === t && (el.stepView.dataset.pending === t + "-" + v.pos.s || final)) {
      if (tr.steps[v.pos.s] || final) showNode(v.pos);
    } else updateStepNav();
  }

  // ---------- cached background profiles (same background + language → reuse for 30 days) ----------
  const PROFILE_KEY = "mpt-profiles-v1";
  const PROFILE_DAYS = 30;
  const profileInflight = new Map();
  // A profile built with a curriculum web search is never reused in no-web mode (and the reverse).
  function profileKey(bg, lang, web) { return (web ? "w|" : "n|") + lang + "|" + String(bg || "").toLowerCase().replace(/\s+/g, " ").trim(); }
  function profileCacheAll() {
    try { return JSON.parse(localStorage.getItem(PROFILE_KEY) || "{}") || {}; } catch (e) { return {}; }
  }
  function profileCacheGet(bg, lang, web) {
    if (!String(bg || "").trim()) return null;
    const hit = profileCacheAll()[profileKey(bg, lang, web)];
    if (!hit || Date.now() - hit.t > PROFILE_DAYS * 864e5) return null;
    return hit.profile;
  }
  function profileCachePut(bg, lang, profile, web) {
    if (!String(bg || "").trim() || !profile || !profile.knows) return;
    try {
      const all = profileCacheAll();
      all[profileKey(bg, lang, web)] = { t: Date.now(), profile: Object.assign({}, profile, { gaps: "" }) };
      const keys = Object.keys(all).sort((a, b) => all[b].t - all[a].t).slice(0, 20);
      localStorage.setItem(PROFILE_KEY, JSON.stringify(Object.fromEntries(keys.map((k) => [k, all[k]]))));
    } catch (e) { /* storage full or blocked: no cache */ }
  }

  // ---------- the pipeline for one problem ----------
  async function readBackground(R, signal) {
    const ctx = R.ctx;
    const web = R.useWeb && mcp && webReady;
    // the student's documents (if any) decide what they know: their summaries replace the curriculum search
    await matsPrepare(ctx);
    const bgK = ctx.bg + (ctx.matsDigest && ctx.mats ? "|mats:" + ctx.mats.key : "");
    const key = profileKey(bgK, ctx.lang, web);
    const cached = profileCacheGet(bgK, ctx.lang, web) || null;
    runStage(R, "background");
    runStatus(R, web ? "Reading your background and searching the web…" : "Reading your background…");
    let problemSearch = null, curriculumSearch = null;
    if (web) {
      let plan = null;
      try { plan = await sample.json(queryPrompt(ctx.problemRaw, ctx.bg, false), { modelTier: "quick", signal }); }
      catch (e) { if (e && e.code === "cancelled") throw e; plan = null; }
      const clean = (a) => (Array.isArray(a) ? a : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 4);
      let pq = clean(plan && plan.problem_queries);
      if (!pq.length && ctx.problemRaw) pq = [ctx.problemRaw.replace(/[$\\{}]/g, " ").replace(/\s+/g, " ").trim().slice(0, 90)];
      const cq = ctx.bg && !ctx.matsDigest && !cached && !profileInflight.has(key) ? clean(plan && plan.curriculum_queries) : [];
      const pObj = (plan && plan.problem_objective) ? String(plan.problem_objective).slice(0, 400) : "Find a worked solution and the final answer to: " + ctx.problemRaw.slice(0, 300);
      const cObj = (plan && plan.curriculum_objective) ? String(plan.curriculum_objective).slice(0, 400) : "Mathematics topics covered by this curriculum: " + ctx.bg.slice(0, 200);
      [problemSearch, curriculumSearch] = await Promise.all([
        pq.length ? searchWeb(pObj, pq, signal, R.model) : null,
        cq.length ? searchWeb(cObj, cq, signal, R.model) : null
      ]);
      const strip = (r) => r ? r.results.map((x) => ({ url: x.url, title: x.title })) : [];
      R.sources = [
        { title: "About the problem.", note: problemSearch ? (problemSearch.error || " Searched: " + problemSearch.queries.join(" · ")) : " No search ran.", results: strip(problemSearch) },
        { title: "About your curriculum.", note: curriculumSearch ? (curriculumSearch.error || " Searched: " + curriculumSearch.queries.join(" · ")) : (ctx.bg ? (cached || profileInflight.has(key) ? " Reused what was found for the same background earlier." : " No search ran.") : " No background given."), results: strip(curriculumSearch) }
      ];
    } else {
      R.sources = [{ title: "Web sources.", note: R.quick ? " Quick mode: no web search." : R.useWeb ? " Web search isn't connected for this page, so no search ran." : " Web search was turned off for this run.", results: [] }];
    }
    if (isSel(R)) renderSourceGroups(R.sources);

    let profile = null;
    if (cached) profile = Object.assign({}, cached, { cached: true });
    else if (profileInflight.has(key)) {
      try { profile = await profileInflight.get(key); if (profile) profile = Object.assign({}, profile, { gaps: "", cached: true }); } catch (e) { profile = null; }
    }
    if (!profile && !noBackground(ctx)) {
      const job = (async () => {
        const res = await sample(profilePrompt(ctx.problemRaw, ctx.bg, ctx.lang, curriculumSearch && curriculumSearch.text, ctx.matsDigest), lightOptsFor(R, { effort: "medium", signal }));
        return parseProfile(res.text);
      })();
      if (bgK) profileInflight.set(key, job);
      try {
        profile = await job;
        if (profile && profile.knows) profileCachePut(bgK, ctx.lang, profile, web);
      } catch (e) {
        if (e && (e.code === "cancelled" || isPermanent(e.code) || e.code === "rate_limited")) throw e;
      } finally { profileInflight.delete(key); }
    }
    if (!profile && noBackground(ctx)) profile = defaultProfile(ctx);
    if (!profile || !profile.knows) profile = defaultProfile(ctx);
    R.view.profile = ctx.matsDigest && ctx.mats ? Object.assign({}, profile, { summary: (profile.summary || "") + " " + uiL("(Theo tài liệu của bạn: ", "(From your documents: ") + ctx.mats.names.join(", ") + ")" }) : profile;
    ctx.profile = profile;
    ctx.profileText = profileToText(profile);
    if (isSel(R)) renderProfile(R.view.profile);
    return problemSearch && problemSearch.text ? problemSearch.text : null;
  }

  // the profile when none was worked out: no limits (empty background, no documents), or the student's own words
  function defaultProfile(ctx) {
    if (noBackground(ctx) && ctx.keyStyle) return { summary: uiL("Phần “Những gì bạn đã học” đang trống, nên bài được giải bằng kiến thức lớp 9 (THCS), như đáp án thi vào lớp 10.", "“What you already know” is empty, so the problem is solved with grade-9 mathematics (THCS), like the grade-10 entrance exam answer key."), knows: uiL("- Kiến thức Toán lớp 9 (THCS): căn thức, hằng đẳng thức, phương trình bậc hai và định lí Vi-ét, hệ phương trình, hàm số $y = ax + b$ và $y = ax^2$, bất đẳng thức Cô-si, hình học phẳng THCS (tam giác đồng dạng, hệ thức lượng, đường tròn, tứ giác nội tiếp)", "- Grade-9 mathematics (THCS): roots, identities, quadratic equations and Vieta, systems, the functions y = ax + b and y = ax², AM–GM, THCS plane geometry (similar triangles, right-triangle relations, circles, cyclic quadrilaterals)"), gaps: uiL("- Đạo hàm, vectơ, tọa độ, định lí sin và côsin, dấu tam thức bậc hai, mũ và lôgarit (chưa học)", "- Derivatives, vectors, coordinates, the laws of sines and cosines, the sign of a quadratic trinomial, exponentials and logarithms (not learnt yet)"), conventions: "", assumed: uiL("Học sinh lớp 9 ở Việt Nam (mặc định của cách trình bày Đáp án thi vào lớp 10)", "A grade-9 student in Vietnam (the default of the grade-10 answer-key style)") };
    if (noBackground(ctx)) return { summary: uiL("Phần “Những gì bạn đã học” đang trống, nên bài được giải bằng cách hiệu quả và phù hợp nhất, không giới hạn kiến thức.", "“What you already know” is empty, so the problem is solved the most effective and suitable way, with no limit on methods."), knows: "- Any mathematics, at any level (no limits set)", gaps: "", conventions: "", assumed: "Nothing" };
    return { summary: ctx.bg ? "Based on what you wrote: " + ctx.bg.slice(0, 160) : "No background given, so I assume a strong high-school student.", knows: ctx.bg ? "- " + ctx.bg : "", gaps: "", conventions: "", assumed: "" };
  }
  function engineCertified(R) {
    const ag = R.ag, al = R.alg, sv = R.solver;
    if (sv && sv.results && sv.results.length && !ag && sv.results.every((r) => solverLevel(r) === "EXACT")) return true;
    if (stepsAllGood(R)) return true;
    if (ag && ag.status === "proven" && !(ag.skipped || []).length) return true;
    if (al && al.status === "proven" && !(ag && ag.form && ag.status !== "proven")) return true;
    return false;
  }
  async function verifyFor(R, solution, research, signal) {
    // the step check already tested every claim: unless it found trouble, a light second reading is enough
    const stepsClean = R.steps && R.steps.steps && R.steps.steps.some((st) => st.status !== "skip") && !stepsBad(R).length;
    const cert = (engineCertified(R) || stepsClean) && wantLight(R) && isBig(R.model || MODEL);
    const opts = cert ? Object.assign({}, LIGHT, { __run: R.id, effort: "medium", signal }) : modelOptsFor(R, { effort: "high", signal });
    if (canTools) opts.tools = makeTools((name, summary) => { R.toolLog.push([name, summary]); if (isSel(R)) renderToolLog(R); });
    const res = await sample(verifyPrompt(R.ctx, solution, research, canTools), opts);
    const text = res.text;
    const verdictRaw = lastTag(text, "verdict").toUpperCase();
    return {
      ok: /CORRECT/.test(verdictRaw) && !/WRONG|INCORRECT/.test(verdictRaw),
      parsed: !!verdictRaw,
      checks: lastTag(text, "checks"),
      issues: lastTag(text, "issues"),
      corrected: lastTag(text, "corrected")
    };
  }
  function setRunVerdict(R, v, label) {
    R.checks = v.checks; R.issues = v.issues; R.issuesLabel = label || "";
    if (isSel(R)) showVerdict(v, label);
  }
  function setRunBadge(R, kind, text) { R.badge = { kind, text }; if (isSel(R)) setBadge(kind, text); }
  function setRunSolution(R, text, final) {
    text = stripToolTalk(cleanFiller(text));
    R.ctx.solution = text;
    R.solutionFinal = !!final;
    if (isSel(R)) { updateSolTools(R); setMD(el.solution, text, false, solOpts(R)); if (final) { attachSolutionPractice(R); renderCoach(R); applyStudyVeil(R); renderWalk(R); renderGuide(R); } }
  }

  async function writeTrack(R, t, signal) {
    const v = R.view;
    const tr = v.tracks[t];
    tr.status = "writing"; tr.steps = []; tr.error = null;
    [...v.cardCache.keys()].forEach((k) => { if (k.startsWith(t + "-")) v.cardCache.delete(k); });
    if (isSel(R)) { renderOverview(); if (v.pos.t === t) showNode(v.pos); }
    try {
      const res = await sample(trackPrompt(R.ctx, t), heavyOptsFor(R, { effort: "medium", signal, onText: ({ text }) => applyTrack(R, t, text, false) }));
      applyTrack(R, t, res.text, true);
      if (!tr.steps.length) { tr.status = "error"; tr.error = "This part came back in an unexpected format."; }
    } catch (e) {
      if (e && e.text) applyTrack(R, t, e.text, true);
      tr.status = tr.steps.length ? "done" : "error";
      tr.error = e && e.code === "cancelled" ? "Stopped before this part was written." : errorCopy(e).replace(" What finished is kept; press Build my path to try again.", "");
      if (isSel(R)) { renderOverview(); if (v.pos.t === t) showNode(v.pos); }
      if (e && (e.code === "cancelled" || isPermanent(e.code))) throw e;
      return;
    }
    if (isSel(R)) { renderOverview(); if (v.pos.t === t) showNode(v.pos); }
    Hub.recordUse(R);
    saveRunSoon(R);
  }
  async function writeAllTracks(R, signal) {
    const v = R.view;
    const T = v.plan.theorems.length;
    v.tracks = v.plan.theorems.map(() => ({ status: "pending", steps: [] }));
    if (isSel(R)) renderOverview();
    let next = 0;
    const worker = async () => {
      while (next < T && !signal.aborted) {
        const t = next++;
        runStage(R, "tracks", "Writing Theorem " + (t + 1) + " of " + T);
        runStatus(R, "Writing the steps for Theorem " + (t + 1) + ". You can start reading as soon as a step appears.");
        await writeTrack(R, t, signal);
      }
    };
    await Promise.all([worker(), worker()]);
  }
  async function retryTrack(R, t) {
    if (!sample || !R) return;
    const c = new AbortController();
    try { await writeTrack(R, t, c.signal); } catch (e) { /* the card shows the error */ }
  }

