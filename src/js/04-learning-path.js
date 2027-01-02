  // ---------- actually-used theorems & KB prerequisite ordering (Job 9) ----------
  function usedTheoremsFor(R) {
    const raw = [];
    const seen = new Set();
    const push = (name, kbId) => {
      const s = String(name || "").trim();
      const k = kbId || Hub.norm(s);
      if (!k || seen.has(k)) return;
      seen.add(k);
      raw.push({ name: s || k, kbId: kbId || null });
    };
    const vi = isVi(R);
    // 1. Named geometry theorems from AlphaGeometry / DDAR
    if (R && R.ag) {
      (R.ag.theorems || []).forEach((th) => {
        if (th && th.name) push(th.name);
      });
      (R.ag.goals || []).forEach((g) => {
        if (g && g.theorem) push(typeof g.theorem === "string" ? g.theorem : g.theorem.name);
      });
    }
    // 2. Solver results: theorem_chain (Job 6), lemma_chain, proof_bank
    if (R && R.solver && Array.isArray(R.solver.results)) {
      R.solver.results.forEach((r) => {
        if (!r || r.status !== "proven") return;
        if (r.theorem_chain) {
          const used = r.theorem_chain.theorems_used || [];
          if (used.length) {
            used.forEach((u) => push(vi ? (u.name_vi || u.name) : (u.name || u.name_vi), u.id));
          } else if (r.theorem_chain.theorem_name) {
            push(vi ? (r.theorem_chain.theorem_name_vi || r.theorem_chain.theorem_name) : r.theorem_chain.theorem_name, r.theorem_chain.theorem_id);
          }
        }
        if (r.certificate === "lemma_chain" || /lemma/i.test(String(r.certificate || ""))) {
          const ev = String(r.evidence || "");
          const fams = [
            [/AM[-–\s]?GM|Cô-si/i, "ineq_amgm_3", vi ? "Bất đẳng thức Cô-si (AM-GM)" : "AM-GM inequality"],
            [/Cauchy|Bunyakovsky|Engel|CS/i, "ineq_cs_3", vi ? "Bất đẳng thức Cauchy–Schwarz" : "Cauchy–Schwarz inequality"],
            [/Schur/i, "ineq_schur_3", vi ? "Bất đẳng thức Schur" : "Schur's inequality"],
            [/Hölder|Holder/i, null, vi ? "Bất đẳng thức Hölder" : "Hölder's inequality"],
            [/Minkowski/i, "ineq_minkowski_2", vi ? "Bất đẳng thức Minkowski" : "Minkowski inequality"],
            [/Nesbitt/i, "ineq_nesbitt_3", vi ? "Bất đẳng thức Nesbitt" : "Nesbitt's inequality"],
            [/Bernoulli/i, "ineq_bernoulli", vi ? "Bất đẳng thức Bernoulli" : "Bernoulli's inequality"],
            [/Chebyshev/i, null, vi ? "Bất đẳng thức Chebyshev" : "Chebyshev's sum inequality"],
            [/tangent/i, "ineq_tangent_sqrt", vi ? "Phương pháp tiếp tuyến" : "Tangent-line method"]
          ];
          fams.forEach(([re, kbId, label]) => { if (re.test(ev)) push(label, kbId); });
        }
        if (r.proof_bank) {
          const pb = r.proof_bank;
          if (pb.statement) push(pb.statement);
          else if (pb.entry) push(pb.entry);
        }
      });
    }
    if (!raw.length) return { theorems: [], dropped: [] };
    const covered = typeof PathTracks !== "undefined" ? PathTracks.coveredSet(R.ctx.lang, trackLevelKey(R.ctx)) : new Set();
    const res = typeof KBPrereqs !== "undefined" ? KBPrereqs.orderWithPrereqs(raw, covered, vi) : { theorems: raw.map((x) => ({ name: x.name, kbId: x.kbId, isPrereq: false })), dropped: [] };
    // Keep the fixed list focused (at most 5 theorems)
    return { theorems: res.theorems.slice(0, 5), dropped: res.dropped };
  }

  // Extract a simple computational verification task from a quiz MCQ (when marked with <engine> or an explicit numeric/equality claim)
  function mcqEngineTask(m) {
    if (!m) return null;
    if (m.engine && typeof m.engine === "object" && m.engine.kind) return m.engine;
    const ans = Array.isArray(m.options) && m.correct != null ? String(m.options[m.correct] || "") : "";
    const qText = String(m.q || "");
    // Only auto-check clean explicit evaluation questions like "Compute / Evaluate / What is the value of $expr$"
    if (!/\b(value of|equals|evaluate|compute|tính giá trị|bằng bao nhiêu)\b/i.test(qText)) return null;
    const mExpr = qText.match(/\$([^$]{2,60})\$/);
    const mAns = ans.match(/^\s*\$?\s*([-+]?\d+(?:\s*\/\s*\d+)?)\s*\$?\s*$/);
    if (!mExpr || !mAns) return null;
    const expr = mExpr[1].replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "($1)/($2)").replace(/\\sqrt\{([^{}]+)\}/g, "sqrt($1)").replace(/\\cdot/g, "*").replace(/\^/g, "**");
    if (/[\\a-zA-Z]{2,}/.test(expr.replace(/sqrt|sin|cos|tan|log|exp|pi/g, ""))) return null;
    if (/[a-zA-Z]/.test(expr.replace(/sqrt|sin|cos|tan|log|exp|pi/g, ""))) return null;
    return { kind: "evaluate", goal: expr, claim: mAns[1].replace(/\s+/g, "") };
  }

  async function checkPlanMcqs(R, signal) {
    if (!R || !R.view || !Array.isArray(R.view.mcqs) || !R.view.mcqs.length) return;
    if (ALG.state === "failed") return;
    const toCheck = [];
    R.view.mcqs.forEach((m, idx) => {
      const task = mcqEngineTask(m);
      if (task) toCheck.push({ idx, m, task });
    });
    if (!toCheck.length) return;
    try {
      const out = await ALG.run({ mode: "solve", tasks: toCheck.map((x, i) => Object.assign({ id: "q" + i }, x.task)), seconds: Math.min(20, 4 + 3 * toCheck.length) }, 45000);
      if (signal && signal.aborted) return;
      const badIndices = new Set();
      toCheck.forEach((x, i) => {
        const r = out && out.results && out.results[i];
        if (!r) return;
        const cc = r.claim_check;
        const bad = r.status === "false" || (cc && (cc.matches === false || cc.count_matches === false || (cc.invalid && cc.invalid.length)));
        if (bad) badIndices.add(x.idx);
      });
      if (!badIndices.size) return;
      // Drop refuted quiz questions so a wrong computational answer is never shown
      R.view.mcqs = R.view.mcqs.filter((_, idx) => !badIndices.has(idx));
      if (isSel(R)) {
        el.quiz.innerHTML = "";
        R.view.mcqs.forEach((m, i) => el.quiz.appendChild(mcqCard(m, i)));
        updateScore();
      }
    } catch (e) {}
  }

  // ---------- quiz answers feed the hub ----------
  function onQuizAnswered(R, m, ok) {
    if (!R || R.demo) return;
    const id = R.mechMap[(m.thm || 0) - 1];
    if (id) Hub.recordQuiz(id, ok);
    if (!ok) try { if (typeof FixLoop !== "undefined") FixLoop.fromQuiz(R, m); } catch (e) {}
    saveRunSoon(R);
  }

  // ---------- map this run's theorems onto mechanics already in the hub ----------
  async function mapMechanics(R, signal) {
    const ths = R.view.plan.theorems;
    const existing = [...Hub.mechs.values()];
    R.mechMap = ths.map((th) => Hub.idFor(th.name));
    R.mechInfo = ths.map((th) => ({ name: th.name, summary: "" }));
    if (!existing.length) return;
    try {
      const res = await sample(mapPrompt(existing, ths, R.ctx.lang), lightOptsFor(R, { effort: "low", signal }));
      [...res.text.matchAll(/<map>([\s\S]*?)<\/map>/gi)].forEach((m) => {
        const i = parseInt(tag(m[1], "i"), 10) - 1;
        if (!(i >= 0 && i < ths.length)) return;
        const ex = tag(m[1], "existing");
        const hit = ex && !/^new$/i.test(ex.trim()) ? Hub.findByName(ex) : null;
        const name = tag(m[1], "name") || ths[i].name;
        R.mechMap[i] = hit ? hit.id : Hub.idFor(name);
        R.mechInfo[i] = { name: hit ? hit.name : name, summary: tag(m[1], "summary") };
      });
    } catch (e) {
      if (e && e.code === "cancelled") throw e;
    }
  }

  // ---------- saving a run ----------
  const saveTimers = new Map();
  function saveRunSoon(R, now) {
    if (!R || R.demo || Store.mode === "none") return;
    clearTimeout(saveTimers.get(R.id));
    saveTimers.set(R.id, setTimeout(() => { saveTimers.delete(R.id); Store.saveRun(R); }, now ? 50 : 1500));
  }
  function toRecord(R) {
    const v = R.view;
    return {
      id: R.id, title: R.title, createdAt: R.createdAt, updatedAt: Date.now(), status: R.status, appVersion: APP_VERSION,
      model: R.model, useWeb: R.useWeb, mode: R.mode || "normal", fast: R.fast ? fastRecord(R.fast) : null, deep: R.mode === "deep" && R.deep ? deepRecord(R.deep) : null, normal: (R.mode || "normal") === "normal" && R.normal ? normalRecord(R.normal) : null, quick: !!R.quick, saveUsage: R.saveUsage !== false, examStyle: R.examStyle !== false, examPoints: R.examPoints !== false, alt: !!R.alt, present: R.present || "detail", pure: !!R.pure,
      ctx: { problem: R.ctx.problem, problemRaw: R.ctx.problemRaw, bg: R.ctx.bg, mats: R.ctx.mats || null, stuck: R.ctx.stuck, lang: R.ctx.lang, solution: R.ctx.solution, profile: R.ctx.profile, profileText: R.ctx.profileText, kind: R.ctx.kind || "", agText: R.ctx.agText || "", algText: R.ctx.algText || "", solverText: R.ctx.solverText || "", stepsText: R.ctx.stepsText || "", claimsText: R.ctx.claimsText || "", examStyle: !!R.ctx.examStyle, examPoints: !!R.ctx.examPoints, keyStyle: !!R.ctx.keyStyle, examGeo: R.ctx.examGeo !== false },
      solutionFinal: !!R.solutionFinal,
      badge: R.badge, solMeta: R.solMeta, checks: R.checks, issues: R.issues, issuesLabel: R.issuesLabel, checkSummary: R.checkSummary,
      sources: R.sources, toolLog: R.toolLog.slice(-60), engineTools: R.engineTools || null, research: R.research ? researchRecord(R.research) : null, earlyFormat: R.earlyFormat || null, statusText: R.statusText, statusError: R.statusError,
      plan: v.plan, mcqs: v.mcqs, tracks: v.tracks.map((tr) => ({ status: tr.status, steps: tr.steps, error: tr.error || null, reused: !!tr.reused })),
      done: [...v.done], review: [...v.review], answered: v.answered, correct: v.correct, pos: v.pos, activeQ: v.activeQ,
      sectionPractice: v.sectionPractice, mechMap: R.mechMap, mechInfo: R.mechInfo || [],
      ag: R.ag || null, alg: R.alg || null, useAG: R.useAG !== false,
      coach: R.coach ? Object.assign({}, R.coach, { busy: false }) : null,
      solver: R.solver && R.solver.status === "done" ? R.solver : null,
      routine: R.routine || null, steps: R.steps || null, stepRepairs: R.stepRepairs || 0, pathDeferred: !!R.pathDeferred,
      practice: R.practice && R.practice.set ? { set: R.practice.set, answers: Object.fromEntries(Object.entries(R.practice.answers || {}).map(([k, a]) => [k, { text: a.text || "", hints: a.hints || 0, pick: a.pick, result: a.result || null, showSol: !!a.showSol, attempts: a.attempts || 0 }])), dropped: R.practice.dropped || 0 } : null,
      grade: R.grade ? { transcript: R.grade.transcript, unclear: R.grade.unclear || "", rubric: R.grade.rubric, steps: R.grade.steps, result: R.grade.result, max: R.grade.max, at: R.grade.at || 0 } : null,
      walk: R.walk || null, usage: R.usage || null, key: problemKey(R)
    };
  }
  function hashStr(t) { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  function problemKey(R) {
    const norm = String(R.ctx.problem || "").toLowerCase().replace(/\s+/g, " ").replace(/\s*([=+\-*/(),.;:$\\{}^_])\s*/g, "$1").trim();
    return hashStr([norm, R.ctx.lang, R.model, R.useWeb ? 1 : 0, R.examStyle === false ? 0 : 1, R.mode === "fast" ? "fast" : R.mode === "deep" ? "deep" : R.quick ? 1 : 0, R.alt ? 1 : 0, String(R.ctx.bg || "").toLowerCase().trim(), String(R.ctx.stuck || "").trim(), (R.ctx.mats && R.ctx.mats.key) || "", noBackground(R.ctx) ? "nolimit" : ""].concat(R.present === "key" ? ["key"] : []).concat(R.pure ? ["pure"] : []).join("|"));
  }
  function summaryOf(R) {
    return {
      key: problemKey(R),
      id: R.id, title: R.title, createdAt: R.createdAt, updatedAt: Date.now(), status: R.status,
      problem: (R.ctx.problem || "").slice(0, 500), bg: (R.ctx.bg || "").slice(0, 200),
      mechanics: (R.mechMap || []).map((id, i) => ({ id, name: (R.mechInfo && R.mechInfo[i] && R.mechInfo[i].name) || (R.view.plan && R.view.plan.theorems[i] && R.view.plan.theorems[i].name) || id })),
      badge: R.badge ? R.badge.text : "", answered: R.view.answered, correct: R.view.correct, total: R.view.mcqs.length
    };
  }
  function fromRecord(rec) {
    const R = newRun({ id: rec.id, title: rec.title, createdAt: rec.createdAt, model: rec.model || MODEL, useWeb: rec.useWeb !== false });
    R.status = rec.status === "running" || rec.status === "queued" ? "stopped" : rec.status || "done";
    Object.assign(R.ctx, rec.ctx || {});
    R.solutionFinal = rec.solutionFinal !== false;
    ["badge", "solMeta", "checks", "issues", "issuesLabel", "checkSummary", "sources", "statusText", "statusError"].forEach((k) => { if (rec[k] != null) R[k] = rec[k]; });
    if (rec.status === "running" || rec.status === "queued") R.statusText = "This run was interrupted before it finished. Use “Solve again” in History to redo it.";
    R.toolLog = rec.toolLog || [];
    R.mechMap = rec.mechMap || [];
    R.mechInfo = rec.mechInfo || [];
    const v = R.view;
    v.profile = R.ctx.profile || null;
    v.plan = rec.plan || null;
    R.ctx.plan = v.plan;
    v.mcqs = rec.mcqs || [];
    v.tracks = (rec.tracks || []).map((tr) => ({ status: tr.status === "writing" || tr.status === "pending" ? (tr.steps && tr.steps.length ? "done" : "error") : tr.status, steps: tr.steps || [], reused: !!tr.reused, error: tr.error || (tr.status === "writing" || tr.status === "pending" ? "This part wasn't finished." : null) }));
    v.done = new Set(rec.done || []);
    v.review = new Set(rec.review || []);
    v.answered = rec.answered || 0; v.correct = rec.correct || 0;
    v.pos = rec.pos || { t: 0, s: 0 }; v.activeQ = rec.activeQ || 0;
    v.sectionPractice = rec.sectionPractice || {};
    R.ag = rec.ag || null;
    if (R.ag && R.ag.status === "working") R.ag = { status: "translate_failed", message: "The engine run was interrupted." };
    R.alg = rec.alg || null;
    if (R.alg && R.alg.status === "working") R.alg = { status: "model_failed", message: "The engine run was interrupted." };
    R.useAG = rec.useAG !== false;
    R.mode = rec.mode || "normal"; R.fast = rec.fast || null; R.deep = rec.deep || null; R.normal = rec.normal || null;
    R.quick = !!rec.quick; R.saveUsage = rec.saveUsage !== false; R.examStyle = rec.examStyle !== false; R.examPoints = rec.examPoints !== false; R.alt = !!rec.alt; R.present = rec.present === "key" ? "key" : "detail"; R.pure = !!rec.pure;
    R.coach = rec.coach || null;
    R.solver = rec.solver || null;
    R.routine = rec.routine || null;
    R.steps = rec.steps || null; R.stepRepairs = rec.stepRepairs || 0; R.pathDeferred = !!rec.pathDeferred;
    R.grade = rec.grade || null;
    R.practice = rec.practice ? Object.assign({ busy: "", error: "" }, rec.practice) : null;
    R.walk = rec.walk || null;
    R.usage = rec.usage || null;
    if (R.coach) R.coach.busy = false;
    return R;
  }

  // ---------- learning-path state ----------
  // view.plan.theorems[t] is one founding theorem with a planned chain of steps.
  // view.tracks[t] holds the written steps for it; the last written step is the theorem itself.
  let fieldSeq = 0;
  const letter = (i) => String.fromCharCode(65 + (i % 26));
  const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function resetChecks() {
    el.solBadge.hidden = true; el.solBadge.className = "badge";
    el.checkSummary.textContent = "";
    el.sourcesBox.innerHTML = '<p class="footnote">Not run.</p>';
    el.issuesBox.innerHTML = ""; el.issuesBox.className = "md issues";
    el.checksBox.innerHTML = '<p class="footnote">Waiting for the solution.</p>';
    el.toolLog.innerHTML = ""; el.toolBlock.hidden = true;
  }
  function setBadge(kind, text) {
    el.solBadge.hidden = false;
    el.solBadge.className = "badge " + kind;
    el.solBadge.textContent = text;
  }

  // ---------- tabs ----------
  const TABS = ["solution", "attempt", "grade", "practice", "path", "quiz"];
  function selectTab(name, focusTab) {
    TABS.forEach((t) => {
      const on = t === name;
      const tab = q("#tab-" + t);
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
      q("#sec-" + t).hidden = !on;
      if (on && focusTab) tab.focus();
    });
  }
  function scrollToTabs() {
    const tabs = q(".tabs");
    const top = tabs.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight * 0.5) tabs.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  }
  TABS.forEach((t, i) => {
    const tab = q("#tab-" + t);
    tab.addEventListener("click", () => {
      selectTab(t);
      if (t === "path") showNode(view.pos);
      if (t === "grade" && selRun) renderGrade(selRun);
      if (t === "practice" && selRun) renderPractice(selRun);
      if (t === "attempt" && selRun) { const c = coachOf(selRun); if (c.study == null) { c.study = el.studyMode.checked; saveRunSoon(selRun); } applyStudyVeil(selRun); renderCoach(selRun); }
    });
    tab.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      e.preventDefault();
      selectTab(TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length], true);
    });
  });

  // ---------- profile ----------
  function renderProfile(p) {
    if (!p) { el.profileBox.hidden = true; return; }
    el.profileBox.hidden = false;
    setMD(el.profileSummary, p.summary || "Based on what you wrote about your background.", true);
    setMD(el.profileKnows, p.knows || "_Not stated._");
    setMD(el.profileGaps, p.gaps || (p.cached ? "_This profile was reused from an earlier problem with the same background, so gaps for this problem aren't listed; the plan still covers them._" : "_None listed._"));
    setMD(el.profileConv, p.conventions || "_None listed._");
    el.profileAssumed.hidden = !p.assumed || /^nothing\.?$/i.test(p.assumed.trim());
    if (!el.profileAssumed.hidden) setMD(el.profileAssumed, "**Assumed:** " + p.assumed);
  }

  // ---------- overview of theorems and their chains ----------
  function theoremCount() { return view.plan ? view.plan.theorems.length : 0; }
  function stepCount(t) {
    const th = view.plan && view.plan.theorems[t];
    const planned = th ? th.chain.length + 1 : 0;
    const tr = view.tracks[t];
    if (!tr) return planned;
    if (tr.status === "done" && tr.steps.length) return tr.steps.length;
    return Math.max(tr.steps.length, planned);
  }
  function isTheoremNode(t, s) { return s === stepCount(t) - 1; }
  function nodeTitle(t, s) {
    const tr = view.tracks[t], th = view.plan.theorems[t];
    if (tr && tr.steps[s] && tr.steps[s].title) return tr.steps[s].title;
    if (isTheoremNode(t, s)) return th.name;
    return th.chain[s] || "Step " + letter(s);
  }
  function trackStatusText(t) {
    const tr = view.tracks[t];
    if (!tr) return view.planPending ? "" : "Waiting";
    if (tr.status === "writing") return "Writing…";
    if (tr.status === "error") return "Couldn't write";
    if (tr.status === "pending") return "Waiting";
    const n = stepCount(t);
    let d = 0;
    for (let s = 0; s < n; s++) if (view.done.has(t + "-" + s)) d++;
    const reusedLbl = tr.reused ? (uiVi() ? "từ lộ trình trước của bạn" : "from your earlier path") : "";
    const prog = d === n ? "Done ✓" : d ? d + " of " + n + " done" : "";
    return prog && reusedLbl ? prog + " · " + reusedLbl : (prog || reusedLbl);
  }
  function renderOverview() {
    const box = el.overview;
    const T = theoremCount();
    if (selRun && selRun.pathDeferred && !T && !view.planPending) {
      box.hidden = false; box.innerHTML = "";
      const card = document.createElement("div"); card.className = "card path-offer";
      const p = document.createElement("p");
      p.textContent = "The learning path (the theorems this solution uses, each built step by step from what you know) isn't written yet. It uses about as much as the solution itself, so it's made only when you want it.";
      const b = document.createElement("button"); b.type = "button"; b.className = "primary"; b.textContent = "Build the learning path";
      b.addEventListener("click", () => buildPathNow(selRun));
      card.appendChild(p); card.appendChild(b); box.appendChild(card);
      el.pathMeta.textContent = "";
      return;
    }
    if (!view.plan || (!T && !view.planPending)) { box.hidden = true; box.innerHTML = ""; el.pathMeta.textContent = ""; return; }
    box.hidden = false;
    box.innerHTML = "";
    const ol = document.createElement("ol");
    ol.className = "tracks";
    view.plan.theorems.forEach((th, t) => {
      const li = document.createElement("li");
      li.className = "track" + (view.pos.t === t ? " current" : "") + (view.review.has(t + 1) ? " review" : "");
      const head = document.createElement("button");
      head.type = "button"; head.className = "track-head";
      head.innerHTML = '<span class="tnum">Theorem ' + (t + 1) + '</span><span class="tname"></span><span class="tstatus"></span>';
      const nm = head.querySelector(".tname");
      nm.innerHTML = mdToHtml(th.name, true); typesetEl(nm);
      head.querySelector(".tstatus").textContent = trackStatusText(t);
      head.addEventListener("click", () => showNode({ t, s: 0 }, true));
      const chain = document.createElement("div");
      chain.className = "chain";
      const you = document.createElement("span"); you.className = "you"; you.textContent = "You know";
      chain.appendChild(you);
      const n = stepCount(t);
      for (let s = 0; s < n; s++) {
        const a = document.createElement("span"); a.className = "arrow"; a.textContent = "→"; a.setAttribute("aria-hidden", "true");
        chain.appendChild(a);
        const b = document.createElement("button");
        b.type = "button";
        const on = view.pos.t === t && view.pos.s === s;
        const thm = isTheoremNode(t, s);
        b.className = "node" + (on ? " active" : "") + (view.done.has(t + "-" + s) ? " done" : "") + (thm ? " thm" : "");
        if (on) b.setAttribute("aria-current", "step");
        b.innerHTML = '<span class="n">' + (thm ? "★" : letter(s)) + "</span>";
        b.setAttribute("aria-label", "Theorem " + (t + 1) + ", " + (thm ? "the theorem" : "step " + letter(s)) + ": " + nodeTitle(t, s).replace(/\$/g, ""));
        b.title = nodeTitle(t, s).replace(/\$/g, "");
        b.addEventListener("click", () => showNode({ t, s }));
        chain.appendChild(b);
      }
      li.append(head, chain);
      ol.appendChild(li);
    });
    if (view.planPending) {
      const li = document.createElement("li");
      li.className = "track pendingtrack";
      li.innerHTML = '<span class="spinner" aria-hidden="true"></span> Planning the theorems…';
      ol.appendChild(li);
    } else if (T) {
      const li = document.createElement("li");
      li.className = "track finishtrack" + (view.pos.t === T ? " current" : "");
      const b = document.createElement("button");
      b.type = "button"; b.className = "track-head";
      b.innerHTML = '<span class="tnum">Finally</span><span class="tname">Put the theorems together to solve the problem</span>';
      b.addEventListener("click", () => showNode({ t: T, s: 0 }, true));
      li.appendChild(b);
      ol.appendChild(li);
    }
    box.appendChild(ol);
    el.pathMeta.textContent = T ? "(" + T + ")" : "";
  }

  // ---------- one page at a time ----------
  function showNode(p, scroll) {
    const T = theoremCount();
    if (!T) { el.stepView.innerHTML = ""; if (view.planPending) placeholder(el.stepView, "planPh", "Planning which theorems you need…"); updateStepNav(); return; }
    const t = Math.max(0, Math.min(p.t, T));
    const s = t === T ? 0 : Math.max(0, Math.min(p.s, stepCount(t) - 1));
    view.pos = { t, s };
    el.stepView.innerHTML = "";
    el.stepView.dataset.pending = "";
    if (t === T) el.stepView.appendChild(finishCard());
    else {
      const tr = view.tracks[t];
      const step = tr && tr.steps[s];
      if (step) el.stepView.appendChild(getCard(t, s));
      else { el.stepView.appendChild(pendingCard(t, s)); el.stepView.dataset.pending = t + "-" + s; }
    }
    renderOverview();
    updateStepNav();
    if (scroll) scrollToTabs();
  }
  function nextPos(p) {
    const T = theoremCount();
    if (p.t >= T) return null;
    if (p.s < stepCount(p.t) - 1) return { t: p.t, s: p.s + 1 };
    return { t: p.t + 1, s: 0 };
  }
  function prevPos(p) {
    const T = theoremCount();
    if (p.t >= T) return T ? { t: T - 1, s: stepCount(T - 1) - 1 } : null;
    if (p.s > 0) return { t: p.t, s: p.s - 1 };
    if (p.t > 0) return { t: p.t - 1, s: stepCount(p.t - 1) - 1 };
    return null;
  }
  function updateStepNav() {
    const T = theoremCount();
    el.stepNav.hidden = !T;
    if (!T) return;
    el.prevStep.disabled = !prevPos(view.pos);
    const np = nextPos(view.pos);
    if (view.pos.t >= T) {
      el.stepPos.textContent = "Putting it together";
      el.nextStep.textContent = view.mcqs.length ? "Take the quiz →" : "Back to the solution";
    } else {
      el.stepPos.textContent = "Theorem " + (view.pos.t + 1) + " of " + T + " · " + (isTheoremNode(view.pos.t, view.pos.s) ? "the theorem" : "step " + letter(view.pos.s));
      el.nextStep.textContent = np && np.t >= T ? "Put it together →" : np && np.t !== view.pos.t ? "Next theorem →" : "Next →";
    }
    el.nextStep.disabled = false;
  }
  function goNext() {
    const T = theoremCount();
    if (!T) return;
    if (view.pos.t >= T) { selectTab(view.mcqs.length ? "quiz" : "solution"); scrollToTabs(); return; }
    showNode(nextPos(view.pos), true);
  }
  el.prevStep.addEventListener("click", () => { const p = prevPos(view.pos); if (p) showNode(p, true); });
  el.nextStep.addEventListener("click", goNext);

  function getCard(t, s) {
    const key = t + "-" + s;
    if (!view.cardCache.has(key)) view.cardCache.set(key, stepCard(view.tracks[t].steps[s], t, s));
    return view.cardCache.get(key);
  }
  function pendingCard(t, s) {
    const tr = view.tracks[t];
    const card = document.createElement("div");
    card.className = "placeholder";
    if (tr && tr.status === "error") {
      card.innerHTML = '<span></span>';
      card.firstChild.textContent = (tr.error || "This part couldn't be written.") + " ";
      if (sample) {
        const b = document.createElement("button");
        b.type = "button"; b.className = "ghost"; b.textContent = "Try again";
        b.addEventListener("click", () => retryTrack(selRun, t));
        card.appendChild(b);
      }
      return card;
    }
    card.innerHTML = '<span class="spinner" aria-hidden="true"></span><span class="ptext"></span>';
    const th = view.plan.theorems[t];
    card.querySelector(".ptext").textContent = (tr && tr.status === "writing" ? "Writing" : "Waiting to write") + " Theorem " + (t + 1) + ": " + th.name.replace(/\$/g, "") + ". " + (t > 0 ? "You can work on the earlier theorems meanwhile." : "The first step appears in a moment.");
    return card;
  }
  function finishCard() {
    const card = document.createElement("article");
    card.className = "step";
    card.innerHTML =
      '<header class="step-head"><span class="num" aria-hidden="true">✓</span><div class="step-titles"><span class="kind">Finally</span><h3 class="step-title">Put the theorems together</h3></div></header>' +
      '<div class="md" data-f="finish"></div>' +
      '<div class="step-foot"><button type="button" class="textbtn" data-act="sol">Read the full solution again</button><button type="button" class="primary" data-act="next"></button></div>';
    setMD(card.querySelector('[data-f="finish"]'), (view.plan && view.plan.finish) || "_Not written yet._");
    const next = card.querySelector('[data-act="next"]');
    next.textContent = view.mcqs.length ? "Take the quiz →" : "Back to the solution";
    next.addEventListener("click", goNext);
    card.querySelector('[data-act="sol"]').addEventListener("click", () => { selectTab("solution"); scrollToTabs(); });
    return card;
  }

  function hideIfEmpty(node, value) { if (!value || !String(value).trim()) node.hidden = true; }
  function stepCard(step, t, s) {
    const thm = isTheoremNode(t, s);
    const th = view.plan.theorems[t];
    const card = document.createElement("article");
    card.className = "step" + (thm ? " theorem" : "");
    card.dataset.key = t + "-" + s;
    card.innerHTML =
      '<header class="step-head"><span class="num" aria-hidden="true">' + (thm ? "★" : letter(s)) + '</span>' +
      '<div class="step-titles"><span class="kind"></span><h3 class="step-title"></h3></div></header>' +
      '<p class="from" data-f="from"></p>' +
      '<div class="idea"><span class="label">The idea</span><div class="md" data-f="idea"></div></div>' +
      '<div class="statement md" data-f="statement"></div>' +
      '<div class="explain md" data-f="explain"></div>' +
      '<details class="fold proofbox"' + (thm ? " open" : "") + '><summary>Why it is true</summary><div class="md" data-f="proof"></div></details>' +
      '<details class="fold"><summary>Worked example</summary><div class="md" data-f="example"></div></details>' +
      '<div class="mistake"><span class="label">Common mistake</span><div class="md" data-f="mistake"></div></div>' +
      '<div class="practice"><div class="label">Practice</div><ol class="plist"></ol>' +
        '<div class="linkrow"><button type="button" class="textbtn" data-act="more">+ Give me another problem</button><span class="footnote more-status" aria-live="polite"></span></div>' +
      '</div>' +
      '<p class="role"><span class="label-inline">' + (thm ? "Used in the solution" : "Leads to") + '</span><span data-f="role"></span></p>' +
      '<div class="step-foot">' +
        '<button type="button" class="textbtn" data-act="ask">Ask about this step</button>' +
        '<button type="button" class="primary" data-act="next">Got it →</button>' +
      '</div>';

    card.querySelector(".kind").textContent = "Theorem " + (t + 1) + " · " + (thm ? "the theorem" : "step " + letter(s) + (step.kind ? " · " + step.kind : ""));
    setMD(card.querySelector(".step-title"), step.title || (thm ? th.name : th.chain[s] || "Step " + letter(s)), true);
    const fields = { from: step.from, idea: step.idea, statement: step.statement || (thm ? th.statement : ""), explain: step.explain, proof: step.proof, example: step.example, mistake: step.mistake, role: step.role };
    card.querySelectorAll("[data-f]").forEach((node) => {
      const f = node.getAttribute("data-f");
      setMD(node, fields[f] || "", f === "from" || f === "role");
    });
    hideIfEmpty(card.querySelector(".from"), fields.from);
    hideIfEmpty(card.querySelector(".idea"), fields.idea);
    hideIfEmpty(card.querySelector(".statement"), fields.statement);
    hideIfEmpty(card.querySelector(".proofbox"), fields.proof);
    hideIfEmpty(card.querySelector('[data-f="example"]').closest("details"), fields.example);
    hideIfEmpty(card.querySelector(".mistake"), fields.mistake);
    hideIfEmpty(card.querySelector(".role"), fields.role);

    const list = card.querySelector(".plist");
    (step.practice || []).forEach((p, i) => list.appendChild(practiceItem(p, i)));

    const moreBtn = card.querySelector('[data-act="more"]');
    if (!sample) moreBtn.hidden = true;
    moreBtn.addEventListener("click", () => morePractice(step, t, s, list, moreBtn, card.querySelector(".more-status")));
    card.querySelector('[data-act="ask"]').addEventListener("click", () => {
      setQuote({ text: (step.title || th.name) + "\n" + (step.idea || step.statement || ""), where: "Theorem " + (t + 1) + ", " + (thm ? "the theorem" : "step " + letter(s)) });
      openChat(true);
    });
    card.querySelector('[data-act="next"]').addEventListener("click", () => {
      view.done.add(t + "-" + s);
      saveRunSoon(selRun);
      goNext();
    });
    const where = "Theorem " + (t + 1) + ", " + (thm ? "the theorem" : "step " + letter(s));
    [["statement", fields.statement], ["explain", fields.explain], ["proof", fields.proof], ["example", fields.example]].forEach(([f, v]) => {
      if (!v) return;
      addSectionPractice(card.querySelector('[data-f="' + f + '"]'), t + "-" + s + "-" + f, where + " (" + f + ")");
    });
    return card;
  }

  function practiceItem(p, i) {
    const id = "ans-" + (++fieldSeq);
    const li = document.createElement("li");
    li.className = "pitem";
    li.innerHTML =
      '<div class="plabel"></div><div class="md pq"></div>' +
      '<div class="linkrow">' +
        '<button type="button" class="textbtn" data-act="hint" aria-expanded="false">Hint</button>' +
        '<button type="button" class="textbtn" data-act="sol" aria-expanded="false">Solution</button>' +
        '<button type="button" class="textbtn" data-act="check" aria-expanded="false">Check my answer</button>' +
      '</div>' +
      '<div class="reveal md" data-slot="hint" hidden></div>' +
      '<div class="reveal md" data-slot="sol" hidden></div>' +
      '<div class="checker" hidden>' +
        '<label for="' + id + '">Your answer or working</label>' +
        '<textarea id="' + id + '" rows="3" placeholder="Type your answer. LaTeX like $x^2$ is fine."></textarea>' +
        '<div class="linkrow"><button type="button" class="primary small" data-act="grade">Check with ' + BRAND + '</button></div>' +
        '<div class="verdict md" aria-live="polite"></div>' +
      '</div>';
    li.querySelector(".plabel").textContent = "Problem " + (i + 1) + (i === 0 ? " · warm-up" : p.extra ? " · extra" : "");
    setMD(li.querySelector(".pq"), p.q);
    const toggle = (btn, slot, src, label) => {
      const box = li.querySelector('[data-slot="' + slot + '"]');
      const open = box.hidden;
      box.hidden = !open;
      if (open && !box.dataset.ready) { setMD(box, src || "_Not provided._"); box.dataset.ready = "1"; }
      btn.textContent = open ? "Hide " + label.toLowerCase() : label;
      btn.setAttribute("aria-expanded", String(open));
    };
    li.querySelector('[data-act="hint"]').addEventListener("click", (e) => toggle(e.currentTarget, "hint", p.hint, "Hint"));
    li.querySelector('[data-act="sol"]').addEventListener("click", (e) => toggle(e.currentTarget, "sol", p.sol, "Solution"));
    const checker = li.querySelector(".checker");
    const checkBtn = li.querySelector('[data-act="check"]');
    if (!sample) checkBtn.hidden = true;
    checkBtn.addEventListener("click", () => {
      checker.hidden = !checker.hidden;
      checkBtn.setAttribute("aria-expanded", String(!checker.hidden));
      if (!checker.hidden) checker.querySelector("textarea").focus();
    });
    const gradeBtn = li.querySelector('[data-act="grade"]');
    gradeBtn.addEventListener("click", () => gradeAnswer(p, checker.querySelector("textarea"), checker.querySelector(".verdict"), gradeBtn));
    return li;
  }

  function placeholder(container, id, text) {
    let p = container.querySelector("#" + id);
    if (text) {
      if (!p) { p = document.createElement("div"); p.id = id; p.className = "placeholder"; p.innerHTML = '<span class="spinner" aria-hidden="true"></span><span class="ptext"></span>'; }
      p.querySelector(".ptext").textContent = text;
      container.appendChild(p);
    } else if (p) p.remove();
  }

  // ---------- quiz: one question at a time ----------
  function thmStepPos(m) {
    const t = m.thm - 1;
    return t >= 0 && t < theoremCount() ? { t, s: stepCount(t) - 1 } : null;
  }
  function mcqCard(m, i) {
    const card = document.createElement("div");
    card.className = "mcq"; card.dataset.i = String(i);
    card.innerHTML = '<span class="theorem"></span><div class="md qtext"></div><div class="opts" role="group" aria-label="Options"></div><div class="why" hidden></div>';
    card.querySelector(".theorem").textContent = "Question " + (i + 1) + (m.topic ? " · " + m.topic.replace(/\$/g, "") : "");
    setMD(card.querySelector(".qtext"), m.q);
    const opts = card.querySelector(".opts");
    const buttons = m.options.map((o, k) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "opt";
      b.innerHTML = '<span class="letter">' + "ABCD"[k] + '</span><span class="otext"></span>';
      setMD(b.querySelector(".otext"), o, true);
      opts.appendChild(b);
      return b;
    });
    const showAnswer = (k, fresh) => {
      card.dataset.answered = "1";
      const ok = k === m.correct;
      buttons.forEach((x, j) => { x.disabled = true; if (j === m.correct) x.classList.add("right"); });
      if (!ok) buttons[k].classList.add("wrong");
      if (fresh) {
        m.result = ok; m.chosen = k;
        view.answered++; if (ok) view.correct++;
        if (!ok && thmStepPos(m)) { view.review.add(m.thm); renderOverview(); }
        onQuizAnswered(selRun, m, ok);
      }
      const why = card.querySelector(".why");
      why.hidden = false;
      why.innerHTML = "";
      const head = document.createElement("p");
      head.style.margin = "0";
      head.innerHTML = '<span class="verdict-word ' + (ok ? "ok" : "no") + '">' + (ok ? "Correct." : "Not quite. The answer is " + "ABCD"[m.correct] + ".") + "</span>";
      const body = document.createElement("div");
      body.className = "md";
      why.append(head, body);
      setMD(body, m.why || "");
      const row = document.createElement("div");
      row.className = "step-foot";
      const left = document.createElement("span");
      const target = thmStepPos(m);
      if (target) {
        const link = document.createElement("button");
        link.type = "button"; link.className = "textbtn";
        link.textContent = (ok ? "Revisit" : "Review") + " Theorem " + m.thm;
        link.addEventListener("click", () => { selectTab("path"); showNode({ t: target.t, s: 0 }, true); });
        left.appendChild(link);
      }
      const nextBtn = document.createElement("button");
      nextBtn.type = "button"; nextBtn.className = "primary"; nextBtn.dataset.act = "nextq";
      row.append(left, nextBtn);
      why.appendChild(row);
      labelNextQ(nextBtn, i);
      nextBtn.addEventListener("click", () => {
        if (i < view.mcqs.length - 1) showQ(i + 1);
        else if (!view.quizPending) showQuizSummary();
      });
      updateScore();
      if (fresh) nextBtn.focus();
    };
    buttons.forEach((b, k) => b.addEventListener("click", () => { if (!card.dataset.answered) showAnswer(k, true); }));
    if (typeof m.chosen === "number" && m.chosen >= 0 && m.chosen < 4) showAnswer(m.chosen, false);
    card.hidden = i !== view.activeQ;
    return card;
  }
  function labelNextQ(btn, i) {
    if (i < view.mcqs.length - 1) { btn.textContent = "Next question →"; btn.disabled = false; }
    else if (view.quizPending) { btn.textContent = "The next question is being written…"; btn.disabled = true; }
    else { btn.textContent = "See my score"; btn.disabled = false; }
  }
  function showQ(i) {
    view.activeQ = i;
    el.quiz.querySelectorAll(".mcq").forEach((c) => { c.hidden = +c.dataset.i !== view.activeQ; });
    el.quizSum.hidden = true;
    scrollToTabs();
  }
  function showQuizSummary() {
    el.quiz.querySelectorAll(".mcq").forEach((c) => { c.hidden = true; });
    const total = view.mcqs.length;
    el.quizSum.innerHTML = "";
    const big = document.createElement("p");
    big.className = "big";
    big.textContent = "You got " + view.correct + " of " + total + " right.";
    el.quizSum.appendChild(big);
    const missed = view.mcqs.filter((m) => m.result === false);
    const note = document.createElement("p");
    note.className = "footnote";
    note.textContent = missed.length ? "Worth another look:" : "Nice work. You know the theorems this solution needs.";
    el.quizSum.appendChild(note);
    if (missed.length) {
      const row = document.createElement("div");
      row.className = "linkrow";
      const seen = new Set();
      missed.forEach((m) => {
        const target = thmStepPos(m);
        if (!target || seen.has(m.thm)) return;
        seen.add(m.thm);
        const b = document.createElement("button");
        b.type = "button"; b.className = "textbtn";
        b.textContent = "Theorem " + m.thm + ": " + view.plan.theorems[target.t].name.replace(/\$/g, "");
        b.addEventListener("click", () => { selectTab("path"); showNode({ t: target.t, s: 0 }, true); });
        row.appendChild(b);
      });
      el.quizSum.appendChild(row);
    }
    const again = document.createElement("button");
    again.type = "button"; again.className = "ghost"; again.textContent = "Try the quiz again";
    again.style.justifySelf = "start";
    again.addEventListener("click", resetQuiz);
    el.quizSum.appendChild(again);
    el.quizSum.hidden = false;
  }
  function resetQuiz() {
    view.answered = 0; view.correct = 0; view.review.clear();
    view.mcqs.forEach((m) => { delete m.result; delete m.chosen; });
    saveRunSoon(selRun);
    view.activeQ = 0;
    el.quiz.innerHTML = "";
    view.mcqs.forEach((m, i) => el.quiz.appendChild(mcqCard(m, i)));
    el.quizSum.hidden = true;
    updateScore(); renderOverview();
  }
  function updateScore() {
    const total = view.mcqs.length;
    el.score.textContent = !total ? "" : view.answered ? view.correct + "/" + total : "(" + total + ")";
  }


  // Every Claude call goes through this. An empty answer (usually all the budget went on thinking)
  // is retried with less effort; a dropped connection is retried once after a short wait.
  const NO_RETRY = ["cancelled", "not_granted", "sampling_disabled", "capability_disabled", "not_declared", "capability_removed", "rate_limited", "session_expired", "refused", "image_rejected", "images_unavailable", "prompt_too_large", "tools_unavailable", "offline"];
  const LOWER = { max: "high", xhigh: "high", high: "medium", medium: "low", low: "low" };
  // Calls made outside a run (the Grading works page) report their usage to a sink registered under their id.
  const USAGE_SINKS = new Map();
  function withRetry(raw) {
    if (!raw) return raw;
    const call = async (input, opts) => {
      let o = Object.assign({}, opts || {});
      const runId = o.__run; delete o.__run;
      const inChars = typeof input === "string" ? input.length : JSON.stringify(input || "").length;
      const meter = (res) => {
        const R = runId && runs.find((r) => r.id === runId);
        const u = (res && res.usage) || {};
        const tin = u.input_tokens != null ? u.input_tokens : Math.round(inChars / 3.2);
        const tout = u.output_tokens != null ? u.output_tokens : Math.round(String((res && res.text) || "").length / 3.2);
        const cost = typeof u.cost_usd === "number" && isFinite(u.cost_usd) ? u.cost_usd : 0;
        const box = R ? (R.usage = R.usage || { calls: 0, tin: 0, tout: 0, saved: 0, costUsd: 0 }) : null;
        if (box) { box.calls++; box.tin += tin; box.tout += tout; if (cost > 0) box.costUsd = (box.costUsd || 0) + cost; if (isSel(R)) renderUsage(R); }
        else if (runId && USAGE_SINKS.has(runId)) { try { USAGE_SINKS.get(runId)(tin, tout); } catch (e) {} }
        return res;
      };
      for (let attempt = 0; ; attempt++) {
        try { return meter(await raw(input, o)); }
        catch (e) {
          const code = e && e.code;
          if (o.signal && o.signal.aborted) throw e;
          if (attempt >= 2 || NO_RETRY.includes(code) || (e && e.text && String(e.text).trim())) throw e;
          if (code === "empty_completion") {
            o = Object.assign({}, o, { effort: LOWER[o.effort || "high"] || "low" });
            window.__retries = (window.__retries || 0) + 1;
            continue;
          }
          if (attempt >= 1) throw e;
          window.__retries = (window.__retries || 0) + 1;
          await sleep(3000);
        }
      }
    };
    Object.keys(raw).forEach((k) => { call[k] = typeof raw[k] === "function" ? raw[k].bind(raw) : raw[k]; });
    ["json", "limits"].forEach((k) => { if (typeof raw[k] === "function") call[k] = raw[k].bind(raw); });
    return call;
  }
  function renderUsage(R) {
    let line = q("#usageLine");
    if (!line) { line = document.createElement("p"); line.id = "usageLine"; line.className = "footnote usage"; el.solMeta.parentNode.insertBefore(line, el.solMeta.nextSibling); }
    const u = R && R.usage;
    if (!R || ((!u || (!u.calls && !u.saved)) && !R.reused)) { line.textContent = ""; return; }
    const k = (n) => (n >= 1000000 ? (n / 1000000).toFixed(2) + "M" : n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + "k" : String(n));
    const brand = Platform.brand || "Claude";
    if (Platform.name === "claude") {
      line.textContent = (R.reused ? "Reused from History: no new " + brand + " usage. " : "") +
        (u && u.calls ? (R.reused ? "The first solve used about " : brand + " usage for this problem: about ") + k(u.tin) + " tokens in, " + k(u.tout) + " out, " + u.calls + " call" + (u.calls > 1 ? "s" : "") + "." : "") +
        (u && u.saved ? " Saved by the engines and routing: about " + u.saved + " call" + (u.saved > 1 ? "s" : "") + "." : "");
      return;
    }
    const fmtUsd = (v) => "$" + (v < 0.01 ? v.toFixed(4) : v.toFixed(2));
    const costPart = u && typeof u.costUsd === "number" && u.costUsd > 0 ? (", ≈ " + fmtUsd(u.costUsd)) : "";
    let quotaPart = "";
    const qt = Platform.lastQuota;
    if (qt && typeof qt.callsRemaining === "number") {
      const tokPart = typeof qt.tokensRemaining === "number" ? (" · " + k(qt.tokensRemaining) + "/" + k(qt.tokensCap || 0) + " tokens") : "";
      const usdPart = typeof qt.costRemainingUsd === "number" ? (" · " + fmtUsd(qt.costRemainingUsd) + "/" + fmtUsd(qt.costCapUsd || 0)) : "";
      quotaPart = " Today's cap left: " + qt.callsRemaining + "/" + (qt.callsCap || 0) + " calls" + tokPart + usdPart + ".";   // same language as the rest of this line
    }
    line.textContent = (R.reused ? "Reused from History: no new " + brand + " usage. " : "") +
      (u && u.calls ? (R.reused ? "The first solve used about " : brand + " usage for this problem: about ") + k(u.tin) + " tokens in, " + k(u.tout) + " out, " + u.calls + " call" + (u.calls > 1 ? "s" : "") + costPart + "." : "") +
      (u && u.saved ? " Saved by the engines and routing: about " + u.saved + " call" + (u.saved > 1 ? "s" : "") + "." : "") +
      quotaPart;
  }
  function setStatus(text, isError) { el.status.textContent = text || ""; el.status.classList.toggle("error", !!isError); }
  function errorCopy(e) {
    const brand = Platform.brand || "Claude";
    switch (e && e.code) {
      case "not_granted": return brand + " wasn't allowed to run for this page. Reload and choose Allow to use it.";
      case "sampling_disabled": case "capability_disabled": case "not_declared": case "capability_removed":
        return brand + " isn't available for this account here.";
      case "rate_limited": return "You've reached a usage limit. Wait a while, then press Build my path again.";
      case "session_expired": return "Your " + brand + " session expired. Sign in again, then retry.";
      case "refused": return brand + " declined this request. Try rewording the problem.";
      case "image_rejected": return "That image couldn't be used. Try a JPG or PNG under 20 MB.";
      case "images_unavailable": return "Photos can't be sent from this view. Type the problem instead.";
      case "prompt_too_large": return "The problem or background is too long. Shorten it and try again.";
      case "offline": return (typeof uiVi === "function" && uiVi())
        ? "Cần mạng để hỏi " + brand + " (bài đã lưu và engine kiểm chứng vẫn hoạt động ngoại tuyến)."
        : brand + " needs an internet connection (saved pages and local engines still work offline).";
      case "empty_completion": return brand + " thought for a long time but didn't write an answer, even after two more tries with less effort. Press Build my path to try again; a lighter model (Settings) or Fast mode often gets through.";
      default: return "Couldn't reach " + brand + ". What finished is kept; press Build my path to try again.";
    }
  }
  function isPermanent(code) { return ["not_granted", "sampling_disabled", "capability_disabled", "not_declared", "capability_removed"].includes(code); }
  function webErrorCopy(e) {
    const isCl = Platform.name === "claude";
    switch (e && e.code) {
      case "needs_reauth": return isCl ? "Reconnect Parallel Search in claude.ai Settings → Connectors to use web search." : "Web search needs to be reconnected on the Gemini server.";
      case "server_not_connected": case "server_not_found": return isCl ? "Add Parallel Search in claude.ai Settings → Connectors to use web search." : "Web search isn't configured on this Gemini server.";
      case "selection_required": return isCl ? "Choose which Parallel Search connector to use when claude.ai asks, then run again." : "Web search connector selection required; try again.";
      case "not_in_manifest": case "approval_required": case "not_granted": return "Web search wasn't allowed for this page, so the solution was found without it.";
      case "blocked_by_policy": return "Your organization blocks this search tool, so the solution was found without it.";
      case "server_unavailable": return "The search service didn't answer, so the solution was found without it.";
      case "offline": return (typeof uiVi === "function" && uiVi()) ? "Đang ngoại tuyến nên không tìm kiếm web được." : "You are offline, so web search isn't available.";
      //<gemini>
      case "search_not_free": return uiL("Key miễn phí của Google không có tìm kiếm web, nên lời giải được tìm mà không dùng web.", "Google's free keys don't include web search, so the solution was found without it.");
      //</gemini>
      default: return "Web search failed, so the solution was found without it.";
    }
  }

